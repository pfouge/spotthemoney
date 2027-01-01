// The price job against the local database, inside a transaction that is always rolled back
// (migration 0047 is applied inside it too, so the database is left as it was). No network: the
// provider is the fake one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { fakeProvider, isLocalDatabase, loadProvider, type FakeFixture, type PriceProvider } from "../lib/priceprovider.js";
import { ingestPricesDaily, runPrices, safeMessage, PRICES_MAX_CONSECUTIVE_FAILURES } from "./prices_daily.js";

const DB = "postgres://postgres@127.0.0.1:5433/stm";

test("no provider named: none is loaded and the job reports a skip", async () => {
  assert.equal(loadProvider({}), null);
  assert.equal(loadProvider({ PRICE_PROVIDER: "" }), null);
  const before = process.env.PRICE_PROVIDER;
  delete process.env.PRICE_PROVIDER;
  const r = await ingestPricesDaily();
  if (before !== undefined) process.env.PRICE_PROVIDER = before;
  assert.equal(r.status, "success");
  assert.equal(r.rowsChanged, 0);
  assert.match(String(r.stats?.skipped), /no price provider/);
});

test("the fake provider runs only against a local database; unknown names are refused", () => {
  assert.equal(isLocalDatabase(DB), true);
  assert.equal(isLocalDatabase("postgres://u:p@db.example.com:5432/postgres"), false);
  assert.equal(isLocalDatabase(undefined), false);
  assert.throws(() => loadProvider({ PRICE_PROVIDER: "fake", DATABASE_URL: "postgres://u:p@db.example.com/x", PRICES_FAKE_FIXTURE: "x.json" }), /this machine/);
  assert.throws(() => loadProvider({ PRICE_PROVIDER: "fake", DATABASE_URL: DB }), /FIXTURE/);
  assert.throws(() => loadProvider({ PRICE_PROVIDER: "someone" }), /no adapter/);
});

test("keys are cut from failure messages", () => {
  assert.equal(safeMessage(new Error("GET https://x.test/a?apikey=SECRET failed")).includes("SECRET"), false);
  assert.equal(safeMessage(new Error("bad token=SECRET")).includes("SECRET"), false);
});

const ROLLBACK = new Error("rollback");
async function inRolledBack(fn: (tx: any) => Promise<void>): Promise<void> {
  const sql = postgres(DB, { max: 1, onnotice: () => {} });
  try {
    await sql.begin(async (tx) => {
      await tx`set local lock_timeout = '20s'`;
      await tx.unsafe(readFileSync(new URL("../../../db/migrations/0047_daily_prices.sql", import.meta.url), "utf8"));
      await fn(tx);
      throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  } finally {
    await sql.end();
  }
}

/** One company's security with a published open-market insider buy disclosed on 2026-12-01. */
async function seed(tx: any, ticker: string): Promise<number> {
  const [s] = await tx`insert into securities (ticker, name, type, is_active) values (${ticker}, ${ticker + " test"}, 'equity', true) returning id`;
  const [f] = await tx`insert into filings (source, external_id, filed_at, is_published) values ('sec_form4', ${"test-" + ticker}, '2026-12-01', true) returning id`;
  await tx`insert into transactions (filing_id, security_id, side, txn_code, is_derivative, txn_date, disclosed_at) values (${f.id}, ${s.id}, 'buy', 'P', false, '2026-11-28', '2026-12-01')`;
  return Number(s.id);
}

const FIXTURE: FakeFixture = {
  bars: [
    { symbol: "ZZPR", day: "2026-12-30", open: 10, high: 11, low: 9, close: 10.5, volume: 1000 },
    { symbol: "ZZPR", day: "2026-12-31", open: 10.5, high: 12, low: 10, close: 11, volume: 2000 },
    { symbol: "ZZPR", day: "2027-01-04", open: 11, high: 11, low: 11, close: 11, volume: 1 }, // "today"
    { symbol: "ZZPR", day: "2026-12-29", open: 1, high: 1, low: 1, close: null, volume: 1 },
  ],
  actions: [
    { symbol: "ZZPR", exDate: "2026-12-31", kind: "split", ratio: 2 },
    { symbol: "ZZPR", exDate: "2026-12-30", kind: "symbol_change", oldSymbol: "ZZPR", newSymbol: "ZZPS" },
    { symbol: "ZZPR", exDate: "2026-12-29", kind: "dividend", amount: null },
  ],
  facts: [{ symbol: "ZZPR", marketCap: 5_000_000, sharesOutstanding: 500_000, adsRatio: null, asOf: "2026-12-31" }],
  earnings: [{ symbol: "ZZPR", day: "2027-02-10", isEstimate: true, timeOfDay: "after close" }],
};
const NOW = new Date("2027-01-04T18:00:00Z");

test("loads rows once, drops today's bar and bad rows, and a second run changes nothing", async () => {
  await inRolledBack(async (tx) => {
    const id = await seed(tx, "ZZPR");
    const provider = fakeProvider(FIXTURE);
    const first = await runPrices(tx, provider, { now: NOW });
    assert.equal(first.status, "success");
    assert.equal(first.stats?.bars, 2);
    assert.equal(first.stats?.bars_dropped_today, 1);
    assert.equal(first.stats?.invalid_rows, 2);
    assert.equal(first.stats?.symbol_changes, 1);
    const days = await tx`select day::text as day, close::float8 as close, source from daily_prices where security_id = ${id} order by day`;
    assert.deepEqual([...days].map((d: any) => [d.day, d.close, d.source]), [["2026-12-30", 10.5, "fake"], ["2026-12-31", 11, "fake"]]);
    const [t] = await tx`select ticker::text as ticker from securities where id = ${id}`;
    assert.equal(t.ticker, "ZZPR"); // a symbol change re-points nothing
    const [n] = await tx`select (select count(*)::int from price_actions where security_id = ${id}) as actions,
      (select market_cap::float8 from security_facts where security_id = ${id}) as cap,
      (select count(*)::int from earnings_dates where security_id = ${id}) as earnings`;
    assert.deepEqual([n.actions, n.cap, n.earnings], [2, 5_000_000, 1]);

    const again = await runPrices(tx, provider, { now: NOW });
    assert.equal(again.stats?.bars, 0);
    assert.equal(again.stats?.actions, 0);
    assert.equal(again.stats?.facts, 0);
    const [m] = await tx`select count(*)::int as n from daily_prices where security_id = ${id}`;
    assert.equal(m.n, 2);
  });
});

test("no time left: partial with what remains", async () => {
  await inRolledBack(async (tx) => {
    await seed(tx, "ZZPR");
    const r = await runPrices(tx, fakeProvider(FIXTURE), { now: NOW, maxMinutes: 0 });
    assert.equal(r.status, "partial");
    assert.equal(r.stats?.remaining, r.stats?.symbols);
    assert.ok(Number(r.stats?.remaining) >= 1);
  });
});

test("five failed batches in a row end the run as failed", async () => {
  await inRolledBack(async (tx) => {
    for (let i = 0; i < PRICES_MAX_CONSECUTIVE_FAILURES + 1; i++) await seed(tx, `ZZF${i}`);
    const down: PriceProvider = { ...fakeProvider({}), batchSize: 1, dailyBars: async () => { throw new Error("service unavailable"); } };
    const r = await runPrices(tx, down, { now: NOW });
    assert.equal(r.status, "failed");
    assert.match(String(r.error), /5 batches in a row/);
    assert.equal(r.stats?.failed_batches, PRICES_MAX_CONSECUTIVE_FAILURES);
    assert.ok(Number(r.stats?.remaining) >= 1);
  });
});
