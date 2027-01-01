// The strategy tester's rules: how signals are built from filings as they became public, how one
// trade is priced, and how a run is added up. Pure (no database, no clock): the build
// (web/src/lib/tester-build.ts) prices every signal, the browser (web/src/scripts/tester.ts)
// applies costs and the one-position rule with the same `runTrades`. Tests: scripts/backtest.test.ts.
import { LARGE_BUY_MIN, clusterEvents, publicDay, publicOrder, type ClusterBuyInput } from "./clusterrule.js";
import { addTradingDays, adjust, entryDay, isStalePrice, splitFactorAfter, type PriceAction, type PriceBar } from "./prices.js";

export const HOLD_PERIODS = [5, 20, 60] as const;
export type Hold = (typeof HOLD_PERIODS)[number];
export const DEFAULT_HOLD: Hold = 20;
/** Trading cost per side, percent of the price. */
export const DEFAULT_COST_PCT = 0.1;
export const MAX_COST_PCT = 5;
/** Under this many trades a result is flagged as too small to mean much. */
export const MIN_TRADES_WARN = 30;
/** An insider signal's buyers, dollars, role and stake are measured over filings of this many days. */
export const INSIDER_WINDOW_DAYS = 30;
/** One insider's filings of this many days are added up for "large_buy". */
export const LARGE_BUY_WINDOW_DAYS = 30;
/** "Both bought": the two sides became public within this many days of each other. */
export const BOTH_WINDOW_DAYS = 30;
export const BENCHMARK_TICKER = "SPY";
export const BENCHMARK_LABEL = "S&P 500 ETF (SPY), dividends included";

export const SIGNAL_KINDS = ["insider_buy", "cluster", "large_buy", "both_bought", "congress_buy"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

/** How much a buyer's holding grew, in percent; "new" when nothing was held before; null when unknown. */
export type StakeValue = number | "new" | null;
export interface SignalAttrs {
  /** Different insiders buying; 0 for a Congress-only signal. */
  buyers: number;
  /** Insiders' dollars, or null when no row states them. */
  usd: number | null;
  /** Role points of the most senior buyer (web/src/lib/setups.ts rolePoints), 0 without insiders. */
  role: number;
  stake: StakeValue;
  sector: string;
  /** Members of Congress behind the signal as "party:chamber", e.g. "D:house". */
  members: string[];
}
export interface Signal { key: string; kind: SignalKind; securityKey: string; ticker: string; publicAt: string; attrs: SignalAttrs }

export interface BuyInput extends ClusterBuyInput { securityKey: string; ticker: string; shares: number | null; ownedAfter: number | null; rolePoints: number; sector: string }
export interface CongressInput { company: string; securityKey: string; ticker: string; person: string; publicAt: string; party: string; chamber: string; sector: string }

export interface SignalInput {
  /** Labelled REAL buys only (shared/src/tradeclass.ts). */
  buys: readonly BuyInput[];
  /** Congress purchases, publicAt = the disclosure date. */
  congress: readonly CongressInput[];
  /** The stake increase of one buyer's rows (web/src/lib/setups.ts stakeGrowth). */
  stakeOf?: (rows: BuyInput[]) => StakeValue;
}

const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400_000).toISOString().slice(0, 10);
const stakeRank = (s: StakeValue) => (s == null ? -1 : s === "new" ? Infinity : s);
const grouped = <T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = key(r); const a = m.get(k); if (a) a.push(r); else m.set(k, [r]); }
  return m;
};
const memberTags = (rows: readonly CongressInput[]) => [...new Set(rows.map((r) => `${r.party}:${r.chamber}`))].sort();

function insiderAttrs(rows: readonly BuyInput[], stakeOf: SignalInput["stakeOf"]): SignalAttrs {
  const per = grouped(rows, (r) => r.person);
  let stake: StakeValue = null;
  for (const xs of per.values()) { const s = stakeOf?.(xs) ?? null; if (stakeRank(s) > stakeRank(stake)) stake = s; }
  const valued = rows.filter((r) => r.value != null);
  return {
    buyers: per.size, usd: valued.length ? valued.reduce((s, r) => s + r.value!, 0) : null,
    role: rows.reduce((m, r) => Math.max(m, r.rolePoints), 0), stake, sector: rows.at(-1)?.sector ?? "", members: [],
  };
}

