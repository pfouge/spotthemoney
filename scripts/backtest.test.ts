// The strategy tester's rules, with numbers worked out by hand. Run:
//   npx tsx --test scripts/backtest.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BENCHMARK_LABEL, DEFAULT_COST_PCT, MIN_TRADES_WARN, addTradingDays, clusterEvents, entryDay, netReturn, priceTrade, runTest, runTrades, seriesOf, signalsFrom, statsOf,
  type BuyInput, type CongressInput, type PriceAction, type PriceBar, type SecurityHistory, type Signal,
} from "@stm/shared";
import { candidatesFrom, parseRules, rulesHash, tradesCsv, DEFAULT_RULES, type YearFile } from "../web/src/lib/tester";

// Every trading day from `from` to `to`; price(day) gives [open, close].
function bars(from: string, to: string, price: (day: string, i: number) => [number, number]): PriceBar[] {
  const out: PriceBar[] = [];
  let day = from, i = 0;
  while (day <= to) { const [open, close] = price(day, i++); out.push({ day, open, high: null, low: null, close, volume: null }); day = addTradingDays(day, 1); }
  return out;
}
const flat = (from: string, to: string, p = 100) => bars(from, to, () => [p, p]);
const history = (b: PriceBar[], actions: PriceAction[] = []): SecurityHistory => ({ bars: b, actions });
const priced = (entry: string, h: SecurityHistory, hold = 5, bench = history(flat("2026-01-02", "2026-06-30"))) => {
  const o = priceTrade(entry, seriesOf(h), seriesOf(bench), hold);
  assert.equal(o.status, "ok");
  return (o as Extract<typeof o, { status: "ok" }>).trade;
};
const signal = (key: string, publicAt: string, securityKey = "1"): Signal =>
  ({ key, kind: "insider_buy", securityKey, ticker: `T${securityKey}`, publicAt, attrs: { buyers: 1, usd: 1000, role: 1, stake: null, sector: "", members: [] } });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("entry: after a Friday evening filing, before the open, and for a bare date", () => {
  assert.equal(entryDay("2026-03-06T18:30:00-05:00"), "2026-03-09"); // Friday evening, so Monday
  assert.equal(entryDay("2026-03-09T08:15:00-04:00"), "2026-03-09"); // Monday before the open
  assert.equal(entryDay("2026-03-09"), "2026-03-10"); // only the day is known
});

test("the exit day is the entry day plus four for a 5 day hold, and the close of that day is the price", () => {
  // Monday 9 March to Friday 13 March. Opens 100 + i, closes 101 + i.
  const t = priced("2026-03-09", history(bars("2026-03-09", "2026-03-31", (_d, i) => [100 + i, 101 + i])));
  assert.equal(t.exitDay, "2026-03-13");
  assert.equal(t.entryPrice, 100);
  assert.equal(t.exitPrice, 105);
  near(t.factor, 1.05);
  assert.equal(t.end, "");
});

test("a 2 for 1 split inside the holding period", () => {
  // 100 until the split on 11 March, then 55: two shares at 55 for one bought at 100 is +10%.
  const h = history(bars("2026-03-09", "2026-03-20", (d) => (d < "2026-03-11" ? [100, 100] : [55, 55])), [{ exDate: "2026-03-11", kind: "split", ratio: 2 }]);
  const t = priced("2026-03-09", h);
  near(t.factor, 1.1);
  assert.equal(t.split, 2);
  assert.equal(t.exitPrice, 55);
});

test("a dividend inside the holding period adds to the return", () => {
  // Close 100 before the ex-date, $2 dividend, price 98 after: total return 0.
  const h = history(bars("2026-03-09", "2026-03-20", (d) => (d < "2026-03-11" ? [100, 100] : [98, 98])), [{ exDate: "2026-03-11", kind: "dividend", amount: 2 }]);
  const t = priced("2026-03-09", h);
  near(t.factor, 1);
  assert.equal(t.dividend, true);
  // Bought at the open of the ex-date itself: no dividend.
  const later = priced("2026-03-11", h);
  near(later.factor, 1);
  assert.equal(later.dividend, false);
});

test("costs are taken off both sides", () => {
  near(netReturn(1, DEFAULT_COST_PCT), (0.999 / 1.001 - 1) * 100);
  near(netReturn(1.1, 1), (1.1 * 0.99 / 1.01 - 1) * 100);
  near(netReturn(1.05, 0), 5.000000000000004);
});

test("a stock whose prices end is kept at its last close and marked; a delisting says delisted", () => {
  const h = history(bars("2026-03-09", "2026-03-10", (d) => (d === "2026-03-09" ? [100, 90] : [80, 60])));
  const t = priced("2026-03-09", h);
  assert.equal(t.end, "ended");
  assert.equal(t.exitDay, "2026-03-10");
  near(t.factor, 0.6);
  const d = priced("2026-03-09", history(h.bars as PriceBar[], [{ exDate: "2026-03-11", kind: "delisting" }]));
  assert.equal(d.end, "delisted");
  near(d.factor, 0.6);
});

