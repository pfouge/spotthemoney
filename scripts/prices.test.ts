// Price rules (shared/src/prices.ts) and what the pages show from them (web/src/lib/prices.ts).
// Run: npx tsx --test scripts/prices.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addTradingDays, adjust, avgDailyVolume, avgPricePaid, changeSince, entryDay, isLowVolume, isStalePrice, isTradingDay, marketHolidays,
  newYorkTime, nextTradingDay, splitFactorAfter, ADV_DAYS, ADV_MIN_BARS, EXTRA_MARKET_CLOSURES, LOW_VOLUME_USD, MARKET_OPEN_MINUTES,
  STALE_AFTER_TRADING_DAYS, type PriceAction, type PriceBar,
} from "../shared/src/prices";
import { emptyPrices, priceFacts, pricesLaunchProblem, publicAtOf, newestPublicAt, PRICES_ENABLED, type PricesData } from "../web/src/lib/prices";

const bar = (day: string, open: number, close: number, volume = 1000): PriceBar => ({ day, open, high: Math.max(open, close), low: Math.min(open, close), close, volume });

test("market holidays by rule", () => {
  assert.deepEqual(marketHolidays(2027), ["2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"]);
  // New Year's Day on a Saturday is not observed; on a Sunday it moves to Monday.
  assert.equal(isTradingDay("2021-12-31"), true);
  assert.equal(marketHolidays(2022).includes("2022-01-01"), false);
  assert.equal(isTradingDay("2023-01-02"), false);
  // Good Friday.
  assert.equal(isTradingDay("2026-04-03"), false);
  assert.equal(isTradingDay("2025-04-18"), false);
  for (const d of EXTRA_MARKET_CLOSURES) assert.equal(isTradingDay(d), false);
  assert.equal(MARKET_OPEN_MINUTES, 9 * 60 + 30);
});

test("trading day steps and New York time", () => {
  assert.equal(nextTradingDay("2026-12-31"), "2027-01-04");
  assert.equal(addTradingDays("2026-12-31", 2), "2027-01-05");
  assert.deepEqual(newYorkTime(new Date("2027-01-04T14:29:00Z")), { day: "2027-01-04", minutes: 569 });
  assert.deepEqual(newYorkTime(new Date("2026-07-06T13:30:00Z")), { day: "2026-07-06", minutes: 570 });
});

test("entry day: the first open after the filing was public", () => {
  // A bare date (or midnight UTC, which is how a date is stored) is the next trading day.
  assert.equal(entryDay("2026-12-28"), "2026-12-29");
  assert.equal(entryDay("2026-12-28 00:00:00+00"), "2026-12-29");
  assert.equal(entryDay("2026-12-28T00:00:00Z"), "2026-12-29");
  // Before the open: same day. During or after the day: next.
  assert.equal(entryDay("2026-12-28T13:00:00Z"), "2026-12-28");
  assert.equal(entryDay("2026-12-28T15:00:00Z"), "2026-12-29");
  // Friday evening, and the eve of a holiday.
  assert.equal(entryDay("2026-12-19T00:30:00Z"), "2026-12-21");
  assert.equal(entryDay("2027-01-15T23:00:00Z"), "2027-01-19");
  assert.equal(entryDay("2026-12-24"), "2026-12-28");
  assert.equal(entryDay(null), null);
  assert.equal(entryDay("soon"), null);
});

const SPLIT: PriceAction[] = [{ exDate: "2026-12-30", kind: "split", ratio: 2 }];

test("a split between the entry and the latest day changes nothing by itself", () => {
  const bars = [bar("2026-12-29", 100, 100), bar("2026-12-30", 50, 55)];
  assert.equal(splitFactorAfter(SPLIT, "2026-12-29", "2026-12-30"), 2);
  assert.equal(splitFactorAfter(SPLIT, "2026-12-30", "2026-12-31"), 1);
  const c = changeSince(bars, SPLIT, "2026-12-29")!;
  assert.equal(c.from.open, 50);
  assert.ok(Math.abs(c.pct - 10) < 1e-9);
  // A split announced but not yet in the bars is ignored.
  assert.equal(adjust(bars.slice(0, 1), SPLIT)[0]!.close, 100);
  assert.equal(changeSince(bars, SPLIT, "2027-01-04"), null);
});

test("dividends count only when asked for", () => {
  const bars = [bar("2026-12-29", 100, 100), bar("2026-12-30", 98, 98)];
  const div: PriceAction[] = [{ exDate: "2026-12-30", kind: "dividend", amount: 2 }];
  assert.equal(adjust(bars, div)[0]!.close, 100);
  assert.equal(adjust(bars, div, { dividends: true })[0]!.close, 98);
  assert.equal(adjust(bars, div, { dividends: true })[1]!.close, 98);
});

