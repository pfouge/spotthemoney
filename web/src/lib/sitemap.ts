// Sitemap model (roadmap B.2): one child sitemap per entity type, generated at build from the
// same in-memory graph the pages use, so a URL is in the sitemap iff the page exists AND has
// data on it (members and tickers with no published transactions are noindex and left out).
// lastmod is the newest filing/record date behind the page (or the build date for static pages),
// which is also what scripts/indexnow-ping.mjs uses to decide which URLs to ping.

import { pageTxns } from "./onepage";
import { homeSetups } from "./setups-build";
import { screenerTxns } from "./screener";
import { stockScreenData } from "./stockscreen-build";
import { SCREENER_PATH } from "./stockscreen";
import { getFlagship, personPath, companyPath, securityPath } from "./flagship";
import { SITE_URL } from "./seo";
import { getGuides, guidePath } from "./guides";
import { buildCommittees, COMMITTEES_PATH } from "./committees";
import { buildIssues, lobbyingYear, ISSUES_PATH } from "./lobbyissues";
import { siteIndustries } from "./industries-build";
import { siteFinScreen } from "./finscreen-build";
import { FIN_SCREENER_PATH } from "./finscreen";
import { siteEventsHub } from "./events8k-build";
import { sitePayHub } from "./execpay-build";
import { EVENTS_PATH } from "./events8k";
import { PAY_PATH } from "./execpay";
import { VOTES_PATH } from "./votes";
import { OUTSIDE_PATH } from "./outsidespending";
import { hubShown as employerShown } from "./employergifts";
import { EG_PATH } from "./employergifts-view";
import { INDUSTRIES_PATH } from "./industries";
import { INST_HUB_PATH, instHubShown } from "./inst13f-hub";
import { plannedShown } from "./plannedsales-build";
import { largeShown } from "./largeholders-build";
import { PLANNED_PATH } from "./plannedsales";
import { LARGE_PATH } from "./largeholders";
import { MARKETS_PATH, WFE } from "./worldmarkets";
import { getMarketIndexable, SITEMAP_URL_LIMIT } from "./market";
import { getArticles, getAuthors, articlePath, authorPath } from "./articles";

export interface SitemapUrl { loc: string; lastmod: string; changefreq?: string; priority?: number }
export interface ChildSitemap { name: string; urls: SitemapUrl[] }

const day = (iso: string | null | undefined, fallback: string) => (iso ?? fallback).slice(0, 10);

