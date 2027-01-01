// The ONE classification of Form 4 stock trades. Every page, chart, feed, file and count reads the
// label this module gives a row; nothing else on the site decides what a "real buy" is.
//
// A REAL BUY is a non-derivative Form 4 row with code P (open-market or private purchase) that is
// none of these:
//   option_exercise  the same person has a code M (or X) row on the same date and the P row's price
//                    is the exercise price, or its share count is the exercised share count (split M
//                    rows are added up first); or the row's own footnote says the purchase was part
//                    of an option exercise, a "cashless exercise" included.
//   espp             the footnote says an employee stock purchase plan made the purchase.
//   drip             the footnote says it was a dividend reinvestment.
//   company_plan     the footnote says a 401(k) or similar company plan made the purchase.
//   plan_10b5_1      the filing ticks the Rule 10b5-1 box.
//   duplicate        another filing already reports this same trade (web/src/lib/joint.ts).
// A code S row is a counted sale unless it is an exercise_sale (the same person exercised options
// that day, or the footnote says the sale was part of a cashless exercise), under a 10b5-1 plan, or
// a duplicate. Nothing is ever removed: an excluded row stays in every table with its reason.
//
// Footnotes. A filing's notes belong to rows. Where the stored filing records which note ids a row
// carries (ParsedTransaction.noteIds, stored since 2027-01), only those notes are read for that
// row. Older stored filings keep a flat list: then the wording has to say that the PURCHASE (not a
// holding) went through the plan or exercise, a note is tied to a row by the share count or price
// it states when the filing has several purchases, and a case that cannot be tied is flagged
// `review` so a person can look. One note never silently takes out every trade of a filing.
//
// Pure: no database, no Node APIs. The site build, the on-demand Worker and the ingest jobs all
// call it. Tests: scripts/tradeclass.test.ts.

import { planPurchaseKind, type PlanKind } from "./planpurchase.js";

export const TRADECLASS_VERSION = 1;

export type BuyExclusion = "option_exercise" | "espp" | "drip" | "company_plan" | "plan_10b5_1" | "duplicate";
export type SaleExclusion = "exercise_sale" | "plan_10b5_1" | "duplicate";
export type Exclusion = BuyExclusion | SaleExclusion;
/** How a label was decided. */
export type Basis = "rows" | "note" | "note_filing" | "box" | "joint";

export interface TradeLabel {
  /** buy: Form 4 stock row, code P. sale: Form 4 stock row, code S. none: every other row. */
  kind: "buy" | "sale" | "none";
  /** null: counted (a real buy, or a sale counted by default). */
  excl: Exclusion | null;
  basis?: Basis;
  /** Set when the case is unclear: a sentence for the review list. The label above still stands. */
  review?: string;
}

export const NO_LABEL: TradeLabel = Object.freeze({ kind: "none", excl: null }) as TradeLabel;

export interface ClassRow {
  id: number; filingId: number; personId: number | null; securityId: number | null;
  source: string; code: string | null; isDerivative: boolean | null;
  txnDate: string | null; shares: number | null; price: number | null; is10b51: boolean | null;
  /** Footnote ids this row carries in the filing ("F1"); null or undefined when the stored filing does not record them. */
  noteIds?: readonly string[] | null;
  /** Derivative rows: the conversion or exercise price and the underlying shares, when stored. */
  exercisePrice?: number | null; underlyingShares?: number | null;
}
/** A filing's footnotes: the texts, and their ids in the same order when the stored filing has them. */
export interface FilingNotes { texts: readonly string[]; ids?: readonly (string | null)[] | null }

export interface ClassifyOptions {
  notes?: ReadonlyMap<number, FilingNotes> | ((filingId: number) => FilingNotes | undefined);
  /** Duplicate row id -> the row that keeps the trade (web/src/lib/joint.ts). */
  duplicateOf?: ReadonlyMap<number, number>;
}