/** The five kinds of signal, each dated by the moment the facts it needs were all public. */
export function signalsFrom(input: SignalInput): Signal[] {
  const out: Signal[] = [];
  const add = (kind: SignalKind, at: { securityKey: string; ticker: string }, publicAt: string, company: string, who: string, attrs: SignalAttrs) =>
    out.push({ key: `${kind}|${company}|${who}|${publicAt}`, kind, securityKey: at.securityKey, ticker: at.ticker, publicAt, attrs });
  const buys = input.buys.filter((r) => entryDay(r.publicAt) != null);
  const congress = input.congress.filter((r) => entryDay(r.publicAt) != null);
  const buysBy = grouped(buys, (r) => r.company), congBy = grouped(congress, (r) => r.company);

  for (const company of new Set([...buysBy.keys(), ...congBy.keys()])) {
    const ins = [...(buysBy.get(company) ?? [])].sort((a, b) => publicOrder(a.publicAt, b.publicAt));
    const con = [...(congBy.get(company) ?? [])].sort((a, b) => publicOrder(a.publicAt, b.publicAt));
    const insSteps = grouped(ins, (r) => r.publicAt), conSteps = grouped(con, (r) => r.publicAt);
    const moments = [...new Set([...insSteps.keys(), ...conSteps.keys()])].sort(publicOrder);
    const seenIns: BuyInput[] = [], seenCon: CongressInput[] = [];
    const large = new Set<string>(); // people whose trailing total is already over the floor
    let lastIns = "", lastCon = "";
    for (const at of moments) {
      const day = publicDay(at), newIns = insSteps.get(at) ?? [], newCon = conSteps.get(at) ?? [];
      const bothBefore = !!lastIns && !!lastCon && (lastIns < lastCon ? lastIns : lastCon) >= daysBefore(day, BOTH_WINDOW_DAYS);
      seenIns.push(...newIns); seenCon.push(...newCon);
      if (newIns.length) {
        lastIns = day;
        const since = daysBefore(day, INSIDER_WINDOW_DAYS);
        const window = seenIns.filter((r) => publicDay(r.publicAt) >= since);
        for (const [sec, rows] of grouped(newIns, (r) => r.securityKey)) add("insider_buy", rows[0]!, at, company, sec, insiderAttrs(window, input.stakeOf));
        for (const [person, rows] of grouped(newIns, (r) => r.person)) {
          const from = daysBefore(day, LARGE_BUY_WINDOW_DAYS);
          const mine = seenIns.filter((r) => r.person === person && publicDay(r.publicAt) >= from);
          const total = mine.reduce((s, r) => s + (r.value ?? 0), 0);
          const before = total - rows.reduce((s, r) => s + (r.value ?? 0), 0);
          // Fires when the total crosses the floor; old filings dropping out of the window re-arm it.
          if (before < LARGE_BUY_MIN) large.delete(person);
          if (total >= LARGE_BUY_MIN && !large.has(person)) { large.add(person); add("large_buy", rows[0]!, at, company, person, insiderAttrs(mine, input.stakeOf)); }
        }
      }
      if (newCon.length) {
        lastCon = day;
        for (const [sec, rows] of grouped(newCon, (r) => r.securityKey)) add("congress_buy", rows[0]!, at, company, sec, { buyers: 0, usd: null, role: 0, stake: null, sector: rows[0]!.sector, members: memberTags(rows) });
      }
      const bothNow = !!lastIns && !!lastCon && (lastIns < lastCon ? lastIns : lastCon) >= daysBefore(day, BOTH_WINDOW_DAYS);
      if (bothNow && !bothBefore) {
        const since = daysBefore(day, BOTH_WINDOW_DAYS);
        const a = insiderAttrs(seenIns.filter((r) => publicDay(r.publicAt) >= since), input.stakeOf);
        a.members = memberTags(seenCon.filter((r) => publicDay(r.publicAt) >= since));
        add("both_bought", newIns[0] ?? newCon[0]!, at, company, "both", a);
      }
    }
  }
  for (const c of clusterEvents(buys)) {
    // The security of the completing filing.
    const last = c.members.filter((r) => r.publicAt === c.publicAt)[0] ?? c.members.at(-1)!;
    add("cluster", last, c.publicAt, c.company, last.securityKey, insiderAttrs(c.members, input.stakeOf));
  }
  return out.sort((a, b) => publicOrder(a.publicAt, b.publicAt) || a.key.localeCompare(b.key));
}

