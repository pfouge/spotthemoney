// Which ticker page shows an on-demand company (one page per company, migration 0041). Pure, so
// scripts/onepage.test.ts can test it without the Worker runtime; lib/server/odsource.ts re-exports it.
import type { OdDoc } from "./server/od";

const TICKER = /^[a-z0-9][a-z0-9._-]{0,20}$/;

/** Lower-case ticker when every security of an on-demand company carries the same one. */
export function soleTicker(doc: OdDoc): string | null {
  if (doc.kind !== "company") return null;
  const tickers = [...new Set((doc.siblings ?? []).map((s) => String(s.ticker ?? "").toLowerCase()))];
  return tickers.length === 1 && TICKER.test(tickers[0]) ? tickers[0] : null;
}

/**
 * company: the ticker page that shows it (lower case), or null when it keeps its own page.
 * The database decides (od_company "homeTicker", always in the answer since 0041): null means the
 * company's ticker page is a static page that shows something else (another record of the ticker
 * with no company, or another asset, as LTC is Litecoin and not LTC Properties), so the company
 * keeps /companies/<slug>/, the address the market-companies sitemap lists. Only an answer from
 * before 0041, with no homeTicker key at all, falls back to the one ticker all its securities carry.
 */
export function companyTicker(doc: OdDoc): string | null {
  if (doc.kind !== "company") return null;
  if (doc.homeTicker === undefined) return soleTicker(doc);
  const home = typeof doc.homeTicker === "string" ? doc.homeTicker.toLowerCase() : "";
  return TICKER.test(home) ? home : null;
}
