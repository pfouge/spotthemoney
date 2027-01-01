// Stock screener: the rules in web/src/lib/stockscreen.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { NRow } from "../web/src/lib/notable";
import {
  packStocks, facts, windowFacts, matches, matchesPrices, sortFacts, stockScreen, summaryLine, parseHash, toHash, isViewHash, isDefaultFilter, viewCsv, viewCsvName, namesShown, rangeText, roleText, firstDir,
  SS_NO_FILTER, SS_DEFAULT_VIEW, SS_PRICES, SS_WINDOWS, SS_DEFAULT_WINDOW, SS_MAX_WINDOW, SS_LAST_DAYS, SS_BUYER_STEPS, SS_USD_STEPS, SS_STAKE_STEPS, SS_NAMES_SHOWN, SS_KEYS, SS_WHO, SS_ROLES, SS_ROLE_MIN_POINTS,
  SS_PRICE_STEPS, SS_VOLUME_STEPS, SS_CHANGE_STEPS, SS_CHANGE_MAX, SS_EARNINGS_STEPS, SS_PER_PAGE, SS_DEFAULT_PER, SS_PARTIES, SS_CHAMBERS, SCREENER_PATH, SS_DATA_PATH,
  type CongIn, type Px, type SsFilter, type StockData, type StockMeta,
} from "../web/src/lib/stockscreen";

const BUILT = "2026-12-31";
const ago = (days: number) => new Date(Date.parse(`${BUILT}T00:00:00Z`) - days * 86400_000).toISOString().slice(0, 10);

let id = 0;
const ins = (key: string, person: number, days: number, o: Partial<NRow> = {}): NRow => ({
  id: ++id, personId: person, name: `Insider ${person}`, path: `/insiders/i${person}/`, role: "Director", companyKey: key, company: key, ticker: key.slice(1), stockPath: null,
  source: "sec_form4", code: "P", side: "buy", isDerivative: false, is10b51: false, jointOf: null, isPublished: true, txnDate: ago(days + 1), disclosedAt: ago(days),
  value: 60_000, shares: 100, price: 600, amountLow: null, ownedAfter: 1100, change: null, cls: { kind: "buy", excl: null }, valueLabel: "", subLabel: "", changeLabel: "", srcUrl: null, srcLabel: "Form 4", ...o,
});
const sale = (key: string, person: number, days: number, o: Partial<NRow> = {}) => ins(key, person, days, { code: "S", side: "sell", cls: { kind: "sale", excl: null }, ...o });
const con = (key: string, member: number, days: number, o: Partial<CongIn> & { party?: "D" | "R"; chamber?: "house" | "senate" } = {}): CongIn => ({
  key, ticker: key.slice(1), side: "buy", disclosedAt: ago(days), low: 1001, high: 15000,
  member: { id: member, n: `Member ${member}`, p: `/congress/member-${member}/`, ch: o.chamber ?? "house", pa: o.party ?? "D" }, ...o,
});
const meta = (key: string, tickers: string[]): StockMeta => ({ ticker: tickers[0]!, alt: tickers.slice(1), company: `${tickers[0]} Inc`, href: `/stocks/${tickers[0]!.toLowerCase()}/`, division: key === "cAAA" ? { name: "Mining", slug: "mining" } : key === "cBBB" ? { name: "Services", slug: "services" } : null });
const pack = (insider: NRow[], congress: CongIn[] = []) => packStocks({ built: BUILT, insider, congress, meta });
const one = (d: StockData, t: string, w = 30) => facts(d, d.stocks.find((s) => s.t === t)!, w);
const hit = (d: StockData, f: Partial<SsFilter>) => windowFacts(d, f.w ?? 30).filter((x) => matches(x, { ...SS_NO_FILTER, ...f }, BUILT, d.prices)).map((x) => x.t);

