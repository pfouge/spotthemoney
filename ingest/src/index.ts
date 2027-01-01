// Ingest runner. Dispatches one or more sources and records each run for observability.
//
//   npm run ingest -- ibonds      # run a specific source
//   npm run ingest                # run all registered sources
//
// New sources: add a module under src/sources/ and register it in REGISTRY below.
// Source codes follow the integration contract §3.4. NOTE: congress_ptr is NOT here —
// per the contract it runs as a separate Python job reusing IIF's parser (see
// ingest/py/README.md), never as a TypeScript port.

import { getDb, closeDb } from "./lib/db.js";
import { SystemicFailureError } from "./lib/run.js";
import { ingestIBonds } from "./sources/ibonds.js";
import { ingestTreasuryYieldCurve } from "./sources/treasury_yield_curve.js";
import { ingestSenateLda, ingestSenateLdaHistory } from "./sources/senate_lda.js";
import { ingestSenateLdaContributions } from "./sources/senate_lda_contributions.js";
import { ingestUsaspending } from "./sources/usaspending.js";
import { ingestUsaspendingDetails } from "./sources/usaspending_details.js";
import { ingestUsaspendingAssistance } from "./sources/usaspending_assistance.js";
import { ingestFecScheduleA } from "./sources/fec_schedule_a.js";
import { ingestFecScheduleAHistory } from "./sources/fec_schedule_a_history.js";
import { ingestFecIndependentExpenditures } from "./sources/fec_independent_expenditures.js";
import { ingestSecForm4, ingestSecForm4History } from "./sources/sec_form4.js";
import { ingestSecForm4Bulk } from "./sources/sec_form4_bulk.js";
import { ingestSec13fHoldings } from "./sources/sec_13f_holdings.js";
import { ingestSecForm4Index } from "./sources/sec_form4_index.js";
import { ingestSecForm144 } from "./sources/sec_form144.js";
import { ingestSecForm4Current } from "./sources/sec_form4_current.js";
import { ingestSecForm4Notes } from "./sources/sec_form4_notes.js";
import { ingestSecSchedule13 } from "./sources/sec_schedule13.js";
import { ingestSecCompanySize } from "./sources/sec_company_size.js";
import { ingestSecCompanySic } from "./sources/sec_company_sic.js";
import { ingestSecCompanyFinancials } from "./sources/sec_company_financials.js";
import { ingestSecCompanyEvents } from "./sources/sec_company_events.js";
import { ingestSecExecPay } from "./sources/sec_exec_pay.js";
import { ingestSecProxyPay } from "./sources/sec_proxy_pay.js";
import { ingestSecCompanyTickers, readRepair } from "./sources/sec_company_tickers.js";
import { ingestTwelvedataEod } from "./sources/twelvedata_eod.js";
import { ingestPricesDaily } from "./sources/prices_daily.js";
import { ingestUniverse } from "./sources/universe.js";
import { ingestCongressRoster } from "./sources/congress_roster.js";
import { ingestCongressVotes } from "./sources/congress_votes.js";
import { ingestTreasuryRealYieldCurve } from "./sources/treasury_real_yield_curve.js";
import { ingestBlsCpi } from "./sources/bls_cpi.js";
import { ingestFecCommittees } from "./sources/fec_committees.js";
import { ingestFecMemberCommittees } from "./sources/fec_member_committees.js";
import { ingestFecEmployerTotals } from "./sources/fec_employer_totals.js";
import { ingestCitationCount } from "./jobs/citation_count.js";
import { ingestSearchConsoleWeekly } from "./jobs/search_console_weekly.js";
import { runXDaily } from "./jobs/x_daily.js";
import { runArchiveBackfill } from "./jobs/archive_backfill.js";
import { runAlertsDigest } from "./jobs/alerts_digest.js";
import { runAlertsMorning } from "./jobs/alerts_morning.js";
import { runAlertsSend } from "./jobs/alerts_send.js";
import type { IngestRunResult } from "@stm/shared";