test("a holding period that has not finished is not a result", () => {
  const h = history(flat("2026-03-09", "2026-03-11"));
  assert.equal(priceTrade("2026-03-09", seriesOf(h), seriesOf(h), 5).status, "unfinished");
  assert.equal(priceTrade("2026-03-16", seriesOf(h), seriesOf(h), 5).status, "unfinished");
  assert.equal(priceTrade("2026-03-09", null, seriesOf(h), 5).status, "no_price");
  assert.equal(priceTrade("2026-03-06", seriesOf(h), seriesOf(history(flat("2026-03-02", "2026-03-31"))), 5).status, "no_price");
});

test("a signal in a stock that is still held is skipped, another stock is not", () => {
  const prices = new Map([["1", history(flat("2026-03-02", "2026-03-31"))], ["2", history(flat("2026-03-02", "2026-03-31"))]]);
  const run = runTest([
    signal("a", "2026-03-06"), // entry 9th, exit 13th
    signal("b", "2026-03-11"), // entry 12th: held
    signal("c", "2026-03-12"), // entry 13th, the exit day: still held
    signal("d", "2026-03-13"), // entry 16th: free
    signal("e", "2026-03-11", "2"),
  ], prices, { hold: 5, benchmark: history(flat("2026-03-02", "2026-03-31")) });
  assert.deepEqual(run.trades.map((t) => t.key), ["a", "e", "d"]);
  assert.equal(run.skipped.positionOpen, 2);
});

test("the comparison uses the same entry and exit days, with its dividends and no costs", () => {
  const bench = history(bars("2026-03-02", "2026-03-31", (d) => (d < "2026-03-12" ? [400, 400] : [404, 404])), [{ exDate: "2026-03-12", kind: "dividend", amount: 4 }]);
  const run = runTest([signal("a", "2026-03-06")], new Map([["1", history(flat("2026-03-02", "2026-03-31"))]]), { hold: 5, costPct: 0, benchmark: bench });
  // 404 over 400 after a $4 dividend on a $400 close: 404 / (400 * 0.99) - 1.
  near(run.trades[0]!.bench, (404 / 396 - 1) * 100);
  near(run.trades[0]!.ret, 0);
  assert.match(BENCHMARK_LABEL, /dividends included/);
});

test("statistics: even count median, worst loss, few trades warning, by year", () => {
  const s = statsOf([{ ret: 10, bench: 1 }, { ret: -5, bench: 2 }, { ret: 1, bench: 3 }, { ret: 3, bench: 4 }]);
  assert.equal(s.n, 4);
  assert.equal(s.winRate, 75);
  assert.equal(s.avg, 2.25);
  assert.equal(s.median, 2);
  assert.equal(s.worst, -5);
  assert.equal(s.benchAvg, 2.5);
  assert.equal(s.benchMedian, 2.5);
  assert.equal(s.fewTrades, true);
  assert.equal(statsOf(Array.from({ length: MIN_TRADES_WARN }, () => ({ ret: 1, bench: 0 }))).fewTrades, false);
  assert.equal(statsOf([{ ret: 1, bench: 0 }]).worst, null);
  const prices = new Map([["1", history(flat("2025-01-02", "2026-06-30"))]]);
  const run = runTest([signal("a", "2025-03-06"), signal("b", "2026-03-06")], prices, { hold: 20, benchmark: history(flat("2025-01-02", "2026-06-30")) });
  assert.deepEqual(run.years.map((y) => [y.year, y.n]), [[2025, 1], [2026, 1]]);
});

const buy = (person: string, publicAt: string, txnDate: string, value: number, extra: Partial<BuyInput> = {}): BuyInput =>
  ({ company: "c1", securityKey: "1", ticker: "AAA", person, publicAt, txnDate, value, shares: 100, ownedAfter: 1000, rolePoints: 0.4, sector: "mining", ...extra });
const member = (publicAt: string, person = "m1"): CongressInput => ({ company: "c1", securityKey: "1", ticker: "AAA", person, publicAt, party: "D", chamber: "house", sector: "mining" });