test("constants", () => {
  assert.deepEqual([SCREENER_PATH, SS_DATA_PATH, SS_PRICES], ["/screener/", "/data/stock-screener.json", false]);
  assert.deepEqual([[...SS_WINDOWS], SS_DEFAULT_WINDOW, SS_MAX_WINDOW, [...SS_LAST_DAYS]], [[30, 60, 90], 30, 90, [7, 14]]);
  assert.deepEqual([[...SS_BUYER_STEPS], [...SS_USD_STEPS], [...SS_STAKE_STEPS], SS_NAMES_SHOWN], [[1, 2, 3, 5], [100000, 500000, 1000000, 5000000], ["5", "10", "25", "new"], 3]);
  assert.deepEqual([[...SS_PRICE_STEPS], [...SS_VOLUME_STEPS], [...SS_CHANGE_STEPS], [...SS_EARNINGS_STEPS]], [[1, 5, 10, 20], [100000, 500000, 1000000], ["down", "5", "10"], [7, 14, 30]]);
  assert.deepEqual([SS_CHANGE_MAX.down, SS_CHANGE_MAX["5"], SS_CHANGE_MAX["10"]], [0, 5, 10]);
  assert.deepEqual([[...SS_PER_PAGE], SS_DEFAULT_PER, [...SS_PARTIES], [...SS_CHAMBERS], [...SS_WHO], [...SS_ROLES]], [[25, 50, 100], 50, ["D", "R", "I"], ["house", "senate"], ["ib", "is", "cb", "cs", "both"], ["director", "officer", "chief"]]);
  assert.ok(SS_ROLE_MIN_POINTS.director < SS_ROLE_MIN_POINTS.officer && SS_ROLE_MIN_POINTS.officer < SS_ROLE_MIN_POINTS.chief);
});

test("only real buys and counted sales are taken", () => {
  const d = pack([
    ins("cAAA", 1, 2),
    ins("cAAA", 2, 2, { cls: { kind: "buy", excl: "plan_10b5_1" } }),
    ins("cAAA", 3, 2, { side: "other", cls: { kind: "buy", excl: "option_exercise" } }),
    ins("cAAA", 4, 2, { jointOf: 7 }),
    ins("cAAA", 5, 2, { isPublished: false }),
    sale("cAAA", 6, 3, { cls: { kind: "sale", excl: "plan_10b5_1" } }),
    sale("cAAA", 7, 3, { value: 500 }), sale("cAAA", 7, 3, { value: 250 }),
  ]);
  const x = one(d, "AAA")!;
  assert.deepEqual([x.buyers.length, x.bought, x.sellers, x.sold], [1, 60_000, 1, 750]);
  assert.equal(d.stocks[0]!.x.length, 1);   // one row per seller and filing day
});

test("both bought: the window counts by the day each side became public", () => {
  const d = pack([ins("cAAA", 1, 31)], [con("cAAA", 9, 2)]);
  assert.deepEqual(hit(d, { who: "both", w: 30 }), []);
  assert.deepEqual(hit(d, { who: "both", w: 60 }), ["AAA"]);
  assert.deepEqual(hit(d, { who: "cb", w: 30 }), ["AAA"]);
  const x = one(d, "AAA", 60)!;
  assert.deepEqual([x.lastBuy, x.lastCb, x.newest], [ago(31), ago(2), ago(2)]);
});

test("window edges, and the trade date is never used", () => {
  const d = pack([ins("cAAA", 1, 30, { txnDate: ago(200) }), ins("cBBB", 1, 31, { txnDate: ago(31) }), ins("cCCC", 1, 91), ins("cDDD", 1, -1)]);
  assert.deepEqual(windowFacts(d, 30).map((x) => x.t), ["AAA"]);
  assert.deepEqual(windowFacts(d, 60).map((x) => x.t), ["AAA", "BBB"]);
  assert.deepEqual(d.stocks.map((s) => s.t), ["AAA", "BBB"]);
});

