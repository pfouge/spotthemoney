#!/usr/bin/env node
// Checks saved screens and the trade journal (migration 0049) the way PostgREST would call them:
// as role `anon` or `authenticated` with the token's claims, so function grants and the account
// checks are what is tested, not the superuser's view. Then the morning job with a saved screen:
// off, one email for two screens, never twice, a newer date is new again, and the ways out.
//
//   node scripts/verify-journal-db.mjs postgres://postgres@127.0.0.1:5433/stm
//
// It does not touch that database: it copies it (createdb -T) to <name>_accounts2, applies the
// migrations the copy does not have, serves a made-up /data/stock-screener.json from this
// process, and drops the copy at the end. Local databases only.

import postgres from "postgres";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? process.env.ACCOUNTS_TEST_DATABASE_URL;
if (!base) { console.error("usage: node scripts/verify-journal-db.mjs <local-database-url>"); process.exit(2); }
const u = new URL(base);
if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) { console.error("refusing to run against a host that is not local"); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const template = u.pathname.slice(1), scratch = `${template}_accounts2`;
const pg = ["-h", u.hostname, "-p", u.port || "5432", "-U", u.username || "postgres"];
spawnSync("dropdb", [...pg, "--if-exists", scratch]);
const made = spawnSync("createdb", [...pg, "-T", template, scratch], { encoding: "utf8" });
if (made.status !== 0) { console.error(`createdb failed: ${made.stderr}`); process.exit(2); }
u.pathname = `/${scratch}`;
const url = u.toString();

const A = "user_test_jrnA00000000001", B = "user_test_jrnB00000000002";
let failed = 0, ran = 0;
const ok = (cond, label) => { ran++; if (!cond) { failed++; console.log("  ✗", label); } };

const sql = postgres(url, { max: 1, onnotice: () => {} });
const tmp = mkdtempSync(join(tmpdir(), "stm-journal-"));
let served = null;
const server = createServer((req, res) => {
  if (req.url !== "/data/stock-screener.json" || !served) { res.writeHead(404); res.end("no"); return; }
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(served));
});

