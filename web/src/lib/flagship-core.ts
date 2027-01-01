// The pure half of the build model: the types, the constants and the label / path / number
// helpers every page uses. No database, no Node APIs, so the on-demand Worker (lib/server/od.ts and
// the pages and components it renders) can import them without pulling in flagship.ts, which reads
// Postgres with Node-only code. flagship.ts re-exports everything here, so existing imports keep
// working unchanged.
import type { Form144Data } from "./form144";
import type { Schedule13Data } from "./schedule13";
import type { InstData } from "./inst13f";
import type { FinancialsData } from "./financials";
import type { EventsData } from "./events8k";
import type { PayData } from "./execpay";
import type { VotesModel } from "./votes";
import type { OutsideData } from "./outsidespending";
import type { CampaignData } from "./campaign";
import type { EmployerGifts } from "./employergifts";
import type { PricesData } from "./prices";
import type { AssistanceData } from "./assistance";
import type { DlaData } from "./dla";
import type { LobbyContribData } from "./lobbygifts";
import type { HoldingsChange } from "./holdings";
import type { TradeLabel } from "@stm/shared";

// ── types ────────────────────────────────────────────────────────────────────────────────
export interface Role {
  kind: "congress" | "insider";
  chamber: "house" | "senate" | null;
  state: string | null;
  district: string | null;
  party: string | null;
  companyId: number | null;
  officerTitle: string | null;
  isDirector: boolean | null;
  /** Congress: start of the current (or last) term; the end date is set once a member has left. */
  validFrom?: string | null; validTo?: string | null;
}
/** A current committee or subcommittee assignment (migration 0015; unitedstates/congress-legislators). */
export interface Seat {
  code: string; parent: string | null; chamber: "house" | "senate" | "joint"; name: string; url: string | null; jurisdiction: string | null;
  side: string | null; rank: number | null; title: string | null;
}
export interface Person {
  id: number; name: string; slug: string | null; bioguideId: string | null; cik: string | null;
  roles: Role[];
  txns: Txn[];                 // rendered transactions, newest first
  filings: Filing[];           // newest first
  isCongress: boolean; isInsider: boolean;
  lastFiledAt: string | null; firstFiledAt: string | null;
  underReview: boolean;
  /** Market scope only (stage 3b): the entity has no static page; the Worker renders it on request. */
  od?: true;
}
export interface Company {
  id: number; name: string; cik: string | null; slug: string | null; primaryTicker: string | null;
  sector: string | null;
  securityIds: number[];
  /** The company's tickers in the SEC's list, in the list's order (its main listing first). Empty when it has none. */
  secTickers?: string[];
  insiders: Person[];          // people with an insider role at this company
  txns: Txn[];
  contracts: ContractRow[];    // name-matched USAspending awards
  lobbying: LobbyingRow[];     // name-matched LDA filings (as client)
  underReview: boolean;
  od?: true;
  /** The ticker page this company is shown on (lib/onepage.ts); null or unset when it has a page of its own. */
  stockPath?: string | null;
}
export interface Security {
  id: number; ticker: string; type: string; name: string | null; companyId: number | null;
  txns: Txn[];                 // all rendered transactions in this security
  insiderTxns: Txn[]; congressTxns: Txn[];
  underReview: boolean;
  od?: true;
  /** Set when this ticker has no page of its own: the page of the company's main ticker shows it (lib/onepage.ts). */
  pagePath?: string | null;
  /** On a company's main ticker: the lower-case tickers of its other share classes shown on the same page. */
  classTickers?: string[];
}
export interface Filing {
  id: number; source: string; externalId: string | null; personId: number | null; companyId: number | null;
  filedAt: string | null; sourceUrl: string | null; confidence: number; review: string; isPublished: boolean;
  txnCount: number;
  /** Form 4 only: non-derivative shares reported as held after the filing's last transaction. */
  heldAfter?: number | null;
}
export interface Txn {
  id: number; filingId: number; personId: number | null; securityId: number | null;
  side: string; code: string | null; isDerivative: boolean | null;
  txnDate: string | null; disclosedAt: string | null;
  amountLow: number | null; amountHigh: number | null; shares: number | null; price: number | null;
  lagDays: number | null; is10b51: boolean | null; ownerType: string | null; assetType: string | null;
  source: string; sourceUrl: string | null; filedAt: string | null; isPublished: boolean;
  /** shares × price for Form 4; the top of the range for PTRs. */
  value: number | null;
  /** Set when another filer's earlier Form 4 already reports this same transaction (lib/joint.ts): the id of that row. */
  jointOf?: number | null;
  /** Form 4 code S row whose filing also reports an option exercise (code M or X) on the same date (lib/exercise.ts). */
  exerciseSale?: boolean;
  /** Form 4 stock rows with code P or S: the one classification every count reads (shared/src/tradeclass.ts). Unset on every other row. */
  cls?: TradeLabel;
  /** "buy" or "sell" as the form has it, on a row whose class moved it off that side (an option exercise, a company-plan purchase, an option exercise sale). */
  filedSide?: "buy" | "sell";
  /** Form 4 only: shares the insider owns after this transaction, as filed (non-derivative rows; lib/holdings.ts). */
  ownedAfter?: number | null;
  /** Form 4 only: change in the reported holding caused by this row, in percent; "new" for a first position (lib/holdings.ts). */
  holdingsChange?: HoldingsChange;
}
export interface LobbyingRow {
  id: number; registrant: string | null; client: string | null; issueArea: string | null; amount: number | null;
  year: number | null; quarter: number | null; filingType: string | null; sourceRef: string | null; createdAt: string;
  /** Every general issue code on the filing, in the filing's order (issueArea is the first). See lib/lobbyissues.ts. */
  issues?: string[];
}
export interface ContractRow {
  id: number; recipient: string | null; agency: string | null; amount: number | null; actionDate: string | null;
  naics: string | null; sourceRef: string | null; createdAt: string;
  /** As USAspending reports them (migration 0027; lib/contracts.ts): the part of the agency that made the award, the date the work is currently due to end, the award's description. Null until the contracts job has re-read the award. */
  subAgency: string | null; endDate: string | null; description: string | null;
}
export interface CommitteeRow { id: number; fecId: string | null; name: string; party: string | null; type: string | null; total: number; count: number; latest: string | null;
  /** Migration 0040: the FEC candidate id and the member this committee is linked to by ids. Null for a PAC or an unlinked committee, and when the columns are missing. */
  candidateFecId: string | null; personId: number | null }