test("roles, stake change, dollars and buyers", () => {
  const d = pack([
    ins("cAAA", 1, 2, { role: "Director", value: 900_000, shares: 100, ownedAfter: 2100 }),
    ins("cAAA", 2, 4, { role: "Chief Financial Officer", value: 200_000, shares: 100, ownedAfter: 1100 }),
    ins("cBBB", 3, 2, { role: "EVP", value: null, shares: 50, ownedAfter: 50 }),
  ]);
  const a = one(d, "AAA")!, b = one(d, "BBB")!;
  assert.deepEqual([a.buyers.map((p) => p.v), a.bought, roleText(a), a.stake, a.lastBuy], [[900_000, 200_000], 1_100_000, "CFO", 10, ago(2)]);
  assert.deepEqual([b.bought, roleText(b), b.stake], [null, "Officer", "new"]);
  assert.deepEqual(hit(d, { role: "director" }), ["AAA", "BBB"]);
  assert.deepEqual(hit(d, { role: "officer" }), ["AAA", "BBB"]);
  assert.deepEqual(hit(d, { role: "chief" }), ["AAA"]);
  assert.deepEqual(hit(d, { n: 2 }), ["AAA"]);
  assert.deepEqual(hit(d, { usd: 1_000_000 }), ["AAA"]);
  assert.deepEqual(hit(d, { usd: 5_000_000 }), []);
  assert.deepEqual(hit(d, { stake: "5" }), ["AAA", "BBB"]);
  assert.deepEqual(hit(d, { stake: "25" }), ["BBB"]);
  assert.deepEqual(hit(d, { stake: "new" }), ["BBB"]);
});

test("who traded, last days, sector and search", () => {
  const d = pack([ins("cAAA", 1, 10), sale("cBBB", 2, 3)], [con("cAAA", 9, 20), con("cBBB", 8, 20, { side: "sell" }), con("cCCC", 7, 5, { side: "exchange" })]);
  assert.deepEqual(hit(d, { who: "ib" }), ["AAA"]);
  assert.deepEqual(hit(d, { who: "is" }), ["BBB"]);
  assert.deepEqual(hit(d, { who: "cb" }), ["AAA"]);
  assert.deepEqual(hit(d, { who: "cs" }), ["BBB"]);
  assert.deepEqual(hit(d, { who: "both" }), ["AAA"]);
  assert.deepEqual(hit(d, { last: 7 }), ["BBB"]);
  assert.deepEqual(hit(d, { last: 14 }), ["AAA", "BBB"]);
  assert.deepEqual(hit(d, { last: 7, who: "ib" }), []);
  assert.deepEqual(hit(d, { last: 14, who: "cb" }), []);
  assert.deepEqual(hit(d, { last: 14, who: "both" }), ["AAA"]);
  assert.deepEqual(hit(d, { sector: "mining" }), ["AAA"]);
  assert.deepEqual(hit(d, { q: "bbb inc" }), ["BBB"]);
  assert.deepEqual(hit(d, { q: "zzz" }), []);
});

test("member, party and chamber are satisfied by one member on the side asked about", () => {
  const d = pack([], [con("cAAA", 1, 2, { party: "D", chamber: "senate" }), con("cAAA", 2, 2, { party: "R", chamber: "house", side: "sell" })]);
  assert.deepEqual(hit(d, { party: "R" }), ["AAA"]);
  assert.deepEqual(hit(d, { party: "R", who: "cb" }), []);
  assert.deepEqual(hit(d, { party: "R", who: "cs" }), ["AAA"]);
  assert.deepEqual(hit(d, { party: "D", chamber: "house" }), []);
  assert.deepEqual(hit(d, { chamber: "senate" }), ["AAA"]);
  assert.deepEqual(hit(d, { member: "member-2" }), ["AAA"]);
  assert.deepEqual(hit(d, { member: "member-3" }), []);
});

