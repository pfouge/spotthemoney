// The layout of /data/setups.json: what /setups/ shows, as data. The morning email
// (ingest/src/jobs/alerts_morning.ts) reads it, so the setup rules stay in one place
// (lib/setups.ts) and are never worked out a second time. Pure; no database.
import type { Setups } from "./setups";

export function setupsFile(s: Setups, built: string) {
  return {
    built, newest: s.newest, since: s.since,
    // in the page's order: an order, never a rating
    setups: s.list.map((x) => ({
      ticker: x.tk, company: x.co, path: x.tp, reasons: x.reasons, total: x.v, filed: x.filed,
      buyers: x.buyers.map((b) => ({ name: b.n, role: b.r, amount: b.v, path: b.p })),
      members: x.members.map((m) => ({ name: m.n, range: m.range, disclosed: m.d, path: m.p })),
    })),
  };
}