test("average daily volume needs enough days, and the cutoff is strict", () => {
  const days = Array.from({ length: ADV_DAYS + 5 }, (_, i) => bar(`2026-11-${String(i + 1).padStart(2, "0")}`, 10, 10, 100));
  assert.equal(avgDailyVolume(days.slice(0, ADV_MIN_BARS - 1)), null);
  assert.deepEqual(avgDailyVolume(days), { shares: 100, dollars: 1000, days: ADV_DAYS });
  assert.equal(isLowVolume({ dollars: LOW_VOLUME_USD - 1 }), true);
  assert.equal(isLowVolume({ dollars: LOW_VOLUME_USD }), false);
  assert.equal(isLowVolume(null), false);
});

test("average price paid, with an ADS ratio of 5", () => {
  assert.equal(avgPricePaid([{ shares: 100, value: 1000, price: 10 }, { shares: 300, value: 3600, price: 12 }], null), 11.5);
  // 500 ordinary shares at 2 are 100 ADSs at 10; the ADS row stays as it is.
  assert.equal(avgPricePaid([{ shares: 500, value: 1000, price: 2 }, { shares: 100, value: 1000, price: 10 }], 5, 10), 10);
  assert.equal(avgPricePaid([], null), null);
});

test("a price more than five trading days old is stale", () => {
  assert.equal(STALE_AFTER_TRADING_DAYS, 5);
  assert.equal(isStalePrice("2026-12-23", "2027-01-01"), false);
  assert.equal(isStalePrice("2026-12-22", "2027-01-01"), true);
});

const txn = (o: Record<string, unknown> = {}): any => ({ securityId: 1, side: "buy", code: "P", source: "sec_form4", is10b51: false, isDerivative: false, cls: { kind: "buy", excl: null }, shares: 100, value: 1000, price: 10,
  txnDate: "2026-12-15", disclosedAt: "2026-12-17", filedAt: "2026-12-17 00:00:00+00", footnotes: [], filingId: 1, ...o });
const model = (prices: PricesData | undefined): any => ({ prices, footnotes: new Map(), builtAt: new Date("2027-01-01T12:00:00Z") });
const data = (bars: PriceBar[]): PricesData => ({ bySecurity: new Map([[1, { bars, actions: [], marketCap: null, adsRatio: null, earnings: [{ day: "2027-02-10", estimate: true, timeOfDay: null }] }]]) });
const SEC = { id: 1, ticker: "ZZPR" };

test("off means nothing: the switch is off and no price rows give no block", () => {
  assert.equal(PRICES_ENABLED, false);
  assert.equal(priceFacts(model(undefined), SEC, [txn()], "2026-12-17"), null);
  assert.equal(priceFacts(model(emptyPrices()), SEC, [txn()], "2026-12-17"), null);
  assert.equal(pricesLaunchProblem(false, ""), null);
  assert.ok(pricesLaunchProblem(true, ""));
  assert.equal(pricesLaunchProblem(true, "Source"), null);
});

test("what a page shows, and what it leaves out when the price is stale", () => {
  const bars = Array.from({ length: 12 }, (_, i) => bar(addTradingDays("2026-12-11", i), 10, 10 + i / 10, 500));
  const f = priceFacts(model(data(bars)), SEC, [txn(), txn({ side: "sell", code: "S", cls: { kind: "sale", excl: null }, value: 9999, price: 99 })], "2026-12-17 00:00:00+00")!;
  assert.equal(f.avgPaid, 10);
  assert.equal(f.entry, "2026-12-18");
  assert.equal(f.close!.day, "2026-12-29");
  assert.ok(Math.abs(f.changePct! - 11) < 1e-9);
  assert.equal(f.lowVolume, true);
  assert.deepEqual(f.earnings, { day: "2027-02-10", estimate: true, timeOfDay: null });
  assert.equal(f.marketCap, null);

  const stale = priceFacts(model(data([bar("2026-12-01", 10, 10)])), SEC, [txn()], "2026-11-30")!;
  assert.equal(stale.close, null);
  assert.equal(stale.changePct, null);
  assert.equal(stale.avgShares, null);
  assert.equal(stale.avgPaid, 10);
});

test("when a filing became public", () => {
  assert.equal(publicAtOf(txn()), "2026-12-17 00:00:00+00");
  assert.equal(publicAtOf(txn({ source: "house_ptr", filedAt: "2026-12-17 09:00:00+00" })), "2026-12-17");
  assert.equal(newestPublicAt([txn(), txn({ filedAt: "2026-12-20 00:00:00+00", disclosedAt: "2026-12-20" })]), "2026-12-20 00:00:00+00");
  assert.equal(newestPublicAt([]), null);
});
