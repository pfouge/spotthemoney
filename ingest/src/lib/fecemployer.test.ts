// Offline tests for the by-employer readers (no network, no database). Run:
//   npx tsx --test ingest/src/lib/fecemployer.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFecId, currentCycle, employerUrl, hasEmployerShape, jfcIds, parseEmployerItem, sponsorIds } from "./fecemployer.js";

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

test("jfc ids: the key counts as seen even when empty; a missing key is reported", () => {
  assert.deepEqual(jfcIds({ jfc_committee: [{ joint_committee_id: "c00900001" }, { joint_committee_id: "x" }] }), { ids: ["C00900001"], hasKey: true });
  assert.deepEqual(jfcIds({ jfc_committee: [] }), { ids: [], hasKey: true });
  assert.deepEqual(jfcIds({ jfc_committee: null }), { ids: [], hasKey: true });
  assert.deepEqual(jfcIds({ name: "x" }), { ids: [], hasKey: false });
});
