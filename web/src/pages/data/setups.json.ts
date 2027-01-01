// /data/setups.json: the setups of this build, the same list /setups/ shows.
import type { APIRoute } from "astro";
import { getFlagship } from "../../lib/flagship";
import { homeSetups } from "../../lib/setups-build";
import { setupsFile } from "../../lib/setups-file";

export const GET: APIRoute = async () => {
  const m = await getFlagship();
  return new Response(JSON.stringify(setupsFile(homeSetups(m), m.builtAt)), { headers: { "content-type": "application/json; charset=utf-8" } });
};
