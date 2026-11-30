// Offline tests for the Senate freshness rule (2026-11-29). Run:  npx tsx --test scripts/senate-freshness.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { freshness, newestSenateDisclosure, senateFreshness, senateAsOfLine, SENATE_REFRESH_DAYS, CONGRESS_SIGNAL_MAX_DAYS } from "../web/src/lib/senate-freshness";

const f = (source: string, filedAt: string | null, isPublished = true) => ({ source, filedAt, isPublished });

test("no data: nothing published from the Senate", () => {
  assert.deepEqual(senateFreshness([], "2026-11-29"), { asOf: null, ageDays: null, state: "none" });
  // House reports, unpublished Senate reports and dateless rows do not count.
  const filings = [f("house_ptr", "2026-11-28 00:00:00+00"), f("senate_ptr", "2026-11-27 00:00:00+00", false), f("senate_ptr", null)];
  assert.equal(newestSenateDisclosure(filings), null);
  assert.equal(senateFreshness(filings, "2026-11-29").state, "none");
  assert.equal(senateAsOfLine(null), null);
});

test("fresh data: newest report within the allowance, boundary included", () => {
  const filings = [f("senate_ptr", "2026-11-20 00:00:00+00"), f("senate_ptr", "2026-11-24 00:00:00+00"), f("house_ptr", "2026-11-29 00:00:00+00")];
  assert.equal(newestSenateDisclosure(filings), "2026-11-24");
  assert.deepEqual(senateFreshness(filings, "2026-11-29"), { asOf: "2026-11-24", ageDays: 5, state: "fresh" });
  assert.equal(freshness("2026-11-22", "2026-11-29").state, "fresh", `exactly ${SENATE_REFRESH_DAYS} days is still fresh`);
  assert.equal(freshness("2026-11-29", "2026-11-29").ageDays, 0);
  assert.equal(senateAsOfLine("2026-11-24"), "Senate data as of November 24, 2026");
});

test("stale data: older than the allowance (the 2026-11-29 state: newest report 2026-10-01)", () => {
  const filings = [f("senate_ptr", "2026-10-01 00:00:00+00"), f("senate_ptr", "2026-09-15 00:00:00+00")];
  assert.deepEqual(senateFreshness(filings, "2026-11-29"), { asOf: "2026-10-01", ageDays: 59, state: "stale" });
  assert.equal(freshness("2026-11-21", "2026-11-29").state, "stale", "8 days is stale for the weekly reminder");
  // The homepage signal uses its own, looser allowance.
  assert.equal(freshness("2026-11-21", "2026-11-29", CONGRESS_SIGNAL_MAX_DAYS).state, "fresh");
  assert.equal(freshness("2026-11-14", "2026-11-29", CONGRESS_SIGNAL_MAX_DAYS).state, "stale");
  assert.equal(senateAsOfLine("2026-10-01"), "Senate data as of October 1, 2026");
});

test("today must be a date", () => {
  assert.throws(() => freshness("2026-10-01", "soon"), /not a date/);
});
