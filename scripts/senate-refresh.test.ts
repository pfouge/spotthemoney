// Offline tests for the weekly Senate reminder's issue plan (2026-11-29). Run:  npx tsx --test scripts/senate-refresh.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { freshness } from "../web/src/lib/senate-freshness";
import { planIssue, describe, issueBody, ISSUE_TITLE } from "./lib/senate-refresh";

const stale = freshness("2026-10-01", "2026-11-29");
const fresh = freshness("2026-11-27", "2026-11-29");
const none = freshness(null, "2026-11-29");

test("stale or missing data opens the issue, or updates the open one", () => {
  assert.equal(planIssue(stale, null), "open");
  assert.equal(planIssue(stale, 42), "update");
  assert.equal(planIssue(none, null), "open");
  assert.equal(planIssue(none, 42), "update");
});

test("fresh data closes the open issue, or does nothing", () => {
  assert.equal(planIssue(fresh, 42), "close");
  assert.equal(planIssue(fresh, null), "none");
});

test("the dry-run line for the 2026-11-29 data says it would open the issue and touched nothing", () => {
  const line = describe(stale, planIssue(stale, null), null, true);
  assert.equal(line, `STALE: Newest published Senate report filed 2026-10-01 (59 days old, allowance 7) — would open the issue "${ISSUE_TITLE}" (dry run: no issue was touched).`);
  assert.match(describe(fresh, "close", 42, false), /^FRESH: .* — closed the issue #42\.$/);
});

test("the issue text points to the instructions and the workflow", () => {
  const body = issueBody(stale, "2026-11-29", null);
  assert.match(body, /filed \*\*2026-10-01\*\*, 59 days before 2026-11-29/);
  assert.match(body, /SENATE-REFRESH\.md/);
  assert.match(body, /Ingest — Congressional PTR \(Python\)/);
});
