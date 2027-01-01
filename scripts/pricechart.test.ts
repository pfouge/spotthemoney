// Trades on the price chart (web/src/lib/pricechart.ts). Run: npx tsx --test scripts/pricechart.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { addTradingDays, isTradingDay, nextTradingDay, type PriceBar, type TradeLabel } from "@stm/shared";
import type { Flagship, Txn } from "../web/src/lib/flagship-core";
import {
  buildPriceChart, chartHtml, chartSvg, MARKER_CLEAR, markerKind, markerLabel, monthTicks, niceTicks, placeMarkers,
  PRICE_CHART_DAYS, PRICE_CHART_MIN_BARS, PRICE_CHART_NARROW_W, PRICE_CHART_WIDE_W, priceChartOf, snapIndex, type ChartInput,
} from "../web/src/lib/pricechart";

/** `n` trading days of bars from `start`, each closing at `close(i)`. */
function bars(n: number, start = "2026-01-02", close: (i: number) => number = (i) => 100 + i): PriceBar[] {
  const out: PriceBar[] = [];
  let day = isTradingDay(start) ? start : nextTradingDay(start);
  for (let i = 0; i < n; i++) { out.push({ day, open: close(i), high: close(i), low: close(i), close: close(i), volume: 1000 }); day = nextTradingDay(day); }
  return out;
}
let id = 0;
const row = (over: Partial<Txn> = {}): Txn => ({
  id: ++id, filingId: id, personId: 1, securityId: 1, side: "buy", code: "P", isDerivative: false, txnDate: "2026-02-02", disclosedAt: "2026-02-04",
  amountLow: null, amountHigh: null, shares: 100, price: 10, lagDays: 2, is10b51: false, ownerType: null, assetType: null,
  source: "sec_form4", sourceUrl: "https://www.sec.gov/Archives/edgar/data/1/2/x.xml", filedAt: "2026-02-04T18:00:00Z", isPublished: true, value: 1000,
  cls: { kind: "buy", excl: null } as TradeLabel, ...over,
});
const congress = (over: Partial<Txn> = {}) => row({ source: "house_ptr", code: null, cls: undefined, shares: null, price: null, value: 15000, amountLow: 1001, amountHigh: 15000, sourceUrl: "https://disclosures-clerk.house.gov/x.pdf", ...over });
const input = (over: Partial<ChartInput> = {}): ChartInput => ({ ticker: "ACME", bars: bars(60), actions: [], rows: [], today: "2026-04-01", describe: (t) => ({ who: `Person ${t.personId}`, path: "/insiders/x/", ticker: "ACME" }), ...over });

test("no chart below the minimum number of bars, or with a stale newest price", () => {
  assert.equal(PRICE_CHART_MIN_BARS, 30);
  const short = bars(29);
  assert.equal(buildPriceChart(input({ bars: short, today: short.at(-1)!.day })), null);
  const enough = bars(30);
  assert.equal(buildPriceChart(input({ bars: enough, today: enough.at(-1)!.day }))!.points.length, 30);
  assert.equal(buildPriceChart(input({ bars: enough, today: addTradingDays(enough.at(-1)!.day, 6) })), null);
  assert.equal(buildPriceChart(input({ bars: [] })), null);
});

test("only the last 12 months are drawn", () => {
  assert.equal(PRICE_CHART_DAYS, 365);
  const long = bars(400, "2024-01-02");
  const c = buildPriceChart(input({ bars: long, today: long.at(-1)!.day }))!;
  assert.ok(c.points.length > 240 && c.points.length < 260);
});

test("a date with no trading snaps to the next bar; before the first and after the newest there is none", () => {
  const pts = bars(40);
  assert.equal(pts[snapIndex(pts, "2026-01-17")!]!.day, "2026-01-20"); // Saturday before Martin Luther King Jr. Day
  assert.equal(snapIndex(pts, "2026-01-01"), 0); // New Year's Day, the next trading day is the first bar
  assert.equal(snapIndex(pts, "2025-12-15"), null);
  assert.equal(snapIndex(pts, "2027-01-01"), null);
  const holed = pts.filter((p) => p.day !== "2026-01-21");
  assert.equal(holed[snapIndex(holed, "2026-01-21")!]!.day, "2026-01-22");
});

test("markers: real buys and counted sales only; Congress purchases and sales; no exchanges", () => {
  assert.equal(markerKind(row()), "insider-buy");
  assert.equal(markerKind(row({ side: "sell", cls: { kind: "sale", excl: null } as TradeLabel })), "insider-sale");
  for (const excl of ["option_exercise", "espp", "drip", "company_plan"] as const) assert.equal(markerKind(row({ side: "other", filedSide: "buy", cls: { kind: "buy", excl } as TradeLabel })), null);
  assert.equal(markerKind(row({ is10b51: true, cls: { kind: "buy", excl: "plan_10b5_1" } as TradeLabel })), null);
  assert.equal(markerKind(row({ side: "sell", cls: { kind: "sale", excl: "plan_10b5_1" } as TradeLabel })), null);
  assert.equal(markerKind(row({ side: "other", cls: { kind: "sale", excl: "exercise_sale" } as TradeLabel })), null);
  assert.equal(markerKind(row({ cls: { kind: "buy", excl: "duplicate" } as TradeLabel })), null);
  assert.equal(markerKind(row({ side: "other", cls: undefined })), null);
  assert.equal(markerKind(congress()), "congress-buy");
  assert.equal(markerKind(congress({ side: "sell" })), "congress-sale");
  assert.equal(markerKind(congress({ side: "exchange" })), null);
});

