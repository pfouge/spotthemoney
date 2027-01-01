// Checks the signed-in parts of the site in a real browser: /journal/, the saved screens on
// /screener/ and the header account menu, at 1440, 1024, 768 and 375 px, light and dark. The
// account API is answered in the browser, so no sign-in and no Worker are needed:
//   node scripts/verify-signed-pages.mjs <base-url>     e.g. http://127.0.0.1:4321
// Needs: npm i --no-save playwright axe-core (with the other --no-save tools, in ONE command).
// SHOTS_DIR=<dir> also writes a screenshot of every state.
// For each state: no page errors, no sideways scrolling, nothing wider than the window outside a
// scroll box, no clipped or overlapping text in forms and tables, every field labelled and with a
// visible focus, no white boxes in the dark theme, numbers right-aligned, losses written with a
// real minus sign, and axe (WCAG 2 A/AA) finds nothing.
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const base = (process.argv[2] || "http://127.0.0.1:4321").replace(/\/$/, "");
const shots = process.env.SHOTS_DIR;
if (shots) mkdirSync(shots, { recursive: true });
const axeSrc = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const failures = [];
let checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failures.push(msg); console.log(`✗ ${msg}`); } };

const longNote = "Bought after the filing showed three officers buying in the open market in one week. ".repeat(5).slice(0, 400);
const uid = (n) => `${String(n).repeat(8)}-1111-1111-1111-111111111111`;
const entry = (n, o) => ({ id: uid(n), ticker: "BORR", side: "long", entry_date: "2026-11-02", entry_price: 5, shares: 100, stop_price: null, target_price: null, exit_date: null, exit_price: null, notes: "", source_kind: null, source_ref: null, ...o });
const ENTRIES = [
  entry(1, { ticker: "BORR", notes: longNote, source_kind: "setup", source_ref: "/setups/" }),
  entry(2, { ticker: "BRK.B", entry_date: "2026-12-01", entry_price: 452.1234, shares: 12.5, stop_price: 430, target_price: 500, notes: "=HYPERLINK(1)" }),
  entry(3, { ticker: "ABCDEFGHIJKL", entry_date: "2026-12-15", entry_price: 1234567.89, shares: 1000000, source_kind: "filing", source_ref: "https://www.sec.gov/Archives/edgar/data/1/x.xml", notes: "x".repeat(120) }),
  entry(4, { ticker: "WIN", entry_price: 10, exit_date: "2026-11-20", exit_price: 13.5, stop_price: 9, target_price: 14 }),
  entry(5, { ticker: "LOSS", entry_price: 20, exit_date: "2026-11-25", exit_price: 17.25, stop_price: 18, source_kind: "screen", source_ref: "/screener/" }),
  entry(6, { ticker: "SHRT", side: "short", entry_price: 40, exit_date: "2026-12-10", exit_price: 44, stop_price: 43, notes: "<b>x</b>" }),
];
const SCREENS = ["Cheap small caps", "A".repeat(60), "<b>x</b>", "Insider buys this week", "Banks"].map((name, i) => ({ id: uid(i + 1), name, screen: i ? "#sec=Finance" : "", alert: false }));
const SAVE_ERROR = "The exit date cannot be before the entry date.";

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});

