#!/usr/bin/env node
// End-to-end check of the morning email (alerts_morning, alerts_send, migration 0048) against a
// LOCAL database with the migrations and scripts/seed-local.sql applied. It does not touch that
// database: it copies it to a scratch database (createdb -T), applies 0048 there if needed, runs
// the real jobs with the clock set by ALERTS_NOW, serves a made-up /data/setups.json from this
// process, sends only through the log mailer, and drops the copy at the end.
//
//   node scripts/verify-alerts-morning.mjs postgres://postgres@127.0.0.1:5433/stm
//
// Never point it at production.

import postgres from "postgres";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? process.env.ACCOUNTS_TEST_DATABASE_URL;
if (!base) { console.error("usage: node scripts/verify-alerts-morning.mjs <database-url>"); process.exit(2); }
const u = new URL(base);
if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) { console.error("refusing to run against a host that is not local"); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const template = u.pathname.slice(1), scratch = `${template}_morning_${process.pid}`;
const pg = ["-h", u.hostname, "-p", u.port || "5432", "-U", u.username || "postgres"];
const made = spawnSync("createdb", [...pg, "-T", template, scratch], { encoding: "utf8" });
if (made.status !== 0) { console.error(`createdb failed: ${made.stderr}`); process.exit(2); }
u.pathname = `/${scratch}`;
const url = u.toString();

const A = "user_test_mornA00000000001", B = "user_test_mornB00000000002", C = "user_test_mornC00000000003", D = "user_test_mornD00000000004";
const MEMBER = "samuel-okafor", TICKER = "nvda", POSTAL = "1 Test Street, Dallas, TX 75000";
let failed = 0, ran = 0;
const ok = (cond, label) => { ran++; if (!cond) { failed++; console.log("  ✗", label); } };
const HOUR = 3_600_000, DAY = 24 * HOUR;
const tmp = mkdtempSync(join(tmpdir(), "stm-morning-"));
const mailDir = join(tmp, "mail");
let sql, served = null;
const server = createServer((req, res) => {
  if (req.url !== "/data/setups.json" || !served) { res.writeHead(404); res.end("no"); return; }
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(served));
});

