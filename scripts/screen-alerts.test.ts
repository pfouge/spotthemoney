// Saved screens in the morning email: the screener's own rules, loaded the way the job loads them.
//   npx tsx --test scripts/screen-alerts.test.ts
// "One email" and "sent once" against a database: scripts/verify-journal-db.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { screenerRules } from "../ingest/src/jobs/alerts_morning";
import { composeMorning, morningSubject, parseScreenerFile, screenKey, screenMatches, SCREEN_ROWS_LISTED, SETUPS_MAX_AGE_HOURS, type SavedScreen } from "../ingest/src/lib/morning";
import { packStocks, parseHash, stockScreen } from "../web/src/lib/stockscreen";

const now = new Date("2027-01-04T12:00:00Z");
const congress = (ticker: string, disclosedAt: string, side = "buy") => ({
  key: ticker, ticker, side, disclosedAt, low: 1001, high: 15000, member: { id: 1, n: "Rep A", p: "/congress/rep-a/", ch: "house" as const, pa: "D" as const },
});
const file = (rows: ReturnType<typeof congress>[]) => JSON.parse(JSON.stringify(packStocks({
  built: "2027-01-04", insider: [], congress: rows,
  meta: (key) => ({ ticker: key, alt: [], company: `${key} <Co>`, href: `/stocks/${key.toLowerCase()}/`, division: null }),
})));
const screen = (o: Partial<SavedScreen> = {}): SavedScreen => ({ id: "11111111-1111-1111-1111-111111111111", name: "Congress buys", screen: "#who=cb", since: new Date("2027-01-01T15:00:00Z"), ...o });
const compose = (sections: ReturnType<typeof screenMatches>, morning: boolean) =>
  composeMorning({ setups: [], items: [], screens: sections, morning, since: "2026-12-06", stocksOnly: true, site: "https://x.test", unsubToken: "ab".repeat(32) });

test("the data file: too old or not the screener's file is refused", () => {
  const f = file([congress("ABC", "2027-01-03")]);
  assert.ok(parseScreenerFile(f, now));
  assert.equal(parseScreenerFile(f, new Date(Date.parse("2027-01-04T00:00:00Z") + (SETUPS_MAX_AGE_HOURS + 1) * 3_600_000)), null);
  assert.equal(parseScreenerFile({ ...f, stocks: "no" }, now), null);
  assert.equal(parseScreenerFile(null, now), null);
});

test("matches are the page's rows, newest first, new since the alert was turned on, and sent once", async () => {
  const rules = await screenerRules();
  const data = parseScreenerFile(file([congress("ABC", "2027-01-03"), congress("OLD", "2026-12-20"), congress("SLD", "2027-01-03", "sell"), congress("NEW", "2027-01-04")]), now)!;
  const [sec] = screenMatches(rules, data, [screen()], new Set());
  assert.deepEqual(sec!.rows.map((r) => r.t), ["NEW", "ABC"], "not the sale, not what was public before the alert");
  const page = stockScreen(data as never, parseHash("#who=cb")).rows.map((r) => r.t);
  assert.ok(sec!.rows.every((r) => page.includes(r.t)), "every emailed stock is on the screen's page");
  const sent = new Set(sec!.keys);
  assert.equal(sent.has(screenKey(screen().id, "ABC", "2027-01-03")), true);
  assert.deepEqual(screenMatches(rules, data, [screen()], sent), [], "never twice");
  const later = parseScreenerFile(file([congress("ABC", "2027-01-04")]), now)!;
  assert.deepEqual(screenMatches(rules, later, [screen()], sent)[0]!.rows.map((r) => r.t), ["ABC"], "a newer public date is a new match");
});

test("two screens make one email, with a capped list and the rest counted", async () => {
  const rules = await screenerRules();
  const many = Array.from({ length: SCREEN_ROWS_LISTED + 3 }, (_, i) => congress(`T${String.fromCharCode(65 + i)}`, "2027-01-03"));
  const data = parseScreenerFile(file(many), now)!;
  const sections = screenMatches(rules, data, [screen(), screen({ id: "2".repeat(8), name: "<All>", screen: "" })], new Set());
  assert.equal(sections.length, 2);
  assert.equal(sections[0]!.rows.length, SCREEN_ROWS_LISTED);
  assert.equal(sections[0]!.keys.length, SCREEN_ROWS_LISTED + 3);
  const e = compose(sections, false);
  assert.equal(e.itemCount, 2 * (SCREEN_ROWS_LISTED + 3));
  assert.equal(e.subject, "26 new matches for your saved screens");
  assert.ok(e.text.includes("New matches for your saved screens") && e.text.includes("Screen: Congress buys") && e.text.includes("Screen: <All>"));
  assert.ok(e.text.includes("3 more new matches on the screen's page."));
  assert.ok(e.text.includes("https://x.test/screener/#who=cb") && e.text.includes("https://x.test/stocks/ta/") && e.text.includes("1 member of Congress bought"));
  assert.ok(e.html.includes("&lt;All&gt;") && !e.html.includes("<All>") && !e.html.includes("<Co>"), "names are escaped");
  assert.ok(e.text.includes("saved screen") && !e.text.includes("/watchlist/#email"), "a screens-only account is not told it has the morning email");
  assert.ok(compose(sections, true).text.includes("/watchlist/#email"));
  assert.equal(morningSubject(1, [{ key: "t1" }], true, 1), "1 new setup, 1 trade in stocks you follow and 1 new match for your saved screens");
});
