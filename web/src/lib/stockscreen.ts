// Stock screener (/screener/): ONE ROW PER STOCK that had an insider real buy, a counted insider
// sale or a Congress trade made public inside the chosen window, with filters that join the two
// sides. Pure: the build packs the rows with `packStocks` (lib/stockscreen-build.ts feeds it), the
// page renders its first rows with `stockScreen`, and the browser script (scripts/stockscreen.ts)
// and the unit tests use the same `facts`, `matches`, `stockScreen`, `parseHash` and `toHash`, so
// the page, the script and the tests cannot disagree about what a filter means.
//
// Every date is the day a trade BECAME PUBLIC (Form 4 filing, Congress report), never the trade
// date. The file holds trades, not totals: the totals depend on the window, so they are added up
// here. Nothing is scored or rated; a row is a list of what was filed.
import { CAP_BANDS, type CapBand } from "./capband";
import { toCsv, type Column } from "./csv";
import { daysBetween, type PartyKey } from "./directory";
import { money } from "./flagship-core";
import { CLUSTER_MIN_TOTAL, eligible, findClusters, isCountedSaleRow, isRealBuyRow, type NRow } from "./notable";
import { STRENGTH, roleKind, rolePoints, stakeGrowth, stakeText, type Stake } from "./setups";

export const SCREENER_PATH = "/screener/";
export const SS_DATA_PATH = "/data/stock-screener.json";
/** The owner has not chosen a price data provider: no price figure is in the file and no price control is drawn. */
export const SS_PRICES = false;

export const SS_WINDOWS = [30, 60, 90] as const;
export type SsWindow = (typeof SS_WINDOWS)[number];
export const SS_DEFAULT_WINDOW: SsWindow = 30;
/** The file holds trades made public in this many days up to the build day. */
export const SS_MAX_WINDOW = 90;
export const SS_LAST_DAYS = [7, 14] as const;
export const SS_BUYER_STEPS = [1, 2, 3, 5] as const;
export const SS_USD_STEPS = [100_000, 500_000, 1_000_000, 5_000_000] as const;
export const SS_STAKE_STEPS = ["5", "10", "25", "new"] as const;
/** Names shown of each side's buyers before "and N more". */
export const SS_NAMES_SHOWN = 3;
export const SS_PER_PAGE = [25, 50, 100] as const;
export const SS_DEFAULT_PER = 50;

export const SS_WHO = ["ib", "is", "cb", "cs", "both"] as const;
export type Who = (typeof SS_WHO)[number];
export const SS_WHO_OPTION: Record<Who, string> = { ib: "Insiders bought", is: "Insiders sold", cb: "Congress bought", cs: "Congress sold", both: "Insiders and Congress both bought" };
export const SS_ROLES = ["director", "officer", "chief"] as const;
export type RoleStep = (typeof SS_ROLES)[number];
export const SS_ROLE_OPTION: Record<RoleStep, string> = { director: "Director or higher", officer: "Officer or higher", chief: "Chief executive, chief financial officer or president" };
/** A buyer passes a step when the role's points (lib/setups.ts) reach these. */
export const SS_ROLE_MIN_POINTS: Record<RoleStep, number> = { director: STRENGTH.ROLE_DIRECTOR, officer: STRENGTH.ROLE_OFFICER, chief: STRENGTH.ROLE_CHIEF };
export const SS_PARTIES = ["D", "R", "I"] as const;
export const SS_PARTY_OPTION: Record<(typeof SS_PARTIES)[number], string> = { D: "Democrats", R: "Republicans", I: "Independents" };
export const SS_CHAMBERS = ["house", "senate"] as const;

// ── price filters: written and tested now, drawn only when a file says `prices` ──────────────
export const SS_PRICE_STEPS = [1, 5, 10, 20] as const;
export const SS_VOLUME_STEPS = [100_000, 500_000, 1_000_000] as const;
/** "down": the price has not risen since the filing; "5" and "10": up by no more than that percent. */
export const SS_CHANGE_STEPS = ["down", "5", "10"] as const;
export const SS_EARNINGS_STEPS = [7, 14, 30] as const;
export const SS_CHANGE_MAX: Record<(typeof SS_CHANGE_STEPS)[number], number> = { down: 0, "5": 5, "10": 10 };
export interface Px { cap: number | null; price: number | null; vol: number | null; chg: number | null; earn: string | null }