export async function buildSitemaps(): Promise<ChildSitemap[]> {
  const model = await getFlagship();
  const built = model.builtAt.slice(0, 10);
  const latestTxn = model.txns[0]?.filedAt ?? model.builtAt;
  // The member directory is indexable only when it has rows (pages/congress-members.astro).
  const congressMembers = [...model.people.values()].some((p) => p.isCongress);
  // The Congress trade screener is indexable only when it has rows (pages/congress-trades.astro).
  const congressTrades = screenerTxns(model).length > 0;
  // Committee pages exist only for committees with a member on record (lib/committees.ts).
  const committees = buildCommittees(model, built, personPath);
  // Issue pages exist for every issue area a filing on record lists (lib/lobbyissues.ts).
  const issues = buildIssues(model.lobbying, model.issueNames, lobbyingYear(model.lobbying));
  // Industry pages exist for every SIC division with a company on the site (lib/industries.ts).
  const industries = siteIndustries(model).divisions;
  const guides = await getGuides();
  // Writing: published articles only (never drafts or future-dated ones), and /writing/ plus author
  // pages only when there is something published to list.
  const articles = await getArticles({ publicOnly: true });
  const authorsWithArticles = (await getAuthors()).filter((a) => articles.some((x) => x.authorId === a.id));
  const writing: SitemapUrl[] = articles.length === 0 ? [] : [
    { loc: "/writing/", lastmod: articles.map((x) => x.modified).sort().at(-1)!, changefreq: "weekly", priority: 0.6 },
    ...articles.map((x) => ({ loc: articlePath(x.slug), lastmod: x.modified, changefreq: "monthly" as const, priority: 0.6 })),
    ...authorsWithArticles.map((a) => ({
      loc: authorPath(a.id), lastmod: articles.filter((x) => x.authorId === a.id).map((x) => x.modified).sort().at(-1)!, changefreq: "monthly" as const, priority: 0.4,
    })),
  ];

  const pages: SitemapUrl[] = [
    { loc: "/", lastmod: built, changefreq: "daily", priority: 1 },
    { loc: "/rates/", lastmod: built, changefreq: "daily", priority: 0.8 },
    { loc: "/rates/i-bonds/", lastmod: built, changefreq: "daily", priority: 0.9 },
    { loc: "/rates/treasury-yields/", lastmod: built, changefreq: "daily", priority: 0.9 },
    { loc: "/rates/tips/", lastmod: built, changefreq: "daily", priority: 0.8 },
    { loc: MARKETS_PATH, lastmod: WFE.retrieved, changefreq: "monthly", priority: 0.7 },
    { loc: "/insiders/", lastmod: day(latestTxn, built), changefreq: "daily", priority: 0.9 },
    { loc: "/congress/", lastmod: day(latestTxn, built), changefreq: "daily", priority: 0.9 },
    // Setups are indexable only when the window has any (pages/setups.astro).
    ...(homeSetups(model).list.length ? [{ loc: "/setups/", lastmod: homeSetups(model).newest, changefreq: "daily" as const, priority: 0.8 }] : []),
    // The stock screener is indexable only when it has rows (pages/screener.astro).
    ...(stockScreenData(model).stocks.length ? [{ loc: SCREENER_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.8 }] : []),
    ...(congressMembers ? [{ loc: "/congress-members/", lastmod: day(latestTxn, built), changefreq: "daily" as const, priority: 0.7 }] : []),
    ...(congressTrades ? [{ loc: "/congress-trades/", lastmod: day(latestTxn, built), changefreq: "daily" as const, priority: 0.8 }] : []),
    ...(model.votes.shown ? [{ loc: VOTES_PATH, lastmod: day(model.votes.rolls[0]?.date ?? null, built), changefreq: "daily" as const, priority: 0.7 }] : []),
    ...(committees.length ? [{ loc: COMMITTEES_PATH, lastmod: day(latestTxn, built), changefreq: "daily" as const, priority: 0.6 }] : []),
    ...committees.map((c) => ({ loc: c.path, lastmod: day(c.latest, built), changefreq: "weekly" as const, priority: 0.5 })),
    // Grants and loans, and lobbyist contributions: indexable only when they hold rows.
    ...(model.assistance.rows.length ? [{ loc: "/grants/", lastmod: day(model.assistance.rows.map((r) => r.startDate).filter(Boolean).sort().at(-1), built), changefreq: "daily" as const, priority: 0.6 }] : []),
    ...(model.lobbyContrib.available && model.lobbyContrib.periods.length ? [{ loc: "/lobbyist-contributions/", lastmod: day(model.lobbyContrib.newestPosted, built), changefreq: "daily" as const, priority: 0.6 }] : []),
    { loc: "/stocks/", lastmod: built, changefreq: "daily", priority: 0.7 },
    ...(industries.length ? [{ loc: INDUSTRIES_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.6 }] : []),
    ...industries.map((d) => ({ loc: d.path, lastmod: built, changefreq: "daily" as const, priority: 0.5 })),
    // The company financials screener is indexable only when it has rows (pages/company-financials.astro).
    ...(siteFinScreen(model).all.length ? [{ loc: FIN_SCREENER_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.6 }] : []),
    // Company events and executive pay are indexable only when they have rows (their pages).
    ...(siteEventsHub(model).data.rows.length ? [{ loc: EVENTS_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.6 }] : []),
    ...(sitePayHub(model).data.rows.length ? [{ loc: PAY_PATH, lastmod: built, changefreq: "weekly" as const, priority: 0.5 }] : []),
    // Institutional holders (Form 13F): listed only while the load is recent and has companies.
    ...(instHubShown(model) ? [{ loc: INST_HUB_PATH, lastmod: day(model.inst.lastFiled, built), changefreq: "weekly" as const, priority: 0.6 }] : []),
    // Planned sales and large holders hubs: listed only while the Form 144 and Schedule 13 loads are current.
    ...(plannedShown(model) ? [{ loc: PLANNED_PATH, lastmod: day(model.form144.lastFiled, built), changefreq: "daily" as const, priority: 0.6 }] : []),
    ...(largeShown(model) ? [{ loc: LARGE_PATH, lastmod: day(model.schedule13.lastFiled, built), changefreq: "daily" as const, priority: 0.6 }] : []),
    { loc: "/washington/", lastmod: built, changefreq: "daily", priority: 0.7 },
    { loc: "/donations/", lastmod: built, changefreq: "daily", priority: 0.7 },
    { loc: "/lobbying/", lastmod: built, changefreq: "daily", priority: 0.7 },
    ...(model.outside.shown ? [{ loc: OUTSIDE_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.7 }] : []),
    // Employer gifts: listed only when every credited committee has been read for the cycle (lib/employergifts.ts).
    ...(employerShown(model.employer) ? [{ loc: EG_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.6 }] : []),
    ...(issues.length ? [{ loc: ISSUES_PATH, lastmod: built, changefreq: "daily" as const, priority: 0.6 }] : []),
    ...issues.map((i) => ({ loc: i.path, lastmod: day(i.latest, built), changefreq: "weekly" as const, priority: 0.5 })),
    { loc: "/contracts/", lastmod: built, changefreq: "daily", priority: 0.7 },
    { loc: "/disclosures/", lastmod: day(latestTxn, built), changefreq: "hourly", priority: 0.8 },
    { loc: "/methodology/", lastmod: built, changefreq: "monthly", priority: 0.5 },
    { loc: "/corrections/", lastmod: built, changefreq: "monthly", priority: 0.3 },
    { loc: "/about/", lastmod: built, changefreq: "monthly", priority: 0.3 },
    { loc: "/contact/", lastmod: built, changefreq: "yearly", priority: 0.2 },
    { loc: "/terms/", lastmod: built, changefreq: "yearly", priority: 0.2 },
    { loc: "/privacy/", lastmod: built, changefreq: "yearly", priority: 0.2 },
    { loc: "/guides/", lastmod: guides.map((g) => g.updated).sort().at(-1) ?? built, changefreq: "weekly", priority: 0.7 },
    { loc: "/downloads/", lastmod: built, changefreq: "daily", priority: 0.7 },
    { loc: "/feeds/", lastmod: day(latestTxn, built), changefreq: "daily", priority: 0.5 },
    { loc: "/developers/", lastmod: built, changefreq: "daily", priority: 0.5 },
    { loc: "/faq/", lastmod: guides.map((g) => g.updated).sort().at(-1) ?? built, changefreq: "weekly", priority: 0.6 },
    ...guides.map((g) => ({ loc: guidePath(g.slug), lastmod: g.updated, changefreq: "monthly" as const, priority: 0.6 })),
    ...writing,
  ];

  const insiders: SitemapUrl[] = [];
  const congress: SitemapUrl[] = [];
  for (const p of model.people.values()) {
    const path = personPath(p);
    if (!path) continue;
    // Pages with no published transactions are noindex (see the page templates) and stay
    // out of the sitemap: a URL is listed iff it has data to show.
    if (p.txns.length === 0) continue;
    const u = { loc: path, lastmod: day(p.lastFiledAt, built), changefreq: "weekly", priority: 0.6 };
    (p.isCongress ? congress : insiders).push(u);
  }
  // Companies shown on their ticker page are in the stocks sitemap, not here (lib/onepage.ts).
  const companies: SitemapUrl[] = [...model.companies.values()].filter((c) => c.slug && !c.stockPath).map((c) => ({
    loc: companyPath(c)!, lastmod: day(c.txns[0]?.filedAt, built), changefreq: "weekly", priority: 0.6,
  }));
  const seen = new Set<string>();
  const stocks: SitemapUrl[] = [];
  for (const s of [...model.securities.values()].sort((a, b) => (a.type === "equity" ? -1 : 1) - (b.type === "equity" ? -1 : 1))) {
    const loc = securityPath(s);
    if (seen.has(loc)) continue;
    if (s.pagePath) continue;         // another share class: shown on the main ticker's page
    if (pageTxns(model, s).length === 0) continue; // empty stock pages are noindex
    seen.add(loc);
    stocks.push({ loc, lastmod: day(s.txns[0]?.filedAt, built), changefreq: "weekly", priority: 0.6 });
  }

  // Market-scope entities (rendered by the Worker on request, stage 3a). Listed only when the page is
  // indexable, at most 10,000 URLs a file, and a file is left out when empty.
  const market = await getMarketIndexable();
  const marketUrls = (entries: { key: string; lastmod: string }[], dir: string): SitemapUrl[] =>
    entries.map((e) => ({ loc: `/${dir}/${e.key}/`, lastmod: e.lastmod, changefreq: "weekly", priority: 0.4 }));
  const marketInsiders = marketUrls(market.insiders, "insiders");
  const marketChildren: ChildSitemap[] = [
    { name: "market-companies", urls: marketUrls(market.companies, "companies") },
    { name: "market-stocks", urls: marketUrls(market.stocks, "stocks") },
    ...Array.from({ length: Math.ceil(marketInsiders.length / SITEMAP_URL_LIMIT) }, (_, i) => ({
      name: `market-insiders-${i + 1}`, urls: marketInsiders.slice(i * SITEMAP_URL_LIMIT, (i + 1) * SITEMAP_URL_LIMIT),
    })),
  ];

  const sorter = (a: SitemapUrl, b: SitemapUrl) => a.loc.localeCompare(b.loc);
  return [
    { name: "pages", urls: pages },
    { name: "insiders", urls: insiders.sort(sorter) },
    { name: "congress", urls: congress.sort(sorter) },
    { name: "companies", urls: companies.sort(sorter) },
    { name: "stocks", urls: stocks.sort(sorter) },
    ...marketChildren,
  ].filter((c) => c.urls.length > 0);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderIndex(children: ChildSitemap[]): string {
  const built = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    children.map((c) => `  <sitemap><loc>${SITE_URL}/sitemaps/${c.name}.xml</loc><lastmod>${c.urls.reduce((m, u) => (u.lastmod > m ? u.lastmod : m), "0000") || built}</lastmod></sitemap>`).join("\n") +
    `\n</sitemapindex>\n`;
}

export function renderChild(child: ChildSitemap): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    child.urls.map((u) => `  <url><loc>${esc(SITE_URL + u.loc)}</loc><lastmod>${u.lastmod}</lastmod>${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ""}${u.priority != null ? `<priority>${u.priority}</priority>` : ""}</url>`).join("\n") +
    `\n</urlset>\n`;
}
