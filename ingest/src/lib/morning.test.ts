// The morning email's pure rules and the sender's guards.
//   npx tsx --test ingest/src/lib/morning.test.ts
// The setups file and the reason labels, which need web code: scripts/alerts-morning.test.ts.
// "Sent once" and "nothing new, no email" need a database: scripts/verify-alerts-morning.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composeMorning, DISCLAIMER, isNewSetup, MAX_SETUPS_LISTED, morningGate, morningSubject, ORDER_NOTE,
  SETUP_NEW_DAYS, SETUP_RELIST_GAP_DAYS, type MorningSetup } from "./morning.js";
import { getMailer, isLocalDatabase, isTestOnly, MAX_SEND_ATTEMPTS, mayReceive, MORNING_SEND_MAX_AGE_HOURS, scrubError, unsubscribeHeaders } from "./mailer.js";
import type { DigestItem } from "./digest.js";

const TOKEN = "0123456789abcdef".repeat(4);
const setup = (ticker: string): MorningSetup => ({
  ticker, company: "Example Co", path: `/stocks/${ticker.toLowerCase()}/`, reasons: ["cluster", "congress"], total: 750000, filed: "2027-01-04",
  buyers: [{ name: "Doe Jane", role: "CEO", amount: 750000 }], members: [{ name: "Rep. A", range: "$15,001 to $50,000", disclosed: "2027-01-03" }],
});
const item = (key: string): DigestItem => ({ key, group: "NVDA", sentence: "Doe Jane bought 10 shares of NVDA.", siteUrl: "https://x.test/a", sourceUrl: "https://x.test/f", rows: 1, disclosedAt: "2027-01-04" });
const compose = (setups: MorningSetup[], items: DigestItem[]) =>
  composeMorning({ setups, items, since: "2026-12-06", stocksOnly: true, site: "https://spotthemoney.com", unsubToken: TOKEN, postalAddress: "1 Test Street, Dallas, TX" });

test("runs only on a trading day before the opening bell, New York time", () => {
  const gate = (iso: string, force = false) => morningGate(new Date(iso), force);
  assert.equal(gate("2027-01-04T12:17:00Z").run, true, "Monday 07:17 in New York");
  assert.equal(gate("2027-01-04T14:29:00Z").run, true, "09:29");
  assert.equal(gate("2027-01-04T14:30:00Z").run, false, "09:30, the open");
  assert.equal(gate("2027-07-06T13:29:00Z").run, true, "09:29 in daylight time");
  assert.equal(gate("2027-07-06T13:30:00Z").run, false);
  assert.match(gate("2027-01-02T12:00:00Z").reason!, /not a US trading day/);
  assert.equal(gate("2027-01-01T12:00:00Z").run, false, "New Year's Day");
  assert.equal(gate("2027-01-05T03:00:00Z").day, "2027-01-04", "the New York date, not the UTC one");
  assert.equal(gate("2027-01-02T20:00:00Z", true).run, true, "forced");
});

test("a setup is new for a set number of days from when it was first seen", () => {
  assert.equal(SETUP_NEW_DAYS, 7);
  assert.equal(SETUP_RELIST_GAP_DAYS, 7);
  assert.equal(isNewSetup("2027-01-04", "2027-01-11"), true);
  assert.equal(isNewSetup("2027-01-04", "2027-01-12"), false);
});

test("the subject counts what is there", () => {
  const trades = (n: number) => Array.from({ length: n }, (_, i) => item(`t${i}`));
  assert.equal(morningSubject(3, trades(4), true), "3 new setups and 4 trades in stocks you follow");
  assert.equal(morningSubject(1, [], true), "1 new setup");
  assert.equal(morningSubject(0, trades(1), true), "1 trade in stocks you follow");
  assert.equal(morningSubject(0, trades(2), false), "2 trades from pages you follow");
  assert.equal(morningSubject(0, [item("f1-buy"), item("f2-other")], true), "2 new disclosures in stocks you follow", "an award is not a trade");
});

