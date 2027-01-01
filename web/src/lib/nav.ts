// The site's navigation, in one place: the footer columns (NAV, FOOT_ABOUT) and the header menus
// (HEADER). Pure data and small helpers, so the unit test can read it. The two are grouped
// differently on purpose: the header folds Washington, rates and guides into one "More" panel.
//
// An item with live: false is never rendered anywhere (its page does not exist yet); the change
// that builds the page flips the flag. Descriptions are one plain line, under 60 characters.

export interface NavItem { href: string; label: string; desc: string; live: boolean }
export interface NavGroup { key: string; label: string; href: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { key: "congress", label: "Congress", href: "/congress/", items: [
    { href: "/congress/", label: "Overview and trade map", desc: "Who in Congress is buying and selling", live: true },
    { href: "/congress-trades/", label: "Trade screener", desc: "Every disclosed trade, filtered your way", live: true },
    { href: "/congress-members/", label: "Members", desc: "Each member, party, seat and activity", live: true },
    { href: "/congress-committees/", label: "Committees", desc: "Committee members and their disclosed trades", live: true },
    { href: "/congress-votes/", label: "Votes", desc: "Recorded floor votes by member", live: true },
    { href: "/outside-spending/", label: "Outside spending", desc: "Independent spending in federal races", live: true },
  ] },
  { key: "insiders", label: "Insiders", href: "/insiders/", items: [
    { href: "/insiders/", label: "Overview and trade map", desc: "Corporate insiders buying and selling", live: true },
    { href: "/setups/", label: "Setups", desc: "Cluster buys and large insider buys, with who", live: true },
    { href: "/disclosures/", label: "Newest filings", desc: "The latest disclosures as they arrive", live: true },
    { href: "/planned-sales/", label: "Planned sales", desc: "Form 144 notices of proposed sales", live: true },
    { href: "/large-holders/", label: "Large holders", desc: "Owners of more than 5 percent of a company", live: true },
    { href: "/institutional-holders/", label: "Institutional holders", desc: "What funds report holding each quarter", live: true },
  ] },
  { key: "companies", label: "Companies", href: "/stocks/", items: [
    { href: "/stocks/", label: "Stocks and companies", desc: "Trades, contracts and lobbying, one page per company", live: true },
    { href: "/screener/", label: "Stock screener", desc: "Insider and Congress trades, one row per stock", live: true },
    { href: "/industries/", label: "Industries", desc: "Companies grouped by SEC industry code", live: true },
    { href: "/company-financials/", label: "Financials screener", desc: "Filed revenue, income and assets side by side", live: true },
    { href: "/company-events/", label: "Company events", desc: "Filings that announce company news", live: true },
    { href: "/executive-pay/", label: "Executive pay", desc: "What companies report paying their officers", live: true },
  ] },
  { key: "washington", label: "Washington", href: "/washington/", items: [
    { href: "/washington/", label: "Overview", desc: "Money moving through Washington", live: true },
    { href: "/lobbying/", label: "Lobbying", desc: "Lobbying reports, clients and registrants", live: true },
    { href: "/lobbying-issues/", label: "Lobbying by issue", desc: "Filings grouped by the issue they name", live: true },
    { href: "/lobbyist-contributions/", label: "Lobbyist contributions", desc: "Gifts and contributions reported by lobbyists", live: true },
    { href: "/donations/", label: "Donations", desc: "Campaign receipts reported to the FEC", live: true },
    { href: "/employer-gifts/", label: "Employer gifts", desc: "Donors to Congress by the employer they list", live: true },
    { href: "/contracts/", label: "Contracts", desc: "Federal contract awards by agency", live: true },
    { href: "/grants/", label: "Grants and loans", desc: "Federal grants and loans to recipients", live: true },
  ] },
  { key: "markets", label: "Markets", href: "/rates/", items: [
    { href: "/rates/", label: "Rates overview", desc: "Treasury rates and inflation in one place", live: true },
    { href: "/rates/i-bonds/", label: "I bonds", desc: "Current rate and the next reset", live: true },
    { href: "/rates/treasury-yields/", label: "Treasury yields", desc: "The yield curve, today and a month ago", live: true },
    { href: "/rates/tips/", label: "TIPS real yields", desc: "Inflation-protected Treasury yields", live: true },
    { href: "/markets/largest-stock-exchanges/", label: "World stock markets", desc: "The largest exchanges by market value", live: true },
  ] },
];

