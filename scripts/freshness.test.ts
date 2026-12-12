// Offline tests for the freshness rule (2026-10-12). Run:  npx tsx --test scripts/freshness.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain .mjs module
import { classify, FAILS } from "./lib/freshness-rule.mjs";

const base = { runDays: 2, hasNewest: true, dataAgeDays: 1, dataDays: 7, newestStr: "2026-10-11" };

test("one failed day warns, a persisting failure fails", () => {
  const ok = classify({ ...base, run: { status: "success" }, okAgeHours: 20 });
  assert.equal(ok.state, "OK");
  const partial = classify({ ...base, run: { status: "partial" }, okAgeHours: 1 });
  assert.equal(partial.state, "OK", "partial counts as a successful run");
  const warn = classify({ ...base, run: { status: "failed", error: "HTTP 503" }, okAgeHours: 25 });
  assert.equal(warn.state, "WARN");
  assert.match(warn.why, /HTTP 503.*25 h ago.*48 h/);
  assert.equal(FAILS.has(warn.state), false);
  const failing = classify({ ...base, run: { status: "failed", error: "HTTP 503" }, okAgeHours: 49 });
  assert.equal(failing.state, "FAILING");
  assert.match(failing.why, /49 h.*allowance 48 h.*HTTP 503/);
  assert.equal(FAILS.has(failing.state), true);
});

test("never ran, never succeeded, not configured", () => {
  assert.equal(classify({ ...base, run: null, okAgeHours: null }).state, "FAILING");
  assert.match(classify({ ...base, run: { status: "failed" }, okAgeHours: null }).why, /no successful run in ever/);
  const nc = classify({ ...base, run: { status: "success", skipped: "FEC_API_KEY not set" }, okAgeHours: null });
  assert.equal(nc.state, "NOT CONFIGURED");
  assert.equal(FAILS.has(nc.state), false);
});

test("runs succeed but the data is old → STALE; weekly sources get a longer allowance", () => {
  const stale = classify({ ...base, run: { status: "success" }, okAgeHours: 3, dataAgeDays: 9 });
  assert.equal(stale.state, "STALE");
  assert.equal(classify({ ...base, run: { status: "success" }, okAgeHours: 3, dataAgeDays: null }).state, "STALE");
  assert.equal(classify({ ...base, hasNewest: false, run: { status: "success" }, okAgeHours: 3, dataAgeDays: null }).state, "OK");
  assert.equal(classify({ ...base, runDays: 8, run: { status: "failed" }, okAgeHours: 150 }).state, "WARN");
});

test("business-day allowance: the EDGAR-index sources alert after 2 business days", async () => {
  // @ts-expect-error plain .mjs module
  const { businessDaysAfter } = await import("./lib/sec-calendar.mjs");
  const at = (newest: string, today: string) =>
    classify({ ...base, run: { status: "success" }, okAgeHours: 3, dataAgeDays: businessDaysAfter(newest, today), dataDays: 2, dataUnit: "business days", newestStr: newest });
  // The December 2026 case: newest market-wide Form 4 dated Friday 12-04.
  assert.equal(at("2026-12-04", "2026-12-08").state, "OK", "Monday and Tuesday: 2 business days");
  const wed = at("2026-12-04", "2026-12-09");
  assert.equal(wed.state, "STALE", "Wednesday: 3 business days");
  assert.match(wed.why, /2026-12-04 \(3 business days old, allowance 2 business days\)/);
  // A holiday does not count: Wednesday 11-25 to Monday 11-30 is Friday and Monday.
  assert.equal(at("2026-11-25", "2026-11-30").state, "OK");
  // The old calendar-day rule still reads the same for other sources.
  assert.match(classify({ ...base, run: { status: "success" }, okAgeHours: 3, dataAgeDays: 9 }).why, /9 days old, allowance 7 days/);
});

test("alert issues: one per STALE/FAILING source, updated while it lasts, closed when OK", async () => {
  // @ts-expect-error plain .mjs module
  const { plan, issueTitle, codeFromTitle } = await import("./lib/source-alerts.mjs");
  const row = (code: string, state: string) => ({ code, state, source: `Label ${code}`, note: "", newest: "2026-12-04", lastRun: "—" });
  assert.equal(codeFromTitle(issueTitle(row("sec_form4_index", "STALE"))), "sec_form4_index");
  assert.equal(codeFromTitle("Some other issue [sec_form4_index]"), null);
  const p = plan(
    [row("sec_form4_index", "STALE"), row("sec_form144", "STALE"), row("usaspending_assistance", "FAILING"), row("senate_lda", "OK"), row("fec_committees", "WARN")],
    [{ number: 7, title: issueTitle(row("sec_form144", "STALE")) }, { number: 9, title: issueTitle(row("senate_lda", "STALE")) }],
  );
  assert.deepEqual(p.open.map((x: { row: { code: string } }) => x.row.code), ["sec_form4_index", "usaspending_assistance"]);
  assert.deepEqual(p.update.map((x: { number: number }) => x.number), [7]);
  assert.deepEqual(p.close.map((x: { number: number }) => x.number), [9]);
});