// ── data ─────────────────────────────────────────────────────────────────────────────────
/** [person, disclosed, trade date or "", value or -1, shares or -1, owned after or -1] */
export type BuyRow = [number, string, string, number, number, number];
/** [person, disclosed, value or -1]: one per seller and filing day. */
export type SaleRow = [number, string, number];
/** [member, 1 bought or 0 sold, disclosed, low end or -1, high end or -1] */
export type CongRow = [number, 0 | 1, string, number, number];
export interface PackedStock {
  /** Ticker shown, the company's other tickers, company name, the stock page, division index or -1. */
  t: string; a?: string[]; c: string; u: string; s: number;
  /** Disclosure date of the newest filing of the company's cluster buy (the home feed's rule), or "". */
  cl: string;
  px: Px | null;
  b: BuyRow[]; x: SaleRow[]; g: CongRow[];
}
export interface SsMember { n: string; p: string | null; ch: "house" | "senate" | ""; pa: PartyKey }
export interface StockData {
  /** The build day (YYYY-MM-DD): windows count back from it. */
  built: string;
  prices: boolean;
  divisions: { name: string; slug: string }[];
  /** Insiders: [name, page or "", role at that company]. */
  people: [string, string, string][];
  members: SsMember[];
  stocks: PackedStock[];
}

/** A Congress row as the packer takes it. */
export interface CongIn {
  key: string; ticker: string; side: string; disclosedAt: string | null; low: number | null; high: number | null;
  member: SsMember & { id: number };
}
export interface StockMeta { ticker: string; alt: string[]; company: string; href: string; division: { name: string; slug: string } | null }

/** Whether a date is inside the window of `days` counted back from the build day. */
export function inWindow(date: string, built: string, days: number): boolean {
  const age = daysBetween(date, built);
  return age >= 0 && age <= days;
}

const round = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? -1 : Math.round(n * 100) / 100);

/**
 * The packed file. `insider` is the home feed's rows (lib/notable-build.ts); only real buys and
 * counted sales that are published and not a repeat of another filing are taken. `meta` names a
 * company once, given every ticker its rows carry.
 */
export function packStocks(input: {
  built: string; insider: NRow[]; congress: CongIn[]; meta: (key: string, tickers: string[]) => StockMeta; prices?: Map<string, Px>;
}): StockData {
  const { built } = input;
  const people: StockData["people"] = [], personIdx = new Map<string, number>();
  const members: SsMember[] = [], memberIdx = new Map<number, number>();
  const divisions: StockData["divisions"] = [], divIdx = new Map<string, number>();
  type Acc = { b: BuyRow[]; x: Map<string, SaleRow>; g: CongRow[]; tickers: Set<string> };
  const by = new Map<string, Acc>();
  const acc = (key: string, ticker: string): Acc => {
    let a = by.get(key);
    if (!a) by.set(key, (a = { b: [], x: new Map(), g: [], tickers: new Set() }));
    a.tickers.add(ticker);
    return a;
  };
  const person = (r: NRow): number => {
    const k = `${r.personId ?? `n:${r.name}`}|${r.companyKey}`;
    let i = personIdx.get(k);
    if (i == null) personIdx.set(k, (i = people.push([r.name, r.path ?? "", r.role]) - 1));
    return i;
  };
  for (const r of input.insider) {
    if (r.source !== "sec_form4" || !r.isPublished || r.jointOf != null || !r.ticker || !r.disclosedAt) continue;
    const buy = isRealBuyRow(r) && r.side === "buy", sale = isCountedSaleRow(r) && r.side === "sell";
    if ((!buy && !sale) || !inWindow(r.disclosedAt, built, SS_MAX_WINDOW)) continue;
    const a = acc(r.companyKey, r.ticker), p = person(r), d = r.disclosedAt.slice(0, 10);
    if (buy) a.b.push([p, d, r.txnDate?.slice(0, 10) ?? "", round(r.value), round(r.shares), round(r.ownedAfter)]);
    else {
      const k = `${p}|${d}`, had = a.x.get(k);
      if (!had) a.x.set(k, [p, d, round(r.value)]);
      else if (r.value != null) had[2] = round(Math.max(0, had[2]) + r.value);
    }
  }
  for (const r of input.congress) {
    if ((r.side !== "buy" && r.side !== "sell") || !r.ticker || !r.disclosedAt || !inWindow(r.disclosedAt, built, SS_MAX_WINDOW)) continue;
    let m = memberIdx.get(r.member.id);
    if (m == null) { const { id: _id, ...rest } = r.member; memberIdx.set(r.member.id, (m = members.push(rest) - 1)); }
    acc(r.key, r.ticker).g.push([m, r.side === "buy" ? 1 : 0, r.disclosedAt.slice(0, 10), round(r.low), round(r.high)]);
  }
  // The cluster rule is the home feed's, over the same rows it uses (lib/setups.ts buildSetups).
  const live = input.insider.filter((r) => eligible(r) && r.disclosedAt! <= built);
  const coOf = new Map(live.map((r) => [r.id, r.companyKey]));
  const clusters = new Map<string, string>();
  for (const c of findClusters(live)) if (c.v >= CLUSTER_MIN_TOTAL) clusters.set(coOf.get(c.ids[0]!)!, c.d.slice(0, 10));

  const stocks: PackedStock[] = [];
  for (const [key, a] of by) {
    const meta = input.meta(key, [...a.tickers].sort());
    let s = -1;
    if (meta.division) {
      const had = divIdx.get(meta.division.slug);
      if (had != null) s = had;
      else divIdx.set(meta.division.slug, (s = divisions.push(meta.division) - 1));
    }
    stocks.push({
      t: meta.ticker, ...(meta.alt.length ? { a: meta.alt } : {}), c: meta.company, u: meta.href, s, cl: clusters.get(key) ?? "",
      px: input.prices?.get(meta.ticker) ?? null, b: a.b, x: [...a.x.values()], g: a.g,
    });
  }
  stocks.sort((x, y) => x.t.localeCompare(y.t) || x.c.localeCompare(y.c));
  return { built, prices: !!input.prices, divisions, people, members, stocks };
}

