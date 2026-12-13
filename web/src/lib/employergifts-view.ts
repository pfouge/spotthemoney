// Employer gifts to Congress: the shapes the page, the data file and the browser script share, and
// the small pure helpers the browser script needs. No database, no node-only import: the script
// bundles this file. The rules (credit, employer key, matching, counting) are in lib/employergifts.ts.
import { usdFull } from "./outsidespending";

export const EG_PATH = "/employer-gifts/";
export const EG_DATA = "/data/employer-gifts.json";
export const CHART_ROWS = 20;
export const TABLE_ROWS = 100;
export const CSV_GROUPS = 500;
export const COMPANY_MEMBERS = 10;
export const MEMBER_GROUPS = 10;
export const PRINTED_DETAILS = 3;

export type Pool = "site" | "all";
export const POOLS: readonly Pool[] = ["site", "all"];
export const POOL_LABEL: Record<Pool, string> = { site: "Companies on this site", all: "All employers" };
export type Bucket = "D" | "R" | "O";
export const BUCKET_LABEL: Record<Bucket, string> = { D: "Democrats", R: "Republicans", O: "Others" };
/** Chart classes by party bucket: the series colours, never the buy and sell pair. */
export const BUCKET_CLASS: Record<Bucket, { cls: string; on: string }> = { D: { cls: "v-c1", on: "v-on" }, R: { cls: "v-c2", on: "v-on" }, O: { cls: "v-c4", on: "v-on" } };

export interface MemberRow {
  personId: number; name: string; path: string | null; bioguide: string | null;
  bucket: Bucket; party: string | null; rosterParty: string | null; chamber: "house" | "senate" | null; state: string | null;
  cents: number; contributions: number;
  /** The committees the money went through, in a fixed order: "campaign committee", "leadership PAC", "joint fundraising committee". */
  via: string[];
}
export interface Group {
  key: string; label: string;
  company: { id: number; name: string; path: string; ticker: string | null } | null;
  cents: number; contributions: number;
  /** Members credited; rows hold them when the group is kept in full (a top group or a matched one), else []. */
  memberCount: number;
  demCents: number; repCents: number; otherCents: number;
  members: MemberRow[];
}
export interface PoolStats { groups: number; cents: number; contributions: number; members: number }

// ── the data file ────────────────────────────────────────────────────────────────────────
/** [name, page path or "", party word (Democrat, Republican, Independent ...), chamber (h, s or ""), state, dollars, contributions, via]. */
export type PackedMember = [string, string, string, string, string, number, number, string];
export interface PackedGroup {
  key: string; label: string; company: { name: string; path: string } | null;
  total: number; contributions: number; members: number; dem: number; rep: number; other: number;
  rows: PackedMember[];
}
export interface PackedCycle { stats: Record<Pool, { groups: number; total: number; contributions: number; members: number }>; site: PackedGroup[]; all: PackedGroup[]; extra: PackedGroup[] }
export interface DataFile { built: string; defaultCycle: number; cycles: number[]; data: Record<string, PackedCycle> }

export const dollars = (cents: number): number => Math.round(cents) / 100;
export const money = (cents: number): string => usdFull(dollars(cents));
export const shareText = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");
export const shareValue = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

export function packMember(m: MemberRow): PackedMember {
  return [m.name, m.path ?? "", m.party ?? "—", m.chamber === "house" ? "h" : m.chamber === "senate" ? "s" : "", m.state ?? "", dollars(m.cents), m.contributions, m.via.join(", ")];
}
export function packGroup(g: Group): PackedGroup {
  return {
    key: g.key, label: g.label, company: g.company ? { name: g.company.name, path: g.company.path } : null,
    total: dollars(g.cents), contributions: g.contributions, members: g.memberCount, dem: dollars(g.demCents), rep: dollars(g.repCents), other: dollars(g.otherCents),
    rows: g.members.map(packMember),
  };
}

