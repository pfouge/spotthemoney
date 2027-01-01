// Source: daily prices, corporate actions, security facts and earnings dates, from whichever price
// provider PRICE_PROVIDER names (lib/priceprovider.ts; migration 0047). NO provider is chosen yet:
// without one the run is a skip. On demand, not part of the daily batch, until there is one.
//
// WHICH SECURITIES. Active US equity, ETF and ADR securities with a published insider open-market
// purchase (code P, not derivative, not under a 10b5-1 plan: a superset of the site's real buys) or
// a published House or Senate row, disclosed in the last PRICES_LOOKBACK_DAYS. Never-loaded ones
// first, then the longest unloaded, so a run that stops on its budget is carried on by the next.
//
// STORING. Prices as traded (unadjusted), so a split never makes stored rows stale and a re-run
// rewrites nothing. Today's bar (New York) is dropped: it may still be forming. A symbol_change
// action is recorded and counted; it re-points nothing.
//
// STOPPING. PRICES_MAX_MINUTES (default 30) ends the run as "partial" with `remaining`; five
// batches in a row failing ends it as "failed". Stats hold counts only.
//
// Env: PRICE_PROVIDER, PRICES_MAX_MINUTES, PRICES_BATCH (symbols per request, default 100).

import { createRunContext, SystemicFailureError } from "../lib/run.js";
import { getDb } from "../lib/db.js";
import { loadProvider, type PriceProvider } from "../lib/priceprovider.js";
import { newYorkTime, shiftDays, type IngestRunResult } from "@stm/shared";

const SOURCE = "prices_daily";
export const PRICES_LOOKBACK_DAYS = 400;
/** Days fetched again before the newest stored bar, to pick up late corrections. */
export const PRICES_OVERLAP_DAYS = 7;
export const PRICES_DEFAULT_MINUTES = 30;
export const PRICES_DEFAULT_BATCH = 100;
export const PRICES_MAX_CONSECUTIVE_FAILURES = 5;
const ACTIONS_AHEAD_DAYS = 30;
const EARNINGS_AHEAD_DAYS = 180;
const CHUNK = 2000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = any;

const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
/** A message with no query string and no key in it. */
export const safeMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/\?\S*/g, "").replace(/\b(api_?key|token|key)=\S+/gi, "$1=…").slice(0, 200);

export interface PricesOptions { now?: Date; maxMinutes?: number; batch?: number }

