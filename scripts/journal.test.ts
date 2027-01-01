// The trade journal's rules and sums, and the Worker's checks for the journal and saved screens.
//   npx tsx --test scripts/journal.test.ts
// Who may read or change a row is the database's job: scripts/verify-journal-db.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanEntry, gain, isSourceRef, journalCsv, JOURNAL_MAX_ENTRIES, JOURNAL_NOTES_MAX, JOURNAL_REF_MAX, MINUS, money, prefill, priceText, riskMultiple, riskPerShare, signed, split, totals, type Entry,
} from "../web/src/lib/journal";
import { cleanScreen, emailsAllowed, PRIVATE_ACTIONS, SCREEN_NAME_MAX, SCREEN_TEXT_MAX, SCREENS_MAX } from "../web/src/lib/account-actions";
import { JOURNAL_LIVE, PRIVATE_TOOLS_SINCE, SAVED_SCREENS_LIVE } from "../web/src/lib/account";
import { parseCsv } from "../web/src/lib/csv";

const TODAY = "2027-01-01";
const raw = { ticker: " borr ", entry_date: "2026-12-01", entry_price: "10", shares: "100" };
const entry = (o: Partial<Entry> = {}): Entry => ({
  id: "x", ticker: "ABC", side: "long", entry_date: "2026-12-01", entry_price: 10, shares: 100, stop_price: null, target_price: null,
  exit_date: null, exit_price: null, notes: "", source_kind: null, source_ref: null, ...o,
});
const closed = (o: Partial<Entry>) => entry({ exit_date: "2026-12-10", ...o });

test("the limits", () => {
  assert.deepEqual([JOURNAL_MAX_ENTRIES, JOURNAL_NOTES_MAX, JOURNAL_REF_MAX, SCREENS_MAX, SCREEN_NAME_MAX, SCREEN_TEXT_MAX], [500, 2000, 300, 20, 60, 500]);
  assert.deepEqual([JOURNAL_LIVE, SAVED_SCREENS_LIVE, PRIVATE_TOOLS_SINCE], [true, true, "2027-01-01"]);
});

test("an entry is cleaned: ticker upper case, long by default, numbers kept as typed", () => {
  assert.deepEqual(cleanEntry(raw, TODAY), { id: null, ticker: "BORR", side: "long", entry_date: "2026-12-01", entry_price: "10", shares: "100",
    stop_price: null, target_price: null, exit_date: null, exit_price: null, notes: "", source_kind: null, source_ref: null });
});

test("every rule refuses", () => {
  const bad: Record<string, unknown>[] = [
    { ticker: "" }, { ticker: "TOOLONGTICKER" }, { ticker: "A B" }, { ticker: "<b>" }, { side: "both" },
    { entry_price: "" }, { entry_price: "0" }, { entry_price: "-1" }, { entry_price: "1e3" }, { entry_price: "NaN" }, { entry_price: "Infinity" }, { entry_price: "1,000" },
    { entry_price: "1234567890123" }, { entry_price: "1.123456789" }, { shares: "" }, { stop_price: "0" }, { target_price: "x" },
    { entry_date: "" }, { entry_date: "2026-02-30" }, { entry_date: "1989-12-31" }, { entry_date: "2027-01-03" }, { entry_date: "today" },
    { exit_date: "2026-12-05" }, { exit_price: "12" }, { exit_date: "2026-11-30", exit_price: "12" },
    { notes: "x".repeat(JOURNAL_NOTES_MAX + 1) }, { source_kind: "tip" }, { source_ref: "javascript:alert(1)" }, { id: "1" },
  ];
  for (const o of bad) assert.equal(typeof cleanEntry({ ...raw, ...o }, TODAY), "string", JSON.stringify(o).slice(0, 80));
  assert.equal(typeof cleanEntry({ ...raw, entry_date: "2027-01-02" }, TODAY), "object", "a day of slack for time zones");
});

test("a source is a page on this site or an official https filing", () => {
  for (const ok of ["/stocks/borr/", "/screener/#who=ib&w=60", "https://www.sec.gov/Archives/edgar/data/1/x.xml", "https://disclosures-clerk.house.gov/a.pdf", "https://efdsearch.senate.gov/", "https://sec.gov"]) assert.ok(isSourceRef(ok), ok);
  for (const no of ["//evil.example/", "/\\evil", "http://www.sec.gov/", "https://sec.gov.evil.example/", "https://evilsec.gov/", "https://user@www.sec.gov/",
    "https://www.sec.gov:8443/", "javascript:alert(1)", "data:text/html,x", "/a b", "/a\nb", "/a\"><x", `/${"a".repeat(JOURNAL_REF_MAX)}`, ""]) assert.equal(isSourceRef(no), false, no);
});