// ── wording ───────────────────────────────────────────────────────────────────────────────
const clean = (s: string) => s.replace(/&(?:apos|#39|#x27);/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, "&").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
const sentences = (s: string) => clean(s).split(/(?<=[.;])\s+/);
/** Wording about what is held, not about this transaction. */
const HOLDING = /^\W*(?:includes?|including|balance|total|consists?|excludes?|also includes)\b|\b(?:held|beneficially owned|remain(?:s|ing)? outstanding|not (?:purchased|acquired|made|exercised))\b/i;
const THING = "(?:shares?|securities|purchases?|acquisitions?|transactions?|stock|adss?|units?|sales?|dispositions?)";
const OPTION = "(?:(?:stock |share )?options?|warrants?|stock appreciation rights?|SARs?)";
const EXERCISE_NOTE: RegExp[] = [
  new RegExp(`\\b(?:cashless|net|broker[- ]assisted|same[- ]day[- ]sale)\\s+exercise\\b`, "i"),
  new RegExp(`\\b${THING}\\b[^.;]{0,140}\\b(?:upon|on|through|pursuant to|in connection with|as a result of|as part of|via|by|from|following)\\b[^.;]{0,60}\\bexercis\\w*\\b[^.;]{0,80}\\b${OPTION}`, "i"),
  new RegExp(`^\\W*(?:represents?|reflects?|reports?)\\b[^.;]{0,60}\\bexercis\\w*\\b[^.;]{0,80}\\b${OPTION}`, "i"),
  new RegExp(`\\bexercis\\w*\\s+(?:of\\s+)?[^.;]{0,60}\\b${OPTION}\\b[^.;]{0,120}\\b(?:exercise price|strike price)\\b`, "i"),
];
const SALE_FOR_EXERCISE = new RegExp(`\\b(?:sold|sale|sales|proceeds)\\b[^.;]{0,120}\\b(?:to\\s+(?:pay|cover|fund|satisfy)|used to (?:pay|cover|fund|satisfy))\\b[^.;]{0,60}\\b(?:exercise price|option (?:exercise|cost)|strike price)`, "i");

/** True when the note says the transaction itself was part of an option exercise. */
export function isExerciseNote(note: string): boolean {
  return sentences(note).some((s) => !HOLDING.test(s) && (EXERCISE_NOTE.some((re) => re.test(s)) || SALE_FOR_EXERCISE.test(s)));
}
const PLAN_EXCL: Record<PlanKind, BuyExclusion> = { espp: "espp", drip: "drip", plan: "company_plan" };

// ── numbers ───────────────────────────────────────────────────────────────────────────────
const pos = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n > 0;
const samePrice = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005, 0.005 * Math.max(a, b));
const sameShares = (a: number, b: number) => Math.abs(a - b) <= 1;
/** The ways a filer writes a number in a note: 550000, 550,000, 1.66, $1.66. */
function mentions(note: string, n: number | null): boolean {
  if (!pos(n)) return false;
  const plain = Number.isInteger(n) ? String(n) : String(+n.toFixed(4));
  const [int, frac] = plain.split(".");
  const withCommas = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? `.${frac}` : "");
  const esc = (s: string) => s.replace(/[.$]/g, "\\$&");
  const re = new RegExp(`(?<![\\d.,])(?:${esc(plain)}|${esc(withCommas)})(?:0*)(?![\\d]|[.,]\\d)`);
  return re.test(clean(note));
}

const isForm4Stock = (r: ClassRow) => r.source === "sec_form4" && r.isDerivative !== true;
const isBuyRow = (r: ClassRow) => isForm4Stock(r) && r.code === "P";
const isSaleRow = (r: ClassRow) => isForm4Stock(r) && r.code === "S";
const isExerciseRow = (r: ClassRow) => r.source === "sec_form4" && (r.code === "M" || r.code === "X");

