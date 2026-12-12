// Source: SEC EDGAR daily index, market-wide Form 4 (stage 2 of market-wide Form 4, 2026-11-16).
//
// Stage 1 (`sec_form4_bulk`) loaded the SEC quarterly Insider Transactions Data Sets through
// 2026-09-30. This source carries it forward: for every day after SEC_INDEX_SINCE (default
// 2026-10-01) it reads EDGAR's daily index, takes every Form 4 filed that day whoever the issuer
// is, and stores it. It runs first as a chained catch-up (form4-index.yml, about 20,000
// filings) and then every day inside the daily ingest (group `insiders-market`).
//
// WHAT IT READS
//   <base>/Archives/edgar/daily-index/<year>/QTR<n>/index.json   the day files that exist
//   <base>/Archives/edgar/daily-index/<year>/QTR<n>/master.YYYYMMDD.idx
//       CIK|Company Name|Form Type|Date Filed|File Name, one row per CIK involved in a filing,
//       so the same accession appears several times; form type must be exactly "4".
//   <base>/Archives/<File Name>   the full submission text; one request per filing, the
//       ownership XML sits between <XML> and </XML>.
//
// WHAT IT WRITES (storeForm4Filing in sec_form4.ts, the same write path the daily source uses)
//   * An issuer that is already tracked: the filing is written exactly as the daily
//     sec_form4 source would write it (market = false), raw-document archive included.
//   * Any other issuer: market = true. A NEW company gets tracked = false, a NEW security
//     is_active = false, the filing has scope 'market', nothing is archived. The site's
//     site_* views hide all of it until promote_market_scope() finds an active security.
//
// WHICH INDEX (2026-12-12, ingest/src/lib/edgar-days.ts). Every weekday from the resume point to
// today is looked at, not only the days the daily listing names. A day with a readable daily
// file is read from it; otherwise from the quarterly full index (fetched once per run, streamed).
// A day in neither is a holiday (scripts/lib/sec-calendar.mjs), "pending" for 3 business days
// (nothing stored, not an error), then an error: the run ends "failed", and the submissions API
// of every tracked company is read once (in 20 hours) for those days. stats.day_sources and
// stats.index_used record which index each day came from; stats.per_day counts accessions
// listed / already stored / stored / quarantined, plus Form 4 and 4/A lines in the full index.
// Days taken from the full index are re-read for 5 business days (late lines are added once).
//
// RESUME. ingest_runs.stats.through holds the newest day such that every weekday up to it is
// complete (daily, full or holiday). The next run starts at the 2 newest weekdays at or before it.
//
// STOPPING. SEC_INDEX_MAX_MINUTES (default 40) ends the run in the middle of a day: that day
// is NOT marked processed, status is "partial" (the workflow chains on that word). Five request
// failures in a row (SEC_INDEX_MAX_CONSECUTIVE_FAILURES) end the run as "failed" with stats.
// SEC_INDEX_RETRIES (default 3, the http client's own default) is for tests only.
//
// SEC_INDEX_FULL_FROM=YYYY-MM-DD reads every weekday from that date to yesterday from the full
// index even where a daily file exists (catch-up and completeness checks; stored accessions are
// skipped). SEC_INDEX_TODAY and SEC_DATA_BASE are for tests only.
//
// Env: SEC_EDGAR_BASE (tests only, shared with sec_form4), SEC_INDEX_SINCE, SEC_INDEX_MAX_MINUTES,
// SEC_INDEX_MAX_CONSECUTIVE_FAILURES, SEC_INDEX_RETRIES.

import { fetchJson, fetchResponse, fetchText } from "../lib/http.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import type { IngestRunResult } from "@stm/shared";
import { SEC_BASE, sec, parseForm4Xml, storeForm4Filing, outageCounter, type ParsedForm4 } from "./sec_form4.js";
import { padCik } from "./sec_form4_bulk.js";
import {
  DayLog, EdgarIndexDays, Through, easternToday, missingDaysError, planDays, recentFullDays,
  type DayResult, type IndexLine,
} from "../lib/edgar-days.js";
import { weekdaysBetween } from "../../../scripts/lib/sec-calendar.mjs";

const SOURCE = "sec_form4_index";
// SEC_DATA_BASE is for tests against a local fake only; never set it in a workflow.
const SEC_DATA_BASE = (process.env.SEC_DATA_BASE ?? "https://data.sec.gov").replace(/\/$/, "");
export const DEFAULT_SINCE = "2026-10-01";
/** How many of the newest processed days are read again on every run. */
export const REREAD_DAYS = 2;

