#!/usr/bin/env node
// The site header (components/SiteHeader.astro), in a browser, against any copy of the site:
//   node scripts/verify-header.mjs http://127.0.0.1:4321 [--shots <dir>]
// At 1440, 1280, 1024, 768 and 375px (and the edges of the breakpoints), light and dark, signed in
// and signed out: nothing past the edge, nothing overlapping, the right parts shown in the right
// order, every menu opens inside the window, one at a time, and closes on Escape, an outside click
// and focus leaving; the switches save what they always saved. Then every header link answers and
// opens a page. The account API is answered here, so no real account is needed.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
const base = (process.argv[2] ?? "http://127.0.0.1:4321").replace(/\/$/, "");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const exe = process.env.PW_CHROMIUM ?? (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
let checks = 0; const bad = [];
const ok = (c, m) => { checks++; if (!c) bad.push(m); };
const FOLD = 960, PHONE = 640;
const WANT = {
  congress: ["/congress/", "/congress-trades/", "/congress-members/", "/congress-committees/", "/congress-votes/"],
  insiders: ["/insiders/", "/setups/", "/disclosures/", "/planned-sales/", "/large-holders/", "/institutional-holders/"],
  stocks: ["/stocks/", "/screener/", "/industries/", "/company-financials/", "/company-events/", "/executive-pay/"],
  more: ["/washington/", "/lobbying/", "/lobbying-issues/", "/lobbyist-contributions/", "/donations/", "/employer-gifts/", "/outside-spending/", "/contracts/", "/grants/",
    "/rates/", "/rates/i-bonds/", "/rates/treasury-yields/", "/rates/tips/", "/markets/largest-stock-exchanges/", "/guides/", "/writing/", "/faq/", "/methodology/"],
};
// the signed-in Account menu; /journal/ while JOURNAL_LIVE (lib/account.ts)
const ACCOUNT = ["/watchlist/#wl-acct", "/journal/"];
const me = { signedIn: true, available: true, email: "a.long.address.for.testing@example.com", new_count: 12, lists: [] };
const b = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });

/** What a reader sees in the row, left to right. */
const row = (p) => p.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const name = (e) => e.classList.contains("brand") ? "logo" : e.classList.contains("search-pill") ? "search" : e.id === "acctBtn" ? "watchlist" : e.classList.contains("hdr-in") ? "signin" : e.classList.contains("hdr-up") ? "signup"
    : e.id === "menuBtn" ? "menu" : e.dataset.nav ?? "?";
  const els = [...document.querySelectorAll("#siteHeader .container > :not(nav), #siteHeader nav > .navm")].filter(vis).filter((e) => !e.closest("nav") || getComputedStyle(e.closest("nav")).position !== "absolute");
  els.sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
  const W = document.documentElement.clientWidth, boxes = els.map((e) => ({ n: name(e), l: e.getBoundingClientRect().left, r: e.getBoundingClientRect().right }));
  const over = []; for (let i = 1; i < boxes.length; i++) if (boxes[i].l < boxes[i - 1].r - 0.5) over.push(`${boxes[i - 1].n}/${boxes[i].n}`);
  const cut = [...document.querySelectorAll("#siteHeader .navm-top, #siteHeader .hdr-link span, #siteHeader .hdr-up, #siteHeader .search-pill span")].filter(vis).filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.textContent);
  return { names: boxes.map((x) => x.n), out: boxes.filter((x) => x.l < 0 || x.r > W + 0.5).map((x) => x.n), over, cut, side: document.documentElement.scrollWidth - W, h: document.getElementById("siteHeader").offsetHeight };
});
const openMenus = (p) => p.evaluate(() => [...document.querySelectorAll("#siteHeader .navm")].filter((m) => { const q = m.querySelector(".navm-panel"); return q.getBoundingClientRect().height > 0; }).map((m) => m.dataset.nav));
const expanded = (p) => p.evaluate(() => [...document.querySelectorAll("#siteHeader .navm > [data-menu-btn][aria-expanded=true]")].map((x) => x.parentElement.dataset.nav));

