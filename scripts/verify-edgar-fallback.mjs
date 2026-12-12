// End-to-end check of the EDGAR full-index fallback for sec_form4_index, against a fake EDGAR
// (scripts/fake-edgar-index.mjs) and a THROWAWAY local database. No live SEC calls.
//
//   DATABASE_URL=postgres://…@127.0.0.1/<db with all migrations + scripts/seed-local.sql> \
//     node scripts/verify-edgar-fallback.mjs
//
// The database is copied once per scenario (createdb -T), so it must be a local one this script
// may clone: it refuses any host other than 127.0.0.1 / localhost. Needs `createdb`/`dropdb`.
//
// Scenarios (fake days 2026-10-01 Thu, 10-02 Fri, 10-05 Mon):
//   1 full      daily listing has 10-01 only; 10-02 and 10-05 answer 403; the full index has
//               all three -> every filing stored, day_sources daily/full/full, index_used daily+full;
//               the daily file of 10-01 lacks one filing the full index has -> cross-check stores it
//   2 recheck   next night a late line appears for 10-05 in the full index -> stored once;
//               a third run stores nothing more
//   3 pending   neither index has 10-02 / 10-05, today 10-06 -> pending, success, nothing stored
//               for those days, the resume point stays at 10-01
//   4 error     same, today 10-09 (10-02 and 10-05 past the 3-day grace) -> failed with the missing-days
//               error; the submissions-API backup stores NVIDIA's (tracked) Form 4 of 10-02
//   5 holiday   10-12 (Columbus Day) in neither index, today 10-16 -> holiday, no error
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";

const base = process.env.DATABASE_URL;
if (!base) { console.error("DATABASE_URL not set"); process.exit(2); }
const u = new URL(base);
if (!["127.0.0.1", "localhost"].includes(u.hostname)) { console.error("refusing: not a local database"); process.exit(2); }
const template = u.pathname.slice(1);
const PORT = 4391;
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) failures++; };
const pgEnv = { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGUSER: decodeURIComponent(u.username), PGHOST: u.hostname, PGPORT: u.port || "5432" };

function cloneDb(name) {
  try { execFileSync("dropdb", ["--if-exists", name], { env: pgEnv }); } catch { /* none */ }
  execFileSync("createdb", ["-T", template, name], { env: pgEnv });
  const v = new URL(base); v.pathname = `/${name}`; return v.toString();
}

