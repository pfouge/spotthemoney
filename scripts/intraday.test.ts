// Offline tests for the intraday run's freshness rule and alert (no network). Run:
//   npx tsx --test scripts/intraday.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain .mjs module
import { classify, INTRADAY_RUN_BUSINESS_DAYS } from "./lib/freshness-rule.mjs";
// @ts-expect-error plain .mjs module
import { plan, INTRADAY_ALERT, INTRADAY_CODE } from "./lib/source-alerts.mjs";
import { businessDaysAfter } from "./lib/sec-calendar.mjs";

const judge = (lastOk: string, today: string) => classify({
  run: { status: "success" }, okAgeHours: 80, runBusinessDays: INTRADAY_RUN_BUSINESS_DAYS,
  okBusinessDays: businessDaysAfter(lastOk, today), hasNewest: false,
}).state;

test("a weekend or holiday without a run is not stale; a missed trading day is", () => {
  assert.equal(INTRADAY_RUN_BUSINESS_DAYS, 1);
  assert.equal(judge("2027-01-08", "2027-01-10"), "OK", "Friday to Sunday");
  assert.equal(judge("2027-01-08", "2027-01-11"), "OK", "Friday to Monday morning");
  assert.equal(judge("2027-01-15", "2027-01-19"), "OK", "over Martin Luther King Day");
  assert.equal(judge("2027-01-08", "2027-01-12"), "FAILING", "nothing ran on Monday");
});

test("one issue for the intraday failure, closed on success, apart from the stale-source issues", () => {
  const row = { code: INTRADAY_CODE, state: "FAILING" };
  assert.equal(INTRADAY_ALERT.title(row), "Intraday update failed [sec_form4_current]");
  const other = [{ number: 3, title: "Data source stale: x [sec_form4_current]" }];
  assert.equal(plan([row], other, INTRADAY_ALERT.prefix).open.length, 1);
  const mine = [{ number: 7, title: INTRADAY_ALERT.title(row) }];
  assert.equal(plan([row], mine, INTRADAY_ALERT.prefix).update[0].number, 7);
  assert.equal(plan([{ ...row, state: "OK" }], mine, INTRADAY_ALERT.prefix).close[0].number, 7);
});
