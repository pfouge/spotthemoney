#!/usr/bin/env node
// End-to-end check of accounts and watchlists on a local build: the real Worker (wrangler dev on
// web/dist/server/wrangler.json) against local fakes of WorkOS and Supabase
// (scripts/accounts-fakes.mjs) and a local Postgres with migration 0017 applied.
//
//   cd web && npm run build            (with DATABASE_URL pointing at the same local database)
//   node scripts/verify-accounts-e2e.mjs postgres://postgres@127.0.0.1:5433/stm_acct
//
// Needs Playwright (npm i --no-save playwright). Never point it at production.

import { spawn } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { startFakes } from "./accounts-fakes.mjs";

const dbUrl = process.argv[2];
if (!dbUrl || /supabase\.(co|com)/.test(dbUrl)) { console.error("usage: node scripts/verify-accounts-e2e.mjs <local-database-url>"); process.exit(2); }
const PORT = 8787, BASE = `http://localhost:${PORT}`;
const A = { id: "user_e2e_A00000000000000001", email: "a@example.test" };
const B = { id: "user_e2e_B00000000000000002", email: "b@example.test" };

let failed = 0, ran = 0;
const ok = (cond, label, extra = "") => { ran++; if (!cond) { failed++; console.log("  ✗", label, extra); } else if (process.env.VERBOSE) console.log("  ✓", label); };

const sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
await sql`delete from accounts where id in (${A.id}, ${B.id})`;
const [stock] = await sql`select lower(s.ticker::text) as key from transactions t join filings f on f.id = t.filing_id and f.is_published
  join securities s on s.id = t.security_id where t.disclosed_at >= current_date - 365 group by 1 order by count(*) desc limit 1`;
const [member] = await sql`select p.slug::text as slug from transactions t join filings f on f.id = t.filing_id and f.is_published and f.source <> 'sec_form4'
  join people p on p.id = t.person_id group by 1 order by count(*) desc limit 1`;