export async function runPrices(sql: Sql, provider: PriceProvider, opts: PricesOptions = {}): Promise<IngestRunResult> {
  const ctx = createRunContext(SOURCE);
  const startedAt = Date.now();
  const today = newYorkTime(opts.now ?? new Date()).day;
  const since = shiftDays(today, -PRICES_LOOKBACK_DAYS);
  const budgetMs = (opts.maxMinutes ?? PRICES_DEFAULT_MINUTES) * 60_000;
  const size = Math.max(1, Math.floor(provider.batchSize ?? opts.batch ?? PRICES_DEFAULT_BATCH));
  const source = provider.code;

  const secs = (await sql`
    select s.id, upper(s.ticker::text) as ticker, (select max(d.day)::text from daily_prices d where d.security_id = s.id) as last
      from securities s
     where s.is_active and s.type::text in ('equity', 'etf', 'adr')
       and exists (select 1 from transactions t join filings f on f.id = t.filing_id
                    where t.security_id = s.id and f.is_published and coalesce(t.disclosed_at, f.filed_at::date) >= ${since}::date
                      and (f.source::text in ('house_ptr', 'senate_ptr')
                        or (f.source::text = 'sec_form4' and t.txn_code = 'P' and t.side::text = 'buy'
                            and t.is_derivative is not true and t.is_10b5_1 is not true)))
     order by 3 nulls first, 2`) as { id: number; ticker: string; last: string | null }[];
  const bySymbol = new Map<string, { ids: number[]; last: string | null }>();
  for (const s of secs) {
    const e = bySymbol.get(s.ticker);
    if (e) e.ids.push(s.id); else bySymbol.set(s.ticker, { ids: [s.id], last: s.last });
  }
  const symbols = [...bySymbol.keys()];

  const c = { symbols: symbols.length, batches: 0, failed_batches: 0, bars: 0, bars_dropped_today: 0, actions: 0, symbol_changes: 0, facts: 0, earnings: 0, symbols_without_bars: 0, invalid_rows: 0, remaining: 0 };
  let consecutive = 0, done = 0, lastFailure = "", stoppedOnBudget = false;
  const invalid = (what: string, symbol: string) => { c.invalid_rows++; ctx.quarantine(`${symbol} ${what}`, `invalid ${what} row from the provider`); };
  // No table alias in these inserts: postgres.js picks its helper by the last keyword before it, and "as" is not "insert".
  const write = async (rows: Record<string, unknown>[], run: (part: Record<string, unknown>[]) => Promise<{ count?: number }>) => {
    let n = 0;
    for (let i = 0; i < rows.length; i += CHUNK) n += (await run(rows.slice(i, i + CHUNK))).count ?? 0;
    ctx.rowsChanged += n;
    return n;
  };
  /** One row per security and key: an upsert may not touch a row twice. */
  const spread = <T extends { symbol: string }>(rows: T[], key: (r: T) => string, row: (r: T, securityId: number) => Record<string, unknown>) => {
    const out = new Map<string, Record<string, unknown>>();
    for (const r of rows) for (const id of bySymbol.get(r.symbol)?.ids ?? []) out.set(`${id} ${key(r)}`, row(r, id));
    return [...out.values()];
  };

  for (let i = 0; i < symbols.length; i += size) {
    if (Date.now() - startedAt >= budgetMs) { stoppedOnBudget = true; break; }
    const batch = symbols.slice(i, i + size);
    const ids = batch.flatMap((s) => bySymbol.get(s)!.ids);
    const from = batch.map((s) => { const last = bySymbol.get(s)!.last; return last ? shiftDays(last, -PRICES_OVERLAP_DAYS) : since; }).sort()[0]!;
    c.batches++;
    try {
      const bars = await provider.dailyBars(batch, from, today);
      const actions = await provider.actions(batch, since, shiftDays(today, ACTIONS_AHEAD_DAYS));
      const facts = await provider.facts(batch);
      const earnings = await provider.earnings(batch, today, shiftDays(today, EARNINGS_AHEAD_DAYS));

      const got = new Set<string>();
      const goodBars = bars.filter((b) => {
        if (isDay(b.day) && b.day >= today) { c.bars_dropped_today++; return false; }
        if (!isDay(b.day) || positive(b.close) == null) { invalid("price", b.symbol); return false; }
        got.add(b.symbol); ctx.rowsSeen++; return true;
      });
      c.symbols_without_bars += batch.filter((s) => !got.has(s) && !bySymbol.get(s)!.last).length;
      c.bars += await write(spread(goodBars, (b) => b.day, (b, security_id) => ({ security_id, day: b.day, open: positive(b.open), high: positive(b.high), low: positive(b.low), close: b.close,
        volume: typeof b.volume === "number" && b.volume >= 0 ? Math.round(b.volume) : null, source })), (part) => sql`
        insert into daily_prices ${sql(part, "security_id", "day", "open", "high", "low", "close", "volume", "source")}
        on conflict (security_id, day) do update set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
            volume = excluded.volume, source = excluded.source, loaded_at = now()
          where (daily_prices.open, daily_prices.high, daily_prices.low, daily_prices.close, daily_prices.volume) is distinct from (excluded.open, excluded.high, excluded.low, excluded.close, excluded.volume)`);

      const goodActions = actions.filter((a) => {
        const ok = isDay(a.exDate) && (a.kind === "split" ? positive(a.ratio) != null : a.kind === "dividend" ? positive(a.amount) != null : a.kind === "symbol_change" ? !!a.newSymbol : a.kind === "delisting");
        if (!ok) invalid("action", a.symbol);
        return ok;
      });
      c.symbol_changes += goodActions.filter((a) => a.kind === "symbol_change" && bySymbol.has(a.symbol)).length;
      c.actions += await write(spread(goodActions, (a) => `${a.exDate} ${a.kind}`, (a, security_id) => ({ security_id, ex_date: a.exDate, kind: a.kind, ratio: positive(a.ratio), amount: positive(a.amount),
        old_symbol: a.oldSymbol ?? null, new_symbol: a.newSymbol ?? null, source })), (part) => sql`
        insert into price_actions ${sql(part, "security_id", "ex_date", "kind", "ratio", "amount", "old_symbol", "new_symbol", "source")}
        on conflict (security_id, ex_date, kind) do update set ratio = excluded.ratio, amount = excluded.amount, old_symbol = excluded.old_symbol,
            new_symbol = excluded.new_symbol, source = excluded.source
          where (price_actions.ratio, price_actions.amount, price_actions.old_symbol, price_actions.new_symbol) is distinct from (excluded.ratio, excluded.amount, excluded.old_symbol, excluded.new_symbol)`);

      c.facts += await write(spread(facts, () => "", (f, security_id) => ({ security_id, market_cap: positive(f.marketCap), shares_outstanding: positive(f.sharesOutstanding),
        ads_ratio: positive(f.adsRatio), as_of: isDay(f.asOf) ? f.asOf : null, source })), (part) => sql`
        insert into security_facts ${sql(part, "security_id", "market_cap", "shares_outstanding", "ads_ratio", "as_of", "source")}
        on conflict (security_id) do update set market_cap = excluded.market_cap, shares_outstanding = excluded.shares_outstanding,
            ads_ratio = excluded.ads_ratio, as_of = excluded.as_of, source = excluded.source, updated_at = now()
          where (security_facts.market_cap, security_facts.shares_outstanding, security_facts.ads_ratio, security_facts.as_of) is distinct from (excluded.market_cap, excluded.shares_outstanding, excluded.ads_ratio, excluded.as_of)`);

      // Report dates move: the coming ones are replaced by what the provider says now.
      await sql`delete from earnings_dates where security_id = any(${sql.array(ids)}::bigint[]) and day >= ${today}::date`;
      const goodEarnings = earnings.filter((e) => { const ok = isDay(e.day); if (!ok) invalid("earnings", e.symbol); return ok; });
      c.earnings += await write(spread(goodEarnings, (e) => e.day, (e, security_id) => ({ security_id, day: e.day, is_estimate: e.isEstimate === true, time_of_day: e.timeOfDay ?? null, source })), (part) => sql`
        insert into earnings_dates ${sql(part, "security_id", "day", "is_estimate", "time_of_day", "source")}
        on conflict (security_id, day) do update set is_estimate = excluded.is_estimate, time_of_day = excluded.time_of_day, source = excluded.source, fetched_at = now()`);
      consecutive = 0;
    } catch (err) {
      if (err instanceof SystemicFailureError) throw err;
      c.failed_batches++; consecutive++;
      lastFailure = safeMessage(err);
      ctx.warn(`batch ${c.batches} failed: ${lastFailure}`);
    }
    done += batch.length;
    if (consecutive >= PRICES_MAX_CONSECUTIVE_FAILURES) break;
  }
  c.remaining = symbols.length - done;
  Object.assign(ctx.extra, c, { provider: source, stopped_on_budget: stoppedOnBudget });

  const result = { source: SOURCE, rowsSeen: ctx.rowsSeen, rowsChanged: ctx.rowsChanged, stats: ctx.stats() };
  if (consecutive >= PRICES_MAX_CONSECUTIVE_FAILURES) return { ...result, status: "failed", error: `${consecutive} batches in a row failed (last: ${lastFailure})` };
  return { ...result, status: stoppedOnBudget || c.failed_batches > 0 ? "partial" : "success" };
}

export async function ingestPricesDaily(): Promise<IngestRunResult> {
  const provider = loadProvider();
  if (!provider) {
    const ctx = createRunContext(SOURCE);
    ctx.extra["skipped"] = "no price provider chosen (PRICE_PROVIDER is not set)";
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "success", stats: ctx.stats() };
  }
  const minutes = Number(process.env.PRICES_MAX_MINUTES || PRICES_DEFAULT_MINUTES);
  const batch = Number(process.env.PRICES_BATCH || PRICES_DEFAULT_BATCH);
  return runPrices(getDb(), provider, {
    maxMinutes: Number.isFinite(minutes) ? minutes : PRICES_DEFAULT_MINUTES,
    batch: Number.isFinite(batch) ? batch : PRICES_DEFAULT_BATCH,
  });
}