test("each marker has both positions, and one kind on one day merges with a count", () => {
  const c = buildPriceChart(input({ rows: [
    row({ txnDate: "2026-02-02", disclosedAt: "2026-02-04" }),
    row({ txnDate: "2026-02-03", disclosedAt: "2026-02-04", personId: 2 }),
    congress({ txnDate: "2026-02-02", disclosedAt: "2026-02-04" }),
  ] }))!;
  const day = (i: number) => c.points[i]!.day;
  assert.deepEqual(c.markers.public.map((m) => [m.kind, day(m.i), m.ids.length]), [["insider-buy", "2026-02-04", 2], ["congress-buy", "2026-02-04", 1]]);
  assert.deepEqual(c.markers.trade.map((m) => [m.kind, day(m.i), m.ids.length]), [["insider-buy", "2026-02-02", 1], ["congress-buy", "2026-02-02", 1], ["insider-buy", "2026-02-03", 1]]);
  assert.equal(markerLabel("insider-buy", 3), "3 insider buys");
  assert.equal(markerLabel("congress-sale", 1), "1 Congress sale");
});

test("amounts and links: dollars for Form 4, the filed range for Congress", () => {
  const c = buildPriceChart(input({ rows: [row(), congress()] }))!;
  assert.equal(c.trades[0]!.amount, "$1,000");
  assert.equal(c.trades[0]!.asFiled, "100 shares at $10.00 as filed");
  assert.equal(c.trades[0]!.href, "https://www.sec.gov/Archives/edgar/data/1/2/");
  assert.equal(c.trades[1]!.amount, "$1,001–$15K");
  assert.equal(c.trades[1]!.asFiled, null);
  assert.equal(c.trades[1]!.href, "https://disclosures-clerk.house.gov/x.pdf");
});

test("a row with no trade date has no trade-date position; newer rows are counted; old rows are left out", () => {
  const c = buildPriceChart(input({ rows: [
    row({ txnDate: null }),
    row({ txnDate: "2026-04-01", disclosedAt: "2026-04-02" }),
    row({ txnDate: "2024-03-01", disclosedAt: "2024-03-04" }),
  ] }))!;
  assert.equal(c.undated, 1);
  assert.deepEqual(c.newer, { public: 1, trade: 1 });
  assert.equal(c.markers.public.length, 1);
  assert.equal(c.markers.trade.length, 0);
  assert.equal(c.trades.length, 1);
});

test("a split inside the year adjusts the closes before it", () => {
  const raw = bars(60, "2026-01-02", (i) => (i < 30 ? 400 : 100));
  const c = buildPriceChart(input({ bars: raw, actions: [{ exDate: raw[30]!.day, kind: "split", ratio: 4 }], today: raw.at(-1)!.day }))!;
  assert.deepEqual([c.points[0]!.close, c.points[29]!.close, c.points[30]!.close], [100, 100, 100]);
});

test("ticks cover the range and months are labelled, January with its year", () => {
  assert.deepEqual(niceTicks(101, 159), [100, 120, 140, 160]);
  assert.ok(niceTicks(0.9, 1.1)[0]! <= 0.9 && niceTicks(0.9, 1.1).at(-1)! >= 1.1);
  assert.deepEqual(monthTicks(bars(30, "2025-12-15")).map((t) => t[1]), ["2026"]);
});

test("markers never cover each other; buys below the line, sales above", () => {
  const ms = [0, 1, 2, 3].map((i) => ({ kind: "insider-buy" as const, i, ids: [i] })).concat({ kind: "insider-sale" as never, i: 0, ids: [9] });
  const p = placeMarkers(ms, (i) => i * 2, () => 100);
  for (const a of p) for (const b of p) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= MARKER_CLEAR || Math.abs(a.y - b.y) >= MARKER_CLEAR);
  assert.ok(p.every((m) => (m.kind.endsWith("buy") ? m.y > 100 : m.y < 100)));
});

test("the markup: two layers, labelled markers, safe JSON, no em dash in the copy", () => {
  assert.ok(PRICE_CHART_NARROW_W < PRICE_CHART_WIDE_W);
  const c = buildPriceChart(input({ rows: [row(), congress({ side: "sell" })], describe: () => ({ who: `</script><b>"x"`, path: null, ticker: "ACME" }) }))!;
  const svg = chartSvg(c, PRICE_CHART_NARROW_W);
  assert.equal((svg.match(/class="pc-m"/g) ?? []).length, 4);
  assert.equal((svg.match(/class="pc-m"[^>]*aria-label="1 /g) ?? []).length, 4);
  const html = chartHtml(c, "Prices: test data.");
  const json = /data-pc-data>(.*?)<\/script>/s.exec(html)![1]!;
  assert.equal(JSON.parse(json).trades[0].who, `</script><b>"x"`);
  assert.match(html, /Prices: test data\. Prices are daily closes, adjusted for splits\. Newest close: .*Not investment advice\./);
  assert.match(html, /href="\/methodology\/#real-buys"/);
  assert.ok(!html.replace(json, "").replace(/<style>.*<\/style>/s, "").includes("\u2014"));
});

test("the page helper: nothing while the switch is off or without bars", () => {
  const b = bars(40);
  const m = { builtAt: `${b.at(-1)!.day}T20:00:00Z`, prices: { bySecurity: new Map([[1, { bars: b, actions: [], marketCap: null, adsRatio: null, earnings: [] }]]) }, people: new Map(), securities: new Map() } as unknown as Flagship;
  assert.equal(priceChartOf(m, { id: 1, ticker: "ACME" }, []), null);
  assert.equal(priceChartOf(m, { id: 1, ticker: "ACME" }, [], true)!.points.length, 40);
  assert.equal(priceChartOf(m, { id: 2, ticker: "NONE" }, [], true), null);
});