export interface DonationAgg { key: string; total: number; count: number }

/** Market-scope Form 4 data (stage 3b). Separate from the tracked model on purpose: nothing but the home feed reads it. */
export interface MarketSlice {
  txns: Txn[]; people: Map<number, Person>; companies: Map<number, Company>; securities: Map<number, Security>;
  filings: Map<number, Filing>;
  /** Filings whose footnotes say the purchase was made through a company plan (shared/planpurchase.ts). */
  planFilings: Set<number>;
  /** Rows whose trade class needs a person's look (lib/txnbuild.ts reviewList). */
  classReview?: import("./txnbuild").ClassReviewItem[];
}
export const emptyMarket = (): MarketSlice => ({ txns: [], people: new Map(), companies: new Map(), securities: new Map(), filings: new Map(), planFilings: new Set() });

export interface Flagship {
  /** Market-scope Form 4 rows and the entities only they reference (empty when the load is skipped or fails). */
  market: MarketSlice;
  /** Tracked rows whose trade class needs a person's look (lib/txnbuild.ts reviewList). */
  classReview?: import("./txnbuild").ClassReviewItem[];
  builtAt: string;
  connected: boolean;
  people: Map<number, Person>;
  companies: Map<number, Company>;
  securities: Map<number, Security>;
  filings: Map<number, Filing>;
  txns: Txn[];                          // all rendered transactions, newest disclosed first
  lobbying: LobbyingRow[];              // last 8 quarters, newest first
  contracts: ContractRow[];             // awards that started in the last 180 days, largest first
  committees: CommitteeRow[];           // committees with donation totals in the window
  donationsByEmployer: DonationAgg[];   // aggregates only — no individual donor names at launch
  donationsByState: DonationAgg[];
  donationWindowDays: number;
  counts: Record<string, number>;
  latestByPath: Map<string, string>;   // page path → lastmod (ISO date) for sitemaps
  issueNames: Map<string, string>;     // LDA general issue code → display name (for the charts)
  /** 10-digit CIK → size figures from SEC filings (company_size, migration 0013); see lib/capband.ts. */
  companySize: Map<string, { shares: number | null; sharesAsOf: string | null; float: number | null; floatAsOf: string | null }>;
  /** 10-digit CIK → the SEC's industry code for the company (company_sic, migration 0021); see industryOf in lib/entity.ts. Only companies that have a code. */
  companySic: Map<string, { sic: string; description: string | null }>;
  /** Person id → current committee and subcommittee seats. Empty until the roster job has run with migration 0015. */
  seats: Map<number, Seat[]>;
  /** Form 4 filing id → the filing's footnotes as clean text (lib/footnotes.ts). Only filings that have any. */
  footnotes: Map<number, string[]>;
  /** SEC Form 144 notices about companies on the site (lib/form144.ts). Empty, with shown false, until the load has reached today. */
  form144: Form144Data;
  /** SEC Schedules 13D and 13G about companies on the site (lib/schedule13.ts). Empty, with shown false, until the load has reached today. */
  schedule13: Schedule13Data;
  /** Form 13F institutional holdings about companies on the site (lib/inst13f.ts). Empty, with shown false, while the load is stale. */
  inst: InstData;
  /** Figures from companies' annual and quarterly reports, by 10-digit CIK (lib/financials.ts). Empty when the table cannot be read. */
  financials: FinancialsData;
  /** Form 8-K reports by 10-digit CIK (lib/events8k.ts). Empty when the table cannot be read. */
  events: EventsData;
  /** Pay Versus Performance figures by 10-digit CIK (lib/execpay.ts). Empty when the table cannot be read. */
  execPay: PayData;
  /** Roll-call votes (lib/votes.ts). Empty when the tables cannot be read or hold nothing. */
  votes: VotesModel;
  /** Independent expenditures (lib/outsidespending.ts). Empty likewise. */
  outside: OutsideData;
  /** Federal grants, loans and direct payments that started in the last 180 days (lib/assistance.ts). Empty when the table cannot be read. */
  assistance: AssistanceData;
  /** Military parts orders: DLA DIBBS awards from nsnexplorer.com's database, last 12 months, per company (lib/dla.ts). Empty without NSN_DATABASE_URL. */
  dla: DlaData;
  /** Contributions lobbyists report on Form LD-203 (lib/lobbygifts.ts). Aggregates and short lists only; never every item. */
  lobbyContrib: LobbyContribData;
  /** Campaign committees linked to members and their itemized receipts (lib/campaign.ts). Empty likewise. */
  campaign: CampaignData;
  /** Employer gifts to members of Congress (lib/employergifts.ts). Empty until every committee has been read for the cycle. */
  employer: EmployerGifts;
  /** Daily prices, actions, facts and earnings dates (lib/prices.ts). Unset while the price switch is off. */
  prices?: PricesData;
}

