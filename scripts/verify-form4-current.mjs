// End-to-end check of sec_form4_current: a scratch copy of the local database, the fake feed
// (scripts/fake-edgar-current.mjs) and the real ingest runner. Needs the local Postgres.
//
//   node scripts/verify-form4-current.mjs
import assert from "node:assert/strict";
import { execFileSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import postgres from "postgres";
import { startFake, ACC } from "./fake-edgar-current.mjs";

const PG = ["-h", "127.0.0.1", "-p", "5433", "-U", "postgres"];
const DB = "stm_intraday";
execFileSync("dropdb", [...PG, "--if-exists", DB]);
execFileSync("createdb", [...PG, "-T", "stm", DB]);
const url = `postgres://postgres@127.0.0.1:5433/${DB}`;
const sql = postgres(url, { max: 1 });

const run = async (fake) => {
  const port = fake.server.address().port;
  const env = { ...process.env, DATABASE_URL: url, SEC_EDGAR_BASE: `http://127.0.0.1:${port}`, SEC_CURRENT_RETRIES: "0", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "" };
  let code = 0, out = "";
  try { const r = await promisify(execFile)("npx", ["tsx", "ingest/src/index.ts", "sec_form4_current"], { env }); out = r.stdout + r.stderr; }
  catch (e) { code = e.code; out = e.stdout + e.stderr; }
  const [row] = await sql`select r.status::text as status, r.error, r.stats from ingest_runs r join sources s on s.id = r.source_id where s.code = 'sec_form4_current' order by r.id desc limit 1`;
  return { code, out, ...row };
};
const totals = async () => (await sql`select (select count(*) from filings)::int as filings, (select count(*) from transactions)::int as txns`)[0];
const payloadOf = async (acc) => (await sql`select payload, scope, source_url, (filed_at at time zone 'UTC')::date::text as filed from filings where source = 'sec_form4' and external_id = ${acc}`)[0];

const ok = await startFake(0, "ok");
const shape = await startFake(0, "noshape");
const down = await startFake(0, "down");
try {
  const before = await totals();
  const old = await payloadOf(ACC.stored);
  assert.ok(old, "the seed stores the daily source's filing");
  assert.equal(old.payload.acceptedAt, undefined);

  const first = await run(ok);
  assert.equal(first.code, 0, first.out);
  assert.equal(first.status, "success");
  assert.match(first.out, /new filings stored: 2\b/);
  const s = first.stats;
  assert.deepEqual([s.filings_inserted, s.filings_tracked, s.filings_market, s.amendments_skipped, s.filings_not_yet_served, s.filings_skipped_existing], [2, 1, 1, 1, 1, 1]);
  const after = await totals();
  assert.deepEqual([after.filings - before.filings, after.txns - before.txns], [2, 2]);
  const nv = await payloadOf(ACC.nvda);
  assert.equal(nv.scope, "tracked");
  assert.equal(nv.filed, "2026-12-31");
  assert.equal(nv.payload.acceptedAt, "2026-12-31T21:05:09.000Z");
  assert.ok(nv.source_url.endsWith(`/${ACC.nvda}-index.htm`));
  const now = await payloadOf(ACC.stored);
  const { acceptedAt, ...rest } = now.payload;
  assert.equal(acceptedAt, "2026-12-31T21:05:09.000Z");
  assert.deepEqual(rest, old.payload, "nothing else in the stored filing changes");
  assert.equal(now.source_url, old.source_url);

  const second = await run(ok);
  assert.equal(second.code, 0, second.out);
  assert.match(second.out, /new filings stored: 0\b/);
  assert.deepEqual(await totals(), after);
  assert.equal(second.stats.accepted_labeled, 0);

  const noshape = await run(shape);
  assert.equal(noshape.status, "failed");
  assert.notEqual(noshape.code, 0);
  assert.ok(noshape.stats.sample.includes("headline"));

  const dead = await run(down);
  assert.equal(dead.status, "failed");
  assert.equal(dead.stats.requests, 5);
  assert.match(dead.error, /not answering/);
  assert.deepEqual(await totals(), after);
  console.log("✓ form4 current: first run stores 2, second stores 0, stored filing only gains acceptedAt, noshape and down fail");
} finally {
  for (const f of [ok, shape, down]) f.server.close();
  await sql.end();
  execFileSync("dropdb", [...PG, "--if-exists", "--force", DB]);
}
