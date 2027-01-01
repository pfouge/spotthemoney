// The stock screener's data for the build model (rules: lib/stockscreen.ts). The insider side is
// the home feed's own rows (tracked and market-wide, every filing since the site's Form 4 floor),
// the Congress side the Congress screener's rows, so neither can disagree with those pages.
// Server only.
import { sicDivision, isRealBuy, shiftDays } from "@stm/shared";
import type { Flagship } from "./flagship";
import { mainTicker, personPath, securityPath } from "./flagship";
import { partyKey } from "./directory";
import { divisionSlug } from "./industries";
import { homeFeed } from "./notable-build";
import { screenerTxns } from "./screener";
import { SS_PRICES, SS_MAX_WINDOW, packStocks, windowFacts, SS_WINDOWS, type CongIn, type Px, type StockData, type StockMeta } from "./stockscreen";
import { PRICES_ENABLED, priceFacts, barsOf, newestPublicAt } from "./prices";

let cache: { m: Flagship; v: StockData } | null = null;

export function stockScreenData(m: Flagship): StockData {
  if (cache?.m === m) return cache.v;
  const companyOf = (id: number) => m.companies.get(id) ?? m.market.companies.get(id);
  const paths = new Map<string, string>(), names = new Map<string, string>();
  for (const map of [m.market.securities, m.securities]) for (const s of map.values()) { paths.set(s.ticker, securityPath(s)); if (s.name) names.set(s.ticker, s.name); }

  const congress: CongIn[] = [];
  for (const t of screenerTxns(m)) {
    const p = m.people.get(t.personId!), s = t.securityId != null ? m.securities.get(t.securityId) : undefined;
    if (!p || !s) continue;
    const role = p.roles.find((r) => r.kind === "congress");
    congress.push({
      // The same company key as the feed rows (lib/notable-build.ts), so the two sides meet.
      key: s.companyId != null ? `c${s.companyId}` : `t${s.ticker}`, ticker: s.ticker, side: t.side, disclosedAt: t.disclosedAt, low: t.amountLow, high: t.amountHigh,
      member: { id: p.id, n: p.name, p: personPath(p), ch: role?.chamber ?? "", pa: partyKey(role?.party) },
    });
  }

  const meta = (key: string, tickers: string[]): StockMeta => {
    const co = key.startsWith("c") ? companyOf(Number(key.slice(1))) : undefined;
    const main = co ? mainTicker(co) : null;
    const first = main && tickers.includes(main) ? main : tickers[0]!;
    const href = paths.get(first) ?? `/stocks/${first.toLowerCase()}/`;
    // A share class shown on another ticker's page is listed under that page's ticker.
    const ticker = /^\/stocks\/([^/]+)\/$/.exec(href)?.[1]?.toUpperCase() ?? first;
    const sic = co?.cik ? m.companySic.get(co.cik.padStart(10, "0"))?.sic : null;
    const division = sic ? sicDivision(sic)?.name : null;
    return { ticker, alt: tickers.filter((t) => t !== ticker), company: co?.name ?? names.get(first) ?? first, href, division: division ? { name: division, slug: divisionSlug(division) } : null };
  };

  // Prices (lib/prices.ts) are off until a licensed provider is chosen: then no price map is built,
  // every row's px slot is null and the page draws no price control. When on, a stock's figures are
  // the ones its own page prints (priceFacts): the change is measured from the first market open
  // after its newest real-buy filing of the last SS_MAX_WINDOW days became public.
  const v = packStocks({ built: m.builtAt.slice(0, 10), insider: homeFeed(m).rows, congress, meta, ...(SS_PRICES || PRICES_ENABLED ? { prices: priceMap(m) } : {}) });
  cache = { m, v };
  // Build log: the figures to compare with a direct count on the database, and the file's size.
  const per = SS_WINDOWS.map((w) => { const f = windowFacts(v, w); return `${w} days: ${f.length} stocks (${f.filter((x) => x.buyers.length).length} insider buys, ${f.filter((x) => x.sellers).length} insider sales, ${f.filter((x) => x.cBuyers.length).length} Congress purchases, ${f.filter((x) => x.buyers.length && x.cBuyers.length).length} both bought)`; });
  const sum = (k: "b" | "x" | "g") => v.stocks.reduce((n, s) => n + s[k].length, 0);
  console.log(`[web] stock screener: ${per.join("; ")}; ${sum("b")} buy rows, ${sum("x")} seller days, ${sum("g")} Congress rows; ${JSON.stringify(v).length} bytes`);
  return v;
}

/** Ticker to price figures for the screener, from the price tables (tracked securities with bars). */
function priceMap(m: Flagship): Map<string, Px> {
  const out = new Map<string, Px>();
  const from = shiftDays(m.builtAt.slice(0, 10), -SS_MAX_WINDOW);
  for (const sec of m.securities.values()) {
    if (!sec.ticker || !barsOf(m, sec)) continue;
    const buys = sec.txns.filter((t) => t.source === "sec_form4" && isRealBuy(t) && t.side === "buy" && (t.filedAt ?? t.disclosedAt ?? "").slice(0, 10) >= from);
    const f = priceFacts(m, sec, buys, newestPublicAt(buys));
    if (f) out.set(sec.ticker.toUpperCase(), { cap: f.marketCap, price: f.close?.value ?? null, vol: f.avgShares, chg: f.changePct, earn: f.earnings?.day ?? null });
  }
  return out;
}