/** "EVP &amp; CFO" → "EVP & CFO". Titles reached the database with XML escapes intact (migration 0016 repairs the stored rows). */
export function decodeEntities(s: string | null): string | null {
  if (!s || !s.includes("&")) return s;
  const once = (x: string) => x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
  return once(once(s));
}

export const CONGRESS_DEADLINE_DAYS = 45;
export const FORM4_DEADLINE_DAYS = 4; // 2 business days ≈ 4 calendar days, conservative

// ── derived helpers used by pages ────────────────────────────────────────────────────────
export function personPath(p: Person): string | null {
  if (!p.slug) return null;
  return p.isCongress ? `/congress/${p.slug}/` : `/insiders/${p.slug}/`;
}
/** Where a company is shown: its ticker page when it has one (lib/onepage.ts), otherwise /companies/<slug>/. */
export function companyPath(c: Company): string | null { return c.stockPath ?? (c.slug ? `/companies/${c.slug}/` : null); }
/** The ticker a company is shown under: the ticker of its page when it has one (lib/onepage.ts), else its main ticker as stored. */
export function mainTicker(c: Company): string | null { return c.stockPath?.match(/^\/stocks\/([^/]+)\/$/)?.[1].toUpperCase() ?? c.primaryTicker; }
export function securityPath(s: Security): string { return s.pagePath ?? `/stocks/${s.ticker.toLowerCase()}/`; }

