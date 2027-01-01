// Trade journal (/journal/, item 22): every rule and every sum, pure, shared by the page script,
// the Worker action (lib/account-actions.ts) and the tests (scripts/journal.test.ts). The database
// function journal_save (migration 0049) checks the same rules again. Nothing here knows a current
// price: an open trade has no gain until the person records the exit.
import { toCsv, type Column } from "./csv";

export const JOURNAL_PATH = "/journal/";
export const JOURNAL_MAX_ENTRIES = 500;
export const JOURNAL_NOTES_MAX = 2000;
export const JOURNAL_REF_MAX = 300;
export const JOURNAL_MIN_DATE = "1990-01-01";
export const JOURNAL_TICKER_RE = /^[A-Z0-9.-]{1,12}$/;
/** Plain decimals only: up to 12 digits before the point and 8 after. No sign, exponent or comma. */
export const JOURNAL_NUMBER_RE = /^\d{1,12}(\.\d{1,8})?$/;
export const JOURNAL_SIDES = ["long", "short"] as const;
export type Side = (typeof JOURNAL_SIDES)[number];
export const JOURNAL_SOURCE_KINDS = ["setup", "filing", "screen", "other"] as const;
export type SourceKind = (typeof JOURNAL_SOURCE_KINDS)[number];
export const SOURCE_KIND_LABEL: Record<SourceKind, string> = { setup: "Setup", filing: "Filing", screen: "Screen", other: "Other" };
export const JOURNAL_NOTICE = "A private notebook. This site does not connect to a broker and places no trades.";

const REF_CHARS = "[A-Za-z0-9._~!$&'()*+,;=:@%/?#-]*";
const SITE_REF = new RegExp(`^/(?!/)${REF_CHARS}$`);
const FILING_REF = new RegExp(`^https://([a-z0-9-]+\\.)*(sec|house|senate)\\.gov(/${REF_CHARS})?$`);
/** A page path on this site, or an https address of sec.gov, house.gov or senate.gov. Only these become links. */
export const isSourceRef = (v: unknown): v is string => typeof v === "string" && v.length <= JOURNAL_REF_MAX && (SITE_REF.test(v) || FILING_REF.test(v));

/** What is sent to journal_save: numbers stay the text the person typed, so nothing is rounded on the way. */
export interface EntryInput {
  id: string | null; ticker: string; side: Side; entry_date: string; entry_price: string; shares: string;
  stop_price: string | null; target_price: string | null; exit_date: string | null; exit_price: string | null;
  notes: string; source_kind: SourceKind | null; source_ref: string | null;
}
/** One entry as journal_list returns it. */
export interface Entry {
  id: string; ticker: string; side: Side; entry_date: string; entry_price: number; shares: number;
  stop_price: number | null; target_price: number | null; exit_date: string | null; exit_price: number | null;
  notes: string; source_kind: SourceKind | null; source_ref: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const realDate = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** A cleaned entry, or the sentence that says what is wrong with it. `today` is YYYY-MM-DD (UTC). */
export function cleanEntry(raw: Record<string, unknown>, today: string): EntryInput | string {
  const id = text(raw.id) || null;
  if (id && !UUID.test(id)) return "No such entry.";
  const ticker = text(raw.ticker).toUpperCase();
  if (!JOURNAL_TICKER_RE.test(ticker)) return "Enter a ticker of up to 12 letters, digits, dots or dashes.";
  const side = (text(raw.side) || "long") as Side;
  if (!JOURNAL_SIDES.includes(side)) return "Choose long or short.";
  const num: Record<string, string | null> = {};
  for (const k of ["entry_price", "shares", "stop_price", "target_price", "exit_price"]) {
    const v = text(raw[k]);
    if (v && !(JOURNAL_NUMBER_RE.test(v) && Number(v) > 0)) return "Prices and shares must be numbers above zero, without commas or currency signs.";
    num[k] = v || null;
  }
  const latest = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);   // a day of slack for time zones
  const dates: Record<string, string | null> = {};
  for (const k of ["entry_date", "exit_date"]) {
    const v = text(raw[k]);
    if (v && !(realDate(v) && v >= JOURNAL_MIN_DATE && v <= latest)) return "A date must be a real day between 1990 and today.";
    dates[k] = v || null;
  }
  if (!dates.entry_date || !num.entry_price || !num.shares) return "Entry date, entry price and shares are needed.";
  if (!dates.exit_date !== !num.exit_price) return "Give both the exit date and the exit price, or neither.";
  if (dates.exit_date && dates.exit_date < dates.entry_date) return "The exit date cannot be before the entry date.";
  const notes = typeof raw.notes === "string" ? raw.notes.replace(/\r\n?/g, "\n").replace(/\u0000/g, "") : "";
  if (notes.length > JOURNAL_NOTES_MAX) return "Notes can be up to 2,000 characters.";
  const kind = (text(raw.source_kind) || null) as SourceKind | null;
  if (kind && !JOURNAL_SOURCE_KINDS.includes(kind)) return "Unknown source type.";
  const ref = text(raw.source_ref) || null;
  if (ref && !isSourceRef(ref)) return "The source must be a page on this site or an https address on sec.gov, house.gov or senate.gov.";
  return {
    id, ticker, side, entry_date: dates.entry_date, entry_price: num.entry_price, shares: num.shares,
    stop_price: num.stop_price!, target_price: num.target_price!, exit_date: dates.exit_date, exit_price: num.exit_price!,
    notes, source_kind: kind, source_ref: ref,
  };
}

