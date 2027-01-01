import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV, FOOT_ABOUT, liveItems, HEADER, headerKeyFor } from "../web/src/lib/nav";

test("live hrefs are unique and well formed", () => {
  const seen = new Set<string>();
  for (const g of NAV) {
    assert.ok(g.href.startsWith("/") && g.href.endsWith("/"));
    for (const i of liveItems(g)) {
      assert.ok(i.href.startsWith("/") && i.href.endsWith("/"), i.href);
      assert.ok(!seen.has(i.href), `duplicate ${i.href}`);
      seen.add(i.href);
    }
  }
});

test("descriptions are short and carry no dash punctuation", () => {
  for (const g of NAV) for (const i of g.items) {
    assert.ok(i.desc.length > 0 && i.desc.length < 60, `${i.href}: ${i.desc.length}`);
    assert.ok(!/[–—]|\s-\s|--/.test(i.desc), i.href);
    assert.ok(!/[–—]/.test(i.label), i.href);
  }
});

test("items that are not live stay out of liveItems", () => {
  for (const g of NAV) for (const i of liveItems(g)) assert.equal(i.live, true);
  assert.ok(liveItems(NAV[0]!).some((i) => i.href === "/congress-votes/"));   // live since the roll call page shipped
});

test("footer groups and links", () => {
  assert.deepEqual(NAV.map((g) => g.key), ["congress", "insiders", "companies", "washington", "markets"]);
  assert.equal(FOOT_ABOUT.length, 14);
  assert.equal(FOOT_ABOUT[0]!.label, "About");
  assert.equal(FOOT_ABOUT.at(-1)!.href, "/llms.txt");
});

test("the header menus hold the agreed pages in order", () => {
  const menus = Object.fromEntries(HEADER.map((g) => [g.key, g.columns.map((c) => c.items.map((i) => i.href))]));
  assert.deepEqual(HEADER.map((g) => [g.label, g.href]), [["Congress", "/congress/"], ["Insiders", "/insiders/"], ["Stocks", "/stocks/"], ["More", null]]);
  assert.deepEqual(menus.congress, [["/congress/", "/congress-trades/", "/congress-members/", "/congress-committees/", "/congress-votes/"]]);
  assert.deepEqual(menus.insiders, [["/insiders/", "/setups/", "/disclosures/", "/planned-sales/", "/large-holders/", "/institutional-holders/"]]);
  assert.deepEqual(menus.stocks, [["/stocks/", "/screener/", "/industries/", "/company-financials/", "/company-events/", "/executive-pay/"]]);
  assert.deepEqual(HEADER[3]!.columns.map((c) => c.label), ["Washington", "Rates and markets", "Learn"]);
  assert.deepEqual(menus.more, [
    ["/washington/", "/lobbying/", "/lobbying-issues/", "/lobbyist-contributions/", "/donations/", "/employer-gifts/", "/outside-spending/", "/contracts/", "/grants/"],
    ["/rates/", "/rates/i-bonds/", "/rates/treasury-yields/", "/rates/tips/", "/markets/largest-stock-exchanges/"],
    ["/guides/", "/writing/", "/faq/", "/methodology/"]]);
});

test("every page the footer groups name is in the header, once, with a short plain line", () => {
  const items = HEADER.flatMap((g) => g.columns.flatMap((c) => c.items)), hrefs = items.map((i) => i.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  for (const g of NAV) for (const i of liveItems(g)) assert.ok(hrefs.includes(i.href), i.href);
  for (const i of items) assert.ok(i.desc.length > 0 && i.desc.length < 60 && !/[–—]/.test(i.desc + i.label), i.href);
});

test("headerKeyFor on real paths", () => {
  const cases: [string, string | null][] = [
    ["/congress/", "congress"], ["/congress/nancy-pelosi/", "congress"], ["/congress-trades/", "congress"], ["/congress-committees/house-financial-services/", "congress"],
    ["/insiders/", "insiders"], ["/insiders/huang-jen-hsun/", "insiders"], ["/disclosures/", "insiders"], ["/setups/", "insiders"],
    ["/stocks/", "stocks"], ["/stocks/nvda/", "stocks"], ["/companies/nvidia-corp/", "stocks"], ["/industries/manufacturing/", "stocks"], ["/company-financials/", "stocks"],
    ["/washington/", "more"], ["/lobbying/", "more"], ["/lobbying-issues/tax/", "more"], ["/outside-spending/", "more"], ["/rates/i-bonds/", "more"], ["/markets/largest-stock-exchanges/", "more"],
    ["/guides/what-is-form-4/", "more"], ["/faq/", "more"], ["/methodology/", "more"], ["/about/", null], ["/", null], ["/watchlist/", null],
  ];
  for (const [p, k] of cases) assert.equal(headerKeyFor(p), k, p);
});
