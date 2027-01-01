// Checks the stock screener (/screener/; web/src/lib/stockscreen.ts, web/src/scripts/stockscreen.ts)
// in a real browser:
//   node scripts/verify-stockscreen.mjs <base-url>        e.g. http://127.0.0.1:4321
// Needs: npm i --no-save playwright (with the other --no-save tools, in ONE command).
// Its oracle is this script's own copy of the rules, run over the packed data file; the data file
// itself is checked per stock against the CSV downloads, which other code writes (lib/downloads.ts):
// congress-trades.csv for members who bought and sold, insider-trades-latest.csv for the tracked
// companies' real buyers and counted sellers. Then, for every option of every filter in every
// window, and for a set of combined filters, it pages through the result on screen and compares
// the tickers. It also checks the default order and sorting, paging, the address written for a view
// and its reload, junk in the address, the member link, Reset, a jump link, the search box, the CSV
// made in the browser, that the rows printed without JavaScript are the first page with JavaScript,
// that no price control or column is drawn, 390 px, and that nothing but stm.ui is stored.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.argv[2] || "http://127.0.0.1:4321").replace(/\/$/, "");
const PATH = "/screener/";
let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failures++; console.log(`✗ ${msg}`); } };

function parseCsv(text) {
  const out = []; let row = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); out.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  const head = out.shift() ?? [];
  return out.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i].replace(/^'(?=[=+\-@])/, "")])));
}
const csv = async (name) => { const r = await fetch(`${base}/downloads/${name}`); return r.ok ? parseCsv(await r.text()) : null; };

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const done = async (note) => { console.log(failures ? `verify-stockscreen: ${failures} problem(s) in ${checks} checks` : `verify-stockscreen: ${note}${checks} checks pass`); await browser.close(); process.exit(failures ? 1 : 0); };
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const res = await page.goto(base + PATH, { waitUntil: "load" });
if (!res || !res.ok()) { console.log(`✗ ${PATH} answered ${res?.status()}`); process.exit(1); }
if (!(await page.locator("[data-stockscreen]").count())) {
  // An empty database: the page must say so and stay out of the index.
  ok(await page.locator(".empty-reason").count() > 0, "an empty screener says why");
  ok((await page.locator('meta[name="robots"]').getAttribute("content") ?? "").includes("noindex"), "an empty screener is noindex");
  await done("nothing made public in the window, ");
}
const ready = (p = page) => p.waitForFunction(() => document.querySelector("[data-stockscreen]")?.dataset.ready === "1");
await ready();
const data = await page.evaluate(async () => (await fetch(document.querySelector("[data-stockscreen]").dataset.src)).json());
ok(/^\d{4}-\d{2}-\d{2}$/.test(data.built), `the data file states its build day (${data.built})`);
ok(data.prices === false && data.stocks.every((s) => s.px === null), "the data file holds no price figure");

