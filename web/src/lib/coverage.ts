// What the database holds against what the sources publish — built on every deploy and served
// at /data/coverage.json, with a summary on /methodology/#coverage.
//
// Added 2026-10-06 after a run of display bugs (a $68T bar, joint filings counted seven times,
// a 30-day Congress view showing six members) made it clear nobody, including the site, could
// see at a glance how complete each data set was. Counts only: no names, no error text, no
// run-log strings (only numeric stats are copied from ingest_runs).
import { flagshipSql } from "./flagship";
import { emptyStored, emptyStoredNotShown, storedLog, storedProblems, type StoredNotShown, type StoredSource } from "./coverage-stored";

export interface FilingMonth {
  source: string; month: string; filings: number; published: number; pendingReview: number; needsOcr: number;
  paper: number; withRows: number; withTickerRows: number;
}
export interface TxnMonth { source: string; month: string; rows: number; publishedRows: number; withTicker: number; buy: number; sell: number; other: number; derivative: number }
export interface RunRow { source: string; startedAt: string; finishedAt: string | null; status: string; rowsSeen: number | null; rowsChanged: number | null; stats: Record<string, number> }
export interface Coverage {
  builtAt: string; connected: boolean;
  filings: FilingMonth[]; txns: TxnMonth[]; runs: RunRow[];
  tables: Record<string, { month: string; rows: number }[]>;
  totals: Record<string, number>;
  quality: Record<string, number>;
  /** Largest tables: total size on disk (with indexes and TOAST) and estimated rows. */
  tableSizes: { table: string; mb: number; rows: number }[];
  /** Megabytes of stored filing payload (the parsed filing kept as JSON) per source. */
  payloadMb: Record<string, number>;
  /** Rows with no ticker, by source and asset type — bonds and funds are expected, "stock" is a miss. */
  noTicker: { source: string; assetType: string; rows: number }[];
  /** Market-wide Form 4 filings loaded but kept off the site (stage 1). Counts only. */
  /** historyFilings / historyTransactions: older filings kept for testing (scope 'history'), present only once some are stored. */
  marketScope: { filings: number; transactions: number; historyFilings?: number; historyTransactions?: number };
  /** Filing types the database collects and no page shows yet (lib/coverage-stored.ts). Counts and dates only. */
  storedNotShown: StoredNotShown;
  errors: string[];
}

let memo: Promise<Coverage> | null = null;
export function getCoverage(): Promise<Coverage> { return (memo ??= load()); }

const numericStats = (stats: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (stats && typeof stats === "object") for (const [k, v] of Object.entries(stats as Record<string, unknown>)) if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  return out;
};

