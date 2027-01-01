// The setups of the current build (lib/setups.ts holds the rules), from the same rows as the home feed.
// Server only.
import type { Flagship } from "./flagship";
import { chamberDates } from "./senate-freshness";
import { homeFeed } from "./notable-build";
import { buildSetups, chamberLine, type Setups } from "./setups";

let cache: { m: Flagship; v: Setups } | null = null;

export function homeSetups(m: Flagship): Setups {
  if (cache?.m === m) return cache.v;
  const v = buildSetups(homeFeed(m).rows, m.builtAt.slice(0, 10));
  const n = (r: string) => v.list.filter((s) => s.reasons.includes(r as never)).length;
  console.log(`[web] setups: ${v.list.length} in ${v.since} to ${v.newest} (cluster ${n("cluster")}, large buy ${n("large")}, insiders and Congress ${n("congress")})`);
  cache = { m, v };
  return v;
}

/** "House reports through …. Senate reports through …." for this build. */
export function chamberLineFor(m: Flagship): string {
  const [house, senate] = chamberDates(m.filings.values());
  return chamberLine(house!.date, senate!.date, m.builtAt.slice(0, 10));
}
