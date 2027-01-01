// The type of a page, from its address: GA4's content_group (2026-11-29). GA4 then reports human
// landings per dataset, which is how the 8-week dataset gate is read. Pure; BaseLayout calls it
// with Astro.url.pathname and writes the result on <html data-page-type> and into the GA config.
// scripts/pagetype.test.ts maps every page file under web/src/pages/ to its type, so a new page
// fails the test until it has one here.

export type PageType =
  | "home" | "insider" | "member" | "stock" | "company" | "lobbying" | "contracts" | "donations"
  | "rates" | "guide" | "hub" | "market-insider" | "market-stock" | "other";

export const PAGE_TYPES: readonly PageType[] = [
  "home", "insider", "member", "stock", "company", "lobbying", "contracts", "donations",
  "rates", "guide", "hub", "market-insider", "market-stock", "other",
];

/** First path segment to type, for sections whose every page has one type. */
const SECTION: Record<string, PageType> = {
  "lobbying": "lobbying", "lobbying-issues": "lobbying", "lobbyist-contributions": "lobbying",
  "contracts": "contracts", "grants": "contracts",
  "donations": "donations", "outside-spending": "donations", "employer-gifts": "donations",
  "rates": "rates", "markets": "rates",
  "guides": "guide", "faq": "guide", "writing": "guide",
  // lists and screeners that lead to the entity pages
  "washington": "hub", "congress-members": "hub", "congress-trades": "hub", "congress-committees": "hub",
  "congress-votes": "hub", "industries": "hub", "company-financials": "hub", "company-events": "hub",
  "executive-pay": "hub", "institutional-holders": "hub", "large-holders": "hub", "planned-sales": "hub",
  "disclosures": "hub", "feeds": "hub", "downloads": "hub", "setups": "hub", "screener": "hub", "strategy-tester": "hub",
  "journal": "other",   // a signed-in visitor's private notebook
};

/**
 * The page's type. `onDemand` is true for pages the Worker builds on request (OdPageView): the
 * insiders and stocks outside the tracked set, at the same addresses as the tracked pages.
 */
export function pageTypeOf(pathname: string, opts: { onDemand?: boolean } = {}): PageType {
  const path = (pathname || "/").split(/[?#]/)[0].toLowerCase();
  const seg = path.split("/").filter(Boolean);
  if (seg.length === 0) return "home";
  const [first] = seg;
  const entity = seg.length >= 2;
  switch (first) {
    case "insiders": return entity ? (opts.onDemand ? "market-insider" : "insider") : "hub";
    case "congress": return entity ? "member" : "hub";
    case "stocks": return entity ? (opts.onDemand ? "market-stock" : "stock") : "hub";
    case "companies": return entity ? "company" : "hub";
  }
  return SECTION[first] ?? "other";
}