test("gain, risk per share and the multiple, long and short", () => {
  const long = closed({ exit_price: 13, stop_price: 9 });
  assert.deepEqual(gain(long), { usd: 300, pct: 30 });
  assert.equal(riskPerShare(long), 1);
  assert.equal(riskMultiple(long), 3);
  const short = closed({ side: "short", exit_price: 12, stop_price: 11 });
  assert.deepEqual(gain(short), { usd: -200, pct: -20 });
  assert.equal(riskPerShare(short), 1);
  assert.equal(riskMultiple(short), -2);
  assert.equal(gain(entry()), null, "an open trade has no gain");
  assert.equal(riskMultiple(entry({ stop_price: 9 })), null);
  assert.equal(riskPerShare(entry({ stop_price: 11 })), null, "a stop above a long entry is not a risk");
  assert.equal(riskPerShare(entry({ side: "short", stop_price: 9 })), null);
  assert.equal(gain(closed({ entry_price: 0.1, exit_price: 0.3, shares: 3 }))!.usd, 0.6, "to the cent");
});

test("totals count closed trades only, and open and closed are split and ordered", () => {
  const list = [closed({ exit_price: 11 }), closed({ exit_price: 9.5, exit_date: "2026-12-20" }), closed({ exit_price: 10 }), entry()];
  assert.deepEqual(totals(list), { count: 3, winners: 1, losers: 1, sum: 50 });
  assert.equal(split(list).open.length, 1);
  assert.equal(split(list).closed[0]!.exit_date, "2026-12-20");
  assert.equal(money(-50), "\u2212$50.00");
  assert.equal(MINUS, "\u2212");
  assert.equal(signed("-13.75%"), "\u221213.75%");
  assert.equal(signed("+2.00%"), "+2.00%");
  assert.equal(money(null), "—");
  assert.equal(priceText(0.1234), "$0.1234");
});

test("the CSV file guards typed text against running as a formula", () => {
  const rows = parseCsv(journalCsv([closed({ exit_price: 8, notes: '=HYPERLINK("x")', source_ref: "/stocks/abc/" })]));
  const get = (k: string) => rows[1]![rows[0]!.indexOf(k)];
  assert.equal(get("notes"), `'=HYPERLINK("x")`);
  assert.equal(get("gain_usd"), "-200");
  assert.equal(get("source"), "/stocks/abc/");
});

test("a link from elsewhere fills the form, and only with values that pass", () => {
  assert.deepEqual(prefill("?ticker=borr&from=/stocks/borr/"), { ticker: "BORR", source_ref: "/stocks/borr/", source_kind: "filing" });
  assert.equal(prefill("?from=/setups/").source_kind, "setup");
  assert.equal(prefill("?from=/screener/%23who%3Dib").source_kind, "screen");
  assert.deepEqual(prefill("?ticker=%3Cscript%3E&from=https://evil.example/"), {});
});

test("the Worker cleans a screen with the screener's own parse and write", () => {
  assert.equal(cleanScreen("#who=ib&w=60&page=3&junk=<script>"), "#w=60&who=ib");
  assert.equal(cleanScreen("javascript:alert(1)"), "");
  const save = PRIVATE_ACTIONS["screen-save"]!;
  assert.deepEqual(save.args({ name: " Mine ", screen: "#who=ib", account_id: "user_x" }), { p_name: "Mine", p_screen: "#who=ib", p_alert: null });
  for (const b of [{ name: "", screen: "" }, { name: "x".repeat(61), screen: "" }, { name: "a\nb", screen: "" }, { name: "a" }, { name: "a", screen: "#".repeat(501) }]) {
    assert.equal(typeof save.args(b), "string", JSON.stringify(b).slice(0, 60));
  }
});

test("turning email on waits for the site switch; turning it off never does", () => {
  const save = PRIVATE_ACTIONS["screen-save"]!, alert = PRIVATE_ACTIONS["screen-alert"]!, id = "00000000-0000-0000-0000-000000000000";
  assert.equal(emailsAllowed(alert, alert.args({ id, on: true }) as Record<string, unknown>, false), false);
  assert.equal(emailsAllowed(alert, alert.args({ id, on: false }) as Record<string, unknown>, false), true);
  assert.equal(emailsAllowed(save, { p_alert: true }, false), false);
  assert.equal(emailsAllowed(save, { p_alert: null }, false), true);
  assert.equal(emailsAllowed(alert, { p_on: true }, true), true);
});

test("the journal actions pass the cleaned entry and nothing else", () => {
  const out = PRIVATE_ACTIONS["journal-save"]!.args({ ...raw, account_id: "user_x", created_at: "2000-01-01" }) as { p: Record<string, unknown> };
  assert.deepEqual(Object.keys(out), ["p"]);
  assert.equal("account_id" in out.p, false);
  assert.equal(typeof PRIVATE_ACTIONS["journal-delete"]!.args({ id: "1 or 1=1" }), "string");
});
