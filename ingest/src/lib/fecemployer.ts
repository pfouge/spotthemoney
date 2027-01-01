// Pure readers for the OpenFEC answers used by fec_member_committees and fec_employer_totals.
// No network, no database. Field names come from the OpenFEC OpenAPI spec (2026-12-13):
//   /schedules/schedule_a/by_employer/  result: { committee_id, cycle, employer, total, count }
//   /committees/                        result (Committee): designation, sponsor_candidate_ids,
//                                       sponsor_candidate_list[{ sponsor_candidate_id }]
//   /committee/{jfc}/history/{cycle}/   result: jfc_committee[{ joint_committee_id, joint_committee_name }]
//                                       (the participants of a JFC; [] on a member's own committee).
//                                       /committee/{id}/ does NOT carry jfc_committee (proven live 2026-12-13).

export const EMPLOYER_MAX = 300;

export function currentCycle(now: Date = new Date()): number {
  const y = now.getUTCFullYear();
  return y % 2 === 0 ? y : y + 1;
}

/**
 * The cycle the daily jobs read. A cycle ends on 31 December of an even year, but its money is
 * still being reported after that: year-end reports are due on 31 January and amendments follow.
 * So in an odd year, through 31 March, the jobs keep reading the cycle that just ended; from
 * 1 April they read the new one. (On 2027-01-01 every FEC job moved to the empty 2028 cycle,
 * which stopped the 2026 figures being completed and blanked the employer gifts page.)
 */
export const CYCLE_CLOSE_MONTHS = 3;
export function readingCycle(now: Date = new Date()): number {
  const y = now.getUTCFullYear();
  return y % 2 === 1 && now.getUTCMonth() < CYCLE_CLOSE_MONTHS ? y - 1 : currentCycle(now);
}

/** An FEC id such as C00123456 or H4PA00001: letters and digits only, upper case. Otherwise null. */
export function cleanFecId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toUpperCase();
  return /^[A-Z][A-Z0-9]{8}$/.test(s) ? s : null;
}

export function base(): string {
  return process.env.FEC_API_BASE ?? "https://api.open.fec.gov/v1";
}

/** True when an answer item has the keys this job needs: committee_id, employer and total. */
export function hasEmployerShape(r: unknown): boolean {
  if (r == null || typeof r !== "object") return false;
  return "committee_id" in r && "employer" in r && "total" in r;
}

export interface EmployerRow {
  committee: string;
  cycle: number;
  employer: string;
  total: number | null;
  count: number | null;
}

/** One by_employer item to a row, or a reason string. The employer text is kept as the FEC gave it. */
export function parseEmployerItem(raw: unknown, wantCommittee: string, wantCycle: number): EmployerRow | string {
  if (!hasEmployerShape(raw)) return "item lacks committee_id, employer or total";
  const r = raw as Record<string, unknown>;
  const committee = cleanFecId(r["committee_id"]);
  if (!committee) return "bad committee_id";
  if (committee !== wantCommittee) return "committee_id differs from the one asked for";
  const employer = typeof r["employer"] === "string" ? r["employer"] : "";
  if (employer.trim() === "") return "empty employer";
  const cycle = r["cycle"] == null ? wantCycle : Number(r["cycle"]);
  if (!Number.isInteger(cycle)) return "bad cycle";
  const total = r["total"] == null ? null : Number(r["total"]);
  if (total != null && !Number.isFinite(total)) return "bad total";
  const count = r["count"] == null ? null : Number(r["count"]);
  if (count != null && !Number.isInteger(count)) return "bad count";
  return { committee, cycle, employer: employer.slice(0, EMPLOYER_MAX), total, count };
}

export interface EmployerUrlOptions {
  key: string;
  committee: string;
  cycle: number;
  page: number;
  perPage: number;
  employer?: string;
}

export function employerUrl(o: EmployerUrlOptions): URL {
  const u = new URL(`${base()}/schedules/schedule_a/by_employer/`);
  u.searchParams.set("api_key", o.key);
  u.searchParams.set("cycle", String(o.cycle));
  u.searchParams.set("committee_id", o.committee);
  u.searchParams.set("sort", "-total");
  u.searchParams.set("sort_hide_null", "true");
  u.searchParams.set("per_page", String(o.perPage));
  u.searchParams.set("page", String(o.page));
  if (o.employer) u.searchParams.set("employer", o.employer);
  return u;
}

/** Sponsor candidate ids of a leadership PAC (Committee result): the id list, else the sponsor list. */
export function sponsorIds(r: unknown): string[] {
  if (r == null || typeof r !== "object") return [];
  const o = r as Record<string, unknown>;
  const out = new Set<string>();
  if (Array.isArray(o["sponsor_candidate_ids"])) for (const v of o["sponsor_candidate_ids"]) { const id = cleanFecId(v); if (id) out.add(id); }
  if (Array.isArray(o["sponsor_candidate_list"])) {
    for (const s of o["sponsor_candidate_list"]) {
      const id = cleanFecId((s as Record<string, unknown> | null)?.["sponsor_candidate_id"]);
      if (id) out.add(id);
    }
  }
  return [...out];
}

export interface JfcParticipant { id: string; name: string | null }

/**
 * Participants of a joint fundraising committee, from its own record
 * (/committee/{jfc}/history/{cycle}/ result): jfc_committee[{ joint_committee_id, joint_committee_name }].
 * `hasKey` is true when the key is present at all (it is [] for a committee that is not a JFC).
 * Ids are cleaned; entries without a valid id are dropped; a repeated id keeps its first name.
 */
export function jfcParticipants(r: unknown): { participants: JfcParticipant[]; hasKey: boolean } {
  if (r == null || typeof r !== "object") return { participants: [], hasKey: false };
  const o = r as Record<string, unknown>;
  const list = o["jfc_committee"];
  if (!Array.isArray(list)) return { participants: [], hasKey: "jfc_committee" in o };
  const seen = new Map<string, JfcParticipant>();
  for (const j of list) {
    const rec = j as Record<string, unknown> | null;
    const id = cleanFecId(rec?.["joint_committee_id"]);
    if (!id || seen.has(id)) continue;
    const nm = rec?.["joint_committee_name"];
    const name = typeof nm === "string" && nm.trim() !== "" ? nm.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : null;
    seen.set(id, { id, name });
  }
  return { participants: [...seen.values()], hasKey: true };
}

/** The history record for a cycle: the result whose cycle matches, else the first result. */
export function historyRecord(results: unknown, cycle: number): unknown {
  if (!Array.isArray(results) || results.length === 0) return undefined;
  const hit = results.find((r) => r != null && typeof r === "object" && Number((r as Record<string, unknown>)["cycle"]) === cycle);
  return hit ?? results[0];
}

/**
 * JFCs to read this run: never checked first (in the given order), then those checked more than
 * `days` days ago, oldest first. `checked` maps JFC id to the time it was last read (ms).
 */
export function jfcQueue(listed: string[], checked: Map<string, number>, nowMs: number, days: number): string[] {
  const never = listed.filter((id) => !checked.has(id));
  const cutoff = nowMs - days * 86_400_000;
  const stale = listed.filter((id) => checked.has(id) && (checked.get(id) as number) < cutoff).sort((a, b) => (checked.get(a) as number) - (checked.get(b) as number));
  return [...never, ...stale];
}
