import test from "node:test";
import assert from "node:assert/strict";
import {
  STRENGTH, LARGE_BUY_MIN, SETUP_WINDOW_DAYS, SETUP_HOME_N, SETUP_BUYERS_SHOWN, SENATE_BEHIND_NOTE, buildSetups, buyerFacts, chamberLine, groupStake, rolePoints, rolesText, stakeGrowth, stakeText, strength, strengthParts,
} from "../web/src/lib/setups";
import type { NRow } from "../web/src/lib/notable";

let n = 0;
const REAL: NRow["cls"] = { kind: "buy", excl: null };
function row(o: Partial<NRow> = {}): NRow {
  n++;
  return {
    id: n, personId: n, name: `Person ${n}`, path: `/insiders/p${n}/`, role: "Director", companyKey: "c1", company: "Acme", ticker: "ACME", stockPath: "/stocks/acme/",
    source: "sec_form4", code: "P", side: "buy", isDerivative: false, is10b51: false, jointOf: null, isPublished: true,
    txnDate: "2026-11-10", disclosedAt: "2026-11-12", value: 50_000, shares: 1000, price: 50, ownedAfter: 11_000, amountLow: null, change: 10, cls: REAL,
    valueLabel: "$50K", subLabel: "", changeLabel: "", srcUrl: `https://www.sec.gov/f${n}`, srcLabel: "Form 4", ...o,
  };
}
const cong = (o: Partial<NRow> = {}) => row({ source: "house_ptr", code: null, cls: null, shares: null, price: null, ownedAfter: null, change: null, role: "Rep. D-AZ-4", amountLow: 15_001, value: 50_000, valueLabel: "$15,001 – $50,000", path: "/congress/x/", ...o });
const co = (k: string, o: Partial<NRow> = {}) => row({ companyKey: k, ticker: k.toUpperCase(), company: `Co ${k}`, stockPath: `/stocks/${k}/`, ...o });
const BUILT = "2026-11-15";

test("constants are the published ones", () => {
  assert.deepEqual([STRENGTH.DOLLARS_FLOOR, STRENGTH.DOLLARS_FULL, STRENGTH.BUYERS_FULL, STRENGTH.STAKE_CAP_PCT, STRENGTH.STAKE_FULL_PCT], [100_000, 10_000_000, 8, 100, 50]);
  assert.deepEqual([STRENGTH.ROLE_CHIEF, STRENGTH.ROLE_OFFICER, STRENGTH.ROLE_DIRECTOR, STRENGTH.ROLE_OTHER, STRENGTH.ROLE_TOP], [1, 0.7, 0.4, 0.2, 3]);
  assert.deepEqual([SETUP_WINDOW_DAYS, LARGE_BUY_MIN, SETUP_HOME_N, SETUP_BUYERS_SHOWN], [30, 500_000, 10, 4]);
});

test("role points: chiefs and presidents, other officers, directors, owners", () => {
  for (const r of ["Chief Executive Officer", "President and CEO", "EVP & CFO", "Chief Financial Officer", "President", "Co-President", "Principal Financial Officer"]) assert.equal(rolePoints(r), 1, r);
  for (const r of ["Vice President", "Senior Vice-President, Sales", "EVP", "General Counsel", "Chairman"]) assert.equal(rolePoints(r), 0.7, r);
  assert.equal(rolePoints("Director"), 0.4);
  assert.equal(rolePoints("Insider"), 0.2); assert.equal(rolePoints("10% Owner"), 0.2);
  assert.equal(rolesText(["Director", "Chief Financial Officer", "Director", "CEO"]), "CEO, CFO, 2 directors");
});