// ── pricing one trade ─────────────────────────────────────────────────────────────────────
export interface SecurityHistory { bars: readonly PriceBar[]; actions: readonly PriceAction[] }
/** One security's history prepared once: bars as traded and adjusted for splits and dividends. */
export interface Series { raw: PriceBar[]; adj: PriceBar[]; actions: readonly PriceAction[]; index: Map<string, number>; lastDay: string }

export function seriesOf(h: SecurityHistory | undefined): Series | null {
  if (!h) return null;
  const raw = h.bars.filter((b) => b.close != null && b.close > 0).sort((a, b) => a.day.localeCompare(b.day));
  if (!raw.length) return null;
  return { raw, adj: adjust(raw, h.actions, { dividends: true }), actions: h.actions, index: new Map(raw.map((b, i) => [b.day, i])), lastDay: raw.at(-1)!.day };
}
/** Index of the last bar on or before `day`, or -1. */
function atOrBefore(s: Series, day: string): number {
  let lo = 0, hi = s.raw.length - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (s.raw[mid]!.day <= day) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  return found;
}

export interface Priced {
  entryDay: string; entryPrice: number; exitDay: string; exitPrice: number;
  /** Total-return factor from the entry open to the exit close, before costs. */
  factor: number;
  /** The comparison's factor over the same two days. */
  benchFactor: number;
  /** "ended": the price history stops before the planned exit; "delisted": a delisting is on file. */
  end: "" | "ended" | "delisted";
  /** New shares per old share from splits inside the trade (1 = none), and whether a dividend fell inside it. */
  split: number; dividend: boolean;
}
export type Outcome = { status: "ok"; trade: Priced } | { status: "no_price" } | { status: "unfinished" };
const NO_PRICE: Outcome = { status: "no_price" }, UNFINISHED: Outcome = { status: "unfinished" };

/**
 * Buy at the open of `entry`, sell at the close of the `hold`-th trading day counting the entry
 * day as the first. The comparison series says how far the price data go.
 */
export function priceTrade(entry: string, s: Series | null, bench: Series | null, hold: number): Outcome {
  if (!s || !bench) return NO_PRICE;
  const dataEnd = bench.lastDay;
  if (entry > dataEnd) return UNFINISHED;
  const i = s.index.get(entry), bi = bench.index.get(entry);
  if (i == null || bi == null) return NO_PRICE;
  const open = s.adj[i]!.open, bOpen = bench.adj[bi]!.open;
  if (open == null || !(open > 0) || bOpen == null || !(bOpen > 0)) return NO_PRICE;
  const planned = addTradingDays(entry, hold - 1);
  const delisting = s.actions.find((a) => a.kind === "delisting" && a.exDate >= entry && a.exDate <= planned);
  let end: Priced["end"] = "", j: number;
  if (delisting) { end = "delisted"; j = atOrBefore(s, planned); }
  else if (s.lastDay >= planned) { if (planned > dataEnd) return UNFINISHED; j = atOrBefore(s, planned); }
  else if (isStalePrice(s.lastDay, dataEnd)) { end = "ended"; j = s.raw.length - 1; }
  else return UNFINISHED;
  const exitDay = s.raw[j]!.day, bj = atOrBefore(bench, exitDay);
  return { status: "ok", trade: {
    entryDay: entry, entryPrice: s.raw[i]!.open!, exitDay, exitPrice: s.raw[j]!.close!,
    factor: s.adj[j]!.close! / open, benchFactor: bench.adj[bj]!.close! / bOpen, end,
    split: splitFactorAfter(s.actions, entry, exitDay),
    dividend: s.actions.some((a) => a.kind === "dividend" && a.exDate > entry && a.exDate <= exitDay),
  } };
}