async function open(width, theme, path, data = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 812 : 900 }, acceptDownloads: true });
  await ctx.addCookies([{ name: "stm_signed_in", value: "1", url: base }]);
  await ctx.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, theme);
  const page = await ctx.newPage();
  const state = { entries: data.entries ?? [], screens: [...(data.screens ?? [])], calls: [], errors: [], saveError: null };
  page.on("pageerror", (e) => state.errors.push(e.message));
  await page.route(/(tradingview\.com|tradingview-widget\.com|googletagmanager\.com|google-analytics\.com|googlesyndication\.com|cloudflareinsights\.com)/, (r) => r.abort());
  await page.route("**/api/*", (r) => {
    const action = new URL(r.request().url()).pathname.split("/").pop(), body = JSON.parse(r.request().postData() || "{}");
    state.calls.push([action, body]);
    if (action === "me") return r.fulfill({ json: { signedIn: true, available: true, email: "a.very.long.address.for.checking@example-domain.com", new_count: 3, lists: [] } });
    if (action === "journal") return r.fulfill({ json: { entries: state.entries } });
    if (action === "journal-save") return state.saveError ? r.fulfill({ status: 400, json: { error: state.saveError } }) : r.fulfill({ json: { entries: state.entries } });
    if (action === "journal-delete") { state.entries = state.entries.filter((e) => e.id !== body.id); return r.fulfill({ json: { entries: state.entries } }); }
    if (action === "screen-save") state.screens = [...state.screens.filter((s) => s.name !== body.name), { id: uid(9), name: body.name, screen: body.screen, alert: false }];
    if (action === "screen-delete") state.screens = state.screens.filter((s) => s.id !== body.id);
    if (action.startsWith("screen")) return r.fulfill({ json: { available: false, screens: state.screens } });
    return r.fulfill({ status: 404, json: { error: "Not found." } });
  });
  await page.goto(base + path, { waitUntil: "load" });
  return { ctx, page, state };
}

/** The checks every state gets. `scope` is the part of the page that belongs to the feature. */
async function inspect({ page, state }, where, scope) {
  await page.waitForTimeout(250);
  const found = await page.evaluate(({ scope }) => {
    const out = [], root = document.querySelector(scope), dark = document.documentElement.classList.contains("dark");
    const vw = document.documentElement.clientWidth;
    if (!root) return [`${scope} is missing`];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px)`);
    const name = (e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : ""} "${(e.textContent || e.getAttribute("name") || "").trim().slice(0, 30)}"`;
    const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && !e.closest(".sr-only"); };
    const boxed = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden)/.test(getComputedStyle(p).overflowX)) return true; return false; };
    const all = [root, ...root.querySelectorAll("*")].filter(shown);
    for (const e of all) {
      const r = e.getBoundingClientRect(), s = getComputedStyle(e);
      if ((r.right > vw + 1 || r.left < -1) && !boxed(e)) out.push(`wider than the window: ${name(e)}`);
      if (/(hidden|clip)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && e.textContent.trim() && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) out.push(`text is cut off: ${name(e)}`);
      if (/^(P|LABEL|H1|H2|LI|A|BUTTON)$/.test(e.tagName) && s.display !== "inline" && e.scrollWidth > e.clientWidth + 1 && s.overflowX === "visible") out.push(`text runs out of its box: ${name(e)}`);
      if (dark) { const m = s.backgroundColor.match(/[\d.]+/g)?.map(Number); if (m && (m[3] ?? 1) > 0.5 && Math.min(m[0], m[1], m[2]) > 235 && !e.closest(".acct-toast, .btn-solid, [aria-hidden]")) out.push(`white box in the dark theme: ${name(e)}`); }
    }
    // a button whose text is (near) the colour behind it, and anything marked hidden that still shows
    const rgb = (c) => c.match(/[\d.]+/g).map(Number);
    const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const behind = (e) => { for (let p = e; p; p = p.parentElement) { const c = rgb(getComputedStyle(p).backgroundColor); if ((c[3] ?? 1) > 0.5) return c; } return dark ? [0, 0, 0] : [255, 255, 255]; };
    for (const b of all.filter((e) => e.tagName === "BUTTON" && e.textContent.trim() && !e.disabled)) {
      const [hi, lo] = [lum(rgb(getComputedStyle(b).color)), lum(behind(b))].sort((x, y) => y - x);
      if ((hi + 0.05) / (lo + 0.05) < 4.5) out.push(`button text cannot be read: ${name(b)}`);
    }
    for (const e of root.querySelectorAll("[hidden]")) if (e.getClientRects().length && !e.closest(".acct-badge")) out.push(`marked hidden but shown: ${name(e)}`);
    const parts = [...root.querySelectorAll("input, select, textarea, button, label")].filter(shown);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      if (parts[i].contains(parts[j]) || parts[j].contains(parts[i])) continue;
      const a = parts[i].getBoundingClientRect(), b = parts[j].getBoundingClientRect();
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`overlap: ${name(parts[i])} and ${name(parts[j])}`);
    }
    for (const f of root.querySelectorAll("input:not([type=hidden]), select, textarea")) if (shown(f) && !f.labels?.length && !f.getAttribute("aria-label")) out.push(`field without a label: ${name(f)}`);
    for (const t of root.querySelectorAll("table.data")) for (const row of t.rows) for (const c of row.cells) {
      const text = c.textContent.trim(), head = t.tHead.rows[0].cells[c.cellIndex];
      if (head.classList.contains("num") && getComputedStyle(c).textAlign !== "right") out.push(`number column not right-aligned: ${head.textContent} "${text}"`);
      if (/^-\$?\d/.test(text)) out.push(`hyphen used as a minus sign: ${head.textContent} "${text}"`);
    }
    return [...new Set(out)];
  }, { scope });
  ok(!found.length, `${where}: layout ${found.slice(0, 6).join("; ")}`);

  // Focus: each field, reached by the keyboard, must look different from how it looked before.
  const unfocused = [];
  const fields = page.locator(`${scope} :is(input:not([type=hidden]), select, textarea, button, a[href]):visible`);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Tab"); // puts the browser into keyboard mode, so :focus-visible applies
  // handles, taken once: moving focus out of an open menu closes it, and a locator would lose the rest
  for (const field of (await fields.elementHandles()).slice(0, 24)) {
    const seen = await field.evaluate((el) => {
      if (el.disabled) return true;
      const look = () => { const s = getComputedStyle(el); return [s.outlineStyle, s.outlineWidth, s.borderColor, s.boxShadow].join("|"); };
      if (document.activeElement === el) el.blur();
      const before = look(); el.focus({ preventScroll: true }); const after = look();
      return before !== after;
    });
    if (!seen) unfocused.push(await field.evaluate((el) => el.getAttribute("name") || el.textContent.trim().slice(0, 30) || el.tagName));
  }
  ok(!unfocused.length, `${where}: no visible focus on ${unfocused.join(", ")}`);

  await page.addScriptTag({ content: axeSrc });
  const v = await page.evaluate(async () => (await window.axe.run({ exclude: [["iframe"], [".tv"], [".ad-slot"]] }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }))
    .violations.map((x) => `${x.id} (${x.nodes.length}): ${x.nodes[0]?.target.join(" ")}`));
  ok(!v.length, `${where}: axe ${v.join("; ")}`);
  ok(!state.errors.length, `${where}: page errors ${state.errors.join("; ")}`);
}

