// Strategy tester (/strategy-tester/): the switch, the rules a visitor can set, and the shape of
// the data files. The method itself is shared/src/backtest.ts. Pure (the browser bundle imports it).
//
// OFF for the public. With the switch off there is no page, no data file, no link and no mention.
// Before TESTER_LIVE becomes true: prices must be live (lib/prices.ts) with history far enough
// back, SPY loaded, the older filings loaded, /methodology/#returns written, and the owner must
// have confirmed SPY as the comparison and reviewed the results. Then add the menu, sitemap and
// page links and drop `noindex`.
import {
  BENCHMARK_LABEL, DEFAULT_COST_PCT, DEFAULT_HOLD, HOLD_PERIODS, MAX_COST_PCT, SIGNAL_KINDS,
  type Candidate, type Hold, type Outcome, type SignalKind, type Trade,
} from "@stm/shared";
import { PRICES_ENABLED } from "./prices";
import { toCsv, type Column } from "./csv";
import {
  SS_BUYER_STEPS, SS_CHAMBERS, SS_PARTIES, SS_ROLES, SS_ROLE_MIN_POINTS, SS_STAKE_STEPS, SS_USD_STEPS, type RoleStep,
} from "./stockscreen";

const TESTER_LIVE = false;
/** A local build with PUBLIC_TESTER_PREVIEW=1 (and PUBLIC_PRICES_PREVIEW=1) builds the page against test data. No workflow sets either. */
export const TESTER_ENABLED: boolean = (TESTER_LIVE || import.meta.env?.PUBLIC_TESTER_PREVIEW === "1") && PRICES_ENABLED;

export const TESTER_PATH = "/strategy-tester/";
export const TESTER_INDEX_PATH = "/data/tester-index.json";
export const testerYearPath = (year: number) => `/data/tester-${year}.json`;
/** A year file over this fails the build (the host refuses much larger assets). */
export const TESTER_MAX_FILE_BYTES = 15 * 1024 * 1024;
/** Trades drawn per page of the list; the CSV has them all. */
export const TESTER_PER_PAGE = 100;
export const HYPOTHETICAL = "Hypothetical past results. Not a prediction.";
export const NOT_ADVICE = "Not investment advice.";

export const SIGNAL_LABEL: Record<SignalKind, string> = {
  insider_buy: "An insider bought", cluster: "Cluster buy (3 or more insiders)", large_buy: "Large insider buy",
  both_bought: "Insiders and Congress both bought", congress_buy: "A member of Congress bought",
};
export type RuleKey = "role" | "n" | "usd" | "stake" | "sector" | "party" | "chamber";
/** The screener rules that mean something for each kind of signal. */
export const FILTERS_FOR: Record<SignalKind, readonly RuleKey[]> = {
  insider_buy: ["role", "n", "usd", "stake", "sector"],
  cluster: ["role", "n", "usd", "stake", "sector"],
  large_buy: ["role", "usd", "stake", "sector"],
  both_bought: ["role", "n", "usd", "stake", "sector", "party", "chamber"],
  congress_buy: ["sector", "party", "chamber"],
};

// ── the rules and the address ─────────────────────────────────────────────────────────────
export interface TestRules {
  sig: SignalKind; hold: Hold; cost: number; from: string; to: string;
  role: "" | RoleStep; n: number; usd: number; stake: "" | (typeof SS_STAKE_STEPS)[number];
  sector: string; party: "" | (typeof SS_PARTIES)[number]; chamber: "" | (typeof SS_CHAMBERS)[number];
}
export const DEFAULT_RULES: TestRules = { sig: "cluster", hold: DEFAULT_HOLD, cost: DEFAULT_COST_PCT, from: "", to: "", role: "", n: 0, usd: 0, stake: "", sector: "", party: "", chamber: "" };
export const TESTER_KEYS = ["sig", "hold", "cost", "from", "to", "role", "n", "usd", "stake", "sector", "party", "chamber"] as const;

