// The yearly Treasury file does not exist in a year's first days. Run: npx tsx --test ingest/src/sources/treasury_yield_curve.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultTreasuryYears, isHttp404, yearNotPublishedYet } from "./treasury_yield_curve.js";

const d = (s: string) => new Date(s + "T12:00:00Z");

test("in the first ten days of January both years are read", () => {
  assert.deepEqual(defaultTreasuryYears(d("2027-01-01")), [2026, 2027]);
  assert.deepEqual(defaultTreasuryYears(d("2027-01-10")), [2026, 2027]);
  assert.deepEqual(defaultTreasuryYears(d("2027-01-11")), [2027]);
  assert.deepEqual(defaultTreasuryYears(d("2026-12-31")), [2026]);
  assert.deepEqual(defaultTreasuryYears(d("2027-07-04")), [2027]);
});

test("a 404 is forgiven only for the new year in its first days", () => {
  assert.equal(yearNotPublishedYet(2027, d("2027-01-01")), true);
  assert.equal(yearNotPublishedYet(2026, d("2027-01-01")), false);
  assert.equal(yearNotPublishedYet(2027, d("2027-01-11")), false);
  assert.equal(yearNotPublishedYet(2027, d("2027-03-01")), false);
  assert.equal(isHttp404(new Error("HTTP 404 from home.treasury.gov/x")), true);
  assert.equal(isHttp404({ status: 404 }), true);
  assert.equal(isHttp404(new Error("HTTP 500 from home.treasury.gov/x")), false);
  assert.equal(isHttp404(new Error("HTTP 4040 from x")), false);
  assert.equal(isHttp404(null), false);
});
