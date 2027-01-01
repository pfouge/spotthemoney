// Guides: using this site, and the limits of the data. See the rules at the top of congress.ts.
// These two guides describe the site's own controls and rules, so they are the ones most likely
// to go out of date: every label they quote is listed in `ui` and every rule's file in `covers`.
import type { Guide } from "./types";
import type { GuideCtx } from "./ctx";
import { table, ext } from "./html";
import { citation, CITE_STYLES } from "../cite";
import { CONTACT_EMAIL } from "../seo";
import { JOURNAL_LIVE, SAVED_SCREENS_LIVE } from "../account";

const U = "2026-10-08";

export const siteGuides: ((c: GuideCtx) => Guide)[] = [
  // ───────────────────────────────────────────────────────────────────────────────────────
  (c) => ({
    slug: "how-to-use-the-trade-map", group: "site", updated: "2027-01-01",
    title: "How to use the trade map",
    seoTitle: ["How to Use the Trade Map: Scatter Chart, Heatmap and Filters", "How to Use the Spot the Money Trade Map"],
    description: ["The trade map shows one dot per stock: buying to the right, selling to the left, green for mostly purchases. What each filter does, and the heatmap view.", "One dot per stock, placed and coloured by buying and selling. What each trade map filter does."],
    answer: "The trade map shows one dot for each stock that members of Congress or company insiders traded in the period you pick. A dot's position shows how much was bought or sold, its size is the dollars involved, and its colour runs from red (mostly sales) through yellow to green (mostly purchases); a switch under the chart shows the same trades as a heatmap of tiles.",
    keyFacts: [
      "One dot per stock. Further right = more bought; further left = more sold. Bigger dot = more dollars.",
      "Colour is the share of dollars that were purchases: red, orange, yellow, lime, green.",
      "The map opens on the last 90 days in the Net view (all four quarters). Buying shows the right half; Selling shows the left half.",
      "The switch under the chart changes it to a heatmap of tiles and back.",
      "The period (7D, 30D, 90D, 1Y) counts trades by the date they were disclosed.",
      "Click a dot or a tile to open that stock's page. Filters are kept in the page address.",
    ],
    sections: [
      { id: "feed", h: "What is the notable trades feed on the home page?", html: `
<p>Further down the home page, under the map, a feed of notable trades opens on cluster buys. A cluster is ${c.notable.clusterInsiders} or more insiders buying one company within ${c.notable.clusterDays} days (a cluster buy), or selling it (a cluster sell). The other presets list single filings: real insider buys, stake changes of ${c.notable.stakePct} percent or more worth at least ${c.notable.stakeValue}, insider sales of ${c.notable.largeSale} or more, and congressional trades whose range starts at ${c.notable.congressLow} or more. The insider rules count only <a href="/methodology/#real-buys">real buys</a> and counted sales, so trades under a 10b5-1 plan, option exercises and the sales tied to them, and plan purchases are left out.</p>
<p>A cluster sell is held to a stricter test because insiders sell routinely. Each of the ${c.notable.sellInsiders} or more sellers must, over their sales in the span, stay outside any 10b5-1 plan and option exercises, total at least ${c.notable.sellValue}, and cut their own reported holding by at least ${c.notable.sellPct} percent. If no cluster was filed in the last 7 days, the feed shows 30 days and says so.</p>
<p>Choose Today, 7 days or 30 days by disclosure date, pick a preset (Cluster buys, Cluster sells, All clusters, Insider buys, Stake changes, Large sales, Congress or All), search by ticker, company or person, and sort by newest filed, largest or biggest stake change; the "Cluster buys" and "All clusters" presets can also be sorted by "Strongest", their starting order (<a href="#setups">what it means</a>). A cluster buy with under ${c.setups.clusterTotal} of real buys is hidden until you turn on "Show small clusters". Your choices are kept in the page address alongside the map's own. The feed covers every company whose insiders have filed Form 4 since October 2025, not only the companies on the map. When a window holds more insider buys or large sales than the page can carry, it lists the largest ones by value (for 1, 7 and 30 days, up to ${c.notable.capBuys} buys and ${c.notable.capSales} large sales) and says "Showing the N largest of M" with the true total. Clusters, stake changes and congressional trades are never cut. A company outside the large-company set has no page built in advance; its link opens when clicked. The rules are written out in the <a href="/methodology/#notable">methodology</a>, and every item links to its source filing. The list opens with the first twelve rows: choose "Show more" for the rest, and the arrow at the end of a row opens that row's details in place.</p>
<p>Each row is a sentence, such as "4 insiders bought $10.5M of" and a ticker. In a cluster's row the number is how many insiders are in the cluster. Open the row to see their names and, when more people traded, how many insiders of that company made an open-market purchase or sale between the cluster's first and last trade date, buyers and sellers together. Only real buys count toward a cluster buy.</p>` },
      { id: "setups", h: "What are Setups, and what does \"Strongest\" mean?", html: `
<p><a href="/setups/">Setups</a> is a list of stocks with recent real insider buying, shown at the top of the home page (the first ${c.setups.homeN}) and in full on its own page. Each stock has one row with one or more labels, from filings made public in the last ${c.setups.windowDays} days:</p>
<ul>
<li><strong>Cluster buy:</strong> ${c.notable.clusterInsiders} or more insiders with real buys within ${c.notable.clusterDays} days, adding up to at least ${c.setups.clusterTotal}.</li>
<li><strong>Large insider buy:</strong> one insider's real buys add up to at least ${c.setups.largeBuy}.</li>
<li><strong>Insiders and Congress:</strong> a real insider buy, and a purchase by a member of Congress with a reported range starting at ${c.notable.congressLow} or more.</li>
</ul>
<p>A row shows who bought, their roles, the dollars and how much each buyer's holding grew. The home page names up to ${c.setups.buyersShown} insiders per stock. ${c.pricesShown ? "A row can also show price facts beside the purchases" : "The list shows no share prices"}, and being on it is not a recommendation.${JOURNAL_LIVE ? ' The "Add to journal" link on a row starts an entry in your own <a href="/journal/">trade journal</a> with the ticker filled in.' : ""}</p>
<p>"Strongest" is the order of the list, and of cluster buys in the feed. It is an order only: not a rating of the stock and not a prediction, and no score is shown. It averages four equal parts, each capped: the dollars of real buys (nothing at ${c.setups.dollarsFloor} or less, full at ${c.setups.dollarsFull}), the number of buyers (full at ${c.setups.buyersFull}), the seniority of the ${c.setups.roleTop} most senior buyers, and how much their holdings grew (each buyer capped at ${c.setups.stakeCap}%, full at ${c.setups.stakeFull}%). The exact rules are in the methodology under <a href="/methodology/#setups">Setups</a> and <a href="/methodology/#cluster-order">the Strongest order</a>.</p>` },
      { id: "stock-screener", h: "How do I screen stocks by insider and Congress trades?", html: `
<p>Use the <a href="/screener/">stock screener</a>. It has one row for each stock with an insider <a href="/methodology/#real-buys">real buy</a>, a counted insider sale or a trade by a member of Congress that became public in the last ${c.ssWindows} days, and it opens on ${c.ssDefaultWindow}. Days are counted by the date a trade became public, never the trade date. It covers every company with Form 4 filings on record here and every stock in the House${c.hasSenate ? " and Senate" : ""} reports.</p>
<p>You can filter by who traded, buyer role, number of insider buyers, dollars bought, stake increase, how recently it was filed or disclosed, sector, party and chamber, search by ticker or company, and sort any column. Under "Who traded", "Insiders and Congress both bought" needs at least one insider real buy and at least one purchase by a member of Congress made public inside the same window, and the row shows both dates. The party and chamber filters keep a stock when such a member traded it; the counts in the row still cover every member.</p>
<p>Your view is kept in the page address, so you can share the link.${SAVED_SCREENS_LIVE ? ` With a free account you can also <a href="/guides/how-to-follow-members-insiders-and-stocks/#screens">save a screen</a>.` : ""} "Download these rows (CSV)" saves the stocks that match. The screener lists what was filed and does not rate stocks. The <a href="/methodology/#stock-screener">methodology</a> has the rules.</p>` },
      { id: "tiles", h: "What does the chart show?", html: `
<p>Each dot is one stock, labelled with its ticker where there is room. Two groups are on the chart at once. Across the chart is the page's own group: company insiders on the home page and the Insiders page, members of Congress on the Congress page. Up and down is the other group's buying minus its selling, so a dot above the middle line is a stock the other group bought more of than it sold.</p>
<p>The chart opens on the last 90 days in the <strong>Net</strong> view: all four quarters are drawn, with bought minus sold across. "Both buying" is the top right corner, "Both selling" the bottom left, and the other two corners are where the groups went opposite ways. <strong>Buying</strong> draws only the right half, and a dot's distance from the left edge is the dollars bought. <strong>Selling</strong> draws the left half, with dollars sold growing to the left.</p>
<p>Dot size is the dollars behind the dot. Colour is the share of those dollars that were purchases, by both groups together: red when nearly all were sales, yellow when buying and selling were about even, green when nearly all were purchases. Both axes are log scales, so each labelled step along an axis is a power of ten above the one before it, and anything under $10,000 sits on the axis line.</p>
<p>Hover over a dot to see each group's dollars bought, sold and net. Click it to open the stock's page with every trade listed. The list beside the chart ranks the same stocks, and its "Tickers" switch changes it to a ranking of people.</p>` },
      { id: "heatmap", h: "How do I see the heatmap instead?", html: `
<p>Use the switch directly under the chart: the scatter icon is on one side and the tile icon on the other. The heatmap draws the same filtered trades as one tile per stock. A tile's area is the dollars traded and its colour is the direction: green when buying outweighed selling, red when selling outweighed buying, stronger the more one-sided it was. In the Buying or Selling view the tiles are sized and shaded by that side alone.</p>
<p>The switch changes the picture only. The filters, the totals above the chart and the ranked list stay as they are, and "Reset" clears the filters without changing which chart you are on. The window and the view sit on the control line above the chart; every other filter is under "More filters", with "Reset" beside it. A small heatmap also sits under "More views" near the foot of the Congress and Insiders pages.</p>
<p>On the Congress and Insiders pages the second group on the scatter is not affected by that page's filters: insider figures there are real buys and counted sales, and Congress figures are all members. On the home page each group follows its own filters.</p>` },
      { id: "three-maps", h: "Which map am I looking at?", html: `
<p>The home page has three views: "All insiders" combines Congress and company insiders, "Congress" shows members only and "Corporate insiders" shows Form 4 filers only. The <a href="/congress/">Congress</a> and <a href="/insiders/">Insiders</a> pages open on their own map.</p>
<p>Dollar amounts for the two groups are built differently. Company insiders report exact shares and prices. Members of Congress report ranges, and the map uses the top of each range (see ${`<a href="/guides/congress-trade-amount-ranges/">amount ranges</a>`}). The line under the chart says what is plotted.</p>
<p>Another line under the map says which insider trades are counted. With every switch off it reads: "${c.mapNoteDefault}" It changes when you turn a switch on. The map has no minimum dollar amount.</p>` },
      { id: "filters", h: "What does each filter do?", html: `
${table(["Filter", "What it does"], [
  ["7D, 30D, 90D, 1Y", "The period, counted by the date a trade was disclosed. 1Y loads an older file of insider trades the first time you choose it."],
  ["Buying, Net, Selling", "Net (the starting view) shows bought minus sold in all four quarters. Buying shows dollars bought and the right half of the chart. Selling shows dollars sold and the left half. On the heatmap, Net colours tiles by direction and the other two size and shade tiles by that side alone."],
  ["Both chambers, House, Senate", "Limits Congress trades to one chamber."],
  ["Any party, Democrats, Republicans, Independents", "Limits Congress trades by party."],
  ["All roles, Officers, Directors, 10% owners", "Limits insider trades by the filer's relationship to the company."],
  ["Open-market, All codes", "Open-market keeps only real buys and counted sales (Form 4 codes P and S). All codes adds grants, exercises, tax withholdings and the rest."],
  ["No 10b5-1 plans, With plans", "Whether to include trades made under a schedule set up in advance."],
  ["Option exercises: No option exercises, With option exercises", "Whether to include option exercise sales and exercises reported as purchases. They are how option pay is taken and cashed in, so the map leaves them out unless you ask."],
  ["Employee plan and dividend purchases: Not included, Included", "Whether to include purchases made by an employee stock purchase plan, a dividend reinvestment or another company plan such as a 401(k). Left out unless you ask."],
  ["Market cap", "Limits the map to companies of one size band."],
  ["Tickers", "Type one or more tickers, separated by commas, to see only those."],
  ["Reset", "Returns every filter to its starting position."],
])}
<p>On the combined map, choosing a filter that belongs to one group narrows the map to that group: picking "Democrats" shows Democrats in Congress and hides company insiders, since insiders have no party.</p>` },
      { id: "window", h: "Why does the period use the disclosure date?", html: `
<p>Because that is when the public found out. Members of Congress have up to ${c.congressDeadlineDays} days to report, so a 30-day view by trade date would always look nearly empty and would fill in weeks later. Counting by disclosure date means "30D" answers the question "what was reported in the last 30 days?", and the answer does not change afterwards.</p>` },
      { id: "cap", h: "How are the market cap bands worked out?", html: `
<p>They are estimates from SEC filings, not live market values${c.pricesShown ? "" : ", because this site carries no licensed price feed"}. A company's size is its reported shares outstanding multiplied by the typical price in recent insider trades, or its reported public float when that is the better figure. The bands are:</p>
${table(["Band", "Estimated size"], c.capBands.map((b) => [b.label, b.range]))}
<p>Funds and some foreign companies have no usable figures and drop out when a band is selected. A company near a boundary may sit in the neighbouring band.</p>` },
      { id: "defaults", h: "Why does the insider map start with some trades hidden?", html: `
<p>To show decisions and leave out mechanics. Most Form 4 rows are pay arriving, options being exercised or tax being withheld; and many sales follow a schedule fixed long before. The starting view keeps real buys and counted sales. The switches under "More filters" are one click from the fuller picture. See ${`<a href="/guides/form-4-transaction-codes/">transaction codes</a>`} and ${`<a href="/guides/rule-10b5-1-trading-plans/">10b5-1 plans</a>`}.</p>
<p>Three kinds of row are never on the map: options and other derivatives, a trade already counted from another filing, and anything without a ticker.</p>` },
      { id: "share", h: "How do I share or save a view?", html: `
<p>Use "Share this view" under the map. The link carries your filters, the period, the view and whether you were on the scatter or the heatmap, so whoever opens it sees the same view. Links shared before the scatter was added still open the heatmap, and older links keep the period and view they were made with. Every chart on the site has its own Share button with a "Save image" option, and each row in a table of trades has a share icon that links straight to that trade. The same menu writes a citation for you in four styles; see ${`<a href="/guides/how-to-cite-and-reuse/">how to cite and reuse</a>`}.</p>
<p>To find a person or a stock directly, press <kbd>/</kbd> or use the search box at the top of any page.</p>` },
    ],
    faqs: [
      { q: "What do the colours on the trade map mean?", a: "Colour shows how much of the trading in a stock was buying. On the scatter chart a dot runs from red (nearly all sales) through yellow (about even) to green (nearly all purchases). On the heatmap, green means buying outweighed selling and red the reverse, stronger the more one-sided it was.", on: ["congress", "insiders", "stocks"] },
      { q: "How do I read the scatter chart on the trade map?", a: "Each dot is one stock. Left to right shows how much the page's own group bought or sold, up and down shows whether the other group was a net buyer or seller, and dot size is the dollars involved. Buying shows the right half, Selling the left half and Net all four quarters." },
      { q: "Does the trade map use the trade date or the filing date?", a: "The filing date. The 7D, 30D, 90D and 1Y periods count trades by when they were disclosed, because that is when the public could first see them." },
      { q: "What does \"Strongest\" mean on Setups and cluster buys?", a: "It is an order, not a rating or a prediction. Stocks with more dollars of real insider buys, more buyers, more senior roles and larger increases in holdings come first, each part capped, and no score is shown.", on: ["insiders"] },
      { q: "How do I screen stocks by insider and Congress trades?", a: `Use the stock screener. It lists one row per stock with insider or congressional trades made public in the last ${c.ssWindows} days, with filters for who traded, buyer role, dollars, sector and more. It does not rate stocks.`, on: ["stocks"] },
      { q: "Are the market cap bands live market values?", a: "No. They are estimates from SEC filings: reported shares outstanding times the typical price in recent insider trades, or the reported public float." },
      { q: "Can I share a filtered view of the trade map?", a: "Yes. \"Share this view\" under the map gives a link that keeps your filters, so the same view opens for anyone who follows it." },
    ],
    sources: [
      { name: "SEC Form 4 and instructions (transaction codes)", url: "https://www.sec.gov/files/form4data.pdf" },
      { name: "House periodic transaction report form (amount ranges)", url: "https://ethics.house.gov/wp-content/uploads/2026/02/Final-CY-2025-PTR-Form-1.pdf" },
    ],
    related: ["congress-trade-amount-ranges", "form-4-transaction-codes", "rule-10b5-1-trading-plans", "what-disclosure-data-cannot-tell-you"],
    seeLive: [{ label: "Setups: recent real insider buying", href: "/setups/" }, { label: "Stock screener", href: "/screener/" }, { label: "Trade map", href: "/" }, { label: "Methodology", href: "/methodology/" }],
    covers: ["web/src/lib/notable.ts", "web/src/components/NotableFeed.astro", "web/src/components/Heatmap.astro", "web/src/scripts/heatmap.ts", "web/src/scripts/scatter.ts", "web/src/lib/trade-cross.ts", "web/src/components/MiniCharts.astro", "web/src/components/MiniHeatmap.astro", "web/src/components/VizHome.astro", "web/src/lib/heatmap.ts", "web/src/lib/capband.ts", "web/src/scripts/share.ts", "shared/src/tradeclass.ts", "web/src/lib/setups.ts", "web/src/lib/mapnote.ts", "shared/src/clusterrule.ts", "web/src/lib/stockscreen.ts", "web/src/pages/screener.astro"],
    ui: [
      { text: "Setups", on: "/" }, { text: "Strongest", on: "/" }, { text: "Show small clusters", on: "/" }, { text: "Cluster buys", on: "/" }, { text: "Biggest stake change", on: "/" },
      { text: "All insiders", on: "/" }, { text: "Corporate insiders", on: "/" },
      { text: ">7D<", on: "/" }, { text: ">30D<", on: "/" }, { text: ">90D<", on: "/" }, { text: ">1Y<", on: "/" },
      { text: ">Net<", on: "/" }, { text: ">Buying<", on: "/" }, { text: ">Selling<", on: "/" },
      { text: "Both chambers", on: "/" }, { text: "Any party", on: "/" }, { text: "All roles", on: "/" }, { text: "10% owners", on: "/" },
      { text: "Open-market", on: "/" }, { text: "All codes", on: "/" }, { text: "No 10b5-1 plans", on: "/" }, { text: "With plans", on: "/" }, { text: "Option exercises", on: "/" }, { text: "No option exercises", on: "/" }, { text: "With option exercises", on: "/" }, { text: "Employee plan and dividend purchases", on: "/" }, { text: ">Not included<", on: "/" }, { text: ">Included<", on: "/" },
      { text: "Market cap", on: "/" }, { text: ">Reset<", on: "/" }, { text: ">Tickers<", on: "/" }, { text: "Share this view", on: "/" },
      { text: "Who traded", on: "/screener/" }, { text: "Insiders and Congress both bought", on: "/screener/" }, { text: "Filed or disclosed", on: "/screener/" }, { text: "Download these rows (CSV)", on: "/screener/" },
      { text: "Save image", on: "/" }, { text: "More filters", on: "/" }, { text: "Show more", on: "/" }, { text: "More views", on: "/congress/" }, { text: "Trade heatmap", on: "/congress/" }, { text: 'role="switch"', on: "/" },
    ],
    facts: [],
  }),

  // ───────────────────────────────────────────────────────────────────────────────────────
  (c) => ({
    slug: "what-disclosure-data-cannot-tell-you", group: "site", updated: "2027-01-01",
    title: "What disclosure data cannot tell you",
    seoTitle: ["What Congress and Insider Trade Data Cannot Tell You", "Limits of Congress and Insider Trade Data"],
    description: ["Public trade filings show what was traded and when it was reported. They do not show motive, knowledge, profit or the whole portfolio. The limits, in plain words.", "Trade filings show what was traded and when it was reported. They do not show motive, knowledge or profit."],
    answer: "Public filings show that a trade happened, roughly how large it was and when it was reported. They do not show why the person traded, what they knew, whether they made money, or what else they own, and nothing on this site is a recommendation to buy or sell.",
    keyFacts: [
      `Filings are late by design: up to ${c.congressDeadlineDays} days for Congress, two business days for insiders.`,
      "Congressional amounts are ranges; totals built from them are estimates.",
      "No filing states a reason or what the filer knew.",
      "Coverage is not complete: scanned filings wait to be read, and insiders are a tracked set.",
      "Past trades do not predict future prices.",
    ],
    sections: [
      { id: "motive", h: "Can a filing tell me why someone traded?", html: `
<p>No. A filing records a transaction. It has no field for a reason, and the people who file are not asked for one. A member of Congress may not even have placed the trade; a spouse or an adviser may have.</p>
<p>It is tempting to line a trade up with later news and infer knowledge. Sometimes that inference will be right. A filing cannot confirm it, and with hundreds of people making thousands of trades, some will precede good or bad news by chance. This site shows the record and leaves the inference out.</p>` },
      { id: "timing", h: "How old is the information by the time I see it?", html: `
<p>Older than it looks. A member of Congress may report up to ${c.congressDeadlineDays} days after trading, and some report later still. A company insider reports within two business days. So a congressional purchase you read about today may be six weeks old, and the price has moved since.</p>
<p>Anyone hoping to copy a trade is acting on stale information by construction. Whether that has worked in the past is argued over at length; this site does not test it and makes no claim either way.</p>` },
      { id: "size", h: "How exact are the dollar figures?", html: `
<p>For company insiders, exact: shares times price, as filed. For Congress, not exact at all: each trade is a range whose top can be fifteen times its bottom, and the map and charts here use the top (see ${`<a href="/guides/congress-trade-amount-ranges/">amount ranges</a>`}). A member's "total traded" is an upper estimate.</p>
<p>The site also applies a small number of written rules when adding trades up: options are kept out of buy and sell totals, option exercises, plan purchases and 10b5-1 plan trades are not counted as buying or selling by default, a trade reported on several filings is counted once, a few filings with an obvious error in the price box are corrected for display, and a price that cannot be a dollar price per share (for a stock with too few other trades to check it against) is not used at all. Each is described in the <a href="/methodology/#values">methodology</a>, and the underlying filings are never altered.</p>` },
      { id: "coverage", h: "Is every trade here?", html: `
<p>No, and the gaps are specific:</p>
<ul>
<li><strong>Scanned and paper filings</strong> from Congress cannot be read automatically and wait for a person to transcribe them${c.heldPaper ? ` (${c.heldPaper} at present)` : ""}.</li>
<li><strong>Senate reports</strong> are added in batches, not daily.</li>
<li><strong>Company insiders</strong> are covered for a tracked set of ${c.counts.tickers} stocks, not the whole market.</li>
<li><strong>Assets without a ticker</strong>, such as bonds and private funds, appear in tables but not on the map.</li>
<li><strong>Exempt holdings</strong>, including broad mutual funds and index funds, are never reported by members at all.</li>
</ul>
<p>The <a href="/methodology/#coverage">coverage section</a> of the methodology gives current counts for each source.</p>` },
      { id: "profit", h: "Can I tell whether someone made money?", html: `
<p>Not from these filings. Congressional reports give no price and no share count. Insider reports give a price for each trade but not the cost of shares received as pay, and a sale is rarely matched to a particular purchase. ${c.pricesShown ? "Price changes shown on this site start from the date a filing became public; they are not anyone's profit." : "This site carries no licensed price history, so it does not calculate returns for anyone."}</p>` },
      { id: "advice", h: "Is any of this investment advice?", html: `
<p>No. Spot the Money republishes public records and adds them up by stated rules. It does not recommend, rank or score trades, does not suggest copying anyone, and does not execute trades. The <a href="/terms/#advice">terms of use</a> say the same in full. If you are making a financial decision, check the original filing, which every row links to, and consider speaking to a licensed adviser.</p>` },
      { id: "errors", h: "What if something here is wrong?", html: `
<p>Tell us. A figure that does not match its source filing is an error and will be fixed and logged; the <a href="/corrections/">corrections page</a> explains how to report it. If the filing itself is wrong, only the person who filed it can amend it, and the amended version replaces the original here on the next update.</p>` },
    ],
    faqs: [
      { q: "Does a congressional stock trade prove insider trading?", a: "No. A filing shows that a trade happened and when it was reported. It does not show what the member knew or why they traded.", on: ["congress"] },
      { q: "Is Spot the Money investment advice?", a: "No. The site republishes public records and totals them by stated rules. It makes no recommendations and does not execute trades.", on: ["stocks"] },
      { q: "Can I see how much profit a member of Congress made on a trade?", a: "No. Congressional reports give a dollar range and a date, with no price or share count, so profit cannot be calculated from them." },
      { q: "Is every congressional and insider trade on the site?", a: "No. Scanned filings wait to be read by hand, Senate reports arrive in batches, insider filings are covered for a tracked set of stocks, and assets without a ticker are not on the map." },
    ],
    sources: [
      { name: "5 U.S.C. § 13105, filing of congressional reports", url: "https://www.law.cornell.edu/uscode/text/5/13105" },
      { name: "SEC Form 4 and instructions", url: "https://www.sec.gov/files/form4data.pdf" },
      { name: "Investor.gov: insider trading", url: "https://www.investor.gov/introduction-investing/investing-basics/glossary/insider-trading" },
    ],
    related: ["congress-stock-trading-rules", "congress-trade-amount-ranges", "insider-buying-vs-insider-selling", "how-to-use-the-trade-map"],
    seeLive: [{ label: "Methodology", href: "/methodology/" }, { label: "Coverage", href: "/methodology/#coverage" }, { label: "Corrections", href: "/corrections/" }],
    covers: ["web/src/lib/joint.ts", "shared/src/tradevalue.ts", "web/src/lib/coverage.ts", "web/src/pages/terms.astro"],
    ui: [],
    facts: ["stockAct"],
  }),
  // ───────────────────────────────────────────────────────────────────────────────────────
  (c) => {
    // The examples are produced by the same code as the Cite menu (lib/cite.ts), so they cannot
    // show a format the menu does not produce.
    const sample = { title: "Late congressional trade disclosures", url: "https://spotthemoney.com/guides/late-congressional-trade-disclosures/", updated: U, accessed: U };
    const examples = CITE_STYLES.map((st) => [st.label, citation(st.key, sample).html]);
    return {
      slug: "how-to-cite-and-reuse", group: "site", updated: "2027-01-01",
      title: "How to cite and reuse Spot the Money",
      seoTitle: ["How to Cite and Reuse Spot the Money Data", "How to Cite Spot the Money"],
      description: ["How to credit Spot the Money in an article, paper or post, how to cite the original government filing, and the legal limits on reusing congressional and FEC records.", "How to credit Spot the Money, cite the original filing, and stay within the legal limits on reusing the records."],
      answer: "You may quote figures, tables and charts from Spot the Money with a credit to spotthemoney.com and a link to the page you used; every page, chart and trade has a Cite button that writes the citation for you. For anything that matters, cite the original government filing as well, which every row links to.",
      keyFacts: [
        "Credit line: \"Source: Spot the Money (spotthemoney.com)\", linked to the page.",
        "The Cite button gives the citation in plain, APA, MLA and Chicago form with today's date filled in.",
        "The government filing is the authority; this site is the compilation.",
        "Federal law limits commercial use of congressional reports and of FEC donor details.",
        "Charts can be embedded or saved as images with the site name on them.",
        "Trades, lobbying filings, contract awards and rates can be downloaded as free CSV files from the downloads page.",
      ],
      sections: [
        { id: "credit", h: "How should I credit the site?", html: `
<p>Name the site and link to the page the figure came from. In running text, "according to Spot the Money" with a link is enough. Under a chart or table, use <strong>Source: Spot the Money (spotthemoney.com)</strong>.</p>
<p>Link to the specific page, not the home page. Pages are rebuilt as new filings arrive, so say when you looked: a total you quote today may be different next week.</p>` },
        { id: "cite-button", h: "How do I get a formatted citation?", html: `
<p>Use the "Cite" button at the top of any page. It opens a small panel with the citation in four styles, each with the page's last-updated date and today's date already filled in, and a "Copy citation" button. Charts and single trades have the same panel behind their Share buttons, with a link that goes straight to that chart or that row.</p>
<p>The four styles look like this:</p>
${table(["Style", "Example"], examples)}
<p>Copying keeps the italics when you paste into a word processor. A citation for a single trade also names the original filing and gives its address.</p>` },
        { id: "original", h: "Should I cite this site or the original filing?", html: `
<p>Both, when the claim matters. The filing made with the government is the record; this site reads it, adds it up by stated rules and links back to it. If you report that a member of Congress sold a stock, the member's own report is the source and this site is where you found it.</p>
<p>Every row in every table has a link to its filing in the last column: the Form 4 on the SEC's EDGAR system, or the periodic transaction report on the House Clerk's or the Senate's site. The "Sources and method" section at the foot of each member, insider, stock and company page lists how many filings from each source are behind the page, the dates they span, and where to read them.</p>
<p>Totals, rankings and charts are this site's arithmetic. Cite those to this site, and read the <a href="/methodology/">methodology</a> for the rules used, especially for <a href="/guides/congress-trade-amount-ranges/">congressional amounts</a>, which are tops of ranges.</p>` },
        { id: "charts", h: "Can I use the charts and tables?", html: `
<p>Yes, with the credit. Three ways are built in:</p>
<ul>
<li><strong>Link.</strong> Each chart's Share button gives a link that opens the page at that chart.</li>
<li><strong>Image.</strong> "Save image" in the same menu downloads the chart as a picture with its title, legend, the site name and the date.</li>
<li><strong>Embed.</strong> Charts on member and stock pages offer embed code that shows the live chart on your own site with a source line.</li>
</ul>
<p>Please do not crop out the site name or alter the figures. If you rebuild a chart from the numbers, credit the site as the source of the data.</p>` },
        { id: "limits", h: "Are there legal limits on reuse?", html: `
<p>Yes, two, and they apply to anyone who uses the records, not only to this site:</p>
<ul>
<li><strong>Congressional financial disclosure reports</strong> may not be used for a commercial purpose (news and media reporting to the general public is excepted), to establish anyone's credit rating, or to solicit money (${ext("https://www.law.cornell.edu/uscode/text/5/13107", "5 U.S.C. § 13107(c)")}).</li>
<li><strong>Information copied from FEC reports</strong> may not be sold or used to solicit contributions or for commercial purposes (${ext("https://www.fec.gov/updates/sale-or-use-contributor-information/", "FEC guidance")}). This site publishes donation totals only, never individual donors.</li>
</ul>
<p>SEC filings, lobbying reports, contract records and Treasury rates carry no comparable restriction. The full reuse terms are in the <a href="/terms/#reuse">terms of use</a>. This is a summary, not legal advice.</p>` },
        { id: "bulk", h: "Can I download the data?", html: `
<p>Yes. The <a href="/downloads/">downloads page</a> lists every file, free and without signing up. They are plain CSV files that open in Excel, Google Sheets or any statistics package, and they hold the same rows the pages show, each with a link to its original filing or, for the rate and market tables, its source.</p>
<ul>
<li><strong>One member or one ticker.</strong> Use the "Download CSV" link above the trade table on a member's page or a stock's page. A member's file holds every trade on record, including those beyond the newest 200 the page lists.</li>
<li><strong>Everything at once.</strong> The downloads page has one file with every congressional trade, insider transactions cut into one file per quarter, lobbying filings per quarter, federal grants, loans and direct payments, lobbyist contribution reports (LD-203) per year (a year too large for one file is cut by half-year, and a half-year too large for one file into numbered parts), federal contract awards (each with its sub-agency, end date, the description the agency entered, and its industry code with the code's title), the roster of members with their committee seats, one row per recorded roll call of the House and the Senate (<code>congress-votes.csv</code>; members' individual positions are in monthly working files listed on the developers page), itemized contributions to members' committees added up by the donors' employer (<code>employer-gifts-&lt;cycle&gt;.csv</code>, one row per employer group and member), independent expenditures reported to the FEC with a column that says which rows are counted (<code>independent-expenditures.csv</code>), a list of the companies with the industry code the SEC assigns to each (<code>companies.csv</code>), ${c.form144Shown ? "the Form 144 notices of planned sales shown on stock and company pages (<code>planned-sales-form144.csv</code>; a notice is a plan to sell, not a sale), " : ""}${c.schedule13Shown ? "the ownership statements of large holders on Schedules 13D and 13G (<code>large-holders-13d-13g.csv</code>; a statement says what a holder owned on a date, it is not a trade), " : ""}${c.instShown ? "the institutional managers that report each company in Form 13F (<code>institutional-holders.csv</code>, the largest managers for each company, and <code>institutional-holders-by-company.csv</code>, one row per company; positions on one quarter-end day, not trades, and sums that can count shares twice), " : ""}${c.financialsShown ? "the figures from companies' annual and quarterly reports shown on stock and company pages (<code>company-financials.csv</code>; one row per company and period, as filed, in the company's own currency, with two ratios this site works out from them in columns of their own), " : ""}${c.eventsShown ? "the Form 8-K reports of companies with a page (<code>company-events.csv</code>; one row per report, with its item numbers and the SEC's heading for each, not its text), " : ""}${c.execPayShown ? "executive pay as companies filed it in the Pay Versus Performance table (<code>executive-pay.csv</code>; one row per company and fiscal year, no person named), " : ""}Treasury and I bond rates, and a table of the world's largest stock markets by size, as the World Federation of Exchanges publishes it (<code>world-stock-markets.csv</code>).</li>
<li><strong>A filtered stock list.</strong> "Download these rows (CSV)" on the <a href="/screener/">stock screener</a> saves the stocks that match your filters. The file is made in your browser.</li>
<li><strong>What the columns mean.</strong> The downloads page explains every column. Congressional rows carry a low and a high amount, never an exact value; Form 4 rows carry shares, price and value, and the shares the insider owns afterwards (<code>shares_owned_after</code>) with the change in that holding in percent (<code>holdings_change_pct</code>). In the trade files <code>side</code> is the side the form gave, whether or not the row is counted; two columns at the end say what the site counts: <code>counted_as</code> (<code>real_buy</code>, <code>sale</code> or empty) and <code>not_counted_reason</code> (<code>option_exercise</code>, <code>espp</code>, <code>drip</code>, <code>company_plan</code>, <code>plan_10b5_1</code>, <code>duplicate</code> or <code>exercise_sale</code>). Lobbying rows carry every issue area the filing names (<code>all_issue_codes</code>, <code>all_issues</code>) beside the first one; the amount is for all of them together.</li>
</ul>
<p>The files are rebuilt whenever the site is, at least once a day and more often on trading days, and their addresses do not change, so a script can fetch the same address each day. Please fetch a file at most once a day and do not crawl the pages instead.</p>
<p>If you are writing a script, start at the <a href="/developers/">developers page</a>. It lists every CSV file and RSS feed, says what stays the same between builds (addresses, and the name and meaning of each column) and what does not, and points to one JSON file, the catalogue, that lists every file with its row count and columns. There is no query API and no API key: the data is published as files. That page also lists the JSON files the site's own pages load, among them the ones behind the stock screener and the <a href="/setups/">setups page</a>; their layout follows the pages and can change without notice.</p>
<p>There is no file of individual campaign donors: this site holds a recent sample of receipts and never lists individual donors. The one donations file, <code>employer-gifts-&lt;cycle&gt;.csv</code>, adds up itemized receipts by the employer each donor wrote, for each member credited, and names no donor. The limits on reuse described above apply to downloaded files exactly as they do to the pages; the files with congressional trades fall under 5 U.S.C. § 13107(c). For anything the files do not cover, write to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>` },
        { id: "errors", h: "What if the figure I cited is later corrected?", html: `
<p>Filings are amended and this site fixes its own mistakes. A correction that changes a published number is logged on the <a href="/corrections/">corrections page</a> with its date. Because pages change, the access date in your citation is what shows which version you saw.</p>` },
      ],
      faqs: [
        { q: "How do I cite Spot the Money?", a: "Credit \"Spot the Money (spotthemoney.com)\" and link to the page you used. The Cite button on every page gives a ready-made citation in plain, APA, MLA and Chicago style with the access date filled in." },
        { q: "Can I use Spot the Money charts in an article?", a: "Yes, with a credit and a link. Each chart can be linked, saved as an image that carries the site name, or embedded on member and stock pages." },
        { q: "Is Spot the Money data free to reuse?", a: "Figures may be quoted and reused with a credit and a link. Federal law separately limits commercial use of congressional disclosure reports and of donor details from FEC reports." },
        { q: "Can I download congressional stock trades as a CSV file?", a: "Yes. Spot the Money offers free CSV files with no sign-up: one with every congressional trade on record, one per member, and one per ticker (a company's share classes share one file, under its main ticker), each row with a link to the original report. Federal law bars commercial use of congressional disclosure reports other than by news media.", on: ["congress"] },
        { q: "Is there a free download of insider trading (Form 4) data?", a: "Yes. The downloads page has Form 4 transactions as free CSV files, one per quarter plus a file for the last 90 days, and one file per ticker. Each row has the insider, the transaction code, shares, price, value and a link to the filing on SEC EDGAR.", on: ["insiders"] },
        { q: "Does Spot the Money have an API?", a: "There is no query API and no API key. The data is published as free files a script can fetch: CSV downloads, RSS feeds and a JSON catalogue that lists every file with its row count and columns. The developers page describes them and what stays the same between builds." },
        { q: "Should I cite the original filing or Spot the Money?", a: "Cite the original government filing for the fact of a trade, and this site for totals, rankings and charts it computed. Every row links to its filing." },
      ],
      sources: [
        { name: "5 U.S.C. § 13107, public access to congressional reports and limits on their use", url: "https://www.law.cornell.edu/uscode/text/5/13107" },
        { name: "FEC: sale or use of contributor information", url: "https://www.fec.gov/updates/sale-or-use-contributor-information/" },
        { name: "52 U.S.C. § 30111", url: "https://www.law.cornell.edu/uscode/text/52/30111" },
      ],
      related: ["what-disclosure-data-cannot-tell-you", "congress-trade-amount-ranges", "how-to-use-the-trade-map", "campaign-donations-fec-data"],
      seeLive: [{ label: "Free CSV downloads", href: "/downloads/" }, { label: "Terms of use: reusing the data", href: "/terms/#reuse" }, { label: "Methodology", href: "/methodology/" }, { label: "Corrections", href: "/corrections/" }],
      covers: ["web/src/lib/cite.ts", "web/src/scripts/share.ts", "web/src/components/SourcePanel.astro", "web/src/pages/terms.astro", "web/src/lib/downloads.ts", "web/src/lib/csv.ts", "web/src/pages/downloads/index.astro", "web/src/components/DownloadCsv.astro", "web/src/lib/datafiles.ts", "web/src/pages/developers.astro"],
      ui: [{ text: "<span>Cite</span>", on: "/congress/" }, { text: "Copy citation", on: "/congress/" }, { text: ">Chicago<", on: "/congress/" }, { text: "Save image", on: "/congress/" }, { text: "Sources and method", on: "/stocks/aapl/" }, { text: "Download CSV", on: "/congress/" }, { text: "Free CSV downloads", on: "/downloads/" }, { text: "congress-trades.csv", on: "/downloads/" }, { text: "Data files for developers", on: "/developers/" }, { text: "What stays the same", on: "/developers/" }, { text: "/data/stock-screener.json", on: "/developers/" }, { text: "/data/setups.json", on: "/developers/" }, { text: "Download these rows (CSV)", on: "/screener/" }],
      facts: [],
    };
  },

  // ───────────────────────────────────────────────────────────────────────────────────────
  (c) => ({
    slug: "how-to-follow-members-insiders-and-stocks", group: "site", updated: "2027-01-01",
    title: "How to follow members, insiders and stocks",
    seoTitle: ["How to Follow Congress, Insider and Stock Trades: Watchlists", "How Spot the Money Watchlists Work"],
    description: ["Follow a member of Congress, a corporate insider, a stock or a company and see every newly disclosed trade on one watchlist page. How it works, what it costs (nothing) and what it keeps.", "Free watchlists for members of Congress, insiders, stocks and companies, and how new trades show up."],
    answer: "Press Follow on any member, insider, stock or company page and sign in with an emailed code or a Google, Microsoft or GitHub account; the account is free. Your watchlist page then lists every trade disclosed by what you follow, newest first, with the ones that arrived since your last visit marked New.",
    keyFacts: [
      "Follow buttons are on every member, insider, stock and company page, small companies included.",
      "An account is free and needs only an email address; there is no password.",
      `A trade appears when it is disclosed: up to ${c.congressDeadlineDays} days after the trade for Congress, usually within days for insiders.`,
      "Lists are private until you share one; a shared list is visible to anyone with its link.",
      "You can delete your account and everything in it from the watchlist page.",
      "Without an account, three RSS feeds carry the newest congressional and insider trades to a feed reader.",
    ],
    sections: [
      { id: "follow", h: "How do I follow someone?", html: `
<p>Open the page of the member of Congress, corporate insider, stock or company you want to keep an eye on and press <strong>Follow</strong> beside the name. If you are not signed in, a short note says what the free account is for; choose Create a free account or Sign in, and the site brings you back to the same page, where the follow is completed for you. You can also use <strong>Sign up free</strong> or <strong>Sign in</strong> at the top of any page. Press the button again (it then reads <strong>Following</strong>) to stop following. The button is on stocks, companies and insiders outside the large-company set too.</p>
<p>Following a stock covers every trade in that ticker, by members of Congress and by insiders, and the company's other tickers shown on that page. Following a company covers all of its listed share classes. Following a person covers every trade they report, whatever the stock. Use the search box or the <a href="/congress/">Congress</a>, <a href="/insiders/">Insiders</a> and <a href="/stocks/">Stocks</a> lists to find a page.</p>` },
      { id: "watchlist", h: "What does the watchlist page show?", html: `
<p><a href="/watchlist/">Your watchlist</a> starts with the trades disclosed by what you follow since you last opened it, each marked <strong>New</strong>, then the earlier trades from the last twelve months. Each row gives the date the trade was disclosed, who filed it, what it was, the stock, its size as filed and a link to the original filing. The bookmark icon at the top of every page shows how many new trades are waiting.</p>
<p>A trade counts as new when it reached the site after your last visit and was disclosed in the last ${c.feedNewMaxAgeDays} days. When the site loads older filings, for example after adding a source or extending its history, those trades go straight to the earlier trades and do not raise the count.</p>
<p>Under <strong>Your lists</strong>, each page you follow has its own line. A stock or a company shows a small three-month price chart from TradingView beside <strong>Who traded it, last ${c.watchWindowDays} days</strong>: the corporate insiders and members of Congress who disclosed trades in it in that window, with what each bought or sold and when. A member of Congress or an insider shows bars of their trades disclosed per month over the last year (buys above the line, sales below), their latest trade, their totals for the last ${c.watchWindowDays} days and the tickers they traded. These figures come from the same calculations as the full pages and are refreshed each time the site is updated; the price charts are TradingView's, delayed${c.pricesShown ? "" : ", and the site stores no prices"}. Bought and sold there follow the <a href="/guides/form-4-transaction-codes/#real-buy">real-buy rule</a>. A followed page with no chart card shows its latest trades (up to ${c.plainRowTrades}) and no price chart.</p>
<p>In the list of trades, sizes are shown as filed: a dollar range for Congress (see ${`<a href="/guides/congress-trade-amount-ranges/">amount ranges</a>`}) and shares at a price for insiders. The stock and person pages, and the figures beside each followed page, apply the site's rules for options, plan purchases and joint filings; the trade list does not, so check the full page before adding up its rows.</p>
<p>A trade appears when it becomes public, not when it happened. Members of Congress have up to ${c.congressDeadlineDays} days to report, so a trade can arrive weeks after its date; insider Form 4 filings are due within two business days. See ${`<a href="/guides/late-congressional-trade-disclosures/">late disclosures</a>`}.</p>` },
      { id: "lists", h: "Can I keep more than one list?", html: `
<p>Yes. Everything you follow starts on <strong>My watchlist</strong>. On the watchlist page you can create more lists (up to 20, each with up to 500 pages), rename them, move a page from one list to another and delete lists you no longer need. Your first list cannot be deleted. The trades section always covers every list together.</p>` },
      { id: "share", h: "How do I share a list?", html: `
<p>Press <strong>Share with a link</strong> on a list. Anyone with the link can see the list's name, the pages on it and their trades disclosed in the last 90 days; they never see your email address. Someone who is signed in can press <strong>Copy to my watchlist</strong> to start their own copy. Press <strong>Stop sharing</strong> and the link stops working at once. A shared list shows what someone chose to follow; it is not a recommendation.</p>` },
      { id: "account", h: "What does an account keep, and how do I delete it?", html: `
<p>Your email address, the pages you follow, your lists and when you last opened the watchlist page, so the site can mark what is new.${JOURNAL_LIVE || SAVED_SCREENS_LIVE ? ` It also keeps what you save in ${[JOURNAL_LIVE && 'the <a href="/journal/">trade journal</a>', SAVED_SCREENS_LIVE && "saved screens"].filter(Boolean).join(" and ")}, which only you can see and which is removed with the account.` : ""} Sign-in is handled by WorkOS; the site never sees a password. The details are in the <a href="/privacy/#accounts">privacy policy</a>. To leave, press <strong>Delete my account</strong> on the watchlist page: the account, its lists and the sign-in are removed straight away.</p>
${c.alertsEnabled
  ? `<p>If you turn on an <a href="#alerts">email digest</a>, the account also keeps that choice and what the digest needs; deleting the account removes it.</p>`
  : `<p>Email alerts are not offered yet. When they are, they will be something you switch on yourself, with an unsubscribe link in every message.</p>`}` },
      ...(c.alertsEnabled ? [{ id: "alerts", h: "Can I get new trades by email?", html: `
<p>Yes, if you turn it on. Under <strong>Email digest</strong> on the watchlist page, choose <strong>Daily</strong>, <strong>Weekly, on Mondays</strong> or the <strong>Morning email</strong>. A daily or weekly digest is one email listing the trades newly published for the pages you follow, on every list together, sent to the address you sign in with. It is off until you choose otherwise, and <strong>Off</strong> stops it at once.</p>
<p>A daily or weekly digest is put together after the site's daily update, so it arrives at no fixed hour, and only when there is something new: a quiet day or week brings no email. It lists trades disclosed in the last ${c.alertMaxAgeDays} days. A row from a congressional report is one line with the range as reported. A Form 4 is summed up per filing, with the shares and the price as filed and no dollar total, and buys and sales in it follow the same real-buy rule as the rest of the site. Each line links to the page on this site and names the original filing. A digest states what was filed; it gives no reason for a trade and is not advice.</p>
<p>The morning email is for US trading days and is meant to arrive before the market opens. You choose what is in it: <strong>New setups</strong> (stocks newly on the <a href="/setups/">setups</a> list, in that page's order, which is not a rating), <strong>Trades in stocks and pages I follow</strong>, or both. No email is sent when there is nothing new, and a trade or a setup already sent to you is not sent again.${SAVED_SCREENS_LIVE ? ' New matches of a <a href="#screens">saved screen</a> with email turned on go into the same morning email.' : ""}</p>
<p>Every email ends with an unsubscribe link. It opens a page with one button and needs no sign-in; mail programs that offer their own unsubscribe button can use it too. A digest that could not be sent within ${c.alertPendingDays} days is dropped, and the text of a sent one is erased after ${c.alertBodyDays} days. What is kept for this is set out in the <a href="/privacy/#email-alerts">privacy policy</a>.</p>` }] : []),
      ...(SAVED_SCREENS_LIVE ? [{ id: "screens", h: "Can I save a stock screen?", html: `
<p>Yes, with a free account. On the <a href="/screener/">stock screener</a>, choose "Sign in to save screens" if you are not signed in, set your filters, type a name under <strong>Save this screen</strong> and press Save. Your saved screens are listed there in any browser where you are signed in, each as a link that opens it, with a <strong>Remove</strong> button. A screen keeps your filters, not the rows, so it shows what matches on the day you open it. Saving under the same name replaces the screen. You can keep up to ${c.accountScreensMax}, and only you can see them.${c.alertsEnabled ? " Turn on <strong>Email me new matches</strong> beside a screen to have new matches listed in one morning email on US trading days; the same match is not sent twice." : ""}</p>` }] : []),
      ...(JOURNAL_LIVE ? [{ id: "journal", h: "Can I keep a record of my own trades?", html: `
<p>Yes, in the <a href="/journal/">trade journal</a>, a private notebook in your account. For each trade you write down the ticker, whether it was long (bought first) or short (sold first), the entry date and price and the number of shares. You can add a stop (the price at which you plan to get out of a losing trade), a target, notes, what led to the trade, and later the exit. The "Add to journal" link on a <a href="/setups/">setup</a>, and the <strong>Journal</strong> button beside Cite and Share on a stock's page, fill in the ticker and the link for you.</p>
<p>A closed trade shows the gain or loss in dollars and percent, before fees and taxes. If your stop was on the losing side of your entry price, it also shows the result as a multiple of the risk you planned: 2 means you gained twice what you had risked. Open trades show no current price. You can edit, delete and export your entries as a CSV file, and keep up to ${c.journalMax}. The site does not connect to a broker and places no trades.</p>` }] : []),
      { id: "feeds", h: "Can I follow new trades without an account?", html: `
<p>Yes, with RSS. The <a href="/feeds/">RSS feeds</a> page lists three feeds that any feed reader can subscribe to, with no sign-up: the ${c.feedCongressItems} newest transactions from congressional reports, the ${c.feedPurchaseItems} newest Form 4 filings with a real buy, and the ${c.feedInsiderItems} newest with a real buy or a counted sale. Each item is one sentence stating what the filing shows, with a link to the row on this site and the address of the original filing.</p>
<p>The feeds cover the site as a whole. There is no feed for one member, insider or stock: the Follow button and a watchlist do that. An insider item stands for one filing, so a sale filled in several lots is added up into one item, and awards, option exercises and the sales tied to them, plan purchases, 10b5-1 plan trades, gifts and shares withheld for tax are not counted as buys or sales (see ${`<a href="/guides/form-4-transaction-codes/">transaction codes</a>`}). Rows still under review are never in a feed. The feeds are rebuilt with the site, which on a trading day is several times, and the site does not know who reads them.</p>` },
    ],
    faqs: [
      { q: "Does a Spot the Money account cost anything?", a: "No. Accounts and watchlists are free, and the site never asks for a payment." },
      { q: "How quickly does a new trade show up on my watchlist?", a: `As soon as the site has loaded the filing, usually within a day of it becoming public. Members of Congress can report up to ${c.congressDeadlineDays} days after a trade, so the trade itself may be weeks old.` },
      { q: "Can other people see what I follow?", a: "Only if you share a list, and then only that list: its name, the pages on it and their recent trades. Your email address is never shown." },
      { q: "Where do the price charts on my watchlist come from?", a: `From TradingView: the free TradingView widget, in a three-month view. Prices there are delayed, not real-time. ${c.pricesShown ? "The" : "Spot the Money stores no prices, and the"} trade figures beside each chart come from government filings, not from the chart.` },
      { q: "Can I follow new trades without an account?", a: `Yes. The RSS feeds page lists three feeds a feed reader can subscribe to: the ${c.feedCongressItems} newest congressional transactions, the newest insider real buys, and insider real buys and counted sales together. They cover the whole site, not one member or stock.` },
      c.alertsEnabled
        ? { q: "Will I get email alerts?", a: "Only if you turn them on. The watchlist page offers a daily or weekly email digest of newly published trades for the pages you follow, or a morning email before the US market opens on trading days. It is off by default, and every email has a one-click unsubscribe link." }
        : { q: "Will I get email alerts?", a: "Not yet. New trades appear on your watchlist page and as a count on the bookmark icon. Email alerts, when added, will be opt-in." },
      ...(c.alertsEnabled ? [{ q: "What is in the morning email?", a: "New setups and new trades for the pages you follow, as you choose. It is for US trading days, before the market opens, and none is sent when there is nothing new. It lists what was filed and is not investment advice." }] : []),
    ],
    sources: [
      { name: "SEC: Form 4 filing deadline (Exchange Act Section 16(a))", url: "https://www.sec.gov/files/form4data.pdf" },
      { name: "5 U.S.C. § 13105, filing of congressional reports", url: "https://www.law.cornell.edu/uscode/text/5/13105" },
    ],
    related: ["how-to-use-the-trade-map", "late-congressional-trade-disclosures", "congress-trade-amount-ranges", "what-disclosure-data-cannot-tell-you"],
    seeLive: [{ label: "Your watchlist", href: "/watchlist/" }, { label: "Privacy policy: accounts", href: "/privacy/#accounts" }],
    covers: ["db/migrations/0017_accounts_watchlists.sql", "db/migrations/0026_watch_feed_new_age.sql", "web/src/lib/account.ts", "web/src/scripts/account.ts", "web/src/scripts/watchlist.ts", "web/src/components/Follow.astro", "web/src/lib/watchcards.ts", "web/src/lib/watchcards-build.ts", "web/src/scripts/watchcards.ts", "web/src/lib/feeds.ts", "web/src/pages/feeds/index.astro", "db/migrations/0025_email_alerts_stage1.sql", "ingest/src/lib/digest.ts", "ingest/src/jobs/alerts_digest.ts", "web/src/lib/unsubscribe.ts", "shared/src/tradeclass.ts", "web/src/lib/journal.ts", "web/src/pages/journal/index.astro", "web/src/components/SavedScreensBox.astro", "web/src/scripts/savedscreens-account.ts", "web/src/lib/account-actions.ts", "db/migrations/0049_saved_screens_journal.sql", "ingest/src/lib/morning.ts", "ingest/src/jobs/alerts_morning.ts"],
    ui: [{ text: "data-follow-text>Follow<", on: "/stocks/aapl/" }, { text: "Your watchlist", on: "/watchlist/" }, { text: "Sign in or create a free account", on: "/watchlist/" }, { text: "The feeds", on: "/feeds/" }, ...(SAVED_SCREENS_LIVE ? [{ text: "Save this screen", on: "/screener/" }, { text: "Sign in to save screens", on: "/screener/" }] : []), ...(JOURNAL_LIVE ? [{ text: "Open trades", on: "/journal/" }, { text: "Export (CSV)", on: "/journal/" }] : [])],
    facts: ["stockAct"],
  }),
];
