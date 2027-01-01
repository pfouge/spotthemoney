// GA4 content_group from the page's address (web/src/lib/pagetype.ts, 2026-11-29). Run:
//   npx tsx --test scripts/pagetype.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pageTypeOf, PAGE_TYPES, type PageType } from "../web/src/lib/pagetype";

// Every page file under web/src/pages, a sample address it serves, and its type. A new page file
// fails the last test until it is added here (and, if needed, to lib/pagetype.ts).
const FILES: Record<string, [string, PageType]> = {
  "index.astro": ["/", "home"],
  "insiders/[slug].astro": ["/insiders/huang-jen-hsun/", "insider"],
  "insiders/[...rest].astro": ["/insiders/market-filer/", "market-insider"],
  "insiders/index.astro": ["/insiders/", "hub"],
  "congress/[slug].astro": ["/congress/nancy-pelosi/", "member"],
  "congress/index.astro": ["/congress/", "hub"],
  "stocks/[ticker].astro": ["/stocks/nvda/", "stock"],
  "stocks/[...rest].astro": ["/stocks/odone/", "market-stock"],
  "stocks/index.astro": ["/stocks/", "hub"],
  "companies/[slug].astro": ["/companies/echostar-corp/", "company"],
  "companies/[...rest].astro": ["/companies/ltc-properties-inc/", "company"],
  "lobbying/index.astro": ["/lobbying/", "lobbying"],
  "lobbying-issues/index.astro": ["/lobbying-issues/", "lobbying"],
  "lobbying-issues/[slug].astro": ["/lobbying-issues/taxation-internal-revenue-code/", "lobbying"],
  "lobbyist-contributions/index.astro": ["/lobbyist-contributions/", "lobbying"],
  "contracts/index.astro": ["/contracts/", "contracts"],
  "grants/index.astro": ["/grants/", "contracts"],
  "donations/index.astro": ["/donations/", "donations"],
  "outside-spending.astro": ["/outside-spending/", "donations"],
  "employer-gifts.astro": ["/employer-gifts/", "donations"],
  "rates/index.astro": ["/rates/", "rates"],
  "rates/i-bonds.astro": ["/rates/i-bonds/", "rates"],
  "rates/tips.astro": ["/rates/tips/", "rates"],
  "rates/treasury-yields.astro": ["/rates/treasury-yields/", "rates"],
  "markets/index.astro": ["/markets/", "rates"],
  "markets/largest-stock-exchanges.astro": ["/markets/largest-stock-exchanges/", "rates"],
  "guides/index.astro": ["/guides/", "guide"],
  "guides/[slug].astro": ["/guides/what-is-form-4/", "guide"],
  "faq.astro": ["/faq/", "guide"],
  "writing/index.astro": ["/writing/", "guide"],
  "writing/[slug].astro": ["/writing/some-article/", "guide"],
  "writing/authors/[slug].astro": ["/writing/authors/spot-the-money/", "guide"],
  "washington/index.astro": ["/washington/", "hub"],
  "congress-members.astro": ["/congress-members/", "hub"],
  "congress-trades.astro": ["/congress-trades/", "hub"],
  "congress-committees/index.astro": ["/congress-committees/", "hub"],
  "congress-committees/[slug].astro": ["/congress-committees/house-financial-services/", "hub"],
  "congress-votes.astro": ["/congress-votes/", "hub"],
  "industries/index.astro": ["/industries/", "hub"],
  "industries/[slug].astro": ["/industries/manufacturing/", "hub"],
  "company-financials.astro": ["/company-financials/", "hub"],
  "company-events.astro": ["/company-events/", "hub"],
  "executive-pay.astro": ["/executive-pay/", "hub"],
  "institutional-holders.astro": ["/institutional-holders/", "hub"],
  "large-holders.astro": ["/large-holders/", "hub"],
  "planned-sales.astro": ["/planned-sales/", "hub"],
  "disclosures/index.astro": ["/disclosures/", "hub"],
  "setups.astro": ["/setups/", "hub"],
  "screener.astro": ["/screener/", "hub"],
  "strategy-tester/[...page].astro": ["/strategy-tester/", "hub"],
  "feeds/index.astro": ["/feeds/", "hub"],
  "downloads/index.astro": ["/downloads/", "hub"],
  "about.astro": ["/about/", "other"],
  "privacy.astro": ["/privacy/", "other"],
  "terms.astro": ["/terms/", "other"],
  "contact.astro": ["/contact/", "other"],
  "methodology.astro": ["/methodology/", "other"],
  "corrections.astro": ["/corrections/", "other"],
  "developers.astro": ["/developers/", "other"],
  "journal/index.astro": ["/journal/", "other"],
  "watchlist/index.astro": ["/watchlist/", "other"],
  "watchlist/shared/index.astro": ["/watchlist/shared/", "other"],
  "404.astro": ["/404", "other"],
  "internal.astro": ["/internal/", "other"],
  // not a page readers land on: embeds load no analytics, od-parity answers only with a test switch
  "embed/congress/[slug].astro": ["/embed/congress/nancy-pelosi/", "other"],
  "embed/stocks/[ticker].astro": ["/embed/stocks/nvda/", "other"],
  "od-parity/[kind]/[key].astro": ["/od-parity/insider/huang-jen-hsun/", "other"],
};
// Pages the Worker builds on request (OdPageView passes onDemand).
const ON_DEMAND = new Set(["insiders/[...rest].astro", "stocks/[...rest].astro", "companies/[...rest].astro"]);
// Page files that may come and go (none today).
const OPTIONAL: Record<string, [string, PageType]> = {};