// ── one stock in one window ──────────────────────────────────────────────────────────────
export interface Named { n: string; p: string }
export interface Buyer extends Named { role: string; v: number; s: Stake }
export interface CongMember extends Named { slug: string; ch: string; pa: PartyKey }
export interface Facts {
  t: string; alt: string[]; company: string; href: string; division: { name: string; slug: string } | null; px: Px | null;
  cluster: boolean;
  /** Insiders: buyers largest first; dollars null when no row of theirs has a value. */
  buyers: Buyer[]; bought: number | null; role: Buyer | null; stake: Stake; lastBuy: string;
  sellers: number; sold: number | null; lastSell: string;
  /** Members of Congress, newest report first. */
  cBuyers: CongMember[]; cSellers: CongMember[]; lastCb: string; lastCs: string;
  /** The reported ranges of the purchases added low end to low end and top to top, as the member pages add them. `open`: a range with no stated top. */
  low: number; high: number; open: boolean;
  /** Newest public date of any of the four sides. */
  newest: string;
}

const slugOf = (path: string) => path.replace(/\/+$/, "").split("/").pop() ?? "";
const later = (a: string, b: string) => (b > a ? b : a);
const stakeKey = (s: Stake) => (s == null ? null : s === "new" ? Infinity : s);
export const ROLE_LABEL: Record<ReturnType<typeof roleKind>, string> = { CEO: "CEO", CFO: "CFO", President: "President", officer: "Officer", director: "Director", "other insider": "Other insider" };
const ROLE_ORDER = Object.keys(ROLE_LABEL);
/** "CEO" for the top buyer's role, "" when there is no buyer. */
export const roleText = (f: Pick<Facts, "role">) => (f.role ? ROLE_LABEL[roleKind(f.role.role)] : "");

