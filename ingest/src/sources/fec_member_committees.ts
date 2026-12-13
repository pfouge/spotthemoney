// Source: OpenFEC — which committees count as "a member of Congress's" for the employer-gifts
// feature (stage 1: stored, not shown; migration 0043, table member_committees).
//
//   principal    the member's principal campaign committee, seeded from committees.person_id (0040).
//   leadership   a leadership PAC (designation D) whose sponsor candidate id belongs to a member.
//                Read from /committees/?designation=D; the sponsors are `sponsor_candidate_ids`
//                (or `sponsor_candidate_list[].sponsor_candidate_id`) in each result.
//   jfc          a joint fundraising committee the member's principal committee takes part in.
//                Read from /committee/{id}/ -> `jfc_committee[].joint_committee_id`, one request
//                per principal committee, re-asked every FEC_MEMBER_JFC_DAYS (30).
//
// LINKS ARE MADE ONLY THROUGH FEC IDS. A sponsor candidate id is mapped to a person through the
// congress-legislators roster (candidate id -> Bioguide ID -> people.bioguide_id), the same way
// fec_committees does it, and committees.candidate_fec_id as a second source. Names are never
// compared. A JFC with exactly one member among its participants has members_in_jfc = 1 and can
// be credited; with several, one row per member is stored with members_in_jfc > 1 and later
// stages must not credit them.
//
// What the spec does NOT give (recorded 2026-12-13): a JFC's own participant list is not a field
// of /committees/, so participants are found from the member side (their committee lists its
// JFCs). A JFC none of whose participants is a member's principal committee is never seen.
// A member with more than one FEC candidate id (a House and a Senate run) is found by whichever
// ids the roster lists.
//
// PACING: the key allows 1,000 calls an hour and is shared (fec_schedule_a, fec_employer_totals):
// one request every FEC_MEMBER_GAP_MS (3.7 s). A 429 ends the run as partial. Budget
// FEC_MEMBER_JFC_MAX_MINUTES (20). 5 failures in a row end the run as failed.
// Key: FEC_API_KEY_EMPLOYER, else FEC_API_KEY. No key: a no-op (stats.skipped).

import { fetchJson } from "../lib/http.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import { fecToBioguide, personForCandidate, type Legislator } from "../lib/fecie.js";
import { base, cleanFecId, currentCycle, jfcIds, sponsorIds } from "../lib/fecemployer.js";
import type { IngestRunResult } from "@stm/shared";

const SOURCE = "fec_member_committees";
const ROSTER_URL = process.env.CONGRESS_ROSTER_URL ?? "https://unitedstates.github.io/congress-legislators/legislators-current.json";