test("every page file maps to its type", () => {
  for (const [file, [path, want]] of Object.entries({ ...FILES, ...OPTIONAL })) {
    assert.equal(pageTypeOf(path, { onDemand: ON_DEMAND.has(file) }), want, `${file} (${path})`);
  }
});

test("every type is used by at least one page", () => {
  const used = new Set(Object.values(FILES).map(([, t]) => t));
  for (const t of PAGE_TYPES) assert.ok(used.has(t), t);
});

test("tracked and market pages at the same addresses are told apart by onDemand", () => {
  assert.equal(pageTypeOf("/insiders/x/"), "insider");
  assert.equal(pageTypeOf("/insiders/x/", { onDemand: true }), "market-insider");
  assert.equal(pageTypeOf("/stocks/x/"), "stock");
  assert.equal(pageTypeOf("/stocks/x/", { onDemand: true }), "market-stock");
  assert.equal(pageTypeOf("/companies/x/", { onDemand: true }), "company");
  assert.equal(pageTypeOf("/congress/x/", { onDemand: true }), "member");
});

test("the address is read the same with or without a trailing slash, query, hash or capitals", () => {
  for (const p of ["/stocks/NVDA", "/stocks/nvda/?ref=x", "/stocks/nvda/#t123", "/Stocks/nvda/"]) assert.equal(pageTypeOf(p), "stock", p);
  assert.equal(pageTypeOf(""), "home");
  assert.equal(pageTypeOf("/?utm_source=x"), "home");
  assert.equal(pageTypeOf("/no-such-section/"), "other");
});

test("every page file under web/src/pages has a type in this test", () => {
  const root = new URL("../web/src/pages/", import.meta.url).pathname;
  const files: string[] = [];
  const walk = (d: string): void => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith(".astro")) files.push(relative(root, p)); } };
  walk(root);
  const missing = files.filter((f) => !(f in FILES) && !(f in OPTIONAL));
  assert.deepEqual(missing, [], "add these page files to FILES with their type");
});

test("the layout writes the type on <html> and into the GA4 config, and on-demand pages say they are", () => {
  const layout = readFileSync(new URL("../web/src/layouts/BaseLayout.astro", import.meta.url), "utf8");
  assert.match(layout, /data-page-type=\{pageType\}/);
  assert.match(layout, /<Analytics contentGroup=\{pageType\} \/>/);
  assert.match(readFileSync(new URL("../web/src/components/Analytics.astro", import.meta.url), "utf8"), /content_group: contentGroup/);
  assert.match(readFileSync(new URL("../web/src/components/OdPageView.astro", import.meta.url), "utf8"), /onDemand=\{true\}/);
});
