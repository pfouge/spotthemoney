// How current the Senate trades on the site are (2026-11-29).
//
// Senate periodic transaction reports cannot be fetched by a job: eFD sits behind bot protection
// and this project does not impersonate a browser (docs/04 #21). They are refreshed weekly by
// hand from a saved browser export (SENATE-REFRESH.md), so the site says how old they are.
//
// One rule, used in three places:
//   - the "Senate data as of <date>" line on the Congress hub and member pages;
//   - scripts/senate-refresh-check.ts, the weekly workflow that opens the "Senate refresh due"
//     issue once the data is more than SENATE_REFRESH_DAYS old;
//   - the coming homepage signal, which drops its Congress boost once Congress data is more than
//     CONGRESS_SIGNAL_MAX_DAYS old.
// "As of" is the filing date of the newest published Senate report. Pure: no database, no clock
// (callers pass today's date).

/** The weekly reminder fires when the newest Senate report is more than this many days old. */
export const SENATE_REFRESH_DAYS = 7;
/** The homepage signal ignores Congress buys when the data is more than this many days old. */
export const CONGRESS_SIGNAL_MAX_DAYS = 14;

export type FreshState = "none" | "fresh" | "stale";
export interface Freshness {
  /** Filing date of the newest published Senate report, YYYY-MM-DD, or null when none is on file. */
  asOf: string | null;
  /** Whole days from asOf to today (0 = filed today), or null when none is on file. */
  ageDays: number | null;
  /** none: nothing on file · fresh: ageDays <= maxDays · stale: older. */
  state: FreshState;
}

const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}/;
const day = (s: string | null | undefined): string | null => (s && DATE.test(s) && !Number.isNaN(Date.parse(s.slice(0, 10) + "T00:00:00Z")) ? s.slice(0, 10) : null);

type FilingLike = { source: string; filedAt: string | null; isPublished: boolean };
/** The filing date (YYYY-MM-DD) of the newest published Senate report, or null. */
export const newestSenateDisclosure = (filings: Iterable<FilingLike>): string | null => newestDisclosureOf(filings, "senate_ptr");
/** House and Senate dates for the answer block: the two sources are not equally current. */
export function chamberDates(filings: Iterable<FilingLike>): { label: string; date: string | null }[] {
  const all = [...filings];
  return [{ label: "House", date: newestDisclosureOf(all, "house_ptr") }, { label: "Senate", date: newestDisclosureOf(all, "senate_ptr") }];
}
function newestDisclosureOf(filings: Iterable<FilingLike>, source: string): string | null {
  let newest: string | null = null;
  for (const f of filings) {
    if (f.source !== source || !f.isPublished) continue;
    const d = day(f.filedAt);
    if (d && (!newest || d > newest)) newest = d;
  }
  return newest;
}

/** How old asOf is on `today` (both YYYY-MM-DD; a timestamp is cut to its date), against maxDays. */
export function freshness(asOf: string | null, today: string, maxDays: number = SENATE_REFRESH_DAYS): Freshness {
  const a = day(asOf), t = day(today);
  if (!t) throw new Error(`freshness: today is not a date: ${today}`);
  if (!a) return { asOf: null, ageDays: null, state: "none" };
  const ageDays = Math.max(0, Math.round((Date.parse(t + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY));
  return { asOf: a, ageDays, state: ageDays <= maxDays ? "fresh" : "stale" };
}

/** Freshness of the Senate data in a model's filings (the site's Flagship model or any filing list). */
export function senateFreshness(filings: Iterable<{ source: string; filedAt: string | null; isPublished: boolean }>, today: string, maxDays: number = SENATE_REFRESH_DAYS): Freshness {
  return freshness(newestSenateDisclosure(filings), today, maxDays);
}

/** "Senate data as of October 1, 2026", or null when no Senate report is published. */
export function senateAsOfLine(asOf: string | null): string | null {
  const a = day(asOf);
  if (!a) return null;
  const label = new Date(a + "T00:00:00Z").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  return `Senate data as of ${label}`;
}
