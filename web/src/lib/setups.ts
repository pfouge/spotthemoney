// "Setups" and the cluster order: which stocks have a reason worth a look in recent filings, and in
// what order they are listed. Pure (no database, no site model), because the home feed sorts its
// cluster buys with the same strength in the browser. It is an ORDER, never a score shown to anyone:
// no number, grade or rank made here is printed beside a stock. Tests: scripts/setups.test.ts.
// Wording of the rules for readers: methodology #setups and #cluster-order.
import { CLUSTER_MIN_TOTAL, eligible, findClusters, isChosenBuy, longDate, newestDisclosure, reasonsOf, sinceOf, type NRow } from "./notable";
import { CONGRESS_SIGNAL_MAX_DAYS, freshness } from "./senate-freshness";
import type { PriceFactsData } from "./prices";
import { LARGE_BUY_MIN } from "@stm/shared";

/** The four equal parts of the order, each 0 to 1 and capped so one extreme value cannot dominate. */
export const STRENGTH = {
  /** Dollars of real buys, on a log scale: 0 at the floor or less, 1 at the full mark or more. */
  DOLLARS_FLOOR: 100_000, DOLLARS_FULL: 10_000_000,
  /** Different buyers: 1 buyer is 0, this many or more is 1. */
  BUYERS_FULL: 8,
  /** Role points; the part is the average of the highest ROLE_TOP buyers. */
  ROLE_CHIEF: 1, ROLE_OFFICER: 0.7, ROLE_DIRECTOR: 0.4, ROLE_OTHER: 0.2, ROLE_TOP: 3,
  /** Stake increase per buyer is capped at STAKE_CAP_PCT; a dollar-weighted average of STAKE_FULL_PCT or more is 1. */
  STAKE_CAP_PCT: 100, STAKE_FULL_PCT: 50,
};

export const SETUP_WINDOW_DAYS = 30;
export { LARGE_BUY_MIN }; // shared/src/clusterrule.ts: the strategy tester reads it too
export const SETUP_HOME_N = 10;
/** Buyers named on the home page's rows; /setups/ names them all. */
export const SETUP_BUYERS_SHOWN = 4;

/** How much a buyer's holding grew, in percent; "new" when nothing was held before; null when the filings cannot say. */
export type Stake = number | "new" | null;
export interface BuyerFact { n: string; p: string | null; r: string; v: number; s: Stake }

type RoleKind = "CEO" | "CFO" | "President" | "officer" | "director" | "other insider";
export function roleKind(role: string): RoleKind {
  const t = role.trim().toLowerCase();
  if (/chief executive|principal executive|\bceo\b/.test(t)) return "CEO";
  if (/chief financial|principal financial|\bcfo\b/.test(t)) return "CFO";
  if (/\bpresident\b/.test(t.replace(/\bvice[\s-]*president\b/g, ""))) return "President";
  if (t === "director") return "director";
  if (!t || t === "insider" || /^(10\s?%|ten[\s-]percent)( owner)?$/.test(t)) return "other insider";
  return "officer";
}
export function rolePoints(role: string): number {
  const k = roleKind(role);
  return k === "officer" ? STRENGTH.ROLE_OFFICER : k === "director" ? STRENGTH.ROLE_DIRECTOR : k === "other insider" ? STRENGTH.ROLE_OTHER : STRENGTH.ROLE_CHIEF;
}

const ROLE_ORDER: [RoleKind, string][] = [["CEO", "CEOs"], ["CFO", "CFOs"], ["President", "Presidents"], ["officer", "officers"], ["director", "directors"], ["other insider", "other insiders"]];
/** "CEO, CFO, 2 directors". */
export function rolesText(roles: string[]): string {
  const kinds = roles.map(roleKind);
  return ROLE_ORDER.map(([k, many]) => { const n = kinds.filter((x) => x === k).length; return n === 0 ? "" : n === 1 ? k : `${n} ${many}`; }).filter(Boolean).join(", ");
}

/**
 * Shares bought over shares held before, where "before" is what was owned after the last purchase
 * less everything bought. A negative "before" (holdings in several accounts) is unknown, not new.
 */