/** The stock's figures over the window, or null when nothing of it became public in the window. */
export function facts(d: StockData, s: PackedStock, w: number): Facts | null {
  const within = (date: string) => inWindow(date, d.built, w);
  const buys = new Map<number, BuyRow[]>();
  let lastBuy = "", lastSell = "", sold = 0, soldKnown = false;
  for (const r of s.b) if (within(r[1])) { const a = buys.get(r[0]); if (a) a.push(r); else buys.set(r[0], [r]); lastBuy = later(lastBuy, r[1]); }
  const sellers = new Set<number>();
  for (const r of s.x) if (within(r[1])) { sellers.add(r[0]); if (r[2] >= 0) { sold += r[2]; soldKnown = true; } lastSell = later(lastSell, r[1]); }
  let bought = 0, boughtKnown = false;
  const buyers: Buyer[] = [...buys].map(([i, rows]) => {
    const [n, p, role] = d.people[i]!;
    let v = 0;
    for (const r of rows) if (r[3] >= 0) { v += r[3]; boughtKnown = true; }
    bought += v;
    return { n, p, role, v, s: stakeGrowth(rows.map((r) => ({ txnDate: r[2], shares: r[4] < 0 ? null : r[4], ownedAfter: r[5] < 0 ? null : r[5] }))) };
  }).sort((a, b) => b.v - a.v || a.n.localeCompare(b.n));
  const cong = s.g.filter((r) => within(r[2])).sort((a, b) => b[2].localeCompare(a[2]) || d.members[a[0]]!.n.localeCompare(d.members[b[0]]!.n));
  const side = (want: 0 | 1): CongMember[] => [...new Set(cong.filter((r) => r[1] === want).map((r) => r[0]))].map((i) => {
    const m = d.members[i]!;
    return { n: m.n, p: m.p ?? "", slug: slugOf(m.p ?? ""), ch: m.ch, pa: m.pa };
  });
  const cBuyers = side(1), cSellers = side(0);
  if (!buyers.length && !sellers.size && !cBuyers.length && !cSellers.length) return null;
  let low = 0, high = 0, open = false, lastCb = "", lastCs = "";
  for (const r of cong) {
    if (r[1] === 0) { lastCs = later(lastCs, r[2]); continue; }
    lastCb = later(lastCb, r[2]);
    low += Math.max(0, r[3]); high += r[4] >= 0 ? r[4] : Math.max(0, r[3]);
    if (r[4] < 0 && r[3] >= 0) open = true;
  }
  // The most senior buyer: by role points, then chief executive before finance chief before president.
  const rank = (b: Buyer) => ROLE_ORDER.indexOf(roleKind(b.role));
  const role = [...buyers].sort((a, b) => rolePoints(b.role) - rolePoints(a.role) || rank(a) - rank(b))[0] ?? null;
  const stake = buyers.reduce<Stake>((m, b) => (b.s != null && (m == null || stakeKey(b.s)! > stakeKey(m)!) ? b.s : m), null);
  return {
    t: s.t, alt: s.a ?? [], company: s.c, href: s.u, division: d.divisions[s.s] ?? null, px: s.px,
    cluster: !!s.cl && within(s.cl), buyers, bought: boughtKnown ? bought : null, role, stake, lastBuy,
    sellers: sellers.size, sold: soldKnown ? sold : null, lastSell,
    cBuyers, cSellers, lastCb, lastCs, low, high, open,
    newest: [lastBuy, lastSell, lastCb, lastCs].reduce(later, ""),
  };
}

// ── filters ──────────────────────────────────────────────────────────────────────────────
export interface SsFilter {
  q: string; w: SsWindow; who: "" | Who; role: "" | RoleStep;
  /** Least number of insider buyers; 0 = any. */
  n: 0 | (typeof SS_BUYER_STEPS)[number];
  /** Least dollars of insider real buys; 0 = any. */
  usd: number;
  stake: "" | (typeof SS_STAKE_STEPS)[number];
  /** Filed or disclosed in the last N days; 0 = the whole window. */
  last: 0 | (typeof SS_LAST_DAYS)[number];
  sector: string;
  /** One member, by the slug of the member's page; set by a link, no control. */
  member: string;
  party: "" | (typeof SS_PARTIES)[number]; chamber: "" | (typeof SS_CHAMBERS)[number];
  cap: "" | CapBand; pmin: number; vmin: number; chg: "" | (typeof SS_CHANGE_STEPS)[number]; earn: number;
}
export const SS_NO_FILTER: SsFilter = { q: "", w: SS_DEFAULT_WINDOW, who: "", role: "", n: 0, usd: 0, stake: "", last: 0, sector: "", member: "", party: "", chamber: "", cap: "", pmin: 0, vmin: 0, chg: "", earn: 0 };
export const SS_SORT_KEYS = ["newest", "stock", "sector", "buyers", "bought", "role", "stake", "buyfiled", "sellers", "cbuyers", "csellers", "cfiled", "cap", "price", "vol", "chg", "earn"] as const;
export type SsSortKey = (typeof SS_SORT_KEYS)[number];
export interface SsView { f: SsFilter; sort: SsSortKey; dir: "asc" | "desc"; page: number; per: number }
export const SS_DEFAULT_VIEW: SsView = { f: SS_NO_FILTER, sort: "newest", dir: "desc", page: 1, per: SS_DEFAULT_PER };

