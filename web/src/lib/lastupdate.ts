// "Last loaded" (item 17): when data was LOADED into the site, which is not the "reports through"
// date of the newest report. Pure: the database read is lastupdate-build.ts.

/** The jobs that load insider filings; the newest finished run of any of them counts. */
export const INSIDER_LOAD_SOURCES = ["sec_form4_current", "sec_form4_index", "sec_form4"] as const;
/** ingest/py/congress_ptr_job.py's source code. */
export const HOUSE_LOAD_SOURCE = "congress_ptr";
/** Senate reports are imported by hand: the newest stored report of this filing source says when. */
export const SENATE_FILING_SOURCE = "senate_ptr";
export const LOAD_TIME_ZONE = "America/New_York";

export interface LoadTimes { insiders: string | null; house: string | null; senate: string | null }

const parse = (s: string | null | undefined): Date | null => {
  const d = s ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** The latest of some instants, as an ISO string; null when there is none. */
export function newestInstant(values: Iterable<string | null | undefined>): string | null {
  let best: Date | null = null;
  for (const v of values) {
    const d = parse(v);
    if (d && (!best || d > best)) best = d;
  }
  return best ? best.toISOString() : null;
}

/** "Jan 4, 2027" in New York, or "—". */
export function loadedDate(iso: string | null): string {
  const d = parse(iso);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: LOAD_TIME_ZONE }) : "—";
}

/** "Jan 4, 2027, 2:11 p.m. ET" (New York time), or "—". */
export function loadedTime(iso: string | null): string {
  const d = parse(iso);
  if (!d) return "—";
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: LOAD_TIME_ZONE });
  return `${loadedDate(iso)}, ${time.replace(/\s*AM$/i, " a.m.").replace(/\s*PM$/i, " p.m.")} ET`;
}

export function lastUpdateLine(t: LoadTimes): string {
  return `Insider filings last loaded ${loadedTime(t.insiders)}. House reports last checked ${loadedTime(t.house)}. Senate reports last loaded ${loadedDate(t.senate)}.`;
}