test("Congress range is added as the member pages add it, and names are cut after three", () => {
  const d = pack([], [con("cAAA", 1, 2, { low: 1001, high: 15000 }), con("cAAA", 2, 3, { low: 15001, high: 50000 }), con("cBBB", 1, 2, { low: 50_000_000, high: null }), con("cCCC", 1, 2, { low: null, high: null }),
    con("cAAA", 3, 4), con("cAAA", 4, 5), con("cAAA", 4, 6)]);
  const a = one(d, "AAA")!;
  assert.deepEqual([a.low, a.high, a.open, a.cBuyers.length], [19005, 110000, false, 4]);
  assert.deepEqual([namesShown(a.cBuyers).shown.map((m) => m.n), namesShown(a.cBuyers).more], [["Member 1", "Member 2", "Member 3"], 1]);
  assert.match(rangeText(a), /^reported \$19K to \$110K$/);
  assert.match(rangeText(one(d, "BBB")!), /^reported over /);
  assert.equal(rangeText(one(d, "CCC")!), "");
});

test("cluster flag follows the home feed rule and the window", () => {
  const d = pack([ins("cAAA", 1, 40), ins("cAAA", 2, 40), ins("cAAA", 3, 40), ins("cBBB", 1, 2), ins("cBBB", 2, 2)]);
  assert.equal(one(d, "AAA", 60)!.cluster, true);
  assert.equal(one(d, "BBB")!.cluster, false);
  const small = pack([1, 2, 3].map((p) => ins("cAAA", p, 2, { value: 10 })));
  assert.equal(one(small, "AAA")!.cluster, false);
});

test("price filters and price sorting (made-up rows; off in the built file)", () => {
  const px = (o: Partial<Px>): Px => ({ cap: null, price: null, vol: null, chg: null, earn: null, ...o });
  const p = px({ cap: 5e9, price: 12, vol: 600_000, chg: 4, earn: "2027-01-10" });
  const ok = (f: Partial<SsFilter>, v: Px | null = p) => matchesPrices(v, { ...SS_NO_FILTER, ...f }, BUILT);
  assert.deepEqual([ok({ cap: "mid" }), ok({ cap: "large" }), ok({ cap: "mega" }, px({ cap: 3e11 })), ok({ cap: "micro" }, px({ cap: 1e8 }))], [true, false, true, true]);
  assert.deepEqual([ok({ pmin: 10 }), ok({ pmin: 20 }), ok({ vmin: 500_000 }), ok({ vmin: 1_000_000 })], [true, false, true, false]);
  assert.deepEqual([ok({ chg: "5" }), ok({ chg: "down" }), ok({ chg: "down" }, px({ chg: -2 }))], [true, false, true]);
  assert.deepEqual([ok({ earn: 14 }), ok({ earn: 7 }), ok({ earn: 30 }, px({ earn: "2026-12-01" }))], [true, false, false]);
  for (const f of [{ cap: "mid" }, { pmin: 1 }, { vmin: 100_000 }, { chg: "10" }, { earn: 30 }] as Partial<SsFilter>[]) assert.equal(ok(f, null), false);
  assert.equal(ok({}, null), true);
  // Without prices in the file a price key in a shared link filters nothing; with them it does.
  const d = pack([ins("cAAA", 1, 2)]);
  assert.equal(d.prices, false);
  assert.equal(d.stocks[0]!.px, null);
  assert.deepEqual(hit(d, { pmin: 20 }), ["AAA"]);
  const on = packStocks({ built: BUILT, insider: [ins("cAAA", 1, 2), ins("cBBB", 1, 2)], congress: [], meta, prices: new Map([["BBB", px({ price: 30 })]]) });
  assert.deepEqual([on.prices, hit(on, { pmin: 20 })], [true, ["BBB"]]);
  assert.deepEqual(sortFacts(windowFacts(on, 30), "price", "asc").map((x) => x.t), ["BBB", "AAA"]);
  assert.match(viewCsv(on, SS_DEFAULT_VIEW), /market_cap,price,volume_20d/);
  assert.doesNotMatch(viewCsv(d, SS_DEFAULT_VIEW), /market_cap/);
});