/** The exercise rows that can explain a P or S row: same person and day, same stock or same filing. */
function exerciseRowsFor(r: ClassRow, byPersonDay: Map<string, ClassRow[]>): ClassRow[] {
  if (r.personId == null || !r.txnDate) return [];
  return (byPersonDay.get(`${r.personId}|${r.txnDate}`) ?? []).filter((m) => m.filingId === r.filingId || m.securityId == null || r.securityId == null || m.securityId === r.securityId);
}

/** Notes that belong to a row: its own when the filing records them, else the whole filing's. */
function notesFor(r: ClassRow, fn: FilingNotes | undefined): { texts: string[]; tied: boolean } {
  if (!fn || !fn.texts.length) return { texts: [], tied: Array.isArray(r.noteIds) };
  if (Array.isArray(r.noteIds) && fn.ids && fn.ids.length === fn.texts.length) {
    const want = new Set(r.noteIds.map((x) => x.toUpperCase()));
    return { texts: fn.texts.filter((_, i) => { const id = fn.ids![i]; return id != null && want.has(id.toUpperCase()); }), tied: true };
  }
  return { texts: [...fn.texts], tied: false };
}

type NoteFinding = { excl: BuyExclusion; note: string } | null;
function buyNote(texts: readonly string[]): NoteFinding {
  for (const t of texts) if (isExerciseNote(t)) return { excl: "option_exercise", note: t };
  for (const t of texts) { const k = planPurchaseKind(t); if (k) return { excl: PLAN_EXCL[k], note: t }; }
  return null;
}

/**
 * Label every row. Rows of other sources, derivative rows and other codes get kind "none".
 * Pass every row of the filings involved (code M rows are what the exercise rule reads).
 */
