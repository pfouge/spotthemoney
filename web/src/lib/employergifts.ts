// Employer gifts to Congress: the pure rules. The database read is lib/employergifts-build.ts; the
// shapes the page and its browser script share are in lib/employergifts-view.ts.
//
// What the numbers are: the FEC publishes, for each committee and election cycle, the sums of
// ITEMIZED individual contributions (over $200 from one donor in the cycle) grouped by the employer
// the donor wrote on the form. This file adds those sums for the committees credited to each member
// of Congress and groups them by employer. "People who list X as their employer" is what a group is:
// it is not X, and a company's own PAC is not in it. Totals are a floor (unitemized money is not in
// the FEC's lists). Nothing here says why anyone gave or what a gift did.
//
// THE CREDIT RULE is two constants below. Flip CREDIT_SINGLE_MEMBER_JFC and nothing else changes;
// the methodology and the guide read their wording from creditWording().
import { normalizeOrgName } from "@stm/shared";
import nonEmployer from "./employer-nonemployer.json";
import aliasFile from "./employer-aliases.json";
import blockedFile from "./employer-blocked.json";
import { partyName } from "./profile";
import type { Bucket, Group, MemberRow, PoolStats } from "./employergifts-view";
import { CSV_GROUPS, TABLE_ROWS } from "./employergifts-view";

// ── the credit rule ──────────────────────────────────────────────────────────────────────
/** Committee roles whose money is credited to the member they belong to. */
export const CREDIT_ROLES: readonly string[] = ["principal", "leadership"];
/** When true, a joint fundraising committee that lists exactly one member of Congress is credited to that member too. A JFC with more than one member is never credited. */
// Kept false, and not offered as the shown wording (lead decision, checked on live FEC data for JON OSSOFF FOR
// SENATE, cycle 2026): a joint fundraising committee's money reaches a member's campaign as 15J memo entries, one
// per donor, and the FEC's employer totals for the campaign include them (the five GOOGLE spellings add to 330
// contributions, equal to the 330 itemized rows with the 15J memo rows). Crediting the committee's own totals as
// well would count those gifts twice. JFC totals stay stored and are credited to no member.
export const CREDIT_SINGLE_MEMBER_JFC = false;

export interface MemberCommittee { committeeId: string; personId: number; role: string; membersInJfc: number | null }
export const VIA_LABEL: Record<string, string> = { principal: "campaign committee", leadership: "leadership PAC", jfc: "joint fundraising committee" };
const VIA_ORDER = ["principal", "leadership", "jfc"];

/** True when the committee row's money is credited to its member. */
export function isCredited(r: MemberCommittee): boolean {
  if (CREDIT_ROLES.includes(r.role)) return true;
  return CREDIT_SINGLE_MEMBER_JFC && r.role === "jfc" && r.membersInJfc === 1;
}
/** The wording of the credit rule, for the page, the methodology and the guide: two forms, by the constant. */
export function creditWording(single = CREDIT_SINGLE_MEMBER_JFC): { short: string; long: string; via: string; to: (name: string) => string } {
  return single
    ? {
      short: "through each member's own campaign committee, any leadership PAC the member sponsors, and a joint fundraising committee that lists only that one member of Congress",
      long: "An amount is credited to a member when it reached the member's own campaign committee, a leadership PAC the member sponsors, or a joint fundraising committee that lists that member as its only member of Congress. A joint fundraising committee that lists two or more members is credited to none of them, because the money is shared.",
      via: "campaign committees, leadership PACs and single-member joint fundraising committees",
      to: (name) => `to ${name}'s campaign committee, any leadership PAC the member sponsors and any joint fundraising committee that lists only the member`,
    }
    : {
      short: "through each member's own campaign committee and any leadership PAC the member sponsors",
      long: "An amount is credited to a member when it reached the member's own campaign committee or a leadership PAC the member sponsors. Joint fundraising committees are not counted at all: when one passes money to a member's campaign, the campaign itemizes each donor's share as a memo entry (type 15J) and the FEC's employer totals for the campaign include those entries, so the member's campaign figure already holds its share, and adding the joint committee's own totals would count the same gifts twice.",
      via: "campaign committees and leadership PACs",
      to: (name) => `to ${name}'s campaign committee and any leadership PAC the member sponsors`,
    };
}

