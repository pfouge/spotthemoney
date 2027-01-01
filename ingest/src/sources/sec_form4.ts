// Source: SEC EDGAR — Form 4 (statement of changes in beneficial ownership). Keyless.
// Contract: integration contract §4.2 (companies/people/person_roles/filings/transactions),
// §3.1 (identity resolution), §3.2 (filings conventions + re-ingest rule), §3.5 (side mapping).
//
// COVERAGE (contract §4.2, binding): ticker-scoped until IIF Requirement A (market-wide
// list_recent_form4s via the EDGAR daily-index) exists. Phase-1 universe is the
// Congress-bought ticker set — see UNIVERSE below.
//
// XML PARSING (binding constraint: no XML library, per project policy — the ownership
// XML is machine-generated and structurally regular). This mirrors the proven IIF
// Python connector (plugins/sec-edgar/mcp/edgar_client.py, verified 2026-07-06):
//   - SEC's Form 4 XML wraps almost every leaf value in a nested <value> child
//     (e.g. <transactionShares><value>50000</value></transactionShares>), sometimes
//     with a sibling <footnoteId>. transactionCode is the one notable exception —
//     it is a direct text element with no <value> wrapper.
//   - Namespace prefixes (if present) are stripped by matching on local tag names only
//     (regex `(?:\w+:)?tag`), never assuming a specific prefix.
//   - isDirector/isOfficer are literal strings "true"/"1" in the wild.
//
// TICKER→CIK (verified against IIF edgar_client.py ticker_to_cik): company_tickers.json
// values keyed by ticker.upper() -> 10-digit zero-padded CIK, fetched once per run and
// cached. Class-share tickers: EDGAR uses a hyphen (BRK-B) where quotes/users often use
// a dot (BRK.B) or a space — try ticker as-is, then dot<->dash swapped each way, before
// giving up.
//
// LIST FILINGS gotcha (binding): EDGAR's `type=4` query param is a PREFIX match that
// also returns "4/A" (amendments) and "425" (merger communications, no ownership XML).
// We over-fetch then keep only entries whose filing-type is EXACTLY "4". EDGAR only honours
// count = 10/20/40/80/100 (anything else rounds DOWN: count=35 returned 20, seen 2026-10-05),
// so the daily pass asks for 40 and the history pass pages 100 at a time with `start=`.
//
// HISTORY PASS (2026-10-05): `sec_form4_history` (run by name only) walks each ticker's
// listing back to SEC_FORM4_HISTORY_SINCE (default HISTORY_FLOOR, 2025-10-01 — the start of
// the site's history, Peter 2026-10-05; first set to January 1, 2026), skips
// filings already stored, and stops cleanly when its time budget is spent. Re-run it until
// stats.history_complete is true; every run resumes where the last one stopped because
// stored accessions cost one listing request per 100, not a fetch each.
//
// PACING: SEC publishes a 10 requests/second fair-access limit; this module uses a 250 ms
// gap (4/s) via the http client's minGapMs exception.
//
// DAILY PASS GUARDS (2026-11-15, after SEC answered HTTP 503 for hours on a Sunday and the job
// was killed twice at 55 minutes, leaving two "running" rows and no stats):
//   - floor: listing entries filed before FORM4_FLOOR are ignored (a thinly traded ticker's
//     newest 40 reach back decades; one 2002 filing was fetched and quarantined every day);
//   - outage stop: SEC_FORM4_MAX_CONSECUTIVE_FAILURES (default 5) failed tickers or filings in
//     a row end the run as "failed" with its stats, in minutes instead of at the job timeout;
//     a filing that answers 404 (listed, folder not served yet) is no failure: it is counted
//     in stats.filings_not_yet_served and asked for again by the next run;
//   - budget: SEC_FORM4_MAX_MINUTES (default 40) ends a slow run cleanly as "partial"; the
//     universe is walked from a start point that moves each day (rotateByDay), so a run cut
//     short does not skip the same tickers every time.
//
// RE-INGEST RULE (contract §3.2): re-processing a filing deletes and reinserts its
// transactions rather than diffing — transactions have no natural key by design.
//
// APPROVAL GATE: filings.is_published stays FALSE for this (new) source until Peter
// reviews a sample — auto_approved review status, but not auto-published.

import { fetchJson, fetchText } from "../lib/http.js";
import { scrubDeep } from "../lib/sanitize.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import { archiveBytes } from "../lib/archive.js";
import { ingestSecCompanySize } from "./sec_company_size.js";
import { FORM4_FLOOR } from "@stm/shared";
import type { IngestRunResult } from "@stm/shared";

const SOURCE = "sec_form4";
// SEC_EDGAR_BASE is for tests against a local fake only (like FEC_API_BASE); never set it in a workflow.
export const SEC_BASE = (process.env.SEC_EDGAR_BASE ?? "https://www.sec.gov").replace(/\/$/, "");

const DEFAULT_USER_AGENT = "spotthemoney.com ingest (Peter Fougerousse <pfouge@gmail.com>)";

function userAgent(): string {
  return process.env.SEC_EDGAR_USER_AGENT ?? DEFAULT_USER_AGENT;
}

const SEC_GAP_MS = 250;
/** Options for every SEC request: honest UA + the published-limit pacing. */
export function sec(): { userAgent: string; minGapMs: number } {
  return { userAgent: userAgent(), minGapMs: SEC_GAP_MS };
}

// ──────────────────────────────────────────────────────────────────────────
// Ticker → CIK
// ──────────────────────────────────────────────────────────────────────────

interface CompanyTickerRow {
  ticker: string;
  cik_str: number | string;
  title: string;
}

/** Fetch + build a ticker(upper) -> 10-digit zero-padded CIK map. Fetched once per run. */
async function buildTickerCikMap(): Promise<Map<string, string>> {
  const data = await fetchJson<Record<string, CompanyTickerRow>>(
    `${SEC_BASE}/files/company_tickers.json`,
    sec(),
  );
  const map = new Map<string, string>();
  for (const row of Object.values(data)) {
    const ticker = String(row.ticker ?? "").toUpperCase().trim();
    if (!ticker) continue;
    const cikNum = Number(row.cik_str);
    if (!Number.isFinite(cikNum)) continue;
    map.set(ticker, String(cikNum).padStart(10, "0"));
  }
  return map;
}

/**
 * Resolve a ticker to a 10-digit zero-padded CIK, trying dot/dash variants
 * (EDGAR uses BRK-B where quotes use BRK.B).
 */