test("stake growth: percent of what was held before, new position, or unknown", () => {
  const r = (shares: number | null, ownedAfter: number | null, txnDate = "2026-11-10") => ({ shares, ownedAfter, txnDate });
  assert.equal(stakeGrowth([r(100, 1100)]), 10);
  assert.equal(stakeGrowth([r(100, 100)]), "new");
  assert.equal(stakeGrowth([r(100, 1100, "2026-11-09"), r(100, 1200)]), 20, "the holding after the last purchase, less everything bought");
  assert.equal(stakeGrowth([r(100, null)]), null);
  assert.equal(stakeGrowth([r(null, 500)]), null);
  assert.equal(stakeGrowth([r(1000, 400)]), null, "more bought than held afterwards: several accounts, unknown");
  assert.deepEqual([stakeText(8.2), stakeText("new"), stakeText(null), stakeText(0.2), stakeText(250), stakeText(100, true)], ["+8%", "new position", "—", "+<1%", "+250%", "+100% or more"]);
});

test("each part of the order is capped at 1 and floored at 0", () => {
  const one = (v: number, s: number | "new" | null = null, r = "Director") => ({ v, s, r });
  assert.equal(strengthParts([one(50_000)]).dollars, 0);
  assert.equal(strengthParts([one(100_000)]).dollars, 0);
  assert.equal(strengthParts([one(1_000_000)]).dollars, 0.5);
  assert.equal(strengthParts([one(900_000_000)]).dollars, 1);
  assert.equal(strengthParts([one(1)]).buyers, 0);
  assert.equal(strengthParts(Array.from({ length: 20 }, () => one(1))).buyers, 1);
  assert.equal(strengthParts([one(1, null, "CEO"), one(1, null, "CFO"), one(1), one(1), one(1)]).roles, (1 + 1 + 0.4) / 3, "the three highest");
  assert.equal(strengthParts([one(1, null, "CEO"), one(1)]).roles, 0.7, "all of them when fewer than three");
  assert.equal(strengthParts([one(1, 5_000)]).stake, 1);
  assert.equal(strengthParts([one(1, null)]).stake, 0);
  assert.equal(strength([]), 0);
});

test("a tiny holding that doubled does not outweigh a large buyer who added little", () => {
  const buyers = [{ v: 10_000, s: 900 as const, r: "Director" }, { v: 990_000, s: 2, r: "Director" }];
  assert.equal(groupStake(buyers), (10_000 * 100 + 990_000 * 2) / 1_000_000);
  assert.equal(groupStake([{ v: 1, s: null }, { v: 5, s: "new" }]), "new", "a buyer with nothing on file is left out");
  assert.equal(groupStake([{ v: 1, s: null }]), null);
});

test("buyers are one line each, largest first", () => {
  const f = buyerFacts([row({ personId: 1, name: "A", value: 10 }), row({ personId: 2, name: "B", value: 100 }), row({ personId: 1, name: "A", value: 20 })]);
  assert.deepEqual(f.map((b) => [b.n, b.v]), [["B", 100], ["A", 30]]);
});

test("cluster setup needs $100,000; large buy needs $500,000 from one insider", () => {
  const three = (k: string, v: number) => [1, 2, 3].map((i) => co(k, { personId: i * 10 + Number(k.slice(1)), value: v }));
  const s = buildSetups([...three("c1", 40_000), ...three("c2", 30_000), co("c3", { value: 500_000 }), co("c4", { value: 499_999 }), co("c5", { personId: 900, value: 250_000 }), co("c5", { personId: 900, value: 250_000 })], BUILT);
  assert.deepEqual(s.list.map((x) => [x.tk, x.reasons]).sort(), [["C1", ["cluster"]], ["C3", ["large"]], ["C5", ["large"]]]);
  assert.equal(s.list[0]!.px, null);
});