export interface Credit { personId: number; role: string }
/**
 * The committees credited, each to exactly one member. A committee that the rule would credit to two
 * or more members is credited to none (counted in `shared`), so a dollar is never counted twice.
 * `ids` holds every committee the rule credits, including those shared ones: the gate reads them all.
 */
export function creditedCommittees(rows: readonly MemberCommittee[]): { credit: Map<string, Credit>; ids: string[]; shared: number } {
  const by = new Map<string, Credit[]>();
  for (const r of rows) if (isCredited(r)) { const l = by.get(r.committeeId) ?? []; l.push({ personId: r.personId, role: r.role }); by.set(r.committeeId, l); }
  const credit = new Map<string, Credit>();
  let shared = 0;
  for (const [id, l] of by) {
    const people = new Set(l.map((x) => x.personId));
    if (people.size === 1) credit.set(id, l.sort((a, b) => VIA_ORDER.indexOf(a.role) - VIA_ORDER.indexOf(b.role))[0]); else shared++;
  }
  return { credit, ids: [...by.keys()].sort(), shared };
}

// ── the gate ─────────────────────────────────────────────────────────────────────────────
/** fullRead: the committee was read in full at least once (migration 0045); a later read stopped halfway keeps it. */
export interface Checked { committeeId: string; cycle: number; status: string; fullRead?: boolean }
export const READ_STATUSES: readonly string[] = ["complete", "capped", "empty"];
export interface Gate { cycle: number; committees: number; read: number; capped: number; ok: boolean }
/** Shown only when every credited committee has been read in full for the cycle: its last read ended complete, capped or
 *  empty, or an earlier one did (fullRead) and the last was a re-read stopped on the time budget. */
export function gateFor(ids: readonly string[], checked: readonly Checked[], cycle: number): Gate {
  const st = new Map<string, Checked>();
  for (const c of checked) if (c.cycle === cycle) st.set(c.committeeId, c);
  let read = 0, capped = 0;
  for (const id of ids) {
    const c = st.get(id);
    if (c && (READ_STATUSES.includes(c.status) || c.fullRead)) { read++; if (c.status === "capped") capped++; }
  }
  return { cycle, committees: ids.length, read, capped, ok: ids.length > 0 && read === ids.length };
}

// ── the employer key ─────────────────────────────────────────────────────────────────────
// "AND" is here for "JPMorgan Chase & Co": the company word goes, and the "and" it leaves behind goes with it.
const TRAILING = new Set(["PBC", "LP", "LLP", "PC", "NA", "USA", "AND"]);
/**
 * One spelling-proof key for an employer string: "ANTHROPIC PBC" and "Anthropic" are one key, "GOOGLE, LLC"
 * and "GOOGLE" too. normalizeOrgName (the site's one name rule), then "&" becomes AND, "/" and "-" and other
 * punctuation become spaces, and trailing PBC, LP, LLP, PC, NA, USA and AND tokens go. No fuzzy matching.
 */