test("a cluster is dated by the filing that completes it, not the first purchase", () => {
  const rows = [buy("a", "2026-03-03", "2026-03-02", 60_000), buy("b", "2026-03-05", "2026-03-04", 60_000), buy("c", "2026-03-14", "2026-03-13", 60_000), buy("d", "2026-03-20", "2026-03-19", 5_000)];
  const events = clusterEvents(rows);
  assert.equal(events.length, 1);
  assert.equal(events[0]!.publicAt, "2026-03-14");
  assert.equal(events[0]!.buyers, 3);
  assert.equal(events[0]!.total, 180_000);
  const signals = signalsFrom({ buys: rows, congress: [] }).filter((s) => s.kind === "cluster");
  assert.deepEqual(signals.map((s) => [s.publicAt, s.attrs.buyers, s.attrs.usd]), [["2026-03-14", 3, 180_000]]);
});

test("a cluster waits for the dollar floor, ignores trade dates over 30 days apart, and can form again later", () => {
  const small = [buy("a", "2026-03-03", "2026-03-02", 10_000), buy("b", "2026-03-04", "2026-03-03", 10_000), buy("c", "2026-03-05", "2026-03-04", 10_000), buy("d", "2026-03-10", "2026-03-09", 80_000)];
  assert.deepEqual(clusterEvents(small).map((e) => [e.publicAt, e.buyers, e.total]), [["2026-03-10", 4, 110_000]]);
  const apart = [buy("a", "2026-01-06", "2026-01-05", 60_000), buy("b", "2026-02-10", "2026-02-09", 60_000), buy("c", "2026-03-20", "2026-03-19", 60_000)];
  assert.equal(clusterEvents(apart).length, 0);
  const twice = ["a", "b", "c"].flatMap((p) => [buy(p, "2026-01-06", "2026-01-05", 60_000), buy(p, "2026-06-09", "2026-06-08", 60_000)]);
  assert.deepEqual(clusterEvents(twice).map((e) => e.publicAt), ["2026-01-06", "2026-06-09"]);
});

test("both bought starts when the second side becomes public, and not again while it lasts", () => {
  const signals = signalsFrom({ buys: [buy("a", "2026-03-03", "2026-03-02", 60_000), buy("b", "2026-03-18", "2026-03-17", 1)], congress: [member("2026-03-12"), member("2026-03-25", "m2")] });
  const both = signals.filter((s) => s.kind === "both_bought");
  assert.deepEqual(both.map((s) => [s.publicAt, s.attrs.buyers, s.attrs.members]), [["2026-03-12", 1, ["D:house"]]]);
  assert.equal(signalsFrom({ buys: [buy("a", "2026-01-05", "2026-01-02", 1)], congress: [member("2026-03-12")] }).filter((s) => s.kind === "both_bought").length, 0);
  assert.equal(signals.filter((s) => s.kind === "congress_buy").length, 2);
  assert.equal(signals.filter((s) => s.kind === "insider_buy").length, 2);
});

test("a large buy fires on the filing that takes one insider over the floor", () => {
  const signals = signalsFrom({ buys: [buy("a", "2026-03-03", "2026-03-02", 300_000), buy("b", "2026-03-04", "2026-03-03", 400_000), buy("a", "2026-03-10", "2026-03-09", 200_000), buy("a", "2026-03-11", "2026-03-10", 50_000)], congress: [] });
  assert.deepEqual(signals.filter((s) => s.kind === "large_buy").map((s) => [s.publicAt, s.attrs.usd]), [["2026-03-10", 500_000]]);
});

test("the browser's filters and the address", () => {
  const file: YearFile = { year: 2026, secs: [["1", "AAA", "mining"]], rows: [
    [1, 0, "2026-03-06", "2026-03-09", 100, ["2026-03-13", 110, 1.1, 1.01, 0, 1], 1, 0, 3, 180_000, 1, 12, ""],
    [4, 0, "2026-03-06", "2026-03-09", 100, 0, 0, 0, 0, -1, 0, -1, "D:house,R:senate"],
  ] };
  const rules = parseRules("#sig=cluster&hold=5&n=3&role=chief&usd=100000&stake=10&sector=mining&cost=0");
  assert.equal(rulesHash(rules), "hold=5&cost=0&role=chief&n=3&usd=100000&stake=10&sector=mining");
  assert.equal(candidatesFrom([file], rules).length, 1);
  assert.equal(candidatesFrom([file], { ...rules, stake: "25" }).length, 0);
  assert.equal(candidatesFrom([file], { ...rules, from: "2026-03-10" }).length, 0);
  const cong = { ...DEFAULT_RULES, sig: "congress_buy" as const, party: "D" as const, chamber: "senate" as const };
  assert.equal(candidatesFrom([file], cong).length, 0); // one member must be both
  assert.equal(candidatesFrom([file], { ...cong, chamber: "house", role: "chief" }).length, 1); // an insider rule means nothing here
  const run = runTrades(candidatesFrom([file], rules), 0);
  assert.match(tradesCsv(run.trades), /AAA,Cluster buy/);
  assert.match(tradesCsv(run.trades), /Not a prediction/);
});
