// /data/employer-gifts.json: the rows behind /employer-gifts/, packed (lib/employergifts-view.ts): for each
// cycle whose committees were all read, the top 100 groups of each pool with every member credited, and
// the matched groups beyond the top 100. Same top-level keys when the hub is not shown (no cycles).
import type { APIRoute } from "astro";
import { getFlagship } from "../../lib/flagship";
import { hubShown } from "../../lib/employergifts";
import { packCycle, type DataFile } from "../../lib/employergifts-view";

export const GET: APIRoute = async () => {
  const m = await getFlagship();
  const e = m.employer;
  const shown = hubShown(e);
  const out: DataFile = { built: m.builtAt.slice(0, 10), defaultCycle: shown ? e.cycle! : 0, cycles: shown ? e.cycles : [], data: {} };
  if (shown) for (const c of e.cycles) { const r = e.results.get(c); if (r) out.data[String(c)] = packCycle(r); }
  return new Response(JSON.stringify(out), { headers: { "content-type": "application/json; charset=utf-8" } });
};