export function employerKey(s: string | null | undefined): string {
  const t = String(s ?? "").toUpperCase().replace(/&/g, " AND ").replace(/[!-/:-@[-`{-~]/g, " ");
  const toks = normalizeOrgName(t).split(" ").filter(Boolean);
  while (toks.length > 1 && TRAILING.has(toks[toks.length - 1])) toks.pop();
  return toks.join(" ");
}

const NON_KEYS = new Set<string>(nonEmployer.keys);
const NON_PREFIXES: string[] = nonEmployer.prefixes;
/** True when the key names no employer (retired, not employed, none): such a group enters no ranking. */
export const isNonEmployerKey = (key: string): boolean => key === "" || NON_KEYS.has(key) || NON_PREFIXES.some((p) => key.startsWith(p));
/** The caveat every place that prints these figures carries. */
export const EG_CAVEAT = "Amounts are itemized individual contributions only (over $200 from one donor in the cycle), so every total is a floor. The employer is what each donor wrote, matched to companies by name. A company's own PAC is not included, and nothing here says why anyone gave or what a gift did.";
export const NON_EMPLOYER_NOTE = "no employer given, or retired, not employed or self-employed";
export const EMPLOYER_ALIASES: Readonly<Record<string, string>> = aliasFile.aliases;
export const BLOCKED_KEYS: readonly string[] = blockedFile.keys;

// ── matching an employer key to a company page ───────────────────────────────────────────
export interface PageCompany { id: number; name: string; path: string; ticker: string | null }
export interface Matcher {
  match(key: string): PageCompany | null;
  resolved: { key: string; ticker: string; companyId: number }[];
  dropped: { key: string; ticker: string }[];
}
/**
 * (a) the checked alias list: key to ticker, resolved through the company whose page shows that ticker;
 * (b) otherwise a key equal to the key of exactly one page company's name. Nothing else. A blocked key
 * never matches. An alias whose ticker has no company page is dropped (and listed).
 */
export function buildMatcher(o: { aliases: Readonly<Record<string, string>>; blocked: readonly string[]; companies: readonly PageCompany[]; byTicker: (ticker: string) => PageCompany | null }): Matcher {
  const blocked = new Set(o.blocked);
  const names = new Map<string, PageCompany[]>();
  for (const c of o.companies) { const k = employerKey(c.name); if (!k) continue; const l = names.get(k) ?? []; l.push(c); names.set(k, l); }
  const alias = new Map<string, PageCompany>();
  const resolved: Matcher["resolved"] = [], dropped: Matcher["dropped"] = [];
  for (const [key, ticker] of Object.entries(o.aliases).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const c = blocked.has(key) ? null : o.byTicker(ticker);
    if (c) { alias.set(key, c); resolved.push({ key, ticker, companyId: c.id }); } else dropped.push({ key, ticker });
  }
  return {
    match: (key) => {
      if (blocked.has(key)) return null;
      const a = alias.get(key); if (a) return a;
      const l = names.get(key);
      return l && l.length === 1 ? l[0] : null;
    },
    resolved, dropped,
  };
}

// ── counting ─────────────────────────────────────────────────────────────────────────────
export interface RawTotal { committeeId: string; employer: string; total: number | null; count: number | null }
export interface MemberInfo { personId: number; name: string; path: string | null; bioguide: string | null; party: string | null; chamber: "house" | "senate" | null; state: string | null }
export const bucketOf = (party: string | null | undefined): Bucket => { const p = partyName(party); return p === "Democrat" ? "D" : p === "Republican" ? "R" : "O"; };
const cents = (x: number | null | undefined): number => (x == null || !Number.isFinite(Number(x)) ? 0 : Math.round(Number(x) * 100));

interface Acc { spell: Map<string, number>; by: Map<number, { cents: number; count: number; roles: Set<string> }> }
/** Adds raw rows one at a time (the loader streams them) in whole cents, so a sum never depends on row order. */
export class GiftAggregator {
  groups = new Map<string, Acc>();
  nonEmployerCents = 0;
  nonEmployerByPerson = new Map<number, number>();
  rows = 0;
  constructor(private credit: ReadonlyMap<string, Credit>) {}
  add(r: RawTotal): void {
    const c = this.credit.get(r.committeeId);
    if (!c) return;
    this.rows++;
    const key = employerKey(r.employer), amt = cents(r.total), n = Math.max(0, Math.trunc(Number(r.count ?? 0)) || 0);
    if (isNonEmployerKey(key)) {
      this.nonEmployerCents += amt;
      this.nonEmployerByPerson.set(c.personId, (this.nonEmployerByPerson.get(c.personId) ?? 0) + amt);
      return;
    }
    let g = this.groups.get(key);
    if (!g) { g = { spell: new Map(), by: new Map() }; this.groups.set(key, g); }
    const s = String(r.employer ?? "").replace(/\s+/g, " ").trim();
    g.spell.set(s, (g.spell.get(s) ?? 0) + Math.max(1, n));
    const m = g.by.get(c.personId) ?? { cents: 0, count: 0, roles: new Set<string>() };
    m.cents += amt; m.count += n; m.roles.add(c.role);
    g.by.set(c.personId, m);
  }
}

/** The spelling most contributions used; ties go to the first in alphabetical order. */
export function mostUsedSpelling(spell: ReadonlyMap<string, number>): string {
  let best = "", bn = -1;
  for (const [s, n] of spell) if (n > bn || (n === bn && s < best)) { best = s; bn = n; }
  return best;
}

export interface CycleResult {
  cycle: number;
  site: Group[]; all: Group[]; extra: Group[];
  /** The rows of the CSV file: the top CSV_GROUPS groups of the all pool and every group matched to a company here, in full, largest first. */
  csv: Group[];
  stats: Record<"site" | "all", PoolStats>;
  /** Every matched group, in full, by company id. */
  byCompany: Map<number, Group>;
  /** Per member: the largest employer groups and the money with no employer given. */
  byPerson: Map<number, { groups: { key: string; label: string; company: { name: string; path: string } | null; cents: number; contributions: number }[]; noneCents: number }>;
  groupCount: number; matchedCount: number; nonEmployerCents: number; rows: number;
}

/**
 * Turns the counted rows into groups. Keys that match the same company are one group (named for the
 * company, keyed by its largest key). A member whose net amount in a group is zero or less is left out
 * of it. Groups outside the top lists keep no member rows, so the build holds only what the page, the
 * data file, the sections and the CSV print.
 */
export function finishCycle(agg: GiftAggregator, cycle: number, people: ReadonlyMap<number, MemberInfo>, matcher: Pick<Matcher, "match">): CycleResult {
  // 1. key groups, merged by company.
  interface Merge { companyId: number | null; company: PageCompany | null; keys: string[]; spell: Map<string, number>; by: Map<number, { cents: number; count: number; roles: Set<string> }> }
  const merged = new Map<string, Merge>();
  for (const [key, g] of agg.groups) {
    const company = matcher.match(key);
    const id = company ? `c:${company.id}` : `k:${key}`;
    let m = merged.get(id);
    if (!m) { m = { companyId: company?.id ?? null, company, keys: [], spell: new Map(), by: new Map() }; merged.set(id, m); }
    m.keys.push(key);
    for (const [s, n] of g.spell) m.spell.set(s, (m.spell.get(s) ?? 0) + n);
    for (const [pid, v] of g.by) {
      const x = m.by.get(pid) ?? { cents: 0, count: 0, roles: new Set<string>() };
      x.cents += v.cents; x.count += v.count; for (const r of v.roles) x.roles.add(r);
      m.by.set(pid, x);
    }
  }
  // 2. light groups with totals; members only for the groups kept in full later.
  interface Light { m: Merge; key: string; label: string; cents: number; contributions: number; memberCount: number; dem: number; rep: number; other: number }
  const lights: Light[] = [];
  for (const m of merged.values()) {
    let total = 0, n = 0, count = 0, dem = 0, rep = 0, other = 0;
    for (const [pid, v] of m.by) {
      const p = people.get(pid);
      if (!p || v.cents <= 0) continue;
      total += v.cents; count += v.count; n++;
      const b = bucketOf(p.party);
      if (b === "D") dem += v.cents; else if (b === "R") rep += v.cents; else other += v.cents;
    }
    if (total <= 0) continue;
    // The key of a company's group: the one of its own keys with the largest total (ties alphabetical).
    let key = m.keys[0];
    if (m.keys.length > 1) {
      const sum = (k: string) => { let s = 0; for (const v of agg.groups.get(k)!.by.values()) s += v.cents; return s; };
      key = [...m.keys].sort((a, b) => sum(b) - sum(a) || (a < b ? -1 : 1))[0];
    }
    lights.push({ m, key, label: m.company ? m.company.name : mostUsedSpelling(m.spell), cents: total, contributions: count, memberCount: n, dem, rep, other });
  }
  // 3. pools and the top lists.
  const asGroup = (l: Light, full: boolean): Group => {
    const members: MemberRow[] = [];
    if (full) {
      for (const [pid, v] of l.m.by) {
        const p = people.get(pid);
        if (!p || v.cents <= 0) continue;
        members.push({ personId: pid, name: p.name, path: p.path, bioguide: p.bioguide, bucket: bucketOf(p.party), party: partyName(p.party), rosterParty: p.party, chamber: p.chamber, state: p.state, cents: v.cents, contributions: v.count,
          via: VIA_ORDER.filter((r) => v.roles.has(r)).map((r) => VIA_LABEL[r]) });
      }
      members.sort((a, b) => b.cents - a.cents || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    }
    return { key: l.key, label: l.label, company: l.m.company ? { id: l.m.company.id, name: l.m.company.name, path: l.m.company.path, ticker: l.m.company.ticker } : null,
      cents: l.cents, contributions: l.contributions, memberCount: l.memberCount, demCents: l.dem, repCents: l.rep, otherCents: l.other, members };
  };
  const order = (a: Light, b: Light) => b.cents - a.cents || (a.label < b.label ? -1 : a.label > b.label ? 1 : a.key < b.key ? -1 : 1);
  lights.sort(order);
  const matchedLights = lights.filter((l) => l.m.company);
  const topAll = lights.slice(0, Math.max(CSV_GROUPS, TABLE_ROWS)).map((l) => asGroup(l, true));
  const siteFull = matchedLights.map((l) => asGroup(l, true));
  const stat = (ls: Light[]): PoolStats => {
    const ms = new Set<number>();
    let c = 0, n = 0;
    for (const l of ls) { c += l.cents; n += l.contributions; for (const [pid, v] of l.m.by) if (v.cents > 0 && people.has(pid)) ms.add(pid); }
    return { groups: ls.length, cents: c, contributions: n, members: ms.size };
  };
  const stats = { all: stat(lights), site: stat(matchedLights) };
  const site = siteFull.slice(0, TABLE_ROWS);
  const keep = new Set(site.map((g) => g.key));
  const extra = siteFull.slice(TABLE_ROWS).filter((g) => !keep.has(g.key));
  const byCompany = new Map<number, Group>();
  for (const g of siteFull) if (g.company) byCompany.set(g.company.id, g);
  // 4. per member: the largest groups, and the money that named no employer.
  const per = new Map<number, { key: string; label: string; company: { name: string; path: string } | null; cents: number; contributions: number }[]>();
  const trim = (l: { cents: number }[], n: number) => l.sort((a, b) => b.cents - a.cents).slice(0, n);
  for (const l of lights) {
    for (const [pid, v] of l.m.by) {
      if (v.cents <= 0 || !people.has(pid)) continue;
      const arr = per.get(pid) ?? []; per.set(pid, arr);
      arr.push({ key: l.key, label: l.label, company: l.m.company ? { name: l.m.company.name, path: l.m.company.path } : null, cents: v.cents, contributions: v.count });
      if (arr.length > 60) per.set(pid, trim(arr, 20) as typeof arr);
    }
  }
  const byPerson: CycleResult["byPerson"] = new Map();
  for (const [pid, arr] of per) {
    const sorted = arr.sort((a, b) => b.cents - a.cents || (a.label < b.label ? -1 : 1)).slice(0, 10);
    byPerson.set(pid, { groups: sorted, noneCents: agg.nonEmployerByPerson.get(pid) ?? 0 });
  }
  // The CSV holds the CSV_GROUPS largest groups of all employers and, beyond them, every matched group, so the
  // site pool's figures can be recounted from it. One object per key, in the same order as the pools.
  const csvByKey = new Map<string, Group>();
  for (const g of [...topAll.slice(0, CSV_GROUPS), ...siteFull]) if (!csvByKey.has(g.key)) csvByKey.set(g.key, g);
  const csv = [...csvByKey.values()].sort((a, b) => b.cents - a.cents || (a.label < b.label ? -1 : a.label > b.label ? 1 : a.key < b.key ? -1 : 1));
  return {
    cycle, site, all: topAll.slice(0, TABLE_ROWS), csv, extra, stats, byCompany, byPerson,
    groupCount: lights.length, matchedCount: matchedLights.length, nonEmployerCents: agg.nonEmployerCents, rows: agg.rows,
  };
}

// ── what the build holds ─────────────────────────────────────────────────────────────────
export interface EmployerGifts {
  shown: boolean; builtAt: string;
  /** Cycles whose gate passed, newest first; `cycle` is the newest cycle in the data when it passed, else null. */
  cycles: number[]; cycle: number | null;
  /** The gate of the newest cycle in the data (null when there is no member committee). */
  gate: Gate | null;
  results: Map<number, CycleResult>;
  /** Committees the rule credits to nobody because two or more members would share them. */
  sharedCommittees: number;
  aliasesResolved: Matcher["resolved"]; aliasesDropped: Matcher["dropped"];
}
/**
 * Which cycle the pages open on: the newest fully read cycle whose counted total is at least 5% of
 * the fully read cycle before it. A new cycle starts on 1 January of an odd year with almost
 * nothing in it (on 2027-01-01 the 2028 cycle had 62 of 1,091 committees read and the page went
 * blank), so the cycle that just ended stays the one shown until the new one has real money in it.
 * `passing` are the cycles whose gate is ok; `cents` their counted totals.
 */
export const CYCLE_MIN_SHARE = 0.05;
export function chooseCycle(passing: readonly number[], cents: ReadonlyMap<number, number>): number | null {
  const ps = [...passing].sort((a, b) => b - a);
  for (let i = 0; i < ps.length; i++) {
    const own = cents.get(ps[i]!) ?? 0, before = i + 1 < ps.length ? cents.get(ps[i + 1]!) ?? 0 : 0;
    if (own > 0 && own >= before * CYCLE_MIN_SHARE) return ps[i]!;
  }
  return ps[0] ?? null;
}

export const emptyEmployerGifts = (): EmployerGifts => ({ shown: false, builtAt: "", cycles: [], cycle: null, gate: null, results: new Map(), sharedCommittees: 0, aliasesResolved: [], aliasesDropped: [] });
/** The newest cycle's result, or null while the hub is not shown. */
export const currentGifts = (e: EmployerGifts): CycleResult | null => (e.shown && e.cycle != null ? e.results.get(e.cycle) ?? null : null);

export const usdWhole = (cents: number): string => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
export function employerLog(e: EmployerGifts): string {
  const g = e.gate;
  if (!e.shown || !g) return `employer gifts: not shown; cycle ${g?.cycle ?? "none"}; committees ${g?.committees ?? 0}, read ${g?.read ?? 0} (capped ${g?.capped ?? 0}); groups 0 (matched to companies 0); non-employer total $0; top five: none`;
  const r = currentGifts(e)!;
  const five = r.all.slice(0, 5).map((x) => `${x.label} ${usdWhole(x.cents)}`).join("; ") || "none";
  return `employer gifts: shown; cycle ${r.cycle}; committees ${g.committees}, read ${g.read} (capped ${g.capped}); groups ${r.groupCount} (matched to companies ${r.matchedCount}); non-employer total ${usdWhole(r.nonEmployerCents)}; top five: ${five}`
    + `; ${r.rows} rows read; ${e.sharedCommittees} shared committees credited to none; aliases resolved ${e.aliasesResolved.length}, dropped ${e.aliasesDropped.length}${e.aliasesDropped.length ? ` (${e.aliasesDropped.map((a) => `${a.key}>${a.ticker}`).join(", ")})` : ""}`;
}
/** True when the hub has something to show: the gate passed and at least one employer group is ranked. */
export const hubShown = (e: EmployerGifts): boolean => (currentGifts(e)?.all.length ?? 0) > 0;
