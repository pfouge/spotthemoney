// Pure rules for prices: the NYSE calendar, the one entry-day rule, split and dividend
// adjustment, average volume, the average price insiders paid, and staleness. No database, no
// clock, no provider. All dates are New York dates written "YYYY-MM-DD". Tests:
// scripts/prices.test.ts. Nothing here runs at import time (browser bundles import this package
// and must be able to drop the module whole).

/** One day of one security, as traded (unadjusted). */
export interface PriceBar { day: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }
export type PriceActionKind = "split" | "dividend" | "symbol_change" | "delisting";
/** A split's ratio is new shares per old share; a cash dividend's amount is dollars per share. */
export interface PriceAction { exDate: string; kind: PriceActionKind; ratio?: number | null; amount?: number | null }

const DAY_MS = 86400_000;
const dayNum = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayStr = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const shiftDays = (day: string, n: number) => dayStr(dayNum(day) + n);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

// ── the NYSE calendar ─────────────────────────────────────────────────────────────────────
/** Full-day closures no rule gives: storms and national days of mourning. Add new ones here. */
export const EXTRA_MARKET_CLOSURES: readonly string[] = ["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"];
/** First year the exchange closed for Juneteenth. */
export const JUNETEENTH_FROM = 2022;

const ymd = (y: number, m: number, d: number) => dayStr(Math.floor(Date.UTC(y, m - 1, d) / DAY_MS));
/** The n-th (1-based) given weekday of a month; 0 is Sunday. */
const nthWeekday = (y: number, m: number, wd: number, n: number) => {
  const first = ymd(y, m, 1);
  return shiftDays(first, ((wd - weekday(first) + 7) % 7) + 7 * (n - 1));
};
const lastWeekday = (y: number, m: number, wd: number) => {
  const last = shiftDays(ymd(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1), -1);
  return shiftDays(last, -((weekday(last) - wd + 7) % 7));
};
/** Easter Sunday (Gregorian computus). Good Friday is two days before it. */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return ymd(y, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}
/** A fixed-date holiday on a Saturday closes the Friday before; on a Sunday, the Monday after. */
const observed = (day: string) => (weekday(day) === 6 ? shiftDays(day, -1) : weekday(day) === 0 ? shiftDays(day, 1) : day);

/** The NYSE's scheduled full-day holidays of one year, by rule, in date order. */
export function marketHolidays(year: number): string[] {
  const newYear = ymd(year, 1, 1);
  const out = [
    // The exchange's exception: a New Year's Day on a Saturday is not observed on the Friday.
    ...(weekday(newYear) === 6 ? [] : [observed(newYear)]),
    nthWeekday(year, 1, 1, 3), // Martin Luther King Jr. Day
    nthWeekday(year, 2, 1, 3), // Washington's Birthday
    shiftDays(easter(year), -2), // Good Friday
    lastWeekday(year, 5, 1), // Memorial Day
    ...(year >= JUNETEENTH_FROM ? [observed(ymd(year, 6, 19))] : []),
    observed(ymd(year, 7, 4)),
    nthWeekday(year, 9, 1, 1), // Labor Day
    nthWeekday(year, 11, 4, 4), // Thanksgiving
    observed(ymd(year, 12, 25)),
  ];
  return out.sort();
}

export function isTradingDay(day: string): boolean {
  const w = weekday(day);
  return w !== 0 && w !== 6 && !EXTRA_MARKET_CLOSURES.includes(day) && !marketHolidays(Number(day.slice(0, 4))).includes(day);
}
/** The first trading day after `day` (never `day` itself). */
export function nextTradingDay(day: string): string {
  let d = shiftDays(day, 1);
  while (!isTradingDay(d)) d = shiftDays(d, 1);
  return d;
}
/** `n` trading days after `day`, or before it when n is negative; `day` itself when n is 0. */
export function addTradingDays(day: string, n: number): string {
  let d = day;
  for (let left = Math.abs(n); left > 0; left--) {
    do d = shiftDays(d, n > 0 ? 1 : -1); while (!isTradingDay(d));
  }
  return d;
}