/** The newest date the "last N days" filter reads: that of the side "Who traded" asks for, else of any side. */
export function sideDate(f: Facts, who: "" | Who): string {
  return who === "ib" ? f.lastBuy : who === "is" ? f.lastSell : who === "cb" ? f.lastCb : who === "cs" ? f.lastCs : who === "both" ? later(f.lastBuy, f.lastCb) : f.newest;
}

/** The price filters alone. A stock with no figure passes none of them. */
export function matchesPrices(px: Px | null, f: SsFilter, built: string): boolean {
  if (f.cap) {
    const i = CAP_BANDS.findIndex((b) => b.code === f.cap), band = CAP_BANDS[i]!, top = i > 0 ? CAP_BANDS[i - 1]!.min : Infinity;
    if (!(px?.cap != null && px.cap >= band.min && px.cap < top)) return false;
  }
  if (f.pmin > 0 && !(px?.price != null && px.price >= f.pmin)) return false;
  if (f.vmin > 0 && !(px?.vol != null && px.vol >= f.vmin)) return false;
  if (f.chg && !(px?.chg != null && px.chg <= SS_CHANGE_MAX[f.chg])) return false;
  if (f.earn > 0) { if (!px?.earn) return false; const days = daysBetween(built, px.earn); if (days < 0 || days > f.earn) return false; }
  return true;
}

export function matches(x: Facts, f: SsFilter, built: string, prices: boolean): boolean {
  if (f.who === "ib" && !x.buyers.length) return false;
  if (f.who === "is" && !x.sellers) return false;
  if (f.who === "cb" && !x.cBuyers.length) return false;
  if (f.who === "cs" && !x.cSellers.length) return false;
  if (f.who === "both" && !(x.buyers.length && x.cBuyers.length)) return false;
  if (f.role && !(x.role && rolePoints(x.role.role) >= SS_ROLE_MIN_POINTS[f.role])) return false;
  if (f.n > 0 && x.buyers.length < f.n) return false;
  if (f.usd > 0 && !(x.bought != null && x.bought >= f.usd)) return false;
  if (f.stake === "new" && x.stake !== "new") return false;
  if (f.stake && f.stake !== "new" && !(x.stake != null && stakeKey(x.stake)! >= Number(f.stake))) return false;
  if (f.last > 0) { const d = sideDate(x, f.who); if (!d || !inWindow(d, built, f.last)) return false; }
  if (f.sector && x.division?.slug !== f.sector) return false;
  if (f.member || f.party || f.chamber) {
    // One member must satisfy all three, on the side "Who traded" asks about.
    const pool = f.who === "cs" ? x.cSellers : f.who === "cb" || f.who === "both" ? x.cBuyers : [...x.cBuyers, ...x.cSellers];
    if (!pool.some((m) => (!f.member || m.slug === f.member) && (!f.party || m.pa === f.party) && (!f.chamber || m.ch === f.chamber))) return false;
  }
  if (prices && !matchesPrices(x.px, f, built)) return false;
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = `${x.t} ${x.alt.join(" ")} ${x.company}`.toLowerCase();
    for (const word of q.split(/\s+/)) if (!hay.includes(word)) return false;
  }
  return true;
}

/** The direction a column starts in: text A to Z, days to earnings soonest first, the rest largest or newest first. */
export function firstDir(k: SsSortKey): "asc" | "desc" { return k === "stock" || k === "sector" || k === "earn" ? "asc" : "desc"; }

