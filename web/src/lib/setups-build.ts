// The setups of the current build (lib/setups.ts holds the rules), from the same rows as the home feed.
// Server only.
import type { Flagship } from "./flagship";
import { chamberDates } from "./senate-freshness";
import { feedTxns, homeFeed } from "./notable-build";
import { isChosenBuy } from "./notable";
import { newestPublicAt, priceFacts } from "./prices";
import { buildSetups, chamberLine, type Setups } from "./setups";

let cache: { m: Flagship; v: Setups } | null = null;

export function homeSetups(m: Flagship): Setups {
  if (cache?.m === m) return cache.v;
  const v = buildSetups(homeFeed(m).rows, m.builtAt.slice(0, 10));
  const n = (r: string) => v.list.filter((s) => s.reasons.includes(r as never)).length;
  console.log(`[web] setups: ${v.list.length} in ${v.since} to ${v.newest} (cluster ${n("cluster")}, large buy ${n("large")}, insiders and Congress ${n("congress")})`);
  if (m.prices?.bySecurity.size) fillPrices(m, v);
  cache = { m, v };
  return v;
}

/** Price facts of each setup, over the same real buys the setup counts; the entry day is that of the newest of their filings. */
function fillPrices(m: Flagship, v: Setups) {
  const txns = new Map(feedTxns(m).map((t) => [t.id, t]));
  const rows = homeFeed(m).rows.filter((r) => isChosenBuy(r) && r.disclosedAt! >= v.since && r.disclosedAt! <= v.newest);
  for (const s of v.list) {
    const buys = rows.filter((r) => r.ticker === s.tk).map((r) => txns.get(r.id)!);
    const sid = buys[0]?.securityId;
    const sec = sid != null ? m.securities.get(sid) : undefined;
    if (sec) s.px = priceFacts(m, sec, buys, newestPublicAt(buys), "Average price paid covers the insider buys in this setup. The change is measured from the newest of their filings.");
  }
}

/** "House reports through …. Senate reports through …." for this build. */
export function chamberLineFor(m: Flagship): string {
  const [house, senate] = chamberDates(m.filings.values());
  return chamberLine(house!.date, senate!.date, m.builtAt.slice(0, 10));
}