async function load(): Promise<Coverage> {
  const c: Coverage = { builtAt: new Date().toISOString(), connected: false, filings: [], txns: [], runs: [], tables: {}, totals: {}, quality: {}, tableSizes: [], payloadMb: {}, noTicker: [], marketScope: { filings: 0, transactions: 0 }, storedNotShown: emptyStoredNotShown(), errors: [] };
  const sql = flagshipSql();
  if (!sql) return c;
  c.connected = true;
  const step = async (name: string, fn: () => Promise<void>) => { try { await fn(); } catch (e) { c.errors.push(name); console.warn(`[coverage] ${name} failed: ${e instanceof Error ? e.message : String(e)}`); } };

  await step("filings", async () => {
    c.filings = (await sql<FilingMonth[]>`
      select f.source::text as source, coalesce(to_char(f.filed_at, 'YYYY-MM'), 'none') as month,
             count(*)::int as filings,
             count(*) filter (where f.is_published)::int as published,
             count(*) filter (where f.review::text = 'pending')::int as "pendingReview",
             count(*) filter (where f.payload->>'needs_ocr' = 'true')::int as "needsOcr",
             count(*) filter (where f.source::text = 'house_ptr' and left(f.external_id, 1) in ('8', '9'))::int as paper,
             count(*) filter (where exists (select 1 from transactions t where t.filing_id = f.id))::int as "withRows",
             count(*) filter (where exists (select 1 from transactions t where t.filing_id = f.id and t.security_id is not null))::int as "withTickerRows"
        from site_filings f group by 1, 2 order by 1, 2`).map((r) => ({ ...r }));
  });
  await step("txns", async () => {
    c.txns = (await sql<TxnMonth[]>`
      select f.source::text as source, coalesce(to_char(coalesce(t.disclosed_at, f.filed_at::date), 'YYYY-MM'), 'none') as month,
             count(*)::int as rows,
             count(*) filter (where f.is_published)::int as "publishedRows",
             count(*) filter (where t.security_id is not null)::int as "withTicker",
             count(*) filter (where t.side::text = 'buy')::int as buy,
             count(*) filter (where t.side::text = 'sell')::int as sell,
             count(*) filter (where t.side::text not in ('buy', 'sell'))::int as other,
             count(*) filter (where t.is_derivative)::int as derivative
        from transactions t join site_filings f on f.id = t.filing_id group by 1, 2 order by 1, 2`).map((r) => ({ ...r }));
  });
  await step("runs", async () => {
    const rows = await sql<{ source: string; started_at: string; finished_at: string | null; status: string; rows_seen: number | null; rows_changed: number | null; stats: unknown }[]>`
      select source, started_at, finished_at, status, rows_seen, rows_changed, stats from (
        select s.code as source, r.started_at::text as started_at, r.finished_at::text as finished_at, r.status::text as status,
               r.rows_seen, r.rows_changed, r.stats, row_number() over (partition by s.code order by r.started_at desc) as n
          from ingest_runs r join sources s on s.id = r.source_id) x
       where n <= 6 order by source, started_at desc`;
    c.runs = rows.map((r) => ({ source: r.source, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, rowsSeen: r.rows_seen, rowsChanged: r.rows_changed, stats: numericStats(r.stats) }));
  });
  const byMonth = async (name: string, q: Promise<{ month: string; rows: number }[]>) => step(name, async () => { c.tables[name] = (await q).map((r) => ({ ...r })); });
  await byMonth("lobbying", sql<{ month: string; rows: number }[]>`select period_year || '-Q' || period_quarter as month, count(*)::int as rows from lobbying group by 1 order by 1`);
  await byMonth("contracts", sql<{ month: string; rows: number }[]>`select coalesce(to_char(action_date, 'YYYY-MM'), 'none') as month, count(*)::int as rows from contracts group by 1 order by 1`);
  await byMonth("donations", sql<{ month: string; rows: number }[]>`select coalesce(to_char(donated_at, 'YYYY-MM'), 'none') as month, count(*)::int as rows from donations group by 1 order by 1`);
  await step("totals", async () => {
    const [t] = await sql<Record<string, number>[]>`
      select (select count(*) from site_people)::int as people,
             (select count(distinct person_id) from person_roles where role_kind::text = 'congress')::int as "congressPeople",
             (select count(distinct person_id) from person_roles where role_kind::text = 'congress' and chamber::text = 'senate')::int as "senators",
             (select count(distinct f.filer_person_id) from site_filings f where f.source::text = 'house_ptr')::int as "houseFilers",
             (select count(distinct f.filer_person_id) from site_filings f where f.source::text = 'house_ptr' and f.is_published)::int as "houseFilersPublished",
             (select count(distinct f.filer_person_id) from site_filings f where f.source::text = 'senate_ptr')::int as "senateFilers",
             (select count(*) from securities s where not exists (select 1 from companies c where c.id = s.company_id and not c.tracked))::int as securities,
             (select count(*) from committees)::int as committees,
             (select count(*) from committees where donations_history_floor is not null)::int as "committeesWithHistory",
             (select count(*) from review_queue where status::text = 'pending')::int as "reviewQueuePending",
             (select (pg_database_size(current_database()) / 1048576)::int) as "databaseMb"`;
    c.totals = { ...t };
  });
  await step("quality", async () => {
    const [q] = await sql<Record<string, number>[]>`
      select count(*) filter (where t.txn_date > current_date)::int as "tradeDateInFuture",
             count(*) filter (where t.txn_date > coalesce(t.disclosed_at, f.filed_at::date))::int as "tradeDateAfterFiling",
             count(*) filter (where t.txn_date is null)::int as "noTradeDate",
             count(*) filter (where f.source::text = 'sec_form4' and t.shares is not null and t.price is not null and t.shares * t.price > 1e12)::int as "form4ValueOverTrillion",
             count(*) filter (where t.security_id is null)::int as "noTicker",
             count(*) filter (where t.person_id is null)::int as "noPerson"
        from transactions t join site_filings f on f.id = t.filing_id`;
    c.quality = { ...q };
  });
  await step("tableSizes", async () => {
    c.tableSizes = (await sql<{ table: string; mb: number; rows: number }[]>`
      select c.relname::text as "table", round(pg_total_relation_size(c.oid) / 1048576.0, 1)::float8 as mb, greatest(c.reltuples, 0)::bigint::int as rows
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc limit 16`).map((r) => ({ ...r }));
  });
  await step("payloadMb", async () => {
    const rows = await sql<{ source: string; mb: number }[]>`select source::text as source, round(sum(pg_column_size(payload)) / 1048576.0, 1)::float8 as mb from site_filings group by 1`;
    for (const r of rows) c.payloadMb[r.source] = r.mb;
  });
  await step("noTicker", async () => {
    c.noTicker = (await sql<{ source: string; assetType: string; rows: number }[]>`
      select f.source::text as source, coalesce(t.asset_type, 'unknown') as "assetType", count(*)::int as rows
        from transactions t join site_filings f on f.id = t.filing_id where t.security_id is null group by 1, 2 order by 1, 3 desc`).map((r) => ({ ...r }));
  });
  await step("marketScope", async () => {
    const [m] = await sql<{ filings: number; transactions: number }[]>`
      select (select count(*) from filings where source::text = 'sec_form4' and scope = 'market')::int as filings,
             (select count(*) from transactions t join filings f on f.id = t.filing_id where f.source::text = 'sec_form4' and f.scope = 'market')::int as transactions`;
    c.marketScope = { filings: m.filings, transactions: m.transactions };
    // History filings are shown nowhere and counted in no other figure here: their own line.
    // Two counts that never read a history row itself (the table is over a gigabyte of them): the
    // filings from the (source, scope) index, the transactions as "every row whose filing is not in
    // the index of filings a page can show" (filings_live_idx, migration 0052).
    const [h] = await sql<{ filings: number; transactions: number }[]>`
      select (select count(*) from filings where source = 'sec_form4' and scope = 'history')::int as filings,
             (select count(*) from transactions t
               where not exists (select 1 from filings f where f.id = t.filing_id and f.scope <> 'history'))::int as transactions`;
    if (h.filings > 0) Object.assign(c.marketScope, { historyFilings: h.filings, historyTransactions: h.transactions });
  });
  // Form 144 notices and Schedules 13D/13G: stored by their own daily jobs. Each table is read
  // on its own, so one missing table (a database from before its migration) leaves the other's
  // counts in place. Each table's totals, months and kinds come from ONE statement, so they are
  // one snapshot: read as three queries they disagreed whenever a data job was loading the table
  // during the build, the sums check below failed, and the source dropped out of the report.
  type Head = { rows: number; amendments: number; issuers: number; trackedRows: number; firstFiled: string | null; lastFiled: string | null };
  type Snapshot = { head: Head | null; months: { month: string; rows: number }[] | null; kinds: { kind: string; rows: number }[] | null };
  const stored = async (name: "form144" | "schedule13", read: () => Promise<Snapshot[]>) =>
    step(`storedNotShown.${name}`, async () => {
      const [snap] = await read();
      const s: StoredSource = { ...emptyStored(), ...(snap?.head ?? {}), months: (snap?.months ?? []).map((r) => ({ ...r })), kinds: Object.fromEntries((snap?.kinds ?? []).map((r) => [r.kind, r.rows])) };
      const problems = storedProblems(name, s);
      if (problems.length) throw new Error(problems.join("; "));
      c.storedNotShown[name] = s;
    });
  await stored("form144", () => sql<Snapshot[]>`
    with t as (select n.form_type, n.filed_at, n.issuer_cik, (n.form_type = '144/A') as amended,
                      exists (select 1 from companies c where c.cik = n.issuer_cik and c.tracked) as tracked
                 from form144_notices n)
    select (select row_to_json(h) from (select count(*)::int as rows, count(*) filter (where amended)::int as amendments, count(distinct issuer_cik)::int as issuers,
                                               count(*) filter (where tracked)::int as "trackedRows", min(filed_at)::text as "firstFiled", max(filed_at)::text as "lastFiled" from t) h) as head,
           (select json_agg(m order by m.month) from (select to_char(filed_at, 'YYYY-MM') as month, count(*)::int as rows from t group by 1) m) as months,
           (select json_agg(k order by k.kind) from (select form_type as kind, count(*)::int as rows from t group by 1) k) as kinds`);
  await stored("schedule13", () => sql<Snapshot[]>`
    with t as (select n.schedule, n.filed_at, n.issuer_cik, n.is_amendment as amended,
                      exists (select 1 from companies c where c.cik = n.issuer_cik and c.tracked) as tracked
                 from schedule13_filings n)
    select (select row_to_json(h) from (select count(*)::int as rows, count(*) filter (where amended)::int as amendments, count(distinct issuer_cik)::int as issuers,
                                               count(*) filter (where tracked)::int as "trackedRows", min(filed_at)::text as "firstFiled", max(filed_at)::text as "lastFiled" from t) h) as head,
           (select json_agg(m order by m.month) from (select to_char(filed_at, 'YYYY-MM') as month, count(*)::int as rows from t group by 1) m) as months,
           (select json_agg(k order by k.kind) from (select schedule as kind, count(*)::int as rows from t group by 1) k) as kinds`);
  console.log(`[web] ${storedLog(c.storedNotShown, c.builtAt)}`);
  return c;
}

/** Month rows for one filing source, newest first. */
export function filingMonths(c: Coverage, source: string, months = 13): FilingMonth[] {
  return c.filings.filter((f) => f.source === source && f.month !== "none").sort((a, b) => b.month.localeCompare(a.month)).slice(0, months);
}
/** The newest numeric stat of that name from a source's recent runs (e.g. index_ptrs_2026). */
export function latestStat(c: Coverage, source: string, key: string): number | null {
  for (const r of c.runs) if (r.source === source && typeof r.stats[key] === "number") return r.stats[key]!;
  return null;
}