test("insiders and Congress: both bought, judged by disclosure date", () => {
  const ins = co("c1", { value: 20_000 });
  assert.equal(buildSetups([ins], BUILT).list.length, 0, "a small insider buy alone is no setup");
  const both = buildSetups([ins, cong({ companyKey: "c1", name: "Rep A", txnDate: "2026-09-01", disclosedAt: "2026-11-14" })], BUILT).list;
  assert.deepEqual(both.map((x) => x.reasons), [["congress"]], "an old trade disclosed in the window counts");
  assert.deepEqual(both[0]!.members, [{ n: "Rep A", p: "/congress/x/", range: "$15,001 – $50,000", d: "2026-11-14" }]);
  assert.equal(both[0]!.filed, "2026-11-14"); assert.equal(both[0]!.v, 20_000);
  assert.equal(both[0]!.form4, ins.srcUrl);
  const old = cong({ companyKey: "c1", txnDate: "2026-09-01", disclosedAt: "2026-09-20" });
  assert.equal(buildSetups([ins, old], BUILT).list.length, 0, "disclosed before the window");
  assert.equal(buildSetups([ins, cong({ companyKey: "c1", side: "sell", disclosedAt: "2026-11-14" })], BUILT).list.length, 0, "purchases only");
  assert.equal(buildSetups([cong({ companyKey: "c1", disclosedAt: "2026-11-14" })], BUILT).list.length, 0, "Congress alone is no setup");
});

test("a stock with two reasons appears once with both labels", () => {
  const rows = [1, 2, 3].map((i) => co("c1", { personId: i, value: 600_000 }));
  const s = buildSetups([...rows, cong({ companyKey: "c1", disclosedAt: "2026-11-14" })], BUILT);
  assert.equal(s.list.length, 1);
  assert.deepEqual(s.list[0]!.reasons, ["cluster", "large", "congress"]);
  assert.equal(s.list[0]!.v, 1_800_000); assert.equal(s.list[0]!.buyers.length, 3);
});

test("three option-exercise purchases and one real buyer: no cluster, but a large buy", () => {
  const ex = [1, 2, 3].map((i) => co("c1", { personId: i, value: 900_000, cls: { kind: "buy", excl: "option_exercise" } }));
  const real = co("c1", { personId: 4, name: "Real", value: 600_000 });
  const s = buildSetups([...ex, real], BUILT);
  assert.deepEqual(s.list.map((x) => [x.reasons, x.v, x.buyers.map((b) => b.n)]), [[["large"], 600_000, ["Real"]]]);
});

test("only buys disclosed in the window count, and the window runs from the newest filing", () => {
  const s = buildSetups([co("c1", { value: 600_000, txnDate: "2026-09-01", disclosedAt: "2026-09-02" }), co("c2", { value: 600_000 })], BUILT);
  assert.deepEqual([s.newest, s.since, s.list.map((x) => x.tk)], ["2026-11-12", "2026-10-14", ["C2"]]);
});

test("order: strength, then newest filing, then larger total", () => {
  const big = co("c1", { value: 5_000_000, role: "CEO" }), small = co("c2", { value: 600_000 });
  assert.deepEqual(buildSetups([small, big], BUILT).list.map((x) => x.tk), ["C1", "C2"]);
  // past the dollar cap both have the same strength
  const a = co("c3", { value: 20_000_000, disclosedAt: "2026-11-12" }), b = co("c4", { value: 30_000_000, disclosedAt: "2026-11-12" }), c = co("c5", { value: 20_000_000, disclosedAt: "2026-11-13" });
  assert.deepEqual(buildSetups([a, b, c], BUILT).list.map((x) => x.tk), ["C5", "C4", "C3"]);
});

test("chamber line: both dates, and the note only when the Senate is more than 14 days old", () => {
  assert.equal(chamberLine("2026-11-30", "2026-11-17", "2026-12-01"), "House reports through Nov 30, 2026. Senate reports through Nov 17, 2026.");
  assert.equal(chamberLine("2026-11-30", "2026-11-16", "2026-12-01"), `House reports through Nov 30, 2026. Senate reports through Nov 16, 2026. ${SENATE_BEHIND_NOTE}`);
  assert.equal(chamberLine("2026-11-30", null, "2026-12-01"), "House reports through Nov 30, 2026.");
  assert.equal(chamberLine(null, null, "2026-12-01"), "");
});