test("default order is newest public date first; empty values go last either way", () => {
  const d = pack([ins("cAAA", 1, 9, { value: 10 }), ins("cBBB", 1, 5, { value: 20 }), sale("cCCC", 1, 1)]);
  const all = windowFacts(d, 30);
  const by = (k: Parameters<typeof sortFacts>[1], dir: "asc" | "desc") => sortFacts(all, k, dir).map((x) => x.t);
  assert.deepEqual(by("newest", "desc"), ["CCC", "BBB", "AAA"]);
  assert.deepEqual(by("bought", "desc"), ["BBB", "AAA", "CCC"]);
  assert.deepEqual(by("bought", "asc"), ["AAA", "BBB", "CCC"]);
  assert.deepEqual(by("stock", "asc"), ["AAA", "BBB", "CCC"]);
  assert.deepEqual(by("sector", "desc"), ["BBB", "AAA", "CCC"]);
  assert.deepEqual([firstDir("stock"), firstDir("bought")], ["asc", "desc"]);
  const res = stockScreen(d, { ...SS_DEFAULT_VIEW, per: 25, page: 99 });
  assert.deepEqual([res.total, res.all, res.page, res.buys, res.sales, res.from, res.to], [3, 3, 1, 2, 1, 1, 3]);
  assert.equal(summaryLine(res, 30), "All 3 stocks with a trade made public in the last 30 days: 2 with insider buys, 1 with insider sales, 0 with Congress purchases, 0 with Congress sales. Showing 1 to 3.");
  assert.equal(summaryLine(stockScreen(d, { ...SS_DEFAULT_VIEW, f: { ...SS_NO_FILTER, q: "zzz" } }), 30), "No stock matches these filters");
});

test("hash: round trip, junk and jump links", () => {
  const v = { f: { ...SS_NO_FILTER, q: "pl tr", w: 60 as const, who: "both" as const, role: "chief" as const, n: 3 as const, usd: 500000, stake: "new" as const, last: 7 as const, sector: "mining", member: "member-1", party: "R" as const, chamber: "senate" as const, cap: "mid" as const, pmin: 5, vmin: 500000, chg: "down" as const, earn: 14 }, sort: "bought" as const, dir: "asc" as const, page: 2, per: 25 };
  const h = toHash(v);
  assert.deepEqual(parseHash(h), v);
  for (const k of new URLSearchParams(h.slice(1)).keys()) assert.ok(SS_KEYS.includes(k), k);
  assert.equal(new URLSearchParams(h.slice(1)).size, SS_KEYS.length);
  assert.equal(toHash(SS_DEFAULT_VIEW), "");
  assert.deepEqual(parseHash("#w=45&who=x&role=boss&n=4&usd=7&stake=6&last=3&sector=<b>&member=A B&party=Q&chamber=lords&cap=huge&pmin=2&vmin=1&chg=9&earn=1&sort=score&dir=up&page=-1&per=7&zz=1"), SS_DEFAULT_VIEW);
  assert.deepEqual([isViewHash("#who=ib"), isViewHash("#main"), isViewHash("#x=1")], [true, false, false]);
  assert.deepEqual([isDefaultFilter(SS_NO_FILTER), isDefaultFilter({ ...SS_NO_FILTER, w: 60 })], [true, false]);
});

test("CSV holds every matching stock, and its name says what was filtered", () => {
  const d = pack([ins("cAAA", 1, 2), sale("cBBB", 2, 3)], [con("cAAA", 9, 2)]);
  const v = { ...SS_DEFAULT_VIEW, f: { ...SS_NO_FILTER, who: "both" as const }, per: 25 };
  const lines = viewCsv(d, v).trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1]!, /^AAA,AAA Inc,Mining,30,1,Insider 1,60000,Director/);
  assert.equal(viewCsvName(v, BUILT), "stock-screener-30d-both-filtered-2026-12-31.csv");
  assert.equal(viewCsvName(SS_DEFAULT_VIEW, BUILT), "stock-screener-30d-all-2026-12-31.csv");
});