async function as(role, sub, text, params = []) {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    await tx.unsafe(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]);
    return tx.unsafe(text, params);
  });
}
const rpc = async (sub, fn, args = {}) => {
  const keys = Object.keys(args);
  const call = `select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
  return (await as(sub ? "authenticated" : "anon", sub, call, keys.map((k) => args[k])))[0].r;
};
/** The error message, or null when the call went through. */
const refused = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };

try {
  await sql`create table if not exists schema_migrations (filename text primary key, applied_at timestamptz not null default now())`;
  const have = new Set((await sql`select filename from schema_migrations`).map((r) => r.filename));
  const top = [...have].sort().at(-1) ?? "";
  for (const file of readdirSync(join(root, "db/migrations")).filter((f) => f.endsWith(".sql") && f > top).sort()) {
    const a = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-1", "-q", "-f", join(root, "db/migrations", file)], { encoding: "utf8" });
    if (a.status !== 0) throw new Error(`${file} did not apply: ${a.stderr}`);
    await sql`insert into schema_migrations (filename) values (${file})`;
  }
  const setSwitch = (on) => sql`update app_settings set value = to_jsonb(${!!on}::boolean) where key = 'alerts_enabled'`;
  await setSwitch(false);
  await sql`delete from accounts where id in (${A}, ${B})`;
  await rpc(A, "account_touch", { p_email: "a@example.test" });
  await rpc(B, "account_touch", { p_email: "b@example.test" });

  const trade = { ticker: "borr", entry_date: "2026-12-01", entry_price: "10.5", shares: "100", stop_price: "9", notes: "first", source_kind: "setup", source_ref: "/setups/" };

  // 1. anon is refused everywhere
  const ID = "00000000-0000-0000-0000-000000000000";
  const calls = [["screens_list", {}], ["screen_save", { p_name: "x", p_screen: "" }], ["screen_delete", { p_id: ID }], ["screen_alert", { p_id: ID, p_on: false }],
    ["journal_list", {}], ["journal_save", { p: trade }], ["journal_delete", { p_id: ID }]];
  for (const [fn, args] of calls) ok(/permission denied/.test(await refused(() => rpc(null, fn, args)) ?? ""), `anon cannot call ${fn}`);
  for (const t of ["saved_screens", "journal_entries"]) {
    for (const role of ["anon", "authenticated"]) {
      for (const q of [`select * from ${t}`, `delete from ${t}`, `update ${t} set account_id = account_id`, `truncate ${t}`]) {
        ok(/permission denied/.test(await refused(() => as(role, role === "anon" ? null : A, q)) ?? ""), `${role}: ${q}`);
      }
    }
    ok(/permission denied/.test(await refused(() => as("site_build", null, `select * from ${t}`)) ?? ""), `site_build cannot read ${t}`);
    const [r] = await sql`select relrowsecurity as on, (select count(*)::int from pg_policies where tablename = ${t}) as n from pg_class where oid = ${t}::regclass`;
    ok(r.on && r.n === 0, `${t}: row-level security on, no policy`);
  }
  // a token that is not a WorkOS user is nobody
  ok(await refused(() => rpc("11111111-1111-1111-1111-111111111111", "journal_list")), "a non-WorkOS subject is refused");
  for (const fn of ["screen_alerts_tidy", "screen_alerts_off"]) {
    const [r] = await sql`select bool_or(has_function_privilege(x.role, p.oid, 'execute')) as any from pg_proc p, (values ('anon'), ('authenticated')) x(role) where p.proname = ${fn}`;
    ok(r.any === false, `${fn} is not callable through the API`);
  }
  const fns = await sql`select p.proname, p.proconfig, p.prosecdef,
      exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) as public
    from pg_proc p where p.proname in ('screens_list', 'screen_save', 'screen_delete', 'screen_alert', 'screen_alerts_tidy', 'screen_alerts_off', 'journal_list', 'journal_save', 'journal_delete')`;
  ok(fns.length === 9, `nine functions (${fns.length})`);
  for (const f of fns) ok((f.proconfig ?? []).some((c) => /^search_path=public, ?pg_temp$/.test(c)) && !f.public, `${f.proname}: fixed search_path, no grant to PUBLIC`);
  const [grants] = await sql`select count(*)::int as n from information_schema.role_table_grants where table_name in ('saved_screens', 'journal_entries') and grantee in ('PUBLIC', 'anon', 'authenticated', 'site_build')`;
  ok(grants.n === 0, "no table grant to PUBLIC, the API roles or site_build");

  // 2. the journal: own rows only
  let j = await rpc(A, "journal_save", { p: trade });
  const e = j.entries[0];
  ok(j.entries.length === 1 && e.ticker === "BORR" && e.side === "long" && e.entry_price === 10.5 && !("account_id" in e), "save and list; ticker upper case; no account id returned");
  ok((await rpc(B, "journal_list")).entries.length === 0, "B does not see A's entries");
  ok(/No such entry/.test(await refused(() => rpc(B, "journal_save", { p: { ...trade, id: e.id, notes: "hijacked" } })) ?? ""), "B cannot change A's entry");
  ok(/No such entry/.test(await refused(() => rpc(B, "journal_delete", { p_id: e.id })) ?? ""), "B cannot delete A's entry");
  await rpc(B, "journal_save", { p: { ...trade, ticker: "BBB", account_id: A } });
  ok((await rpc(A, "journal_list")).entries.length === 1 && (await rpc(B, "journal_list")).entries.length === 1, "an account_id in the request is ignored");
  ok((await rpc(A, "journal_list")).entries[0].notes === "first", "A's entry is unchanged");
  j = await rpc(A, "journal_save", { p: { ...trade, id: e.id, exit_date: "2026-12-10", exit_price: "12" } });
  ok(j.entries.length === 1 && j.entries[0].exit_price === 12, "A edits own entry");

  // 3. every rule, in SQL
  const bad = [
    { ticker: "" }, { ticker: "TOOLONGTICKER" }, { ticker: "A;B" }, { side: "both" }, { entry_price: "" }, { entry_price: "0" }, { entry_price: "-1" },
    { entry_price: "NaN" }, { entry_price: "Infinity" }, { entry_price: "1e3" }, { entry_price: "1234567890123" }, { shares: "0" }, { stop_price: "NaN" }, { target_price: "-2" },
    { entry_date: "" }, { entry_date: "2026-02-30" }, { entry_date: "1989-12-31" }, { entry_date: "2099-01-01" }, { entry_date: "infinity" }, { entry_date: "today" },
    { exit_date: "2026-12-10" }, { exit_price: "12" }, { exit_date: "2026-11-01", exit_price: "12" },
    { notes: "x".repeat(2001) }, { source_kind: "tip" }, { source_ref: "javascript:alert(1)" }, { source_ref: "//evil.example/" }, { source_ref: "http://www.sec.gov/" },
    { source_ref: "https://sec.gov.evil.example/" }, { source_ref: "https://user@www.sec.gov/" }, { source_ref: "/a b" }, { source_ref: "/" + "a".repeat(300) }, { id: "1 or 1=1" },
  ];
  for (const o of bad) {
    const msg = await refused(() => rpc(A, "journal_save", { p: { ...trade, ...o } }));
    ok(msg && !/syntax|violates|invalid input/.test(msg), `refused: ${JSON.stringify(o).slice(0, 60)} (${msg})`);
  }
  for (const ref of ["https://www.sec.gov/Archives/x.xml", "https://disclosures-clerk.house.gov/a.pdf", "https://efdsearch.senate.gov/search/view/ptr/1/", "/stocks/borr/"]) {
    ok(!(await refused(() => rpc(A, "journal_save", { p: { ...trade, id: e.id, source_ref: ref } }))), `accepted source ${ref}`);
  }
  ok(await refused(() => rpc(A, "journal_save", { p: "x" })), "a value that is not an object is refused");
  ok((await rpc(A, "journal_list")).entries.length === 1, "nothing was added by a refused call");

  // 4. limit of 500
  await sql`insert into journal_entries (account_id, ticker, entry_date, entry_price, shares) select ${A}, 'FILL', '2026-01-02', 1, 1 from generate_series(1, 499)`;
  ok(/500/.test(await refused(() => rpc(A, "journal_save", { p: trade })) ?? ""), "the 501st entry is refused");
  ok(!(await refused(() => rpc(A, "journal_save", { p: { ...trade, id: e.id } }))), "editing still works at the limit");
  ok(!(await refused(() => rpc(B, "journal_save", { p: trade }))), "the limit is per account");
  await sql`delete from journal_entries where account_id = ${A} and ticker = 'FILL'`;

  // 5. saved screens
  let s = await rpc(A, "screen_save", { p_name: " Congress buys ", p_screen: "#who=cb" });
  const one = s.screens[0];
  ok(s.available === false && s.screens.length === 1 && one.name === "Congress buys" && one.alert === false && !("account_id" in one), "save a screen; switch reported off");
  s = await rpc(A, "screen_save", { p_name: "congress BUYS", p_screen: "#w=60&who=cb" });
  ok(s.screens.length === 1 && s.screens[0].id === one.id && s.screens[0].screen === "#w=60&who=cb", "the same name replaces");
  for (const [p_name, p_screen] of [["", ""], ["x".repeat(61), ""], ["a\nb", ""], ["n", "x"], ["n", "#<script>"], ["n", "#q=" + "a".repeat(500)], ["n", "https://evil.example/"]]) {
    ok(await refused(() => rpc(A, "screen_save", { p_name, p_screen })), `refused screen ${JSON.stringify([p_name, p_screen]).slice(0, 50)}`);
  }
  ok((await rpc(B, "screens_list")).screens.length === 0, "B does not see A's screens");
  ok(/No such/.test(await refused(() => rpc(B, "screen_delete", { p_id: one.id })) ?? ""), "B cannot delete A's screen");
  ok(/No such/.test(await refused(() => rpc(B, "screen_alert", { p_id: one.id, p_on: true })) ?? ""), "B cannot turn A's alert on");
  ok(/No such/.test(await refused(() => rpc(B, "screen_alert", { p_id: one.id, p_on: false })) ?? ""), "B cannot turn A's alert off");
  await rpc(B, "screen_save", { p_name: "Congress buys", p_screen: "#who=is" });
  ok((await rpc(A, "screens_list")).screens[0].screen === "#w=60&who=cb", "B's screen of the same name does not touch A's");
  // switch off
  ok(/not available/.test(await refused(() => rpc(A, "screen_alert", { p_id: one.id, p_on: true })) ?? ""), "switch off: alert refused");
  ok(/not available/.test(await refused(() => rpc(A, "screen_save", { p_name: "Other", p_screen: "", p_alert: true })) ?? ""), "switch off: save with alert refused");
  ok((await rpc(A, "screens_list")).screens.length === 1, "and nothing was saved");
  ok(!(await refused(() => rpc(A, "screen_alert", { p_id: one.id, p_on: false }))), "switch off: turning off works");
  for (let i = 0; i < 19; i++) await rpc(A, "screen_save", { p_name: `S${i}`, p_screen: "" });
  ok(/20/.test(await refused(() => rpc(A, "screen_save", { p_name: "S19", p_screen: "" })) ?? ""), "the 21st screen is refused");
  ok(!(await refused(() => rpc(A, "screen_save", { p_name: "S1", p_screen: "#who=ib" }))), "replacing still works at the limit");
  for (const x of (await rpc(A, "screens_list")).screens.filter((x) => x.id !== one.id)) await rpc(A, "screen_delete", { p_id: x.id });
  ok((await rpc(A, "screens_list")).screens.length === 1, "delete own screens");

  // 6. the morning job with saved screens
  const today = new Date().toISOString().slice(0, 10);
  const stockFile = (date, tickers) => ({ built: today, prices: false, divisions: [], people: [], members: [{ n: "Rep A", p: "/congress/rep-a/", ch: "house", pa: "D" }],
    stocks: tickers.map((t) => ({ t, c: `${t} Co`, u: `/stocks/${t.toLowerCase()}/`, s: -1, cl: "", px: null, b: [], x: [], g: [[0, 1, date, 1001, 15000]] })) });
  served = stockFile(today, ["AAA", "CCC"]);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const run = (codes, env = {}) => new Promise((resolve) => {
    const p = spawn("npx", ["tsx", "ingest/src/index.ts", ...codes], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: url, ALERTS_NOW: "", SITE_URL: `http://127.0.0.1:${server.address().port}`, ALERTS_POSTAL_ADDRESS: "1 Test Street, Dallas, TX 75000",
        ALERTS_DRY_RUN: "", MORNING_FORCE: "1", MAIL_PROVIDER: "", MAIL_LOG_DIR: join(tmp, "mail"), MAIL_TEST_ONLY: "", MAIL_TEST_RECIPIENTS: "", PUBLIC_SITE_URL: "", ...env },
    });
    let out = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
    p.on("close", (code) => resolve({ code, out }));
  });
  const outbox = () => sql`select * from alert_outbox where account_id = ${A} order by id`;
  const yesterday = () => sql`update alert_outbox set created_at = created_at - interval '2 days' where account_id = ${A}`;
  const alertOf = async () => (await rpc(A, "screens_list")).screens.map((x) => x.alert);

  await setSwitch(true);
  await rpc(A, "screen_save", { p_name: "Everything", p_screen: "" });
  let r = await run(["alerts_morning"]);
  ok(r.code === 0 && (await outbox()).length === 0, `no alert on: no email (${r.out.slice(-200)})`);
  for (const x of (await rpc(A, "screens_list")).screens) await rpc(A, "screen_alert", { p_id: x.id, p_on: true });
  ok((await alertOf()).every(Boolean), "switch on: alerts turn on");
  const [pref] = await sql`select digest, last_digest_at from alert_prefs where account_id = ${A}`;
  ok(pref.digest === "off", "turning a screen alert on does not turn a digest on");
  await setSwitch(false);
  r = await run(["alerts_morning"]);
  ok((await outbox()).length === 0, "database switch off: nothing written");
  await setSwitch(true);
  r = await run(["alerts_morning"]);
  let box = await outbox();
  ok(box.length === 1 && box[0].kind === "digest_morning", `two screens, one email (${box.length}; ${r.out.slice(-300)})`);
  const body = box[0]?.body_text ?? "";
  ok(body.includes("Screen: congress BUYS") && body.includes("Screen: Everything") && body.includes("AAA, AAA Co") && body.includes("/alerts/unsubscribe/?token="), "both screens and the unsubscribe link");
  ok(!body.includes("New setups") && !body.includes("From the pages you follow"), "a screens-only account gets screens only");
  ok((await sql`select last_digest_at from alert_prefs where account_id = ${A}`)[0].last_digest_at.getTime() === pref.last_digest_at.getTime(), "its digest clock is not touched");
  r = await run(["alerts_send"], { MAIL_PROVIDER: "log", MAIL_TEST_ONLY: "0" });   // the log mailer writes files; nothing is sent
  ok((await outbox())[0].status === "sent", `a screens-only email is sent (${r.out.slice(-300)})`);
  await yesterday();
  await run(["alerts_morning"]);
  ok((await outbox()).length === 1, "the same matches are not emailed twice");
  served = stockFile(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), ["AAA"]);
  served.built = served.stocks[0].g[0][2];
  await run(["alerts_morning"]);
  box = await outbox();
  ok(box.length === 2 && box[1].body_text.includes("AAA, AAA Co") && !box[1].body_text.includes("CCC"), "a newer public date is a new match");

  // 7. the ways out
  const [{ tok }] = await sql`select unsub_token as tok from alert_prefs where account_id = ${A}`;
  await rpc(null, "alert_unsubscribe", { p_token: tok });
  ok((await alertOf()).every((a) => !a), "unsubscribe turns every screen alert off");
  ok((await outbox()).at(-1).status === "cancelled", "and cancels the pending email");
  for (const x of (await rpc(A, "screens_list")).screens) await rpc(A, "screen_alert", { p_id: x.id, p_on: true });
  await rpc(A, "alert_save", { p_digest: "off" });
  ok((await alertOf()).every((a) => !a), "Off in the digest control turns them off too");
  await rpc(A, "screen_alert", { p_id: one.id, p_on: true });
  await sql`delete from alert_sent_items where account_id = ${A}`;
  await yesterday();
  await run(["alerts_morning"]);
  ok((await outbox()).at(-1).status === "pending", "a pending email again");
  await rpc(A, "screen_alert", { p_id: one.id, p_on: false });
  ok((await outbox()).at(-1).status === "cancelled", "turning the last alert off cancels it");

  // 8. deleting the account removes both
  await rpc(A, "account_delete");
  for (const t of ["saved_screens", "journal_entries"]) {
    ok((await sql.unsafe(`select count(*)::int as n from ${t} where account_id = $1`, [A]))[0].n === 0, `account_delete removes ${t}`);
    ok((await sql.unsafe(`select count(*)::int as n from ${t} where account_id = $1`, [B]))[0].n > 0, `and leaves B's ${t}`);
  }
} catch (err) {
  failed++; console.log("  ✗ stopped:", err.message);
} finally {
  server.close();
  await sql.end();
  rmSync(tmp, { recursive: true, force: true });
  spawnSync("dropdb", [...pg, "--if-exists", "--force", scratch]);
}
console.log(`${failed ? "✗" : "✓"} ${ran - failed}/${ran} saved-screen and journal checks passed`);
process.exit(failed ? 1 : 0);