// `daily: true` jobs run when no source is named (the scheduled ingest.yml run), in this
// order. Everything else runs only when named explicitly — the measurement jobs cost money
// per run and the X job posts publicly, so neither may ride along with the daily batch.
const REGISTRY: Record<string, { label: string; cadence: string; daily: boolean; run: () => Promise<IngestRunResult> }> = {
  universe: { label: "Tracked-ticker universe (securities seed)", cadence: "daily", daily: true, run: ingestUniverse },
  congress_votes: { label: "Congress roll-call votes (House + Senate; stored, not yet shown)", cadence: "daily", daily: true, run: ingestCongressVotes },
  congress_roster: { label: "Congress roster (party/state/district/bioguide)", cadence: "daily", daily: true, run: ingestCongressRoster },
  ibonds: { label: "I-Bond Composite Rate", cadence: "on_reset", daily: true, run: ingestIBonds },
  treasury_yield_curve: { label: "Treasury Daily Par Yield Curve", cadence: "daily", daily: true, run: ingestTreasuryYieldCurve },
  treasury_real_yield_curve: { label: "Treasury Daily Real (TIPS) Yield Curve", cadence: "daily", daily: true, run: ingestTreasuryRealYieldCurve },
  bls_cpi: { label: "BLS CPI-U (I-Bond variable-rate input)", cadence: "daily", daily: true, run: ingestBlsCpi },
  senate_lda: { label: "Senate LDA Lobbying Filings", cadence: "daily", daily: true, run: ingestSenateLda },
  senate_lda_history: { label: "Senate LDA history pass (every filing posted since 2025-10-01)", cadence: "on_demand", daily: false, run: ingestSenateLdaHistory },
  senate_lda_contributions: { label: "Senate LDA lobbyist contribution reports (LD-203; stored, not yet shown)", cadence: "daily", daily: true, run: ingestSenateLdaContributions },
  usaspending: { label: "USAspending Contract Awards", cadence: "daily", daily: true, run: ingestUsaspending },
  // Fills description, sub-agency and end date for awards the searches no longer return, by award id.
  usaspending_details: { label: "USAspending award details by award id (fills blanks)", cadence: "daily", daily: true, run: ingestUsaspendingDetails },
  usaspending_assistance: { label: "USAspending federal financial assistance (grants, loans, direct payments; stored, not yet shown)", cadence: "daily", daily: true, run: ingestUsaspendingAssistance },
  fec_committees: { label: "FEC committee universe (members + top PACs)", cadence: "weekly", daily: true, run: ingestFecCommittees },
  fec_member_committees: { label: "FEC members' committees (principal, leadership PAC, joint fundraising; employer gifts stage 1)", cadence: "daily", daily: true, run: ingestFecMemberCommittees },
  fec_employer_totals: { label: "FEC itemized contributions by donor employer, per member committee (stored, not yet shown)", cadence: "daily", daily: true, run: ingestFecEmployerTotals },
  fec_schedule_a: { label: "FEC Schedule A Contributions", cadence: "daily", daily: true, run: ingestFecScheduleA },
  fec_independent_expenditures: { label: "FEC Schedule E independent expenditures (current cycle)", cadence: "daily", daily: true, run: ingestFecIndependentExpenditures },
  sec_company_size: { label: "SEC company size (shares outstanding, public float)", cadence: "daily", daily: true, run: ingestSecCompanySize },
  sec_company_sic: { label: "SEC industry codes (SIC) for companies", cadence: "daily", daily: true, run: ingestSecCompanySic },
  // Financial-statement figures for tracked companies from the SEC XBRL companyfacts API (migration 0032; stored, not yet shown).
  sec_company_financials: { label: "SEC company financials (XBRL companyfacts; stored, not yet shown)", cadence: "daily", daily: true, run: ingestSecCompanyFinancials },
  sec_company_events: { label: "SEC 8-K events and item codes (stored, not yet shown)", cadence: "daily", daily: true, run: ingestSecCompanyEvents },
  // Pay Versus Performance executive-pay facts from the SEC XBRL frames API (migration 0039; stored, not yet shown).
  sec_exec_pay: { label: "SEC executive pay (Pay Versus Performance, XBRL frames; stored, not yet shown)", cadence: "daily", daily: true, run: ingestSecExecPay },
  // The same four pay figures read from each tracked company's own proxy statement, which also has the ones filed per person (migration 0042; stored, not yet shown).
  sec_proxy_pay: { label: "SEC executive pay from proxy statements (DEF 14A XBRL; stored, not yet shown)", cadence: "daily", daily: true, run: ingestSecProxyPay },
  // The SEC's list of which filer owns each ticker; ends with repair_ticker_owners() (migration 0031).
  sec_company_tickers: { label: "SEC ticker owners (which filer each ticker belongs to)", cadence: "daily", daily: true, run: ingestSecCompanyTickers },
  fec_schedule_a_history: { label: "FEC Schedule A history pass (back to 2025-10-01, capped per committee)", cadence: "on_demand", daily: false, run: ingestFecScheduleAHistory },
  sec_form4: { label: "SEC EDGAR Form 3/4/5 (ticker-scoped)", cadence: "daily", daily: true, run: () => ingestSecForm4() },
  sec_form4_bulk: { label: "SEC Insider Transactions Data Sets, market-wide Form 4 (kept off the site)", cadence: "on_demand", daily: false, run: ingestSecForm4Bulk },
  sec_13f_holdings: { label: "SEC Form 13F Data Sets, institutional holdings of tracked companies (stored, not shown)", cadence: "on_demand", daily: false, run: ingestSec13fHoldings },
  sec_form4_index: { label: "SEC EDGAR daily index, market-wide Form 4 (kept off the site)", cadence: "daily", daily: true, run: ingestSecForm4Index },
  // Form 144 notices of proposed sales, every issuer. Stored in form144_notices; no page reads it yet.
  sec_form144: { label: "SEC Form 144 notices of proposed sales (daily index; stored, not yet shown)", cadence: "daily", daily: true, run: ingestSecForm144 },
  // Schedules 13D and 13G (holders of more than 5%), every issuer. Stored in schedule13_filings; no page reads it yet.
  sec_schedule13: { label: "SEC Schedules 13D and 13G, holders of more than 5% (daily index; stored, not yet shown)", cadence: "daily", daily: true, run: ingestSecSchedule13 },
  sec_form4_current: { label: "SEC EDGAR latest filings feed, Form 4 (intraday.yml)", cadence: "hourly", daily: false, run: ingestSecForm4Current },
  sec_form4_history: { label: "SEC EDGAR Form 4 history pass (back to 2025-10-01)", cadence: "on_demand", daily: false, run: ingestSecForm4History },
  // Reads stored Form 4 filings again for their footnote ids (payload only, no transaction rows). Re-run until stats.remaining is 0.
  sec_form4_notes: { label: "SEC Form 4 footnotes per row, re-read of stored filings", cadence: "on_demand", daily: false, run: ingestSecForm4Notes },
  twelvedata_eod: { label: "Twelve Data EOD Prices", cadence: "daily", daily: true, run: ingestTwelvedataEod },
  prices_daily: { label: "Daily prices, splits, dividends and earnings dates (no provider chosen: skips)", cadence: "on_demand", daily: false, run: ingestPricesDaily },
  // Builds email digests into alert_outbox and sends nothing; a skip while the database switch
  // (app_settings alerts_enabled) is off, so it can ride with the daily batch.
  alerts_digest: { label: "Email digests for watchlists (builds the outbox, sends nothing)", cadence: "daily", daily: true, run: runAlertsDigest },
  alerts_morning: { label: "Morning email (builds the outbox, sends nothing)", cadence: "on_demand", daily: false, run: runAlertsMorning },
  alerts_send: { label: "Send the email outbox (test addresses only by default)", cadence: "on_demand", daily: false, run: runAlertsSend },
  x_daily: { label: "Daily X thread of notable filings", cadence: "daily", daily: false, run: runXDaily },
  archive_backfill: { label: "Raw-filing archive backfill (unstored rows)", cadence: "on_demand", daily: false, run: runArchiveBackfill },
  citation_count: { label: "AI answer-engine citation count", cadence: "monthly", daily: false, run: ingestCitationCount },
  search_console_weekly: { label: "Search Console weekly export", cadence: "weekly", daily: false, run: ingestSearchConsoleWeekly },
};

