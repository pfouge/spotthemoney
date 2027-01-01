// Employer gifts to Congress: the database read (lib/employergifts.ts has the rules).
// Called once per build from lib/flagship.ts in its own try/catch.
//
// Reads member_committees, employer_gift_checked and employer_gift_totals (migration 0043). The credit
// rule decides which committees count; the gate decides whether anything is shown; the totals are
// streamed in batches and added in whole cents, so memory holds one entry per employer key and member.
import type { Flagship, Person } from "./flagship-core";
import { companyPath, mainTicker, personPath } from "./flagship-core";
import { pageSecurities } from "./onepage";
import {
  EMPLOYER_ALIASES, BLOCKED_KEYS, GiftAggregator, buildMatcher, creditedCommittees, finishCycle, gateFor, emptyEmployerGifts,
  type Checked, type EmployerGifts, type MemberCommittee, type MemberInfo, type PageCompany, chooseCycle } from "./employergifts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = any;
const BATCH = 5000;

/** The companies that have a page of their own here (a ticker page or /companies/<slug>/). */
export function pageCompanies(m: Pick<Flagship, "companies">): PageCompany[] {
  const out: PageCompany[] = [];
  for (const c of m.companies.values()) {
    if (c.od) continue;
    const path = companyPath(c);
    if (path) out.push({ id: c.id, name: c.name, path, ticker: mainTicker(c) });
  }
  return out;
}

export function memberInfo(p: Person): MemberInfo {
  const r = p.roles.find((x) => x.kind === "congress");
  return { personId: p.id, name: p.name, path: personPath(p), bioguide: p.bioguideId, party: r?.party ?? null, chamber: r?.chamber ?? null, state: r?.state ?? null };
}

export async function loadEmployerGifts(sql: Sql, m: Flagship, builtAt: string): Promise<EmployerGifts> {
  const out = emptyEmployerGifts();
  out.builtAt = builtAt.slice(0, 10);
  const mcRows = (await sql`select committee_fec_id, person_id, role, members_in_jfc from member_committees`) as { committee_fec_id: string; person_id: number; role: string; members_in_jfc: number | null }[];
  const people = new Map<number, MemberInfo>();
  const rows: MemberCommittee[] = [];
  for (const r of mcRows) {
    // Ids from the database may arrive as numbers or as strings (bigint columns), so a person is looked up either way.
    const p = m.people.get(Number(r.person_id)) ?? m.people.get(String(r.person_id) as unknown as number);
    if (!p || !p.isCongress) continue;
    people.set(p.id, memberInfo(p));
    rows.push({ committeeId: r.committee_fec_id, personId: p.id, role: r.role, membersInJfc: r.members_in_jfc == null ? null : Number(r.members_in_jfc) });
  }
  const { credit, ids, shared } = creditedCommittees(rows);
  out.sharedCommittees = shared;
  if (!ids.length) return out;
  const checked = (await sql`select committee_fec_id, cycle::int as cycle, status, (last_full_at is not null) as full_read from employer_gift_checked`) as { committee_fec_id: string; cycle: number; status: string; full_read: boolean }[];
  const chk: Checked[] = checked.map((c) => ({ committeeId: c.committee_fec_id, cycle: Number(c.cycle), status: c.status, fullRead: !!c.full_read }));
  const allCycles = [...new Set(chk.map((c) => c.cycle))].sort((a, b) => b - a);
  if (!allCycles.length) { out.gate = gateFor(ids, chk, new Date(builtAt).getUTCFullYear()); return out; }
  // A cycle is shown once every credited committee has been read for it. The newest cycle on file
  // need not be that one: at the turn of a cycle the new one is being read for the first time
  // while the one that just ended is complete, and that one stays on the pages.
  const passing = allCycles.filter((c) => gateFor(ids, chk, c).ok);
  out.gate = gateFor(ids, chk, passing[0] ?? allCycles[0]!);
  if (!out.gate.ok) return out;

  // The company a ticker's page belongs to, through the same helpers every other page uses.
  const pages = pageSecurities(m);
  const byId = new Map(pageCompanies(m).map((c) => [c.id, c]));
  const matcher = buildMatcher({
    aliases: EMPLOYER_ALIASES, blocked: BLOCKED_KEYS, companies: [...byId.values()],
    byTicker: (t) => { const s = pages.get(t.toLowerCase()); return s?.companyId != null ? byId.get(s.companyId) ?? null : null; },
  });
  out.aliasesResolved = matcher.resolved; out.aliasesDropped = matcher.dropped;

  for (const cycle of passing) {
    const agg = new GiftAggregator(credit);
    const q = sql.unsafe(`select committee_fec_id, employer, total::float8 as total, count::int as count
                            from employer_gift_totals where cycle = $1 and committee_fec_id = any($2::text[])`, [cycle, ids]);
    for await (const batch of q.cursor(BATCH)) for (const r of batch as { committee_fec_id: string; employer: string; total: number | null; count: number | null }[]) {
      agg.add({ committeeId: r.committee_fec_id, employer: r.employer, total: r.total, count: r.count });
    }
    out.results.set(cycle, finishCycle(agg, cycle, people, matcher));
  }
  const chosen = chooseCycle(passing, new Map(passing.map((c) => [c, out.results.get(c)?.stats.all.cents ?? 0])));
  out.cycles = passing;
  out.cycle = chosen;
  out.gate = chosen != null ? gateFor(ids, chk, chosen) : out.gate;
  out.shown = chosen != null && out.results.has(chosen);
  const reading = allCycles.filter((c) => !passing.includes(c)).map((c) => { const g = gateFor(ids, chk, c); return `${c} (${g.read} of ${g.committees} read)`; });
  if (reading.length || (chosen != null && chosen !== passing[0])) console.log(`[web] employer gifts cycles: shown ${chosen}; fully read ${passing.join(", ") || "none"}; still being read ${reading.join(", ") || "none"}`);
  return out;
}