function resolveCik(map: Map<string, string>, ticker: string): string | null {
  const t = ticker.toUpperCase().trim();
  const candidates = [t, t.replace(/\./g, "-"), t.replace(/-/g, ".")];
  for (const cand of candidates) {
    const cik = map.get(cand);
    if (cik) return cik;
  }
  return null;
}

// ──────────────────────────────────────────────────────────────────────────
// Atom feed: list filings
// ──────────────────────────────────────────────────────────────────────────

interface FilingListEntry {
  accession: string;
  filingDate: string;
  filingType: string;
}

const ATOM_ENTRY_RE =
  /<accession-number>([^<]+)<\/accession-number>[\s\S]*?<filing-date>([^<]+)<\/filing-date>[\s\S]*?<filing-type>([^<]+)<\/filing-type>/g;

const LIST_PAGE = 100; // EDGAR's largest page
const LIST_MAX_PAGES = 30; // safety stop: 3,000 listing entries per ticker

/** Pull {accession, date, type} triples out of one atom page (all filing types). */
export function parseAtomEntries(xml: string): FilingListEntry[] {
  const out: FilingListEntry[] = [];
  for (const m of xml.matchAll(ATOM_ENTRY_RE)) {
    out.push({ accession: m[1]!.trim(), filingDate: m[2]!.trim(), filingType: m[3]!.trim() });
  }
  return out;
}

/**
 * Walk listing pages (newest first) and keep Form 4s. `type=4` is a PREFIX match at the
 * API level (also returns "4/A", "424B2", "425") — only filing-type EXACTLY "4" is kept.
 * With `since` (YYYY-MM-DD) the walk continues until a page reaches an older filing or runs
 * short; without it, the newest `limit` are returned from one page. `truncated` is true
 * when the page cap stopped a history walk before it reached `since`. `floor` (daily pass):
 * entries filed before that date are ignored, so the newest-40 page of a thinly traded ticker
 * cannot hand back a filing from years before the site's record starts.
 */
export async function collectForm4Entries(
  fetchPage: (start: number, count: number) => Promise<string>,
  opts: { limit: number; since?: string | null; floor?: string | null },
): Promise<{ entries: FilingListEntry[]; truncated: boolean }> {
  const out: FilingListEntry[] = [];
  if (!opts.since) {
    for (const e of parseAtomEntries(await fetchPage(0, 40))) {
      if (e.filingType !== "4") continue; // drop 4/A, 425, etc.
      if (opts.floor && e.filingDate < opts.floor) continue;
      out.push(e);
      if (out.length >= opts.limit) break;
    }
    return { entries: out, truncated: false };
  }
  for (let page = 0; page < LIST_MAX_PAGES; page++) {
    const all = parseAtomEntries(await fetchPage(page * LIST_PAGE, LIST_PAGE));
    let reachedOlder = false;
    for (const e of all) {
      if (e.filingDate < opts.since) { reachedOlder = true; continue; }
      if (e.filingType !== "4") continue;
      out.push(e);
      if (out.length >= opts.limit) return { entries: out, truncated: true };
    }
    if (reachedOlder || all.length < LIST_PAGE) return { entries: out, truncated: false };
  }
  return { entries: out, truncated: true };
}