function envNumber(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

export async function ingestFecMemberCommittees(): Promise<IngestRunResult> {
  const ctx = createRunContext(SOURCE);
  const startedAt = Date.now();
  const key = process.env.FEC_API_KEY_EMPLOYER || process.env.FEC_API_KEY;
  if (!key) {
    ctx.extra["skipped"] = "FEC_API_KEY_EMPLOYER and FEC_API_KEY not set";
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "success", stats: ctx.stats() };
  }
  const sql = getDb();
  const FAILURES_IN_A_ROW = Math.max(1, envNumber("FEC_MEMBER_FAILURES", 5)); // env is for tests
  const gap = envNumber("FEC_MEMBER_GAP_MS", 3700);
  const maxMinutes = envNumber("FEC_MEMBER_JFC_MAX_MINUTES", 20);
  const jfcDays = envNumber("FEC_MEMBER_JFC_DAYS", 30);
  const leadPages = envNumber("FEC_MEMBER_LEADERSHIP_MAX_PAGES", 30);
  const cycle = Number(process.env.FEC_EMPLOYER_CYCLE ?? currentCycle());
  const overBudget = () => Date.now() - startedAt > maxMinutes * 60_000;

  let streak = 0;
  let failedMessage = "";
  let rateLimited = false;
  let requests = 0;

  /** One request; null on failure (counted in the streak). A 429 sets rateLimited. */
  async function get<T>(url: URL): Promise<T | null | "notfound"> {
    requests++;
    try {
      const data = await fetchJson<T>(url, { minGapMs: gap, noRetryOn429: true, retries: 1 });
      streak = 0;
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("HTTP 429")) { rateLimited = true; return null; }
      if (msg.includes("HTTP 404")) { streak = 0; return "notfound"; }
      streak++;
      failedMessage = msg.slice(0, 160);
      return null;
    }
  }
  const dead = () => streak >= FAILURES_IN_A_ROW;

  // 1. Principal committees, seeded from the member link of migration 0040.
  const seeded = await sql`
    insert into member_committees (committee_fec_id, person_id, role, members_in_jfc, source)
    select c.fec_id, c.person_id, 'principal', null, 'committees'
      from committees c
     where c.fec_id is not null and c.person_id is not null
    on conflict (committee_fec_id, person_id) do nothing
  `;
  ctx.extra["principal_seeded"] = seeded.count ?? 0;
  ctx.rowsChanged += seeded.count ?? 0;

  // Candidate id -> person, by ids only.
  let fecBio = new Map<string, string>();
  try {
    const roster = await fetchJson<Legislator[]>(ROSTER_URL, { retries: 1 });
    if (Array.isArray(roster)) fecBio = fecToBioguide(roster);
  } catch (err) {
    ctx.warn(`congress roster not read (${err instanceof Error ? err.message : String(err)}); candidate ids from committees only`);
  }
  const bioId = new Map<string, number>();
  for (const p of await sql<{ id: string; bioguide_id: string }[]>`select id::text as id, bioguide_id from people where bioguide_id is not null`) bioId.set(p.bioguide_id, Number(p.id));
  const stored = new Map<string, number>();
  for (const c of await sql<{ candidate_fec_id: string; person_id: string }[]>`select candidate_fec_id, person_id::text as person_id from committees where candidate_fec_id is not null and person_id is not null`) {
    stored.set(c.candidate_fec_id.toUpperCase(), Number(c.person_id));
  }
  const personFor = (cand: string): number | null => personForCandidate(cand, fecBio, bioId) ?? stored.get(cand) ?? null;

  // 2. Leadership PACs.
  interface CommitteesPage { pagination?: { pages?: number }; results?: unknown }
  const seenLeadership = new Set<string>();
  let leadScanned = 0, leadWithSponsors = 0, leadLinked = 0, leadComplete = false, leadShapeOk = false;
  for (let page = 1; page <= leadPages && !dead() && !rateLimited; page++) {
    const u = new URL(`${base()}/committees/`);
    u.searchParams.set("api_key", key);
    u.searchParams.set("designation", "D");
    u.searchParams.set("cycle", String(cycle));
    u.searchParams.set("per_page", "100");
    u.searchParams.set("page", String(page));
    u.searchParams.set("sort", "name");
    const data = await get<CommitteesPage>(u);
    if (data === null || data === "notfound") break;
    const results = Array.isArray(data.results) ? (data.results as unknown[]) : [];
    for (const r of results) {
      const id = cleanFecId((r as Record<string, unknown> | null)?.["committee_id"]);
      if (!id) continue;
      leadShapeOk = true;
      leadScanned++;
      const sponsors = sponsorIds(r);
      if (sponsors.length > 0) leadWithSponsors++;
      for (const cand of sponsors) {
        const person = personFor(cand);
        if (person == null) continue;
        const res = await sql`
          insert into member_committees (committee_fec_id, person_id, role, members_in_jfc, source, checked_at)
          values (${id}, ${person}, 'leadership', null, 'fec_sponsor', now())
          on conflict (committee_fec_id, person_id) do update set checked_at = now()
           where member_committees.role = 'leadership'
        `;
        ctx.rowsSeen++;
        ctx.rowsChanged += res.count ?? 0;
        leadLinked++;
        seenLeadership.add(`${id}:${person}`);
      }
    }
    const pages = data.pagination?.pages ?? page;
    if (results.length === 0 || page >= pages) { leadComplete = true; break; }
  }
  if (leadScanned > 0 && leadComplete && !dead()) {
    // A leadership PAC that dropped a sponsor, or whose sponsor is no longer a member, goes.
    const rows = await sql<{ committee_fec_id: string; person_id: string }[]>`select committee_fec_id, person_id::text as person_id from member_committees where role = 'leadership'`;
    for (const r of rows) {
      if (seenLeadership.has(`${r.committee_fec_id}:${r.person_id}`)) continue;
      await sql`delete from member_committees where committee_fec_id = ${r.committee_fec_id} and person_id = ${Number(r.person_id)} and role = 'leadership'`;
    }
  }
  ctx.extra["leadership_committees_scanned"] = leadScanned;
  ctx.extra["leadership_with_sponsor_ids"] = leadWithSponsors;
  ctx.extra["leadership_links"] = leadLinked;
  ctx.extra["leadership_scan_complete"] = leadComplete;
  if (leadShapeOk && leadScanned >= 50 && leadWithSponsors === 0) {
    ctx.warn("no leadership PAC result carried sponsor candidate ids: the field may not be returned by /committees/");
    ctx.extra["leadership_shape_warning"] = true;
  }

  // 3. Joint fundraising committees, from each principal committee's own record.
  interface DetailPage { results?: unknown }
  const queue = dead() || rateLimited ? [] : await sql<{ committee_fec_id: string; person_id: string }[]>`
    select committee_fec_id, person_id::text as person_id from member_committees
     where role = 'principal'
       and (checked_at is null or checked_at < now() - make_interval(days => ${jfcDays}))
     order by checked_at asc nulls first, committee_fec_id
  `;
  let asked = 0, foundLinks = 0, keySeen = 0, detailOk = 0, noShape = 0, notFound = 0, done = 0;
  let stopped: string | null = null;
  for (const q of queue) {
    if (overBudget()) { stopped = "budget reached"; break; }
    if (dead() || rateLimited) break;
    const data = await get<DetailPage>(new URL(`${base()}/committee/${q.committee_fec_id}/?api_key=${encodeURIComponent(key)}`));
    asked++;
    if (data === null) continue;
    if (data === "notfound") {
      notFound++;
      await sql`update member_committees set checked_at = now() where committee_fec_id = ${q.committee_fec_id} and person_id = ${Number(q.person_id)}`;
      done++;
      continue;
    }
    const first = Array.isArray(data.results) ? (data.results as unknown[])[0] : undefined;
    if (cleanFecId((first as Record<string, unknown> | undefined)?.["committee_id"]) == null) {
      // Not the layout of a committee record: do not touch the stored JFC rows.
      noShape++;
      if (noShape >= 20 && detailOk === 0) { failedMessage = "20 committee answers without a committee_id: /committee/{id}/ is not in the expected layout"; streak = FAILURES_IN_A_ROW; }
      continue;
    }
    detailOk++;
    const { ids, hasKey } = jfcIds(first);
    if (hasKey) keySeen++;
    const person = Number(q.person_id);
    await sql.begin(async (tx) => {
      // This member's JFC rows are replaced by what the committee lists now.
      await tx`delete from member_committees where person_id = ${person} and role = 'jfc' and not (committee_fec_id = any(${ids}::text[]))`;
      for (const jfc of ids) {
        await tx`
          insert into member_committees (committee_fec_id, person_id, role, members_in_jfc, source, checked_at)
          values (${jfc}, ${person}, 'jfc', 1, 'fec_jfc', now())
          on conflict (committee_fec_id, person_id) do update set checked_at = now() where member_committees.role = 'jfc'
        `;
      }
      await tx`update member_committees set checked_at = now() where committee_fec_id = ${q.committee_fec_id} and person_id = ${person}`;
    });
    foundLinks += ids.length;
    ctx.rowsSeen++;
    done++;
  }
  if (detailOk >= 25 && keySeen === 0) {
    ctx.warn("no committee record carried a jfc_committee key: joint fundraising links could not be read");
    ctx.extra["jfc_shape_warning"] = true;
  }

  // How many members take part in each JFC (counted across everything stored).
  const upd = await sql`
    update member_committees m set members_in_jfc = least(c.n, 32767)::smallint
      from (select committee_fec_id, count(distinct person_id) as n from member_committees where role = 'jfc' group by committee_fec_id) c
     where m.role = 'jfc' and m.committee_fec_id = c.committee_fec_id and m.members_in_jfc is distinct from least(c.n, 32767)::smallint
  `;
  ctx.rowsChanged += upd.count ?? 0;
  const [tot] = await sql<{ principal: number; leadership: number; jfc: number; jfc_committees: number; shared: number }[]>`
    select count(*) filter (where role = 'principal')::int as principal,
           count(*) filter (where role = 'leadership')::int as leadership,
           count(*) filter (where role = 'jfc')::int as jfc,
           count(distinct committee_fec_id) filter (where role = 'jfc')::int as jfc_committees,
           count(distinct committee_fec_id) filter (where role = 'jfc' and members_in_jfc > 1)::int as shared
      from member_committees`;
  const remaining = Math.max(0, queue.length - done);

  ctx.extra["cycle"] = cycle;
  ctx.extra["requests"] = requests;
  ctx.extra["jfc_asked"] = asked;
  ctx.extra["jfc_links_found"] = foundLinks;
  ctx.extra["jfc_key_seen"] = keySeen;
  ctx.extra["jfc_not_found"] = notFound;
  ctx.extra["jfc_odd_answers"] = noShape;
  ctx.extra["jfc_remaining"] = remaining;
  ctx.extra["stopped"] = stopped ?? (rateLimited ? "rate limited (429)" : null);
  ctx.extra["table_principal_rows"] = tot?.principal ?? 0;
  ctx.extra["table_leadership_rows"] = tot?.leadership ?? 0;
  ctx.extra["table_jfc_rows"] = tot?.jfc ?? 0;
  ctx.extra["table_jfc_committees"] = tot?.jfc_committees ?? 0;
  ctx.extra["table_jfc_shared_by_members"] = tot?.shared ?? 0;
  console.log(`${SOURCE}: ${tot?.principal ?? 0} principal, ${tot?.leadership ?? 0} leadership, ${tot?.jfc ?? 0} JFC links (${tot?.shared ?? 0} JFCs shared by several members); ${asked} committee records read, ${remaining} left; ${requests} requests`);

  if (dead()) {
    return { source: SOURCE, rowsSeen: ctx.rowsSeen, rowsChanged: ctx.rowsChanged, status: "failed", error: `${FAILURES_IN_A_ROW} requests in a row failed (last: ${failedMessage})`, stats: ctx.stats() };
  }
  const partial = remaining > 0 || rateLimited || stopped != null;
  return { source: SOURCE, rowsSeen: ctx.rowsSeen, rowsChanged: ctx.rowsChanged, status: partial ? "partial" : "success", stats: ctx.stats() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ingestFecMemberCommittees()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => { console.error(`✗ ${SOURCE} failed:`, e.message); process.exitCode = 1; })
    .finally(closeDb);
}
