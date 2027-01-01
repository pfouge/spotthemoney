// Lobbyist contributions, LD-203 (web/src/lib/lobbygifts.ts). Run: npx tsx --test scripts/lobbygifts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { payeeMap } from "../web/src/lib/campaign";
import { honoreeName, buildMemberIndex, memberForItem, countedFilings, sentenceCase, periodLabel, periodRank, nameKey, shareText, shownYear, headlinePeriods } from "../web/src/lib/lobbygifts";

const idx = buildMemberIndex([
  { slug: "jordan-whitfield", fullName: "Jordan Whitfield", firstName: "Jordan", lastName: "Whitfield" },
  { slug: "elena-marsh", fullName: "Elena Marsh", firstName: "Elena", lastName: "Marsh" },
  { slug: "pat-lee-1", fullName: "Pat Lee", firstName: "Pat", lastName: "Lee" },
  { slug: "pat-lee-2", fullName: "Pat Lee", firstName: "Pat", lastName: "Lee" },
  { slug: "samuel-okafor", fullName: "Samuel R. Okafor", firstName: "Samuel", lastName: "Okafor" },
]);
const m = (honoree: string | null) => memberForItem({ honoree }, idx);

test("honoreeName removes titles and bracket tags", () => {
  assert.equal(honoreeName("The Honorable Mike Flood"), "Mike Flood");
  assert.equal(honoreeName("Rep. Elena Marsh"), "Elena Marsh");
  assert.equal(honoreeName("Senator Priya Lindqvist"), "Priya Lindqvist");
  assert.equal(honoreeName("Elena Marsh [Leadership PAC]"), "Elena Marsh");
  assert.equal(honoreeName("Elena Marsh (D-TX)"), "Elena Marsh");
});

test("several people or nothing gives null", () => {
  assert.equal(honoreeName("Samuel Okafor and Elena Marsh"), null);
  assert.equal(honoreeName("A Smith; B Jones"), null);
  assert.equal(honoreeName("A Smith, B Jones, C Park"), null);
  assert.equal(honoreeName(""), null);
  assert.equal(honoreeName(null), null);
  assert.equal(honoreeName("Dr. Jordan Whitfield <\"friend\"> & guests"), null);
});

test("member match: exact form, title, bracket tag", () => {
  assert.equal(m("Jordan Whitfield"), "jordan-whitfield");
  assert.equal(m("The Honorable Jordan Whitfield"), "jordan-whitfield");
  assert.equal(m("Elena Marsh [Leadership PAC]"), "elena-marsh");
  assert.equal(m("jordan   whitfield"), "jordan-whitfield");
});

test("first plus last matches where a middle initial is on the roster", () => {
  assert.equal(m("Samuel Okafor"), "samuel-okafor");
  assert.equal(m("Hon. Samuel R. Okafor"), "samuel-okafor");
});

test("must NOT match: surname alone, two people, an unknown name, a shared name", () => {
  assert.equal(m("Whitfield"), null);
  assert.equal(m("Marsh"), null);
  assert.equal(m("Samuel Okafor and Elena Marsh"), null);
  assert.equal(m("Priya Lindqvist"), null);
  assert.equal(m("Pat Lee"), null);
  assert.equal(m(null), null);
});

test("the payee never matches without a committee map (rule a is not applied)", () => {
  assert.equal(memberForItem({ honoree: null, payee: "WHITFIELD FOR CONGRESS" }, idx), null);
});

const committees = payeeMap([
  { name: "Whitfield for Congress", slug: "jordan-whitfield" },
  { name: "Marsh for California, Inc.", slug: "elena-marsh" },
  { name: "Shared Name Committee", slug: "pat-lee-1" },
  { name: "SHARED NAME COMMITTEE", slug: "pat-lee-2" }, // a name two members share maps to nobody
]);
const mp = (honoree: string | null, payee: string | null) => memberForItem({ honoree, payee }, idx, committees);

test("payee rule: an exact committee name (case and ending ignored) matches its member", () => {
  assert.equal(mp(null, "WHITFIELD FOR CONGRESS"), "jordan-whitfield");
  assert.equal(mp("N/A", "Marsh for California, Inc."), "elena-marsh");
  assert.equal(mp("", "whitfield for congress"), "jordan-whitfield");
});

