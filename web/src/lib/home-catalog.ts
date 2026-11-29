// The home page's JSON-LD (web/src/pages/index.astro): the WebSite node and the site's data
// catalog. Pure, so scripts/home-jsonld.test.ts checks exactly what the page emits.
import { dataCatalogLd, SITE_URL, type CatalogDataset } from "./seo";

export const HOME_DATASETS: CatalogDataset[] = [
  { name: "Congressional stock trade disclosures", path: "/congress/", description: "Stock trades members of Congress report under the STOCK Act, from House and Senate filings." },
  { name: "Corporate insider transactions (SEC Form 4)", path: "/insiders/", description: "Purchases and sales that officers, directors and large owners report to the SEC on Form 4." },
  { name: "Series I savings bond rates", path: "/rates/i-bonds/", description: "The I bond composite rate, its fixed and inflation parts, and the next reset date." },
  { name: "Treasury par yield curve", path: "/rates/treasury-yields/", description: "Daily U.S. Treasury par yields by maturity, from the Treasury's published curve." },
  { name: "TIPS real yield curve", path: "/rates/tips/", description: "Daily real yields on Treasury Inflation-Protected Securities by maturity." },
  { name: "Campaign contributions to tracked committees", path: "/donations/", description: "Campaign receipts that tracked committees report to the Federal Election Commission." },
  { name: "Federal lobbying filings", path: "/lobbying/", description: "Lobbying Disclosure Act filings: clients, registrants, issues and amounts reported." },
  { name: "Largest federal contract awards", path: "/contracts/", description: "The largest federal contract awards by agency and recipient, from USAspending.gov." },
  { name: "Newest disclosures feed", path: "/disclosures/", description: "The newest insider and congressional trade filings, in the order they were loaded." },
];

export function homeCatalogLd() {
  return dataCatalogLd({ path: "/", name: "Spot the Money data catalog", description: "Free public U.S. disclosure data: congressional stock trades, corporate insider trades, Treasury rates, donations, lobbying, federal contracts.", datasets: HOME_DATASETS });
}

export function homeWebsiteLd() {
  return { "@context": "https://schema.org", "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "Spot the Money", url: `${SITE_URL}/`, description: "Who in Congress and which corporate insiders are buying and selling: disclosed trades on one heatmap, updated daily, free.", publisher: { "@id": `${SITE_URL}/#organization` } };
}

/** Every JSON-LD block on the home page, in page order. */
export function homeJsonLd() {
  return [homeWebsiteLd(), homeCatalogLd()];
}