// ── the oracle ───────────────────────────────────────────────────────────────────────────
const age = (iso) => Math.round((Date.parse(`${data.built}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86400000);
const within = (iso, w) => !!iso && age(iso) >= 0 && age(iso) <= w;
const slug = (p) => (p ?? "").replace(/\/+$/, "").split("/").pop();
const rank = (role) => {
  const t = role.trim().toLowerCase();
  if (/chief executive|principal executive|\bceo\b|chief financial|principal financial|\bcfo\b/.test(t) || /\bpresident\b/.test(t.replace(/\bvice[\s-]*president\b/g, ""))) return 3;
  if (t === "director") return 1;
  return !t || t === "insider" || /^(10\s?%|ten[\s-]percent)( owner)?$/.test(t) ? 0 : 2;
};
const stakeOf = (rows) => {
  if (rows.some((r) => !(r[4] > 0))) return null;
  const bought = rows.reduce((s, r) => s + r[4], 0), last = rows.map((r) => r[2]).sort().at(-1);
  const after = rows.filter((r) => r[2] === last && r[5] >= 0).map((r) => r[5]);
  if (!after.length) return null;
  const before = Math.max(...after) - bought;
  return before < -0.5 ? null : before <= 0.5 ? Infinity : (bought / before) * 100;
};
const newestOf = (l) => l.sort().at(-1) ?? "";
function facts(s, w) {
  const b = s.b.filter((r) => within(r[1], w)), x = s.x.filter((r) => within(r[1], w)), g = s.g.filter((r) => within(r[2], w));
  if (!b.length && !x.length && !g.length) return null;
  const people = [...new Set(b.map((r) => r[0]))];
  const known = b.filter((r) => r[3] >= 0);
  const stakes = people.map((i) => stakeOf(b.filter((r) => r[0] === i))).filter((v) => v != null);
  const side = (want) => [...new Set(g.filter((r) => r[1] === want).map((r) => r[0]))].map((i) => data.members[i]);
  const dates = { ib: newestOf(b.map((r) => r[1])), is: newestOf(x.map((r) => r[1])), cb: newestOf(g.filter((r) => r[1] === 1).map((r) => r[2])), cs: newestOf(g.filter((r) => r[1] === 0).map((r) => r[2])) };
  return {
    t: s.t, hay: `${s.t} ${(s.a ?? []).join(" ")} ${s.c}`.toLowerCase(), sector: data.divisions[s.s]?.slug ?? "",
    buyers: people.length, sellers: new Set(x.map((r) => r[0])).size, cBuyers: side(1), cSellers: side(0),
    role: people.length ? Math.max(...people.map((i) => rank(data.people[i][2]))) : -1,
    bought: known.length ? known.reduce((a, r) => a + r[3], 0) : null, stake: stakes.length ? Math.max(...stakes) : null, dates,
    newest: newestOf(Object.values(dates).filter(Boolean)),
  };
}
const NEED = { director: 1, officer: 2, chief: 3 };
function keep(x, f) {
  const who = f.who ?? "";
  if (who === "ib" && !x.buyers) return false;
  if (who === "is" && !x.sellers) return false;
  if (who === "cb" && !x.cBuyers.length) return false;
  if (who === "cs" && !x.cSellers.length) return false;
  if (who === "both" && !(x.buyers && x.cBuyers.length)) return false;
  if (f.role && !(x.role >= NEED[f.role])) return false;
  if (Number(f.n) && x.buyers < Number(f.n)) return false;
  if (Number(f.usd) && !(x.bought != null && x.bought >= Number(f.usd))) return false;
  if (f.stake && !(x.stake != null && x.stake >= (f.stake === "new" ? Infinity : Number(f.stake)))) return false;
  if (Number(f.last)) {
    const d = who === "both" ? newestOf([x.dates.ib, x.dates.cb]) : who ? x.dates[who] : x.newest;
    if (!within(d, Number(f.last))) return false;
  }
  if (f.sector && x.sector !== f.sector) return false;
  if (f.member || f.party || f.chamber) {
    const pool = who === "cs" ? x.cSellers : who === "cb" || who === "both" ? x.cBuyers : [...x.cBuyers, ...x.cSellers];
    if (!pool.some((m) => (!f.member || slug(m.p) === f.member) && (!f.party || m.pa === f.party) && (!f.chamber || m.ch === f.chamber))) return false;
  }
  return !f.q || f.q.toLowerCase().split(/\s+/).every((w) => x.hay.includes(w));
}
const inW = (w) => data.stocks.map((s) => facts(s, w)).filter(Boolean);
const want = (f) => inW(Number(f.w ?? 30)).filter((x) => keep(x, f));

// ── the data file against the CSV downloads ──────────────────────────────────────────────
const stockOf = new Map();
for (const s of data.stocks) for (const t of [s.t, ...(s.a ?? [])]) stockOf.set(t.toUpperCase(), s);
const trades = await csv("congress-trades.csv");
ok(!!trades, "congress-trades.csv is served");
const recent = await csv("insider-trades-latest.csv");
ok(!!recent, "insider-trades-latest.csv is served");
for (const w of [30, 60, 90]) {
  const cong = new Map();   // stock → { buy: members, sell: members }
  for (const r of trades ?? []) {
    if (r.under_review === "true" || !r.filer || !r.ticker || (r.side !== "buy" && r.side !== "sell") || !within(r.disclosed_date, w)) continue;
    const s = stockOf.get(r.ticker.toUpperCase());
    ok(!!s, `congress-trades.csv has ${r.ticker} in ${w} days, the screener does not`);
    if (!s) continue;
    const e = cong.get(s) ?? { buy: new Set(), sell: new Set() }; e[r.side].add(`${r.filer}|${r.state}|${r.district}`); cong.set(s, e);
  }
  for (const s of data.stocks) {
    const x = facts(s, w), e = cong.get(s);
    ok((x?.cBuyers.length ?? 0) === (e?.buy.size ?? 0) && (x?.cSellers.length ?? 0) === (e?.sell.size ?? 0), `${s.t}, ${w} days: ${x?.cBuyers.length ?? 0} buying and ${x?.cSellers.length ?? 0} selling members, the CSV has ${e?.buy.size ?? 0} and ${e?.sell.size ?? 0}`);
  }
  const ins = new Map();
  for (const r of recent ?? []) {
    if (r.under_review === "true" || !r.ticker || !r.counted_as || !within(r.disclosed_date, w)) continue;
    const e = ins.get(r.ticker.toUpperCase()) ?? { real_buy: new Set(), sale: new Set() }; e[r.counted_as]?.add(r.filer); ins.set(r.ticker.toUpperCase(), e);
  }
  const perStock = new Map();
  for (const [t, e] of ins) {
    const s = stockOf.get(t);
    ok(!!s, `insider-trades-latest.csv has a counted trade in ${t} in ${w} days, the screener does not`);
    if (!s) continue;
    const all = perStock.get(s) ?? { real_buy: new Set(), sale: new Set() };
    for (const k of ["real_buy", "sale"]) for (const n of e[k]) all[k].add(n);
    perStock.set(s, all);
  }
  for (const [s, e] of perStock) {
    const x = facts(s, w);
    ok((x?.buyers ?? 0) === e.real_buy.size && (x?.sellers ?? 0) === e.sale.size, `${s.t}, ${w} days: ${x?.buyers ?? 0} buyers and ${x?.sellers ?? 0} sellers, the CSV has ${e.real_buy.size} and ${e.sale.size}`);
  }
}

// ── reading the page ─────────────────────────────────────────────────────────────────────
const ds = () => page.evaluate(() => { const d = document.querySelector("[data-stockscreen]").dataset; return { shown: Number(d.shown), page: Number(d.page), pages: Number(d.pages) }; });
const pageRows = (p = page) => p.evaluate(() => [...document.querySelectorAll('[data-ss="rows"] tr')].map((tr) => ({ t: tr.dataset.t, cells: [...tr.cells].map((td) => td.textContent.replace(/\s+/g, " ").trim()) })));
const setCtl = (name, value) => page.selectOption(`[data-ss="${name}"]`, String(value));
const optionsOf = (name) => page.$$eval(`[data-ss="${name}"] option`, (os) => os.map((o) => o.value));
const go = async (hash) => { await page.evaluate((h) => { history.replaceState(null, "", h || location.pathname); window.dispatchEvent(new HashChangeEvent("hashchange")); }, hash); await ready(); };
const allTickers = async () => {
  const out = [];
  for (let guard = 0; guard < 2000; guard++) {
    out.push(...(await pageRows()).map((r) => r.t));
    if (await page.locator('[data-ss="next"]').isDisabled()) break;
    await page.click('[data-ss="next"]');
  }
  return out;
};
const storageKeys = () => page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage).map((k) => `session:${k}`)]);
const before = new Set(await storageKeys());
const compare = async (state, label) => {
  const exp = want(state);
  const d = await ds();
  ok(d.shown === exp.length, `${label}: ${d.shown} stocks on screen, ${exp.length} recounted`);
  const got = await allTickers();
  ok(got.length === exp.length && got.slice().sort().join() === exp.map((x) => x.t).sort().join(), `${label}: the tickers differ (${got.slice(0, 8).join(" ")} / ${exp.slice(0, 8).map((x) => x.t).join(" ")})`);
};

const FILTERS = ["who", "role", "n", "usd", "stake", "last", "sector", "party", "chamber"];
for (const w of await optionsOf("w")) {
  await go("");
  await setCtl("w", w);
  await compare({ w }, `window ${w}`);
  for (const name of FILTERS) {
    for (const value of await optionsOf(name)) {
      await setCtl(name, value);
      await compare({ w, [name]: value }, `window ${w}, ${name}=${value || "any"}`);
    }
    await setCtl(name, (await optionsOf(name))[0]);
  }
}
ok(!(await page.locator('[data-ss="cap"], [data-ss="pmin"], [data-ss="vmin"], [data-ss="chg"], [data-ss="earn"]').count()), "no price control is drawn");
ok(!/market cap|20-day volume|days to earnings|change since filing/i.test(await page.locator("main").innerText()), "the page says nothing about prices");

for (const state of [
  { w: "60", who: "both", party: "D" }, { w: "90", who: "both", role: "director", usd: "100000" }, { w: "90", who: "ib", n: "2", stake: "5" },
  { w: "30", who: "cs", chamber: "house" }, { w: "90", who: "cb", party: "R", last: "14" }, { w: "90", who: "is", role: "chief" },
]) {
  await go(`#${new URLSearchParams(state)}`);
  await compare(state, JSON.stringify(state));
}

// Both bought: every row on screen shows an insider filing date and a Congress disclosure date.
await go("#who=both&w=90");
for (const r of await pageRows()) ok(r.cells[6] !== "—" && r.cells[10] !== "—" && r.cells[2] !== "—" && r.cells[8] !== "—", `both bought: ${r.t} shows both sides and their dates`);

// ── order, paging, address, reset ────────────────────────────────────────────────────────
await go("#w=90");
const byT = new Map(inW(90).map((x) => [x.t, x]));
const inOrder = (list, cmp) => list.every((x, i) => i === 0 || cmp(list[i - 1], x) >= 0);
ok(inOrder((await allTickers()).map((t) => byT.get(t).newest), (a, b) => a.localeCompare(b)), "the default order is newest public date first");
const sortBy = async (k) => { await page.click(`th[data-sort="${k}"] button`); return (await allTickers()).map((t) => byT.get(t)); };
const emptyLast = (l, get) => { const v = l.map(get), cut = v.findIndex((x) => x == null); return cut < 0 || v.slice(cut).every((x) => x == null); };
for (const [k, get] of [["bought", (x) => x.bought], ["buyers", (x) => x.buyers || null], ["stake", (x) => x.stake], ["cbuyers", (x) => x.cBuyers.length || null], ["sellers", (x) => x.sellers || null]]) {
  await go("#w=90");
  for (const dir of ["desc", "asc"]) {
    const l = await sortBy(k), v = l.map(get).filter((x) => x != null);
    ok(inOrder(v, (a, b) => (a === b ? 0 : (a > b) === (dir === "desc") ? 1 : -1)) && emptyLast(l, get), `sorted by ${k}, ${dir}, empty values last`);
  }
}
await go("#w=90");
const names = (await sortBy("stock")).map((x) => x.t);
ok(names.join() === [...names].sort().join(), "sorted by stock, A to Z");
ok((await page.evaluate(() => location.hash)).includes("sort=stock"), "the sort is written into the address");

await go("#w=90&per=25&who=ib&page=2");
const view = await ds(), shown = await pageRows(), hash = await page.evaluate(() => location.hash || "#w=90&per=25&who=ib&page=2");
await page.goto(base + PATH + hash, { waitUntil: "load" }); await page.reload({ waitUntil: "load" }); await ready();
ok((await ds()).shown === view.shown && (await pageRows()).map((r) => r.t).join() === shown.map((r) => r.t).join(), "a reload of the address gives the same view");
await go("#w=7&who=zz&role=boss&n=99&sector=<x>&sort=score");
ok((await ds()).shown === want({}).length, "junk in the address is ignored");
const member = data.members.find((m) => m.p);
if (member) {
  await go(`#w=90&member=${slug(member.p)}`);
  await compare({ w: "90", member: slug(member.p) }, "one member");
  ok(await page.locator('[data-ss="pins"] .pin').count() === 1, "the member link shows a removable line");
  await page.click('[data-ss="pins"] button');
  ok((await ds()).shown === want({ w: "90" }).length, "removing the line brings every stock back");
}
await go("#w=90&who=ib");
await page.click('[data-ss="reset"]');
ok((await ds()).shown === want({}).length && (await page.evaluate(() => location.hash)) === "", "Reset goes back to the opening view and a bare address");
await go("#who=ib");
await page.evaluate(() => { location.hash = "main"; }); await page.waitForTimeout(150);
ok((await ds()).shown === want({ who: "ib" }).length, "a jump link leaves the view alone");
await go("");
const first = inW(30)[0];
if (first) { await page.fill('[data-ss="q"]', first.t.toLowerCase()); await compare({ q: first.t }, "search by ticker"); }
await page.fill('[data-ss="q"]', "zzzzqqqq");
ok(await page.locator('[data-ss="empty"]').isVisible() && (await ds()).shown === 0, "no match shows the empty line");

// ── the CSV made in the browser ──────────────────────────────────────────────────────────
await go("#w=90&who=ib");
if (want({ w: "90", who: "ib" }).length) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.click('[data-ss="download"]')]);
  const got = parseCsv(readFileSync(await file.path(), "utf8"));
  const exp = want({ w: "90", who: "ib" });
  ok(got.length === exp.length && got.every((r) => { const x = exp.find((e) => e.t === r.ticker); return x && Number(r.insider_buyers) === x.buyers && Number(r.congress_buyers) === x.cBuyers.length; }), `the CSV holds the rows on screen (${got.length} / ${exp.length})`);
  ok(/^stock-screener-90d-ib-filtered-\d{4}-\d{2}-\d{2}\.csv$/.test(file.suggestedFilename()), `the file name says what was filtered (${file.suggestedFilename()})`);
}
ok((await storageKeys()).every((k) => before.has(k) || k === "stm.ui"), `nothing is stored but stm.ui (${(await storageKeys()).join(", ")})`);
ok(errors.length === 0, `page errors: ${errors.join("; ")}`);

// ── without JavaScript, and on a phone ───────────────────────────────────────────────────
await page.goto(base + PATH, { waitUntil: "load" }); await go("");
const withJs = await pageRows();
const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
const np = await plain.newPage();
await np.goto(base + PATH, { waitUntil: "load" });
const noJs = await pageRows(np);
ok(noJs.map((r) => r.t).join() === withJs.map((r) => r.t).join(), "the rows without JavaScript are the first page with it");
ok(JSON.stringify(noJs.map((r) => r.cells.map((c) => c.replace(/\s/g, "")))) === JSON.stringify(withJs.map((r) => r.cells.map((c) => c.replace(/\s/g, "")))), "and their cells read the same");
ok(!(await np.locator(".scr-controls").isVisible()), "without JavaScript the controls are hidden");
await plain.close();
const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
await phone.goto(base + PATH, { waitUntil: "load" }); await ready(phone);
ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390px: the page does not scroll sideways");
ok(await phone.locator('[data-ss="who"]').isVisible(), "390px: the filters are there");
await phone.close();

await done(`${data.stocks.length} stocks, `);