function sortValue(x: Facts, k: SsSortKey): [number | string | null, number] {
  switch (k) {
    case "newest": return [x.newest || null, 0];
    case "stock": return [x.t, 0];
    case "sector": return [x.division?.name ?? null, 0];
    case "buyers": return [x.buyers.length || null, x.bought ?? 0];
    case "bought": return [x.bought, 0];
    case "role": return [x.role ? rolePoints(x.role.role) : null, 0];
    case "stake": return [stakeKey(x.stake), 0];
    case "buyfiled": return [x.lastBuy || null, 0];
    case "sellers": return [x.sellers || null, x.sold ?? 0];
    case "cbuyers": return [x.cBuyers.length || null, x.high];
    case "csellers": return [x.cSellers.length || null, 0];
    case "cfiled": return [x.lastCb || null, 0];
    case "cap": return [x.px?.cap ?? null, 0];
    case "price": return [x.px?.price ?? null, 0];
    case "vol": return [x.px?.vol ?? null, 0];
    case "chg": return [x.px?.chg ?? null, 0];
    case "earn": return [x.px?.earn ?? null, 0];
  }
}
/** Sorted copy. Empty values go last in either direction; ties fall back to newest public date, then ticker. */
export function sortFacts(rows: Facts[], k: SsSortKey, dir: "asc" | "desc"): Facts[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows.map((r) => ({ r, v: sortValue(r, k) })).sort((a, b) => {
    const x = a.v[0], y = b.v[0];
    if (x == null || y == null) { if (x != null) return -1; if (y != null) return 1; }
    else if (x < y) return -sign; else if (x > y) return sign;
    else if (a.v[1] !== b.v[1]) return a.v[1] < b.v[1] ? -sign : sign;
    return b.r.newest.localeCompare(a.r.newest) || a.r.t.localeCompare(b.r.t);
  }).map((x) => x.r);
}

/** Every stock with something public in the window. */
export function windowFacts(d: StockData, w: number): Facts[] {
  const out: Facts[] = [];
  for (const s of d.stocks) { const x = facts(d, s, w); if (x) out.push(x); }
  return out;
}
export interface SsResult {
  rows: Facts[]; total: number; all: number; buys: number; sales: number; cbuys: number; csales: number;
  page: number; pages: number; from: number; to: number;
}
const matching = (d: StockData, v: SsView, inW: Facts[]) => sortFacts(inW.filter((x) => matches(x, v.f, d.built, d.prices)), v.sort, v.dir);
export function stockScreen(d: StockData, v: SsView): SsResult {
  const inW = windowFacts(d, v.f.w), hit = matching(d, v, inW);
  const pages = Math.max(1, Math.ceil(hit.length / v.per));
  const page = Math.min(Math.max(1, v.page), pages);
  const from = (page - 1) * v.per;
  const rows = hit.slice(from, from + v.per);
  return {
    rows, total: hit.length, all: inW.length,
    buys: hit.filter((x) => x.buyers.length).length, sales: hit.filter((x) => x.sellers).length,
    cbuys: hit.filter((x) => x.cBuyers.length).length, csales: hit.filter((x) => x.cSellers.length).length,
    page, pages, from: rows.length ? from + 1 : 0, to: from + rows.length,
  };
}

const num = (x: number) => x.toLocaleString("en-US");
const pl = (x: number, one: string, many = `${one}s`) => `${num(x)} ${x === 1 ? one : many}`;
/** The count line over the table. Plain counts only. */
export function summaryLine(r: SsResult, w: number): string {
  if (r.total === 0) return "No stock matches these filters";
  const head = r.total === r.all ? `All ${pl(r.total, "stock")}` : `${pl(r.total, "stock")} of ${num(r.all)}`;
  return `${head} with a trade made public in the last ${w} days: ${num(r.buys)} with insider buys, ${num(r.sales)} with insider sales, ${num(r.cbuys)} with Congress purchases, ${num(r.csales)} with Congress sales. Showing ${num(r.from)} to ${num(r.to)}.`;
}

// ── cells shared by the page and the script ──────────────────────────────────────────────
export function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
export const dollars = (v: number | null) => (v == null ? "—" : money(v));
export const stakeCell = (x: Pick<Facts, "stake">) => stakeText(x.stake);
/** "D, House". */
export const memberTag = (m: Pick<CongMember, "pa" | "ch">) => [m.pa, m.ch === "house" ? "House" : m.ch === "senate" ? "Senate" : ""].filter(Boolean).join(", ");
/** The purchases' reported ranges added up, or "" when no range is stated. */
export function rangeText(x: Pick<Facts, "low" | "high" | "open" | "cBuyers">): string {
  if (!x.cBuyers.length || (!x.low && !x.high)) return "";
  if (x.open) return `reported over ${money(x.low)}`;
  return x.low === x.high ? `reported ${money(x.low)}` : `reported ${money(x.low)} to ${money(x.high)}`;
}
export function namesShown<T>(list: T[]): { shown: T[]; more: number } {
  return { shown: list.slice(0, SS_NAMES_SHOWN), more: Math.max(0, list.length - SS_NAMES_SHOWN) };
}
export const capLabel = (v: number | null | undefined) => (v == null ? "—" : money(v));
export const priceLabel = (v: number | null | undefined) => (v == null ? "—" : `$${v.toFixed(2)}`);
export const volumeLabel = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("en-US"));
export const changeText = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
export function earningsDays(px: Px | null, built: string): string {
  if (!px?.earn) return "—";
  const days = daysBetween(built, px.earn);
  return days < 0 ? "—" : String(days);
}
export const usdLabel = (step: number) => `$${num(step)} or more`;
export const stakeOption = (s: (typeof SS_STAKE_STEPS)[number]) => (s === "new" ? "New position" : `${s}% or more`);

