// Which EDGAR index to read for a day, and what to do when a day is missing from both.
//
// WHY (2026-12-12). The SEC stopped publishing daily index files after 2026-12-04:
// daily-index/2026/QTR4/index.json listed master.20261201.idx … master.20261204.idx only, and the
// later day files answered HTTP 403 (the SEC answers 403, not 404, for a file that does not
// exist). The three daily-index sources (sec_form4_index, sec_form144, sec_schedule13) walked only
// the days that index.json listed, so every run re-read 12-03 and 12-04, found nothing new and
// ended "success" for a week. The quarterly full index (full-index/YYYY/QTRn/master.idx) was
// complete the whole time. This module is the one place that decides, per weekday:
//
//   daily     the day's master.YYYYMMDD.idx is listed and readable: its lines are used
//   full      no readable daily file, the day is in the quarterly full index: its lines are used
//   holiday   in neither, and the day is a federal holiday or a listed EDGAR closure
//             (scripts/lib/sec-calendar.mjs): no filings, not an error
//   pending   in neither, not a holiday, at most GRACE_BUSINESS_DAYS business days old: nothing
//             is stored, the day is tried again next run, the run is not failed
//   error     the same, older than the grace: the run ends "failed" (Form 4 also tries the
//             submissions API for tracked companies first, see sec_form4_index.ts)
//
// The full index is tens of MB uncompressed. It is fetched at most once per run and quarter and
// read as a stream, line by line; only the lines whose form the source keeps are held.
//
// The resume point (`Through`) only moves over a run of complete days (daily, full or holiday),
// so a pending day is read again on every run until it resolves.
//
// A day read from the full index may still be growing at the time (the SEC adds lines through
// the night). Every run re-reads each day taken from the full index in the last
// RECHECK_BUSINESS_DAYS business days (runs record them in stats.full_days); the sources skip
// accessions they already hold, so only the late lines are fetched.
//
// Tests: ingest/src/lib/edgar-days.test.ts (fakes only, no network).

import {
  addDays, businessDaysAfter, isHoliday, isWeekend, weekdaysBetween,
} from "../../../scripts/lib/sec-calendar.mjs";

/** A missing day stays "pending" this many business days, then it is an error. */
export const GRACE_BUSINESS_DAYS = 3;
/** Days taken from the full index are re-read for this many business days. */
export const RECHECK_BUSINESS_DAYS = 5;
/** How many of the newest processed days every run reads again. */
export const REREAD_DAYS = 2;

export interface IndexLine {
  cik: string;
  company: string;
  form: string;
  /** YYYY-MM-DD */
  filedAt: string;
  /** e.g. edgar/data/1001250/0001628280-26-073892.txt */
  file: string;
  /** e.g. 0001628280-26-073892 */
  accession: string;
}

export interface QuarterFolder { year: number; quarter: number; }

export function quarterOf(day: string): QuarterFolder {
  return { year: Number(day.slice(0, 4)), quarter: Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1 };
}

export const dailyFolder = (q: QuarterFolder) => `/Archives/edgar/daily-index/${q.year}/QTR${q.quarter}`;
export const dailyFile = (day: string) => `${dailyFolder(quarterOf(day))}/master.${day.replace(/-/g, "")}.idx`;
export const fullIndexFile = (q: QuarterFolder) => `/Archives/edgar/full-index/${q.year}/QTR${q.quarter}/master.idx`;

