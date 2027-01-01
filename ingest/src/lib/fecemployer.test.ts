// Offline tests for the by-employer readers (no network, no database). Run:
//   npx tsx --test ingest/src/lib/fecemployer.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFecId, currentCycle, readingCycle, employerUrl, hasEmployerShape, historyRecord, jfcParticipants, jfcQueue, parseEmployerItem, sponsorIds } from "./fecemployer.js";

test("cycle is the even year at or after today", () => {
  assert.equal(currentCycle(new Date("2026-12-13T00:00:00Z")), 2026);
  assert.equal(currentCycle(new Date("2027-01-02T00:00:00Z")), 2028);
  assert.equal(currentCycle(new Date("2028-06-01T00:00:00Z")), 2028);
});

test("FEC ids: nine letters and digits, upper-cased; anything else is null", () => {
  assert.equal(cleanFecId(" c00123456 "), "C00123456");
  assert.equal(cleanFecId("H4PA00001"), "H4PA00001");
  for (const bad of ["", "C0012", "C00123456X", "123456789", null, 5, undefined, "C0012345;"]) assert.equal(cleanFecId(bad), null, String(bad));
});

test("shape: committee_id, employer and total must all be keys", () => {
  assert.equal(hasEmployerShape({ committee_id: "C00000001", employer: "X", total: null }), true);
  assert.equal(hasEmployerShape({ committee_id: "C00000001", employer: "X" }), false);
  assert.equal(hasEmployerShape({ name: "X", amount: 5 }), false);
  for (const bad of [null, undefined, "s", 5]) assert.equal(hasEmployerShape(bad), false);
});

test("an item becomes a row; the employer string is kept as filed", () => {
  const r = parseEmployerItem({ committee_id: "c00000001", cycle: 2026, employer: "  Google, Inc. ", total: 12.5, count: 3 }, "C00000001", 2026);
  assert.deepEqual(r, { committee: "C00000001", cycle: 2026, employer: "  Google, Inc. ", total: 12.5, count: 3 });
});

test("null total and count stay null", () => {
  const r = parseEmployerItem({ committee_id: "C00000001", cycle: 2026, employer: "X", total: null, count: null }, "C00000001", 2026);
  assert.deepEqual(r, { committee: "C00000001", cycle: 2026, employer: "X", total: null, count: null });
});

test("a bad item gives a reason, never a row", () => {
  const ok = { committee_id: "C00000001", cycle: 2026, employer: "X", total: 1, count: 1 };
  assert.equal(typeof parseEmployerItem({ ...ok, employer: "   " }, "C00000001", 2026), "string");
  assert.equal(typeof parseEmployerItem({ ...ok, committee_id: "C00000002" }, "C00000001", 2026), "string");
  assert.equal(typeof parseEmployerItem({ ...ok, total: "abc" }, "C00000001", 2026), "string");
  assert.equal(typeof parseEmployerItem({ ...ok, count: 1.5 }, "C00000001", 2026), "string");
  assert.equal(typeof parseEmployerItem({ name: "x" }, "C00000001", 2026), "string");
});

test("a missing cycle takes the cycle asked for", () => {
  const r = parseEmployerItem({ committee_id: "C00000001", employer: "X", total: 1, count: 1 }, "C00000001", 2026);
  assert.equal(typeof r === "object" && r.cycle, 2026);
});

test("url: committee, cycle, sort by total descending, page, optional employer", () => {
  const u = employerUrl({ key: "K", committee: "C00000001", cycle: 2026, page: 3, perPage: 100 });
  assert.equal(u.pathname.endsWith("/schedules/schedule_a/by_employer/"), true);
  assert.equal(u.searchParams.get("committee_id"), "C00000001");
  assert.equal(u.searchParams.get("cycle"), "2026");
  assert.equal(u.searchParams.get("sort"), "-total");
  assert.equal(u.searchParams.get("page"), "3");
  assert.equal(u.searchParams.get("employer"), null);
  assert.equal(employerUrl({ key: "K", committee: "C00000001", cycle: 2026, page: 1, perPage: 100, employer: "GOOGLE" }).searchParams.get("employer"), "GOOGLE");
});

test("sponsors: from the id list and the sponsor list, deduplicated, bad ids dropped", () => {
  assert.deepEqual(sponsorIds({ sponsor_candidate_ids: ["H4PA00001", "bad"], sponsor_candidate_list: [{ sponsor_candidate_id: "H4PA00001" }, { sponsor_candidate_id: "S0TX00002" }] }).sort(), ["H4PA00001", "S0TX00002"]);
  assert.deepEqual(sponsorIds({}), []);
  assert.deepEqual(sponsorIds(null), []);
});

test("jfc participants: ids cleaned, names kept, an empty key counts as seen, a missing key is reported", () => {
  assert.deepEqual(
    jfcParticipants({ jfc_committee: [{ joint_committee_id: "c00718866", joint_committee_name: "JON OSSOFF\u0000 FOR SENATE" }, { joint_committee_id: "x" }, { joint_committee_id: "C00718866" }, { joint_committee_id: "C00913566" }] }),
    { participants: [{ id: "C00718866", name: "JON OSSOFF  FOR SENATE" }, { id: "C00913566", name: null }], hasKey: true },
  );
  assert.deepEqual(jfcParticipants({ jfc_committee: [] }), { participants: [], hasKey: true });
  assert.deepEqual(jfcParticipants({ jfc_committee: null }), { participants: [], hasKey: true });
  assert.deepEqual(jfcParticipants({ name: "x" }), { participants: [], hasKey: false });
  assert.deepEqual(jfcParticipants(undefined), { participants: [], hasKey: false });
});

test("history record: the matching cycle, else the first result", () => {
  assert.deepEqual(historyRecord([{ cycle: 2024, a: 1 }, { cycle: 2026, a: 2 }], 2026), { cycle: 2026, a: 2 });
  assert.deepEqual(historyRecord([{ a: 1 }, { a: 2 }], 2026), { a: 1 });
  assert.equal(historyRecord([], 2026), undefined);
  assert.equal(historyRecord(null, 2026), undefined);
});

test("jfc queue: never checked first, then stale oldest first, fresh ones left out", () => {
  const now = Date.UTC(2026, 11, 13);
  const day = 86_400_000;
  const checked = new Map([["C00000002", now - 40 * day], ["C00000003", now - 5 * day], ["C00000004", now - 90 * day]]);
  assert.deepEqual(jfcQueue(["C00000001", "C00000002", "C00000003", "C00000004", "C00000005"], checked, now, 30), ["C00000001", "C00000005", "C00000004", "C00000002"]);
  assert.deepEqual(jfcQueue([], checked, now, 30), []);
});

test("the jobs keep reading the cycle that just ended through March of an odd year", () => {
  const d = (x: string) => new Date(x + "T12:00:00Z");
  assert.equal(readingCycle(d("2026-12-31")), 2026);
  assert.equal(readingCycle(d("2027-01-01")), 2026);
  assert.equal(readingCycle(d("2027-03-31")), 2026);
  assert.equal(readingCycle(d("2027-04-01")), 2028);
  assert.equal(readingCycle(d("2028-01-15")), 2028);
  assert.equal(readingCycle(d("2029-02-01")), 2028);
});