// ── the address ──────────────────────────────────────────────────────────────────────────
export function isDefaultFilter(f: SsFilter): boolean {
  return (Object.keys(SS_NO_FILTER) as (keyof SsFilter)[]).every((k) => (k === "q" ? !f.q.trim() : f[k] === SS_NO_FILTER[k]));
}
/** Every hash key of the screener (scripts/verify-links.mjs holds the same list). */
export const SS_KEYS = ["q", "w", "who", "role", "n", "usd", "stake", "last", "sector", "member", "party", "chamber", "cap", "pmin", "vmin", "chg", "earn", "sort", "dir", "page", "per"];
/** True when a hash is a saved view (carries one of the screener's keys), not a jump link. */
export function isViewHash(hash: string): boolean {
  if (!hash.includes("=")) return false;
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  return SS_KEYS.some((k) => p.has(k));
}
const oneOf = <T extends string | number>(list: readonly T[], v: string | null): T | undefined => list.find((x) => String(x) === v);
/** "#who=both&w=60" → a view. Unknown keys and values are ignored. */
export function parseHash(hash: string): SsView {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const f: SsFilter = { ...SS_NO_FILTER };
  f.q = (p.get("q") ?? "").slice(0, 60);
  f.w = oneOf(SS_WINDOWS, p.get("w")) ?? SS_DEFAULT_WINDOW;
  f.who = oneOf(SS_WHO, p.get("who")) ?? "";
  f.role = oneOf(SS_ROLES, p.get("role")) ?? "";
  f.n = oneOf(SS_BUYER_STEPS, p.get("n")) ?? 0;
  f.usd = oneOf(SS_USD_STEPS, p.get("usd")) ?? 0;
  f.stake = oneOf(SS_STAKE_STEPS, p.get("stake")) ?? "";
  f.last = oneOf(SS_LAST_DAYS, p.get("last")) ?? 0;
  const slug = (k: string) => { const v = (p.get(k) ?? "").toLowerCase(); return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 80 ? v : ""; };
  f.sector = slug("sector"); f.member = slug("member");
  f.party = oneOf(SS_PARTIES, (p.get("party") ?? "").toUpperCase()) ?? "";
  f.chamber = oneOf(SS_CHAMBERS, p.get("chamber")) ?? "";
  f.cap = oneOf(CAP_BANDS.map((b) => b.code), p.get("cap")) ?? "";
  f.pmin = oneOf(SS_PRICE_STEPS, p.get("pmin")) ?? 0;
  f.vmin = oneOf(SS_VOLUME_STEPS, p.get("vmin")) ?? 0;
  f.chg = oneOf(SS_CHANGE_STEPS, p.get("chg")) ?? "";
  f.earn = oneOf(SS_EARNINGS_STEPS, p.get("earn")) ?? 0;
  const sort = oneOf(SS_SORT_KEYS, p.get("sort")) ?? SS_DEFAULT_VIEW.sort;
  const di = p.get("dir"); const dir = di === "asc" || di === "desc" ? di : firstDir(sort);
  const pg = Number(p.get("page")); const page = Number.isInteger(pg) && pg >= 1 && pg <= 100000 ? pg : 1;
  const per = oneOf(SS_PER_PAGE, p.get("per")) ?? SS_DEFAULT_PER;
  return { f, sort, dir, page, per };
}
/** The hash for a view; "" for the view the page opens on. */
export function toHash(v: SsView): string {
  const p = new URLSearchParams();
  for (const k of Object.keys(SS_NO_FILTER) as (keyof SsFilter)[]) {
    const val = k === "q" ? v.f.q.trim() : v.f[k];
    if (val !== SS_NO_FILTER[k]) p.set(k, String(val));
  }
  if (v.sort !== SS_DEFAULT_VIEW.sort || v.dir !== firstDir(v.sort)) { p.set("sort", v.sort); p.set("dir", v.dir); }
  if (v.page > 1) p.set("page", String(v.page));
  if (v.per !== SS_DEFAULT_PER) p.set("per", String(v.per));
  const s = p.toString();
  return s ? `#${s}` : "";
}