// ── a run ─────────────────────────────────────────────────────────────────────────────────
export interface Candidate { key: string; kind: SignalKind; securityKey: string; ticker: string; publicAt: string; entryDay: string; outcome: Outcome }
export interface Trade extends Priced {
  key: string; kind: SignalKind; securityKey: string; ticker: string; publicAt: string;
  /** Percent, after costs on both sides. */
  ret: number;
  /** The comparison, percent, no costs. */
  bench: number;
}
export interface Stats { n: number; winRate: number | null; avg: number | null; median: number | null; worst: number | null; benchAvg: number | null; benchMedian: number | null; fewTrades: boolean }
export interface YearStats extends Stats { year: number }
export interface Run { trades: Trade[]; skipped: { positionOpen: number; noPrice: number; unfinished: number }; stats: Stats; years: YearStats[] }

/** Net percent return: the buy costs `costPct` more than the price, the sale brings `costPct` less. */
export function netReturn(factor: number, costPct: number): number {
  const c = costPct / 100;
  return (factor * (1 - c) / (1 + c) - 1) * 100;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
export function statsOf(trades: readonly Pick<Trade, "ret" | "bench">[]): Stats {
  const r = trades.map((t) => t.ret), b = trades.map((t) => t.bench);
  const low = r.reduce((m, x) => Math.min(m, x), Infinity);
  return { n: r.length, winRate: r.length ? (r.filter((x) => x > 0).length / r.length) * 100 : null, avg: mean(r), median: median(r),
    worst: low < 0 ? low : null, benchAvg: mean(b), benchMedian: median(b), fewTrades: r.length < MIN_TRADES_WARN };
}
/** Results by calendar year of entry, oldest first. */
export function byYear(trades: readonly Trade[]): YearStats[] {
  return [...grouped(trades, (t) => t.entryDay.slice(0, 4))].sort((a, b) => a[0].localeCompare(b[0])).map(([y, xs]) => ({ year: Number(y), ...statsOf(xs) }));
}

/** Costs and the one-position rule over priced signals: a stock is not bought again until the earlier trade has exited. */
export function runTrades(candidates: readonly Candidate[], costPct: number): Run {
  const trades: Trade[] = [], openUntil = new Map<string, string>();
  const skipped = { positionOpen: 0, noPrice: 0, unfinished: 0 };
  const sorted = [...candidates].sort((a, b) => a.entryDay.localeCompare(b.entryDay) || a.publicAt.localeCompare(b.publicAt) || a.key.localeCompare(b.key));
  for (const c of sorted) {
    const held = openUntil.get(c.securityKey);
    if (held != null && c.entryDay <= held) { skipped.positionOpen++; continue; }
    if (c.outcome.status === "no_price") { skipped.noPrice++; continue; }
    if (c.outcome.status === "unfinished") { skipped.unfinished++; openUntil.set(c.securityKey, "9999-12-31"); continue; }
    const t = c.outcome.trade;
    openUntil.set(c.securityKey, t.exitDay);
    trades.push({ ...t, key: c.key, kind: c.kind, securityKey: c.securityKey, ticker: c.ticker, publicAt: c.publicAt, ret: netReturn(t.factor, costPct), bench: (t.benchFactor - 1) * 100 });
  }
  return { trades, skipped, stats: statsOf(trades), years: byYear(trades) };
}

export interface RunOptions { hold: number; costPct?: number; benchmark: SecurityHistory | undefined }
/** Signals and price histories to a finished run. The caller filters the signals first. */
export function runTest(signals: readonly Signal[], prices: ReadonlyMap<string, SecurityHistory>, opts: RunOptions): Run {
  const bench = seriesOf(opts.benchmark), cache = new Map<string, Series | null>();
  const candidates: Candidate[] = [];
  for (const s of signals) {
    const entry = entryDay(s.publicAt);
    if (!entry) continue;
    let series = cache.get(s.securityKey);
    if (series === undefined) cache.set(s.securityKey, (series = seriesOf(prices.get(s.securityKey))));
    candidates.push({ key: s.key, kind: s.kind, securityKey: s.securityKey, ticker: s.ticker, publicAt: s.publicAt, entryDay: entry, outcome: priceTrade(entry, series, bench, opts.hold) });
  }
  return runTrades(candidates, opts.costPct ?? DEFAULT_COST_PCT);
}
