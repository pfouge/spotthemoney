// The one seam a price data provider plugs into. NO real provider is implemented: the owner has not
// chosen one. An adapter implements PriceProvider, takes its key from an environment variable of
// the ingest job (never code, the browser or a built file) and is added to loadProvider. The job
// that calls it (sources/prices_daily.ts) does batching, checking and storing.
//
// What an adapter must return:
//   dailyBars  one row per symbol and trading day, AS TRADED (not adjusted for splits or
//              dividends), New York date, the listing's currency (US listings)
//   actions    splits (ratio = new shares per old share), cash dividends (dollars per share on the
//              ex-date, as paid), symbol changes and delistings
//   facts      market cap, shares outstanding, adsRatio (ordinary shares per US-listed share, null
//              for an ordinary US stock), the date they are as of
//   earnings   coming report dates, isEstimate when the company has not confirmed the date
// A symbol it does not know is simply absent from the answer. It throws on a failed request, with a
// message that holds no key. Symbols are upper case, as in securities.ticker.
//
// `fake` is for tests only: it reads a JSON fixture and refuses to run unless PRICE_PROVIDER=fake
// AND the database is on this machine.

import { readFileSync } from "node:fs";
import type { PriceActionKind } from "@stm/shared";

export interface BarRow { symbol: string; day: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }
export interface ActionRow { symbol: string; exDate: string; kind: PriceActionKind; ratio?: number | null; amount?: number | null; oldSymbol?: string | null; newSymbol?: string | null }
export interface FactsRow { symbol: string; marketCap: number | null; sharesOutstanding: number | null; adsRatio: number | null; asOf: string | null }
export interface EarningsRow { symbol: string; day: string; isEstimate: boolean; timeOfDay: string | null }

export interface PriceProvider {
  /** Stored as the `source` of every row. */
  code: string;
  /** Symbols per request, when the provider has its own limit. */
  batchSize?: number;
  dailyBars(symbols: string[], from: string, to: string): Promise<BarRow[]>;
  actions(symbols: string[], from: string, to: string): Promise<ActionRow[]>;
  facts(symbols: string[]): Promise<FactsRow[]>;
  earnings(symbols: string[], from: string, to: string): Promise<EarningsRow[]>;
}

export interface FakeFixture { bars?: BarRow[]; actions?: ActionRow[]; facts?: FactsRow[]; earnings?: EarningsRow[] }

export function fakeProvider(fixture: FakeFixture): PriceProvider {
  const pick = <T extends { symbol: string }>(rows: T[] | undefined, symbols: string[], day?: (r: T) => string, from = "", to = "9999") => {
    const want = new Set(symbols);
    return (rows ?? []).filter((r) => want.has(r.symbol) && (!day || (day(r) >= from && day(r) <= to)));
  };
  return {
    code: "fake",
    dailyBars: async (s, from, to) => pick(fixture.bars, s, (r) => r.day, from, to),
    actions: async (s, from, to) => pick(fixture.actions, s, (r) => r.exDate, from, to),
    facts: async (s) => pick(fixture.facts, s),
    earnings: async (s, from, to) => pick(fixture.earnings, s, (r) => r.day, from, to),
  };
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
export function isLocalDatabase(url: string | undefined): boolean {
  try { return LOCAL_HOSTS.has(new URL(url ?? "").hostname); } catch { return false; }
}

/** The provider named by PRICE_PROVIDER, or null when none is. An unknown name is an error. */
export function loadProvider(env: Record<string, string | undefined> = process.env): PriceProvider | null {
  const name = (env.PRICE_PROVIDER ?? "").trim();
  if (!name) return null;
  if (name !== "fake") throw new Error(`unknown PRICE_PROVIDER "${name}": no adapter for it (ingest/src/lib/priceprovider.ts)`);
  if (!isLocalDatabase(env.DATABASE_URL)) throw new Error("the fake price provider runs only against a database on this machine");
  if (!env.PRICES_FAKE_FIXTURE) throw new Error("the fake price provider needs PRICES_FAKE_FIXTURE (a JSON file)");
  return fakeProvider(JSON.parse(readFileSync(env.PRICES_FAKE_FIXTURE, "utf8")) as FakeFixture);
}