// ── sums ─────────────────────────────────────────────────────────────────────────────────
export const isClosed = (e: Entry): boolean => e.exit_date != null && e.exit_price != null;
const cents = (v: number) => Math.round(v * 100) / 100;
/** +1 for a long, -1 for a short: which way the price has to move to gain. */
const way = (e: Pick<Entry, "side">) => (e.side === "short" ? -1 : 1);

/** Gain or loss of a closed trade, before fees and taxes; null while it is open. */
export function gain(e: Entry): { usd: number; pct: number } | null {
  if (!isClosed(e)) return null;
  const per = (e.exit_price! - e.entry_price) * way(e);
  return { usd: cents(per * e.shares), pct: (per / e.entry_price) * 100 };
}
/** What one share stood to lose at the stop. Null without a stop, or with a stop on the gaining side of the entry. */
export function riskPerShare(e: Pick<Entry, "side" | "entry_price" | "stop_price">): number | null {
  if (e.stop_price == null) return null;
  const risk = (e.entry_price - e.stop_price) * way(e);
  return risk > 0 ? risk : null;
}
/** The result as a multiple of the planned risk (2 = twice what was risked was gained). */
export function riskMultiple(e: Entry): number | null {
  const risk = riskPerShare(e);
  return risk == null || !isClosed(e) ? null : ((e.exit_price! - e.entry_price) * way(e)) / risk;
}
export function totals(entries: Entry[]): { count: number; winners: number; losers: number; sum: number } {
  const done = entries.map(gain).filter((g) => g != null);
  return { count: done.length, winners: done.filter((g) => g.usd > 0).length, losers: done.filter((g) => g.usd < 0).length, sum: cents(done.reduce((s, g) => s + g.usd, 0)) };
}
/** Open trades newest entry first; closed trades newest exit first. */
export function split(entries: Entry[]): { open: Entry[]; closed: Entry[] } {
  return {
    open: entries.filter((e) => !isClosed(e)).sort((a, b) => b.entry_date.localeCompare(a.entry_date)),
    closed: entries.filter(isClosed).sort((a, b) => b.exit_date!.localeCompare(a.exit_date!)),
  };
}

/** The minus sign people read (U+2212), not the hyphen. The CSV keeps plain numbers. */
export const MINUS = "\u2212";
export const signed = (text: string): string => text.replace(/^-/, MINUS);
export const money = (v: number | null): string => (v == null ? "—" : `${v < 0 ? MINUS : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
/** A share price as entered: two decimals, more only if they were typed. */
export const priceText = (v: number | null): string => (v == null ? "—" : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 })}`);

// ── a link from elsewhere on the site, and the file ──────────────────────────────────────
/** "?ticker=BORR&from=/stocks/borr/" → the fields it fills. Anything that fails its check is left out. */
export function prefill(search: string): { ticker?: string; source_ref?: string; source_kind?: SourceKind } {
  const p = new URLSearchParams(search), ticker = text(p.get("ticker")).toUpperCase(), from = text(p.get("from"));
  return {
    ...(JOURNAL_TICKER_RE.test(ticker) ? { ticker } : {}),
    ...(isSourceRef(from) ? { source_ref: from, source_kind: from.startsWith("/setups/") ? "setup" as const : from.startsWith("/screener/") ? "screen" as const : "filing" as const } : {}),
  };
}

const round8 = (v: number | null) => (v == null ? null : Math.round(v * 1e8) / 1e8);
const CSV_COLUMNS: Column<Entry>[] = [
  { key: "ticker", about: "Ticker", get: (e) => e.ticker },
  { key: "side", about: "long or short", get: (e) => e.side },
  { key: "entry_date", about: "Entry date", get: (e) => e.entry_date },
  { key: "entry_price", about: "Entry price", get: (e) => e.entry_price },
  { key: "shares", about: "Shares", get: (e) => e.shares },
  { key: "stop_price", about: "Stop", get: (e) => e.stop_price },
  { key: "target_price", about: "Target", get: (e) => e.target_price },
  { key: "exit_date", about: "Exit date", get: (e) => e.exit_date },
  { key: "exit_price", about: "Exit price", get: (e) => e.exit_price },
  { key: "gain_usd", about: "Gain or loss before fees", get: (e) => gain(e)?.usd },
  { key: "gain_percent", about: "Gain or loss, percent of entry price", get: (e) => round8(gain(e)?.pct ?? null) },
  { key: "risk_per_share", about: "Planned risk per share", get: (e) => round8(riskPerShare(e)) },
  { key: "result_in_risk", about: "Result as a multiple of the risk", get: (e) => round8(riskMultiple(e)) },
  { key: "source_type", about: "Setup, filing, screen or other", get: (e) => e.source_kind },
  { key: "source", about: "What led to the trade", get: (e) => e.source_ref },
  { key: "notes", about: "Notes", get: (e) => e.notes },
];
export const journalCsv = (entries: Entry[]): string => toCsv(CSV_COLUMNS, entries);