const shot = async (page, name, target) => {
  if (!shots) return;
  await page.evaluate(() => { document.activeElement?.blur(); });
  if (target) await page.locator(target).screenshot({ path: `${shots}/${name}.png` });
  else await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};

for (const theme of ["light", "dark"]) for (const width of [1440, 1024, 768, 375]) {
  const tag = `${width}-${theme}`, at = `[${theme}, ${width}px]`;
  const run = async (label, fn) => { try { await fn(); } catch (e) { ok(false, `${label} ${at}: could not be checked (${String(e).split("\n")[0].slice(0, 160)})`); } };
  const save = '[data-jn-save]', field = (n) => `[data-jn-form] [name="${n}"]`;

  await run("journal, empty", async () => {
    const s = await open(width, theme, "/journal/");
    await s.page.waitForSelector("[data-jn-in]:not([hidden]) .empty-reason");
    ok(await s.page.locator("[data-jn-export]").isDisabled(), `journal, empty ${at}: export is off with nothing to export`);
    await inspect(s, `journal, empty and add form ${at}`, "#main");
    ok(await s.page.locator("[data-jn-cancel]").isHidden(), `journal, empty ${at}: no Cancel button while adding`);
    await shot(s.page, `journal-empty-${tag}`);
    await s.ctx.close();
  });

  await run("journal, six trades", async () => {
    const s = await open(width, theme, "/journal/", { entries: ENTRIES }), { page, state } = s;
    await page.waitForSelector("[data-jn-closed] table");
    ok(await page.locator("[data-jn-open] tbody tr").count() === 3 && await page.locator("[data-jn-closed] tbody tr").count() === 3, `journal ${at}: three open and three closed rows`);
    const closed = await page.locator("[data-jn-closed]").innerText();
    ok(closed.includes("−$275.00") && closed.includes("−13.75%") && closed.includes("$350.00"), `journal ${at}: a loss shows a minus sign, a winner its gain`);
    ok((await page.locator("[data-jn-totals]").innerText()).includes("3 closed trades: 1 winner, 2 losers"), `journal ${at}: totals line`);
    ok(await page.locator("[data-jn-closed] b").count() === 0, `journal ${at}: markup in a note shows as text`);
    await inspect(s, `journal, six trades ${at}`, "#main");
    if (width === 1440) ok(await page.evaluate(() => [...document.querySelectorAll("[data-journal] .tablewrap")].every((w) => w.scrollWidth <= w.clientWidth + 1)), `journal ${at}: both tables fit a desktop window, Edit and Delete in view`);
    await shot(page, `journal-six-${tag}`);
    await shot(page, `journal-tables-${tag}`, "section[aria-labelledby=jn-open-h]");

    await page.locator('[aria-label^="Edit BRK.B"]').click();
    ok((await page.locator("[data-jn-form-h]").innerText()).startsWith("Edit BRK.B") && await page.locator("[data-jn-cancel]").isVisible() && await page.inputValue(field("entry_price")) === "452.1234", `journal ${at}: the edit form is filled in`);
    await inspect(s, `journal, edit form ${at}`, "section[aria-labelledby=jn-form-h]");
    await shot(page, `journal-edit-${tag}`, "section[aria-labelledby=jn-form-h]");

    state.saveError = SAVE_ERROR;
    await page.locator(save).click();
    await page.waitForSelector(".acct-toast.on");
    const toastBox = await page.locator(".acct-toast").evaluate((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent, left: r.left, right: r.right, vw: innerWidth }; });
    ok(toastBox.text === SAVE_ERROR && toastBox.left >= 0 && toastBox.right <= toastBox.vw, `journal ${at}: a refused save shows the reason on screen`);
    await page.waitForFunction(() => !document.querySelector("[data-jn-save]").disabled);
    ok(await page.inputValue(field("entry_price")) === "452.1234", `journal ${at}: a refused save keeps what was typed`);
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/journal-error-${tag}.png` });
    await page.locator("[data-jn-cancel]").click();
    ok(await page.inputValue(field("ticker")) === "" && await page.inputValue(field("id")) === "", `journal ${at}: cancel empties the form`);

    let asked = "";
    page.once("dialog", (d) => { asked = d.message(); void d.dismiss(); });
    await page.locator('[aria-label^="Delete WIN"]').click();
    ok(/Delete the WIN trade entered Nov 2, 2026\? This cannot be undone\./.test(asked) && !state.calls.some((c) => c[0] === "journal-delete"), `journal ${at}: delete asks first and "Cancel" keeps the trade`);
    page.once("dialog", (d) => void d.accept());
    await page.locator('[aria-label^="Delete WIN"]').click();
    await page.waitForFunction(() => document.querySelectorAll("[data-jn-closed] tbody tr").length === 2);

    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("[data-jn-export]").click()]);
    const csv = readFileSync(await dl.path(), "utf8");
    ok(/^trade-journal-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()) && ["BORR", "BRK.B", "ABCDEFGHIJKL", "LOSS", "SHRT"].every((t) => csv.includes(t)) && csv.includes("'=HYPERLINK(1)") && csv.includes("-275"), `journal ${at}: the CSV has the entries, guards formulas and keeps plain numbers`);
    await s.ctx.close();
  });

  await run("journal, prefilled", async () => {
    const s = await open(width, theme, "/journal/?ticker=BORR&from=/setups/");
    await s.page.waitForSelector("[data-jn-in]:not([hidden])");
    const got = await s.page.evaluate(() => { const f = document.querySelector("[data-jn-form]"); return [f.elements.ticker.value, f.elements.source_ref.value, f.elements.source_kind.value].join(" "); });
    ok(got === "BORR /setups/ setup", `journal ${at}: the address pre-fills the form (${got})`);
    await shot(s.page, `journal-prefill-${tag}`, "section[aria-labelledby=jn-form-h]");
    await s.ctx.close();
  });

  for (const [label, screens] of [["none", []], ["five", SCREENS]]) await run(`saved screens, ${label}`, async () => {
    const s = await open(width, theme, "/screener/", { screens }), { page, state } = s;
    await page.waitForSelector("[data-ms-in]:not([hidden])");
    ok(await page.locator("[data-ms-list] li").count() === screens.length, `saved screens ${at}: ${screens.length} listed`);
    await inspect(s, `saved screens, ${label} ${at}`, "#saved-screens");
    await shot(page, `screens-${label}-${tag}`, "#saved-screens");
    if (label === "none") {
      await page.fill("#ms-name", "My first screen");
      await page.locator("[data-ms-form] button").click();
      await page.waitForSelector("[data-ms-list] li");
      ok(state.calls.some((c) => c[0] === "screen-save" && c[1].name === "My first screen") && await page.inputValue("#ms-name") === "", `saved screens ${at}: saving adds it and empties the box`);
      await inspect(s, `saved screens, one saved ${at}`, "#saved-screens");
      await shot(page, `screens-saved-${tag}`, "#saved-screens");
    } else {
      ok(await page.locator("[data-ms-list] b").count() === 0 && (await page.locator("[data-ms-list]").innerText()).includes("<b>x</b>"), `saved screens ${at}: markup in a name shows as text`);
      ok(await page.locator("#saved-screens input[type=checkbox]").count() === 0, `saved screens ${at}: no email switch while alerts are off`);
      await page.locator('[aria-label="Remove the saved screen Banks"]').click();
      await page.waitForFunction(() => document.querySelectorAll("[data-ms-list] li").length === 4);
      ok(state.calls.some((c) => c[0] === "screen-delete"), `saved screens ${at}: remove`);
    }
    await s.ctx.close();
  });

  await run("account menu", async () => {
    const s = await open(width, theme, "/journal/"), { page } = s;
    await page.waitForSelector("html.signed-in");
    await page.locator('[data-nav="account"] > [data-menu-btn]').click();
    const panel = page.locator("#nav-account");
    await panel.waitFor({ state: "visible" });
    await page.waitForTimeout(250);
    const box = await panel.evaluate((e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, vw: document.documentElement.clientWidth, vh: innerHeight, scrolls: /(auto|scroll)/.test(getComputedStyle(e).overflowY) }; });
    ok(await panel.locator('a[href="/journal/"]', { hasText: "Trade journal" }).isVisible(), `account menu ${at}: has the Trade journal link`);
    ok(box.left >= 0 && box.right <= box.vw && (box.bottom <= box.vh || box.scrolls), `account menu ${at}: fits the window ${JSON.stringify(box)}`);
    await inspect(s, `account menu ${at}`, '[data-nav="account"]');
    if (shots) { await page.locator('[data-nav="account"] > [data-menu-btn]').evaluate((b) => { if (b.getAttribute("aria-expanded") !== "true") b.click(); }); await page.screenshot({ path: `${shots}/menu-${tag}.png` }); }
    await s.ctx.close();
  });
}
await browser.close();
console.log(failures.length ? `✗ signed-in pages: ${failures.length} of ${checks} checks failed` : `✓ signed-in pages: ${checks} checks passed`);
process.exit(failures.length ? 1 : 0);