test("every email ends with why, settings, unsubscribe, address and the disclaimer", () => {
  const e = compose([setup("ABC")], [item("t1")]);
  for (const body of [e.text, e.html]) {
    assert.ok(body.includes("You are getting this email because"));
    assert.ok(body.includes("https://spotthemoney.com/watchlist/#email"));
    assert.ok(body.includes(`https://spotthemoney.com/alerts/unsubscribe/?token=${TOKEN}`));
    assert.ok(body.includes("1 Test Street, Dallas, TX"));
    assert.ok(body.includes(DISCLAIMER));
    assert.ok(body.includes(ORDER_NOTE));
    assert.ok(!body.includes("\u2014"), "no em dash");
    assert.doesNotMatch(body, /\bbest\b|guaranteed|recommend|should buy/i);
  }
  assert.equal(e.itemCount, 2);
  assert.match(e.text, /ABC, Example Co: Cluster buy, Insiders and Congress\./);
  assert.match(e.text, /Doe Jane \(CEO\): \$750,000\./);
  assert.throws(() => compose([], []), /nothing to send/);
});

test("setups are listed in the order given, up to the cap, and the rest counted", () => {
  const list = Array.from({ length: MAX_SETUPS_LISTED + 2 }, (_, i) => setup(`T${String(i).padStart(2, "0")}`));
  const e = compose(list, []);
  assert.ok(e.text.indexOf("T00,") < e.text.indexOf("T01,"));
  assert.ok(!e.text.includes(`T${MAX_SETUPS_LISTED},`));
  assert.match(e.text, /2 more setups on the setups page/);
});

test("test only unless MAIL_TEST_ONLY is exactly 0", () => {
  const env = { MAIL_TEST_RECIPIENTS: " Owner@Example.com , two@example.com" };
  assert.equal(isTestOnly({}), true);
  for (const v of ["", "1", "false", "no", " 0"]) assert.equal(isTestOnly({ MAIL_TEST_ONLY: v }), true, JSON.stringify(v));
  assert.equal(mayReceive("owner@example.com", env), true);
  assert.equal(mayReceive("reader@example.com", env), false);
  assert.equal(mayReceive("owner@example.com", {}), false, "no list, nobody");
  assert.equal(mayReceive("reader@example.com", { MAIL_TEST_ONLY: "0" }), true);
});

test("no provider by default; the log mailer refuses a database that is not local", async () => {
  assert.equal(getMailer({}), null);
  assert.throws(() => getMailer({ MAIL_PROVIDER: "something" }), /names no mailer/);
  assert.throws(() => getMailer({ MAIL_PROVIDER: "log" }), /MAIL_LOG_DIR/);
  assert.throws(() => getMailer({ MAIL_PROVIDER: "log", MAIL_LOG_DIR: "/tmp/x", DATABASE_URL: "postgres://u@db.example.com/x" }), /local database only/);
  assert.equal(isLocalDatabase("postgres://u@127.0.0.1:5433/stm"), true);
  assert.equal(isLocalDatabase("postgres://u@localhost/stm?host=db.example.com"), false);
  const dir = mkdtempSync(join(tmpdir(), "stm-mail-"));
  try {
    const m = getMailer({ MAIL_PROVIDER: "log", MAIL_LOG_DIR: dir, DATABASE_URL: "postgres://u@127.0.0.1/stm" })!;
    const { id } = await m.send({ to: "a@example.com", subject: "s", text: "t", html: "h", headers: unsubscribeHeaders("https://x.test/u") });
    const saved = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]!), "utf8"));
    assert.ok(id.startsWith("log-"));
    assert.deepEqual(saved.headers, { "List-Unsubscribe": "<https://x.test/u>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("stored errors carry no address or token; the limits", () => {
  assert.equal(scrubError(`refused a.b@example.com ${TOKEN}`), "refused [address] [token]");
  assert.equal(MAX_SEND_ATTEMPTS, 3);
  assert.equal(MORNING_SEND_MAX_AGE_HOURS, 12);
});
