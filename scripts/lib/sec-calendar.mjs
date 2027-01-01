// The days EDGAR is open: weekdays that are not federal holidays and not a one-off closure.
//
// One list for the ingest jobs (ingest/src/lib/edgar-days.ts decides "holiday" vs "pending"
// for a day missing from the EDGAR index) and for scripts/freshness-check.mjs (how many
// business days old the newest filing is). Plain JavaScript so both node scripts and the
// TypeScript ingest can import it; types in sec-calendar.d.mts. Tests: scripts/sec-calendar.test.ts.
//
// Federal holidays follow 5 U.S.C. 6103 with the observed-day rule: a holiday on a Saturday is
// observed the Friday before, one on a Sunday the Monday after. EDGAR does not accept filings
// on those days.
//
// EXTRA_CLOSURES holds the days EDGAR was closed outside that rule (executive-order days off,
// national days of mourning). When an ingest run fails with "missing from both EDGAR indexes"
// for a day the SEC announced as closed, add the day here with the SEC's announcement.

/** One-off EDGAR closures. Add a line for each day the SEC announces; keep the source. */
export const EXTRA_CLOSURES = [
  // SEC announcement, December 2024 (EDGAR closed December 24, 2024).
  { date: "2024-12-24", why: "executive order, EDGAR closed" },
  // National day of mourning for President Carter.
  { date: "2025-01-09", why: "national day of mourning" },
  // https://www.sec.gov/newsroom/whats-new/edgar-will-be-closed-december-24-2025-through-december-26-2025
  { date: "2025-12-24", why: "executive order, EDGAR closed" },
  { date: "2025-12-26", why: "executive order, EDGAR closed" },
  // Executive Order 14444 of December 11, 2026; the SEC announced on December 15, 2026 that EDGAR would be
  // closed on December 24 and 25 (reported by Faegre Drinker, "The SEC will be closed on December 24, 2026").
  { date: "2026-12-24", why: "executive order, EDGAR closed" },
];

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

/** Day of week (0 = Sunday) of an ISO date, UTC. */
export function dayOfWeek(day) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** ISO date plus `n` calendar days (UTC). */
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The n-th `weekday` (0 = Sunday) of a month; n = -1 is the last one. */
function nthWeekday(year, month, weekday, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return iso(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDate = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const last = new Date(Date.UTC(year, month - 1, lastDate)).getUTCDay();
  return iso(year, month, lastDate - ((last - weekday + 7) % 7));
}

/** Observed date of a fixed-date holiday. */
function observed(day) {
  const w = dayOfWeek(day);
  return w === 6 ? addDays(day, -1) : w === 0 ? addDays(day, 1) : day;
}

const cache = new Map();

/** Federal holidays observed in `year`, sorted ISO dates (includes Dec 31 when Jan 1 next year is a Saturday). */
export function federalHolidays(year) {
  if (cache.has(year)) return cache.get(year);
  const days = [
    observed(iso(year, 1, 1)),        // New Year's Day
    nthWeekday(year, 1, 1, 3),        // Birthday of Martin Luther King, Jr.
    nthWeekday(year, 2, 1, 3),        // Washington's Birthday
    nthWeekday(year, 5, 1, -1),       // Memorial Day
    observed(iso(year, 6, 19)),       // Juneteenth
    observed(iso(year, 7, 4)),        // Independence Day
    nthWeekday(year, 9, 1, 1),        // Labor Day
    nthWeekday(year, 10, 1, 2),       // Columbus Day
    observed(iso(year, 11, 11)),      // Veterans Day
    nthWeekday(year, 11, 4, 4),       // Thanksgiving Day
    observed(iso(year, 12, 25)),      // Christmas Day
  ];
  // New Year's Day of next year observed on Dec 31 of this year.
  const nextNewYear = observed(iso(year + 1, 1, 1));
  if (nextNewYear.startsWith(String(year))) days.push(nextNewYear);
  const out = [...new Set(days.filter((d) => d.startsWith(String(year))))].sort();
  cache.set(year, out);
  return out;
}

const extra = new Set(EXTRA_CLOSURES.map((e) => e.date));

/** True for a federal holiday or a listed one-off EDGAR closure (weekends are not "holidays"). */
export function isHoliday(day) {
  return extra.has(day) || federalHolidays(Number(day.slice(0, 4))).includes(day);
}

export function isWeekend(day) {
  const w = dayOfWeek(day);
  return w === 0 || w === 6;
}

/** A day EDGAR is open: a weekday that is not a holiday. */
export function isBusinessDay(day) {
  return !isWeekend(day) && !isHoliday(day);
}

/** Business days d with `day` < d <= `today`. 0 when `today` is on or before `day`. */
export function businessDaysAfter(day, today) {
  let n = 0;
  for (let d = addDays(day, 1); d <= today; d = addDays(d, 1)) if (isBusinessDay(d)) n++;
  return n;
}

/** Weekdays (holidays included) from `from` to `to`, both inclusive, sorted. */
export function weekdaysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) out.push(d);
  return out;
}
