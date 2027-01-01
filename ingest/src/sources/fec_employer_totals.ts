// Source: OpenFEC — itemized individual contributions grouped by the donor's stated employer,
// per committee and election cycle (employer gifts to members of Congress, stage 1: stored, not
// shown; migration 0043, tables employer_gift_totals and employer_gift_checked).
//
// Endpoint: GET /schedules/schedule_a/by_employer/ with cycle, committee_id, sort=-total, page,
// per_page. Result items: { committee_id, cycle, employer, total, count }. Unitemized
// contributions are not in it. The employer string is stored exactly as the FEC returns it
// (only control characters are scrubbed); matching strings to companies is a later stage.
//
// SCOPE: every committee in member_committees (fec_member_committees fills it), current cycle
// (the even year at or after today; FEC_EMPLOYER_CYCLE overrides).
//
// READING A COMMITTEE: pages of 100, largest total first, up to FEC_EMPLOYER_MAX_PAGES (40).
// Reaching the cap before the FEC's last page gives status "capped" with pages_total recorded
// (stage 2 adds a targeted pass for the tail). A committee stopped by the time budget is
// "partial" and is read again from page 1 next run. A committee with no rows is "empty".
// When a read is complete (or empty) rows of that committee and cycle older than the read are
// deleted, so an employer the FEC no longer lists does not linger.
//
// ORDER AND SKIPPING: least recently checked first (never checked first). A committee read less
// than 7 days ago (FEC_EMPLOYER_RECHECK_DAYS) is skipped unless its status is "partial".
//
// GUARDS
//   - Pacing: one request every FEC_EMPLOYER_GAP_MS (3.7 s = 973 an hour at most), because the key
//     allows 1,000 an hour and is shared with fec_schedule_a and fec_member_committees.
//   - Budget FEC_EMPLOYER_MAX_MINUTES (28; the employer-gifts slot of ingest.yml holds both sources in 55 minutes): "partial" with stats.remaining. A 429 also ends the
//     run as partial (no waiting on a long Retry-After).
//   - 5 failed requests in a row: "failed".
//   - Shape guard: nothing is written until one answer has results[] items with committee_id,
//     employer and total (or the table already holds rows). 20 non-empty answers without that
//     shape end the run "failed" with nothing written or marked.
//   - Probe, once (stats.employer_filter_probe): employer=GOOGLE on the first committee whose first
//     page was full. "exact" when every returned employer equals GOOGLE, else "partial", with up to
//     20 distinct strings. This tells stage 2 whether the employer filter matches whole strings.
//
// Key: FEC_API_KEY_EMPLOYER, else FEC_API_KEY. No key: a no-op (stats.skipped).
// The key never appears in logs or stats (lib/http errors carry host and path only).

import { fetchJson } from "../lib/http.js";
import { scrubDeep } from "../lib/sanitize.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import { readingCycle, employerUrl, hasEmployerShape, parseEmployerItem, type EmployerRow } from "../lib/fecemployer.js";
import type { IngestRunResult } from "@stm/shared";

const SOURCE = "fec_employer_totals";
const PER_PAGE = 100;
const DEFAULT_FAILURES_IN_A_ROW = 5;
const DEFAULT_BAD_SHAPE_LIMIT = 20;
const PROBE_EMPLOYER = "GOOGLE";