// ──────────────────────────────────────────────────────────────────────────
// Pure helpers (tested in sec_form4_index.test.ts)
// ──────────────────────────────────────────────────────────────────────────

export interface IndexRow {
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

/** `20261113` -> `2026-11-13`; null when it is not a date. */
export function compactToIso(s: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Rows of a master.YYYYMMDD.idx file whose form type is exactly "4" (not 4/A, 144, 3 or 5), one
 * per accession. The header lines and the dashed line before the data are skipped by shape: a
 * data row has five pipe-separated cells and a file name ending in `.txt`.
 */
export function parseMasterIndex(text: string): IndexRow[] {
  const out: IndexRow[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const cells = raw.split("|");
    if (cells.length !== 5) continue;
    const [cik, company, form, date, file] = cells.map((c) => c.trim()) as [string, string, string, string, string];
    if (form !== "4") continue;
    if (!/^\d+$/.test(cik)) continue; // also drops the column-title row
    const filedAt = compactToIso(date);
    if (!filedAt) continue;
    const m = /([^/]+)\.txt$/.exec(file);
    if (!m) continue;
    const accession = m[1]!;
    if (seen.has(accession)) continue;
    seen.add(accession);
    out.push({ cik, company, form, filedAt, file, accession });
  }
  return out;
}

/** The ownership XML inside a full submission text, or null when the submission has none. */
export function extractOwnershipXml(submission: string): string | null {
  const re = /<XML>([\s\S]*?)<\/XML>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(submission))) {
    const body = m[1]!.trim();
    if (/<ownershipDocument[\s>]/.test(body)) return body;
  }
  return null;
}

/** `master.20261113.idx` -> `2026-11-13`; null for any other file name. */
export function masterNameToDate(name: string): string | null {
  const m = /^master\.(\d{8})\.idx$/.exec(name);
  return m ? compactToIso(m[1]!) : null;
}

/** Day files named in a daily-index `index.json`, as sorted ISO dates. */
export function masterDaysFromListing(listing: unknown): string[] {
  const items = (listing as { directory?: { item?: unknown } } | null)?.directory?.item;
  const arr = Array.isArray(items) ? items : items ? [items] : [];
  const days = new Set<string>();
  for (const it of arr) {
    const d = masterNameToDate(String((it as { name?: unknown })?.name ?? ""));
    if (d) days.add(d);
  }
  return [...days].sort();
}

export interface QuarterFolder { year: number; quarter: number; }

/** Quarter folders from the quarter holding `from` to the one holding `to`, across year ends. */
export function quarterFolders(from: string, to: string): QuarterFolder[] {
  const parse = (d: string) => ({ y: Number(d.slice(0, 4)), q: Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1 });
  const a = parse(from);
  const b = parse(to);
  const out: QuarterFolder[] = [];
  let y = a.y;
  let q = a.q;
  while (y < b.y || (y === b.y && q <= b.q)) {
    out.push({ year: y, quarter: q });
    q++;
    if (q > 4) { q = 1; y++; }
  }
  return out;
}

export function quarterListingPath(f: QuarterFolder): string {
  return `/Archives/edgar/daily-index/${f.year}/QTR${f.quarter}`;
}

/** ISO date minus `n` days (UTC). */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Days to work on, given every index day on file (any order), the resume point `through` (the
 * newest day fully processed, or null) and the start date. Days before `since` are never read.
 * With a resume point: the `reread` newest days at or before it, then every later day.
 */
export function daysToProcess(allDays: string[], through: string | null, since: string, reread = REREAD_DAYS): string[] {
  const days = [...new Set(allDays)].filter((d) => d >= since).sort();
  if (!through) return days;
  let last = -1;
  for (let i = 0; i < days.length; i++) if (days[i]! <= through) last = i;
  const start = last < 0 ? 0 : Math.max(0, last - (reread - 1));
  return days.slice(start);
}

/** Where listing starts: far enough before `through` that the re-read days are in range. */
export function listingStart(through: string | null, since: string): string {
  if (!through) return since;
  const back = addDays(through, -10);
  return back > since ? back : since;
}

function isNotFound(err: unknown): boolean {
  return err instanceof Error && /HTTP 404\b/.test(err.message);
}

