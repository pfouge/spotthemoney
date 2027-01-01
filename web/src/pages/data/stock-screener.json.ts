// /data/stock-screener.json: the trades behind the stock screener (/screener/), packed
// (lib/stockscreen.ts): each insider, member and stock is written once and a trade is a short
// array. Only trades made public in the longest window the screener offers.
import type { APIRoute } from "astro";
import { getFlagship } from "../../lib/flagship";
import { stockScreenData } from "../../lib/stockscreen-build";

export const GET: APIRoute = async () => {
  const data = stockScreenData(await getFlagship());
  return new Response(JSON.stringify(data), { headers: { "content-type": "application/json; charset=utf-8" } });
};
