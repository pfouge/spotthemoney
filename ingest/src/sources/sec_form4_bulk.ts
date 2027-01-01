// Source: SEC "Insider Transactions Data Sets" (quarterly ZIPs of tab-separated tables) — every
// Form 4 filed market-wide, loaded WITHOUT changing the built site. Stage 1 of market-wide Form 4.
//
// INPUT: env SEC_BULK_DIR, a folder holding one unzipped folder per quarter (for example
// `2026q3_form345`), or the table files themselves. No network here: the form4-bulk workflow
// downloads and unzips. Tables are found by name (SUBMISSION, REPORTINGOWNER, NONDERIV_TRANS,
// DERIV_TRANS), case-insensitive, with or without a .tsv/.txt extension; columns are found by
// header name, never by position. A missing optional column is tolerated and counted; a missing
// required column fails the run with a message naming it.
//
// WHAT IS KEPT: DOCUMENT_TYPE exactly "4" (not 4/A, not Forms 3 and 5), filed on or after
// FORM4_FLOOR, and not already stored (filings.external_id = the dashed accession number).
// The first REPORTINGOWNER row of an accession is the filer, as in the XML path.
//
// WHAT IS WRITTEN: the same rows the XML path (sec_form4) writes, with the same mapping and
// the same payload shape and order (non-derivative rows first, then derivative), so the site
// code that joins payload entries to transaction rows by position keeps working. Differences,
// all on purpose:
//   - companies the bulk load creates get tracked = false; existing companies are left alone.
//   - securities the bulk load creates get is_active = false; existing ones are left alone.
//   - a filing is scope 'market' unless its company is tracked ('tracked' otherwise).
//   - no raw_documents row (no XML is downloaded), source_url points at the EDGAR filing index.
//   - a person whose name slug is taken gets a CIK-suffixed slug instead of being quarantined.
// The site never sees market-scope rows: see db/migrations/0019_form4_market_scope.sql.
//
// FOOTNOTES (both modes, 2027-01): the data set's FOOTNOTES table goes into payload.footnotes and
// footnoteIds, each row's note ids (every column ending _FN) into transactions[].noteIds, and
// derivative rows keep exercisePrice and underlyingShares: what shared/src/tradeclass.ts reads.
// The names are UNPROVEN against a real SEC zip; a missing table or column is counted, never fatal.
//
// HISTORY MODE (env BULK_SCOPE=history, BULK_FROM / BULK_TO = YYYYqN; migration 0050): filings
// filed BEFORE FORM4_FLOOR, for any company, stored scope 'history' and never shown on the site.
//   - insert-if-missing only: no existing company or person is touched; new companies get NO
//     primary_ticker and CIK-suffixed slugs; no security and no insider role is created (rows are
//     linked to a security that already exists, by the market mode's rule; the symbol as filed
//     stays in payload.issuer.ticker, and the issuer CIK is the stable key).
//   - 4/A is stored too (payload.amendment, payload.originalFiled), and the one filing it replaces
//     (same issuer, same owner, filed on that date) is labelled payload.supersededBy.
//
// SAFETY: writes are batched (one transaction per BATCH filings; a failed batch is retried one
// filing at a time, a bad filing is quarantined, 300 quarantined filings end the run).
// SEC_BULK_MAX_MINUTES (default 40) ends the run as "partial"; re-running resumes because
// stored accessions are skipped.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { scrubDeep } from "../lib/sanitize.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import { FORM4_FLOOR } from "@stm/shared";
import type { IngestRunResult } from "@stm/shared";
import { fetchJson } from "../lib/http.js";
import { codeToSide, decodeXmlEntities, guardFutureTxnDate, isoDateDiffDays, primaryTicker, sec, slugifyCompany, slugifyName } from "./sec_form4.js";

const SOURCE = "sec_form4_bulk";
const BATCH = 300;

// ──────────────────────────────────────────────────────────────────────────
// Reading (pure parts are exported for tests)
// ──────────────────────────────────────────────────────────────────────────

/** env BULK_SCOPE value (and filings.scope) of the history load. */
export const HISTORY_SCOPE = "history";
export const FOOTNOTE_TABLE = "FOOTNOTES";
export const FOOTNOTE_COLUMNS = ["ACCESSION_NUMBER", "FOOTNOTE_ID", "FOOTNOTE_TXT"] as const;
/** Transaction-table columns ending in this hold the footnote ids of one field. */
export const FOOTNOTE_REF_SUFFIX = "_FN";
/** SUBMISSION column with the filing date of the Form 4 that a 4/A corrects; the first one present is used. */
export const ORIGINAL_DATE_COLUMNS = ["DATE_OF_ORIG_SUB"] as const;
export const EXERCISE_PRICE_COLUMN = "CONV_EXERCISE_PRICE";
export const UNDERLYING_SHARES_COLUMN = "UNDLYNG_SEC_SHARES";

export interface BulkTxn {
  isDerivative: boolean;
  code: string | null;
  date: string | null;
  shares: number | null;
  price: number | null;
  sharesOwnedAfter: number | null;
  ownership: string | null;
  /** Footnote ids of the row; absent when the data set has no footnote table or no _FN columns. */
  noteIds?: string[];
  exercisePrice?: number | null;
  underlyingShares?: number | null;
}

export interface BulkFiling {
  accession: string;
  filingDate: string;
  issuerCik: string;
  issuerName: string;
  issuerSymbol: string | null;
  aff10b5One: boolean;
  owner: { cik: string; name: string; relationship: string; title: string | null } | null;
  txns: BulkTxn[];
  /** Absent when the data set has no footnote table. */
  footnotes?: string[];
  footnoteIds?: string[];
  /** A 4/A (history mode only) and the filing date of the Form 4 it corrects. */
  amendment?: boolean;
  originalFiled?: string | null;
}

export interface ReadStats {
  nonForm4Dropped: number;
  preFloorDropped: number;
  skippedExisting: number;
  filingsKept: number;
  missingOptional: string[];
  rowsWithoutFiling: number;
  /** Filed on or after `before` (history mode). */
  postFloorDropped: number;
  amendmentsKept: number;
  noFootnoteTable: boolean;
  withFootnotes: number;
  noteIdsOnRows: number;
  fnColumns: string[];
  originalDateColumn: string | null;
}