const fakes = await startFakes({ dbUrl });
const vars = {
  WORKOS_CLIENT_ID: "client_test", WORKOS_API_KEY: "sk_test_fake", WORKOS_COOKIE_PASSWORD: "x".repeat(40),
  SUPABASE_URL: "http://localhost:8702", SUPABASE_ANON_KEY: "anon-test-key", WORKOS_API_HOSTNAME: "localhost:8701", SITE_URL: BASE,
};
// Settings go in dist/server/.dev.vars (wrangler's --var flag cuts values at the first colon,
// which breaks every URL). The file is deleted again on the way out.
const devVars = new URL("../web/dist/server/.dev.vars", import.meta.url).pathname;
writeFileSync(devVars, Object.entries(vars).map(([k, v]) => `${k}="${v}"`).join("\n") + "\n");
const wr = spawn("npx", ["wrangler", "dev", "--config", "dist/server/wrangler.json", "--port", String(PORT), "--ip", "127.0.0.1",
  // without this, wrangler dev presents every request as addressed to the custom domain in wrangler.jsonc
  "--local-upstream", `localhost:${PORT}`], { cwd: new URL("../web/", import.meta.url).pathname, stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
let wlog = ""; wr.stdout.on("data", (d) => (wlog += d)); wr.stderr.on("data", (d) => (wlog += d));
const cleanup = async () => { await sql`update app_settings set value = 'false'::jsonb where key = 'alerts_enabled'`.catch(() => {}); await sql`delete from accounts where id = 'user_e2e_U00000000000000003'`.catch(() => {}); try { process.kill(-wr.pid, "SIGKILL"); } catch { wr.kill("SIGKILL"); } rmSync(devVars, { force: true }); await fakes.close(); await sql`delete from accounts where id in (${A.id}, ${B.id})`.catch(() => {}); await sql.end(); };

let { chromium } = await import("playwright");
let browser;
try {
  // ready = three healthy answers in a row (the first requests after start can fail)
  for (let i = 0, good = 0; i < 120 && good < 3; i++) {
    try { const r = await fetch(`${BASE}/api/me`); good = r.status === 200 ? good + 1 : 0; } catch { good = 0; }
    await sleep(1000);
  }

  // ── API guards, no browser ──
  let r = await fetch(`${BASE}/api/me`); let j = await r.json();
  ok(r.status === 200 && j.signedIn === false && j.available === true, "GET /api/me signed out", JSON.stringify(j));
  ok((r.headers.get("cache-control") ?? "").includes("no-store"), "API answers are never cached");
  r = await fetch(`${BASE}/api/follow`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  ok(r.status === 403, "POST without Origin is refused", r.status);
  r = await fetch(`${BASE}/api/follow`, { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
  ok(r.status === 403, "POST from another site is refused", r.status);
  r = await fetch(`${BASE}/api/follow`, { method: "POST", headers: { Origin: BASE, "Content-Type": "application/json" }, body: JSON.stringify({ kind: "stock", key: stock.key }) });
  ok(r.status === 401, "follow while signed out is 401", r.status);
  r = await fetch(`${BASE}/api/nope`); ok(r.status === 401 || r.status === 404, "unknown action is refused", r.status);
  r = await fetch(`${BASE}/auth/login?return=https://evil.example/`, { redirect: "manual" });
  const loc = r.headers.get("location") ?? "";
  ok(r.status === 302 && loc.startsWith("http://localhost:8701/user_management/authorize"), "login redirects to WorkOS", loc);
  const st = new URL(loc).searchParams.get("state") ?? "";
  ok(Buffer.from(st.split(".")[1] ?? "", "base64").toString() === "/watchlist/", "an outside return address becomes /watchlist/");
  r = await fetch(`${BASE}/auth/callback?code=x&state=${encodeURIComponent(st)}`, { redirect: "manual" });
  ok(r.status === 302 && (r.headers.get("location") ?? "").includes("signin=expired"), "callback without the state cookie is refused");
  r = await fetch(`${BASE}/auth/logout`, { redirect: "manual" });
  ok(r.status === 404 || r.status === 405, "sign-out by GET is not possible", r.status);
  r = await fetch(`${BASE}/stocks/${stock.key}/`);
  ok(r.status === 200 && (await r.text()).includes("data-follow"), "stock page is served with a Follow button");

  // ── email digests: the unsubscribe page works whatever the switches say ──
  const alertsOn = /data-alerts="on"/.test(await (await fetch(`${BASE}/watchlist/`)).text());
  const [{ was }] = await sql`select value as was from app_settings where key = 'alerts_enabled'`;
  await sql`delete from accounts where id = 'user_e2e_U00000000000000003'`;
  await sql`insert into accounts (id, email) values ('user_e2e_U00000000000000003', 'u@example.test')`;
  const [{ tok }] = await sql`insert into alert_prefs (account_id, digest, opted_in_at) values ('user_e2e_U00000000000000003', 'daily', now()) returning unsub_token as tok`;
  const unknown = "ab".repeat(32);
  const unsub = (t, slash = "/") => `${BASE}/alerts/unsubscribe${slash}?token=${t}`;
  r = await fetch(unsub(tok)); let html = await r.text();
  ok(r.status === 200 && html.includes("<form method=\"post\"") && html.includes(tok), "unsubscribe link opens a page with one button", r.status);
  ok((r.headers.get("cache-control") ?? "").includes("no-store") && (r.headers.get("x-robots-tag") ?? "").includes("noindex"), "the unsubscribe page is never cached or indexed");
  ok((r.headers.get("x-frame-options") ?? "") === "DENY", "the unsubscribe page carries the site's security headers");
  ok((await sql`select digest from alert_prefs where unsub_token = ${tok}`)[0].digest === "daily", "opening the link changes nothing (mail scanners open links)");
  r = await fetch(unsub(tok, "")); ok(r.status === 200, "the address also works without the trailing slash", r.status);
  r = await fetch(unsub("nope")); ok(r.status === 400 && (await r.text()).includes("incomplete"), "a cut-off link is told so", r.status);
  r = await fetch(unsub("nope"), { method: "POST" }); ok(r.status === 400, "a cut-off link cannot be posted", r.status);
  const logBefore = fakes.log.length;
  r = await fetch(unsub(unknown), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
  const unknownHtml = await r.text();
  ok(r.status === 200 && unknownHtml.includes("You are unsubscribed"), "an unknown token gets the same answer as a known one", r.status);
  ok(fakes.log.slice(logBefore).includes("rpc alert_unsubscribe as anon"), "the unsubscribe call runs as anon, with no sign-in");
  // the one-click POST of RFC 8058: no Origin, no cookie, form-encoded body
  r = await fetch(unsub(tok), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
  html = await r.text();
  ok(r.status === 200 && html.includes("You are unsubscribed") && !html.includes("<form"), "one-click POST without an Origin unsubscribes", r.status);
  ok(html.replaceAll(tok, "T") === unknownHtml.replaceAll(unknown, "T"), "known and unknown tokens read the same");
  const [after1] = await sql`select digest, unsubscribed_at is not null as stamped from alert_prefs where unsub_token = ${tok}`;
  ok(after1.digest === "off" && after1.stamped, "the digest is off in the database", JSON.stringify(after1));
  r = await fetch(unsub(tok), { method: "POST", headers: { Origin: "https://mail.example" } });
  ok(r.status === 200, "repeating it, from any origin, is harmless", r.status);
  await sql`delete from accounts where id = 'user_e2e_U00000000000000003'`;
  r = await fetch(`${BASE}/api/alerts`); ok(r.status === 401, "the digest setting needs a sign-in", r.status);

  // ── the browser ──
  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctxA.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  fakes.setNextUser(A);
  await page.goto(`${BASE}/stocks/${stock.key}/`, { waitUntil: "networkidle" });
  const follow = page.locator("[data-follow]").first();
  ok(await follow.isVisible(), "Follow button shows for a signed-out visitor");
  await follow.click();
  // since 2026-12-27 a signed-out Follow first says what the free account is for
  const dlg = page.locator("dialog.follow-dlg");
  ok(await dlg.isVisible() && /free account/i.test(await dlg.innerText()), "a signed-out Follow explains the free account first");
  await Promise.all([page.waitForURL(`${BASE}/stocks/${stock.key}/`, { timeout: 20000 }), dlg.locator("a", { hasText: "Sign in" }).click()]);
  await page.waitForFunction(() => document.querySelector("[data-follow]")?.getAttribute("aria-pressed") === "true", null, { timeout: 15000 }).catch(() => {});
  ok(await follow.getAttribute("aria-pressed") === "true", "after signing in, the page is followed");
  const cookies = await ctxA.cookies(BASE);
  const sess = cookies.find((c) => c.name === "stm_session");
  ok(sess && sess.httpOnly && sess.sameSite === "Lax", "session cookie is HttpOnly and SameSite=Lax");
  ok(cookies.some((c) => c.name === "stm_signed_in" && !c.httpOnly), "signed-in flag cookie is readable by scripts");
  ok(!(await page.evaluate(() => document.cookie)).includes("stm_session"), "page scripts cannot read the session cookie");

  // follow a member too, then the watchlist page
  await page.goto(`${BASE}/congress/${member.slug}/`, { waitUntil: "networkidle" });
  await page.locator("[data-follow]").first().click();
  await page.waitForFunction(() => document.querySelector("[data-follow]")?.getAttribute("aria-pressed") === "true", null, { timeout: 10000 }).catch(() => {});
  ok(await page.locator("[data-follow]").first().getAttribute("aria-pressed") === "true", "follow a member while signed in");
  await sql`update accounts set last_seen_feed_at = '2000-01-01' where id = ${A.id}`;
  await page.goto(`${BASE}/stocks/${stock.key}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  ok(!(await page.locator("#acctBtn .acct-badge").isHidden()), "header badge shows new trades");
  await page.goto(`${BASE}/watchlist/`, { waitUntil: "networkidle" });
  await page.waitForSelector("[data-wl-body] h2", { timeout: 10000 }).catch(() => {});
  const body = await page.locator("[data-wl-body]").innerText().catch(() => "");
  ok(/New since your last visit \(\d+\)/.test(body), "watchlist page lists new trades", body.slice(0, 200));
  ok(body.includes(stock.key.toUpperCase()), "watchlist page shows the followed stock");
  ok((await page.locator("[data-wl-body] tr.is-new").count()) > 0, "new rows are marked");
  await page.waitForTimeout(800);
  const after = await sql`select last_seen_feed_at > now() - interval '1 minute' as fresh from accounts where id = ${A.id}`;
  ok(after[0]?.fresh === true, "opening the watchlist marks the feed as seen");

  // email digests through the real Worker, as A
  const alertsGet = await page.evaluate(async () => { const r = await fetch("/api/alerts"); return { status: r.status, body: await r.json().catch(() => ({})) }; });
  const saveAs = (d) => page.evaluate(async (digest) => { const r = await fetch("/api/alerts-save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ digest }) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, d);
  const prefOf = async () => (await sql`select digest from alert_prefs where account_id = ${A.id}`)[0]?.digest ?? "none";
  if (!alertsOn) {
    ok(alertsGet.status === 404, "site switch off: the digest setting is a 404", alertsGet.status);
    await sql`update app_settings set value = 'true'::jsonb where key = 'alerts_enabled'`;
    const on = await saveAs("daily");
    ok(on.status === 404 && (await prefOf()) === "none", "site switch off: a digest cannot be turned on even with the database switch on", on.status);
    const off = await saveAs("off");
    ok(off.status === 200 && off.body.digest === "off", "site switch off: turning a digest off still works", off.status);
    ok((await page.locator("[data-wl-digest]").count()) === 0, "site switch off: no digest control on the watchlist page");
    await sql`update app_settings set value = to_jsonb(${was === true}::boolean) where key = 'alerts_enabled'`;
  } else {
    await sql`update app_settings set value = 'false'::jsonb where key = 'alerts_enabled'`;
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("[data-wl-body] h2", { timeout: 10000 }).catch(() => {});
    ok((await page.locator("[data-wl-digest]").count()) === 0, "database switch off: no digest control");
    const refused = await saveAs("daily");
    ok(refused.status === 400 && /not available yet/.test(refused.body.error ?? "") && (await prefOf()) === "none", "database switch off: turning a digest on is refused", JSON.stringify(refused));
    await sql`update app_settings set value = 'true'::jsonb where key = 'alerts_enabled'`;
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("[data-wl-digest]", { timeout: 10000 }).catch(() => {});
    ok((await page.locator("[data-wl-digest] input[type=radio]").count()) === 3, "both switches on: the digest control shows");
    ok((await page.locator("[data-wl-digest-status]").innerText().catch(() => "")).includes(A.email), "the control names A's address");
    await page.locator("[data-wl-digest] label", { hasText: "Daily" }).click();
    await page.waitForTimeout(1200);
    ok((await prefOf()) === "daily", "picking Daily stores a daily digest for A", await prefOf());
    const bad = await saveAs("hourly");
    ok(bad.status === 400 && (await prefOf()) === "daily", "an unknown frequency is refused", bad.status);
    const crossSite = await fetch(`${BASE}/api/alerts-save`, { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json", Cookie: (await ctxA.cookies(BASE)).map((c) => `${c.name}=${c.value}`).join("; ") }, body: JSON.stringify({ digest: "off" }) });
    ok(crossSite.status === 403 && (await prefOf()) === "daily", "another site cannot change the setting with A's cookies", crossSite.status);
    const [{ tokA }] = await sql`select unsub_token as "tokA" from alert_prefs where account_id = ${A.id}`;
    const one = await fetch(unsub(tokA), { method: "POST" });
    ok(one.status === 200 && (await prefOf()) === "off", "the link in A's email turns A's digest off");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("[data-wl-digest]", { timeout: 10000 }).catch(() => {});
    ok((await page.locator("[data-wl-digest] input:checked").getAttribute("value").catch(() => "")) === "off", "after unsubscribing the control reads Off");
    await sql`update app_settings set value = to_jsonb(${was === true}::boolean) where key = 'alerts_enabled'`;
  }

  // share the list; a signed-out visitor sees it; B copies it after signing in
  await page.locator("button", { hasText: "Share with a link" }).first().click();
  await page.waitForSelector(".wl-share input", { timeout: 10000 }).catch(() => {});
  const shareUrl = await page.locator(".wl-share input").first().inputValue().catch(() => "");
  ok(/\/watchlist\/shared\/#[a-z0-9]{12}$/.test(shareUrl), "sharing gives a link", shareUrl);
  const ctxB = await browser.newContext();
  const pb = await ctxB.newPage();
  await pb.goto(shareUrl, { waitUntil: "networkidle" });
  await pb.waitForSelector("[data-wl-shared] h2", { timeout: 10000 }).catch(() => {});
  const shared = await pb.locator("[data-wl-shared]").innerText().catch(() => "");
  ok(shared.includes("My watchlist") && shared.includes(stock.key.toUpperCase()), "a signed-out visitor sees the shared list");
  ok(!shared.includes(A.email) && !shared.includes(A.id), "shared view shows no email or account id");
  fakes.setNextUser(B);
  await Promise.all([pb.waitForURL(/\/watchlist\/shared\//, { timeout: 20000 }), pb.locator("button", { hasText: "Copy to my watchlist" }).click()]);
  await pb.waitForLoadState("networkidle");
  await pb.locator("button", { hasText: "Copy to my watchlist" }).click();
  await pb.waitForTimeout(800);
  const bLists = await sql`select w.name, count(i.*)::int as n from watchlists w left join watchlist_items i on i.watchlist_id = w.id where w.account_id = ${B.id} group by 1`;
  ok(bLists.some((l) => l.name === "Copy of My watchlist" && l.n === 2), "B copied the shared list", JSON.stringify(bLists));

  // B's session cannot read or change A's lists through the API
  const aList = (await sql`select id from watchlists where account_id = ${A.id} and is_default`)[0].id;
  const res = await pb.evaluate(async (id) => (await fetch("/api/list", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, name: "hijacked" }) })).status, aList);
  ok(res >= 400, "B cannot rename A's list through the API", res);
  ok((await sql`select name from watchlists where id = ${aList}`)[0].name === "My watchlist", "A's list is unchanged");

  // an expired access token is refreshed from the session cookie
  fakes.setAccessTtl(3);
  fakes.setNextUser(A);
  const ctxC = await browser.newContext(); const pc = await ctxC.newPage();
  await pc.goto(`${BASE}/auth/login?return=/watchlist/`, { waitUntil: "networkidle" });
  fakes.setAccessTtl(300);
  await sleep(4500);   // the 3-second access token in this session's cookie has now expired
  const me = await pc.evaluate(async () => (await fetch("/api/me")).json());
  ok(me.signedIn === true, "an expired access token is refreshed", JSON.stringify(me).slice(0, 120));
  const refreshed = (await ctxC.cookies(BASE)).find((c) => c.name === "stm_session");
  ok(!!refreshed, "refresh keeps a session cookie");

  // two requests that both find the access token expired: WorkOS refresh tokens are single-use,
  // so one refresh fails. That failure must not sign the visitor out (live bug, 2026-10-10).
  fakes.setAccessTtl(3);
  fakes.setNextUser(A);
  const ctxD = await browser.newContext(); const pd = await ctxD.newPage();
  await pd.goto(`${BASE}/auth/login?return=/watchlist/`, { waitUntil: "networkidle" });
  fakes.setAccessTtl(300);
  await sleep(4500);
  const pair = await pd.evaluate(async () => Promise.all([fetch("/api/me").then((r) => r.json()), fetch("/api/me").then((r) => r.json())]));
  ok(pair.some((m) => m.signedIn === true), "one of two simultaneous refreshes succeeds", JSON.stringify(pair).slice(0, 160));
  const afterPair = await pd.evaluate(async () => (await fetch("/api/me")).json());
  ok(afterPair.signedIn === true, "a failed simultaneous refresh does not sign the visitor out", JSON.stringify(afterPair).slice(0, 120));
  ok((await ctxD.cookies(BASE)).some((c) => c.name === "stm_signed_in" && c.value === "1"), "the signed-in flag cookie survives");

  // the watchlist page asks /api/me once on load (header script and page share one request)
  const meCalls = [];
  pd.on("request", (r) => { if (r.url().endsWith("/api/me")) meCalls.push(r.url()); });
  await pd.goto(`${BASE}/watchlist/`, { waitUntil: "networkidle" });
  ok(meCalls.length === 1, "the watchlist page makes one /api/me request", meCalls.length);
  await ctxD.close();

  // ── trade journal and saved screens (migration 0049), as A through the real Worker ──
  await page.goto(`${BASE}/journal/?ticker=borr&from=/stocks/borr/`, { waitUntil: "networkidle" });
  ok(await page.locator("[data-jn-form] [name=ticker]").inputValue() === "BORR", "a journal link fills in the ticker");
  await page.locator("[name=entry_date]").fill("2026-01-05");
  await page.locator("[name=entry_price]").fill("10");
  await page.locator("[name=shares]").fill("100");
  await page.locator("[name=exit_date]").fill("2026-01-09");
  await page.locator("[name=exit_price]").fill("12");
  await page.locator("[data-jn-save]").click();
  await page.waitForSelector("[data-jn-closed] table", { timeout: 10000 }).catch(() => {});
  ok((await page.locator("[data-jn-closed]").innerText()).includes("$200.00"), "a closed trade shows its gain");
  ok((await sql`select count(*)::int as n from journal_entries where account_id = ${A.id}`)[0].n === 1, "the entry is A's in the database");
  await page.goto(`${BASE}/screener/#who=cb`, { waitUntil: "networkidle" });
  await page.locator("#ms-name").fill("Congress buys");
  await page.locator("[data-ms-form] button").click();
  await page.waitForSelector("[data-ms-list] li", { timeout: 10000 }).catch(() => {});
  ok(await page.locator("[data-ms-list] a").getAttribute("href").catch(() => "") === "/screener/#who=cb", "a saved screen is listed as a link");
  const [entry] = await sql`select id from journal_entries where account_id = ${A.id}`;
  await pb.goto(`${BASE}/journal/`, { waitUntil: "networkidle" });
  const bTry = await pb.evaluate(async (id) => ({
    seen: (await (await fetch("/api/journal")).json()).entries?.length,
    del: (await fetch("/api/journal-delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })).status,
  }), entry?.id);
  ok(bTry.seen === 0 && bTry.del >= 400, "B neither sees nor deletes A's journal entry", JSON.stringify(bTry));

  // unshare: the old link stops working
  await page.goto(`${BASE}/watchlist/`, { waitUntil: "networkidle" });
  await page.locator("button", { hasText: "Stop sharing" }).first().click();
  await page.waitForTimeout(800);
  await pb.goto("about:blank"); await pb.goto(shareUrl, { waitUntil: "networkidle" }); await pb.waitForTimeout(800);
  ok((await pb.locator("[data-wl-shared]").innerText()).includes("no longer exists"), "an unshared link no longer shows the list");

  // sign out
  await page.goto(`${BASE}/watchlist/`, { waitUntil: "networkidle" });
  await page.waitForSelector("button:has-text('Sign out')", { timeout: 10000 }).catch(() => {});
  await Promise.all([page.waitForURL(/localhost:8787\/$/, { timeout: 15000 }).catch(() => {}), page.locator("main button", { hasText: "Sign out" }).first().click()]);
  const afterOut = await ctxA.cookies(BASE);
  ok(!afterOut.some((c) => c.name === "stm_session" && c.value), "signing out clears the session cookie");
  ok(fakes.log.includes("GET /user_management/sessions/logout"), "signing out also ends the WorkOS session");

  // delete account (B)
  pb.on("dialog", (d) => d.accept());
  await pb.goto(`${BASE}/watchlist/`, { waitUntil: "networkidle" });
  await pb.waitForSelector("button:has-text('Delete my account')", { timeout: 10000 }).catch(() => {});
  await Promise.all([pb.waitForURL(/account=deleted/, { timeout: 15000 }).catch(() => {}), pb.locator("button", { hasText: "Delete my account" }).click()]);
  ok((await sql`select count(*)::int as n from accounts where id = ${B.id}`)[0].n === 0, "deleting the account removes it from the database");
  ok(!fakes.users.has(B.id), "deleting the account removes the WorkOS user");
  ok(errors.length === 0, "no page errors", errors.slice(0, 3).join(" | "));
} catch (e) {
  failed++; console.log("  ✗ crashed:", e.message);
  if (process.env.VERBOSE) console.log(wlog.slice(-3000));
} finally {
  await browser?.close();
  await cleanup();
}
console.log(`${failed ? "✗" : "✓"} ${ran - (failed > ran ? ran : failed)}/${ran} end-to-end account checks passed`);
process.exit(failed ? 1 : 0);