/** `20261113` or `2026-11-13` -> `2026-11-13`; null for anything else. */
export function indexDate(s: string): string | null {
  const t = s.trim();
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(t);
  if (!m) return null;
  if (t.length !== 8 && t.length !== 10) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * One data line of either index: CIK|Company Name|Form Type|Date Filed|File Name. The daily index
 * writes the date YYYYMMDD, the full index YYYY-MM-DD. Null for a header line or anything that
 * is not exactly that shape (a company name containing "|" is dropped rather than guessed).
 */
export function parseIndexLine(raw: string): IndexLine | null {
  const cells = raw.split("|");
  if (cells.length !== 5) return null;
  const [cik, company, form, date, file] = cells.map((c) => c.trim()) as [string, string, string, string, string];
  if (!/^\d+$/.test(cik)) return null; // also drops the column-title row
  const filedAt = indexDate(date);
  if (!filedAt) return null;
  const m = /([^/]+)\.txt$/.exec(file);
  if (!m) return null;
  return { cik, company, form, filedAt, file, accession: m[1]! };
}

const DASHES = /^-{5,}\s*$/;

/**
 * Lines of an index text whose form passes `keep`, one per accession. Everything up to and
 * including the line of dashes is skipped; a text with no line of dashes is read by shape only.
 */
export function parseIndexText(text: string, keep: (form: string) => boolean): IndexLine[] {
  const lines = text.split(/\r?\n/);
  const dash = lines.findIndex((l) => DASHES.test(l));
  const out: IndexLine[] = [];
  const seen = new Set<string>();
  for (let i = dash + 1; i < lines.length; i++) {
    const row = parseIndexLine(lines[i]!);
    if (!row || !keep(row.form) || seen.has(row.accession)) continue;
    seen.add(row.accession);
    out.push(row);
  }
  return out;
}

export interface LineMeter {
  bytes: number;
  lines: number;
  /** Longest text held at once while waiting for a line end: proof the file is not held whole. */
  maxBuffered: number;
}

/** Lines of a byte stream, decoded as UTF-8, without holding more than one partial line. */
export async function* readLines(chunks: AsyncIterable<Uint8Array>, meter?: LineMeter): AsyncGenerator<string> {
  const dec = new TextDecoder("utf-8");
  let buf = "";
  for await (const chunk of chunks) {
    if (meter) meter.bytes += chunk.byteLength;
    buf += dec.decode(chunk, { stream: true });
    if (meter && buf.length > meter.maxBuffered) meter.maxBuffered = buf.length;
    let nl: number;
    let start = 0;
    while ((nl = buf.indexOf("\n", start)) >= 0) {
      const line = buf.slice(start, nl);
      start = nl + 1;
      if (meter) meter.lines++;
      yield line.endsWith("\r") ? line.slice(0, -1) : line;
    }
    buf = buf.slice(start);
  }
  buf += dec.decode();
  if (buf.length > 0) {
    if (meter) meter.lines++;
    yield buf.endsWith("\r") ? buf.slice(0, -1) : buf;
  }
}

export interface FullIndex {
  /** Kept lines per filing day, one per accession. */
  byDay: Map<string, IndexLine[]>;
  /** Every filing day that has at least one line of any form: "the full index has the day". */
  daysSeen: Set<string>;
  /** Lines per day and form, for the forms `count` accepts (completeness checks; 4/A for Form 4). */
  counts: Map<string, Record<string, number>>;
  meter: LineMeter;
}

/**
 * A copy of a string that does not point into the text it was cut from. V8 keeps a cut-out
 * string as a view of its parent, so a kept line would otherwise hold its whole 64 KB chunk of
 * the full index in memory (74 MB kept for a 60 MB file in the test before this).
 */
function own(s: string): string {
  return Buffer.from(s, "utf8").toString("utf8");
}

function ownLine(r: IndexLine): IndexLine {
  return { cik: own(r.cik), company: own(r.company), form: own(r.form), filedAt: own(r.filedAt), file: own(r.file), accession: own(r.accession) };
}

/** Read a full index from its lines. Header up to and including the dashes is skipped. */
export async function parseFullIndex(
  lines: AsyncIterable<string>,
  keep: (form: string) => boolean,
  count: (form: string) => boolean = keep,
  meter: LineMeter = { bytes: 0, lines: 0, maxBuffered: 0 },
): Promise<FullIndex> {
  const byDay = new Map<string, IndexLine[]>();
  const seenAcc = new Map<string, Set<string>>();
  const daysSeen = new Set<string>();
  const counts = new Map<string, Record<string, number>>();
  let inData = false;
  for await (const raw of lines) {
    if (!inData) { if (DASHES.test(raw)) inData = true; continue; }
    const row = parseIndexLine(raw);
    if (!row) continue;
    if (!daysSeen.has(row.filedAt)) daysSeen.add(own(row.filedAt));
    if (count(row.form)) {
      let c = counts.get(row.filedAt);
      if (!c) { c = {}; counts.set(own(row.filedAt), c); }
      const f = own(row.form);
      c[f] = (c[f] ?? 0) + 1;
    }
    if (!keep(row.form)) continue;
    let s = seenAcc.get(row.filedAt);
    if (!s) { s = new Set(); seenAcc.set(own(row.filedAt), s); }
    if (s.has(row.accession)) continue;
    const kept = ownLine(row);
    s.add(kept.accession);
    const arr = byDay.get(kept.filedAt);
    if (arr) arr.push(kept); else byDay.set(kept.filedAt, [kept]);
  }
  return { byDay, daysSeen, counts, meter };
}

/** The SEC answers 403 (and sometimes 404) for an index file that does not exist. */
export function isMissing(err: unknown): boolean {
  return err instanceof Error && /HTTP 40[34]\b/.test(err.message);
}

/** Today's date on the U.S. East Coast, where EDGAR's filing day runs. */
export function easternToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Where to start: far enough before `through` that the re-read days are in range. */
export function listingStart(through: string | null, since: string): string {
  if (!through) return since;
  const back = addDays(through, -10);
  return back > since ? back : since;
}

/**
 * Days to work on, ascending: every weekday (holidays included, they resolve to "holiday") from
 * the `reread` newest weekdays at or before `through` up to `today`, never before `since`, plus
 * the recheck days.
 */
export function planDays(opts: {
  prevThrough: string | null; since: string; today: string; reread?: number; recheck?: string[];
}): string[] {
  const { prevThrough, since, today } = opts;
  const reread = opts.reread ?? REREAD_DAYS;
  const weekdays = weekdaysBetween(listingStart(prevThrough, since), today).filter((d) => d >= since);
  let start = 0;
  if (prevThrough) {
    let last = -1;
    for (let i = 0; i < weekdays.length; i++) if (weekdays[i]! <= prevThrough) last = i;
    start = last < 0 ? 0 : Math.max(0, last - (reread - 1));
  }
  const days = new Set(weekdays.slice(start));
  for (const d of opts.recheck ?? []) if (d >= since && d <= today && !isWeekend(d)) days.add(d);
  return [...days].sort();
}

/**
 * The resume point: moves forward over complete days only. Feed days in ascending order. A day
 * at or before the previous resume point never blocks (it was complete before).
 */
export class Through {
  value: string | null;
  private blocked = false;
  constructor(private readonly prev: string | null) { this.value = prev; }
  done(day: string): void {
    if (this.blocked) return;
    if (!this.value || day > this.value) this.value = day;
  }
  notDone(day: string): void {
    if (this.prev && day <= this.prev) return;
    this.blocked = true;
  }
}

export type DayKind = "daily" | "full" | "holiday" | "pending" | "error";

export interface DayResult {
  day: string;
  kind: DayKind;
  /** Kept lines (daily or full); empty for holiday, pending and error. */
  lines: IndexLine[];
  /** Business days since the day (0 for today). */
  late: number;
}

export interface IndexDeps {
  base: string;
  getText: (url: string) => Promise<string>;
  getJson: (url: string) => Promise<unknown>;
  /** The response body of a large file, as a byte stream. */
  getStream: (url: string) => Promise<AsyncIterable<Uint8Array>>;
  keepForm: (form: string) => boolean;
  /** Forms to count per day in the full index (default: keepForm). */
  countForm?: (form: string) => boolean;
  today: string;
}

/** Day files named in a daily-index `index.json`, as ISO dates. */
export function masterDaysFromListing(listing: unknown): string[] {
  const items = (listing as { directory?: { item?: unknown } } | null)?.directory?.item;
  const arr = Array.isArray(items) ? items : items ? [items] : [];
  const days = new Set<string>();
  for (const it of arr) {
    const m = /^master\.(\d{8})\.idx$/.exec(String((it as { name?: unknown })?.name ?? ""));
    const d = m ? indexDate(m[1]!) : null;
    if (d) days.add(d);
  }
  return [...days].sort();
}

/**
 * Resolves days to index lines for one source in one run. Errors other than "file missing"
 * (5xx after retries, network) are thrown: the caller counts them toward its outage stop.
 */
export class EdgarIndexDays {
  readonly listed = new Set<string>();
  private readonly listedQuarters = new Set<string>();
  private readonly full = new Map<string, Promise<FullIndex | null>>();
  readonly stats = {
    daily_listings_read: 0, daily_listings_missing: 0, daily_files_read: 0, daily_files_missing: 0,
    full_index_fetches: 0, full_index_missing: 0, full_index_bytes: 0, full_index_lines: 0, full_index_max_buffered: 0,
  };
  constructor(private readonly deps: IndexDeps) {}

  /** Read the daily listings (index.json) of every quarter from `from` to today. */
  async listDaily(from: string): Promise<void> {
    const a = quarterOf(from);
    const b = quarterOf(this.deps.today);
    let y = a.year;
    let q = a.quarter;
    while (y < b.year || (y === b.year && q <= b.quarter)) {
      const key = `${y}Q${q}`;
      if (!this.listedQuarters.has(key)) {
        this.listedQuarters.add(key);
        try {
          const listing = await this.deps.getJson(`${this.deps.base}${dailyFolder({ year: y, quarter: q })}/index.json`);
          for (const d of masterDaysFromListing(listing)) this.listed.add(d);
          this.stats.daily_listings_read++;
        } catch (err) {
          if (!isMissing(err)) throw err;
          this.stats.daily_listings_missing++; // a quarter not started, or a listing the SEC withdrew
        }
      }
      q++;
      if (q > 4) { q = 1; y++; }
    }
  }

  /** The quarter's full index, fetched once; null when the SEC does not serve it. */
  fullIndex(q: QuarterFolder): Promise<FullIndex | null> {
    const key = `${q.year}Q${q.quarter}`;
    let p = this.full.get(key);
    if (!p) {
      p = (async () => {
        this.stats.full_index_fetches++;
        let body: AsyncIterable<Uint8Array>;
        try {
          body = await this.deps.getStream(`${this.deps.base}${fullIndexFile(q)}`);
        } catch (err) {
          if (!isMissing(err)) throw err;
          this.stats.full_index_missing++;
          return null;
        }
        const meter: LineMeter = { bytes: 0, lines: 0, maxBuffered: 0 };
        const idx = await parseFullIndex(readLines(body, meter), this.deps.keepForm, this.deps.countForm ?? this.deps.keepForm, meter);
        this.stats.full_index_bytes += meter.bytes;
        this.stats.full_index_lines += meter.lines;
        this.stats.full_index_max_buffered = Math.max(this.stats.full_index_max_buffered, meter.maxBuffered);
        return idx;
      })();
      // A failed fetch is not cached: the caller decides whether to stop.
      p.catch(() => this.full.delete(key));
      this.full.set(key, p);
    }
    return p;
  }

  /** The day's quarter full index if this run already fetched it (never fetches); else null. */
  async loadedFull(day: string): Promise<FullIndex | null> {
    const p = this.full.get(`${quarterOf(day).year}Q${quarterOf(day).quarter}`);
    return p ? await p.catch(() => null) : null;
  }

  /** Lines per form for a day in the (already fetched) full index; null when not fetched. */
  async fullCounts(day: string): Promise<Record<string, number> | null> {
    const idx = await this.loadedFull(day);
    return idx ? idx.counts.get(day) ?? {} : null;
  }

  async resolve(day: string): Promise<DayResult> {
    const late = businessDaysAfter(day, this.deps.today);
    if (this.listed.has(day)) {
      try {
        const text = await this.deps.getText(`${this.deps.base}${dailyFile(day)}`);
        this.stats.daily_files_read++;
        return { day, kind: "daily", lines: parseIndexText(text, this.deps.keepForm), late };
      } catch (err) {
        if (!isMissing(err)) throw err;
        this.stats.daily_files_missing++;
      }
    }
    // Today is still being filed: wait for tomorrow rather than read a partial day.
    if (day >= this.deps.today) return { day, kind: "pending", lines: [], late };
    if (isHoliday(day)) return { day, kind: "holiday", lines: [], late };
    const idx = await this.fullIndex(quarterOf(day));
    if (idx?.daysSeen.has(day)) return { day, kind: "full", lines: idx.byDay.get(day) ?? [], late };
    return { day, kind: late > GRACE_BUSINESS_DAYS ? "error" : "pending", lines: [], late };
  }
}

/** Days an earlier run took from the full index that are still inside the recheck window. */
export function recheckWindow(fullDaysOfRecentRuns: unknown[], today: string): string[] {
  const out = new Set<string>();
  for (const v of fullDaysOfRecentRuns) {
    if (!Array.isArray(v)) continue;
    for (const d of v) {
      if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (d < today && businessDaysAfter(d, today) <= RECHECK_BUSINESS_DAYS) out.add(d);
    }
  }
  return [...out].sort();
}

type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Record<string, unknown>[]>;

/** stats.full_days of the source's runs in the last three weeks, any status. */
export async function recentFullDays(sql: Sql, source: string, today: string): Promise<string[]> {
  const rows = await sql`
    select r.stats->'full_days' as full_days
      from ingest_runs r join sources s on s.id = r.source_id
     where s.code = ${source} and r.started_at > now() - interval '21 days'
       and jsonb_typeof(r.stats->'full_days') = 'array'`;
  return recheckWindow(rows.map((r) => r.full_days), today);
}

/** What a run records about the days it looked at. */
export class DayLog {
  readonly kinds: Record<string, DayKind | "submissions"> = {};
  record(day: string, kind: DayKind | "submissions"): void { this.kinds[day] = kind; }
  private of(k: DayKind | "submissions"): string[] {
    return Object.keys(this.kinds).filter((d) => this.kinds[d] === k).sort();
  }
  get errorDays(): string[] { return this.of("error"); }
  get pendingDays(): string[] { return this.of("pending"); }
  stats(): Record<string, unknown> {
    const daily = this.of("daily").length;
    const full = this.of("full");
    return {
      index_used: daily && full.length ? "daily+full" : daily ? "daily" : full.length ? "full" : "none",
      day_sources: { ...this.kinds },
      full_days: full,
      pending_days: this.pendingDays,
      error_days: this.errorDays,
      holiday_days: this.of("holiday"),
    };
  }
}

/** The error text for days missing from both indexes after the grace period. */
export function missingDaysError(days: string[], extra = ""): string {
  return `${days.length} weekday(s) missing from both EDGAR indexes for more than ${GRACE_BUSINESS_DAYS} business days: ` +
    `${days.slice(0, 8).join(", ")}${days.length > 8 ? " …" : ""}. If EDGAR was closed, add the day to EXTRA_CLOSURES in ` +
    `scripts/lib/sec-calendar.mjs.${extra ? ` ${extra}` : ""}`;
}