async function withFake(env, fn) {
  const p = spawn(process.execPath, ["scripts/fake-edgar-index.mjs", String(PORT)], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((r) => p.stdout.once("data", r));
  try { return await fn(); } finally { p.kill(); await sleep(100); }
}

function runIngest(db, today, extra = {}) {
  const env = {
    ...process.env, DATABASE_URL: db, SEC_EDGAR_BASE: `http://127.0.0.1:${PORT}`, SEC_DATA_BASE: `http://127.0.0.1:${PORT}`,
    SEC_INDEX_SINCE: "2026-10-01", SEC_INDEX_TODAY: today, SEC_INDEX_RETRIES: "0", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", ...extra,
  };
  try {
    return execFileSync("npx", ["tsx", "ingest/src/index.ts", "sec_form4_index"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) { return String(e.stdout ?? "") + String(e.stderr ?? ""); }
}

async function lastRun(db) {
  const sql = postgres(db, { max: 1 });
  try {
    const [r] = await sql`select r.status::text, r.error, r.stats from ingest_runs r join sources s on s.id = r.source_id where s.code = 'sec_form4_index' order by r.id desc limit 1`;
    const stored = await sql`select external_id from filings where source = 'sec_form4' and external_id like '0009900001-26-%' or external_id like '0001045810-26-%' order by 1`;
    return { ...r, stored: stored.map((x) => x.external_id) };
  } finally { await sql.end(); }
}

// 1 + 2: full-index fallback, then the next-night recheck.
{
  const db = cloneDb(`${template}_e2e_full`);
  await withFake({ FAKE_DAILY: "20261001", FAKE_FULL: "1", FAKE_DAILY_MISSING: "0009900001-26-000003" }, async () => { runIngest(db, "2026-10-06"); });
  let r = await lastRun(db);
  console.log("— 1 full:", r.status, JSON.stringify(r.stats.day_sources), "through", r.stats.through);
  check(r.status === "success", "run succeeds");
  check(r.stats.day_sources["2026-10-01"] === "daily" && r.stats.day_sources["2026-10-02"] === "full" && r.stats.day_sources["2026-10-05"] === "full", "10-01 from the daily index, 10-02 and 10-05 from the full index");
  check(r.stats.index_used === "daily+full", "index_used recorded");
  check(r.stats.through === "2026-10-05", "resume point 10-05");
  check(["0009900001-26-000004", "0009900001-26-000005", "0009900001-26-000007", "0009900001-26-000009"].every((a) => r.stored.includes(a)), "the full-index days' filings are stored");
  check(!r.stored.includes("0009900001-26-000012"), "the late filing is not there yet");
  check(r.stored.includes("0009900001-26-000003") && r.stats.per_day?.["2026-10-01"]?.crosscheck_added === 1,
    "cross-check: a filing the daily file of 10-01 left out is taken from the full index");
  check(r.stats.per_day?.["2026-10-05"]?.full_4 === 6 && r.stats.per_day?.["2026-10-05"]?.full_4a === 1, "Form 4 and 4/A lines counted for a full-index day");

  await withFake({ FAKE_DAILY: "20261001", FAKE_FULL: "1", FAKE_LATE: "1" }, async () => { runIngest(db, "2026-10-07"); });
  r = await lastRun(db);
  console.log("— 2 recheck:", r.status, "recheck_days", JSON.stringify(r.stats.recheck_days), "added", r.stats.recheck_added);
  check(r.stats.recheck_days.includes("2026-10-05"), "10-05 is re-read the next night");
  check(r.stored.includes("0009900001-26-000012") && r.stats.recheck_added === 1, "the late line is stored, once");
  // Transaction rows are written only together with a new filing row (unique source + accession),
  // so "accession + row number" cannot repeat; the counts must not move on a third run.
  const txns = async () => {
    const sql = postgres(db, { max: 1 });
    try {
      const [t] = await sql`select count(*)::int as n from transactions t join filings f on f.id = t.filing_id where f.external_id like '0009900001-26-%'`;
      const [dup] = await sql`select count(*)::int as n from (select external_id from filings where source = 'sec_form4' group by external_id having count(*) > 1) x`;
      return { rows: t.n, dupFilings: dup.n };
    } finally { await sql.end(); }
  };
  const before = await txns();
  await withFake({ FAKE_DAILY: "20261001", FAKE_FULL: "1", FAKE_LATE: "1" }, async () => { runIngest(db, "2026-10-08"); });
  r = await lastRun(db);
  const after = await txns();
  check(r.stats.recheck_added === 0 && r.stats.filings_inserted === 0, "a third run stores nothing more");
  check(after.dupFilings === 0, "no duplicate filings (accession)");
  check(after.rows === before.rows && after.rows > 0, `transaction rows unchanged by the third run (${after.rows})`);
}

// 3 pending, 4 error + submissions backup.
{
  const db = cloneDb(`${template}_e2e_missing`);
  await withFake({ FAKE_DAILY: "20261001" }, async () => { runIngest(db, "2026-10-06"); });
  let r = await lastRun(db);
  console.log("— 3 pending:", r.status, JSON.stringify(r.stats.day_sources), "through", r.stats.through);
  check(r.status === "success" && !r.error, "pending days do not fail the run");
  check(JSON.stringify(r.stats.pending_days) === JSON.stringify(["2026-10-02", "2026-10-05", "2026-10-06"]), "10-02, 10-05 and today are pending");
  check(r.stats.through === "2026-10-01", "the resume point does not pass a pending day");
  check(!r.stored.includes("0009900001-26-000004"), "nothing stored for a pending day");

  await withFake({ FAKE_DAILY: "20261001" }, async () => { runIngest(db, "2026-10-09"); });
  r = await lastRun(db);
  console.log("— 4 error:", r.status, (r.error ?? "").slice(0, 140));
  check(r.status === "failed" && /missing from both EDGAR indexes/.test(r.error ?? ""), "beyond the grace the run fails, naming the days");
  // 10-02 is 5 business days old, 10-05 four: both past the 3-day grace. 10-06 (3 days) still pending.
  check(JSON.stringify(r.stats.error_days) === JSON.stringify(["2026-10-02", "2026-10-05"]) && r.stats.pending_days.includes("2026-10-06"), "10-02 and 10-05 are errors, 10-06 still pending");
  check(r.stored.includes("0009900001-26-000005") && r.stats.backup_inserted === 1, "the submissions API backup stores the tracked company's Form 4 of 10-02");
  check(!r.stored.includes("0009900001-26-000004"), "a market-only company's filing waits for an index");
}

// 5 holiday.
{
  const db = cloneDb(`${template}_e2e_holiday`);
  await withFake({ FAKE_FULL: "1" }, async () => { runIngest(db, "2026-10-16"); });
  const r = await lastRun(db);
  console.log("— 5 holiday:", r.status, JSON.stringify(r.stats.holiday_days), "through", r.stats.through);
  check(r.stats.day_sources["2026-10-12"] === "holiday", "Columbus Day is a holiday");
  check(!r.stats.error_days.includes("2026-10-12"), "the holiday is not an error");
  // 10-06 … 10-15 (not in the fake) are errors or pending; the point is the holiday is neither.
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
