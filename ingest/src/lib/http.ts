// Polite HTTP client for all ingest jobs. Scraping etiquette is policy here
// (gratisglobal lesson + IIF connector practice, adopted 2026-07-06):
//
//   1. Descriptive User-Agent with a contact email on every request.
//   2. >= 1.5s minimum gap between requests to the same host. One exception, recorded
//      2026-10-05: a source may pass `minGapMs` where the host PUBLISHES a rate limit and
//      we stay well under it (SEC EDGAR: 10 requests/second published, we use 4). Never
//      below MIN_GAP_FLOOR_MS, and never for a host with no published limit.
//   3. Exponential backoff on 429/5xx (honors Retry-After when present).
//   4. NEVER spoof a browser UA to get around a block. If a source's WAF rejects
//      our honest client (403 after retries), the job fails with a clear message
//      and the source is re-routed (e.g. to the IIF-based Python job) or dropped —
//      recorded as a decision, not worked around silently.
//
// All source modules go through fetchJson/fetchText; do not call fetch() directly.

const DEFAULT_UA =
  process.env.INGEST_USER_AGENT ??
  "spotthemoney.com ingest (Peter Fougerousse <pfouge@gmail.com>)";

const MIN_HOST_GAP_MS = 1500;
const MIN_GAP_FLOOR_MS = 200;
const MAX_RETRIES = 3;
// A server may answer 429 with "Retry-After: 3600". Sleeping that long inside a job only
// gets the job killed by its timeout (the FEC history pass, 2026-10-06). Past this limit the
// request fails at once and the caller decides what to do.
const MAX_RETRY_AFTER_MS = 90_000;

const lastRequestAt = new Map<string, number>();

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function politeDelay(host: string, minGapMs?: number): Promise<void> {
  const gap = minGapMs == null || !Number.isFinite(minGapMs) ? MIN_HOST_GAP_MS : Math.max(MIN_GAP_FLOOR_MS, minGapMs);
  const last = lastRequestAt.get(host) ?? 0;
  const wait = last + gap - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt.set(host, Date.now());
}

export interface PoliteFetchOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** JSON-serializable POST body. */
  body?: unknown;
  /** Override the default User-Agent (must still be descriptive + contactable). */
  userAgent?: string;
  /** Per-host gap for this call, only for hosts with a published rate limit (see header, rule 2). */
  minGapMs?: number;
  /** Fail a 429 at once instead of backing off — for callers that pace themselves. */
  noRetryOn429?: boolean;
  /** Retries after the first attempt (default 3). A caller whose failures repeat for the same
   *  request every day (FEC Schedule A answering 504 for a few large committees) passes 1 so a
   *  known-bad request costs ~10 seconds, not ~40 s of backoff plus four server timeouts. */
  retries?: number;
}

async function politeFetch(url: string | URL, opts: PoliteFetchOptions = {}): Promise<Response> {
  const u = new URL(String(url));
  let lastError: Error | null = null;

  const maxRetries = opts.retries == null || !Number.isFinite(opts.retries) ? MAX_RETRIES : Math.max(0, Math.floor(opts.retries));
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    await politeDelay(u.host, opts.minGapMs);
    let res: Response;
    try {
      res = await fetch(u, {
        method: opts.method ?? "GET",
        headers: {
          "user-agent": opts.userAgent ?? DEFAULT_UA,
          accept: "application/json, text/csv, text/plain, */*",
          ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
          ...opts.headers,
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch (err) {
      // Network-level failure: retry with backoff.
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) await sleep(backoffMs(attempt));
      continue;
    }

    if (res.ok) return res;

    if (res.status === 429 || res.status >= 500) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoffMs(attempt);
      lastError = new Error(`HTTP ${res.status} from ${u.host}${u.pathname}`);
      if (wait > MAX_RETRY_AFTER_MS || (res.status === 429 && opts.noRetryOn429)) {
        throw new Error(`HTTP ${res.status} from ${u.host}${u.pathname} (retry-after ${Math.round(wait / 1000)}s — not waiting)`);
      }
      if (attempt < maxRetries) await sleep(wait);
      continue;
    }

    if (res.status === 403) {
      throw new Error(
        `HTTP 403 from ${u.host}${u.pathname} — likely a WAF rejecting our honest client. ` +
          `Policy: do NOT spoof a browser UA to get around this. Re-route this source ` +
          `(IIF Python job) or drop it, and record the decision.`,
      );
    }

    throw new Error(`HTTP ${res.status} from ${u.host}${u.pathname}`);
  }

  throw new Error(
    `Exhausted ${maxRetries + 1} attempts for ${u.host}${u.pathname}: ${lastError?.message ?? "unknown error"}`,
  );
}

function backoffMs(attempt: number): number {
  const base = [2000, 8000, 30000][Math.min(attempt, 2)]!;
  return base + Math.floor(Math.random() * 1000); // jitter
}

/**
 * The server answered 200 and then cut the body off (2026-12-12: USAspending's search did this
 * to one answer of about 650 KB in six from a browser, and to every daily run of
 * usaspending_assistance from 2026-12-06; Node reports it as "terminated"). A caller can split
 * the request into smaller ones when even the retries below are cut.
 */
export class BodyCutError extends Error {
  constructor(message: string, readonly bytes: number) {
    super(message);
    this.name = "BodyCutError";
  }
}

/** Attempts to read one body before BodyCutError: the request is sent again each time. */
export const BODY_ATTEMPTS = 3;

/** True for an error raised while the body was being read: the connection closed early. */
export function isBodyReadError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { cause?: { code?: unknown } }).cause?.code;
  return /terminated|aborted|other side closed|premature close|ECONNRESET/i.test(err.message) ||
    (typeof code === "string" && /^(UND_ERR_|ECONNRESET)/.test(code));
}

/**
 * Text that starts like JSON but does not parse is a body cut short; anything else (an HTML
 * page answered with 200) is the source's own answer and is not asked again.
 */
export function looksCutShort(text: string): boolean {
  const t = text.trimStart();
  if (!(t.startsWith("{") || t.startsWith("["))) return false;
  try { JSON.parse(t); return false; } catch { return true; }
}

export async function fetchJson<T = unknown>(url: string | URL, opts: PoliteFetchOptions = {}): Promise<T> {
  const u = new URL(String(url));
  let last = "";
  let bytes = 0;
  for (let attempt = 0; attempt < BODY_ATTEMPTS; attempt++) {
    const res = await politeFetch(url, opts);
    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      if (!isBodyReadError(err)) throw err;
      last = err instanceof Error ? err.message : String(err);
      bytes = 0;
      if (attempt < BODY_ATTEMPTS - 1) await sleep(backoffMs(attempt));
      continue;
    }
    if (looksCutShort(text)) {
      last = `body cut short at ${text.length} characters`;
      bytes = text.length;
      if (attempt < BODY_ATTEMPTS - 1) await sleep(backoffMs(attempt));
      continue;
    }
    return JSON.parse(text) as T;
  }
  throw new BodyCutError(`body cut off by ${u.host}${u.pathname} on ${BODY_ATTEMPTS} attempts (last: ${last})`, bytes);
}

/**
 * The response itself, body unread, after the same pacing, retries and 403 policy. For files
 * too large to hold as one string (the EDGAR quarterly full index): read `res.body` as a stream.
 */
export async function fetchResponse(url: string | URL, opts: PoliteFetchOptions = {}): Promise<Response> {
  return politeFetch(url, opts);
}

export async function fetchText(url: string | URL, opts: PoliteFetchOptions = {}): Promise<string> {
  const res = await politeFetch(url, opts);
  return await res.text();
}