export const REQUIRED = {
  SUBMISSION: ["ACCESSION_NUMBER", "FILING_DATE", "DOCUMENT_TYPE", "ISSUERCIK", "ISSUERNAME", "ISSUERTRADINGSYMBOL"],
  REPORTINGOWNER: ["ACCESSION_NUMBER", "RPTOWNERCIK", "RPTOWNERNAME"],
  NONDERIV_TRANS: ["ACCESSION_NUMBER", "TRANS_CODE"],
  DERIV_TRANS: ["ACCESSION_NUMBER", "TRANS_CODE"],
} as const;

export const OPTIONAL = {
  SUBMISSION: ["AFF10B5ONE"],
  REPORTINGOWNER: ["RPTOWNER_RELATIONSHIP", "RPTOWNER_TITLE"],
  NONDERIV_TRANS: ["TRANS_DATE", "TRANS_SHARES", "TRANS_PRICEPERSHARE", "SHRS_OWND_FOLWNG_TRANS", "DIRECT_INDIRECT_OWNERSHIP"],
  DERIV_TRANS: ["TRANS_DATE", "TRANS_SHARES", "TRANS_PRICEPERSHARE", "SHRS_OWND_FOLWNG_TRANS", "DIRECT_INDIRECT_OWNERSHIP"],
} as const;

type TableName = keyof typeof REQUIRED;

/** Split one tab-separated line (a trailing CR from CRLF files is dropped). */
export function splitLine(line: string): string[] {
  return line.replace(/\r$/, "").split("\t");
}

/**
 * Map header names to column positions, case-insensitively. Throws naming every missing required
 * column; returns the optional ones that are absent so the caller can count them.
 */
export function headerIndex(
  headerLine: string,
  required: readonly string[],
  optional: readonly string[],
  table = "table",
): { idx: Record<string, number>; missingOptional: string[] } {
  const names = splitLine(headerLine).map((h) => h.trim().replace(/^﻿/, "").toUpperCase());
  const idx: Record<string, number> = {};
  names.forEach((n, i) => { if (!(n in idx)) idx[n] = i; });
  const missingRequired = required.filter((c) => !(c in idx));
  if (missingRequired.length > 0) {
    throw new Error(`${table}: required column(s) not found in the header: ${missingRequired.join(", ")} (header has: ${names.join(", ").slice(0, 300)})`);
  }
  return { idx, missingOptional: optional.filter((c) => !(c in idx)).map((c) => `${table}.${c}`) };
}

const MONTHS: Record<string, string> = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };

/** "05-NOV-2026" or "2026-11-05" -> "2026-11-05"; anything else -> null. */
export function parseBulkDate(s: string | null | undefined): string | null {
  const v = (s ?? "").trim();
  if (!v) return null;
  let m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(v);
  if (m) {
    const mm = MONTHS[m[2]!.toUpperCase()];
    return mm ? `${m[3]}-${mm}-${m[1]!.padStart(2, "0")}` : null;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function toNum(s: string | null | undefined): number | null {
  const v = (s ?? "").trim().replace(/,/g, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** CIKs are stored zero-padded to ten digits, as EDGAR writes them in the ownership XML. */
export function padCik(s: string | null | undefined): string {
  const v = (s ?? "").trim();
  return /^\d{1,10}$/.test(v) ? v.padStart(10, "0") : v;
}

export function parseFlag(s: string | null | undefined): boolean {
  return /^(1|true|y|yes)$/i.test((s ?? "").trim());
}

function clean(s: string | undefined): string {
  return decodeXmlEntities((s ?? "").trim());
}

/** The table file for `name` inside `dir`: name matched case-insensitively, extension optional. */
export function findTableFile(dir: string, name: string): string | null {
  const want = name.toLowerCase();
  for (const f of fs.readdirSync(dir)) {
    const base = f.toLowerCase().replace(/\.(tsv|txt|csv)$/, "");
    if (base === want && fs.statSync(path.join(dir, f)).isFile()) return path.join(dir, f);
  }
  return null;
}

async function* tableRows(file: string): AsyncGenerator<string[]> {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) if (line.length > 0) yield splitLine(line);
}

/** Read a table: yields rows as arrays; the first yielded value is the header index result. */
async function readTable(
  dir: string,
  table: TableName,
  stats: ReadStats,
  each: (row: string[], idx: Record<string, number>) => void,
  tolerateMissingFile = false,
): Promise<boolean> {
  const file = findTableFile(dir, table);
  if (!file) {
    if (tolerateMissingFile) { stats.missingOptional.push(`${table} (file)`); return false; }
    throw new Error(`${dir}: table file ${table} not found (looked for ${table}[.tsv|.txt], case-insensitive)`);
  }
  let idx: Record<string, number> | null = null;
  for await (const row of tableRows(file)) {
    if (!idx) {
      const h = headerIndex(row.join("\t"), REQUIRED[table], OPTIONAL[table], table);
      idx = h.idx;
      for (const m of h.missingOptional) if (!stats.missingOptional.includes(m)) stats.missingOptional.push(m);
      continue;
    }
    each(row, idx);
  }
  return true;
}

function cell(row: string[], idx: Record<string, number>, col: string): string | undefined {
  const i = idx[col];
  return i === undefined ? undefined : row[i];
}

/** "F1", "F1, F2" or "F1 F2" -> ["F1","F2"]. */
export function footnoteRefIds(cellText: string | null | undefined): string[] {
  return (cellText ?? "").toUpperCase().split(/[\s,;]+/).filter(Boolean);
}
const noteNumber = (id: string) => Number(id.replace(/\D/g, "")) || 0;
const byNoteId = (a: string, b: string) => noteNumber(a) - noteNumber(b) || a.localeCompare(b);

/** Attach each wanted filing's footnotes. False when the table or one of its columns is missing. */
async function readFootnotes(dir: string, wanted: ReadonlyMap<string, BulkFiling>): Promise<boolean> {
  const file = findTableFile(dir, FOOTNOTE_TABLE);
  if (!file) return false;
  const notes = new Map<string, Map<string, string>>();
  let idx: Record<string, number> | null = null;
  for await (const row of tableRows(file)) {
    if (!idx) {
      idx = headerIndex(row.join("\t"), [], [], FOOTNOTE_TABLE).idx;
      if (FOOTNOTE_COLUMNS.some((c) => !(c in idx!))) return false;
      continue;
    }
    const acc = (cell(row, idx, "ACCESSION_NUMBER") ?? "").trim();
    if (!wanted.has(acc)) continue;
    const id = (cell(row, idx, "FOOTNOTE_ID") ?? "").trim().toUpperCase();
    const text = clean(cell(row, idx, "FOOTNOTE_TXT"));
    if (!id || !text) continue;
    let m = notes.get(acc);
    if (!m) notes.set(acc, (m = new Map()));
    m.set(id, text);
  }
  if (!idx) return false;
  for (const [acc, f] of wanted) {
    const m = notes.get(acc);
    f.footnoteIds = m ? [...m.keys()].sort(byNoteId) : [];
    f.footnotes = f.footnoteIds.map((id) => m!.get(id)!);
  }
  return true;
}

/**
 * Read one quarter folder into filings: Form 4 only (4/A too with `amendments`), on or after
 * `floor`, before `before` when given, not `skip`ped.
 * The first REPORTINGOWNER row per accession is the filer.
 */
export async function readQuarter(
  dir: string,
  opts: { floor: string; skip: (accession: string) => boolean; before?: string; amendments?: boolean },
): Promise<{ filings: BulkFiling[]; stats: ReadStats }> {
  const stats: ReadStats = { nonForm4Dropped: 0, preFloorDropped: 0, skippedExisting: 0, filingsKept: 0, missingOptional: [], rowsWithoutFiling: 0,
    postFloorDropped: 0, amendmentsKept: 0, noFootnoteTable: false, withFootnotes: 0, noteIdsOnRows: 0, fnColumns: [], originalDateColumn: null };
  const wanted = new Map<string, BulkFiling>();

  await readTable(dir, "SUBMISSION", stats, (row, idx) => {
    const type = (cell(row, idx, "DOCUMENT_TYPE") ?? "").trim();
    const amendment = opts.amendments === true && type === "4/A";
    if (type !== "4" && !amendment) { stats.nonForm4Dropped++; return; }
    const accession = (cell(row, idx, "ACCESSION_NUMBER") ?? "").trim();
    const filingDate = parseBulkDate(cell(row, idx, "FILING_DATE"));
    if (!accession || !filingDate) { stats.nonForm4Dropped++; return; }
    if (filingDate < opts.floor) { stats.preFloorDropped++; return; }
    if (opts.before && filingDate >= opts.before) { stats.postFloorDropped++; return; }
    if (opts.skip(accession)) { stats.skippedExisting++; return; }
    if (wanted.has(accession)) return;
    const sym = clean(cell(row, idx, "ISSUERTRADINGSYMBOL"));
    wanted.set(accession, {
      accession,
      filingDate,
      issuerCik: padCik(cell(row, idx, "ISSUERCIK")),
      issuerName: clean(cell(row, idx, "ISSUERNAME")),
      issuerSymbol: sym || null,
      aff10b5One: parseFlag(cell(row, idx, "AFF10B5ONE")),
      owner: null,
      txns: [],
    });
    const orig = ORIGINAL_DATE_COLUMNS.find((c) => c in idx);
    if (orig) stats.originalDateColumn = orig;
    if (amendment) Object.assign(wanted.get(accession)!, { amendment: true, originalFiled: orig ? parseBulkDate(cell(row, idx, orig)) : null });
  });

  await readTable(dir, "REPORTINGOWNER", stats, (row, idx) => {
    const f = wanted.get((cell(row, idx, "ACCESSION_NUMBER") ?? "").trim());
    if (!f || f.owner) return;
    f.owner = {
      cik: padCik(cell(row, idx, "RPTOWNERCIK")),
      name: clean(cell(row, idx, "RPTOWNERNAME")),
      relationship: clean(cell(row, idx, "RPTOWNER_RELATIONSHIP")),
      title: clean(cell(row, idx, "RPTOWNER_TITLE")) || null,
    };
  });

  const nonDeriv = new Map<string, BulkTxn[]>();
  const deriv = new Map<string, BulkTxn[]>();
  const collect = (into: Map<string, BulkTxn[]>, isDerivative: boolean) => (row: string[], idx: Record<string, number>) => {
    const acc = (cell(row, idx, "ACCESSION_NUMBER") ?? "").trim();
    if (!wanted.has(acc)) { stats.rowsWithoutFiling++; return; }
    const own = (cell(row, idx, "DIRECT_INDIRECT_OWNERSHIP") ?? "").trim().toUpperCase();
    const t: BulkTxn = {
      isDerivative,
      code: (cell(row, idx, "TRANS_CODE") ?? "").trim() || null,
      date: parseBulkDate(cell(row, idx, "TRANS_DATE")),
      shares: toNum(cell(row, idx, "TRANS_SHARES")),
      price: toNum(cell(row, idx, "TRANS_PRICEPERSHARE")),
      sharesOwnedAfter: toNum(cell(row, idx, "SHRS_OWND_FOLWNG_TRANS")),
      ownership: own || null,
    };
    const fnCols = Object.keys(idx).filter((k) => k.endsWith(FOOTNOTE_REF_SUFFIX));
    for (const c of fnCols) if (!stats.fnColumns.includes(c)) stats.fnColumns.push(c);
    // Without the notes' texts or the columns that point at them, a row must not claim "no notes".
    if (!stats.noFootnoteTable && fnCols.length > 0) {
      t.noteIds = [...new Set(fnCols.flatMap((c) => footnoteRefIds(cell(row, idx, c))))].sort(byNoteId);
      stats.noteIdsOnRows += t.noteIds.length;
    }
    if (isDerivative && EXERCISE_PRICE_COLUMN in idx) t.exercisePrice = toNum(cell(row, idx, EXERCISE_PRICE_COLUMN));
    if (isDerivative && UNDERLYING_SHARES_COLUMN in idx) t.underlyingShares = toNum(cell(row, idx, UNDERLYING_SHARES_COLUMN));
    let list = into.get(acc);
    if (!list) into.set(acc, (list = []));
    list.push(t);
  };
  stats.noFootnoteTable = !(await readFootnotes(dir, wanted));
  await readTable(dir, "NONDERIV_TRANS", stats, collect(nonDeriv, false));
  await readTable(dir, "DERIV_TRANS", stats, collect(deriv, true), true);

  for (const [acc, f] of wanted) f.txns = [...(nonDeriv.get(acc) ?? []), ...(deriv.get(acc) ?? [])];
  stats.filingsKept = wanted.size;
  for (const f of wanted.values()) { if (f.footnotes?.length) stats.withFootnotes++; if (f.amendment) stats.amendmentsKept++; }
  stats.fnColumns.sort();
  return { filings: [...wanted.values()], stats };
}

/** The stored payload: the XML path's shape and order (non-derivative rows first). */
export function toPayload(f: BulkFiling) {
  const rel = f.owner?.relationship ?? "";
  return {
    accession: f.accession,
    issuer: { cik: f.issuerCik, name: f.issuerName, ticker: f.issuerSymbol },
    owner: { cik: f.owner?.cik ?? null, name: f.owner?.name ?? null },
    relationship: {
      isDirector: /director/i.test(rel),
      isOfficer: /officer/i.test(rel),
      officerTitle: f.owner?.title ?? null,
    },
    footnotes: f.footnotes ?? [],
    ...(f.footnoteIds ? { footnoteIds: f.footnoteIds } : {}),
    aff10b5One: f.aff10b5One,
    ...(f.amendment ? { amendment: true, originalFiled: f.originalFiled ?? null } : {}),
    transactions: f.txns.map((t) => ({
      code: t.code, date: t.date, shares: t.shares, price: t.price,
      sharesOwnedAfter: t.sharesOwnedAfter, ownership: t.ownership, isDerivative: t.isDerivative,
      ...(t.noteIds ? { noteIds: t.noteIds } : {}),
      ...(t.exercisePrice !== undefined ? { exercisePrice: t.exercisePrice } : {}),
      ...(t.underlyingShares !== undefined ? { underlyingShares: t.underlyingShares } : {}),
    })),
  };
}

export function filingIndexUrl(f: BulkFiling): string {
  const cik = f.issuerCik.replace(/^0+/, "") || "0";
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${f.accession.replace(/-/g, "")}/${f.accession}-index.htm`;
}

/** Quarter folders under `root` (sorted), or `root` itself when it holds the tables directly. */
export function quarterDirs(root: string): string[] {
  if (findTableFile(root, "SUBMISSION")) return [root];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(root, e.name))
    .filter((d) => findTableFile(d, "SUBMISSION") !== null)
    .sort();
}

// ──────────────────────────────────────────────────────────────────────────
// History mode (pure)
// ──────────────────────────────────────────────────────────────────────────

/** The quarter a data set folder is named after ("2025q3_form345" -> "2025q3"), or null. */
export function quarterOf(name: string): string | null {
  const m = /(\d{4})q([1-4])/i.exec(name);
  return m ? `${m[1]}q${m[2]}` : null;
}

/** null outside history mode; in history mode BULK_FROM and BULK_TO are required. */
export function historyRange(env: Record<string, string | undefined>): { from: string; to: string } | null {
  const scope = (env.BULK_SCOPE ?? "").trim().toLowerCase();
  if (scope === "" || scope === "market") return null;
  if (scope !== HISTORY_SCOPE) throw new Error(`BULK_SCOPE must be empty, market or ${HISTORY_SCOPE}, not "${scope}"`);
  const one = (key: string) => {
    const v = (env[key] ?? "").trim().toLowerCase();
    if (!/^\d{4}q[1-4]$/.test(v)) throw new Error(`${key} must be a quarter like 2020q4 (history mode)`);
    return v;
  };
  const from = one("BULK_FROM"), to = one("BULK_TO");
  if (from > to) throw new Error(`BULK_FROM ${from} is after BULK_TO ${to}`);
  return { from, to };
}

/** First day of a quarter, and the first day after it. */
export function quarterBounds(q: string): { start: string; next: string } {
  const y = Number(q.slice(0, 4)), n = Number(q.slice(5));
  const day = (yy: number, qq: number) => `${yy}-${String(qq * 3 - 2).padStart(2, "0")}-01`;
  return { start: day(y, n), next: n === 4 ? day(y + 1, 1) : day(y, n + 1) };
}

/** History-created entities always carry the CIK, so the plain name slug stays free for a current one. */
export function historySlug(base: string, cik: string): string {
  return !base || base === `cik-${cik}` ? `cik-${cik}` : `${base}-${cik}`;
}

// ──────────────────────────────────────────────────────────────────────────
// Writing
// ──────────────────────────────────────────────────────────────────────────

type Sql = ReturnType<typeof getDb>;

interface WriteCounts {
  filingsInserted: number; filingsTracked: number; filingsMarket: number; transactions: number;
  companiesCreated: number; peopleCreated: number; securitiesCreated: number; tickerConflicts: number;
  futureDatesNulled: number;
  filingsHistory: number; filingsWithoutSecurity: number;
}

const newCounts = (): WriteCounts => ({ filingsInserted: 0, filingsTracked: 0, filingsMarket: 0, transactions: 0, companiesCreated: 0, peopleCreated: 0, securitiesCreated: 0, tickerConflicts: 0, futureDatesNulled: 0, filingsHistory: 0, filingsWithoutSecurity: 0 });

/** Why a filing cannot be written at all (checked before touching the database). */
export function invalidReason(f: BulkFiling): string | null {
  if (!f.issuerCik) return "no issuer CIK";
  if (!f.issuerName) return "no issuer name";
  if (!f.owner) return "no reporting owner row";
  if (!f.owner.cik) return "reporting owner has no CIK";
  if (!f.owner.name) return "reporting owner has no name";
  return null;
}

/**
 * About 0.6% of the Form 4 rows of the SEC's older data sets have an empty ISSUERNAME and an
 * empty RPTOWNERNAME (checked in the 2021 Q1 file on 2027-01-01: 386 filings; the filings
 * themselves state both names). A name is filled in only from a place that states it for the
 * same SEC number: another filing of the same quarter, this database (companies, people), the
 * SEC's ticker list (issuers), then `lookup` (the SEC's own record of that filer). Nothing is
 * made up: a filing still without a name is left out and counted.
 */
export interface NameFill { issuers: number; owners: number; lookups: number; lookupsFailed: number }
export async function fillMissingNames(
  sql: Sql,
  filings: BulkFiling[],
  lookup?: (cik: string) => Promise<string | null>,
  maxLookups = 0,
): Promise<NameFill> {
  const out: NameFill = { issuers: 0, owners: 0, lookups: 0, lookupsFailed: 0 };
  const noIssuer = filings.filter((f) => f.issuerCik && !f.issuerName);
  const noOwner = filings.filter((f) => f.owner && f.owner.cik && !f.owner.name);
  if (noIssuer.length === 0 && noOwner.length === 0) return out;

  const issuerNames = new Map<string, string>();
  const ownerNames = new Map<string, string>();
  for (const f of filings) {
    if (f.issuerCik && f.issuerName && !issuerNames.has(f.issuerCik)) issuerNames.set(f.issuerCik, f.issuerName);
    if (f.owner?.cik && f.owner.name && !ownerNames.has(f.owner.cik)) ownerNames.set(f.owner.cik, f.owner.name);
  }
  const needIssuer = () => [...new Set(noIssuer.map((f) => f.issuerCik).filter((c) => !issuerNames.has(c)))];
  const needOwner = () => [...new Set(noOwner.map((f) => f.owner!.cik).filter((c) => !ownerNames.has(c)))];

  if (needIssuer().length > 0) {
    const rows = await sql`select cik, name from companies where cik = any(${needIssuer()}::text[]) and coalesce(name, '') <> ''`;
    for (const r of rows) issuerNames.set(String(r.cik), String(r.name));
    if (needIssuer().length > 0) {
      try {
        const t = await sql`select distinct on (cik) cik, title from sec_tickers where cik = any(${needIssuer()}::text[]) and coalesce(title, '') <> '' order by cik, rank nulls last`;
        for (const r of t) issuerNames.set(String(r.cik), String(r.title));
      } catch { /* no ticker list on this database */ }
    }
  }
  if (needOwner().length > 0) {
    const rows = await sql`select cik, full_name from people where cik = any(${needOwner()}::text[]) and coalesce(full_name, '') <> ''`;
    for (const r of rows) ownerNames.set(String(r.cik), String(r.full_name));
  }
  if (lookup) {
    const ask = async (cik: string, into: Map<string, string>) => {
      if (out.lookups >= maxLookups) return;
      out.lookups++;
      try {
        const n = clean((await lookup(cik)) ?? undefined);
        if (n) into.set(cik, n); else out.lookupsFailed++;
      } catch { out.lookupsFailed++; }
    };
    for (const c of needIssuer()) await ask(c, issuerNames);
    for (const c of needOwner()) await ask(c, ownerNames);
  }
  for (const f of noIssuer) { const n = issuerNames.get(f.issuerCik); if (n) { f.issuerName = n; out.issuers++; } }
  for (const f of noOwner) { const n = ownerNames.get(f.owner!.cik); if (n) { f.owner!.name = n; out.owners++; } }
  return out;
}

/** The SEC's own current name for a filer number, from its submissions file. Null when it has none. */
export function submissionsName(doc: unknown): string | null {
  const n = doc && typeof doc === "object" ? (doc as { name?: unknown }).name : null;
  return typeof n === "string" && n.trim() ? n.trim() : null;
}

/** One transaction (several hundred filings) in a single database transaction. */
async function writeBatch(sql: Sql, filings: BulkFiling[], counts: WriteCounts, history: boolean): Promise<void> {
  await sql.begin(async (tx) => {
    // ── companies
    const compByCik = new Map<string, { name: string; ticker: string | null }>();
    for (const f of filings) if (!compByCik.has(f.issuerCik)) compByCik.set(f.issuerCik, { name: f.issuerName, ticker: history ? null : primaryTicker(f.issuerSymbol) });
    const ciks = [...compByCik.keys()];
    const existingC = await tx`select cik from companies where cik = any(${ciks}::text[])`;
    const haveC = new Set(existingC.map((r) => String(r.cik)));
    const newC = ciks.filter((c) => !haveC.has(c));
    if (newC.length > 0) {
      const usedSlugs = new Set<string>();
      const slugs = newC.map((c) => {
        let s = slugifyCompany(compByCik.get(c)!.name, c);
        if (history) s = historySlug(s, c);
        if (usedSlugs.has(s)) s = `cik-${c}`;
        usedSlugs.add(s);
        return s;
      });
      const made = await tx`
        insert into companies (name, cik, primary_ticker, slug, tracked)
        select x.name, x.cik, nullif(x.ticker, '')::citext,
               (case when exists (select 1 from companies c2 where c2.slug = x.slug::citext) then 'cik-' || x.cik else x.slug end)::citext,
               false
          from unnest(${newC.map((c) => compByCik.get(c)!.name)}::text[], ${newC}::text[],
                      ${newC.map((c) => compByCik.get(c)!.ticker ?? "")}::text[], ${slugs}::text[]) as x(name, cik, ticker, slug)
        on conflict (cik) do nothing
        returning id`;
      counts.companiesCreated += made.length;
    }
    const compRows = await tx`select id, cik, tracked from companies where cik = any(${ciks}::text[])`;
    const company = new Map<string, { id: number; tracked: boolean }>();
    for (const r of compRows) company.set(String(r.cik), { id: Number(r.id), tracked: Boolean(r.tracked) });

    // ── people
    const personByCik = new Map<string, string>();
    for (const f of filings) if (!personByCik.has(f.owner!.cik)) personByCik.set(f.owner!.cik, f.owner!.name);
    const pciks = [...personByCik.keys()];
    const existingP = await tx`select cik from people where cik = any(${pciks}::text[])`;
    const haveP = new Set(existingP.map((r) => String(r.cik)));
    const newP = pciks.filter((c) => !haveP.has(c));
    if (newP.length > 0) {
      const usedSlugs = new Set<string>();
      const slugs = newP.map((c) => {
        if (history) return historySlug(slugifyName(personByCik.get(c)!) || "person", c);
        let s = slugifyName(personByCik.get(c)!) || `person-${c}`;
        if (usedSlugs.has(s)) s = `${s}-${c}`;
        usedSlugs.add(s);
        return s;
      });
      const made = await tx`
        insert into people (full_name, cik, slug)
        select x.name, x.cik,
               (case when exists (select 1 from people p2 where p2.slug = x.slug::citext) then x.slug || '-' || x.cik else x.slug end)::citext
          from unnest(${newP.map((c) => personByCik.get(c)!)}::text[], ${newP}::text[], ${slugs}::text[]) as x(name, cik, slug)
        on conflict (cik) where cik is not null do nothing
        returning id`;
      counts.peopleCreated += made.length;
    }
    const personRows = await tx`select id, cik from people where cik = any(${pciks}::text[])`;
    const person = new Map<string, number>();
    for (const r of personRows) person.set(String(r.cik), Number(r.id));

    // ── securities (existing left alone; new ones inactive until promoted)
    const tickers = new Map<string, number>(); // ticker -> company id that asks for it first
    for (const f of filings) {
      const t = primaryTicker(f.issuerSymbol);
      if (t && !tickers.has(t)) tickers.set(t, company.get(f.issuerCik)!.id);
    }
    const tlist = [...tickers.keys()];
    const security = new Map<string, { id: number; companyId: number | null }>();
    if (tlist.length > 0) {
      // History creates none: an old symbol's row would claim a ticker a current company may use.
      if (!history) {
        const made = await tx`
          insert into securities (ticker, type, company_id, is_active)
          select x.t::citext, 'equity'::security_type, x.cid::bigint, false
            from unnest(${tlist}::text[], ${tlist.map((t) => String(tickers.get(t)))}::text[]) as x(t, cid)
          on conflict (ticker, type) do nothing
          returning id`;
        counts.securitiesCreated += made.length;
      }
      const rows = await tx`select id, ticker::text as ticker, company_id from securities where type = 'equity' and ticker = any(${tlist}::citext[])`;
      for (const r of rows) security.set(String(r.ticker).toUpperCase(), { id: Number(r.id), companyId: r.company_id == null ? null : Number(r.company_id) });
    }

    // ── insider roles (one per person + company)
    const rolePairs = new Map<string, { pid: number; cid: number; title: string | null; director: boolean }>();
    for (const f of filings) {
      const pid = person.get(f.owner!.cik)!;
      const cid = company.get(f.issuerCik)!.id;
      const k = `${pid}:${cid}`;
      if (!rolePairs.has(k)) rolePairs.set(k, { pid, cid, title: f.owner!.title, director: /director/i.test(f.owner!.relationship) });
    }
    // None in history mode: a role would put an old board seat on a current person's and company's page.
    const rp = history ? [] : [...rolePairs.values()];
    if (rp.length > 0) await tx`
      insert into person_roles (person_id, role_kind, company_id, officer_title, is_director)
      select x.pid::bigint, 'insider', x.cid::bigint, nullif(x.title, ''), x.dir::boolean
        from unnest(${rp.map((r) => String(r.pid))}::text[], ${rp.map((r) => String(r.cid))}::text[],
                    ${rp.map((r) => r.title ?? "")}::text[], ${rp.map((r) => String(r.director))}::text[]) as x(pid, cid, title, dir)
       where not exists (select 1 from person_roles r where r.person_id = x.pid::bigint and r.company_id = x.cid::bigint and r.role_kind = 'insider')`;

    // ── filings
    interface Prep { f: BulkFiling; pid: number; cid: number; secId: number | null; scope: "tracked" | "market" | "history" }
    const prepared: Prep[] = [];
    for (const f of filings) {
      const c = company.get(f.issuerCik)!;
      const t = primaryTicker(f.issuerSymbol);
      const s = t ? security.get(t) : undefined;
      let secId: number | null = null;
      if (s) {
        if (s.companyId === null || s.companyId === c.id) secId = s.id;
        else counts.tickerConflicts++;
      }
      prepared.push({ f, pid: person.get(f.owner!.cik)!, cid: c.id, secId, scope: history ? HISTORY_SCOPE : c.tracked ? "tracked" : "market" });
    }
    const made = await tx`
      insert into filings (source, external_id, filer_person_id, filer_company_id, filed_at, source_url, confidence, review, is_published, payload, scope)
      select 'sec_form4'::filing_source, x.acc, x.pid::bigint, x.cid::bigint, x.filed::timestamptz, x.url, 1.0, 'auto_approved'::review_status, false, x.payload::jsonb, x.scope
        from unnest(${prepared.map((p) => p.f.accession)}::text[], ${prepared.map((p) => String(p.pid))}::text[],
                    ${prepared.map((p) => String(p.cid))}::text[], ${prepared.map((p) => p.f.filingDate)}::text[],
                    ${prepared.map((p) => filingIndexUrl(p.f))}::text[], ${prepared.map((p) => JSON.stringify(scrubDeep(toPayload(p.f))))}::text[],
                    ${prepared.map((p) => p.scope)}::text[]) as x(acc, pid, cid, filed, url, payload, scope)
      on conflict (source, external_id) do nothing
      returning id, external_id`;
    const filingId = new Map<string, number>();
    for (const r of made) filingId.set(String(r.external_id), Number(r.id));
    counts.filingsInserted += made.length;

    // ── transactions: same columns and mapping as the XML path; order = payload order
    const col = { fid: [] as string[], pid: [] as string[], sid: [] as string[], side: [] as string[], code: [] as string[], deriv: [] as string[], date: [] as string[], disc: [] as string[], shares: [] as string[], price: [] as string[], lag: [] as string[], t10: [] as string[], owner: [] as string[], asset: [] as string[] };
    for (const p of prepared) {
      const fid = filingId.get(p.f.accession);
      if (fid === undefined) continue; // already stored (raced) — leave its rows alone
      if (p.scope === "tracked") counts.filingsTracked++; else if (p.scope === "market") counts.filingsMarket++; else counts.filingsHistory++;
      if (p.secId == null) counts.filingsWithoutSecurity++;
      for (const t of p.f.txns) {
        const guarded = guardFutureTxnDate(t.date, p.f.filingDate);
        if (guarded.nulled) counts.futureDatesNulled++;
        const lag = isoDateDiffDays(p.f.filingDate, guarded.date);
        col.fid.push(String(fid)); col.pid.push(String(p.pid)); col.sid.push(p.secId == null ? "" : String(p.secId));
        col.side.push(codeToSide(t.code)); col.code.push(t.code ?? ""); col.deriv.push(String(t.isDerivative));
        col.date.push(guarded.date ?? ""); col.disc.push(p.f.filingDate);
        col.shares.push(t.shares == null ? "" : String(t.shares)); col.price.push(t.price == null ? "" : String(t.price));
        col.lag.push(lag == null ? "" : String(lag)); col.t10.push(String(p.f.aff10b5One));
        col.owner.push(t.ownership === "I" ? "indirect" : "self"); col.asset.push(t.isDerivative ? "derivative" : "stock");
      }
    }
    if (col.fid.length > 0) {
      await tx`
        insert into transactions (filing_id, person_id, security_id, side, txn_code, is_derivative, txn_date, disclosed_at, shares, price,
                                  disclosure_lag_days, confidence, review, is_10b5_1, owner_type, asset_type)
        select x.fid::bigint, x.pid::bigint, nullif(x.sid, '')::bigint, x.side::txn_side, nullif(x.code, ''), x.deriv::boolean,
               nullif(x.date, '')::date, x.disc::date, nullif(x.shares, '')::numeric, nullif(x.price, '')::numeric,
               nullif(x.lag, '')::integer, 1.0, 'auto_approved'::review_status, x.t10::boolean, x.owner, x.asset
          from unnest(${col.fid}::text[], ${col.pid}::text[], ${col.sid}::text[], ${col.side}::text[], ${col.code}::text[], ${col.deriv}::text[],
                      ${col.date}::text[], ${col.disc}::text[], ${col.shares}::text[], ${col.price}::text[], ${col.lag}::text[],
                      ${col.t10}::text[], ${col.owner}::text[], ${col.asset}::text[])
               with ordinality as x(fid, pid, sid, side, code, deriv, date, disc, shares, price, lag, t10, owner, asset, ord)
         order by x.ord`;
      counts.transactions += col.fid.length;
    }
  });
}

// ──────────────────────────────────────────────────────────────────────────
// After a history load: amendments, and the figures for the gap report
// ──────────────────────────────────────────────────────────────────────────

/**
 * Label the Form 4 each stored history 4/A replaces: same issuer, same owner, filed on the date the
 * 4/A names, and exactly one such filing. Only a payload key is added; no row is changed or removed.
 */
export async function labelAmendments(sql: Sql): Promise<{ labelled: number; unmatched: number }> {
  const rows = await sql<{ labelled: number; unmatched: number }[]>`
    with a as (
      select id, external_id, filed_at, filer_company_id as cid, filer_person_id as pid, (payload->>'originalFiled')::date as d
        from filings where source = 'sec_form4' and scope = 'history' and payload->>'amendment' = 'true'
    ), m as (
      select a.external_id, a.filed_at, count(o.id) as n, min(o.id) as oid
        from a left join filings o on o.source = 'sec_form4' and o.filer_company_id = a.cid and o.filer_person_id = a.pid
             and (o.filed_at at time zone 'UTC')::date = a.d and o.payload->>'amendment' is distinct from 'true'
       group by a.id, a.external_id, a.filed_at
    ), u as (
      update filings f set payload = f.payload || jsonb_build_object('supersededBy', x.acc)
        from (select distinct on (oid) oid, external_id as acc from m where n = 1 order by oid, filed_at desc, external_id desc) x
       where f.id = x.oid and f.payload->>'supersededBy' is distinct from x.acc
      returning 1
    )
    select (select count(*) from u)::int as labelled, (select count(*) from m where n <> 1)::int as unmatched`;
  return rows[0]!;
}

/** Over the history filings filed in [from, to]: symbol changes, issuers that stopped filing, counts per quarter. */
export async function historyGaps(sql: Sql, range: { from: string; to: string }) {
  const rows = await sql<{ cid: number; symbols: number; last: string }[]>`
    select filer_company_id::int as cid,
           count(distinct case when upper(btrim(payload->'issuer'->>'ticker')) not in ('', 'NONE', 'N/A', 'NA', 'NULL')
                 then (regexp_split_to_array(upper(btrim(payload->'issuer'->>'ticker')), '[,;/[:space:]]+'))[1] end)::int as symbols,
           (max(filed_at) at time zone 'UTC')::date::text as last
      from filings
     where source = 'sec_form4' and scope = 'history'
       and filed_at >= ${quarterBounds(range.from).start}::date and filed_at < ${quarterBounds(range.to).next}::date
     group by 1`;
  const per = await sql<{ q: string; n: number }[]>`
    select to_char(filed_at at time zone 'UTC', 'YYYY"q"Q') as q, count(*)::int as n
      from filings where source = 'sec_form4' and scope = 'history' group by 1 order by 1`;
  const newest = rows.reduce((a, r) => (r.last > a ? r.last : a), "");
  const newestStart = newest ? quarterBounds(`${newest.slice(0, 4)}q${Math.ceil(Number(newest.slice(5, 7)) / 3)}`).start : "";
  return {
    issuers: rows.length,
    issuersWithSymbolChange: rows.filter((r) => r.symbols > 1).length,
    issuersGoneQuiet: rows.filter((r) => r.last < newestStart).length,
    filingsByQuarter: Object.fromEntries(per.map((r) => [r.q, r.n])),
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Job
// ──────────────────────────────────────────────────────────────────────────

export async function ingestSecForm4Bulk(): Promise<IngestRunResult> {
  const root = process.env.SEC_BULK_DIR;
  const ctx = createRunContext(SOURCE, 300);
  if (!root || !fs.existsSync(root)) {
    ctx.warn("SEC_BULK_DIR is not set or does not exist — nothing to load");
    ctx.extra["skipped"] = "no SEC_BULK_DIR";
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "success", stats: ctx.stats() };
  }
  const range = historyRange(process.env);
  const sql = getDb();
  const startedAt = Date.now();
  const minutes = Number(process.env.SEC_BULK_MAX_MINUTES ?? 40);
  const budgetMs = Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : null;
  const overBudget = () => budgetMs != null && Date.now() - startedAt > budgetMs;

  const stored = new Set((await sql`select external_id from filings where source = 'sec_form4'`).map((r) => String(r.external_id)));
  const counts = newCounts();
  const totals = { nonForm4Dropped: 0, preFloorDropped: 0, skippedExisting: 0, filingsKept: 0, postFloorDropped: 0, amendmentsKept: 0, withFootnotes: 0, noteIdsOnRows: 0, noFootnoteTable: 0 };
  const fnColumns = new Set<string>();
  let originalDateColumn: string | null = null;
  const missingOptional = new Set<string>();
  let quarters = 0;
  let stoppedOnBudget = false;
  let filingsQuarantined = 0;
  let issuerNamesFilled = 0, ownerNamesFilled = 0, nameLookups = 0, nameLookupsFailed = 0;
  let nameLookupsLeft = Number(process.env.SEC_BULK_NAME_LOOKUPS ?? 600);
  if (!Number.isFinite(nameLookupsLeft)) nameLookupsLeft = 0;
  let noName = 0;
  const noNameSample: string[] = [];
  const dataBase = (process.env.SEC_DATA_BASE ?? "https://data.sec.gov").replace(/\/$/, "");
  const nameLookup = async (cik: string): Promise<string | null> =>
    submissionsName(await fetchJson<unknown>(`${dataBase}/submissions/CIK${cik}.json`, { ...sec(), retries: 1 }));

  const dirs = quarterDirs(root).filter((d) => {
    if (!range) return true;
    const q = quarterOf(path.basename(d));
    return q != null && q >= range.from && q <= range.to;
  });
  if (range && dirs.length === 0) ctx.warn(`no quarter folder between ${range.from} and ${range.to} under SEC_BULK_DIR`);
  for (const dir of dirs) {
    if (overBudget()) { stoppedOnBudget = true; break; }
    const skip = (a: string) => stored.has(a);
    const { filings, stats } = await readQuarter(dir, range ? { floor: "0000-00-00", before: FORM4_FLOOR, amendments: true, skip } : { floor: FORM4_FLOOR, skip });
    quarters++;
    totals.nonForm4Dropped += stats.nonForm4Dropped;
    totals.preFloorDropped += stats.preFloorDropped;
    totals.skippedExisting += stats.skippedExisting;
    totals.filingsKept += stats.filingsKept;
    totals.postFloorDropped += stats.postFloorDropped;
    totals.amendmentsKept += stats.amendmentsKept;
    totals.withFootnotes += stats.withFootnotes;
    totals.noteIdsOnRows += stats.noteIdsOnRows;
    if (stats.noFootnoteTable) totals.noFootnoteTable++;
    stats.fnColumns.forEach((c) => fnColumns.add(c));
    originalDateColumn = stats.originalDateColumn ?? originalDateColumn;
    stats.missingOptional.forEach((m) => missingOptional.add(m));
    console.log(`${SOURCE}: ${path.basename(dir)}: ${stats.filingsKept} new Form 4 filings to load (${stats.skippedExisting} already stored, ${stats.preFloorDropped} before the floor, ${stats.nonForm4Dropped} other forms)`);

    const fill = await fillMissingNames(sql, filings, range != null ? nameLookup : undefined, Math.max(0, nameLookupsLeft));
    issuerNamesFilled += fill.issuers; ownerNamesFilled += fill.owners;
    nameLookups += fill.lookups; nameLookupsFailed += fill.lookupsFailed; nameLookupsLeft -= fill.lookups;
    const ok: BulkFiling[] = [];
    for (const f of filings) {
      ctx.rowsSeen++;
      const bad = invalidReason(f);
      if (!bad) { ok.push(f); continue; }
      // History: a filing with no issuer or owner name anywhere is a known gap in the SEC's older sets.
      // It is counted and reported, and does not count toward the "something is wrong" limit.
      if (range != null && (bad === "no issuer name" || bad === "reporting owner has no name")) {
        noName++;
        if (noNameSample.length < 20) noNameSample.push(f.accession);
        continue;
      }
      filingsQuarantined++; ctx.quarantine(f.accession, bad);
    }
    for (let i = 0; i < ok.length; i += BATCH) {
      if (overBudget()) { stoppedOnBudget = true; break; }
      const batch = ok.slice(i, i + BATCH);
      const before = counts.filingsInserted;
      try {
        await writeBatch(sql, batch, counts, range != null);
      } catch (err) {
        ctx.warn(`batch of ${batch.length} failed (${err instanceof Error ? err.message.slice(0, 160) : String(err)}); retrying one filing at a time`);
        for (const f of batch) {
          try { await writeBatch(sql, [f], counts, range != null); } catch (e) {
            filingsQuarantined++;
            ctx.quarantine(f.accession, `write failed: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
          }
        }
      }
      for (const f of batch) stored.add(f.accession);
      ctx.rowsChanged += counts.filingsInserted - before;
    }
    if (stoppedOnBudget) break;
  }

  ctx.extra["quarters_read"] = quarters;
  ctx.extra["with_footnotes"] = totals.withFootnotes;
  ctx.extra["note_ids_on_rows"] = totals.noteIdsOnRows;
  ctx.extra["footnote_ref_columns"] = [...fnColumns].sort();
  ctx.extra["no_footnote_table"] = totals.noFootnoteTable;
  if (range) {
    const a = await labelAmendments(sql);
    const g = await historyGaps(sql, range);
    Object.assign(ctx.extra, {
      scope: HISTORY_SCOPE, range: `${range.from}-${range.to}`, filings_history: counts.filingsHistory,
      post_floor_dropped: totals.postFloorDropped, amendments_in_files: totals.amendmentsKept, original_date_column: originalDateColumn,
      amendments_labelled: a.labelled, amendments_unmatched: a.unmatched, filings_without_security: counts.filingsWithoutSecurity,
      history_issuers: g.issuers, issuers_with_symbol_change: g.issuersWithSymbolChange, issuers_gone_quiet: g.issuersGoneQuiet,
      history_filings_by_quarter: g.filingsByQuarter,
    });
  }
  ctx.extra["filings_new_in_files"] = totals.filingsKept;
  ctx.extra["filings_skipped_existing"] = totals.skippedExisting;
  ctx.extra["pre_floor_dropped"] = totals.preFloorDropped;
  ctx.extra["other_forms_dropped"] = totals.nonForm4Dropped;
  ctx.extra["filings_inserted"] = counts.filingsInserted;
  ctx.extra["filings_tracked"] = counts.filingsTracked;
  ctx.extra["filings_market"] = counts.filingsMarket;
  ctx.extra["filings_quarantined"] = filingsQuarantined;
  ctx.extra["issuer_names_filled"] = issuerNamesFilled;
  ctx.extra["owner_names_filled"] = ownerNamesFilled;
  ctx.extra["name_lookups"] = nameLookups;
  ctx.extra["name_lookups_failed"] = nameLookupsFailed;
  ctx.extra["filings_without_a_name"] = noName;
  ctx.extra["filings_without_a_name_sample"] = noNameSample;
  ctx.extra["transactions_written"] = counts.transactions;
  ctx.extra["companies_created"] = counts.companiesCreated;
  ctx.extra["people_created"] = counts.peopleCreated;
  ctx.extra["securities_created"] = counts.securitiesCreated;
  ctx.extra["ticker_conflicts"] = counts.tickerConflicts;
  ctx.extra["future_dates_nulled"] = counts.futureDatesNulled;
  ctx.extra["missing_optional_columns"] = [...missingOptional];
  ctx.extra["stopped_on_budget"] = stoppedOnBudget;
  ctx.extra["minutes"] = Math.round((Date.now() - startedAt) / 6000) / 10;
  return {
    source: SOURCE,
    rowsSeen: ctx.rowsSeen,
    rowsChanged: ctx.rowsChanged,
    status: stoppedOnBudget ? "partial" : "success",
    stats: ctx.stats(),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ingestSecForm4Bulk()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => { console.error(`✗ ${SOURCE} failed:`, e.message); process.exitCode = 1; })
    .finally(closeDb);
}