try {
  if (!sqlFile("select 1 from information_schema.tables where table_name = 'alert_sent_items'").includes("1")) {
    const a = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-1", "-q", "-f", join(root, "db/migrations/0048_morning_email.sql")], { encoding: "utf8" });
    if (a.status !== 0) throw new Error(`0048 did not apply: ${a.stderr}`);
  }
  sql = postgres(url, { max: 1, onnotice: () => {} });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dataSite = `http://127.0.0.1:${server.address().port}`;

  const run = (codes, now, env = {}) => new Promise((resolve) => {
    const p = spawn("npx", ["tsx", "ingest/src/index.ts", ...codes], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: url, ALERTS_NOW: now.toISOString(), SITE_URL: dataSite, ALERTS_POSTAL_ADDRESS: POSTAL, ALERTS_DRY_RUN: "",
        MORNING_FORCE: "", MAIL_PROVIDER: "", MAIL_LOG_DIR: mailDir, MAIL_TEST_ONLY: "", MAIL_TEST_RECIPIENTS: "", PUBLIC_SITE_URL: "", ...env },
    });
    let out = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
    p.on("close", (code) => resolve({ code, out }));
  });
  const last = async (code) => (await sql`select r.status::text as status, r.stats, r.error from ingest_runs r join sources s on s.id = r.source_id where s.code = ${code} order by r.id desc limit 1`)[0];
  const morning = async (now, env) => { const r = await run(["alerts_morning"], now, env); return { ...r, run: await last("alerts_morning") }; };
  const send = async (now, env) => { const r = await run(["alerts_send"], now, env); return { ...r, run: await last("alerts_send") }; };
  const outbox = (id) => sql`select * from alert_outbox where account_id = ${id} order by id`;
  const sentItems = (id) => sql`select item_key from alert_sent_items where account_id = ${id} order by item_key`;
  const setSwitch = (on) => sql`update app_settings set value = to_jsonb(${!!on}::boolean) where key = 'alerts_enabled'`;
  const mails = () => { try { return readdirSync(mailDir).map((f) => JSON.parse(readFileSync(join(mailDir, f), "utf8"))); } catch { return []; } };
  const count = async (t) => Number((await sql.unsafe(`select count(*) as n from ${t}`))[0].n);

  // the clock: 07:00 New York on ordinary trading days after the seed was loaded
  const { isTradingDay } = await tsImport();
  const [{ t0 }] = await sql`select max(created_at) as t0 from filings`;
  const T0 = new Date(t0).getTime();
  const days = [];
  for (let d = new Date(T0 + DAY); days.length < 4; d = new Date(d.getTime() + DAY)) {
    const iso = d.toISOString().slice(0, 10);
    if (isTradingDay(iso)) days.push(new Date(`${iso}T12:00:00Z`));
  }
  const [now1, now2, now3, now4] = days;
  const ymd = (d) => d.toISOString().slice(0, 10);
  const mkSetup = (ticker, filed) => ({ ticker, company: `${ticker} Corp`, path: `/stocks/${ticker.toLowerCase()}/`, reasons: ["large"], total: 600000, filed,
    buyers: [{ name: "Doe Jane", role: "CEO", amount: 600000, path: null }], members: [] });
  const file = (now, setups) => ({ built: new Date(now.getTime() - 3 * HOUR).toISOString(), newest: ymd(now), since: ymd(new Date(now.getTime() - 29 * DAY)), setups });
  const recent = ymd(new Date(now1.getTime() - DAY)), stale = ymd(new Date(now1.getTime() - 20 * DAY));
  served = file(now1, [mkSetup("AAA", recent), mkSetup("BBB", recent), mkSetup("OLD", stale)]);

  await sql`delete from alert_prefs`; await sql`delete from alert_outbox`;
  const last0 = new Date(T0 - DAY);
  for (const [id, email, digest] of [[A, "a.morning@example.com", "morning"], [B, "b.morning@example.com", "morning"], [C, "c.morning@example.com", "morning"], [D, "d.morning@example.com", "daily"]]) {
    await sql`insert into accounts (id, email) values (${id}, ${email})`;
    const [w] = await sql`insert into watchlists (account_id, name, is_default) values (${id}, 'My watchlist', true) returning id`;
    for (const [kind, key, label] of [["member", MEMBER, "Samuel Okafor"], ["stock", TICKER, "NVDA"]]) await sql`insert into watchlist_items (watchlist_id, kind, key, label) values (${w.id}, ${kind}, ${key}, ${label})`;
    await sql`insert into alert_prefs (account_id, digest, opted_in_at, last_digest_at) values (${id}, ${digest}, ${last0}, ${last0})`;
  }
  await sql`update alert_prefs set morning_followed = false where account_id = ${B}`;
  await sql`update alert_prefs set morning_setups = false, morning_followed = false where account_id = ${C}`;

  // ── the gate and the switch ──
  await setSwitch(false);
  let r = await morning(now1);
  ok(r.code === 0 && r.run.stats.switch_on === false && typeof r.run.stats.skipped === "string", "switch off: a skip");
  ok((await count("alert_outbox")) === 0 && (await count("setup_events")) === 0, "switch off: nothing written");
  r = await morning(now1, { ALERTS_DRY_RUN: "1" });
  ok(r.run.stats.dry_run === true && r.run.stats.emails_written === 2 && (await count("alert_outbox")) === 0 && (await count("setup_events")) === 0 && (await count("alert_sent_items")) === 0, "dry run: two emails built, nothing written");
  await setSwitch(true);
  r = await morning(new Date(`${ymd(now1)}T15:00:00Z`));
  ok(/already opened/.test(r.run.stats.skipped ?? "") && (await count("alert_outbox")) === 0, "after the open: a skip");
  let sat = new Date(now1); while (sat.getUTCDay() !== 6) sat = new Date(sat.getTime() + DAY);
  r = await morning(sat);
  ok(/not a US trading day/.test(r.run.stats.skipped ?? ""), "a Saturday: a skip");
  r = await morning(now1, { ALERTS_POSTAL_ADDRESS: "" });
  ok(r.code === 1 && r.run.status === "failed" && /ALERTS_POSTAL_ADDRESS/.test(r.run.error) && (await count("alert_outbox")) === 0, "no postal address: refused, nothing written");

  // ── the first real run ──
  r = await morning(now1);
  ok(r.code === 0 && r.run.status === "success" && r.run.stats.setups_file_read === true, `the run succeeds ${r.out.slice(-400)}`);
  const [a1] = await outbox(A), [b1] = await outbox(B);
  ok((await outbox(A)).length === 1 && (await outbox(B)).length === 1, "one email each");
  ok(a1?.kind === "digest_morning" && a1.status === "pending", "kind digest_morning, pending");
  ok(/^2 new setups and \d+ (trades?|new disclosures?) from pages you follow$/.test(a1?.subject ?? ""), `subject: ${a1?.subject}`);
  ok(b1?.subject === "2 new setups" && !b1.body_text.includes("From the pages you follow"), "setups only");
  ok((await outbox(C)).length === 0, "nothing chosen: no email");
  ok((await outbox(D)).length === 0, "a daily account is not touched");
  ok(a1?.body_text.includes("AAA, AAA Corp") && !a1.body_text.includes("OLD,"), "an old setup is recorded and not offered as new");
  ok((await count("setup_events")) === 3, "one setup event per listed setup");
  ok(a1?.body_text.includes(POSTAL) && a1.body_text.includes("/watchlist/#email") && a1.body_text.includes("/alerts/unsubscribe/?token="), "footer");
  const keysA = (await sentItems(A)).map((x) => x.item_key);
  ok(keysA.filter((k) => k.startsWith("s:")).length === 2 && keysA.some((k) => /^t\d+$/.test(k)), "the setups and the trades sent are recorded");
  ok((await sentItems(C)).length === 0, "nothing recorded for an account that got nothing");
  const statText = JSON.stringify(r.run.stats);
  ok(!statText.includes("@") && !statText.includes("user_test") && !r.out.includes("@example.com"), "no address or account id in stats or log");
  r = await morning(now1);
  ok((await count("alert_outbox")) === 2, "a second run the same morning writes nothing");

  // ── never twice, whatever the period arithmetic does ──
  await sql`update alert_prefs set last_digest_at = ${last0} where account_id in (${A}, ${B})`;
  served = file(now2, [mkSetup("AAA", ymd(now2)), mkSetup("BBB", recent)]);
  r = await morning(now2);
  ok((await count("alert_outbox")) === 2, `clock moved back, setup with a newer filing: nothing is sent again (${(await outbox(A)).at(-1)?.subject})`);
  ok((await count("setup_events")) === 3, "a listed setup keeps its key");
  ok(new Date((await sql`select last_digest_at as at from alert_prefs where account_id = ${A}`)[0].at).getTime() === now2.getTime() - 2 * HOUR, "nothing new still moves the clock");
  served = file(now3, [mkSetup("AAA", ymd(now2)), mkSetup("CCC", ymd(now2))]);
  r = await morning(now3);
  ok((await outbox(A)).at(-1)?.subject === "1 new setup" && (await outbox(B)).at(-1)?.subject === "1 new setup", "only the new setup is sent");
  served = null;
  await sql`delete from alert_sent_items where account_id = ${A} and item_key like 't%'`;
  await sql`update alert_prefs set last_digest_at = ${last0} where account_id = ${A}`;
  r = await morning(now4);
  ok(r.code === 0 && r.run.status === "success" && r.run.stats.setups_file_read === false, "no setups file: the run still succeeds");
  ok((await outbox(A)).length === 3 ? !(await outbox(A)).at(-1).body_text.includes("New setups") : true, "no setups file: no setups section");

  // ── sending ──
  const pending = async () => Number((await sql`select count(*) as n from alert_outbox where status = 'pending'`)[0].n);
  await sql`update alert_outbox set status = 'pending', created_at = ${now4}`;
  const total = await pending();
  r = await send(now4);
  ok(/no email provider/.test(r.run.stats.skipped ?? "") && mails().length === 0, "no provider: a skip");
  await setSwitch(false);
  r = await send(now4, { MAIL_PROVIDER: "log", MAIL_TEST_ONLY: "0" });
  ok(/switched off/.test(r.run.stats.skipped ?? "") && mails().length === 0, "switch off: nothing sent");
  await setSwitch(true);
  r = await send(now4, { MAIL_PROVIDER: "log", MAIL_TEST_ONLY: "0", ALERTS_POSTAL_ADDRESS: "" });
  ok(r.code === 1 && mails().length === 0, "no postal address: nothing sent");
  r = await send(now4, { MAIL_PROVIDER: "log" });
  ok(mails().length === 0 && (await pending()) === total, "test only with no list: nothing sent, rows untouched");
  r = await send(now4, { MAIL_PROVIDER: "log", MAIL_TEST_RECIPIENTS: "A.Morning@example.com" });
  const mine = (await outbox(A)).length;
  ok(mails().length === mine && mails().every((m) => m.to === "a.morning@example.com"), "test only: the listed address alone");
  ok((await outbox(B)).every((x) => x.status === "pending" && x.attempts === 0), "the others are left pending and untouched");
  const m = mails()[0];
  const [{ unsub_token: tok }] = await sql`select unsub_token from alert_prefs where account_id = ${A}`;
  ok(m?.headers["List-Unsubscribe"] === `<https://spotthemoney.com/alerts/unsubscribe/?token=${tok}>` && m.headers["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click", "one-click unsubscribe headers");
  ok((await outbox(A)).every((x) => x.status === "sent" && x.sent_at && x.provider_message_id), "sent rows are marked");
  ok(!r.out.includes("@example.com") && !r.out.includes(tok) && !JSON.stringify(r.run.stats).includes("@"), "the send log and stats name nobody");
  const notDir = join(tmp, "file"); writeFileSync(notDir, "x");
  const broken = { MAIL_PROVIDER: "log", MAIL_TEST_ONLY: "0", MAIL_LOG_DIR: join(notDir, "sub") };
  for (let i = 0; i < 2; i++) await send(now4, broken);
  ok((await outbox(B)).every((x) => x.status === "pending" && x.attempts === 2), "two failures: still pending");
  r = await send(now4, broken);
  ok((await outbox(B)).every((x) => x.status === "failed" && x.attempts === 3) && r.run.status === "failed", "three failures: marked failed");
  await sql`update alert_outbox set status = 'pending', attempts = 0, created_at = ${new Date(now4.getTime() - 13 * HOUR)} where account_id = ${B}`;
  const before = mails().length;
  r = await send(now4, { MAIL_PROVIDER: "log", MAIL_TEST_ONLY: "0" });
  ok(mails().length === before && (await outbox(B)).every((x) => x.status === "cancelled"), "a morning email over 12 hours old is cancelled, not sent");

  // ── the database functions and grants ──
  const as = (sub, text, params = [], role = "authenticated") => sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    await tx.unsafe(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]);
    return tx.unsafe(text, params);
  });
  const refused = async (f) => { try { await f(); return false; } catch { return true; } };
  let s = (await as(D, "select alert_save(p_digest => 'morning') as r"))[0].r;
  ok(s.digest === "morning" && s.morning_setups === true && s.morning_followed === true, "the one-argument call still works; both parts on by default");
  s = (await as(D, "select alert_save(p_digest => 'morning', p_morning_setups => false) as r"))[0].r;
  ok(s.morning_setups === false && s.morning_followed === true, "one part changed, the other kept");
  s = (await as(D, "select alert_save(p_digest => 'weekly') as r"))[0].r;
  ok(s.digest === "weekly" && s.morning_setups === false, "weekly still works and keeps the choices");
  ok((await as(D, "select alert_state() as r"))[0].r.morning_followed === true, "alert_state returns the parts");
  ok(await refused(() => as(null, "select alert_save('morning')", [], "anon")), "anon cannot save");
  await setSwitch(false);
  ok(await refused(() => as(D, "select alert_save('morning')")), "switch off: cannot turn on");
  ok((await as(D, "select alert_save('off') as r"))[0].r.digest === "off", "switch off: turning off works");
  for (const t of ["setup_events", "alert_sent_items"]) {
    ok(await refused(() => as(D, `select * from ${t}`)), `a signed-in visitor cannot read ${t}`);
    ok(await refused(() => as(null, `select * from ${t}`, [], "anon")), `anon cannot read ${t}`);
  }
  const [priv] = await sql`select has_table_privilege('site_build', 'alert_sent_items', 'select') as p`;
  ok(priv.p === false, "site_build cannot read alert_sent_items");
  await sql`delete from accounts where id = ${A}`;
  ok((await sentItems(A)).length === 0, "deleting the account deletes what it was sent");
} catch (err) {
  failed++;
  console.log("  ✗ the check itself failed:", err?.message ?? err);
} finally {
  server.close();
  await sql?.end();
  spawnSync("dropdb", [...pg, "--force", scratch]);
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? `✗ verify-alerts-morning: ${failed} of ${ran} checks failed` : `✓ verify-alerts-morning: ${ran} checks passed`);
process.exit(failed ? 1 : 0);

function sqlFile(q) { return spawnSync("psql", [url, "-Atc", q], { encoding: "utf8" }).stdout ?? ""; }
// the trading-day calendar is TypeScript: ask it through tsx once
async function tsImport() {
  const r = spawnSync("npx", ["tsx", "-e", "import {isTradingDay} from './shared/src/prices.ts'; const o=[]; for(let t=Date.now()-60*864e5;t<Date.now()+60*864e5;t+=864e5){const d=new Date(t).toISOString().slice(0,10); if(isTradingDay(d)) o.push(d);} console.log(JSON.stringify(o))"], { cwd: root, encoding: "utf8" });
  const open = new Set(JSON.parse(r.stdout));
  return { isTradingDay: (d) => open.has(d) };
}