// ──────────────────────────────────────────────────────────────────────────
// Submissions-API backup (last resort, after the grace period)
// ──────────────────────────────────────────────────────────────────────────

/**
 * Form 4 filings in a company's submissions JSON (data.sec.gov/submissions/CIK##########.json)
 * whose filingDate is one of `days`, as index lines. Only `filings.recent` is read: the backup
 * covers days at most a few weeks old, which `recent` (the newest 1,000 filings) always holds
 * except for the very largest filers.
 */
export function form4FromSubmissions(json: unknown, days: Set<string>): IndexLine[] {
  const recent = (json as { cik?: unknown; name?: unknown; filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent;
  if (!recent) return [];
  const forms = Array.isArray(recent["form"]) ? (recent["form"] as unknown[]) : [];
  const dates = Array.isArray(recent["filingDate"]) ? (recent["filingDate"] as unknown[]) : [];
  const accs = Array.isArray(recent["accessionNumber"]) ? (recent["accessionNumber"] as unknown[]) : [];
  const cikRaw = String((json as { cik?: unknown }).cik ?? "").replace(/\D/g, "").replace(/^0+/, "") || "0";
  const company = String((json as { name?: unknown }).name ?? "");
  const out: IndexLine[] = [];
  for (let i = 0; i < forms.length; i++) {
    if (String(forms[i]) !== "4") continue;
    const d = String(dates[i] ?? "");
    if (!days.has(d)) continue;
    const acc = String(accs[i] ?? "");
    if (!/^\d{10}-\d{2}-\d{6}$/.test(acc)) continue;
    out.push({ cik: cikRaw, company, form: "4", filedAt: d, file: `edgar/data/${cikRaw}/${acc}.txt`, accession: acc });
  }
  return out;
}

// ──────────────────────────────────────────────────────────────────────────
// The job
// ──────────────────────────────────────────────────────────────────────────

const isForm4 = (f: string) => f === "4";
const isForm4OrAmendment = (f: string) => f === "4" || f === "4/A";

export async function ingestSecForm4Index(): Promise<IngestRunResult> {
  const sql = getDb();
  const ctx = createRunContext(SOURCE, 300);
  const startedAt = Date.now();

  const since = process.env.SEC_INDEX_SINCE ?? DEFAULT_SINCE;
  // SEC_INDEX_TODAY is for tests only; runs use the Eastern date, EDGAR's filing day.
  const today = process.env.SEC_INDEX_TODAY ?? easternToday();
  // Days from SEC_INDEX_FULL_FROM on are read from the full index even when a daily file exists
  // (a catch-up or completeness check: stored accessions are skipped, missing ones are fetched).
  const fullFrom = /^\d{4}-\d{2}-\d{2}$/.test(process.env.SEC_INDEX_FULL_FROM ?? "") ? process.env.SEC_INDEX_FULL_FROM! : null;
  const budgetMin = Number(process.env.SEC_INDEX_MAX_MINUTES ?? 40);
  const budgetMs = Number.isFinite(budgetMin) && budgetMin > 0 ? budgetMin * 60_000 : null;
  const overBudget = () => budgetMs != null && Date.now() - startedAt > budgetMs;
  const outageLimit = Number(process.env.SEC_INDEX_MAX_CONSECUTIVE_FAILURES ?? 5);
  const outage = outageCounter(Number.isFinite(outageLimit) ? outageLimit : 5);
  const retriesEnv = process.env.SEC_INDEX_RETRIES;
  const retries = retriesEnv != null && retriesEnv !== "" && Number.isFinite(Number(retriesEnv)) ? Number(retriesEnv) : undefined;
  const reqOpts = () => ({ ...sec(), ...(retries != null ? { retries } : {}) });

  const c = {
    days_listed: 0, days_processed: 0, filings_listed: 0, filings_skipped_existing: 0, filings_inserted: 0,
    filings_market: 0, filings_tracked: 0, rows_written: 0, companies_created: 0, people_created: 0,
    securities_created: 0, no_xml: 0, requests: 0, documents_archived: 0, future_dates_nulled: 0,
    recheck_added: 0, crosscheck_added: 0, backup_companies: 0, backup_listed: 0, backup_inserted: 0,
  };
  const log = new DayLog();
  /** Per day: accessions listed, already stored, newly stored, quarantined; Form 4 and 4/A lines in the full index. */
  const perDay: Record<string, {
    listed: number; had: number; inserted: number; quarantined: number; full_4?: number; full_4a?: number; full_listed?: number; crosscheck_added?: number;
  }> = {};
  let thr = new Through(null);
  let stoppedOnBudget = false;
  let fatal: string | null = null;
  let lastFailure = "";
  let recheck: string[] = [];
  let backupDays: string[] = [];
  let idx: EdgarIndexDays | null = null;
  const sync = () => {
    Object.assign(ctx.extra, c);
    Object.assign(ctx.extra, log.stats());
    ctx.extra["per_day"] = perDay;
    ctx.extra["recheck_days"] = recheck;
    ctx.extra["backup_days"] = backupDays;
    if (idx) ctx.extra["index_fetch"] = idx.stats;
    ctx.extra["through"] = thr.value;
    ctx.extra["since"] = since;
    ctx.extra["today"] = today;
    ctx.extra["full_from"] = fullFrom;
    ctx.extra["stopped_on_budget"] = stoppedOnBudget;
    ctx.extra["minutes"] = Math.round((Date.now() - startedAt) / 6000) / 10;
  };

  const get = async (url: string): Promise<string> => { c.requests++; return fetchText(url, reqOpts()); };
  const getJson = async <T>(url: string): Promise<T> => { c.requests++; return fetchJson<T>(url, reqOpts()); };
  const getStream = async (url: string): Promise<AsyncIterable<Uint8Array>> => {
    c.requests++;
    const res = await fetchResponse(url, reqOpts());
    if (!res.body) throw new Error(`HTTP ${res.status} from ${url}: empty body`);
    return res.body as unknown as AsyncIterable<Uint8Array>;
  };

  // Resume point: newest day fully processed by an earlier run that got anywhere.
  const [prev] = await sql<{ through: string | null }[]>`
    select r.stats->>'through' as through
      from ingest_runs r join sources s on s.id = r.source_id
     where s.code = ${SOURCE} and r.status in ('success', 'partial') and r.stats->>'through' is not null
     order by r.id desc limit 1
  `;
  const prevThrough = prev?.through && /^\d{4}-\d{2}-\d{2}$/.test(prev.through) ? prev.through : null;
  thr = new Through(prevThrough);

  recheck = await recentFullDays(sql as never, SOURCE, today);
  if (fullFrom) recheck = [...new Set([...recheck, ...weekdaysBetween(fullFrom, addDays(today, -1))])].sort();
  const days = planDays({ prevThrough, since, today, recheck });
  c.days_listed = days.length;
  const forceFull = (d: string) => fullFrom != null && d >= fullFrom;

  idx = new EdgarIndexDays({ base: SEC_BASE, getText: get, getJson, getStream, keepForm: isForm4, countForm: isForm4OrAmendment, today });
  try {
    if (days.length > 0) await idx.listDaily(days[0]!);
    outage.ok();
  } catch (err) {
    outage.fail();
    lastFailure = err instanceof Error ? err.message : String(err);
    fatal = `could not read the daily index listing: ${lastFailure.slice(0, 160)}`;
  }
  if (fullFrom) for (const d of [...idx.listed]) if (forceFull(d)) idx.listed.delete(d);

  /** Store the filings of one list of index lines. False when the run must stop mid-list. */
  const storeRows = async (rows: IndexLine[], tally: (k: "had" | "inserted" | "quarantined", day: string) => void): Promise<boolean> => {
    const existing = new Set<string>();
    if (rows.length > 0) {
      const have = await sql`select external_id from filings where source = 'sec_form4' and external_id = any(${rows.map((r) => r.accession)})`;
      for (const r of have) existing.add(String(r.external_id));
    }
    for (const row of rows) {
      if (existing.has(row.accession)) { c.filings_skipped_existing++; tally("had", row.filedAt); continue; }
      if (overBudget()) { stoppedOnBudget = true; return false; }
      if (outage.tripped) return false;
      if (!ctx.markSeen(row.accession)) continue;
      ctx.rowsSeen++;
      const quarantine = (reason: string) => { ctx.quarantine(row.accession, reason); tally("quarantined", row.filedAt); };

      let submission: string;
      try {
        submission = await get(`${SEC_BASE}/Archives/${row.file}`);
        outage.ok();
      } catch (err) {
        lastFailure = err instanceof Error ? err.message : String(err);
        if (!isNotFound(err)) outage.fail();
        quarantine(`submission not fetched: ${lastFailure.slice(0, 200)}`);
        sync();
        continue;
      }

      const xml = extractOwnershipXml(submission);
      if (!xml) { c.no_xml++; quarantine("submission has no ownership XML"); continue; }
      let parsed: ParsedForm4;
      try {
        parsed = parseForm4Xml(xml);
      } catch (err) {
        quarantine(`unparseable Form 4 XML: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      if (!parsed.issuerCik && !parsed.issuerName) { quarantine("parsed XML missing issuer identity"); continue; }
      if (!parsed.rptOwnerName) { quarantine("parsed XML missing reporting owner name"); continue; }

      try {
        const issuerCik = parsed.issuerCik ? padCik(parsed.issuerCik) : null;
        const tracked = issuerCik
          ? (await sql`select cik, primary_ticker from companies where cik = ${issuerCik} and tracked`)[0] ?? null
          : null;
        const idxUrl = `${SEC_BASE}/Archives/edgar/data/${(issuerCik ?? row.cik).replace(/^0+/, "") || "0"}/${row.accession.replace(/-/g, "")}/${row.accession}-index.htm`;
        const stored = await sql.begin(async (tx) =>
          storeForm4Filing(tx as unknown as ReturnType<typeof getDb>, {
            accession: row.accession,
            filingDate: row.filedAt,
            xmlUrl: idxUrl,
            xmlText: xml,
            parsed,
            ticker: tracked ? ((tracked.primary_ticker as string | null) ?? null) : null,
            cik: tracked ? String(tracked.cik) : null,
            market: !tracked,
            warn: (m) => ctx.warn(m),
          }),
        );
        if (!stored.ok) { quarantine(stored.reason); continue; }
        if (!stored.inserted) { c.filings_skipped_existing++; tally("had", row.filedAt); continue; }
        c.filings_inserted++;
        tally("inserted", row.filedAt);
        if (stored.scope === "market") c.filings_market++; else c.filings_tracked++;
        c.rows_written += stored.transactions;
        ctx.rowsChanged += stored.transactions;
        if (stored.companyCreated) c.companies_created++;
        if (stored.personCreated) c.people_created++;
        if (stored.securityCreated) c.securities_created++;
        if (stored.archived) c.documents_archived++;
        c.future_dates_nulled += stored.futureDatesNulled;
      } catch (err) {
        // A database error on one filing is that filing's problem, not the SEC's.
        quarantine(`write failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      sync();
    }
    return true;
  };

  const recheckSet = new Set(recheck);
  const dayTally = (k: "had" | "inserted" | "quarantined", day: string) => {
    const p = (perDay[day] ??= { listed: 0, had: 0, inserted: 0, quarantined: 0 });
    p[k]++;
  };

  for (const day of fatal ? [] : days) {
    if (fatal || outage.tripped) break;
    if (overBudget()) { stoppedOnBudget = true; break; }

    let res: DayResult;
    try {
      res = await idx.resolve(day);
    } catch (err) {
      outage.fail();
      lastFailure = err instanceof Error ? err.message : String(err);
      fatal = `could not read the EDGAR index for ${day}: ${lastFailure.slice(0, 160)}`;
      break;
    }
    log.record(day, res.kind);
    if (res.kind === "pending" || res.kind === "error") { thr.notDone(day); sync(); continue; }
    if (res.kind === "holiday") { thr.done(day); c.days_processed++; sync(); continue; }

    const p = (perDay[day] ??= { listed: 0, had: 0, inserted: 0, quarantined: 0 });
    p.listed = res.lines.length;
    if (res.kind === "full") {
      const counts = await idx.fullCounts(day);
      p.full_4 = counts?.["4"] ?? 0;
      p.full_4a = counts?.["4/A"] ?? 0;
    }
    c.filings_listed += res.lines.length;
    const before = c.filings_inserted;
    const finished = await storeRows(res.lines, dayTally);
    if (res.kind === "full" && recheckSet.has(day) && !forceFull(day)) c.recheck_added += c.filings_inserted - before;
    if (!finished || stoppedOnBudget || outage.tripped) { thr.notDone(day); break; }
    thr.done(day);
    c.days_processed++;
    sync();
  }

  // Cross-check: a day read from its daily file this run, in a quarter whose full index this run
  // fetched anyway, is compared with the full index; accessions the daily file lacked are stored
  // (completeness check of the days around a switch from one index to the other).
  if (!fatal && !outage.tripped && !stoppedOnBudget) {
    for (const day of days) {
      if (log.kinds[day] !== "daily") continue;
      const full = await idx.loadedFull(day);
      if (!full) continue;
      const p = (perDay[day] ??= { listed: 0, had: 0, inserted: 0, quarantined: 0 });
      const lines = full.byDay.get(day) ?? [];
      p.full_listed = lines.length;
      p.full_4 = full.counts.get(day)?.["4"] ?? 0;
      p.full_4a = full.counts.get(day)?.["4/A"] ?? 0;
      const before = c.filings_inserted;
      const finished = await storeRows(lines, (k, d) => { if (k !== "had") dayTally(k, d); });
      p.crosscheck_added = c.filings_inserted - before;
      c.crosscheck_added += p.crosscheck_added;
      sync();
      if (!finished) break;
    }
  }

  // Last resort: a weekday in neither index after the grace period. Read the submissions API of
  // every tracked company once for those days (skipped when a run in the last 20 hours did it).
  const errorDays = log.errorDays;
  if (errorDays.length > 0 && !fatal && !outage.tripped && !stoppedOnBudget) {
    const done = new Set<string>();
    for (const r of await sql`
      select r.stats->'backup_days' as d from ingest_runs r join sources s on s.id = r.source_id
       where s.code = ${SOURCE} and r.started_at > now() - interval '20 hours' and jsonb_typeof(r.stats->'backup_days') = 'array'`) {
      for (const d of (r.d as unknown[])) if (typeof d === "string") done.add(d);
    }
    const want = new Set(errorDays.filter((d) => !done.has(d)));
    if (want.size > 0) {
      backupDays = [...want].sort();
      const ciks = (await sql`select cik from companies where tracked and cik is not null order by cik`).map((r) => String(r.cik));
      const lines = new Map<string, IndexLine>();
      for (const cik of ciks) {
        if (outage.tripped || overBudget()) break;
        try {
          const json = await getJson<unknown>(`${SEC_DATA_BASE}/submissions/CIK${padCik(cik)}.json`);
          outage.ok();
          c.backup_companies++;
          for (const l of form4FromSubmissions(json, want)) if (!lines.has(l.accession)) lines.set(l.accession, l);
        } catch (err) {
          lastFailure = err instanceof Error ? err.message : String(err);
          if (!isNotFound(err)) outage.fail();
        }
      }
      c.backup_listed = lines.size;
      const before = c.filings_inserted;
      await storeRows([...lines.values()], dayTally);
      c.backup_inserted = c.filings_inserted - before;
      for (const d of backupDays) log.record(d, "error");
    }
  }

  const stoppedOnOutage = outage.tripped || fatal != null;

  // Market filings whose issuer has since gained an active security join the tracked set.
  try {
    ctx.extra["market_filings_promoted"] = Number((await sql`select promote_market_scope() as n`)[0]?.n ?? 0);
  } catch (err) {
    ctx.warn(`promote_market_scope failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  sync();
  ctx.extra["stopped_on_outage"] = stoppedOnOutage;

  const status: IngestRunResult["status"] =
    stoppedOnOutage || errorDays.length > 0 ? "failed" : stoppedOnBudget ? "partial" : "success";
  const error = stoppedOnOutage
    ? fatal ?? `SEC EDGAR is not answering: ${outage.count} requests in a row failed after retries (last: ${lastFailure.slice(0, 160)}); stopped after ${c.days_processed} of ${c.days_listed} days`
    : errorDays.length > 0
      ? missingDaysError(errorDays, backupDays.length
        ? `Submissions API backup: ${c.backup_inserted} Form 4 filings stored for ${c.backup_companies} tracked companies.`
        : "The submissions API backup already ran for these days in the last 20 hours.")
      : null;
  return {
    source: SOURCE,
    rowsSeen: ctx.rowsSeen,
    rowsChanged: ctx.rowsChanged,
    status,
    ...(error ? { error } : {}),
    stats: ctx.stats(),
  };
}

// Allow running directly: `npx tsx src/sources/sec_form4_index.ts`
if (import.meta.url === `file://${process.argv[1]}`) {
  ingestSecForm4Index()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => {
      console.error(`✗ ${SOURCE} failed:`, e.message);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