export function classifyTrades(rows: readonly ClassRow[], opts: ClassifyOptions = {}): Map<number, TradeLabel> {
  const noteOf = typeof opts.notes === "function" ? opts.notes : (id: number) => (opts.notes as ReadonlyMap<number, FilingNotes> | undefined)?.get(id);
  const dup = opts.duplicateOf;
  const byPersonDay = new Map<string, ClassRow[]>();
  const buysByFiling = new Map<number, ClassRow[]>();
  for (const r of rows) {
    if (isExerciseRow(r) && r.personId != null && r.txnDate) { const k = `${r.personId}|${r.txnDate}`; const a = byPersonDay.get(k); if (a) a.push(r); else byPersonDay.set(k, [r]); }
    if (isBuyRow(r)) { const a = buysByFiling.get(r.filingId); if (a) a.push(r); else buysByFiling.set(r.filingId, [r]); }
  }
  const out = new Map<number, TradeLabel>();

  // Purchases, filing by filing (a note without row ids has to be shared out among the filing's purchases).
  for (const [filingId, buys] of buysByFiling) {
    const fn = noteOf(filingId);
    // Row-based exercise test first: it needs no wording.
    const byRows = new Map<number, "match" | "unclear">();
    for (const r of buys) {
      const ex = exerciseRowsFor(r, byPersonDay);
      if (!ex.length) continue;
      const deriv = ex.filter((m) => m.isDerivative === true), stock = ex.filter((m) => m.isDerivative !== true);
      const prices = [...deriv.flatMap((m) => [m.exercisePrice, m.price]), ...stock.map((m) => m.price)].filter(pos);
      const derivShares = deriv.reduce((a, m) => a + (pos(m.underlyingShares) ? m.underlyingShares : m.shares ?? 0), 0);
      const stockShares = stock.reduce((a, m) => a + (m.shares ?? 0), 0);
      const mine = buys.filter((b) => b.personId === r.personId && b.txnDate === r.txnDate && b.securityId === r.securityId);
      const mineTotal = mine.reduce((a, b) => a + (b.shares ?? 0), 0);
      const mineAtPrice = mine.filter((b) => pos(b.price) && pos(r.price) && samePrice(b.price, r.price)).reduce((a, b) => a + (b.shares ?? 0), 0);
      const priceHit = pos(r.price) && prices.some((p) => samePrice(p, r.price as number));
      const totals = [derivShares, stockShares].filter(pos);
      const singles = ex.map((m) => (m.isDerivative === true && pos(m.underlyingShares) ? m.underlyingShares : m.shares)).filter(pos);
      const sharesHit = pos(r.shares) && ([...totals, ...singles].some((n) => sameShares(n, r.shares as number)) || totals.some((n) => sameShares(n, mineTotal) || sameShares(n, mineAtPrice)));
      // When the exercise's own shares are already reported as a code M stock row, a P row that only
      // shares a share count with it is a second acquisition: not enough to call it the exercise.
      if (priceHit || (sharesHit && !pos(stockShares))) byRows.set(r.id, "match");
      else byRows.set(r.id, "unclear");
    }
    // Footnotes.
    const found = new Map<number, { f: NoteFinding; tied: boolean }>();
    for (const r of buys) { const n = notesFor(r, fn); found.set(r.id, { f: buyNote(n.texts), tied: n.tied }); }
    const untied = buys.filter((r) => !found.get(r.id)!.tied && found.get(r.id)!.f);
    // A flat note in a filing with several purchases: tie it to the rows whose numbers it states.
    const numberTied = new Set<number>();
    if (untied.length > 1) for (const r of untied) { const note = found.get(r.id)!.f!.note; if (mentions(note, r.shares) || mentions(note, r.price)) numberTied.add(r.id); }

    for (const r of buys) {
      const label: TradeLabel = { kind: "buy", excl: null };
      const fr = found.get(r.id)!;
      if (dup?.has(r.id)) { label.excl = "duplicate"; label.basis = "joint"; }
      else if (byRows.get(r.id) === "match") { label.excl = "option_exercise"; label.basis = "rows"; }
      else if (fr.f && fr.tied) { label.excl = fr.f.excl; label.basis = "note"; }
      else if (fr.f) {
        if (untied.length === 1 || numberTied.has(r.id)) { label.excl = fr.f.excl; label.basis = "note_filing"; }
        else if (numberTied.size > 0) label.review = "A footnote in this filing describes another purchase as a plan purchase or option exercise; it names other figures than this row's.";
        else { label.excl = fr.f.excl; label.basis = "note_filing"; label.review = "A footnote says purchases in this filing were a plan purchase or option exercise, and the stored filing does not say which rows it belongs to."; }
      } else if (r.is10b51 === true) { label.excl = "plan_10b5_1"; label.basis = "box"; }
      if (label.excl == null && byRows.get(r.id) === "unclear" && !label.review) label.review = "The same person reported an option exercise on the same day; this purchase's price and share count match neither the exercise price nor the exercised shares.";
      if (label.excl == null && r.is10b51 === true) { label.excl = "plan_10b5_1"; label.basis = "box"; }
      out.set(r.id, label);
    }
  }

  for (const r of rows) {
    if (out.has(r.id)) continue;
    if (!isSaleRow(r)) { out.set(r.id, NO_LABEL); continue; }
    const label: TradeLabel = { kind: "sale", excl: null };
    if (dup?.has(r.id)) { label.excl = "duplicate"; label.basis = "joint"; }
    else if (exerciseRowsFor(r, byPersonDay).length) { label.excl = "exercise_sale"; label.basis = "rows"; }
    else {
      const n = notesFor(r, noteOf(r.filingId));
      // A flat note is read for a sale only when the filing records row ids: "cashless exercise" in a
      // filing-wide note says nothing about which of its sales it means.
      if (n.tied && n.texts.some(isExerciseNote)) { label.excl = "exercise_sale"; label.basis = "note"; }
      else if (r.is10b51 === true) { label.excl = "plan_10b5_1"; label.basis = "box"; }
    }
    out.set(r.id, label);
  }
  return out;
}