for (const w of [1440, 1280, 1200, 1119, 1024, 960, 959, 840, 768, 640, 639, 375, 360]) for (const theme of ["light", "dark"]) for (const inn of [false, true]) {
  const at = `${w}px ${theme} ${inn ? "in" : "out"}`;
  const c = await b.newContext({ viewport: { width: w, height: w < PHONE ? 812 : 800 }, hasTouch: w < PHONE });
  if (theme === "dark") await c.addInitScript(() => { if (!sessionStorage.getItem("t")) { localStorage.setItem("theme", "dark"); sessionStorage.setItem("t", "1"); } });
  if (inn) await c.addCookies([{ name: "stm_signed_in", value: "1", url: base }]);
  await c.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await c.route("**/api/me", (r) => r.fulfill({ json: inn ? me : { signedIn: false, available: true } }));
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base + "/congress/"); await p.waitForTimeout(250);
  const r = await row(p);
  const main = ["congress", "insiders", "stocks", "more"];
  const want = w >= FOLD ? ["logo", ...main, "search", "watchlist", ...(inn ? ["account"] : ["signin", "signup", "settings"])]
    : w >= PHONE ? ["logo", "search", "watchlist", ...(inn ? ["account"] : ["signin", "signup", "settings"]), "menu"]
    : ["logo", "search", inn ? "account" : "signup", "menu"];
  ok(JSON.stringify(r.names) === JSON.stringify(want), `${at}: row is ${r.names.join(" ")}, expected ${want.join(" ")}`);
  ok(!r.out.length, `${at}: past the edge: ${r.out}`); ok(!r.over.length, `${at}: overlap: ${r.over}`); ok(!r.cut.length, `${at}: cut: ${r.cut}`);
  ok(r.side <= 0, `${at}: page scrolls sideways by ${r.side}px`); ok(r.h <= 50, `${at}: header is ${r.h}px tall`);
  if (shots) await p.screenshot({ path: `${shots}/h-${w}-${theme}-${inn ? "in" : "out"}.png`, clip: { x: 0, y: 0, width: w, height: 60 } });
  const solid = await p.evaluate(() => { const v = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(); const d = document.createElement("i"); d.style.color = v; document.body.append(d); const rgb = getComputedStyle(d).color; d.remove(); return [...document.querySelectorAll("#siteHeader a, #siteHeader button")].filter((e) => e.offsetWidth && getComputedStyle(e).backgroundColor === rgb).map((e) => e.className); });
  ok(inn ? solid.length === 0 : solid.length === 1 && solid[0].includes("hdr-up"), `${at}: solid accent buttons: ${solid}`);
  // menus
  if (w < FOLD) {
    await p.click("#menuBtn");
    ok(await p.getAttribute("#menuBtn", "aria-expanded") === "true", `${at}: menu button does not say it is open`);
    const rows = await p.evaluate(() => [...document.querySelectorAll("#siteMenu > *")].filter((e) => e.offsetHeight).map((e) => (e.dataset.nav ?? [...e.querySelectorAll("span")][0]?.textContent ?? "").trim()));
    const wantRows = w < PHONE ? ["Watchlist", inn ? "Account" : "Sign in", ...main, "Dark mode"] : main;
    ok(JSON.stringify(rows) === JSON.stringify(wantRows), `${at}: menu rows are ${rows.join(", ")}`);
  }
  for (const key of main) {
    await p.click(`[data-nav=${key}] > [data-menu-btn]`);
    const o = await openMenus(p), x = await expanded(p);
    ok(o.length === 1 && o[0] === key && x.length === 1 && x[0] === key, `${at}: after opening ${key}, open: ${o}; expanded: ${x}`);
    const m = await p.evaluate((k) => { const q = document.querySelector(`[data-nav=${k}] > .navm-panel`), r = q.getBoundingClientRect(); const box = q.closest("nav") && getComputedStyle(q.closest("nav")).position === "absolute" ? q.closest("nav").getBoundingClientRect() : r;
      return { hrefs: [...q.querySelectorAll("a")].map((a) => a.getAttribute("href")), l: box.left, r: box.right, b: box.bottom, W: document.documentElement.clientWidth, H: innerHeight, cut: [...q.querySelectorAll("a,span,p")].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth).length, side: document.documentElement.scrollWidth - document.documentElement.clientWidth }; }, key);
    ok(JSON.stringify(m.hrefs) === JSON.stringify(WANT[key]), `${at}: ${key} holds ${m.hrefs}`);
    ok(m.l >= 0 && m.r <= m.W + 0.5 && m.b <= m.H + 0.5 && !m.cut && m.side <= 0, `${at}: ${key} panel ${JSON.stringify({ ...m, hrefs: undefined })}`);
    if (shots && [1440, 1024, 768, 375].includes(w)) await p.screenshot({ path: `${shots}/m-${key}-${w}-${theme}-${inn ? "in" : "out"}.png` });
  }
  await p.keyboard.press("Escape"); ok((await openMenus(p)).length === 0, `${at}: Escape leaves a section open`);
  ok(await p.evaluate(() => document.activeElement?.closest(".navm")?.dataset.nav) === "more", `${at}: Escape does not give focus back`);
  if (w < FOLD) { await p.keyboard.press("Escape"); ok(await p.evaluate(() => !document.getElementById("siteMenu").offsetHeight), `${at}: a second Escape leaves the menu open`); }
  const pref = inn ? "account" : "settings";
  if (w >= PHONE || inn) {
    await p.click(`[data-nav=${pref}] > [data-menu-btn]`);
    ok((await openMenus(p)).join() === pref, `${at}: ${pref} does not open alone`);
    const q = await p.evaluate((k) => { const r = document.querySelector(`[data-nav=${k}] > .navm-panel`).getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5; }, pref);
    ok(q, `${at}: ${pref} panel is past the edge`);
    if (shots && [1440, 375].includes(w)) await p.screenshot({ path: `${shots}/m-${pref}-${w}-${theme}.png` });
    await p.click(`#nav-${pref} [data-density-toggle]`);
    ok(await p.evaluate(() => document.documentElement.dataset.density === "compact" && JSON.parse(sessionStorage.getItem("stm.ui")).density === "compact"), `${at}: Compact rows is not saved in stm.ui`);
    ok(await p.getAttribute(`#nav-${pref} [data-density-toggle]`, "aria-checked") === "true", `${at}: Compact rows does not say it is on`);
    await p.click(`#nav-${pref} [data-theme-toggle]`);
    await p.mouse.click(4, 700); ok((await openMenus(p)).length === 0, `${at}: an outside click leaves ${pref} open`);
  } else { await p.click("#menuBtn"); await p.click("#siteMenu > [data-theme-toggle]"); await p.keyboard.press("Escape"); }
  const other = theme === "dark" ? "light" : "dark";
  ok(await p.evaluate((o) => localStorage.getItem("theme") === o && document.documentElement.classList.contains(o), other), `${at}: Dark mode is not saved as before`);
  await p.reload(); await p.waitForTimeout(150); ok(await p.evaluate((o) => document.documentElement.classList.contains(o), other), `${at}: the theme does not survive a reload`);
  if (inn) {
    const n = await p.evaluate(() => [...document.querySelectorAll("#siteHeader .acct-badge")].map((e) => e.textContent + e.hidden));
    ok(n.every((x) => x === "12false"), `${at}: the new-trades count reads ${n}`);
    const own = await p.evaluate(() => [...document.querySelectorAll("#nav-account a")].map((a) => a.getAttribute("href")));
    ok(JSON.stringify(own) === JSON.stringify(ACCOUNT), `${at}: the account menu holds ${own}`);
    ok(await p.evaluate(() => { const f = document.querySelector("#nav-account form"); return f.method === "post" && f.getAttribute("action") === "/auth/logout"; }), `${at}: Sign out is not the site's sign-out form`);
  }
  if (w >= FOLD) {
    // keyboard only
    await p.focus(".brand"); for (let i = 0; i < 2; i++) await p.keyboard.press("Tab");
    const f = await p.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return [e.getAttribute("aria-controls"), s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0]; });
    ok(f[0] === "nav-congress" && f[1], `${at}: Tab reaches ${f}, or its focus is not visible`);
    await p.keyboard.press("Enter"); await p.keyboard.press("Tab");
    ok(await p.evaluate(() => document.activeElement.getAttribute("href")) === "/congress/", `${at}: Tab does not enter the open menu`);
    for (let i = 0; i < 5; i++) await p.keyboard.press("Tab");
    ok((await openMenus(p)).length === 0, `${at}: the menu stays open after focus left it`);
  }
  await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press("/");
  ok(await p.evaluate(() => document.getElementById("searchDlg").open), `${at}: "/" does not open search`);
  ok(!errs.length, `${at}: ${errs.join("; ")}`);
  await c.close();
}
// A short laptop window: no menu needs scrolling.
for (const [w, h] of [[1272, 634], [1024, 560]]) {
  const c = await b.newContext({ viewport: { width: w, height: h } }); await c.route((u) => !u.href.startsWith(base), (r) => r.abort());
  const p = await c.newPage(); await p.goto(base + "/stocks/"); await p.waitForTimeout(200);
  for (const k of Object.keys(WANT)) {
    await p.click(`[data-nav=${k}] > [data-menu-btn]`);
    ok(await p.evaluate((x) => { const q = document.querySelector(`[data-nav=${x}] > .navm-panel`); return q.scrollHeight <= q.clientHeight + 1 && q.getBoundingClientRect().bottom <= innerHeight; }, k), `${w}x${h}: the ${k} menu does not fit`);
    if (shots) await p.screenshot({ path: `${shots}/s-${k}-${w}.png` });
  }
  await c.close();
}
// Names, the words that are links, the bold section, the tape, and every link.
{
  const c = await b.newContext({ viewport: { width: 1280, height: 800 } }); await c.route((u) => !u.href.startsWith(base), (r) => r.abort());
  const p = await c.newPage(); await p.goto(base + "/");
  const nameless = await p.evaluate(() => [...document.querySelectorAll("#siteHeader button, #siteHeader a")].filter((e) => !(e.getAttribute("aria-label") || e.textContent.trim())).length);
  ok(nameless === 0, `${nameless} header controls have no name`);
  ok(await p.evaluate(() => !!document.querySelector(".tape")), "the home page has no Newest tape");
  for (const [k, h] of [["congress", "/congress/"], ["insiders", "/insiders/"], ["stocks", "/stocks/"]]) { await p.goto(base + "/"); await p.click(`[data-nav=${k}] > .navm-top`); await p.waitForURL(base + h, { timeout: 5000 }).catch(() => {}); ok(new URL(p.url()).pathname === h, `${k} opens ${p.url()}`); }
  await p.goto(base + "/"); await p.click("[data-nav=more] > [data-menu-btn]"); ok(new URL(p.url()).pathname === "/", "More leaves the page");
  for (const [k, hrefs] of Object.entries(WANT)) for (const h of hrefs) {
    const r = await p.goto(base + h); const at = await p.evaluate(() => ({ h1: document.querySelector("h1")?.textContent.trim(), tape: !!document.querySelector(".tape"), bold: [...document.querySelectorAll("#siteHeader .navm-top, #siteHeader nav .navm-btn")].filter((e) => e.offsetWidth > 26 && getComputedStyle(e).fontWeight >= 600).map((e) => e.closest(".navm").dataset.nav) }));
    ok(r.status() === 200 && new URL(p.url()).pathname === h && at.h1, `${h}: HTTP ${r.status()} at ${p.url()}`);
    ok(!at.tape, `${h} still has the Newest tape`); ok(at.bold.join() === k, `${h}: bold section is ${at.bold || "none"}, expected ${k}`);
  }
  await c.close();
}
await b.close();
if (bad.length) { console.log(`✗ header: ${bad.length} of ${checks} checks failed`); for (const x of bad.slice(0, 60)) console.log("  " + x); process.exit(1); }
console.log(`✓ header: ${checks} checks passed (13 widths × light/dark × signed in/out; ${Object.values(WANT).flat().length} menu links opened)`);
