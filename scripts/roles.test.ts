// The order of a member's congressional roles (web/src/lib/flagship-core.ts, orderRoles). Run:
//   npx tsx --test scripts/roles.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderRoles, type Role } from "../web/src/lib/flagship-core";

const role = (o: Partial<Role>): Role => ({
  kind: "congress", chamber: "house", state: "OK", district: "1", party: "Republican",
  companyId: null, officerTitle: null, isDirector: null, validFrom: null, validTo: null, ...o,
});
const first = (roles: Role[], today = "2027-01-01") => orderRoles(roles, today).find((r) => r.kind === "congress")!;

test("a member who moved from the House to the Senate: the Senate seat is the one the pages read", () => {
  const house = role({ chamber: "house", validFrom: "2019-01-03", validTo: "2026-11-30" });
  const senate = role({ chamber: "senate", district: null, validFrom: "2026-12-01", validTo: "2033-01-03" });
  assert.equal(first([house, senate]).chamber, "senate");
  assert.equal(first([senate, house]).chamber, "senate");
  // The Senate role with no end date on file is still the open one.
  assert.equal(first([house, role({ chamber: "senate", validFrom: "2026-12-01" })]).chamber, "senate");
});

test("two roles both left open (the roster has not closed the old one yet): the later start wins", () => {
  const house = role({ chamber: "house", validFrom: "2019-01-03" });
  const senate = role({ chamber: "senate", validFrom: "2026-12-01" });
  assert.equal(first([house, senate]).chamber, "senate");
});

test("a former member with two ended roles: the one that ended last", () => {
  const house = role({ chamber: "house", validFrom: "2011-01-05", validTo: "2015-01-03" });
  const senate = role({ chamber: "senate", validFrom: "2015-01-06", validTo: "2026-07-11" });
  assert.equal(first([house, senate]).chamber, "senate");
});

test("a role that ends today is still open today; one that ended yesterday is not", () => {
  const a = role({ chamber: "house", validFrom: "2019-01-03", validTo: "2027-01-01" });
  const b = role({ chamber: "senate", validFrom: "2015-01-03", validTo: "2026-12-31" });
  assert.equal(first([b, a]).chamber, "house");
});

test("one congress role, or none: nothing moves, and the same list comes back", () => {
  const one = [role({})];
  assert.equal(orderRoles(one, "2027-01-01"), one);
  const insider: Role = { ...role({}), kind: "insider", chamber: null, companyId: 7 };
  const only = [insider];
  assert.equal(orderRoles(only, "2027-01-01"), only);
});

test("insider roles keep their places; only the congress roles change places among themselves", () => {
  const insider: Role = { ...role({}), kind: "insider", chamber: null, companyId: 7 };
  const house = role({ chamber: "house", validTo: "2026-11-30" });
  const senate = role({ chamber: "senate", validFrom: "2026-12-01" });
  const out = orderRoles([house, insider, senate], "2027-01-01");
  assert.deepEqual(out.map((r) => r.kind === "insider" ? "insider" : r.chamber), ["senate", "insider", "house"]);
});

test("timestamps are read by their date", () => {
  const house = role({ chamber: "house", validTo: "2026-11-30 00:00:00+00" });
  const senate = role({ chamber: "senate", validFrom: "2026-12-01 00:00:00+00" });
  assert.equal(first([house, senate]).chamber, "senate");
});
