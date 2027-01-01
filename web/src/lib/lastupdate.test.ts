// Offline tests for the "last loaded" line. Run:  npx tsx --test web/src/lib/lastupdate.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadedTime, loadedDate, newestInstant, lastUpdateLine,
  INSIDER_LOAD_SOURCES, HOUSE_LOAD_SOURCE, SENATE_FILING_SOURCE, LOAD_TIME_ZONE,
} from "./lastupdate.js";

test("New York time, in winter and in summer", () => {
  assert.equal(loadedTime("2027-01-04T19:11:00Z"), "Jan 4, 2027, 2:11 p.m. ET");
  assert.equal(loadedTime("2026-07-06T12:23:00Z"), "Jul 6, 2026, 8:23 a.m. ET");
  assert.equal(loadedTime("2027-01-05T03:00:00Z"), "Jan 4, 2027, 10:00 p.m. ET");
  assert.equal(loadedDate("2026-10-06T02:00:00Z"), "Oct 5, 2026");
  assert.equal(loadedTime(null), "—");
  assert.equal(loadedDate("not a date"), "—");
});

test("the newest of several runs, whatever their order", () => {
  assert.equal(newestInstant(["2027-01-04T09:00:00Z", null, "2027-01-04T19:11:00Z", "2027-01-03T22:00:00Z"]), "2027-01-04T19:11:00.000Z");
  assert.equal(newestInstant([null, undefined]), null);
});

test("the line, and a source with no run", () => {
  assert.equal(
    lastUpdateLine({ insiders: "2027-01-04T19:11:00Z", house: "2027-01-04T13:23:00Z", senate: null }),
    "Insider filings last loaded Jan 4, 2027, 2:11 p.m. ET. House reports last checked Jan 4, 2027, 8:23 a.m. ET. Senate reports last loaded —.",
  );
  assert.deepEqual([...INSIDER_LOAD_SOURCES], ["sec_form4_current", "sec_form4_index", "sec_form4"]);
  assert.deepEqual([HOUSE_LOAD_SOURCE, SENATE_FILING_SOURCE, LOAD_TIME_ZONE], ["congress_ptr", "senate_ptr", "America/New_York"]);
});
