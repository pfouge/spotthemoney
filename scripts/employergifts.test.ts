// Employer gifts rules (web/src/lib/employergifts.ts, employergifts-view.ts). Run:
//   npx tsx --test scripts/employergifts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chooseCycle, employerKey, isNonEmployerKey, isCredited, creditedCommittees, creditWording, gateFor, buildMatcher, GiftAggregator, finishCycle, bucketOf, mostUsedSpelling,
  CREDIT_ROLES, CREDIT_SINGLE_MEMBER_JFC, EMPLOYER_ALIASES, BLOCKED_KEYS, hubShown, emptyEmployerGifts, employerLog, type MemberInfo, type PageCompany, type EmployerGifts,
} from "../web/src/lib/employergifts";
import { isViewHash, parseHash, toHash, groupHref, chartRowsFor, packCycle, findGroup } from "../web/src/lib/employergifts-view";

test("employerKey sets spelling aside", () => {
  const want: [string, string][] = [
    ["ANTHROPIC PBC", "ANTHROPIC"], ["Anthropic, PBC", "ANTHROPIC"], ["MICROSOFT CORPORATION", "MICROSOFT"], ["GOOGLE, LLC", "GOOGLE"], ["Google LLC", "GOOGLE"],
    ["NOT-EMPLOYED", "NOT EMPLOYED"], ["N/A", "N A"], ["AT&T", "AT AND T"], ["AT&T Inc.", "AT AND T"], ["Johnson & Johnson", "JOHNSON AND JOHNSON"],
    ["JPMorgan Chase & Co.", "JPMORGAN CHASE"], ["Coca-Cola USA", "COCA COLA"], ["", ""], [null as unknown as string, ""], ["  Exxon   Mobil  ", "EXXON MOBIL"],
  ];
  for (const [a, b] of want) assert.equal(employerKey(a), b, a);
  assert.equal(employerKey("PBC"), "PBC", "a lone suffix word stays");
  assert.equal(employerKey("Acme (USA)"), "ACME");
});
test("employerKey is idempotent on every alias key", () => {
  for (const k of Object.keys(EMPLOYER_ALIASES)) assert.equal(employerKey(k), k, k);
});
test("non-employer keys", () => {
  for (const s of ["RETIRED", "Not Employed", "N/A", "NONE", "Self-Employed", "self employed", "SELF", "Information requested per best efforts", "INFORMATION REQUESTED", "Homemaker", "Unemployed", "student", "Attorney", "Physician", "null", "NA", ""]) assert.ok(isNonEmployerKey(employerKey(s)), s);
  for (const s of ["Google", "Selfridge", "Informationweek", "Retired Teachers Association"]) assert.ok(!isNonEmployerKey(employerKey(s)), s);
});
test("aliases are well formed: keys are keys, none is a non-employer or blocked", () => {
  for (const [k, t] of Object.entries(EMPLOYER_ALIASES)) { assert.ok(!isNonEmployerKey(k), k); assert.ok(!BLOCKED_KEYS.includes(k), k); assert.match(t, /^[A-Z]{1,5}$/, t); }
});