export function stakeGrowth(rows: Pick<NRow, "txnDate" | "shares" | "ownedAfter">[]): Stake {
  let bought = 0;
  for (const r of rows) { if (!(r.shares != null && r.shares > 0)) return null; bought += r.shares; }
  const lastDay = rows.reduce((m, r) => (r.txnDate! > m ? r.txnDate! : m), "");
  const after = rows.filter((r) => r.txnDate === lastDay && r.ownedAfter != null).reduce<number | null>((m, r) => (m == null || r.ownedAfter! > m ? r.ownedAfter! : m), null);
  if (after == null) return null;
  const before = after - bought;
  if (before < -0.5) return null;
  return before <= 0.5 ? "new" : (bought / before) * 100;
}

const personKey = (r: NRow) => String(r.personId ?? `n:${r.name}`);
/** One fact line per buyer over the given real-buy rows, largest dollars first. */
export function buyerFacts(rows: NRow[]): BuyerFact[] {
  const per = new Map<string, NRow[]>();
  for (const r of rows) { const a = per.get(personKey(r)); if (a) a.push(r); else per.set(personKey(r), [r]); }
  return [...per.values()].map((xs) => ({ n: xs[0]!.name, p: xs[0]!.path, r: xs[0]!.role, v: xs.reduce((s, r) => s + (r.value ?? 0), 0), s: stakeGrowth(xs) }))
    .sort((a, b) => b.v - a.v || a.n.localeCompare(b.n));
}

const unit = (x: number) => Math.min(1, Math.max(0, x));

/** The group's stake increase: the dollar-weighted average of each buyer's capped percentage. A buyer with no holding on file is left out. */
export function groupStake(buyers: Pick<BuyerFact, "v" | "s">[]): Stake {
  const known = buyers.filter((b) => b.s != null);
  const weight = known.reduce((s, b) => s + b.v, 0);
  if (!(weight > 0)) return null;
  if (known.every((b) => b.s === "new")) return "new";
  return known.reduce((s, b) => s + b.v * (b.s === "new" ? STRENGTH.STAKE_CAP_PCT : Math.min(STRENGTH.STAKE_CAP_PCT, b.s as number)), 0) / weight;
}

export interface Parts { dollars: number; buyers: number; roles: number; stake: number }
export function strengthParts(buyers: Pick<BuyerFact, "r" | "v" | "s">[]): Parts {
  const total = buyers.reduce((s, b) => s + b.v, 0);
  const top = buyers.map((b) => rolePoints(b.r)).sort((a, b) => b - a).slice(0, STRENGTH.ROLE_TOP);
  const stake = groupStake(buyers);
  return {
    dollars: total > 0 ? unit(Math.log10(total / STRENGTH.DOLLARS_FLOOR) / Math.log10(STRENGTH.DOLLARS_FULL / STRENGTH.DOLLARS_FLOOR)) : 0,
    buyers: unit((buyers.length - 1) / (STRENGTH.BUYERS_FULL - 1)),
    roles: top.length ? top.reduce((s, x) => s + x, 0) / top.length : 0,
    stake: stake == null ? 0 : unit((stake === "new" ? STRENGTH.STAKE_CAP_PCT : stake) / STRENGTH.STAKE_FULL_PCT),
  };
}
export function strength(buyers: Pick<BuyerFact, "r" | "v" | "s">[]): number {
  const p = strengthParts(buyers);
  return (p.dollars + p.buyers + p.roles + p.stake) / 4;
}

/** "+8%", "new position", or the dash of a data cell with nothing on file. A group average at the cap says "or more". */
export function stakeText(s: Stake, capped = false): string {
  if (s == null) return "—";
  if (s === "new") return "new position";
  if (capped && s >= STRENGTH.STAKE_CAP_PCT - 0.5) return `+${STRENGTH.STAKE_CAP_PCT}% or more`;
  return s < 1 ? "+<1%" : `+${Math.round(s).toLocaleString("en-US")}%`;
}

// ── the setups ────────────────────────────────────────────────────────────────────────────
export type SetupReason = "cluster" | "large" | "congress";
export const SETUP_REASON_LABEL: Record<SetupReason, string> = { cluster: "Cluster buy", large: "Large insider buy", congress: "Insiders and Congress" };

