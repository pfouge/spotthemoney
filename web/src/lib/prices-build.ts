// The prices of the current build: the database read (lib/prices.ts holds the rules). Called once
// per build from lib/flagship.ts, and only when the switch is on. Server only.
import type { PriceActionKind } from "@stm/shared";
import { emptyPrices, PRICE_HISTORY_DAYS, type PricesData, type SecurityPrices } from "./prices";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = any;

/** Bars, actions, facts and coming earnings dates of the securities given. Empty while app_settings prices_enabled is not true. */
export async function loadPrices(sql: Sql, builtAt: string, securityIds: readonly number[]): Promise<PricesData> {
  const out = emptyPrices();
  const [on] = (await sql`select value = 'true'::jsonb as on from app_settings where key = 'prices_enabled'`) as { on: boolean }[];
  if (!on?.on || !securityIds.length) return out;
  const ids = sql.array(securityIds);
  const since = new Date(Date.parse(builtAt) - PRICE_HISTORY_DAYS * 86400_000).toISOString().slice(0, 10);
  const of = (id: number): SecurityPrices => {
    let p = out.bySecurity.get(Number(id));
    if (!p) { p = { bars: [], actions: [], marketCap: null, adsRatio: null, earnings: [] }; out.bySecurity.set(Number(id), p); }
    return p;
  };
  const bars = (await sql`
    select security_id, day::text as day, open::float8 as open, high::float8 as high, low::float8 as low, close::float8 as close, volume::float8 as volume
      from daily_prices where security_id = any(${ids}::bigint[]) and day >= ${since}::date
     order by security_id, day`) as { security_id: number; day: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }[];
  for (const { security_id, ...b } of bars) of(security_id).bars.push(b);
  const actions = (await sql`
    select security_id, ex_date::text as ex_date, kind, ratio::float8 as ratio, amount::float8 as amount
      from price_actions where security_id = any(${ids}::bigint[]) order by security_id, ex_date`) as { security_id: number; ex_date: string; kind: PriceActionKind; ratio: number | null; amount: number | null }[];
  for (const a of actions) of(a.security_id).actions.push({ exDate: a.ex_date, kind: a.kind, ratio: a.ratio, amount: a.amount });
  const facts = (await sql`
    select security_id, market_cap::float8 as market_cap, ads_ratio::float8 as ads_ratio
      from security_facts where security_id = any(${ids}::bigint[])`) as { security_id: number; market_cap: number | null; ads_ratio: number | null }[];
  for (const f of facts) { const p = of(f.security_id); p.marketCap = f.market_cap; p.adsRatio = f.ads_ratio; }
  const earnings = (await sql`
    select security_id, day::text as day, is_estimate, time_of_day
      from earnings_dates where security_id = any(${ids}::bigint[]) and day >= ${builtAt.slice(0, 10)}::date - 1
     order by security_id, day`) as { security_id: number; day: string; is_estimate: boolean; time_of_day: string | null }[];
  for (const e of earnings) of(e.security_id).earnings.push({ day: e.day, estimate: e.is_estimate, timeOfDay: e.time_of_day });
  return out;
}

export function pricesLog(d: PricesData): string {
  const all = [...d.bySecurity.values()];
  return `prices: ${all.filter((p) => p.bars.length).length} securities with bars, ${all.filter((p) => p.marketCap != null).length} with a market cap, ${all.filter((p) => p.earnings.length).length} with an earnings date`;
}