function envNumber(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

interface ByEmployerPage { pagination?: { pages?: number; count?: number; per_page?: number; page?: number }; results?: unknown }

/**
 * Which cycles one run reads (FEC_EMPLOYER_CYCLE set: that one alone).
 *   main:   readingCycle(), every committee, weekly re-reads.
 *   before: the cycle before it, ONLY when this site has loaded that cycle and a committee has
 *           never been read in full for it (a member's new committee, found after the jobs moved
 *           on). Without this the earlier cycle's page would stay hidden for good.
 */
export async function ingestFecEmployerTotals(): Promise<IngestRunResult> {
  const startedAt = Date.now();
  if (process.env.FEC_EMPLOYER_CYCLE) return employerPass({ cycle: Number(process.env.FEC_EMPLOYER_CYCLE), onlyMissing: false, startedAt });
  const main = readingCycle();
  const before = main - 2;
  let topUp: IngestRunResult | null = null;
  if (process.env.FEC_API_KEY_EMPLOYER || process.env.FEC_API_KEY) {
    const sql = getDb();
    const [t] = await sql<{ loaded: boolean; missing: number }[]>`
      select exists (select 1 from employer_gift_checked where cycle = ${before}) as loaded,
             (select count(*)::int from (select distinct committee_fec_id from member_committees) m
               where not exists (select 1 from employer_gift_checked g
                                  where g.committee_fec_id = m.committee_fec_id and g.cycle = ${before}
                                    and (g.status in ('complete', 'capped', 'empty') or g.last_full_at is not null))) as missing`;
    if (t?.loaded && (t.missing ?? 0) > 0) topUp = await employerPass({ cycle: before, onlyMissing: true, startedAt });
  }
  if (topUp?.status === "failed") return topUp;
  const r = await employerPass({ cycle: main, onlyMissing: false, startedAt });
  if (topUp) {
    const ts = (topUp.stats ?? {}) as Record<string, unknown>;
    r.stats = { ...(r.stats ?? {}), top_up: { cycle: before, status: topUp.status, checked: ts["committees_checked"] ?? null, queued: ts["committees_queued"] ?? null, rows: ts["rows"] ?? null, remaining: ts["remaining"] ?? null } };
    r.rowsSeen += topUp.rowsSeen; r.rowsChanged += topUp.rowsChanged;
    if (topUp.status === "partial" && r.status === "success") r.status = "partial";
  }
  return r;
}

async function employerPass(pass: { cycle: number; onlyMissing: boolean; startedAt: number }): Promise<IngestRunResult> {
  const ctx = createRunContext(SOURCE);
  const startedAt = pass.startedAt;
  const key = process.env.FEC_API_KEY_EMPLOYER || process.env.FEC_API_KEY;
  if (!key) {
    ctx.extra["skipped"] = "FEC_API_KEY_EMPLOYER and FEC_API_KEY not set";
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "success", stats: ctx.stats() };
  }
  const sql = getDb();
  const gap = envNumber("FEC_EMPLOYER_GAP_MS", 3700);
  const maxMinutes = envNumber("FEC_EMPLOYER_MAX_MINUTES", 28);
  const maxPages = Math.max(1, envNumber("FEC_EMPLOYER_MAX_PAGES", 40));
  const recheckDays = envNumber("FEC_EMPLOYER_RECHECK_DAYS", 7);
  // Both limits are the spec's (5 and 20); the env names let tests use a handful of committees.
  const FAILURES_IN_A_ROW = Math.max(1, envNumber("FEC_EMPLOYER_FAILURES", DEFAULT_FAILURES_IN_A_ROW));
  const BAD_SHAPE_LIMIT = Math.max(1, envNumber("FEC_EMPLOYER_BAD_SHAPE_LIMIT", DEFAULT_BAD_SHAPE_LIMIT));
  const cycle = pass.cycle;
  const overBudget = () => Date.now() - startedAt > maxMinutes * 60_000;

  const queue = await sql<{ committee_fec_id: string }[]>`
    select m.committee_fec_id
      from (select distinct committee_fec_id from member_committees) m
      left join employer_gift_checked g on g.committee_fec_id = m.committee_fec_id and g.cycle = ${cycle}
     where g.checked_at is null or (g.status = 'partial' and (not ${pass.onlyMissing} or g.last_full_at is null))
        or (not ${pass.onlyMissing} and g.checked_at < now() - make_interval(days => ${recheckDays}))
     -- Never read comes first, then a first read that stopped halfway, then a stopped re-read, then
     -- the weekly re-reads. (Until 2027-01-01 a stopped first read went to the back of the queue,
     -- behind a day's re-reads, and the page waited on it.)
     order by case when g.checked_at is null then 0 when g.status = 'partial' and g.last_full_at is null then 1 when g.status = 'partial' then 2 else 3 end,
              g.checked_at asc nulls first, m.committee_fec_id
  `;
  const [tc] = await sql<{ total_committees: number }[]>`select count(distinct committee_fec_id)::int as total_committees from member_committees`;
  const total_committees = tc?.total_committees ?? 0;
  const [hr] = await sql<{ has_rows: boolean }[]>`select exists (select 1 from employer_gift_totals) as has_rows`;
  const has_rows = hr?.has_rows ?? false;
  const [pr] = await sql<{ probed: boolean }[]>`select exists (select 1 from ingest_runs r join sources s on s.id = r.source_id where s.code = ${SOURCE} and r.stats ? 'employer_filter_probe') as probed`;
  const probed = pr?.probed ?? false;

  let proven = has_rows;
  let badShape = 0;
  let streak = 0;
  let lastError = "";
  let rateLimited = false;
  let stopped: string | null = null;
  let requests = 0, pagesRead = 0, rowsWritten = 0;
  let checked = 0, complete = 0, capped = 0, empty = 0, partialCommittees = 0, unproven = 0;
  const probeBox: { v: Record<string, unknown> | null } = { v: null };
  let probeDone = probed;

  async function fetchPage(committee: string, page: number): Promise<ByEmployerPage | null> {
    requests++;
    try {
      const data = await fetchJson<ByEmployerPage>(employerUrl({ key: key!, committee, cycle, page, perPage: PER_PAGE }), { minGapMs: gap, noRetryOn429: true, retries: 1 });
      streak = 0;
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("HTTP 429")) { rateLimited = true; return null; }
      if (msg.includes("HTTP 404")) { streak = 0; return { results: [] }; }
      streak++;
      lastError = msg.slice(0, 160);
      return null;
    }
  }

  async function runProbe(committee: string): Promise<void> {
    requests++;
    try {
      const data = await fetchJson<ByEmployerPage>(employerUrl({ key: key!, committee, cycle, page: 1, perPage: PER_PAGE, employer: PROBE_EMPLOYER }), { minGapMs: gap, noRetryOn429: true, retries: 1 });
      const items = Array.isArray(data.results) ? (data.results as Record<string, unknown>[]) : [];
      const names = [...new Set(items.map((r) => (typeof r?.["employer"] === "string" ? (r["employer"] as string) : "")).filter(Boolean))];
      const verdict = names.length === 0 ? "none" : names.every((n) => n === PROBE_EMPLOYER) ? "exact" : "partial";
      probeBox.v = { asked: PROBE_EMPLOYER, committee_checked: true, result: verdict, returned: items.length, distinct: names.slice(0, 20) };
      probeDone = true;
    } catch (err) {
      // A failed probe is retried on a later run; it never fails this one.
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("HTTP 429")) rateLimited = true;
      ctx.warn(`employer filter probe not completed: ${msg.slice(0, 120)}`);
    }
  }

  for (const q of queue) {
    if (overBudget()) { stopped = "budget reached"; break; }
    if (rateLimited || streak >= FAILURES_IN_A_ROW || badShape >= BAD_SHAPE_LIMIT) break;
    const committee = q.committee_fec_id;
    const readStart = new Date();
    let pageNo = 1;
    let pagesTotal: number | null = null;
    let rows = 0;
    let pagesThis = 0;
    let outcome: "complete" | "capped" | "empty" | "partial" | "skip" = "complete";

    for (;;) {
      if (overBudget()) { stopped = "budget reached"; outcome = pagesThis > 0 ? "partial" : "skip"; break; }
      const data = await fetchPage(committee, pageNo);
      if (data === null) { outcome = pagesThis > 0 ? "partial" : "skip"; break; }
      const list = Array.isArray(data.results) ? (data.results as unknown[]) : [];
      pagesThis++; pagesRead++;
      if (pagesTotal == null) pagesTotal = Number.isFinite(data.pagination?.pages) ? Number(data.pagination?.pages) : (list.length < PER_PAGE ? 1 : null);

      if (list.length === 0) {
        if (pageNo === 1) { outcome = proven ? "empty" : "skip"; if (!proven) unproven++; }
        break;
      }
      if (!proven) {
        if (!list.some(hasEmployerShape)) { badShape++; outcome = "skip"; break; }
        proven = true;
      }
      const batch = new Map<string, EmployerRow>();
      for (const raw of list) {
        const row = parseEmployerItem(raw, committee, cycle);
        if (typeof row === "string") { ctx.quarantine(`${SOURCE}:${committee}`, row); continue; }
        const clean = scrubDeep(row);
        batch.set(`${clean.cycle}\u0000${clean.employer}`, clean);
      }
      if (batch.size > 0) {
        const values = [...batch.values()].map((r) => ({ committee_fec_id: r.committee, cycle: r.cycle, employer: r.employer, total: r.total, count: r.count, fetched_at: readStart }));
        const res = await sql`
          insert into employer_gift_totals ${sql(values, "committee_fec_id", "cycle", "employer", "total", "count", "fetched_at")}
          on conflict (committee_fec_id, cycle, employer) do update
            set total = excluded.total, count = excluded.count, fetched_at = excluded.fetched_at
        `;
        rows += batch.size;
        rowsWritten += batch.size;
        ctx.rowsSeen += batch.size;
        ctx.rowsChanged += res.count ?? batch.size;
      }
      if (!probeDone && list.length >= PER_PAGE && pageNo === 1 && !overBudget()) await runProbe(committee);

      const last = pagesTotal != null ? pageNo >= pagesTotal : list.length < PER_PAGE;
      if (last) { outcome = "complete"; break; }
      if (pageNo >= maxPages) { outcome = "capped"; break; }
      pageNo++;
    }

    if (outcome === "skip") {
      // Nothing was learned: leave the committee unmarked.
      continue;
    }
    if (outcome === "complete" || outcome === "empty") {
      await sql`delete from employer_gift_totals where committee_fec_id = ${committee} and cycle = ${cycle} and fetched_at < ${readStart}`;
    }
    await sql`
      insert into employer_gift_checked (committee_fec_id, cycle, status, pages_read, pages_total, rows, checked_at, last_full_at)
      values (${committee}, ${cycle}, ${outcome}, ${pagesThis}, ${pagesTotal}, ${rows}, now(), ${outcome === "partial" ? null : new Date()})
      on conflict (committee_fec_id, cycle) do update
        set status = excluded.status, pages_read = excluded.pages_read, pages_total = excluded.pages_total,
            rows = excluded.rows, checked_at = excluded.checked_at,
            -- a stopped re-read keeps the date of the last full read (migration 0045)
            last_full_at = coalesce(excluded.last_full_at, employer_gift_checked.last_full_at)
    `;
    checked++;
    if (outcome === "complete") complete++; else if (outcome === "capped") capped++; else if (outcome === "empty") empty++; else partialCommittees++;
  }

  const remaining = Math.max(0, queue.length - checked);
  ctx.extra["cycle"] = cycle;
  ctx.extra["only_missing"] = pass.onlyMissing;
  ctx.extra["committees_total"] = total_committees;
  ctx.extra["committees_queued"] = queue.length;
  ctx.extra["committees_checked"] = checked;
  ctx.extra["complete"] = complete;
  ctx.extra["capped"] = capped;
  ctx.extra["empty"] = empty;
  ctx.extra["partial_committees"] = partialCommittees;
  ctx.extra["unproven_empty"] = unproven;
  ctx.extra["pages"] = pagesRead;
  ctx.extra["rows"] = rowsWritten;
  ctx.extra["requests"] = requests;
  ctx.extra["remaining"] = remaining;
  ctx.extra["max_pages_per_committee"] = maxPages;
  ctx.extra["stopped"] = stopped ?? (rateLimited ? "rate limited (429)" : null);
  if (probeBox.v) { ctx.extra["employer_filter_probe"] = probeBox.v; ctx.extra["probe"] = probeBox.v["result"]; }
  console.log(`${SOURCE}: cycle ${cycle}, ${checked} of ${queue.length} queued committees read (${complete} complete, ${capped} capped, ${empty} empty, ${partialCommittees} partial), ${rowsWritten} rows, ${requests} requests, ${remaining} left${stopped ? `; ${stopped}` : ""}`);

  if (badShape >= BAD_SHAPE_LIMIT && !proven) {
    return { source: SOURCE, rowsSeen: ctx.rowsSeen, rowsChanged: ctx.rowsChanged, status: "failed", error: `${BAD_SHAPE_LIMIT} committees answered without results[] items carrying committee_id, employer and total: the by_employer layout is not what this job expects`, stats: ctx.stats() };
  }
  if (streak >= FAILURES_IN_A_ROW) {
    return { source: SOURCE, rowsSeen: ctx.rowsSeen, rowsChanged: ctx.rowsChanged, status: "failed", error: `${FAILURES_IN_A_ROW} requests in a row failed (last: ${lastError})`, stats: ctx.stats() };
  }
  return { source: SOURCE, rowsSeen: ctx.rowsSeen, rowsChanged: ctx.rowsChanged, status: remaining > 0 || rateLimited || stopped ? "partial" : "success", stats: ctx.stats() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ingestFecEmployerTotals()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => { console.error(`✗ ${SOURCE} failed:`, e.message); process.exitCode = 1; })
    .finally(closeDb);
}
