// Google Analytics 4 events (Peter, 2026-11-29: measurement first). Every event the site sends
// goes through track() here; nothing else calls gtag with an event. Pure, so
// scripts/track.test.ts can test it without a browser; web/src/scripts/track.ts wires it to the page.
//
// What is sent, and only this (/privacy/#google-analytics says so; keep the two in step):
//   signal_click         ticker, rank           a click on the homepage signal (not built yet)
//   weekly_signup_start  -                      the weekly email's form opened (not built yet)
//   weekly_signup_done   -                      the weekly email's sign-up finished (not built yet)
//   share                method, page_type      a Share-menu button (method = which button)
//   csv_download         file                   a CSV file saved (path, or the name of a screener's file)
//   filing_outbound      source                 a link to an original filing (sec, house, senate, lda, fec, usaspending)
// Never a shared link, a recipient, typed text or an account identifier.
//
// track() does nothing when gtag is absent (embeds; GA switched off; a browser driven by
// automation, see Analytics.astro) or when navigator.webdriver is true.

export type TrackEvent = "signal_click" | "weekly_signup_start" | "weekly_signup_done" | "share" | "csv_download" | "filing_outbound";
export const TRACK_EVENTS: readonly TrackEvent[] = ["signal_click", "weekly_signup_start", "weekly_signup_done", "share", "csv_download", "filing_outbound"];
export type FilingSource = "sec" | "house" | "senate" | "lda" | "fec" | "usaspending";
export type TrackParams = Record<string, string | number | undefined | null>;

export interface TrackEnv {
  /** window.gtag, if the page loaded Google Analytics. */
  gtag?: unknown;
  /** navigator.webdriver: true in a browser driven by automation. */
  webdriver?: boolean;
  /** A dev build: say in the console why an event was not sent. */
  dev?: boolean;
  log?: (msg: string) => void;
}

/** GA4 keeps at most 100 characters of a parameter value. */
export const PARAM_MAX = 100;

export function cleanParams(params: TrackParams): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    if (typeof v === "number") { if (Number.isFinite(v)) out[k] = v; continue; }
    const s = String(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, PARAM_MAX);
    if (s) out[k] = s;
  }
  return out;
}

/** Sends one event. Returns true when it was handed to gtag. */
export function track(name: TrackEvent, params: TrackParams, env: TrackEnv): boolean {
  const skip = (why: string): false => { if (env.dev) (env.log ?? console.debug)(`[track] ${name} not sent: ${why}`); return false; };
  if (env.webdriver === true) return skip("navigator.webdriver is true");
  if (typeof env.gtag !== "function") return skip("no gtag on this page");
  try { (env.gtag as (...a: unknown[]) => void)("event", name, cleanParams(params)); return true; }
  catch { return skip("gtag threw"); }
}

const isHost = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** The agency an outbound link to an original filing goes to, or null for any other link. */
export function filingSource(href: string | null | undefined, base: string): FilingSource | null {
  if (!href) return null;
  let u: URL;
  try { u = new URL(href, base); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (isHost(host, "sec.gov")) return "sec";
  // lda.senate.gov (the old address of the lobbying database) is lobbying, not the Senate's own reports
  if (isHost(host, "lda.gov") || isHost(host, "lda.senate.gov")) return "lda";
  if (isHost(host, "house.gov")) return "house";
  if (isHost(host, "senate.gov")) return "senate";
  if (isHost(host, "fec.gov")) return "fec";
  if (isHost(host, "usaspending.gov")) return "usaspending";
  return null;
}

/**
 * The file a click saves as CSV, or null. A link to a .csv file on this site gives its path
 * (/downloads/congress/jane-doe.csv: the folder says which kind of file); a link to a file made in
 * the browser (the screeners' "Download these rows": blob: or data: with a download name ending
 * .csv) gives that name. A link to another site's CSV is not counted.
 */
export function csvFile(href: string | null | undefined, download: string | null | undefined, base: string): string | null {
  let u: URL | null = null, b: URL;
  try { b = new URL(base); } catch { return null; }
  try { if (href) u = new URL(href, b); } catch { u = null; }
  if (u && (u.protocol === "http:" || u.protocol === "https:")) {
    return u.origin === b.origin && /\.csv$/i.test(u.pathname) ? u.pathname : null;
  }
  const name = (download ?? "").trim();
  return /\.csv$/i.test(name) ? name.split(/[\\/]/).pop()! : null;
}
