// The cluster-buy rule's constants and its point-in-time form, and the "large insider buy" floor.
// The home feed (web/src/lib/notable.ts) and the setups (web/src/lib/setups.ts) re-export the
// constants from here, so the strategy tester (backtest.ts) cannot drift from what the site shows.
// Pure. Nothing here runs at import time.
import { entryDay, newYorkTime } from "./prices.js";

export const CLUSTER_MIN_INSIDERS = 3;
/** A cluster buy whose real buys add up to less than this is hidden unless the reader asks for small clusters. */
export const CLUSTER_MIN_TOTAL = 100_000;
export const CLUSTER_DAYS = 30;
/** One insider's real buys in the window, together, that make a "Large insider buy". */
export const LARGE_BUY_MIN = 500_000;

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400_000);

/** The New York date something became public: a timestamp's New York day, a bare date as it is. */
export function publicDay(publicAt: string): string {
  return publicAt.length > 10 ? newYorkTime(new Date(publicAt)).day : publicAt;
}
/** Public-time order: by the first open a reader could act on, then by the stamp (a bare date sorts after that day's filings made before the open). */
export function publicOrder(a: string, b: string): number {
  return (entryDay(a) ?? "9999").localeCompare(entryDay(b) ?? "9999") || a.localeCompare(b);
}

export interface ClusterBuyInput { company: string; person: string; txnDate: string; publicAt: string; value: number | null }
export interface ClusterEvent<T extends ClusterBuyInput = ClusterBuyInput> {
  company: string;
  /** When the filing that completed the cluster became public. */
  publicAt: string;
  /** The real buys known at that moment inside the 30-day span of trade dates. */
  members: T[]; buyers: number; total: number;
}

/**
 * Cluster buys as a reader could have seen them happen. Pass real buys only, of any companies.
 * A cluster starts on the filing that completes it: CLUSTER_MIN_INSIDERS different buyers with
 * trade dates inside CLUSTER_DAYS AND CLUSTER_MIN_TOTAL dollars, whichever is reached last.
 * Later buys traded within CLUSTER_DAYS of the cluster's trades join it and start no new one;
 * a later cluster is built only from buys that are in no earlier one.
 */
export function clusterEvents<T extends ClusterBuyInput>(rows: readonly T[]): ClusterEvent<T>[] {
  const byCo = new Map<string, T[]>();
  for (const r of rows) { const a = byCo.get(r.company); if (a) a.push(r); else byCo.set(r.company, [r]); }
  const out: ClusterEvent<T>[] = [];
  for (const [company, list] of byCo) {
    const sorted = [...list].sort((a, b) => publicOrder(a.publicAt, b.publicAt));
    let pool: T[] = [];
    let active: { first: string; last: string } | null = null;
    for (let i = 0; i < sorted.length; ) {
      const at = sorted[i]!.publicAt;
      for (; i < sorted.length && sorted[i]!.publicAt === at; i++) {
        const r = sorted[i]!;
        if (active && dayDiff(active.last, r.txnDate) <= CLUSTER_DAYS && dayDiff(r.txnDate, active.first) <= CLUSTER_DAYS) {
          if (r.txnDate < active.first) active.first = r.txnDate;
          if (r.txnDate > active.last) active.last = r.txnDate;
        } else pool.push(r);
      }
      let best: { members: T[]; buyers: number; total: number } | null = null;
      for (const start of pool) {
        const members = pool.filter((r) => { const d = dayDiff(start.txnDate, r.txnDate); return d >= 0 && d <= CLUSTER_DAYS; });
        const buyers = new Set(members.map((r) => r.person)).size, total = members.reduce((s, r) => s + (r.value ?? 0), 0);
        if (buyers < CLUSTER_MIN_INSIDERS || total < CLUSTER_MIN_TOTAL) continue;
        if (!best || buyers > best.buyers || (buyers === best.buyers && total > best.total)) best = { members, buyers, total };
      }
      if (!best) continue;
      out.push({ company, publicAt: at, ...best });
      const used = new Set<T>(best.members);
      pool = pool.filter((r) => !used.has(r));
      const days = best.members.map((r) => r.txnDate).sort();
      active = { first: days[0]!, last: days.at(-1)! };
    }
  }
  return out.sort((a, b) => publicOrder(a.publicAt, b.publicAt) || a.company.localeCompare(b.company));
}
