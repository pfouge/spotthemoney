// Is every data source still updating on its own?   node scripts/freshness-check.mjs
//
// The question this answers used to need a person reading GitHub Actions logs: a source can
// be "green" and frozen (senate_lda re-read January for a week), "red" for a missing key
// (FEC), or ingested but invisible (unpublished filings). This script reads the database —
// `ingest_runs` is the diagnostic of record — and reports one line per source:
//
//   OK              ran recently and its newest record is recent
//   WARN            the last run failed, but a successful run is within the allowance (48 h for
//                   daily sources) — a one-day upstream outage; shown, never fails (2026-10-12)
//   NOT CONFIGURED  the job no-ops because a key/account is missing (listed, never fails)
//   STALE           ran, but the newest record is older than the source's allowance
//   FAILING         no successful run within the allowance — the failure persisted
// The rule lives in scripts/lib/freshness-rule.mjs (tested in scripts/freshness.test.ts).
//
// Exit code 1 when anything is STALE or FAILING (ingest.yml runs this last, so GitHub emails
// the failure). Writes the same table to $GITHUB_STEP_SUMMARY when set. `--json` prints JSON.
//
// Allowances are in days and deliberately loose enough for weekends and federal holidays, except
// `dataBusinessDays` (2026-12-12): the age of the newest record in business days (weekdays that
// are not federal holidays or EDGAR closures). Used for the three EDGAR-index sources, which file
// every business day: older than 2 business days is STALE whatever the other insider feeds show.
// `runBusinessDays` does the same for the age of the last successful run (the intraday feed).
//
// Alerts (2026-12-12): with --issues (ingest.yml's freshness job) every STALE or FAILING source
// gets its own open GitHub issue ("Data source stale: <label>"), updated while it lasts and
// closed when the source is OK again (scripts/lib/source-alerts.mjs). A red run alone was not
// enough: the run was already red for another source when the Form 4 feed froze.
import postgres from "postgres";
import { classify, FAILS, INTRADAY_RUN_BUSINESS_DAYS } from "./lib/freshness-rule.mjs";
import { businessDaysAfter } from "./lib/sec-calendar.mjs";
import { syncSourceIssues } from "./lib/source-alerts.mjs";
import { appendFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL not set"); process.exit(1); }
const asJson = process.argv.includes("--json");
const withIssues = process.argv.includes("--issues");

// code: ingest_runs source code · runDays: max age of the last successful run ·
// newest: SQL returning the newest record date (or null) · dataDays: max age of that date.
const CHECKS = [
  { code: "treasury_yield_curve", label: "Treasury yield curve", runDays: 2, dataDays: 6,
    newest: `select max(o.obs_date) from rate_observations o join rate_series s on s.id = o.series_id where s.code = 'UST_PAR_10Y'` },
  { code: "treasury_real_yield_curve", label: "TIPS real yields", runDays: 2, dataDays: 6,
    newest: `select max(o.obs_date) from rate_observations o join rate_series s on s.id = o.series_id where s.code = 'UST_REAL_10Y'` },
  { code: "ibonds", label: "I-Bond composite rate", runDays: 2, dataDays: 200,
    newest: `select max(o.obs_date) from rate_observations o join rate_series s on s.id = o.series_id where s.code = 'IBOND_COMPOSITE'` },
  { code: "bls_cpi", label: "CPI-U (BLS)", runDays: 2, dataDays: 80,
    newest: `select max(o.obs_date) from rate_observations o join rate_series s on s.id = o.series_id where s.code = 'CPI_U_NSA'` },
  { code: "congress_roster", label: "Congress roster (party/state)", runDays: 2 },
  { code: "congress_ptr", label: "House PTRs (Congress trades)", runDays: 2, dataDays: 14,
    newest: `select max(filed_at)::date from filings where source = 'house_ptr'` },
  { code: "sec_form4", label: "SEC Form 4 (insider trades)", runDays: 2, dataDays: 6,
    newest: `select max(filed_at)::date from filings where source = 'sec_form4' and scope = 'tracked'` },
  // Market-wide Form 4 from the EDGAR daily index (kept off the site). A partial run counts as
  // alive: the rule treats success and partial alike.
  // Newest filing date stored by sec_form4_index: only that source writes scope 'market' now
  // (the bulk loader stopped at 2026-09-30); tracked-company rows are also written by sec_form4.
  { code: "sec_form4_index", label: "SEC Form 4, market-wide (EDGAR index)", runDays: 2, dataBusinessDays: 2,
    newest: `select max(filed_at)::date from filings where source = 'sec_form4' and scope = 'market'` },
  // The intraday feed (intraday.yml, Monday to Friday): judged by its runs only, counted in
  // business days, so a weekend or holiday with no run is not stale. The data itself is covered
  // by the two Form 4 checks above.
  { code: "sec_form4_current", label: "SEC Form 4, latest filings (intraday)", runBusinessDays: INTRADAY_RUN_BUSINESS_DAYS },
  // Form 144 notices of proposed sales (table form144_notices). The first catch-up from
  // 2025-10-01 reached today on 2026-11-20, so the newest filing date is checked from then on.
  // The "Planned sales" sections on stock and company pages hide themselves when the newest
  // notice on file is more than 10 days before a build (CAUGHT_UP_DAYS in
  // web/src/lib/coverage-stored.ts), so a stalled job must show here, at 6 days, before that.
  { code: "sec_form144", label: "SEC Form 144 notices (EDGAR index)", runDays: 2, dataBusinessDays: 2,
    newest: `select max(filed_at)::date from form144_notices` },
  // Schedules 13D and 13G (table schedule13_filings). The first catch-up from 2025-10-01 reached
  // today on 2026-11-20, so the newest filing date is checked from then on. It matters more than
  // for most sources: the "Large holders" sections on stock and company pages hide themselves when
  // the newest statement on file is more than 10 days before a build (CAUGHT_UP_DAYS in
  // web/src/lib/coverage-stored.ts), so a stalled job must show here, at 6 days, before that.
  { code: "sec_schedule13", label: "SEC Schedules 13D and 13G (EDGAR index)", runDays: 2, dataBusinessDays: 2,
    newest: `select max(filed_at)::date from schedule13_filings` },
  // Industry codes from the SEC's submissions data (table company_sic). No data date: a company's
  // code rarely changes; the run itself is what must stay alive.
  { code: "sec_company_sic", label: "SEC industry codes (SIC)", runDays: 2 },
  // Financial-statement figures (table company_financials, migration 0032). Companies are refreshed
  // about weekly, so no data date: the run itself is what must stay alive.
  { code: "sec_company_financials", label: "SEC company financials (XBRL)", runDays: 2 },
  // The SEC's ticker list (table sec_tickers, migration 0031). The list is replaced whole every
  // run, so its age is the run's age. A run that ends "failed" with the list stored means the
  // repair refused a step (more than 40 rows would change): a person should look.
  { code: "sec_company_tickers", label: "SEC ticker owners", runDays: 3 },
  { code: "senate_lda", label: "Senate lobbying filings", runDays: 2, dataDays: 7,
    newest: `select max(posted_at)::date from lobbying` },
  // Both feeds carry future-dated records (planned contract actions, filer typos); without the
  // <= current_date guard the newest date is always "fresh" and a frozen feed never trips.
  { code: "usaspending", label: "USAspending contracts", runDays: 2, dataDays: 10,
    newest: `select max(action_date) from contracts where action_date <= current_date` },
  // Fills contract details by award id for awards the searches no longer return. "partial" while
  // a backlog is being worked through counts as alive; with nothing left it is a quick success.
  { code: "usaspending_details", label: "USAspending award details (by id)", runDays: 2 },
  // Seven sources added 2026-11-22 (migrations 0033 to 0039). Listed by run only until each first
  // catch-up has reached today; add a data date then (done for LD-203, 8-K and votes, 2026-11-26).
  // LD-203: catch-up complete 2026-11-26; reports are posted every weekday, most near the
  // July 30 and January 30 deadlines, so 21 days is a stall, not a quiet spell.
  { code: "senate_lda_contributions", label: "Lobbyist contributions (LD-203)", runDays: 2, dataDays: 21,
    newest: `select max(posted_at)::date from lobby_contribution_filings` },
  // 8-K reports are filed every business day.
  { code: "sec_company_events", label: "SEC company events (8-K)", runDays: 2, dataDays: 6,
    newest: `select max(filed) from company_events` },
  { code: "sec_exec_pay", label: "SEC executive pay (XBRL frames)", runDays: 2 },
  { code: "sec_proxy_pay", label: "SEC executive pay (proxy statements)", runDays: 2 },
  // Roll calls stop in recesses (August runs about five weeks); the site hides votes at 60 days.
  { code: "congress_votes", label: "House and Senate roll-call votes", runDays: 2, dataDays: 45,
    newest: `select max(voted_at)::date from congress_votes` },
  // Outside groups report spending every week, even in an off year (333 rows in August 2025);
  // dates after today are dropped at load, so max(spent_at) is the newest real spending date.
  { code: "fec_independent_expenditures", label: "FEC independent expenditures", runDays: 2, dataDays: 30,
    newest: `select max(spent_at)::date from independent_expenditures` },
  { code: "usaspending_assistance", label: "USAspending grants, loans, direct payments", runDays: 2 },
  { code: "fec_committees", label: "FEC committees", runDays: 8 },
  // Employer gifts, stage 1 (stored, not shown): by run only; add a data date once a page reads it.
  { code: "fec_member_committees", label: "FEC members' committees (employer gifts)", runDays: 2 },
  { code: "fec_employer_totals", label: "FEC donor-employer totals (employer gifts)", runDays: 2 },
  // Receipts appear only after a committee files (monthly or quarterly), hence the long allowance.
  { code: "fec_schedule_a", label: "FEC donations", runDays: 2, dataDays: 75,
    newest: `select max(donated_at) from donations where donated_at <= current_date` },
  // Switched off 2026-10-04 (docs/04 #33): the job reports a skip, which lists here as NOT CONFIGURED and never fails.
  { code: "twelvedata_eod", label: "Stock prices (Twelve Data)", runDays: 2, dataDays: 6,
    newest: `select max(price_date) from security_prices` },
  { code: "universe", label: "Tracked-ticker universe", runDays: 2 },
  // Builds email digests into alert_outbox and sends nothing. While the database switch is off
  // (app_settings alerts_enabled) the job reports a skip: NOT CONFIGURED, never a failure.
  { code: "alerts_digest", label: "Email digests (outbox only)", runDays: 2 },
];

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const days = (d) => (d == null ? null : Math.floor((Date.now() - new Date(d).getTime()) / 86400000));
// Business days are counted to today's date in New York, EDGAR's filing day.
const easternToday = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const businessDays = (d) => (d == null ? null : businessDaysAfter(new Date(d).toISOString().slice(0, 10), easternToday));
const hours = (d) => (d == null ? null : (Date.now() - new Date(d).getTime()) / 3600000);
const rows = [];
const warnings = [];
let bad = 0;

try {
  const last = await sql`
    select distinct on (s.code) s.code, r.status::text as status, r.finished_at, r.rows_seen, r.rows_changed,
           left(r.error, 140) as error, r.stats->>'skipped' as skipped
      from ingest_runs r join sources s on s.id = r.source_id
     where r.status <> 'running'
     order by s.code, r.id desc`;
  const lastOk = await sql`
    select s.code, max(r.finished_at) as at
      from ingest_runs r join sources s on s.id = r.source_id
     where r.status in ('success','partial') group by s.code`;
  const byCode = new Map(last.map((r) => [r.code, r]));
  const okByCode = new Map(lastOk.map((r) => [r.code, r.at]));

  for (const c of CHECKS) {
    const run = byCode.get(c.code);
    const okAgeHours = hours(okByCode.get(c.code));
    let newest = null;
    if (c.newest) { const [n] = await sql.unsafe(c.newest); newest = n ? Object.values(n)[0] : null; }
    const newestStr = newest ? new Date(newest).toISOString().slice(0, 10) : "—";
    const byBusinessDays = c.dataBusinessDays != null;
    const dataAge = byBusinessDays ? businessDays(newest) : days(newest);

    const { state, why } = classify({
      run, okAgeHours, runDays: c.runDays, runBusinessDays: c.runBusinessDays, okBusinessDays: businessDays(okByCode.get(c.code)), hasNewest: !!c.newest, dataAgeDays: dataAge,
      dataDays: byBusinessDays ? c.dataBusinessDays : c.dataDays, dataUnit: byBusinessDays ? "business days" : "days", newestStr,
    });
    if (FAILS.has(state)) bad++;
    if (state === "WARN") warnings.push(`${c.label}: ${why}`);

    rows.push({
      source: c.label, code: c.code, state,
      lastRun: run?.finished_at ? new Date(run.finished_at).toISOString().slice(0, 16).replace("T", " ") : "—",
      seen: run?.rows_seen ?? 0, written: run?.rows_changed ?? 0, newest: newestStr, note: why,
    });
  }

  // Classification checks: things that ingest fine and still never reach a filter.
  const [pub] = await sql`
    select count(*)::int as n from site_filings f join publish_gates g on g.source = f.source
     where not f.is_published and f.review in ('auto_approved','approved') and f.confidence >= 0.9`;
  const [held] = await sql`select count(*)::int as n from site_filings where not is_published and (review = 'pending' or confidence < 0.9)`;
  const [noParty] = await sql`
    select count(distinct p.id)::int as n from site_people p
      join person_roles r on r.person_id = p.id and r.role_kind = 'congress'
     where r.party is null and exists (select 1 from transactions t where t.person_id = p.id)`;
  const [noTicker] = await sql`
    select count(*)::int as n from transactions t join site_filings f on f.id = t.filing_id
     where f.source in ('house_ptr','senate_ptr') and t.security_id is null`;
  const extra = [
    { check: "Publishable filings still unpublished", n: pub.n, fail: pub.n > 0, note: "should be 0 after every run (publish_approved_filings)" },
    { check: "Members with trades but no party", n: noParty.n, fail: noParty.n > 0, note: "party filter drops these; congress_roster seat match should clear them" },
    { check: "Filings held for human review", n: held.n, fail: false, note: "scanned PTRs / low confidence — expected, review when convenient" },
    { check: "Congress trades with no ticker", n: noTicker.n, fail: false, note: "bonds, funds, private assets — shown in tables, not on the map" },
  ];
  bad += extra.filter((e) => e.fail).length;

  if (asJson) {
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), ok: bad === 0, warnings, sources: rows, classification: extra }, null, 2));
  } else {
    const md = [
      `## Data freshness — ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
      "",
      "| Source | State | Last run (UTC) | Seen | Written | Newest record | Note |",
      "|---|---|---|---:|---:|---|---|",
      ...rows.map((r) => `| ${r.source} | ${r.state} | ${r.lastRun} | ${r.seen} | ${r.written} | ${r.newest} | ${r.note} |`),
      "",
      "| Classification check | Count | Result | Note |",
      "|---|---:|---|---|",
      ...extra.map((e) => `| ${e.check} | ${e.n} | ${e.fail ? "FAIL" : "ok"} | ${e.note} |`),
      "",
      bad === 0 ? (warnings.length ? `All configured sources are updating; ${warnings.length} warning(s) — a failed last run with a success inside the allowance.` : "All configured sources are updating.") : `${bad} problem(s) — see STALE / FAILING / FAIL rows.${warnings.length ? ` Also ${warnings.length} warning(s) (WARN rows).` : ""}`,
      "",
      "_Rule: one failed run is WARN while a success is within the allowance (48 h for daily sources); FAILING once that passes. STALE = newest record older than its allowance._",
    ].join("\n");
    console.log(md);
    if (process.env.GITHUB_ACTIONS) for (const w of warnings) console.log(`::warning title=Source warning::${w}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  }
  // One GitHub issue per STALE / FAILING source (see the header). Never fails the check itself.
  if (withIssues) {
    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPOSITORY;
    if (!token || !repo) console.log("::warning title=Source alerts::GITHUB_TOKEN or GITHUB_REPOSITORY not set; no alert issues");
    else {
      const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;
      try { await syncSourceIssues({ rows, token, repo, runUrl }); }
      catch (err) { console.log(`::warning title=Source alerts::${err instanceof Error ? err.message : String(err)}`); }
    }
  }
} finally {
  await sql.end();
}
process.exit(bad === 0 ? 0 : 1);
