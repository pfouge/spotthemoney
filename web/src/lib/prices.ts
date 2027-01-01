// Price facts beside insider buys (items 9 and 10): what insiders paid, the latest close, the change
// since a reader could first act, market cap, volume and the next earnings date. Pure: the reading
// is lib/prices-build.ts, the rules are shared/src/prices.ts. NO price provider is chosen yet, so
// the whole thing is switched off and no page says anything about prices.
//
// Before PRICES_LIVE becomes true: write the provider adapter (ingest/src/lib/priceprovider.ts),
// load the data, set PRICE_SOURCE_CREDIT to the wording the licence asks for (a build with the
// switch on and no credit fails: pricesLaunchProblem), then set app_settings prices_enabled.
import { adjust, avgDailyVolume, avgPricePaid, changeSince, entryDay, isLowVolume, isRealBuy, isStalePrice, newYorkTime, splitFactorAfter, type PriceAction, type PriceBar } from "@stm/shared";
import { adsRatio } from "./adsratio";
import type { Flagship, Security, Txn } from "./flagship-core";

const PRICES_LIVE = false;
/** A local build with PUBLIC_PRICES_PREVIEW=1 turns the display on, to check it against test data. No workflow sets it. */
export const PRICES_ENABLED: boolean = PRICES_LIVE || import.meta.env?.PUBLIC_PRICES_PREVIEW === "1";
/** The data source credit printed under the figures. Empty until there is a provider. */
export const PRICE_SOURCE_CREDIT: string = "";
/** Days of bars the build reads. */
export const PRICE_HISTORY_DAYS = 400;

/** Why the live switch may not be on yet, or null. Called by PriceFacts.astro at build time. */
export function pricesLaunchProblem(live: boolean = PRICES_LIVE, credit: string = PRICE_SOURCE_CREDIT): string | null {
  return live && !credit.trim() ? "PRICES_LIVE is on but PRICE_SOURCE_CREDIT does not say where the prices come from." : null;
}

export interface EarningsDate { day: string; estimate: boolean; timeOfDay: string | null }
export interface SecurityPrices { bars: PriceBar[]; actions: PriceAction[]; marketCap: number | null; adsRatio: number | null; earnings: EarningsDate[] }
export interface PricesData { bySecurity: Map<number, SecurityPrices> }
export const emptyPrices = (): PricesData => ({ bySecurity: new Map() });

export interface PriceFactsData {
  ticker: string;
  avgPaid: number | null;
  close: { day: string; value: number } | null;
  /** The first market open after the newest real-buy filing was public; set even when there is no price for it. */
  entry: string | null;
  changePct: number | null;
  marketCap: number | null;
  avgShares: number | null; avgDollars: number | null;
  earnings: EarningsDate | null;
  lowVolume: boolean;
  /** What "insiders paid" and the change are measured over, said under the figures. */
  scope: string;
}

/**
 * The price facts of one security beside its insider buys, or null when there are no price data at
 * all (switch off or empty tables): then nothing is printed, not even a dash. `buys` may hold any
 * rows; only real buys of this security count. `publicAt` is when the newest of them became public.
 */
export function priceFacts(m: Pick<Flagship, "prices" | "builtAt" | "footnotes">, security: Pick<Security, "id" | "ticker">, buys: readonly Txn[], publicAt: string | null | undefined, scope = ""): PriceFactsData | null {
  if (!m.prices?.bySecurity.size) return null;
  const p = m.prices.bySecurity.get(security.id);
  const today = newYorkTime(new Date(m.builtAt)).day;
  const actions = p?.actions ?? [];
  const bars = adjust(p?.bars ?? [], actions);
  const newest = bars.filter((b) => b.close != null && b.close > 0).at(-1);
  const fresh = newest != null && !isStalePrice(newest.day, today);
  const real = buys.filter((t) => t.securityId === security.id && t.side === "buy" && isRealBuy(t));
  const entry = real.length ? entryDay(publicAt) : null;
  const ratio = p?.adsRatio ?? adsRatio(real.map((t) => m.footnotes.get(t.filingId) ?? []));
  const paid = avgPricePaid(real.map((t) => ({ shares: t.shares, value: t.value, price: t.price, splitFactor: splitFactorAfter(actions, t.txnDate ?? today, today) })), ratio, fresh ? newest.close : null);
  const vol = fresh ? avgDailyVolume(bars) : null;
  const next = (p?.earnings ?? []).filter((e) => e.day >= today).sort((a, b) => a.day.localeCompare(b.day))[0] ?? null;
  return {
    ticker: security.ticker, avgPaid: paid,
    close: fresh ? { day: newest.day, value: newest.close! } : null,
    entry, changePct: fresh && entry ? changeSince(p!.bars, actions, entry)?.pct ?? null : null,
    marketCap: p?.marketCap ?? null,
    avgShares: vol?.shares ?? null, avgDollars: vol?.dollars ?? null,
    earnings: next, lowVolume: isLowVolume(vol), scope,
  };
}

/** When a filing became public, for entryDay: the filing's stamp, or the disclosure date. Congress reports use the date only. */
export const publicAtOf = (t: Pick<Txn, "source" | "filedAt" | "disclosedAt">): string | null =>
  t.source === "sec_form4" ? t.filedAt ?? t.disclosedAt : t.disclosedAt?.slice(0, 10) ?? null;

/** The newest of the public times among the rows (by entry day, then the stamp itself). */
export function newestPublicAt(rows: readonly Pick<Txn, "source" | "filedAt" | "disclosedAt">[]): string | null {
  let best: string | null = null, key = "";
  for (const t of rows) {
    const at = publicAtOf(t), d = entryDay(at);
    if (at && d && `${d} ${at}` > key) { key = `${d} ${at}`; best = at; }
  }
  return best;
}

/** One security's bars and splits as read for this build, or null when there are none (the price chart, lib/pricechart.ts). */
export const barsOf = (m: Pick<Flagship, "prices">, security: Pick<Security, "id">): SecurityPrices | null => m.prices?.bySecurity.get(security.id) ?? null;
