// Form 4 labels for the ingest jobs (x_daily, alerts_digest): loads what the ONE classification
// (shared/src/tradeclass.ts) reads and runs it. Neither job decides for itself what a buy is.
// The pure parts are unit tested (form4class.test.ts).
import { classifyTrades, isCountedSale, isRealBuy, type ClassRow, type FilingNotes, type TradeLabel } from "@stm/shared";
import type { getDb } from "./db.js";

export interface Form4Row {
  id: number; filing_id: number; person_id: number | null; security_id: number | null;
  txn_code: string | null; is_derivative: boolean | null; txn_date: string | null;
  shares: number | null; price: number | null; is_10b5_1: boolean | null;
}
export interface Form4Payload { id: number; footnotes: unknown; footnote_ids: unknown; transactions: unknown }

interface Entry { shares?: unknown; noteIds?: unknown; exercisePrice?: unknown; underlyingShares?: unknown }
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Database rows to classifier rows. The n-th row of a filing (by id) is the n-th payload entry;
 * when the share counts disagree the entry is not that row, so its note ids are not used and the
 * classifier reads the filing's notes the cautious way.
 */
export function classInput(rows: readonly Form4Row[], payloads: readonly Form4Payload[]): { rows: ClassRow[]; notes: Map<number, FilingNotes> } {
  const byFiling = new Map(payloads.map((p) => [Number(p.id), p]));
  const notes = new Map<number, FilingNotes>();
  for (const [id, p] of byFiling) {
    if (!Array.isArray(p.footnotes)) continue;
    const ids = Array.isArray(p.footnote_ids) && p.footnote_ids.length === p.footnotes.length
      ? p.footnote_ids.map((x) => (typeof x === "string" ? x : null)) : null;
    notes.set(id, { texts: p.footnotes.map((t) => (typeof t === "string" ? t : "")), ids });
  }
  const seen = new Map<number, number>();
  const out = [...rows].sort((a, b) => Number(a.id) - Number(b.id)).map((r): ClassRow => {
    const filingId = Number(r.filing_id);
    const n = seen.get(filingId) ?? 0;
    seen.set(filingId, n + 1);
    const list = byFiling.get(filingId)?.transactions;
    let e = Array.isArray(list) ? (list[n] as Entry | undefined) : undefined;
    const shares = r.shares == null ? null : Number(r.shares);
    if (e && (num(e.shares) == null ? shares != null : shares == null || Math.abs(num(e.shares)! - shares) > 0.001)) e = undefined;
    return {
      id: Number(r.id), filingId, source: "sec_form4", code: r.txn_code, isDerivative: r.is_derivative,
      personId: r.person_id == null ? null : Number(r.person_id), securityId: r.security_id == null ? null : Number(r.security_id),
      txnDate: r.txn_date, shares, price: r.price == null ? null : Number(r.price), is10b51: r.is_10b5_1,
      noteIds: e && Array.isArray(e.noteIds) ? e.noteIds.filter((x): x is string => typeof x === "string") : null,
      exercisePrice: num(e?.exercisePrice), underlyingShares: num(e?.underlyingShares),
    };
  });
  return { rows: out, notes };
}

/**
 * Labels for every row of the given Form 4 filings, keyed by transaction id. An exercise is often
 * reported on its own filing, so filings with a code M or X row by the same person on the same day
 * as one of the purchases or sales are read too.
 */
export async function loadForm4Labels(sql: ReturnType<typeof getDb>, filingIds: readonly number[]): Promise<Map<number, TradeLabel>> {
  const wanted = [...new Set(filingIds.map(Number))];
  if (wanted.length === 0) return new Map();
  const others = await sql<{ id: number }[]>`
    select distinct m.filing_id::float8 as id
      from transactions t
      join transactions m on m.person_id = t.person_id and m.txn_date = t.txn_date and m.txn_code in ('M', 'X')
      join filings f on f.id = m.filing_id and f.source = 'sec_form4' and f.scope <> 'history'
     where t.filing_id in ${sql(wanted)} and t.txn_code in ('P', 'S')`;
  const ids = [...new Set([...wanted, ...others.map((o) => Number(o.id))])];
  const rows = await sql<Form4Row[]>`
    select t.id::float8 as id, t.filing_id::float8 as filing_id, t.person_id::float8 as person_id,
           t.security_id::float8 as security_id, t.txn_code, t.is_derivative, t.txn_date::text as txn_date,
           t.shares::float8 as shares, t.price::float8 as price, t.is_10b5_1
      from transactions t join filings f on f.id = t.filing_id
     where f.source = 'sec_form4' and t.filing_id in ${sql(ids)}`;
  const payloads = await sql<Form4Payload[]>`
    select id::float8 as id, payload->'footnotes' as footnotes, payload->'footnoteIds' as footnote_ids,
           payload->'transactions' as transactions
      from filings where source = 'sec_form4' and id in ${sql(ids)}`;
  const input = classInput(rows, payloads);
  return classifyTrades(input.rows, { notes: input.notes });
}

/**
 * The side a post may speak of. A Form 4 row is a buy only when it is a real buy and a sale only
 * when it is a counted sale; any other "buy" or "sell" row becomes 'other'. Congress rows keep
 * the side their report gives.
 */
export function countedSide(source: string, side: string, label: TradeLabel | undefined): string {
  if (source !== "sec_form4") return side;
  if (side === "buy") return isRealBuy({ cls: label }) ? side : "other";
  if (side === "sell") return isCountedSale({ cls: label }) ? side : "other";
  return side;
}

/** A cluster needs this many distinct insiders with a real buy of one ticker. */
export const CLUSTER_MIN_BUYERS = 3;

export interface BuyRow { id: number; ticker: string; person_id: number | null; filing_id: number; filed_at: string; value: number | null }
export interface Cluster { ticker: string; buyers: number; total: number; latest: string; latest_filing_id: number }

/** Cluster buys among code P rows (newest filing first): real buys only, the latest one in the window. */
export function clusterBuys(buys: readonly BuyRow[], labels: ReadonlyMap<number, TradeLabel>, sinceIso: string, top = 2): Cluster[] {
  const byTicker = new Map<string, { people: Set<number | null>; total: number; latest: string; filing: number }>();
  for (const b of buys) {
    if (!isRealBuy({ cls: labels.get(Number(b.id)) })) continue;
    const e = byTicker.get(b.ticker) ?? { people: new Set(), total: 0, latest: b.filed_at, filing: b.filing_id };
    e.people.add(b.person_id); e.total += b.value ?? 0; byTicker.set(b.ticker, e);
  }
  return [...byTicker.entries()]
    .map(([ticker, e]) => ({ ticker, buyers: e.people.size, total: e.total, latest: e.latest, latest_filing_id: e.filing }))
    .filter((c) => c.buyers >= CLUSTER_MIN_BUYERS && Date.parse(c.latest) >= Date.parse(sinceIso))
    .sort((x, y) => y.buyers - x.buyers || y.total - x.total).slice(0, top);
}