export function sum(xs: (number | null | undefined)[]): number { return xs.reduce<number>((a, b) => a + (b ?? 0), 0); }
/** The middle value: one report filed years late cannot move it, as it moves an average. */
export function medianOf(xs: (number | null | undefined)[]): number | null {
  const v = xs.filter((x): x is number => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}
export function avg(xs: (number | null | undefined)[]): number | null {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
export function daysAgo(n: number): string { return new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10); }
export function withinDays(iso: string | null, n: number): boolean { return !!iso && iso.slice(0, 10) >= daysAgo(n); }
export function isLate(t: Txn): boolean {
  if (t.lagDays == null) return false;
  return t.source === "sec_form4" ? t.lagDays > FORM4_DEADLINE_DAYS : t.lagDays > CONGRESS_DEADLINE_DAYS;
}
export function roleLabel(p: Person, companies: Map<number, Company>): string {
  const cr = p.roles.find((r) => r.kind === "congress");
  if (cr) {
    const ch = cr.chamber === "senate" ? "Senator" : "Representative";
    const seat = [cr.state, cr.district ? `District ${cr.district}` : null].filter(Boolean).join(", ");
    return `${ch}${seat ? ` (${seat})` : ""}${cr.party ? `, ${cr.party}` : ""}`;
  }
  const ir = p.roles.find((r) => r.kind === "insider");
  if (ir) {
    const co = ir.companyId != null ? companies.get(ir.companyId)?.name : null;
    const title = ir.officerTitle ?? (ir.isDirector ? "Director" : "Insider");
    return `${title}${co ? ` at ${co}` : ""}`;
  }
  return "Filer";
}
export function sideLabel(t: Txn): string {
  if (t.filedSide && t.cls?.excl) {
    switch (t.cls.excl) {
      case "option_exercise": return "Option exercise";
      case "exercise_sale": return "Option exercise sale";
      case "espp": return "Employee plan purchase";
      case "drip": return "Dividend reinvestment";
      case "company_plan": return "Company plan purchase";
    }
  }
  switch (t.side) { case "buy": return "Buy"; case "sell": return "Sell"; case "option": return "Option / conversion"; case "exchange": return "Exchange"; }
  if (t.source === "sec_form4" && t.code === "F") return "Withheld for tax";
  if (t.source === "sec_form4" && t.code === "D") return "Returned to company";
  return "Other";
}
/** Human label for a PTR asset class when the row has no ticker (e.g. municipal bonds, LP interests). */
export function assetLabel(assetType: string | null | undefined): string {
  switch (assetType) {
    case "stock": return "stock (no ticker)"; case "etf": return "ETF"; case "bond": return "bond";
    case "fund": return "fund"; case "hedge_fund": return "hedge fund"; case "private_equity": return "private equity";
    case "option": return "option"; case "crypto": return "crypto"; case "real_property": return "real property";
    case "bank_account": return "bank account"; case "other": return "other asset";
    default: return assetType ? assetType.replace(/_/g, " ") : "no ticker";
  }
}
export function amountLabel(t: Txn): string {
  if (t.value != null && t.shares != null && t.price != null && t.price > 0) return money(t.value);
  if (t.amountLow != null || t.amountHigh != null) {
    // A few House reports state one exact figure in place of a range (stored as low = high).
    if (t.amountLow != null && t.amountHigh != null) return t.amountLow === t.amountHigh ? money(t.amountLow) : `${money(t.amountLow)}–${money(t.amountHigh)}`;
    if (t.amountHigh != null) return `up to ${money(t.amountHigh)}`;
    return `over ${money(t.amountLow!)}`;
  }
  return "—";
}
/** " worth $1.2M" after a count, and nothing after a count of zero. */
export const worth = (ts: readonly { value: number | null }[]): string => (ts.length ? ` worth ${money(ts.reduce((a, t) => a + (t.value ?? 0), 0))}` : "");
export function money(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (opts.compact !== false) {
    if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (Math.abs(n) >= 1e4) return `$${Math.round(n / 1e3)}K`;
  }
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
export function num(n: number | null | undefined): string { return n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 }); }
export function plural(n: number, one: string, many = `${one}s`): string { return `${num(n)} ${n === 1 ? one : many}`; }

/** Tracked Form 4 rows followed by market-scope rows (the feed's insider universe). */
export function allFormFourTxns(m: Pick<Flagship, "txns" | "market">): Txn[] {
  const out: Txn[] = [];
  for (const t of m.txns) if (t.source === "sec_form4") out.push(t);
  for (const t of m.market.txns) out.push(t);
  return out;
}

export type EntityKind = "congress" | "insider" | "stock" | "company";
/** The one place an entity address is built (same pattern for tracked and market entities). */
export function entityPath(kind: EntityKind, e: { slug?: string | null; ticker?: string }): string | null {
  if (kind === "stock") return e.ticker ? `/stocks/${e.ticker.toLowerCase()}/` : null;
  if (!e.slug) return null;
  return `/${kind === "congress" ? "congress" : kind === "insider" ? "insiders" : "companies"}/${e.slug}/`;
}

/**
 * Puts a person's congressional roles in the order the pages read them: the seat held today first.
 * Every page takes the FIRST congress role (`roles.find((r) => r.kind === "congress")`), so a member
 * who moved from the House to the Senate must have the Senate role first, or the page shows the
 * House seat and "Left office". Order: a role still open on `today` (no end date, or one not yet
 * passed) before an ended one; then the later end date; then the later start date. Other roles
 * keep their places.
 */
export function orderRoles(roles: Role[], today: string): Role[] {
  const idx: number[] = [];
  roles.forEach((r, i) => { if (r.kind === "congress") idx.push(i); });
  if (idx.length < 2) return roles;
  const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");
  const open = (r: Role) => !r.validTo || day(r.validTo) >= today;
  const sorted = idx.map((i) => roles[i]!).map((r, n) => ({ r, n })).sort((a, b) => {
    const ao = open(a.r), bo = open(b.r);
    if (ao !== bo) return ao ? -1 : 1;
    const ae = day(a.r.validTo), be = day(b.r.validTo);
    if (ae !== be) return ae > be ? -1 : 1;
    const as = day(a.r.validFrom), bs = day(b.r.validFrom);
    if (as !== bs) return as > bs ? -1 : 1;
    return a.n - b.n;
  }).map((x) => x.r);
  const out = roles.slice();
  idx.forEach((i, n) => { out[i] = sorted[n]!; });
  return out;
}