// ── the rows on screen as a CSV file ─────────────────────────────────────────────────────
const names = (l: { n: string }[]) => l.map((x) => x.n).join("; ");
function csvColumns(d: StockData, w: number): Column<Facts>[] {
  const cols: Column<Facts>[] = [
    { key: "ticker", about: "Ticker symbol", get: (x) => x.t },
    { key: "company", about: "Company", get: (x) => x.company },
    { key: "sector", about: "Division of the SIC manual", get: (x) => x.division?.name },
    { key: "window_days", about: "Window, by the day a trade became public", get: () => w },
    { key: "insider_buyers", about: "Different insiders with a real buy", get: (x) => x.buyers.length },
    { key: "insider_buyer_names", about: "Those insiders", get: (x) => names(x.buyers) },
    { key: "dollars_bought", about: "Shares times price of the real buys", get: (x) => x.bought },
    { key: "top_buyer_role", about: "Most senior role among the buyers", get: (x) => roleText(x) },
    { key: "stake_change", about: "Largest stake increase among the buyers", get: (x) => (x.stake == null ? null : x.stake === "new" ? "new position" : Math.round(x.stake * 10) / 10) },
    { key: "newest_insider_buy_filed", about: "Filing date", get: (x) => x.lastBuy },
    { key: "cluster_buy", about: "The company has a cluster buy in the window", get: (x) => x.cluster },
    { key: "insider_sellers", about: "Different insiders with a counted sale", get: (x) => x.sellers },
    { key: "dollars_sold", about: "Shares times price of the counted sales", get: (x) => x.sold },
    { key: "newest_insider_sale_filed", about: "Filing date", get: (x) => x.lastSell },
    { key: "congress_buyers", about: "Different members with a purchase", get: (x) => x.cBuyers.length },
    { key: "congress_buyer_names", about: "Those members, with party and chamber", get: (x) => x.cBuyers.map((m) => `${m.n} (${memberTag(m)})`).join("; ") },
    { key: "congress_purchase_range_low", about: "Low ends of the reported purchase ranges added", get: (x) => (x.low || null) },
    { key: "congress_purchase_range_high", about: "High ends added; empty when a range has no top", get: (x) => (x.open ? null : x.high || null) },
    { key: "newest_congress_purchase_disclosed", about: "Report date", get: (x) => x.lastCb },
    { key: "congress_sellers", about: "Different members with a sale", get: (x) => x.cSellers.length },
    { key: "newest_congress_sale_disclosed", about: "Report date", get: (x) => x.lastCs },
  ];
  if (d.prices) cols.push(
    { key: "market_cap", about: "Market value of the company", get: (x) => x.px?.cap },
    { key: "price", about: "Latest closing price", get: (x) => x.px?.price },
    { key: "volume_20d", about: "Average daily shares traded, 20 days", get: (x) => x.px?.vol },
    { key: "change_since_filing_pct", about: "Price change since the filing", get: (x) => x.px?.chg },
    { key: "next_earnings", about: "Next earnings date", get: (x) => x.px?.earn },
  );
  return cols;
}
/** Every stock a view matches, in the view's order (all pages), as CSV text. Made in the browser. */
export function viewCsv(d: StockData, v: SsView): string {
  return toCsv(csvColumns(d, v.f.w), matching(d, v, windowFacts(d, v.f.w)));
}
export function viewCsvName(v: SsView, built: string): string {
  const f = v.f;
  const bits = [f.who, f.sector, f.member, f.party, f.chamber, f.role, f.n ? `${f.n}buyers` : "", f.usd ? `usd${f.usd}` : "", f.stake ? `stake-${f.stake}` : "", f.last ? `last${f.last}` : ""]
    .filter(Boolean).map((b) => String(b).toLowerCase().replace(/[^a-z0-9]+/g, "-"));
  return `stock-screener-${f.w}d-${bits.length || f.q.trim() ? [...bits, "filtered"].join("-") : "all"}-${built}.csv`;
}