test("the credit rule: roles and the single-member JFC switch", () => {
  assert.deepEqual([...CREDIT_ROLES], ["principal", "leadership"]);
  assert.equal(CREDIT_SINGLE_MEMBER_JFC, false);
  assert.ok(isCredited({ committeeId: "C1", personId: 1, role: "principal", membersInJfc: null }));
  assert.ok(isCredited({ committeeId: "C2", personId: 1, role: "leadership", membersInJfc: null }));
  assert.ok(!isCredited({ committeeId: "C3", personId: 1, role: "jfc", membersInJfc: 1 }), "with the constant false a JFC is never credited");
  assert.ok(!isCredited({ committeeId: "C3", personId: 1, role: "jfc", membersInJfc: 2 }));
});
test("creditWording follows the constant", () => {
  const a = creditWording(false), b = creditWording(true);
  assert.notEqual(a.long, b.long);
  assert.match(a.long, /Joint fundraising committees are not counted/);
  assert.match(b.long, /only member of Congress/);
  assert.match(b.long, /two or more members is credited to none/);
  assert.match(a.short, /campaign committee and any leadership PAC/);
  assert.match(b.short, /joint fundraising committee/);
  assert.match(a.to("Jordan Whitfield"), /^to Jordan Whitfield's campaign committee and any leadership PAC/);
  assert.doesNotMatch(a.to("X"), /joint fundraising/);
  assert.match(b.to("X"), /joint fundraising committee that lists only the member/);
});
test("a committee two members would share is credited to nobody", () => {
  const r = creditedCommittees([
    { committeeId: "C1", personId: 1, role: "principal", membersInJfc: null },
    { committeeId: "C2", personId: 1, role: "leadership", membersInJfc: null },
    { committeeId: "C2", personId: 2, role: "leadership", membersInJfc: null },
    { committeeId: "C9", personId: 1, role: "jfc", membersInJfc: 2 },
  ]);
  assert.deepEqual(r.ids, ["C1", "C2"]);
  assert.equal(r.shared, 1);
  assert.deepEqual([...r.credit.keys()], ["C1"]);
});

test("the gate: every credited committee read, partial is not", () => {
  const ids = ["C1", "C2", "C3", "C4"];
  const chk = [{ committeeId: "C1", cycle: 2026, status: "complete" }, { committeeId: "C2", cycle: 2026, status: "capped" }, { committeeId: "C3", cycle: 2026, status: "empty" }, { committeeId: "C4", cycle: 2024, status: "complete" }];
  assert.deepEqual(gateFor(ids, chk, 2026), { cycle: 2026, committees: 4, read: 3, capped: 1, ok: false });
  const all = [...chk, { committeeId: "C4", cycle: 2026, status: "complete" }];
  assert.equal(gateFor(ids, all, 2026).ok, true);
  assert.equal(gateFor(ids, [...chk, { committeeId: "C4", cycle: 2026, status: "partial" }], 2026).ok, false);
  assert.equal(gateFor([], all, 2026).ok, false, "no committee, nothing shown");
  // a weekly re-read stopped on the time budget does not hide the page once the committee was read in full
  assert.equal(gateFor(ids, [...chk, { committeeId: "C4", cycle: 2026, status: "partial", fullRead: true }], 2026).ok, true);
});

const cos: PageCompany[] = [
  { id: 1, name: "MICROSOFT CORP", path: "/stocks/msft/", ticker: "MSFT" },
  { id: 2, name: "ADVANCED MICRO DEVICES INC", path: "/stocks/amd/", ticker: "AMD" },
  { id: 3, name: "TWIN INC", path: "/companies/twin-inc/", ticker: null },
  { id: 4, name: "TWIN CORP", path: "/companies/twin-corp/", ticker: null },
];
const byTicker = (t: string) => cos.find((c) => c.ticker === t) ?? null;
test("matching: alias, then exact name; two companies with one key match neither; blocked never", () => {
  const m = buildMatcher({ aliases: { MICROSOFT: "MSFT", GOOGLE: "GOOGL", ALPHABET: "GOOGL" }, blocked: ["ADVANCED MICRO DEVICES"], companies: cos, byTicker });
  assert.equal(m.match("MICROSOFT")?.id, 1);
  assert.equal(m.match("GOOGLE"), null, "alias to a ticker with no page is dropped");
  assert.deepEqual(m.dropped.map((d) => d.key), ["ALPHABET", "GOOGLE"]);
  assert.deepEqual(m.resolved, [{ key: "MICROSOFT", ticker: "MSFT", companyId: 1 }]);
  assert.equal(m.match("ADVANCED MICRO DEVICES"), null, "blocked");
  assert.equal(m.match("TWIN"), null, "two companies share the key");
  assert.equal(m.match("MICROSOFT CORP"), null, "no prefix or fuzzy matching: the key of a name is MICROSOFT");
  const m2 = buildMatcher({ aliases: {}, blocked: [], companies: cos, byTicker });
  assert.equal(m2.match("ADVANCED MICRO DEVICES")?.id, 2, "exact name key");
});

const info = (id: number, name: string, party: string | null, state = "TX"): MemberInfo => ({ personId: id, name, path: `/congress/${name.toLowerCase().replace(/ /g, "-")}/`, bioguide: `B${id}`, party, chamber: "house", state });
const people = new Map<number, MemberInfo>([[1, info(1, "Ann Red", "R")], [2, info(2, "Bob Blue", "D")], [3, info(3, "Cy Indy", "I")], [4, info(4, "Di Blue", "D")]]);
const credit = new Map([["C1", { personId: 1, role: "principal" }], ["C1L", { personId: 1, role: "leadership" }], ["C2", { personId: 2, role: "principal" }], ["C3", { personId: 3, role: "principal" }], ["C4", { personId: 4, role: "principal" }]]);
const rows = [
  { committeeId: "C1", employer: "ANTHROPIC", total: 3000.1, count: 3 }, { committeeId: "C1", employer: "ANTHROPIC PBC", total: 1000, count: 1 }, { committeeId: "C2", employer: "Anthropic, PBC", total: 500.05, count: 2 },
  { committeeId: "C1L", employer: "ANTHROPIC", total: 700, count: 1 },
  { committeeId: "C1", employer: "GOOGLE", total: 100, count: 1 }, { committeeId: "C2", employer: "GOOGLE, LLC", total: 900, count: 4 }, { committeeId: "C3", employer: "Google LLC", total: 50, count: 1 },
  { committeeId: "C1", employer: "RETIRED", total: 9999, count: 40 }, { committeeId: "C2", employer: "N/A", total: 1, count: 1 },
  { committeeId: "C1", employer: "MICROSOFT CORPORATION", total: 200, count: 1 }, { committeeId: "C4", employer: "MICROSOFT", total: 300, count: 2 },
  { committeeId: "C4", employer: "ADVANCED MICRO DEVICES", total: 40, count: 1 },
  { committeeId: "C3", employer: "REFUNDS INC", total: -20, count: 1 }, { committeeId: "CX", employer: "NOT CREDITED", total: 1e6, count: 1 },
];
const matcher = buildMatcher({ aliases: { MICROSOFT: "MSFT" }, blocked: [], companies: cos, byTicker });
function run(order: typeof rows) { const a = new GiftAggregator(credit); for (const r of order) a.add(r); return finishCycle(a, 2026, people, matcher); }

test("finishCycle: merges spellings, keeps non-employers out, credits members, whole cents", () => {
  const r = run(rows);
  assert.equal(r.nonEmployerCents, 999900 + 100);
  const an = r.all.find((g) => g.key === "ANTHROPIC")!;
  assert.equal(an.cents, 300010 + 100000 + 50005 + 70000);
  assert.equal(an.contributions, 3 + 1 + 2 + 1);
  assert.equal(an.label, "ANTHROPIC", "the most used spelling");
  const ann = an.members.find((m) => m.name === "Ann Red")!;
  assert.deepEqual(ann.via, ["campaign committee", "leadership PAC"]);
  assert.equal(ann.cents, 300010 + 100000 + 70000);
  assert.equal(an.demCents, 50005); assert.equal(an.repCents, 470010); assert.equal(an.otherCents, 0);
  const g = r.all.find((x) => x.key === "GOOGLE")!;
  assert.equal(g.cents, 10000 + 90000 + 5000); assert.equal(g.otherCents, 5000);
  assert.ok(!r.all.some((x) => x.key === "RETIRED" || x.key === "N A"));
  assert.ok(!r.all.some((x) => x.key === "REFUNDS"), "a group with no positive member amount is out");
  assert.ok(!r.all.some((x) => x.key === "NOT CREDITED"), "an uncredited committee is out");
  assert.equal(r.groupCount, 4); // ANTHROPIC, GOOGLE, MICROSOFT (company), ADVANCED MICRO DEVICES (company)
  assert.equal(r.matchedCount, 2);
  const ms = r.byCompany.get(1)!;
  assert.equal(ms.company?.name, "MICROSOFT CORP"); assert.equal(ms.label, "MICROSOFT CORP");
  assert.equal(ms.cents, 20000 + 30000); assert.equal(ms.key, "MICROSOFT", "keyed by the largest of its keys (ties alphabetical)");
  assert.equal(r.byCompany.get(2)!.cents, 4000, "an exact name match");
  assert.deepEqual(r.site.map((x) => x.label), ["MICROSOFT CORP", "ADVANCED MICRO DEVICES INC"]);
  assert.deepEqual(r.all.map((x) => x.key), ["ANTHROPIC", "GOOGLE", "MICROSOFT", "ADVANCED MICRO DEVICES"]);
  assert.equal(r.stats.all.groups, 4); assert.equal(r.stats.site.groups, 2);
  assert.equal(r.stats.all.members, 4); assert.equal(r.stats.site.members, 2);
  const per = r.byPerson.get(1)!;
  assert.equal(per.noneCents, 999900); assert.equal(per.groups[0].key, "ANTHROPIC");
});
test("finishCycle: the order rows arrive in changes nothing", () => {
  const a = run(rows), b = run([...rows].reverse());
  assert.deepEqual(a.all.map((g) => [g.key, g.cents, g.label, g.members.map((m) => [m.personId, m.cents])]), b.all.map((g) => [g.key, g.cents, g.label, g.members.map((m) => [m.personId, m.cents])]));
});
test("spelling ties go to the first alphabetically", () => {
  assert.equal(mostUsedSpelling(new Map([["B CO", 2], ["A CO", 2], ["C CO", 1]])), "A CO");
});
test("party buckets", () => {
  assert.equal(bucketOf("D"), "D"); assert.equal(bucketOf("Democrat"), "D"); assert.equal(bucketOf("R"), "R"); assert.equal(bucketOf("I"), "O"); assert.equal(bucketOf(null), "O");
});

test("the address: pool, group and cycle; a heading hash is a jump link", () => {
  assert.equal(isViewHash("#co=GOOGLE"), true); assert.equal(isViewHash("#pool=all"), true); assert.equal(isViewHash("#top"), false); assert.equal(isViewHash("#x=1"), false);
  assert.deepEqual(parseHash("#co=AT%20AND%20T&pool=all&cycle=2024", [2026, 2024]), { pool: "all", cycle: 2024, co: "AT AND T" });
  assert.deepEqual(parseHash("#cycle=1999&pool=zzz", [2026]), { pool: "site", cycle: null, co: null });
  assert.equal(toHash({ pool: "all", cycle: 2024, co: "AT AND T" }, 2026), "#co=AT%20AND%20T&pool=all&cycle=2024");
  assert.equal(toHash({ pool: "site", cycle: 2026, co: null }, 2026), "");
  assert.equal(groupHref("AT AND T", "all"), "/employer-gifts/#co=AT%20AND%20T&pool=all");
});
test("chart rows: stacked by party, never the buy and sell classes", () => {
  const c = packCycle(run(rows));
  const rs = chartRowsFor(c.all, (n) => `$${Math.round(n)}`, "all");
  assert.equal(rs[0].label, "ANTHROPIC");
  assert.deepEqual(rs[0].segments!.map((s) => s.cls), ["v-c1", "v-c2"]);
  assert.ok(rs.every((r) => !/buy|sell/.test(r.cls) && (r.segments ?? []).every((s) => !/buy|sell/.test(s.cls))));
  assert.ok(rs[0].href!.endsWith("#co=ANTHROPIC&pool=all"));
  assert.equal(findGroup(c, "MICROSOFT")?.company?.name, "MICROSOFT CORP");
  assert.equal(findGroup(c, "NOPE"), null);
});
test("the hub is shown only with a ranked group; the log line", () => {
  const e: EmployerGifts = emptyEmployerGifts();
  assert.equal(hubShown(e), false);
  assert.match(employerLog(e), /^employer gifts: not shown; cycle none; committees 0, read 0/);
  e.gate = { cycle: 2026, committees: 10, read: 7, capped: 0, ok: false };
  assert.match(employerLog(e), /not shown; cycle 2026; committees 10, read 7 \(capped 0\); groups 0 \(matched to companies 0\)/);
  const r = run(rows);
  const s: EmployerGifts = { ...emptyEmployerGifts(), shown: true, cycle: 2026, cycles: [2026], gate: { cycle: 2026, committees: 5, read: 5, capped: 1, ok: true }, results: new Map([[2026, r]]) };
  assert.equal(hubShown(s), true);
  assert.match(employerLog(s), /^employer gifts: shown; cycle 2026; committees 5, read 5 \(capped 1\); groups 4 \(matched to companies 2\); non-employer total \$10,000; top five: ANTHROPIC \$/);
});
test("the CSV holds the largest groups of all employers and every matched group beyond them", () => {
  const filler = Array.from({ length: 510 }, (_, i) => ({ committeeId: "C1", employer: `FILLER EMPLOYER ${String(i).padStart(3, "0")}`, total: 5000 + i, count: 1 }));
  const r = run([...rows, ...filler]);
  assert.equal(r.csv.filter((g) => !g.company).length, 500, "the 500 largest groups, none of them matched here");
  assert.deepEqual(r.csv.filter((g) => g.company).map((g) => g.label), ["MICROSOFT CORP", "ADVANCED MICRO DEVICES INC"], "matched groups below the 500 are kept");
  assert.equal(new Set(r.csv.map((g) => g.key)).size, r.csv.length, "one row set per group");
  for (let i = 1; i < r.csv.length; i++) assert.ok(r.csv[i - 1].cents >= r.csv[i].cents, "largest first");
  assert.equal(r.csv.filter((g) => g.company).reduce((a, g) => a + g.cents, 0), r.stats.site.cents, "the site pool can be recounted from the CSV");
});

test("the cycle shown is the newest fully read one with real money in it", () => {
  const c = (o: Record<number, number>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
  // 1 January of an odd year: the new cycle is not fully read, so it is not among the passing ones
  assert.equal(chooseCycle([2026], c({ 2026: 9_000_000_00 })), 2026);
  // the new cycle has been read in full but holds almost nothing yet
  assert.equal(chooseCycle([2028, 2026], c({ 2028: 1_000_00, 2026: 9_000_000_00 })), 2026);
  assert.equal(chooseCycle([2026, 2028], c({ 2028: 0, 2026: 9_000_000_00 })), 2026);
  // once it holds 5% of the cycle before, it is the one shown
  assert.equal(chooseCycle([2028, 2026], c({ 2028: 450_000_00, 2026: 9_000_000_00 })), 2028);
  // a first cycle with anything in it is shown; nothing passing shows nothing
  assert.equal(chooseCycle([2026], c({ 2026: 1 })), 2026);
  assert.equal(chooseCycle([2026], c({})), 2026);
  assert.equal(chooseCycle([], c({})), null);
});