async function listForm4Filings(
  cik: string,
  opts: { limit: number; since?: string | null; floor?: string | null },
): Promise<{ entries: FilingListEntry[]; truncated: boolean }> {
  return collectForm4Entries(
    (start, count) =>
      fetchText(
        `${SEC_BASE}/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=4&dateb=&owner=include` +
          `&start=${start}&count=${count}&output=atom`,
        sec(),
      ),
    opts,
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Ownership XML: locate + fetch
// ──────────────────────────────────────────────────────────────────────────

interface DirectoryItem {
  name?: string;
}
interface IndexJson {
  directory?: { item?: DirectoryItem[] };
}

/**
 * Locate the ownership XML for a filing via index.json: pick the first .xml name
 * containing "form" (case-insensitive), else the first .xml file. Returns null if
 * no XML file is present in the directory at all.
 */
async function findOwnershipXmlUrl(cik: string, accession: string): Promise<string | null> {
  const unpaddedCik = String(Number(cik));
  const accessionNoDashes = accession.replace(/-/g, "");
  const base = `${SEC_BASE}/Archives/edgar/data/${unpaddedCik}/${accessionNoDashes}`;
  const idx = await fetchJson<IndexJson>(`${base}/index.json`, sec());
  const items = idx.directory?.item ?? [];
  const xmlNames = items
    .map((it) => it.name ?? "")
    .filter((name) => name.toLowerCase().endsWith(".xml"));
  if (xmlNames.length === 0) return null;
  const pick = xmlNames.find((n) => n.toLowerCase().includes("form")) ?? xmlNames[0]!;
  return `${base}/${pick}`;
}

// ──────────────────────────────────────────────────────────────────────────
// Form 4 XML parsing (no XML library — regular, machine-generated structure)
// ──────────────────────────────────────────────────────────────────────────

interface ParsedTransaction {
  isDerivative: boolean;
  transactionDate: string | null;
  transactionCode: string | null;
  transactionShares: number | null;
  transactionPricePerShare: number | null;
  /** Shares owned following the transaction (postTransactionAmounts). */
  sharesOwnedAfter: number | null;
  /** D (direct) / I (indirect). */
  ownership: string | null;
  /** Ids of the footnotes referenced anywhere inside this row's block: upper-cased, unique, in document order. */
  noteIds: string[];
  /** Conversion or exercise price (derivative rows); null when the row states none. */
  exercisePrice: number | null;
  /** Shares of the underlying security; null when the row states none. */
  underlyingShares: number | null;
}

export interface ParsedForm4 {
  issuerCik: string | null;
  issuerName: string | null;
  issuerTradingSymbol: string | null;
  rptOwnerCik: string | null;
  rptOwnerName: string | null;
  isDirector: boolean;
  isOfficer: boolean;
  officerTitle: string | null;
  transactions: ParsedTransaction[];
  footnotes: string[];
  /** The id of each entry of `footnotes`, same order and length; null where the element has none. */
  footnoteIds: (string | null)[];
  /** Rule 10b5-1 trading-plan checkbox (EDGAR 23.1, April 2023+); null when the element is absent. */
  aff10b5One: boolean | null;
}

/**
 * Extract the text content of the first `<tag>...</tag>` in `xml`, matching local tag
 * names only (namespace prefixes like "ns1:tag" are tolerated but not required).
 * Restricting the search to `within` (a substring of xml) lets callers scope a lookup
 * to one block (e.g. one <nonDerivativeTransaction>) without a real DOM.
 */
function tagText(xml: string, tag: string): string | null {
  const re = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${tag}>`, "i");
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1]!.trim()) : null;
}

/** The five XML entities plus numeric refs — issuer names carry "&amp;" ("WELLS FARGO &amp; COMPANY"). */
export function decodeXmlEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Extract a leaf value that SEC wraps in a nested <value> element, e.g.
 * <transactionShares><value>50000</value></transactionShares>. Falls back to the
 * outer tag's own text if there is no nested <value> (schema is inconsistent about
 * which leaves get the wrapper — transactionCode notably does not).
 */
function tagValue(xml: string, tag: string): string | null {
  const outer = tagBlock(xml, tag);
  if (outer == null) return null;
  const nested = tagText(outer, "value");
  if (nested != null) return nested;
  const selfText = tagText(outer, tag);
  if (selfText != null) return selfText;
  const trimmed = outer.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Extract the full inner content (incl. child tags) of the first `<tag>...</tag>` block. */
function tagBlock(xml: string, tag: string): string | null {
  const re = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${tag}>`, "i");
  const m = xml.match(re);
  return m ? m[1]! : null;
}

/** Extract every top-level `<tag>...</tag>` block's inner content (repeated elements). */
function tagBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${tag}>`, "gi");
  const out: string[] = [];
  for (const m of xml.matchAll(re)) out.push(m[1]!);
  return out;
}

function boolFromToken(v: string | null): boolean {
  if (v == null) return false;
  const t = v.trim().toLowerCase();
  return t === "1" || t === "true";
}

function numOrNull(v: string | null): number | null {
  if (v == null || v.trim() === "") return null;
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
}

/**
 * A transaction date as YYYY-MM-DD, or null. XML Schema allows a date with a time-zone suffix,
 * and some filing agents write one ("2026-12-02-05:00", filer agent 0001477932, 2026-12-12).
 * The database driver could not read that form, so such a filing failed to store with
 * "Invalid time value". The suffix says nothing about the day itself and is dropped. Anything
 * that is not a real calendar date (2026-02-30, 2026-13-01, free text) is null: the row is
 * stored with no trade date rather than the whole filing being lost.
 */
export function isoDateOnly(v: string | null | undefined): string | null {
  if (v == null) return null;
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})(?:$|[T\sZ+-])/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function parseTransactionBlock(block: string, isDerivative: boolean): ParsedTransaction {
  // transactionCode lives inside <transactionCoding>, as direct text (no <value> wrapper).
  const codingBlock = tagBlock(block, "transactionCoding");
  const transactionCode = codingBlock ? tagText(codingBlock, "transactionCode") : null;

  // transactionDate, transactionShares, transactionPricePerShare all use the nested
  // <value> wrapper convention.
  const transactionDate = isoDateOnly(tagValue(block, "transactionDate"));
  const transactionShares = numOrNull(tagValue(block, "transactionShares"));
  const transactionPricePerShare = numOrNull(tagValue(block, "transactionPricePerShare"));

  const postBlock = tagBlock(block, "postTransactionAmounts");
  const sharesOwnedAfter = postBlock ? numOrNull(tagValue(postBlock, "sharesOwnedFollowingTransaction")) : null;
  const ownBlock = tagBlock(block, "ownershipNature");
  const ownership = ownBlock ? tagValue(ownBlock, "directOrIndirectOwnership") : null;

  const exercisePrice = numOrNull(tagValue(block, "conversionOrExercisePrice"));
  const underlying = tagBlock(block, "underlyingSecurity");
  const underlyingShares = underlying ? numOrNull(tagValue(underlying, "underlyingSecurityShares")) : null;

  return {
    isDerivative,
    transactionDate,
    transactionCode: transactionCode ? transactionCode.trim() : null,
    transactionShares,
    transactionPricePerShare,
    sharesOwnedAfter,
    ownership: ownership ? ownership.trim() : null,
    noteIds: footnoteRefs(block),
    exercisePrice,
    underlyingShares,
  };
}

/** The footnotes a block points at: every `<footnoteId id="F1"/>` inside it, whatever element carries it. */
function footnoteRefs(block: string): string[] {
  const out = new Set<string>();
  for (const m of block.matchAll(/<(?:\w+:)?footnoteId\b[^>]*?\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const id = (m[1] ?? m[2] ?? "").trim().toUpperCase();
    if (id) out.add(id);
  }
  return [...out];
}

/** The footnotes with their ids. Text and id are read from the same match, so dropping an empty note keeps the two aligned. */
function parseFootnotes(xml: string): { footnotes: string[]; footnoteIds: (string | null)[] } {
  const footnotes: string[] = [];
  const footnoteIds: (string | null)[] = [];
  const block = tagBlock(xml, "footnotes") ?? "";
  for (const m of block.matchAll(/<(?:\w+:)?footnote\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?footnote>/gi)) {
    const text = m[2]!.trim();
    if (!text) continue;
    const id = /(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1]!);
    footnotes.push(text);
    footnoteIds.push((id?.[1] ?? id?.[2] ?? "").trim() || null);
  }
  return { footnotes, footnoteIds };
}

/** Parse a Form 4 ownership XML document into the fields this job needs. */
export function parseForm4Xml(xml: string): ParsedForm4 {
  const issuerBlock = tagBlock(xml, "issuer");
  const issuerCik = issuerBlock ? tagText(issuerBlock, "issuerCik") : null;
  const issuerName = issuerBlock ? tagText(issuerBlock, "issuerName") : null;
  const issuerTradingSymbol = issuerBlock ? tagText(issuerBlock, "issuerTradingSymbol") : null;

  const ownerBlock = tagBlock(xml, "reportingOwner");
  let rptOwnerCik: string | null = null;
  let rptOwnerName: string | null = null;
  let isDirector = false;
  let isOfficer = false;
  let officerTitle: string | null = null;

  if (ownerBlock) {
    const ownerIdBlock = tagBlock(ownerBlock, "reportingOwnerId");
    if (ownerIdBlock) {
      rptOwnerCik = tagText(ownerIdBlock, "rptOwnerCik");
      rptOwnerName = tagText(ownerIdBlock, "rptOwnerName");
    }
    const relBlock = tagBlock(ownerBlock, "reportingOwnerRelationship");
    if (relBlock) {
      isDirector = boolFromToken(tagText(relBlock, "isDirector"));
      isOfficer = boolFromToken(tagText(relBlock, "isOfficer"));
      officerTitle = tagText(relBlock, "officerTitle");
    }
  }

  const transactions: ParsedTransaction[] = [
    ...tagBlocks(xml, "nonDerivativeTransaction").map((b) => parseTransactionBlock(b, false)),
    ...tagBlocks(xml, "derivativeTransaction").map((b) => parseTransactionBlock(b, true)),
  ];

  // Document-level Rule 10b5-1 checkbox (EDGAR 23.1). "true"/"1" → true, "false"/"0" → false.
  const aff = tagText(xml, "aff10b5One");
  const aff10b5One = aff == null ? null : boolFromToken(aff);

  const { footnotes, footnoteIds } = parseFootnotes(xml);

  return {
    issuerCik: issuerCik ? issuerCik.trim() : null,
    issuerName: issuerName ? issuerName.trim() : null,
    issuerTradingSymbol: issuerTradingSymbol ? issuerTradingSymbol.trim() : null,
    rptOwnerCik: rptOwnerCik ? rptOwnerCik.trim() : null,
    rptOwnerName: rptOwnerName ? rptOwnerName.trim() : null,
    isDirector,
    isOfficer,
    officerTitle: officerTitle ? officerTitle.trim() : null,
    transactions,
    footnotes,
    footnoteIds,
    aff10b5One,
  };
}

/**
 * Primary ticker from a Form 4 `issuerTradingSymbol`. Issuers with several classes list them all
 * ("LEN, LEN.B", "BRK.A / BRK.B", "GOOGL GOOG") and some file "NONE"/"N/A"; `securities.ticker`
 * and the /stocks/<ticker>/ URL need one clean symbol (2026-09-28 sample: "LEN, LEN.B" had
 * become a security row). Returns null when nothing usable is present so callers fall back to
 * the tracked ticker the filing was fetched for.
 */
export function primaryTicker(symbol: string | null | undefined): string | null {
  if (!symbol) return null;
  const whole = symbol.trim().toUpperCase();
  if (!whole || ["NONE", "N/A", "NA", "NULL"].includes(whole)) return null;
  const first = whole.split(/[,;\/\s]+/).map((s) => s.trim()).find((s) => s.length > 0) ?? "";
  if (!first || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(first) || ["NONE", "NA"].includes(first)) return null;
  return first;
}

/** Company profile slug: "NVIDIA CORP" → "nvidia-corp"; falls back to the CIK. */
export function slugifyCompany(name: string | null, cik: string): string {
  const base = (name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return base.length >= 2 ? base.slice(0, 80) : `cik-${cik}`;
}

// ──────────────────────────────────────────────────────────────────────────
// Mapping helpers (contract §3.5, §3.1)
// ──────────────────────────────────────────────────────────────────────────

/** Form 4 transaction code -> transactions.side, per contract §3.5. */
export function codeToSide(code: string | null): "buy" | "sell" | "exchange" | "option" | "other" {
  switch ((code ?? "").toUpperCase()) {
    case "P":
      return "buy";
    case "S":
    case "F":
    case "D":
      return "sell";
    case "C":
      return "exchange";
    case "M":
    case "X":
      return "option";
    default:
      return "other";
  }
}

/** lowercase-hyphen slug of a full name, per contract §3.1. */
export function slugifyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A Form 4 trade date later than the filing date cannot be true (found 2026-11-15: rows dated
 * up to 2027-05-27). Returns the date to store: null when it is in the future of the filing,
 * so the row stays but carries no impossible date (and no lag measured from it).
 */
export function guardFutureTxnDate(txnDate: string | null, filingDate: string | null): { date: string | null; nulled: boolean } {
  if (txnDate && filingDate && /^\d{4}-\d{2}-\d{2}/.test(txnDate) && /^\d{4}-\d{2}-\d{2}/.test(filingDate)
      && txnDate.slice(0, 10) > filingDate.slice(0, 10)) {
    return { date: null, nulled: true };
  }
  return { date: txnDate, nulled: false };
}

export function isoDateDiffDays(later: string | null, earlier: string | null): number | null {
  if (!later || !earlier) return null;
  const a = Date.parse(later);
  const b = Date.parse(earlier);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((a - b) / (24 * 60 * 60 * 1000));
}

// ──────────────────────────────────────────────────────────────────────────
// Writing one filing (shared by the daily pass and the market-wide index pass)
// ──────────────────────────────────────────────────────────────────────────

type Sql = ReturnType<typeof getDb>;

export interface StoreForm4Input {
  accession: string;
  filingDate: string;
  /** Stored as filings.source_url (the ownership XML for the daily pass, the filing index page for the index pass). */
  xmlUrl: string;
  /** The bytes archived to raw_documents (tracked filings only). */
  xmlText: string;
  parsed: ParsedForm4;
  /** The tracked ticker the filing was fetched for (daily pass); the tracked company's own ticker on the index pass; null when unknown. */
  ticker: string | null;
  /** The tracked issuer's 10-digit CIK. */
  cik: string | null;
  /**
   * false = the filing of a tracked company, written exactly as the daily pass always has.
   * true  = market-wide: a NEW company is created tracked = false, a NEW security is_active = false,
   *         existing companies / people / securities are left alone, the filing is scope 'market'
   *         (or 'tracked' if the company turns out to be tracked), no raw document is archived,
   *         and a person whose name slug is taken gets a CIK-suffixed slug instead of failing.
   */
  market: boolean;
  warn?: (message: string) => void;
}

export type StoreForm4Result =
  | { ok: false; reason: string }
  | {
      ok: true;
      scope: "tracked" | "market";
      /** false when a market filing was already stored (nothing written). */
      inserted: boolean;
      transactions: number;
      futureDatesNulled: number;
      archived: boolean;
      companyCreated: boolean;
      personCreated: boolean;
      securityCreated: boolean;
    };

function padCik10(s: string | null | undefined): string | null {
  const v = (s ?? "").trim();
  if (!v) return null;
  return /^\d{1,10}$/.test(v) ? v.padStart(10, "0") : v;
}

/**
 * Write one parsed Form 4: company, person, insider role, security, filing and its transactions.
 * The tracked path (market = false) is the daily pass's code moved here unchanged (2026-11-16) so
 * the market-wide index pass can reuse it.
 */
export async function storeForm4Filing(sql: Sql, input: StoreForm4Input): Promise<StoreForm4Result> {
  const { parsed, ticker, cik, market } = input;
  const clean = scrubDeep({
    accession: input.accession,
    filingDate: input.filingDate,
    xmlUrl: input.xmlUrl,
    issuerCik: parsed.issuerCik,
    issuerName: parsed.issuerName,
    issuerTradingSymbol: parsed.issuerTradingSymbol ?? ticker,
    rptOwnerCik: parsed.rptOwnerCik,
    rptOwnerName: parsed.rptOwnerName,
    isDirector: parsed.isDirector,
    isOfficer: parsed.isOfficer,
    officerTitle: parsed.officerTitle,
    transactions: parsed.transactions,
    footnotes: parsed.footnotes,
    footnoteIds: parsed.footnoteIds,
    aff10b5One: parsed.aff10b5One,
  });

  // companies: upsert on cik (0001 unique).
  const companyCik = (market ? padCik10(clean.issuerCik) : clean.issuerCik) ?? cik;
  if (!companyCik) return { ok: false, reason: "no issuer CIK" };
  // One clean symbol for companies.primary_ticker / securities.ticker. When the filing is
  // the tracked issuer's own (issuerCik === cik) the tracked ticker wins so multi-class
  // issuers keep the symbol we track; otherwise (tracked company filing as a 10% owner of
  // another issuer) the issuer's first listed symbol is used.
  const secTicker = (companyCik === cik ? ticker : null) ?? primaryTicker(clean.issuerTradingSymbol) ?? ticker;
  // slug: set once (never regenerated — it is a public URL); a collision falls back
  // to the CIK-based slug so two differently-named issuers never share a URL.
  const companySlug = slugifyCompany(clean.issuerName, companyCik);
  let companyId: number;
  let scope: "tracked" | "market" = "tracked";
  let companyCreated = false;
  if (market) {
    const made = await sql`
      insert into companies (name, cik, primary_ticker, slug, tracked)
      values (${clean.issuerName ?? secTicker ?? companyCik}, ${companyCik}, ${secTicker},
              case when exists (select 1 from companies c2 where c2.slug = ${companySlug} and c2.cik <> ${companyCik})
                   then ${`cik-${companyCik}`} else ${companySlug} end, false)
      on conflict (cik) do nothing
      returning id
    `;
    companyCreated = made.length > 0;
    const [row] = await sql`select id, tracked from companies where cik = ${companyCik}`;
    companyId = Number(row!.id);
    scope = row!.tracked ? "tracked" : "market";
  } else {
    const [company] = await sql`
      insert into companies (name, cik, primary_ticker, slug)
      values (${clean.issuerName ?? secTicker ?? companyCik}, ${companyCik}, ${secTicker},
              case when exists (select 1 from companies c2 where c2.slug = ${companySlug} and c2.cik <> ${companyCik})
                   then ${`cik-${companyCik}`} else ${companySlug} end)
      on conflict (cik) do update
        set name = excluded.name,
            primary_ticker = excluded.primary_ticker,
            slug = coalesce(companies.slug, excluded.slug),
            tracked = true
      returning id, (xmax = 0) as inserted
    `;
    companyId = company!.id as number;
    companyCreated = Boolean(company!.inserted);
  }

  // people: upsert on cik (0005 partial unique index). A new person whose name-based slug is
  // taken by someone else gets the CIK appended (both paths; until 2026-12-12 the tracked path
  // quarantined the filing instead and lost it).
  let personId: number;
  let personCreated = false;
  try {
    const slug = slugifyName(clean.rptOwnerName ?? "");
    if (market) {
      const ownerCik = padCik10(clean.rptOwnerCik);
      if (!ownerCik) return { ok: false, reason: "reporting owner has no CIK" };
      if (!clean.rptOwnerName) return { ok: false, reason: "reporting owner has no name" };
      const base = slug || `person-${ownerCik}`;
      const made = await sql`
        insert into people (full_name, cik, slug)
        values (${clean.rptOwnerName}, ${ownerCik}, (case when exists (select 1 from people p2 where p2.slug = ${base}::citext)
                                                          then ${`${base}-${ownerCik}`} else ${base} end)::citext)
        on conflict (cik) where cik is not null do nothing
        returning id
      `;
      personCreated = made.length > 0;
      const [row] = await sql`select id from people where cik = ${ownerCik}`;
      personId = Number(row!.id);
    } else {
      // A new person whose name another person already uses gets the CIK after the slug, as on
      // the market-wide path (2026-12-12: three filings were lost to "duplicate key" before).
      // A person already on file keeps the slug it has: only the name is updated.
      const ownerCik = clean.rptOwnerCik ?? null;
      const base = slug || (ownerCik ? `person-${ownerCik}` : "person");
      const [person] = await sql`
        insert into people (full_name, cik, slug)
        values (${clean.rptOwnerName}, ${ownerCik},
                (case when exists (select 1 from people p2 where p2.slug = ${base}::citext
                                     and p2.cik is distinct from ${ownerCik})
                      then ${`${base}-${ownerCik ?? clean.accession}`} else ${base} end)::citext)
        on conflict (cik) where cik is not null do update
          set full_name = excluded.full_name
        returning id, (xmax = 0) as inserted
      `;
      personId = person!.id as number;
      personCreated = Boolean(person!.inserted);
    }
  } catch (err) {
    return { ok: false, reason: `person upsert failed (likely slug collision): ${err instanceof Error ? err.message : String(err)}` };
  }

  // person_roles: ensure one insider role row for this person+company.
  const [existingRole] = await sql`
    select id from person_roles
    where person_id = ${personId} and company_id = ${companyId} and role_kind = 'insider'
    limit 1
  `;
  if (!existingRole) {
    await sql`
      insert into person_roles (person_id, role_kind, company_id, officer_title, is_director)
      values (${personId}, 'insider', ${companyId}, ${clean.officerTitle}, ${clean.isDirector})
    `;
  }

  // securities: upsert on (ticker, type='equity'). Market-wide: create inactive, leave existing alone.
  let securityId: number | null = null;
  let securityCreated = false;
  if (market) {
    const sym = primaryTicker(clean.issuerTradingSymbol);
    if (sym) {
      const made = await sql`
        insert into securities (ticker, type, company_id, is_active)
        values (${sym}, 'equity', ${companyId}, false)
        on conflict (ticker, type) do nothing
        returning id
      `;
      securityCreated = made.length > 0;
      const [s] = await sql`select id, company_id from securities where type = 'equity' and ticker = ${sym}`;
      // A ticker that belongs to another company stays unlinked rather than being re-pointed.
      if (s && (s.company_id == null || Number(s.company_id) === companyId)) securityId = Number(s.id);
    }
  } else if (secTicker) {
    const [security] = await sql`
      insert into securities (ticker, type, company_id)
      values (${secTicker}, 'equity', ${companyId})
      on conflict (ticker, type) do update
        set company_id = excluded.company_id
      returning id, (xmax = 0) as inserted
    `;
    securityId = security!.id as number;
    securityCreated = Boolean(security!.inserted);
  }

  // filings: upsert on (source, external_id). Not auto-published — new-source
  // approval gate until Peter reviews a sample.
  const payload = {
    accession: clean.accession,
    issuer: {
      cik: clean.issuerCik,
      name: clean.issuerName,
      ticker: clean.issuerTradingSymbol,
    },
    owner: {
      cik: clean.rptOwnerCik,
      name: clean.rptOwnerName,
    },
    relationship: {
      isDirector: clean.isDirector,
      isOfficer: clean.isOfficer,
      officerTitle: clean.officerTitle,
    },
    footnotes: clean.footnotes,
    footnoteIds: clean.footnoteIds,
    aff10b5One: clean.aff10b5One,
    transactions: clean.transactions.map((t) => ({
      code: t.transactionCode, date: t.transactionDate, shares: t.transactionShares,
      price: t.transactionPricePerShare, sharesOwnedAfter: t.sharesOwnedAfter,
      ownership: t.ownership, isDerivative: t.isDerivative,
      noteIds: t.noteIds, exercisePrice: t.exercisePrice, underlyingShares: t.underlyingShares,
    })),
  };

  let filingId: number;
  if (market) {
    const [filing] = await sql`
      insert into filings (
        source, external_id, filer_person_id, filer_company_id,
        filed_at, source_url, confidence, review, is_published, payload, scope
      )
      values (
        'sec_form4', ${clean.accession}, ${personId}, ${companyId},
        ${clean.filingDate}, ${clean.xmlUrl}, 1.0, 'auto_approved', false, ${sql.json(payload)}, ${scope}
      )
      on conflict (source, external_id) do nothing
      returning id
    `;
    if (!filing) {
      return { ok: true, scope, inserted: false, transactions: 0, futureDatesNulled: 0, archived: false, companyCreated, personCreated, securityCreated };
    }
    filingId = filing.id as number;
  } else {
    const [filing] = await sql`
      insert into filings (
        source, external_id, filer_person_id, filer_company_id,
        filed_at, source_url, confidence, review, is_published, payload, scope
      )
      values (
        'sec_form4', ${clean.accession}, ${personId}, ${companyId},
        ${clean.filingDate}, ${clean.xmlUrl}, 1.0, 'auto_approved', false, ${sql.json(payload)}, 'tracked'
      )
      on conflict (source, external_id) do update
        set scope = 'tracked',
            filed_at = excluded.filed_at,
            source_url = excluded.source_url,
            payload = excluded.payload
      returning id
    `;
    filingId = filing!.id as number;
  }

  // Raw-filing archive (roadmap B.6): the ownership XML we just parsed, keyed by URL.
  // Never fatal — a storage failure records the hash and moves on. Market-wide filings are not
  // archived (tens of thousands of documents nobody displays yet).
  let archived = false;
  if (!market) {
    try {
      const arch = await archiveBytes(sql, {
        source: "sec_form4", sourceUrl: input.xmlUrl, bytes: new TextEncoder().encode(input.xmlText),
        contentType: "application/xml", filingId,
      });
      if (arch.stored) archived = true;
    } catch (err) {
      input.warn?.(`archive failed for ${input.accession}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Re-ingest rule (contract §3.2): transactions have no natural key —
  // delete and reinsert fresh on every (re-)ingest of this filing.
  await sql`delete from transactions where filing_id = ${filingId}`;

  let futureDatesNulled = 0;
  let transactions = 0;
  for (const txn of clean.transactions) {
    const side = codeToSide(txn.transactionCode);
    const guarded = guardFutureTxnDate(txn.transactionDate, clean.filingDate);
    if (guarded.nulled) futureDatesNulled++;
    const lagDays = isoDateDiffDays(clean.filingDate, guarded.date);
    await sql`
      insert into transactions (
        filing_id, person_id, security_id, side, txn_code, is_derivative,
        txn_date, disclosed_at, shares, price, disclosure_lag_days,
        confidence, review, is_10b5_1, owner_type, asset_type
      )
      values (
        ${filingId}, ${personId}, ${securityId}, ${side}, ${txn.transactionCode}, ${txn.isDerivative},
        ${guarded.date}, ${clean.filingDate}, ${txn.transactionShares}, ${txn.transactionPricePerShare}, ${lagDays},
        1.0, 'auto_approved', ${clean.aff10b5One}, ${txn.ownership === "I" ? "indirect" : "self"},
        ${txn.isDerivative ? "derivative" : "stock"}
      )
    `;
    transactions++;
  }
  return { ok: true, scope, inserted: true, transactions, futureDatesNulled, archived, companyCreated, personCreated, securityCreated };
}