const oneOf = <T extends string | number>(list: readonly T[], v: string | null): T | undefined => list.find((x) => String(x) === v);
const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
export function clampCost(v: number): number {
  return Number.isFinite(v) ? Math.min(MAX_COST_PCT, Math.max(0, v)) : DEFAULT_COST_PCT;
}
/** "#sig=cluster&hold=60" → rules. Unknown keys and values are ignored. */
export function parseRules(hash: string): TestRules {
  const p = new URLSearchParams(hash.replace(/^#/, "")), d = DEFAULT_RULES, cost = p.get("cost");
  return {
    sig: oneOf(SIGNAL_KINDS, p.get("sig")) ?? d.sig, hold: oneOf(HOLD_PERIODS, p.get("hold")) ?? d.hold,
    cost: cost == null || cost.trim() === "" ? d.cost : clampCost(Number(cost)), from: day(p.get("from")), to: day(p.get("to")),
    role: oneOf(SS_ROLES, p.get("role")) ?? "", n: oneOf(SS_BUYER_STEPS, p.get("n")) ?? 0, usd: oneOf(SS_USD_STEPS, p.get("usd")) ?? 0,
    stake: oneOf(SS_STAKE_STEPS, p.get("stake")) ?? "", sector: (p.get("sector") ?? "").slice(0, 80),
    party: oneOf(SS_PARTIES, p.get("party")) ?? "", chamber: oneOf(SS_CHAMBERS, p.get("chamber")) ?? "",
  };
}
export function rulesHash(r: TestRules): string {
  const p = new URLSearchParams();
  for (const k of TESTER_KEYS) {
    if (r[k] === DEFAULT_RULES[k]) continue;
    if ((k === "role" || k === "n" || k === "usd" || k === "stake" || k === "sector" || k === "party" || k === "chamber") && !FILTERS_FOR[r.sig].includes(k)) continue;
    p.set(k, String(r[k]));
  }
  return p.toString();
}

// ── the data files ────────────────────────────────────────────────────────────────────────
/** 0: no price; 1: not finished; else [exit day, exit price, factor, comparison factor, flags (1 ended, 2 delisted, 4 dividend), split]. */
export type PackedOutcome = 0 | 1 | [string, number, number, number, number, number];
/** [signal index, security index, public at, entry day, entry price or -1, 5-day, 20-day, 60-day, buyers, dollars or -1, role points, stake (-1 unknown, -2 new), "D:house,R:senate"] */
export type PackedSignal = [number, number, string, string, number, PackedOutcome, PackedOutcome, PackedOutcome, number, number, number, number, string];
/** secs: [security key, ticker, sector slug] */
export interface YearFile { year: number; secs: [string, string, string][]; rows: PackedSignal[] }
export interface TesterIndex {
  built: string;
  years: number[];
  sectors: { slug: string; name: string }[];
  /** The newest day of the comparison series: how far the price data go ("" without prices). */
  priceEnd: string;
  credit: string;
  benchmark: string;
  signals: number;
}

const passes = (r: PackedSignal, sector: string, f: TestRules): boolean => {
  const use = FILTERS_FOR[f.sig], has = (k: RuleKey) => use.includes(k);
  const [, , , entry, , , , , buyers, usd, role, stake, members] = r;
  if (f.from && entry < f.from) return false;
  if (f.to && entry > f.to) return false;
  if (has("role") && f.role && role < SS_ROLE_MIN_POINTS[f.role]) return false;
  if (has("n") && f.n > 0 && buyers < f.n) return false;
  if (has("usd") && f.usd > 0 && usd < f.usd) return false;
  if (has("stake") && f.stake && !(f.stake === "new" ? stake === -2 : stake === -2 || stake >= Number(f.stake))) return false;
  if (has("sector") && f.sector && sector !== f.sector) return false;
  const party = has("party") ? f.party : "", chamber = has("chamber") ? f.chamber : "";
  // One member must satisfy both, as in the stock screener.
  if ((party || chamber) && !members.split(",").some((m) => { const [pa, ch] = m.split(":"); return (!party || pa === party) && (!chamber || ch === chamber); })) return false;
  return true;
};

/** The signals of the loaded year files that meet the rules, ready for runTrades. */
export function candidatesFrom(files: readonly YearFile[], f: TestRules): Candidate[] {
  const kind = SIGNAL_KINDS.indexOf(f.sig), slot = 5 + HOLD_PERIODS.indexOf(f.hold);
  const out: Candidate[] = [];
  for (const file of files) for (const r of file.rows) {
    if (r[0] !== kind) continue;
    const [securityKey, ticker, sector] = file.secs[r[1]]!;
    if (!passes(r, sector, f)) continue;
    const o = r[slot] as PackedOutcome;
    const outcome: Outcome = o === 0 ? { status: "no_price" } : o === 1 ? { status: "unfinished" } : { status: "ok", trade: {
      entryDay: r[3], entryPrice: r[4], exitDay: o[0], exitPrice: o[1], factor: o[2], benchFactor: o[3],
      end: o[4] & 2 ? "delisted" : o[4] & 1 ? "ended" : "", dividend: (o[4] & 4) !== 0, split: o[5] } };
    out.push({ key: `${securityKey}|${r[2]}`, kind: f.sig, securityKey, ticker, publicAt: r[2], entryDay: r[3], outcome });
  }
  return out;
}

// ── words and the download ────────────────────────────────────────────────────────────────
export function tradeNotes(t: Pick<Trade, "end" | "split" | "dividend">): string {
  return [t.end === "delisted" ? "delisted" : t.end === "ended" ? "price history ended" : "",
    t.split !== 1 ? `split ${+t.split.toFixed(4)} for 1 while held` : "", t.dividend ? "includes a dividend" : ""].filter(Boolean).join("; ");
}
export const pct = (v: number | null, signed = true) => (v == null ? "—" : `${signed && v > 0 ? "+" : ""}${v.toFixed(2)}%`);
/** Returns are written as numbers, so a loss is not read as a formula and prefixed. */
const two = (v: number) => Math.round(v * 100) / 100;
export function tradesCsv(trades: readonly Trade[]): string {
  const col = (key: string, about: string, get: Column<Trade>["get"]): Column<Trade> => ({ key, about, get });
  const cols: Column<Trade>[] = [
    col("ticker", "Stock ticker", (t) => t.ticker), col("signal", "Kind of signal", (t) => SIGNAL_LABEL[t.kind]), col("public_at", "When the filing became public", (t) => t.publicAt),
    col("entry_day", "Day bought", (t) => t.entryDay), col("entry_price_open", "Opening price that day, as traded", (t) => t.entryPrice),
    col("exit_day", "Day sold", (t) => t.exitDay), col("exit_price_close", "Closing price that day, as traded", (t) => t.exitPrice),
    col("return_pct_after_costs", "Total return after costs, percent", (t) => two(t.ret)), col("comparison_return_pct", "Comparison over the same days, percent", (t) => two(t.bench)),
    col("comparison", "What the comparison is", () => BENCHMARK_LABEL), col("notes", "Delisting, splits, dividends", (t) => tradeNotes(t)), col("about", "Read this", () => `${HYPOTHETICAL} ${NOT_ADVICE}`),
  ];
  return toCsv(cols, [...trades]);
}