test("payee rule: a near name, an unknown payee or a shared name matches nobody", () => {
  assert.equal(mp(null, "WHITFIELD FOR CONGRESS VICTORY FUND"), null);
  assert.equal(mp(null, "Marsh"), null);
  assert.equal(mp(null, "Some Other Committee"), null);
  assert.equal(mp(null, "Shared Name Committee"), null);
  assert.equal(mp(null, null), null);
});

test("payee rule: the honoree wins over the payee", () => {
  assert.equal(mp("Elena Marsh", "Whitfield for Congress"), "elena-marsh");
});

test("amended filings: the newest posting counts per registrant, lobbyist, year and period", () => {
  const f = (uuid: string, posted: string, extra: object = {}) => ({ uuid, posted, registrantId: 1, lobbyist: "A", year: 2026, period: "Mid-Year (Jan 1 - Jun 30)", ...extra });
  const s = countedFilings([f("a", "2026-08-01"), f("b", "2026-09-01"), f("c", "2026-09-01", { lobbyist: "B" }), f("d", "2026-09-05", { period: "Year-End (Jul 1 - Dec 31)" })]);
  assert.deepEqual([...s].sort(), ["b", "c", "d"]);
});

test("labels keep the API's mixed case", () => {
  assert.equal(periodLabel("Mid-Year (Jan 1 - Jun 30)"), "Mid-Year (Jan 1 - Jun 30)");
  assert.equal(sentenceCase("FECA"), "FECA");
  assert.equal(sentenceCase("HONORARY_ITEM"), "Honorary item");
  assert.equal(sentenceCase(null), "(not stated)");
  assert.ok(periodRank("Mid-Year (Jan 1 - Jun 30)") !== periodRank("Year-End (Jul 1 - Dec 31)"));
  assert.equal(nameKey("Rep. O'Brien"), "rep obrien");
});

test("match share wording has no forbidden words", () => {
  const s = shareText({ items: 10, matched: 3 });
  assert.ok(!/bought|in exchange|influence|after receiving/i.test(s));
});

test("the shown year is the newest with a real share of the year before, not a stray report", () => {
  const P = (year: number, items: number) => ({ year, items });
  // 2027-01-01: one report for 2027 with no items; 2026 has two periods
  assert.equal(shownYear([P(2027, 0), P(2026, 624), P(2026, 87629), P(2025, 65347), P(2025, 76411)]), 2026);
  // a handful of early items for the new year do not switch the tables
  assert.equal(shownYear([P(2027, 12), P(2026, 88253), P(2025, 141758)]), 2026);
  // once the new year's reports arrive it is shown
  assert.equal(shownYear([P(2027, 5000), P(2026, 88253)]), 2027);
  // the first year on file has nothing before it
  assert.equal(shownYear([P(2025, 3)]), 2025);
  assert.equal(shownYear([P(2025, 0)]), 2025);
  assert.equal(shownYear([]), null);
  // a gap year: nothing on file for the year before
  assert.equal(shownYear([P(2027, 1), P(2025, 9000)]), 2027);
});

test("headline periods: the newest with an item; a period that has just opened is passed over", () => {
  const P = (year: number, period: string, items: number) => ({ year, period, items });
  const all = [P(2027, "mid_year", 0), P(2026, "year_end", 624), P(2026, "mid_year", 87629), P(2025, "year_end", 65347)];
  assert.deepEqual(headlinePeriods(all).map((p) => `${p.year}-${p.period}`), ["2026-year_end", "2026-mid_year"]);
  assert.deepEqual(headlinePeriods(all, 1).map((p) => p.year), [2026]);
  // once the new period has items it leads again
  assert.deepEqual(headlinePeriods([P(2027, "mid_year", 3), ...all.slice(1)]).map((p) => `${p.year}-${p.period}`), ["2027-mid_year", "2026-year_end"]);
  // nothing has an item: the newest as they are; and an empty list stays empty
  assert.deepEqual(headlinePeriods([P(2027, "mid_year", 0), P(2026, "year_end", 0)]).map((p) => p.year), [2027, 2026]);
  assert.deepEqual(headlinePeriods([]), []);
});
