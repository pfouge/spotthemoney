// Proof of the strategy tester's SQL to signals to results path with made-up filings and prices
// (the site has no price data yet). Makes a scratch copy of the local database, brings it up to
// the newest migration, adds 2024 history filings for the seed's NVDA, PLTR and LMT and a price
// history for them and SPY, runs the build module, compares with hand-worked numbers, and drops
// the copy. Only ever the local database on 127.0.0.1:5433.
//   npx tsx scripts/verify-tester.mjs [postgres://postgres@127.0.0.1:5433/stm]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { addTradingDays, runTrades } from "../shared/src/index.ts";
import { buildTesterData } from "../web/src/lib/tester-build.ts";
import { candidatesFrom, DEFAULT_RULES } from "../web/src/lib/tester.ts";

const source = new URL(process.argv[2] ?? "postgres://postgres@127.0.0.1:5433/stm");
assert.equal(`${source.hostname}:${source.port}`, "127.0.0.1:5433", "only the local database");
const scratch = "stm_tester";
const pg = ["-h", "127.0.0.1", "-p", "5433", "-U", source.username || "postgres"];
const url = new URL(source); url.pathname = `/${scratch}`;

execFileSync("dropdb", [...pg, "--if-exists", scratch]);
execFileSync("createdb", [...pg, "-T", source.pathname.slice(1), scratch]);
let sql;
try {
  execFileSync("node", [new URL("../db/migrate.mjs", import.meta.url).pathname], { env: { ...process.env, DATABASE_URL: url.href }, stdio: "pipe" });
  sql = postgres(url.href, { max: 1, onnotice: () => {} });

  const sec = async (ticker) => (await sql`select id, company_id from securities where ticker = ${ticker} order by id limit 1`)[0];
  const [nvda, pltr, lmt, spy] = [await sec("NVDA"), await sec("PLTR"), await sec("LMT"), await sec("SPY")];
  for (const s of [nvda, pltr, lmt, spy]) assert.ok(s, "the seed has NVDA, PLTR, LMT and SPY");

  let n = 0;
  const person = async (name) => (await sql`insert into people (full_name, slug, cik) values (${name}, ${`verify-${++n}`}, ${`99000000${String(n).padStart(2, "0")}`}) returning id`)[0].id;
  // One filing with its rows; the payload repeats the rows in order, as the loaders write them.
  const form4 = async (pid, s, filed, rows, extra = {}) => {
    const payload = { relationship: { isDirector: true }, transactions: rows.map((r) => ({ shares: r.shares, price: r.price })), ...extra };
    const [f] = await sql`insert into filings (source, external_id, filer_person_id, filer_company_id, filed_at, is_published, payload, scope)
      values ('sec_form4', ${`verify-${++n}`}, ${pid}, ${s.company_id}, ${filed}, false, ${sql.json(payload)}, 'history') returning id`;
    for (const r of rows) await sql`insert into transactions (filing_id, person_id, security_id, side, txn_code, is_derivative, txn_date, disclosed_at, shares, price, is_10b5_1)
      values (${f.id}, ${pid}, ${s.id}, ${r.code === "P" ? "buy" : "other"}, ${r.code}, ${r.deriv ?? false}, ${r.date}, ${filed}, ${r.shares}, ${r.price}, ${r.plan ?? false})`;
  };
  const buy = (date, shares, price, extra = {}) => ({ code: "P", date, shares, price, ...extra });

  // NVDA: three real buyers of $51,000 each; the third is accepted after Friday 15 March's close.
  await form4(await person("Verify A"), nvda, "2024-03-04", [buy("2024-03-01", 300, 170)]);
  // Not buys: an option exercise, a 10b5-1 plan purchase, an amended copy. Any of them counted would start the cluster early.
  await form4(await person("Verify Exercise"), nvda, "2024-03-05", [buy("2024-03-04", 1000, 170), { code: "M", date: "2024-03-04", shares: 1000, price: 170, deriv: true }]);
  await form4(await person("Verify Plan"), nvda, "2024-03-05", [buy("2024-03-04", 400, 170, { plan: true })]);
  await form4(await person("Verify Amended"), nvda, "2024-03-05", [buy("2024-03-04", 500, 170)], { amendment: true });
  await form4(await person("Verify B"), nvda, "2024-03-06", [buy("2024-03-05", 300, 170)]);
  await form4(await person("Verify C"), nvda, "2024-03-15", [buy("2024-03-08", 300, 170)], { acceptedAt: "2024-03-15T21:00:00.000Z" });
  await form4(await person("Verify D"), pltr, "2024-03-11", [buy("2024-03-08", 1000, 40)]);
  await form4(await person("Verify E"), lmt, "2024-03-04", [buy("2024-03-01", 1200, 450)]);
  const member = await person("Verify Member");
  await sql`insert into person_roles (person_id, role_kind, chamber, party) values (${member}, 'congress', 'house', 'D')`;
  for (const s of [pltr, lmt]) {
    const [f] = await sql`insert into filings (source, external_id, filer_person_id, filed_at, is_published) values ('house_ptr', ${`verify-${++n}`}, ${member}, '2024-03-04', true) returning id`;
    await sql`insert into transactions (filing_id, person_id, security_id, side, txn_date, disclosed_at, amount_low, amount_high)
      values (${f.id}, ${member}, ${s.id}, 'buy', '2024-02-01', '2024-03-04', 1001, 15000)`;
  }

  // Prices, 1 March to 30 April 2024.
  const load = async (s, to, price) => {
    for (let d = "2024-03-01"; d <= to; d = addTradingDays(d, 1)) {
      const [open, close] = price(d);
      await sql`insert into daily_prices (security_id, day, open, close, source) values (${s.id}, ${d}, ${open}, ${close}, 'verify')`;
    }
  };
  for (const s of [nvda, pltr, lmt, spy]) await sql`delete from daily_prices where security_id = ${s.id}`; // scratch copy only
  await load(nvda, "2024-04-30", (d) => (d < "2024-03-20" ? [200, 200] : d === "2024-03-22" ? [100, 110] : [100, 100]));
  await load(pltr, "2024-03-13", (d) => (d === "2024-03-13" ? [40, 30] : [40, 40])); // the history stops here
  await load(lmt, "2024-04-30", (d) => (d === "2024-03-11" ? [450, 427.5] : [450, 450]));
  await load(spy, "2024-04-30", (d) => (d < "2024-03-20" ? [400, 400] : [404, 404]));
  await sql`insert into price_actions (security_id, ex_date, kind, ratio, source) values (${nvda.id}, '2024-03-20', 'split', 2, 'verify')`;
  await sql`insert into price_actions (security_id, ex_date, kind, amount, source) values (${spy.id}, '2024-03-20', 'dividend', 4, 'verify')`;

  // The database switch off: signals exist, nothing is priced.
  await sql`insert into app_settings (key, value) values ('prices_enabled', 'false'::jsonb) on conflict (key) do update set value = excluded.value`;
  assert.equal((await buildTesterData(sql, "2027-01-01T00:00:00Z")).index.priceEnd, "");
  await sql`update app_settings set value = 'true'::jsonb where key = 'prices_enabled'`;

  const data = await buildTesterData(sql, "2027-01-01T00:00:00Z");
  assert.equal(data.index.priceEnd, "2024-04-30");
  const files = [data.years.get(2024)];
  assert.ok(files[0], "a 2024 file");
  const run = (sig, hold = 5) => runTrades(candidatesFrom(files, { ...DEFAULT_RULES, sig, hold }), 0.1);
  const c = 0.999 / 1.001, net = (f) => (f * c - 1) * 100, spyUp = (404 / 396 - 1) * 100; // 404 after a $4 dividend on $400
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-4, `${what}: ${a} is not ${b}`);
  const shape = (r) => r.trades.map((t) => `${t.ticker} ${t.publicAt.slice(0, 10)} ${t.entryDay} ${t.entryPrice} ${t.exitDay} ${t.exitPrice} ${t.end}`.trim());

  const insider = run("insider_buy");
  assert.deepEqual(shape(insider).sort(), [
    "LMT 2024-03-04 2024-03-05 450 2024-03-11 427.5", "NVDA 2024-03-04 2024-03-05 200 2024-03-11 200",
    "NVDA 2024-03-15 2024-03-18 200 2024-03-22 110", "PLTR 2024-03-11 2024-03-12 40 2024-03-13 30 ended",
  ]);
  assert.equal(insider.skipped.positionOpen, 1, "B's filing arrives while NVDA is held");
  assert.equal(insider.stats.n, 4);
  assert.equal(insider.stats.winRate, 25);
  near(insider.stats.avg, net(0.95), "average"); // (0.95 + 1 + 1.1 + 0.75) / 4 = 0.95
  near(insider.stats.median, net(0.975), "median");
  near(insider.stats.worst, net(0.75), "worst");
  near(insider.stats.benchAvg, spyUp / 4, "comparison average");
  assert.equal(insider.stats.benchMedian, 0);
  assert.equal(insider.stats.fewTrades, true);

  const cluster = run("cluster");
  assert.deepEqual(shape(cluster), ["NVDA 2024-03-15 2024-03-18 200 2024-03-22 110"]);
  assert.equal(cluster.trades[0].split, 2);
  near(cluster.trades[0].ret, net(1.1), "cluster return");
  near(cluster.trades[0].bench, spyUp, "cluster comparison");
  // 20 trading days from 18 March skips Good Friday.
  assert.equal(run("cluster", 20).trades[0].exitDay, "2024-04-15");

  assert.deepEqual(shape(run("large_buy")), ["LMT 2024-03-04 2024-03-05 450 2024-03-11 427.5"]);
  assert.deepEqual(shape(run("congress_buy")).sort(), ["LMT 2024-03-04 2024-03-05 450 2024-03-11 427.5", "PLTR 2024-03-04 2024-03-05 40 2024-03-11 40"]);
  assert.deepEqual(shape(run("both_bought")), ["LMT 2024-03-04 2024-03-05 450 2024-03-11 427.5", "PLTR 2024-03-11 2024-03-12 40 2024-03-13 30 ended"]);
  assert.ok(data.index.sectors.length > 0, "sector names");
  console.log(`verify-tester: all checks passed (${data.index.signals} signals in the scratch database, years ${data.index.years.join(", ")})`);
} finally {
  await sql?.end();
  execFileSync("dropdb", [...pg, "--if-exists", scratch]);
}