// ── the address ──────────────────────────────────────────────────────────────────────────
export interface View { pool: Pool; cycle: number | null; co: string | null }
const KEYS = ["pool", "co", "cycle"];
/** True when a hash is a view (carries one of the page's keys), not a jump link. */
export function isViewHash(hash: string): boolean {
  if (!hash.includes("=")) return false;
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  return KEYS.some((k) => p.has(k));
}
export function parseHash(hash: string, cycles: readonly number[]): View {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const pool = p.get("pool") === "all" ? "all" : "site";
  const c = Number(p.get("cycle"));
  const cycle = cycles.includes(c) ? c : null;
  const co = (p.get("co") ?? "").trim();
  return { pool, cycle, co: co && co.length <= 200 ? co : null };
}
export function toHash(v: View, defaultCycle: number | null): string {
  const p: string[] = [];
  if (v.co) p.push(`co=${encodeURIComponent(v.co)}`);
  if (v.pool !== "site") p.push(`pool=${v.pool}`);
  if (v.cycle != null && v.cycle !== defaultCycle) p.push(`cycle=${v.cycle}`);
  return p.length ? `#${p.join("&")}` : "";
}
/** The address of one group's detail. */
export const groupHref = (key: string, pool: Pool = "site"): string => `${EG_PATH}#co=${encodeURIComponent(key)}${pool === "all" ? "&pool=all" : ""}`;

// ── the chart ────────────────────────────────────────────────────────────────────────────
export interface ChartInput { key: string; label: string; total: number; dem: number; rep: number; other: number }
export function chartRowsFor(gs: readonly ChartInput[], usdShort: (n: number) => string, pool: Pool, n = CHART_ROWS) {
  return gs.slice(0, n).map((g) => {
    const segs = ([["D", g.dem], ["R", g.rep], ["O", g.other]] as [Bucket, number][]).filter(([, v]) => v > 0)
      .map(([b, v]) => ({ label: BUCKET_LABEL[b], value: v, valueLabel: usdShort(v), cls: BUCKET_CLASS[b].cls, on: BUCKET_CLASS[b].on }));
    return { label: g.label, short: g.label.length > 24 ? `${g.label.slice(0, 23).trimEnd()}…` : undefined, value: g.total, valueLabel: usdShort(g.total), href: groupHref(g.key, pool), cls: segs[0]?.cls ?? "v-c4", segments: segs.length > 1 ? segs : undefined };
  });
}
export const CHART_LEGEND: [string, string][] = [["v-c1", "Democrats"], ["v-c2", "Republicans"], ["v-c4", "Others"]];

// ── packing a cycle for the page and the data file ───────────────────────────────────────
export function packCycle(r: { site: Group[]; all: Group[]; extra: Group[]; stats: Record<Pool, PoolStats> }): PackedCycle {
  const st = (s: PoolStats) => ({ groups: s.groups, total: dollars(s.cents), contributions: s.contributions, members: s.members });
  return { stats: { site: st(r.stats.site), all: st(r.stats.all) }, site: r.site.map(packGroup), all: r.all.map(packGroup), extra: r.extra.map(packGroup) };
}
/** The pool the page opens on: companies on this site when any group matched one, else every employer. */
export const defaultPool = (c: { site: readonly unknown[] }): Pool => (c.site.length > 0 ? "site" : "all");
/** One group by key, from either pool or the matched groups beyond the top lists. */
export function findGroup(c: PackedCycle, key: string): PackedGroup | null {
  return c.site.find((g) => g.key === key) ?? c.all.find((g) => g.key === key) ?? c.extra.find((g) => g.key === key) ?? null;
}
export const VIA_NOTE = "campaign committee, leadership PAC";
export function groupSentence(g: { label: string; total: number; contributions: number; members: number }, cycle: number): string {
  return `People who list ${g.label} as their employer made ${g.contributions.toLocaleString("en-US")} itemized ${g.contributions === 1 ? "contribution" : "contributions"} worth ${usdFull(g.total)} to the committees of ${g.members.toLocaleString("en-US")} ${g.members === 1 ? "member" : "members"} of Congress in the ${cycle} cycle.`;
}
