// Test fake for the OpenFEC endpoints used by fec_member_committees and fec_employer_totals.
// Used only through FEC_API_BASE and CONGRESS_ROSTER_URL (never in production).
//
//   node scripts/fake-fec-byemployer.mjs <port> [mode]
//
// Modes: ok (default); noshape (200, by_employer items lack committee_id/employer/total);
//        down (HTTP 503 on everything except the roster); limited (HTTP 429 on by_employer after
//        FAKE_LIMIT_AFTER calls, default 2).
// Env:   FAKE_SLOW_MS (delay every answer), FAKE_PROBE=exact|partial (employer=GOOGLE answer),
//        FAKE_BIG_ROWS (rows of the big committee, default 4500 = 45 pages of 100, over a 40 page cap).
//
// Routes
//   /roster.json                      legislators with FEC candidate ids (H4PA00001, S0TX00002)
//   /committees/?designation=D        two pages of leadership PACs; sponsors by id
//   /committee/<id>/                  committee record with jfc_committee
//   /schedules/schedule_a/by_employer/  committees:
//        C00000001 small, 150 rows (2 pages)   C00000002 big (FAKE_BIG_ROWS)   C00000003 none
//        C00000004 exactly 100 rows (one full page, pages 1)
// Page-number paging with pagination.pages, as OpenFEC does for this endpoint.
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 8851);
const mode = process.argv[3] ?? "ok";
const SLOW = Number(process.env.FAKE_SLOW_MS ?? 0);
const LIMIT_AFTER = Number(process.env.FAKE_LIMIT_AFTER ?? 2);
const BIG = Number(process.env.FAKE_BIG_ROWS ?? 4500);
const PROBE = process.env.FAKE_PROBE ?? "exact";

const SIZES = { C00000001: 150, C00000002: BIG, C00000003: 0, C00000004: 100 };
let byEmployerCalls = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const roster = [
  { id: { bioguide: "A000001", fec: ["H4PA00001"] } },
  { id: { bioguide: "B000002", fec: ["S0TX00002", "H8TX00002"] } },
  { id: { bioguide: "C000003", fec: ["H6NY00003"] } },
];

const leadership = [
  { committee_id: "C00800001", designation: "D", sponsor_candidate_ids: ["H4PA00001"], sponsor_candidate_list: [{ sponsor_candidate_id: "H4PA00001", sponsor_candidate_name: "ONE" }] },
  { committee_id: "C00800002", designation: "D", sponsor_candidate_ids: [], sponsor_candidate_list: [{ sponsor_candidate_id: "H8TX00002", sponsor_candidate_name: "TWO (House id)" }] },
  { committee_id: "C00800003", designation: "D", sponsor_candidate_ids: ["H9ZZ99999"], sponsor_candidate_list: [] }, // not a member
  { committee_id: "C00800004", designation: "D", sponsor_candidate_ids: [], sponsor_candidate_list: [] },
];

// Principal committee -> JFCs it takes part in.
const jfcs = {
  C00000001: [{ joint_committee_id: "C00900001", joint_committee_name: "SHARED JFC" }, { joint_committee_id: "C00900002", joint_committee_name: "SOLO JFC" }],
  C00000002: [{ joint_committee_id: "C00900001", joint_committee_name: "SHARED JFC" }],
  C00000003: [],
  C00000004: undefined, // a record with no jfc_committee key at all
};

function employerItem(committee, i) {
  return { committee_id: committee, cycle: 2026, employer: i === 0 ? "GOOGLE" : `EMPLOYER ${String(i).padStart(5, "0")} \u0000 INC`, total: 100000 - i, count: 10 + (i % 7) };
}

createServer(async (req, res) => {
  if (SLOW) await sleep(SLOW);
  const u = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const p = u.pathname;
  if (p === "/roster.json") return send(200, roster);
  if (mode === "down") return send(503, { error: "down" });

  if (p === "/committees/") {
    const page = Number(u.searchParams.get("page") ?? 1);
    const slice = page === 1 ? leadership.slice(0, 2) : page === 2 ? leadership.slice(2) : [];
    return send(200, { pagination: { page, pages: 2, per_page: 100, count: leadership.length }, results: slice });
  }
  const detail = p.match(/^\/committee\/([A-Z0-9]+)\/$/);
  if (detail) {
    const id = detail[1];
    if (!(id in jfcs)) return send(404, { error: "no such committee" });
    const rec = { committee_id: id, name: `COMMITTEE ${id}`, designation: "P" };
    if (jfcs[id] !== undefined) rec.jfc_committee = jfcs[id];
    return send(200, { pagination: { page: 1, pages: 1, per_page: 20, count: 1 }, results: [rec] });
  }
  if (p === "/schedules/schedule_a/by_employer/") {
    byEmployerCalls++;
    if (mode === "limited" && byEmployerCalls > LIMIT_AFTER) { res.writeHead(429, { "retry-after": "3600" }); return res.end("{}"); }
    const committee = u.searchParams.get("committee_id") ?? "";
    const page = Number(u.searchParams.get("page") ?? 1);
    const per = Math.min(100, Number(u.searchParams.get("per_page") ?? 100));
    const employer = u.searchParams.get("employer");
    if (employer) {
      const names = PROBE === "exact" ? ["GOOGLE"] : ["GOOGLE", "GOOGLE INC", "GOOGLE LLC"];
      return send(200, { pagination: { page: 1, pages: 1, per_page: per, count: names.length }, results: names.map((n, i) => ({ committee_id: committee, cycle: 2026, employer: n, total: 5000 - i, count: 3 })) });
    }
    if (!(committee in SIZES)) return send(200, { pagination: { page, pages: 0, per_page: per, count: 0 }, results: [] });
    const n = SIZES[committee];
    const pages = Math.ceil(n / per);
    const from = (page - 1) * per;
    const items = [];
    for (let i = from; i < Math.min(n, from + per); i++) items.push(employerItem(committee, i));
    const results = mode === "noshape" ? items.map((r) => ({ name: r.employer, amount: r.total })) : items;
    return send(200, { pagination: { page, pages, per_page: per, count: n }, results });
  }
  return send(404, { error: "unknown route" });
}).listen(port, "127.0.0.1", () => console.log(`fake FEC by-employer on ${port} (${mode})`));
