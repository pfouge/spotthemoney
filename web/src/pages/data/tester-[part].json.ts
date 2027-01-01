// /data/tester-index.json and /data/tester-<entry year>.json: the strategy tester's priced signals
// (lib/tester-build.ts). With the switch off there are no paths, so neither file exists.
import type { APIRoute } from "astro";
import { flagshipSql } from "../../lib/flagship";
import { TESTER_ENABLED } from "../../lib/tester";
import { testerData } from "../../lib/tester-build";

export async function getStaticPaths() {
  if (!TESTER_ENABLED) return [];
  const { years } = await testerData(flagshipSql());
  return ["index", ...[...years.keys()].map(String)].map((part) => ({ params: { part } }));
}
export const GET: APIRoute = async ({ params }) => {
  const data = await testerData(flagshipSql());
  const body = params.part === "index" ? data.index : data.years.get(Number(params.part));
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8" } });
};