// ──────────────────────────────────────────────────────────────────────────
// Main job
// ──────────────────────────────────────────────────────────────────────────

/** The site's history starts here (Peter, 2026-10-05). */
export const HISTORY_FLOOR = FORM4_FLOOR;

/**
 * The same list, started from a point that moves by one stride each UTC day. A daily run that
 * is cut short (budget or outage) then leaves a different tail unread each day instead of
 * never reaching the same tickers.
 */
export function rotateByDay<T>(items: T[], now: Date = new Date()): T[] {
  if (items.length < 2) return items.slice();
  const day = Math.floor(now.getTime() / 86_400_000);
  const start = (day * 211) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

/** Counts failures in a row; `tripped` once `limit` is reached. Any success resets it. */
export function outageCounter(limit: number): { fail(): void; ok(): void; readonly tripped: boolean; readonly count: number } {
  let n = 0;
  return {
    fail() { n++; },
    ok() { n = 0; },
    get tripped() { return limit > 0 && n >= limit; },
    get count() { return n; },
  };
}

/**
 * True when a request failed because the SEC answered "not found" (the http layer's message is
 * "HTTP 404 from <host><path>"). A 404 is an answer, so it is no sign of an outage.
 */
export function isNotFound(message: string): boolean {
  return /^HTTP 404 from /.test(message);
}

export interface Form4RunOptions {
  /** History pass: walk each ticker's listing back to this date (YYYY-MM-DD). */
  since?: string;
  /** Stop cleanly once this much wall-clock time is spent (the workflow job has 55 minutes). */
  budgetMs?: number;
}

/** History pass, run by name (`npm run ingest -- sec_form4_history`); see the header. */
export function ingestSecForm4History(): Promise<IngestRunResult> {
  const since = process.env.SEC_FORM4_HISTORY_SINCE ?? HISTORY_FLOOR;
  const budgetMin = Number(process.env.SEC_FORM4_HISTORY_BUDGET_MIN ?? 42);
  return ingestSecForm4({ since, budgetMs: budgetMin * 60_000 });
}

export async function ingestSecForm4(opts: Form4RunOptions = {}): Promise<IngestRunResult> {
  const sql = getDb();
  const history = Boolean(opts.since);
  // A history pass touches thousands of filings, so its circuit breaker sits higher.
  const ctx = createRunContext(SOURCE, history ? 300 : 50);
  const startedAt = Date.now();
  // The daily pass has a budget too (see DAILY PASS GUARDS in the header); 0 switches it off.
  const dailyBudgetMin = Number(process.env.SEC_FORM4_MAX_MINUTES ?? 40);
  const budgetMs = opts.budgetMs ?? (Number.isFinite(dailyBudgetMin) && dailyBudgetMin > 0 ? dailyBudgetMin * 60_000 : null);
  const overBudget = () => budgetMs != null && Date.now() - startedAt > budgetMs;
  const outageLimit = Number(process.env.SEC_FORM4_MAX_CONSECUTIVE_FAILURES ?? 5);
  const outage = outageCounter(Number.isFinite(outageLimit) ? outageLimit : 5);
  let lastFailure = "";

  const maxFilingsPerTicker = history
    ? Number(process.env.SEC_FORM4_HISTORY_MAX_PER_TICKER ?? 2000)
    : Number(process.env.SEC_MAX_FILINGS_PER_TICKER ?? 10);

  // Universe: distinct active tickers from securities (equity/etf/adr) UNION
  // env SEC_EDGAR_TICKERS (comma-separated). Phase-1 fallback universe is the
  // Congress-bought ticker set (contract §4.2 coverage note).
  const dbTickerRows = await sql`
    select distinct ticker from securities
    where type in ('equity','etf','adr') and is_active = true
  `;
  const dbTickers = dbTickerRows.map((r) => String(r.ticker).toUpperCase());
  const envTickers = (process.env.SEC_EDGAR_TICKERS ?? "")
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);
  const allTickers = Array.from(new Set([...dbTickers, ...envTickers])).sort();
  // History walks in a fixed order (it resumes by skipping what is stored); daily rotates.
  const universe = history ? allTickers : rotateByDay(allTickers);

  if (universe.length === 0) {
    ctx.warn(
      "no ticker universe configured — no-op (Phase-1 universe is the Congress-bought ticker set)",
    );
    return {
      source: SOURCE,
      rowsSeen: 0,
      rowsChanged: 0,
      status: "success",
      stats: ctx.stats(),
    };
  }

  const tickerCikMap = await buildTickerCikMap();

  let tickersProcessed = 0;
  let tickersUnresolved = 0;
  const unresolvedSample: string[] = [];
  let filingsFetched = 0;
  let filingsSkippedExisting = 0;
  let filingsQuarantined = 0;
  let filingsNotYetServed = 0;
  const notYetServedSample: string[] = [];
  let transactionsWritten = 0;
  let futureDatesNulled = 0;
  let documentsArchived = 0;
  let stoppedOnBudget = false;
  let tickersTruncated = 0;

  for (const ticker of universe) {
    if (overBudget()) { stoppedOnBudget = true; break; }
    if (outage.tripped) break;
    let failuresThisTicker = 0;
    try {
      const cik = resolveCik(tickerCikMap, ticker);
      if (!cik) {
        // Not a failure: funds, ETFs, foreign listings and delisted names that members of
        // Congress trade have no SEC company CIK. They used to be quarantined, and once the
        // tracked set grew past 50 such tickers the circuit breaker failed every daily run
        // (first seen 2026-10-05, "52 rows quarantined"). Count them, name a sample, move on.
        tickersUnresolved++;
        if (unresolvedSample.length < 40) unresolvedSample.push(ticker);
        continue;
      }

      const listing = await listForm4Filings(cik, { limit: maxFilingsPerTicker, since: opts.since ?? null, floor: history ? null : FORM4_FLOOR });
      // Oldest first on a history pass, so a budget stop mid-ticker leaves no gap behind it.
      const entries = history ? [...listing.entries].reverse() : listing.entries;
      if (history && listing.truncated) tickersTruncated++;
      filingsFetched += entries.length;
      if (entries.length === 0) {
        tickersProcessed++;
        continue;
      }

      const accessions = entries.map((e) => e.accession);
      const existingRows = await sql`
        select external_id from filings
        where source = 'sec_form4' and external_id = any(${accessions})
      `;
      const existingSet = new Set(existingRows.map((r) => r.external_id as string));

      for (const entry of entries) {
        if (existingSet.has(entry.accession)) {
          filingsSkippedExisting++;
          continue;
        }
        if (overBudget()) { stoppedOnBudget = true; break; }
        if (outage.tripped) break;
        if (!ctx.markSeen(entry.accession)) continue;
        ctx.rowsSeen++;

        try {
          const xmlUrl = await findOwnershipXmlUrl(cik, entry.accession);
          if (!xmlUrl) {
            filingsQuarantined++;
            ctx.quarantine(entry.accession, "no ownership XML found in filing index.json");
            continue;
          }

          const xmlText = await fetchText(xmlUrl, sec());
          let parsed: ParsedForm4;
          try {
            parsed = parseForm4Xml(xmlText);
          } catch (err) {
            filingsQuarantined++;
            ctx.quarantine(
              entry.accession,
              `unparseable Form 4 XML: ${err instanceof Error ? err.message : String(err)}`,
            );
            continue;
          }

          if (!parsed.issuerCik && !parsed.issuerName) {
            filingsQuarantined++;
            ctx.quarantine(entry.accession, "parsed XML missing issuer identity");
            continue;
          }
          if (!parsed.rptOwnerName) {
            filingsQuarantined++;
            ctx.quarantine(entry.accession, "parsed XML missing reporting owner name");
            continue;
          }

          const stored = await storeForm4Filing(sql, {
            accession: entry.accession,
            filingDate: entry.filingDate,
            xmlUrl,
            xmlText,
            parsed,
            ticker,
            cik,
            market: false,
            warn: (m) => ctx.warn(m),
          });
          if (!stored.ok) {
            filingsQuarantined++;
            ctx.quarantine(entry.accession, stored.reason);
            continue;
          }
          if (stored.archived) documentsArchived++;
          futureDatesNulled += stored.futureDatesNulled;
          transactionsWritten += stored.transactions;
          ctx.rowsChanged += stored.transactions;
          outage.ok();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (isNotFound(message)) {
            // The listing names a filing a few minutes before its folder is served: on a busy
            // afternoon one filer's five new Form 4s answered 404 in a row and ended two runs as
            // "SEC EDGAR is not answering" (2026-11-23). Nothing is stored, so the next run asks
            // again. Not an outage, and not a quarantine (40 of them would trip that breaker).
            filingsNotYetServed++;
            if (notYetServedSample.length < 20) notYetServedSample.push(entry.accession);
            continue;
          }
          filingsQuarantined++;
          failuresThisTicker++;
          outage.fail();
          lastFailure = message;
          ctx.quarantine(
            entry.accession,
            `per-filing failure: ${lastFailure}`,
          );
        }
      }

      if (stoppedOnBudget || outage.tripped) break;
      tickersProcessed++;
      if (failuresThisTicker === 0) outage.ok();
    } catch (err) {
      // One ticker's hard failure quarantines that ticker and continues (does not
      // kill the run) — until several fail in a row, which is the SEC not answering.
      outage.fail();
      lastFailure = err instanceof Error ? err.message : String(err);
      ctx.quarantine(ticker, `ticker-level failure: ${lastFailure}`);
    }
  }
  const stoppedOnOutage = outage.tripped;

  // Company size (shares outstanding / public float) rides along with the daily pass: same
  // agency, a dozen requests, and it needs the companies this pass has just written. It has
  // its own source code (`sec_company_size`) for running by hand. Never fails this run.
  if (!history && !stoppedOnOutage && !stoppedOnBudget) {
    try {
      const size = await ingestSecCompanySize();
      ctx.extra["company_size_rows"] = size.rowsSeen;
    } catch (err) {
      ctx.warn(`company size refresh failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Market-wide filings (sec_form4_bulk) whose issuer now has an active security join the
  // tracked set. Never fails this run.
  try {
    ctx.extra["market_filings_promoted"] = Number((await sql`select promote_market_scope() as n`)[0]?.n ?? 0);
  } catch (err) {
    ctx.warn(`promote_market_scope failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  ctx.extra["tickers_in_universe"] = universe.length;
  ctx.extra["tickers_processed"] = tickersProcessed;
  ctx.extra["tickers_unresolved"] = tickersUnresolved;
  ctx.extra["tickers_unresolved_sample"] = unresolvedSample;
  if (tickersUnresolved > 0) console.log(`${SOURCE}: ${tickersUnresolved} tracked ticker(s) have no SEC company CIK (funds, ETFs, foreign or delisted), e.g. ${unresolvedSample.slice(0, 12).join(", ")}`);
  ctx.extra["filings_fetched"] = filingsFetched;
  ctx.extra["filings_skipped_existing"] = filingsSkippedExisting;
  ctx.extra["filings_quarantined"] = filingsQuarantined;
  ctx.extra["filings_not_yet_served"] = filingsNotYetServed;
  if (filingsNotYetServed > 0) {
    ctx.extra["filings_not_yet_served_sample"] = notYetServedSample;
    console.log(`${SOURCE}: ${filingsNotYetServed} listed filing(s) answered 404 (not served yet); the next run asks again, e.g. ${notYetServedSample.slice(0, 6).join(", ")}`);
  }
  ctx.extra["transactions_written"] = transactionsWritten;
  ctx.extra["future_dates_nulled"] = futureDatesNulled;
  ctx.extra["documents_archived"] = documentsArchived;
  ctx.extra["max_filings_per_ticker"] = maxFilingsPerTicker;
  if (history) {
    ctx.extra["history_since"] = opts.since;
    ctx.extra["history_complete"] = !stoppedOnBudget && !stoppedOnOutage && tickersTruncated === 0;
    ctx.extra["stopped_on_budget"] = stoppedOnBudget;
    ctx.extra["tickers_remaining"] = universe.length - tickersProcessed - tickersUnresolved;
    ctx.extra["tickers_truncated"] = tickersTruncated;
    ctx.extra["minutes"] = Math.round((Date.now() - startedAt) / 6000) / 10;
  }

  if (!history) {
    ctx.extra["stopped_on_budget"] = stoppedOnBudget;
    ctx.extra["tickers_remaining"] = universe.length - tickersProcessed - tickersUnresolved;
    ctx.extra["minutes"] = Math.round((Date.now() - startedAt) / 6000) / 10;
  }
  ctx.extra["stopped_on_outage"] = stoppedOnOutage;

  // "partial" means "stopped on the budget". For the history pass that is "run me again" (the
  // backfill workflow chains on it); for the daily pass the next day's run picks up the rest
  // from a different start point. Unresolved tickers never make a run partial.
  // An outage stop is a failure: the runner exits 1, the retry job tries once more, and the
  // freshness check warns while a good run is under 48 hours old.
  const status: IngestRunResult["status"] = stoppedOnOutage ? "failed" : stoppedOnBudget ? "partial" : "success";

  return {
    source: SOURCE,
    rowsSeen: ctx.rowsSeen,
    rowsChanged: ctx.rowsChanged,
    status,
    ...(stoppedOnOutage
      ? { error: `SEC EDGAR is not answering: ${outage.count} requests in a row failed after retries (last: ${lastFailure.slice(0, 160)}); stopped after ${tickersProcessed} of ${universe.length} tickers` }
      : {}),
    stats: ctx.stats(),
  };
}

// Allow running directly: `npm run ingest -- sec_form4`
if (import.meta.url === `file://${process.argv[1]}`) {
  ingestSecForm4()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => {
      console.error(`✗ ${SOURCE} failed:`, e.message);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