const ABANDONED_AFTER_HOURS = 2;
const ABANDONED_ERROR = "abandoned: the job timed out or was cancelled before this run finished";

async function runSource(code: string): Promise<void> {
  const entry = REGISTRY[code];
  if (!entry) {
    console.error(`✗ unknown source "${code}". Known: ${Object.keys(REGISTRY).join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const sql = getDb();

  // Register source + open a run row.
  const [src] = await sql`
    insert into sources (code, label, cadence)
    values (${code}, ${entry.label}, ${entry.cadence})
    on conflict (code) do update set label = excluded.label
    returning id
  `;
  // A job killed by the workflow timeout (or a cancelled run) never closes its row: it stays
  // "running" for ever, and the freshness check, which ignores running rows, cannot see that
  // the source failed (two sec_form4 runs on 2026-11-15, ten such rows in all). Close this
  // source's leftovers before opening a new row. No job runs longer than its 55-minute limit.
  try {
    const closed = await sql`
      update ingest_runs
         set status = 'failed', finished_at = now(),
             error = ${ABANDONED_ERROR}
       where source_id = ${src!.id} and status = 'running'
         and started_at < now() - make_interval(hours => ${ABANDONED_AFTER_HOURS})
      returning id`;
    if (closed.length > 0) console.warn(`⚠ ${code}: closed ${closed.length} earlier run(s) that never finished (job timed out or was cancelled)`);
  } catch (err) {
    console.warn(`⚠ ${code}: could not close unfinished runs: ${err instanceof Error ? err.message : String(err)}`);
  }
  const [run] = await sql`
    insert into ingest_runs (source_id, status) values (${src!.id}, 'running')
    returning id
  `;

  try {
    const result = await entry.run();
    await sql`
      update ingest_runs
        set finished_at = now(), status = ${result.status},
            rows_seen = ${result.rowsSeen}, rows_changed = ${result.rowsChanged},
            error = ${result.error ?? null},
            stats = ${result.stats ? sql.json(result.stats as never) : null}
        where id = ${run!.id}
    `;
    if (result.status === "failed") {
      // A job that reports failure without throwing (e.g. congress_roster on a fetch error)
      // must still fail the process, or the workflow shows green on a dead source.
      console.error(`✗ ${code} failed: ${result.error ?? "status failed"}`);
      process.exitCode = 1;
    } else {
      console.log(`✓ ${code}: ${result.rowsSeen} seen, ${result.rowsChanged} written (${result.status})`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // The circuit breaker carries partial stats — persist them so the failed run
    // is diagnosable from the DB alone (ingest_runs is the diagnostic of record).
    const stats = err instanceof SystemicFailureError ? err.stats : null;
    await sql`
      update ingest_runs
        set finished_at = now(), status = 'failed', error = ${message},
            stats = ${stats ? sql.json(stats as never) : null}
        where id = ${run!.id}
    `;
    console.error(`✗ ${code} failed:`, message);
    process.exitCode = 1;
  }
}

const requested = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const toRun = requested.length > 0
  ? requested
  : Object.entries(REGISTRY).filter(([, e]) => e.daily).map(([code]) => code);

// --skip-done-since=<ISO time> (ingest.yml's retry job, 2026-10-12): skip a source that already
// finished (success or partial) in a run that started at or after that time — i.e. earlier in
// the same workflow run. A source whose job timed out is left "running" or "failed", so the
// retry repeats exactly the unfinished sources instead of the whole daily batch.
const skipArg = process.argv.find((a) => a.startsWith("--skip-done-since="));
const skipSince = skipArg ? new Date(skipArg.slice("--skip-done-since=".length)) : null;
if (skipArg && (!skipSince || Number.isNaN(skipSince.getTime()))) {
  console.error(`✗ bad --skip-done-since value: ${skipArg}`);
  process.exit(2);
}
let done = new Set<string>();
if (skipSince) {
  const rows = await getDb()<{ code: string }[]>`
    select distinct s.code from ingest_runs r join sources s on s.id = r.source_id
     where r.started_at >= ${skipSince} and r.status in ('success', 'partial')`;
  done = new Set(rows.map((r) => r.code));
}

for (const code of toRun) {
  if (done.has(code)) { console.log(`↷ ${code}: already finished in this run (since ${skipSince!.toISOString()}) — skipped`); continue; }
  await runSource(code);
}

// Publish on autopilot (migration 0009): filings from a source whose sample Peter has
// approved (`publish_gates`) go public as soon as they are ingested, on the same bar the
// approve script uses (auto_approved/approved, confidence >= 0.9). Sources without a gate
// row and low-confidence rows are left for review. Never fails the run.
try {
  const [row] = await getDb()<{ n: number }[]>`select publish_approved_filings() as n`;
  if ((row?.n ?? 0) > 0) console.log(`✓ publish: ${row!.n} filing(s) from approved sources set public`);
} catch (err) {
  console.error("⚠ publish step skipped:", err instanceof Error ? err.message : String(err));
}
// Ticker owners (migration 0031): the Form 4 write path points a security at the company of the
// last filing that named its ticker, and gives a fund with no trading symbol its sponsor's
// ticker. After every run, put back what the SEC's ticker list says. Cheap; never fails the run.
try {
  const [row] = await getDb()<{ r: unknown }[]>`select repair_ticker_owners() as r`;
  const r = readRepair(row?.r);
  if (r.securities_moved || r.tickers_cleared) {
    console.log(`✓ ticker owners: ${r.securities_moved} securities moved to the company the SEC lists${r.moved.length ? ` (${r.moved.join(", ")})` : ""}, ` +
      `${r.tickers_cleared} borrowed main tickers cleared${r.cleared.length ? ` (${r.cleared.join(", ")})` : ""}`);
  }
  if (r.skipped.length) console.error(`⚠ ticker owners: ${r.skipped.join("; ")}`);
} catch (err) {
  console.error("⚠ ticker-owner step skipped:", err instanceof Error ? err.message : String(err));
}
await closeDb();
