// Test fake for the OpenFEC endpoints used by fec_member_committees and fec_employer_totals.
// Used only through FEC_API_BASE and CONGRESS_ROSTER_URL (never in production).
//
//   node scripts/fake-fec-byemployer.mjs <port> [mode]
//
// Modes: ok (default); noshape (200, by_employer items lack committee_id/employer/total);
//        down (HTTP 503 on everything except the roster); limited (HTTP 429 on by_employer after
//        FAKE_LIMIT_AFTER calls, default 2); nokey (JFC history answers have results but no
//        jfc_committee key).
// Env:   FAKE_SLOW_MS (delay every answer), FAKE_PROBE=exact|partial (employer=GOOGLE answer),
//        FAKE_BIG_ROWS (rows of the big committee, default 4500 = 45 pages of 100, over a 40 page cap).
//
// Routes
//   /roster.json                      legislators with FEC candidate ids (H4PA00001, S0TX00002)
//   /committees/?designation=D        two pages of leadership PACs; sponsors by id
//   /committees/?designation=J        six JFCs on two pages (3 + 3), sorted by committee_id
//   /committee/<id>/history/<cycle>/  JFC history record with jfc_committee (the participants):
//        C00900001 shared: principal committees of members One and Two, plus an outside committee
//        C00900002 solo: principal committee of member One
//        C00900003 no member among its participants
//        C00900004 HTTP 404
//        C00900005 empty results
//        C00900006 leadership PAC of member One and principal committee of member Three
//        any other id: a member's principal committee, jfc_committee []
//   /committee/<id>/                  committee record WITHOUT jfc_committee (as the live API)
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

// JFC id -> participants (as /committee/{jfc}/history/{cycle}/ lists them).
const jfcList = ["C00900001", "C00900002", "C00900003", "C00900004", "C00900005", "C00900006"];
const jfcNames = { C00900001: "SHARED JFC", C00900002: "SOLO JFC", C00900003: "NOBODY JFC", C00900004: "GONE JFC", C00900005: "EMPTY JFC", C00900006: "LEADERSHIP JFC" };
const participants = {
  C00900001: [{ joint_committee_id: "C00000001", joint_committee_name: "FOR ONE" }, { joint_committee_id: "C00000002", joint_committee_name: "FOR TWO" }, { joint_committee_id: "C00700099", joint_committee_name: "SOME STATE PARTY" }],
  C00900002: [{ joint_committee_id: "C00000001", joint_committee_name: "FOR ONE" }],
  C00900003: [{ joint_committee_id: "C00700001", joint_committee_name: "NOT A MEMBER ONE" }, { joint_committee_id: "C00700002", joint_committee_name: "NOT A MEMBER TWO" }],
  C00900006: [{ joint_committee_id: "C00800001", joint_committee_name: "LEADERSHIP PAC ONE" }, { joint_committee_id: "C00000003", joint_committee_name: "FOR THREE" }],
};

function employerItem(committee, i, cycle = 2026) {
  return { committee_id: committee, cycle, employer: i === 0 ? "GOOGLE" : `EMPLOYER ${String(i).padStart(5, "0")} \u0000 INC`, total: 100000 - i, count: 10 + (i % 7) };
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
    if (u.searchParams.get("designation") === "J") {
      const slice = jfcList.slice((page - 1) * 3, page * 3).map((id) => ({ committee_id: id, name: jfcNames[id], designation: "J" }));
      return send(200, { pagination: { page, pages: 2, per_page: 100, count: jfcList.length }, results: slice });
    }
    const slice = page === 1 ? leadership.slice(0, 2) : page === 2 ? leadership.slice(2) : [];
    return send(200, { pagination: { page, pages: 2, per_page: 100, count: leadership.length }, results: slice });
  }
  const hist = p.match(/^\/committee\/([A-Z0-9]+)\/history\/(\d+)\/$/);
  if (hist) {
    const id = hist[1];
    const cycle = Number(hist[2]);
    if (id === "C00900004") return send(404, { error: "no such committee" });
    if (id === "C00900005") return send(200, { pagination: { page: 1, pages: 0, per_page: 20, count: 0 }, results: [] });
    const rec = { committee_id: id, cycle, name: jfcNames[id] ?? `COMMITTEE ${id}`, designation: jfcNames[id] ? "J" : "P" };
    if (mode !== "nokey") rec.jfc_committee = participants[id] ?? [];
    return send(200, { pagination: { page: 1, pages: 1, per_page: 20, count: 1 }, results: [rec] });
  }
  const detail = p.match(/^\/committee\/([A-Z0-9]+)\/$/);
  if (detail) {
    const id = detail[1];
    return send(200, { pagination: { page: 1, pages: 1, per_page: 20, count: 1 }, results: [{ committee_id: id, name: `COMMITTEE ${id}`, designation: "P" }] });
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
    for (let i = from; i < Math.min(n, from + per); i++) items.push(employerItem(committee, i, Number(u.searchParams.get("cycle") ?? 2026)));
    const results = mode === "noshape" ? items.map((r) => ({ name: r.employer, amount: r.total })) : items;
    return send(200, { pagination: { page, pages, per_page: per, count: n }, results });
  }
  return send(404, { error: "unknown route" });
}).listen(port, "127.0.0.1", () => console.log(`fake FEC by-employer on ${port} (${mode})`));
