#!/usr/bin/env -S npx tsx
// Draws the price chart with trade markers (web/src/lib/pricechart.ts) for a made-up stock, outside
// Astro: writes a standalone page, opens it in Chrome, opens a marker, flips the date switch and
// saves screenshots. No database and no site build needed (a built stylesheet is used when present).
//
//   npx tsx scripts/pricechart-preview.mjs [out.html] [shots-dir]
//
// Needs Playwright; PW_CHROMIUM points at a browser binary (otherwise the system Chrome).
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isTradingDay, nextTradingDay } from "../shared/src/prices.ts";
import { buildPriceChart, chartHtml } from "../web/src/lib/pricechart.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? join(root, "../work/pricechart-preview.html"));
const shots = resolve(process.argv[3] ?? join(root, "../work/shots-chart"));

// ── fixture: a year of made-up bars and trades ──────────────────────────────────────────
const bars = [];
let day = isTradingDay("2025-12-31") ? "2025-12-31" : nextTradingDay("2025-12-31");
for (let i = 0; i < 252; i++) {
  const c = 60 + 18 * Math.sin(i / 31) + 5 * Math.sin(i / 7) + i * 0.06;
  bars.push({ day, open: c, high: c, low: c, close: Math.round(c * 100) / 100, volume: Math.round(400000 + 300000 * Math.abs(Math.sin(i * 1.7))) });
  day = nextTradingDay(day);
}
const names = ["Made-up Person A", "Made-up Person B", "Made-up Person C", "Made-up Member D"];
let id = 0;
const row = (i, over) => ({
  id: ++id, filingId: id, personId: 0, securityId: 1, side: "buy", code: "P", txnDate: bars[i].day, disclosedAt: bars[Math.min(251, i + 2)].day,
  amountLow: null, amountHigh: null, shares: 1000, price: bars[i].close, value: Math.round(bars[i].close * 1000), source: "sec_form4",
  sourceUrl: "https://www.sec.gov/Archives/edgar/data/1/2/x.xml", isPublished: true, cls: { kind: "buy", excl: null }, ...over,
});
const sale = (i, over) => row(i, { side: "sell", code: "S", cls: { kind: "sale", excl: null }, ...over });
const member = (i, side, over) => row(i, { personId: 3, side, code: null, cls: undefined, source: "house_ptr", shares: null, price: null, value: 15000, amountLow: 1001, amountHigh: 15000, disclosedAt: bars[Math.min(251, i + 20)].day, sourceUrl: "https://disclosures-clerk.house.gov/x.pdf", ...over });
const rows = [
  row(30, {}), row(30, { personId: 1 }), row(30, { personId: 2 }), row(32, { personId: 1 }), row(140, { personId: 2 }),
  sale(75, {}), sale(76, { personId: 1 }), sale(190, {}), sale(190, { personId: 2 }),
  member(31, "buy"), member(74, "sell"), member(110, "buy"), member(111, "buy"), member(112, "sell"), member(200, "sell"), member(245, "buy"),
];
const model = buildPriceChart({ ticker: "MADEUP", bars, actions: [], rows, today: bars[251].day, describe: (t) => ({ who: names[t.personId], path: "/insiders/made-up/", ticker: "MADEUP" }) });

// ── the page ────────────────────────────────────────────────────────────────────────────
const assets = join(root, "web/dist/client/_astro");
const built = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(assets, f), "utf8")).join("\n") : "";
const css = built || readFileSync(join(root, "web/src/styles/global.css"), "utf8");
const script = stripTypeScriptTypes(readFileSync(join(root, "web/src/scripts/pricechart.ts"), "utf8")).replace("export function", "function") + "\ninitPriceChart();";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `<!doctype html><html lang="en" class="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Price chart preview (made-up data)</title><style>${css}
body{margin:0;padding:16px;background:var(--bg);color:var(--ink);font-family:var(--font-sans)} main{max-width:var(--max);margin:0 auto}</style></head><body><main><p>Preview with made-up data.</p><div class="panels"><section class="pc panel" data-panel data-span="12" data-pricechart data-show="public" aria-labelledby="price-chart">${chartHtml(model, "Prices: made-up test data.")}</section></div></main><script>${script}</script></body></html>`);
console.log(`wrote ${out} (${built ? "built" : "source"} stylesheet)`);

// ── the browser ─────────────────────────────────────────────────────────────────────────
const { chromium } = await import("playwright");
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : { channel: "chrome" });
mkdirSync(shots, { recursive: true });
const failures = [];
const ok = (cond, msg) => { if (!cond) failures.push(msg); };
for (const [w, h] of [[1440, 900], [1024, 800], [768, 900], [375, 740]]) for (const theme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(pathToFileURL(out).href);
  await page.evaluate((t) => { document.documentElement.className = `${t} js`; }, theme);
  const tag = `${w}-${theme}`;
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: the page scrolls sideways`);
  await page.screenshot({ path: join(shots, `${tag}.png`) });
  const shown = page.locator(".pc-scroll:visible");
  ok((await shown.count()) === 1, `${tag}: not exactly one chart build visible`);
  const height = (await shown.boundingBox()).height;
  const marker = shown.locator('.pc-l-public .pc-m[data-kind="insider-buy"]').first();
  await marker.click();
  ok(await page.locator("dialog[open]").count() === 1, `${tag}: click did not open the panel`);
  await page.screenshot({ path: join(shots, `${tag}-panel.png`) });
  await page.keyboard.press("Escape");
  ok(await page.locator("dialog[open]").count() === 0, `${tag}: Escape did not close the panel`);
  ok(await page.evaluate(() => document.activeElement?.classList.contains("pc-m")), `${tag}: focus did not return to the marker`);
  await page.keyboard.press("Enter");
  ok(await page.locator("dialog[open]").count() === 1, `${tag}: Enter did not open the panel`);
  await page.locator("dialog button").click();
  await page.getByLabel("the trade date").check();
  ok(await page.locator(".pc-scroll:visible .pc-l-trade .pc-m").first().isVisible() && !(await page.locator(".pc-scroll:visible .pc-l-public .pc-m").first().isVisible()), `${tag}: the date switch did not move the markers`);
  ok(Math.abs((await page.locator(".pc-scroll:visible").boundingBox()).height - height) < 1, `${tag}: height changed with the switch`);
  await page.screenshot({ path: join(shots, `${tag}-tradedate.png`) });
  ok(errors.length === 0, `${tag}: ${errors.join("; ")}`);
  await page.close();
}
await browser.close();
console.log(failures.length ? `FAILED\n${failures.join("\n")}` : `ok: screenshots in ${shots}`);
process.exit(failures.length ? 1 : 0);