/** A member of Congress who bought the stock: the range as reported, and when it was disclosed. */
export interface SetupMember { n: string; p: string | null; range: string; d: string }
export interface Setup {
  tk: string; tp: string | null; co: string; reasons: SetupReason[];
  /** Dollars of all real buys disclosed in the window, and their buyers, largest first. */
  v: number; buyers: BuyerFact[]; members: SetupMember[];
  /** Newest disclosure date among those buys and members' reports. */
  filed: string;
  /** The newest of the insiders' filings. */
  form4: string | null;
  /**
   * Price facts (average price paid, latest close, change since filing, market cap, average volume,
   * next earnings date), filled by lib/setups-build.ts. Null while the price switch is off
   * (lib/prices.ts): nothing is rendered for it, not even a dash.
   */
  px: PriceFactsData | null;
}
export interface Setups { newest: string; since: string; list: Setup[] }

/** Every setup of the window, one per company, in the order of `strength`, then newest filing, then larger total. */
export function buildSetups(rows: NRow[], builtDay: string): Setups {
  const newest = newestDisclosure(rows, builtDay) ?? builtDay;
  const since = sinceOf(newest, SETUP_WINDOW_DAYS);
  const live = rows.filter((r) => eligible(r) && r.disclosedAt! <= newest);
  const clustered = new Set<string>();
  const coOf = new Map(live.map((r) => [r.id, r.companyKey]));
  for (const c of findClusters(live)) if (c.d >= since && c.v >= CLUSTER_MIN_TOTAL) clustered.add(coOf.get(c.ids[0]!)!);

  const buys = new Map<string, NRow[]>(); const cong = new Map<string, NRow[]>();
  for (const r of live) {
    if (r.disclosedAt! < since) continue;
    const into = isChosenBuy(r) ? buys : r.side === "buy" && reasonsOf(r).includes("congress") ? cong : null;
    if (!into) continue;
    const a = into.get(r.companyKey); if (a) a.push(r); else into.set(r.companyKey, [r]);
  }
  const list: (Setup & { st: number })[] = [];
  for (const [co, xs] of buys) {
    const buyers = buyerFacts(xs);
    const members = [...(cong.get(co) ?? [])].sort((a, b) => b.disclosedAt!.localeCompare(a.disclosedAt!) || a.name.localeCompare(b.name));
    const reasons: SetupReason[] = [];
    if (clustered.has(co)) reasons.push("cluster");
    if (buyers.some((b) => b.v >= LARGE_BUY_MIN)) reasons.push("large");
    if (members.length) reasons.push("congress");
    if (!reasons.length) continue;
    const lead = [...xs].sort((a, b) => b.disclosedAt!.localeCompare(a.disclosedAt!) || (b.value ?? 0) - (a.value ?? 0) || b.id - a.id)[0]!;
    list.push({
      tk: lead.ticker!, tp: lead.stockPath, co: lead.company, reasons, buyers, v: buyers.reduce((s, b) => s + b.v, 0),
      members: members.map((r) => ({ n: r.name, p: r.path, range: r.valueLabel, d: r.disclosedAt! })),
      filed: members[0] && members[0].disclosedAt! > lead.disclosedAt! ? members[0].disclosedAt! : lead.disclosedAt!,
      form4: lead.srcUrl, px: null, st: strength(buyers),
    });
  }
  list.sort((a, b) => b.st - a.st || b.filed.localeCompare(a.filed) || b.v - a.v || a.tk.localeCompare(b.tk));
  return { newest, since, list: list.map(({ st: _order, ...s }) => s) };
}

// ── how far each chamber's reports go ─────────────────────────────────────────────────────
export const SENATE_BEHIND_NOTE = "(Senate data is updated by hand and is behind.)";
/** "House reports through …. Senate reports through …." with the note when the Senate date is more than CONGRESS_SIGNAL_MAX_DAYS old. */
export function chamberLine(house: string | null, senate: string | null, today: string): string {
  const parts: string[] = [];
  if (house) parts.push(`House reports through ${longDate(house)}.`);
  if (senate) {
    parts.push(`Senate reports through ${longDate(senate)}.`);
    if ((freshness(senate, today, CONGRESS_SIGNAL_MAX_DAYS).ageDays ?? 0) > CONGRESS_SIGNAL_MAX_DAYS) parts.push(SENATE_BEHIND_NOTE);
  }
  return parts.join(" ");
}