/** The footer's "About and data" column, in order. */
export const FOOT_ABOUT: { href: string; label: string }[] = [
  { href: "/about/", label: "About" },
  { href: "/guides/", label: "Guides" },
  { href: "/writing/", label: "Writing" },
  { href: "/faq/", label: "FAQ" },
  { href: "/methodology/", label: "Methodology" },
  { href: "/downloads/", label: "Downloads" },
  { href: "/feeds/", label: "RSS feeds" },
  { href: "/developers/", label: "Developers" },
  { href: "/guides/how-to-cite-and-reuse/", label: "How to cite" },
  { href: "/corrections/", label: "Corrections" },
  { href: "/terms/", label: "Terms" },
  { href: "/privacy/", label: "Privacy" },
  { href: "/contact/", label: "Contact" },
  { href: "/llms.txt", label: "llms.txt" },
];

export function liveItems(group: NavGroup): NavItem[] { return group.items.filter((i) => i.live); }

// ── the header ──────────────────────────────────────────────────────────────────────────────
export interface HeaderItem { href: string; label: string; desc: string }
export interface HeaderColumn { key: string; label: string | null; items: HeaderItem[] }
/** href null: the menu has no page of its own, so its word only opens the panel. */
export interface HeaderMenu { key: "congress" | "insiders" | "stocks" | "more"; label: string; href: string | null; columns: HeaderColumn[] }

const DESC = new Map(NAV.flatMap((g) => liveItems(g)).map((i) => [i.href, i]));
/** An item by address: the label and line NAV gives it, or a label of the header's own. */
const item = (href: string, label?: string, desc?: string): HeaderItem => {
  const n = DESC.get(href);
  if (!n && (!label || !desc)) throw new Error(`nav: no label for ${href}`);
  return { href, label: label ?? n!.label, desc: desc ?? n!.desc };
};
const one = (...items: HeaderItem[]): HeaderColumn[] => [{ key: "all", label: null, items }];

export const HEADER: HeaderMenu[] = [
  { key: "congress", label: "Congress", href: "/congress/", columns: one(item("/congress/"), item("/congress-trades/"), item("/congress-members/"), item("/congress-committees/"), item("/congress-votes/")) },
  { key: "insiders", label: "Insiders", href: "/insiders/", columns: one(item("/insiders/"), item("/setups/"), item("/disclosures/"), item("/planned-sales/"), item("/large-holders/"), item("/institutional-holders/")) },
  { key: "stocks", label: "Stocks", href: "/stocks/", columns: one(item("/stocks/", "All stocks"), item("/screener/"), item("/industries/"), item("/company-financials/"), item("/company-events/"), item("/executive-pay/")) },
  { key: "more", label: "More", href: null, columns: [
    { key: "washington", label: "Washington", items: [item("/washington/"), item("/lobbying/"), item("/lobbying-issues/"), item("/lobbyist-contributions/"), item("/donations/"), item("/employer-gifts/"), item("/outside-spending/"), item("/contracts/"), item("/grants/")] },
    { key: "rates", label: "Rates and markets", items: [item("/rates/"), item("/rates/i-bonds/"), item("/rates/treasury-yields/"), item("/rates/tips/"), item("/markets/largest-stock-exchanges/")] },
    { key: "learn", label: "Learn", items: [item("/guides/", "Guides", "How to read each kind of filing"), item("/writing/", "Writing", "Articles by our contributors"), item("/faq/", "FAQ", "Short answers to common questions"), item("/methodology/", "Methodology", "Where the data comes from and the rules we use")] },
  ] },
];

// Prefix rules for headerKeyFor: the longest matching prefix wins. A prefix ending in "-" matches a
// family of pages (/congress-trades/, /congress-members/ ...).
const RULES: [prefix: string, key: HeaderMenu["key"]][] = [
  ["/congress/", "congress"], ["/congress-", "congress"],
  ["/insiders/", "insiders"], ["/setups/", "insiders"], ["/disclosures/", "insiders"], ["/planned-sales/", "insiders"], ["/large-holders/", "insiders"], ["/institutional-holders/", "insiders"],
  ["/stocks/", "stocks"], ["/screener/", "stocks"], ["/companies/", "stocks"], ["/industries/", "stocks"], ["/company-", "stocks"], ["/executive-pay/", "stocks"],
  ["/washington/", "more"], ["/lobbying", "more"], ["/lobbyist-", "more"], ["/donations/", "more"], ["/employer-gifts/", "more"], ["/outside-spending/", "more"], ["/contracts/", "more"], ["/grants/", "more"],
  ["/rates/", "more"], ["/markets/", "more"], ["/guides/", "more"], ["/writing/", "more"], ["/faq/", "more"], ["/methodology/", "more"],
];

/** The header menu a page belongs to, or null (home, About, Watchlist and so on). */
export function headerKeyFor(pathname: string): HeaderMenu["key"] | null {
  let best: [string, HeaderMenu["key"]] | null = null;
  for (const r of RULES) if (pathname.startsWith(r[0]) && (!best || r[0].length > best[0].length)) best = r;
  return best ? best[1] : null;
}
