// Pure readers for the OpenFEC answers used by fec_member_committees and fec_employer_totals.
// No network, no database. Field names come from the OpenFEC OpenAPI spec (2026-12-13):
//   /schedules/schedule_a/by_employer/  result: { committee_id, cycle, employer, total, count }
//   /committees/                        result (Committee): designation, sponsor_candidate_ids,
//                                       sponsor_candidate_list[{ sponsor_candidate_id }]
//   /committee/{id}/                    result (CommitteeDetail): jfc_committee[{ joint_committee_id }]

export const EMPLOYER_MAX = 300;

export function currentCycle(now: Date = new Date()): number {
  const y = now.getUTCFullYear();
  return y % 2 === 0 ? y : y + 1;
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

/** JFCs a committee takes part in (CommitteeDetail result), and whether the key was there at all. */
export function jfcIds(r: unknown): { ids: string[]; hasKey: boolean } {
  if (r == null || typeof r !== "object") return { ids: [], hasKey: false };
  const o = r as Record<string, unknown>;
  const list = o["jfc_committee"];
  if (!Array.isArray(list)) return { ids: [], hasKey: "jfc_committee" in o };
  const out = new Set<string>();
  for (const j of list) {
    const id = cleanFecId((j as Record<string, unknown> | null)?.["joint_committee_id"]);
    if (id) out.add(id);
  }
  return { ids: [...out], hasKey: true };
}