// ── the entry day ─────────────────────────────────────────────────────────────────────────
/** The regular session opens at 09:30 New York time; in minutes after midnight. */
export const MARKET_OPEN_MINUTES = 9 * 60 + 30;

/** The New York date and minutes after midnight of a moment. */
export function newYorkTime(at: Date): { day: string; minutes: number } {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at)) p[x.type] = x.value;
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/**
 * THE ONE RULE for when a reader could first act on a filing: the first market open after the
 * filing became public. The entry price is that day's OPEN. Never the trade date.
 * A bare date, a time with no zone, or exactly midnight UTC (how a date with no time is stored)
 * says only the day, so the answer is the next trading day. A real time gives the same day only
 * when that is a trading day and the time is before the open. Null when the input is no date.
 */
export function entryDay(publicAt: string | null | undefined): string | null {
  const s = (publicAt ?? "").trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/.exec(s);
  if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`)) || dayStr(dayNum(m[1]!)) !== m[1]) return null;
  const [, day, time, zone] = m as unknown as [string, string, string?, string?];
  if (!time || !zone) return nextTradingDay(day);
  const z = zone === "Z" ? "Z" : `${zone.slice(0, 3)}:${zone.slice(3).replace(":", "") || "00"}`;
  const at = new Date(`${day}T${time}${z}`);
  if (Number.isNaN(at.getTime())) return null;
  if (at.getTime() % DAY_MS === 0) return nextTradingDay(at.toISOString().slice(0, 10));
  const ny = newYorkTime(at);
  return isTradingDay(ny.day) && ny.minutes < MARKET_OPEN_MINUTES ? ny.day : nextTradingDay(ny.day);
}

// ── adjustment and change ─────────────────────────────────────────────────────────────────
const byDay = (a: PriceBar, b: PriceBar) => a.day.localeCompare(b.day);

/** New shares for one old share held at the close of `day`, from splits up to and including `through`. */
export function splitFactorAfter(actions: readonly PriceAction[], day: string, through: string): number {
  let f = 1;
  for (const a of actions) if (a.kind === "split" && a.ratio != null && a.ratio > 0 && a.exDate > day && a.exDate <= through) f *= a.ratio;
  return f;
}

/**
 * Copies of the bars, oldest first, adjusted back from the newest bar: before a split's ex-date
 * prices are divided by its ratio and volume multiplied by it. With `dividends`, prices before a
 * cash dividend are also scaled by 1 - amount / last close before the ex-date (total return).
 * An action dated after the newest bar has not happened to these prices and is ignored.
 */
export function adjust(bars: readonly PriceBar[], actions: readonly PriceAction[], opts: { dividends?: boolean } = {}): PriceBar[] {
  const sorted = [...bars].sort(byDay);
  const newest = sorted.at(-1)?.day;
  if (!newest) return [];
  const divs: { exDate: string; f: number }[] = [];
  if (opts.dividends) for (const a of actions) {
    if (a.kind !== "dividend" || a.amount == null || !(a.amount > 0) || a.exDate > newest) continue;
    let prev: number | null = null;
    for (const b of sorted) { if (b.day >= a.exDate) break; if (b.close != null && b.close > 0) prev = b.close; }
    if (prev != null && a.amount < prev) divs.push({ exDate: a.exDate, f: 1 - a.amount / prev });
  }
  return sorted.map((b) => {
    const split = splitFactorAfter(actions, b.day, newest);
    let k = 1 / split;
    for (const d of divs) if (d.exDate > b.day) k *= d.f;
    const px = (v: number | null) => (v == null ? null : v * k);
    return { day: b.day, open: px(b.open), high: px(b.high), low: px(b.low), close: px(b.close), volume: b.volume == null ? null : b.volume * split };
  });
}

export interface PriceChange { from: { day: string; open: number }; to: { day: string; close: number }; pct: number }
/** From the open of the entry day to the newest close, split-adjusted. Null when the entry day has no bar (or no open) or is after the newest bar. */
export function changeSince(bars: readonly PriceBar[], actions: readonly PriceAction[], entry: string): PriceChange | null {
  const adj = adjust(bars, actions);
  const to = adj.filter((b) => b.close != null && b.close > 0).at(-1);
  const from = adj.find((b) => b.day === entry);
  if (!to || !from || from.open == null || !(from.open > 0) || entry > to.day) return null;
  return { from: { day: from.day, open: from.open }, to: { day: to.day, close: to.close! }, pct: (to.close! / from.open - 1) * 100 };
}

// ── volume ────────────────────────────────────────────────────────────────────────────────
export const ADV_DAYS = 20;
export const ADV_MIN_BARS = 10;
/** "Low volume" when the 20-day average DOLLAR volume is under this. */
export const LOW_VOLUME_USD = 1_000_000;

export interface AvgVolume { shares: number; dollars: number; days: number }
/** Mean share and dollar (close x volume) volume of the last `n` bars; null with fewer than ADV_MIN_BARS. Pass split-adjusted bars. */
export function avgDailyVolume(bars: readonly PriceBar[], n = ADV_DAYS): AvgVolume | null {
  const last = [...bars].filter((b) => b.volume != null && b.close != null && b.close > 0).sort(byDay).slice(-n);
  if (last.length < ADV_MIN_BARS) return null;
  return { shares: last.reduce((s, b) => s + b.volume!, 0) / last.length, dollars: last.reduce((s, b) => s + b.close! * b.volume!, 0) / last.length, days: last.length };
}
export const isLowVolume = (v: AvgVolume | null): boolean => v != null && v.dollars < LOW_VOLUME_USD;

// ── the average price insiders paid ───────────────────────────────────────────────────────
export interface PaidBuy { shares: number | null; value: number | null; price: number | null; /** splits after the trade: new shares per old share */ splitFactor?: number }
/**
 * Dollars over shares across the buys given (the caller passes real buys only), per share as it
 * trades now. With `adsRatio` set, a row priced as an ordinary share (under the highest price seen,
 * or `refPrice` the latest close, divided by the square root of the ratio: the split point of
 * web/src/lib/adsratio.ts) has its shares divided by the ratio. Null when no row has both.
 */
export function avgPricePaid(buys: readonly PaidBuy[], adsRatio: number | null | undefined, refPrice?: number | null): number | null {
  const rows = buys.filter((b) => b.value != null && b.value > 0 && b.shares != null && b.shares > 0)
    .map((b) => { const f = b.splitFactor && b.splitFactor > 0 ? b.splitFactor : 1; return { value: b.value!, shares: b.shares! * f, each: (b.price ?? b.value! / b.shares!) / f }; });
  if (!rows.length) return null;
  const ratio = adsRatio != null && adsRatio > 1 ? adsRatio : null;
  const cut = ratio ? Math.max(refPrice ?? 0, ...rows.map((r) => r.each)) / Math.sqrt(ratio) : 0;
  let dollars = 0, shares = 0;
  for (const r of rows) { dollars += r.value; shares += ratio && r.each < cut ? r.shares / ratio : r.shares; }
  return dollars / shares;
}

// ── staleness ─────────────────────────────────────────────────────────────────────────────
/** A newest price older than this many trading days is treated as missing. */
export const STALE_AFTER_TRADING_DAYS = 5;
/** True when more than STALE_AFTER_TRADING_DAYS trading days have passed after `latest`, up to and including `today`. */
export function isStalePrice(latest: string, today: string): boolean {
  let d = latest;
  for (let i = 0; i <= STALE_AFTER_TRADING_DAYS; i++) { d = nextTradingDay(d); if (d > today) return false; }
  return true;
}