// ── the predicates every consumer uses ─────────────────────────────────────────────────────
type Labelled = { cls?: TradeLabel | null };
/** A purchase an insider chose to make on the market: the only kind counted as a buy. */
export const isRealBuy = (t: Labelled): boolean => t.cls?.kind === "buy" && t.cls.excl == null;
/** A sale counted by default: open-market, outside a plan, not tied to an option exercise. */
export const isCountedSale = (t: Labelled): boolean => t.cls?.kind === "sale" && t.cls.excl == null;
/** A real buy or a counted sale: what the default charts, maps and totals add up. */
export const isCountedTrade = (t: Labelled): boolean => isRealBuy(t) || isCountedSale(t);
/** A code P row that is not counted as a buy, whatever the reason. */
export const isExcludedBuy = (t: Labelled): boolean => t.cls?.kind === "buy" && t.cls.excl != null;

/** Plain words for a row's exclusion, as shown beside the row. Null for a counted row. */
export function exclusionLabel(cls: TradeLabel | null | undefined): string | null {
  if (!cls || cls.excl == null) return null;
  if (cls.kind === "sale") {
    switch (cls.excl) {
      case "exercise_sale": return "Option exercise sale";
      case "plan_10b5_1": return "10b5-1 plan sale, not counted by default";
      default: return "Also in another filing, counted once";
    }
  }
  switch (cls.excl) {
    case "option_exercise": return "Option exercise, not counted as a buy";
    case "espp": return "Employee stock purchase plan, not counted as a buy";
    case "drip": return "Dividend reinvestment, not counted as a buy";
    case "company_plan": return "Company plan purchase, not counted as a buy";
    case "plan_10b5_1": return "10b5-1 plan purchase, not counted as a buy";
    default: return "Also in another filing, counted once";
  }
}
/** Short tag for tables and the trade map's tooltip. */
export function exclusionTag(cls: TradeLabel | null | undefined): string | null {
  if (!cls || cls.excl == null) return null;
  switch (cls.excl) {
    case "option_exercise": return "option exercise";
    case "exercise_sale": return "option exercise sale";
    case "espp": return "employee plan";
    case "drip": return "dividend reinvestment";
    case "company_plan": return "company plan";
    case "plan_10b5_1": return "10b5-1 plan";
    default: return "also in another filing";
  }
}

/** Bits for packed data files (the trade map). 1 and 2 keep their old meaning. */
export const CLS_BITS = { plan10b51: 1, exerciseSale: 2, exerciseBuy: 4, companyPlan: 8 } as const;
export function clsBits(t: { is10b51?: boolean | null; cls?: TradeLabel | null }): number {
  let b = t.is10b51 === true ? CLS_BITS.plan10b51 : 0;
  const e = t.cls?.excl;
  if (e === "exercise_sale") b |= CLS_BITS.exerciseSale;
  if (e === "option_exercise") b |= CLS_BITS.exerciseBuy;
  if (e === "espp" || e === "drip" || e === "company_plan") b |= CLS_BITS.companyPlan;
  return b;
}

/** One line for a build or job log, to compare with SQL. */
export function classLog(labels: Iterable<TradeLabel>, where: string): string {
  const n: Record<string, number> = {}; let buys = 0, real = 0, sales = 0, counted = 0, review = 0;
  for (const l of labels) {
    if (l.kind === "buy") { buys++; if (l.excl == null) real++; else n[l.excl] = (n[l.excl] ?? 0) + 1; }
    else if (l.kind === "sale") { sales++; if (l.excl == null) counted++; else n[`sale_${l.excl}`] = (n[`sale_${l.excl}`] ?? 0) + 1; }
    if (l.review) review++;
  }
  const parts = Object.entries(n).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${k} ${v}`).join(", ");
  return `[${where}] trade classes v${TRADECLASS_VERSION}: ${real} real buys of ${buys} code P stock rows, ${counted} counted sales of ${sales} code S stock rows; not counted: ${parts || "none"}; ${review} flagged for review`;
}
