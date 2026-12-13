// End-to-end check of fec_member_committees and fec_employer_totals against a fake OpenFEC
// (scripts/fake-fec-byemployer.mjs) and a THROWAWAY local database. No live FEC calls.
//
//   DATABASE_URL=postgres://…@127.0.0.1/<db with all migrations> node scripts/verify-employer-gifts.mjs
//
// The database is cloned once per scenario (createdb -T), so it must be a local one this script
// may clone: it refuses any host other than 127.0.0.1 / localhost. Needs createdb/dropdb.
//
// Scenarios
//   1 members   seeds 4 people + principal committees; run, then run again (nothing re-asked);
//               leadership PACs linked by id only (roster ids, incl. a House id of a senator, never a
//               name); a non-member sponsor and a sponsorless PAC left out; JFC counts (a shared JFC
//               has members_in_jfc 2 on both rows); a record with no jfc_committee key
//   2 totals    first run (complete, capped at 40 of 45 pages, empty, one-page), probe recorded
//               (exact), employer strings kept as filed (NUL scrubbed), second run reads nothing
//   3 budget    a tiny time budget -> partial with remaining; a second run finishes; probe "partial"
//   4 noshape   by_employer items without the keys -> failed, nothing written or marked
//   5 down      503 everywhere -> failed (members and totals), nothing written
//   6 limited   429 after two calls -> partial, no wait on Retry-After
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";

const base = process.env.DATABASE_URL;
if (!base) { console.error("DATABASE_URL not set"); process.exit(2); }
const u = new URL(base);
if (!["127.0.0.1", "localhost"].includes(u.hostname)) { console.error("refusing: not a local database"); process.exit(2); }
const template = u.pathname.slice(1);
const PORT = 4392;
let failures = 0;
let checks = 0;
const check = (ok, msg) => { checks++; console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) failures++; };
const pgEnv = { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGUSER: decodeURIComponent(u.username), PGHOST: u.hostname, PGPORT: u.port || "5432" };

function cloneDb(name) {
  try { execFileSync("dropdb", ["--if-exists", name], { env: pgEnv }); } catch { /* none */ }
  execFileSync("createdb", ["-T", template, name], { env: pgEnv });
  const v = new URL(base); v.pathname = `/${name}`; return v.toString();
}

async function fake(mode, env = {}) {
  const child = spawn(process.execPath, ["scripts/fake-fec-byemployer.mjs", String(PORT), mode], { env: { ...process.env, ...env }, stdio: "ignore" });
  await sleep(600);
  return async () => { const done = new Promise((r) => child.on("exit", r)); child.kill("SIGKILL"); await done; await sleep(200); };
}

function run(dbUrl, source, env = {}) {
  return new Promise((resolve) => {
    const child = spawn("npx", ["tsx", "ingest/src/index.ts", source], {
      env: {
        ...process.env, DATABASE_URL: dbUrl, FEC_API_KEY: "TESTKEY", FEC_API_KEY_EMPLOYER: "",
        FEC_API_BASE: `http://127.0.0.1:${PORT}`, CONGRESS_ROSTER_URL: `http://127.0.0.1:${PORT}/roster.json`,
        FEC_EMPLOYER_GAP_MS: "200", FEC_MEMBER_GAP_MS: "200", FEC_EMPLOYER_CYCLE: "2026", FEC_CYCLE: "2026", ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

async function lastStats(sql, source) {
  const [r] = await sql`select r.status, r.stats from ingest_runs r join sources s on s.id = r.source_id where s.code = ${source} order by r.id desc limit 1`;
  return r ?? { status: null, stats: {} };
}

async function seed(sql) {
  const ids = {};
  for (const [bio, name] of [["A000001", "Member One"], ["B000002", "Member Two"], ["C000003", "Member Three"], [null, "Member Four"]]) {
    const [p] = await sql`insert into people (full_name, bioguide_id, slug) values (${name}, ${bio}, ${name.toLowerCase().replace(/ /g, "-")}) returning id::text as id`;
    ids[name] = Number(p.id);
  }
  const cs = [["C00000001", "H4PA00001", "Member One"], ["C00000002", "S0TX00002", "Member Two"], ["C00000003", "H6NY00003", "Member Three"], ["C00000004", null, "Member Four"]];
  for (const [fec, cand, who] of cs) await sql`insert into committees (fec_id, name, candidate_fec_id, person_id) values (${fec}, ${"FOR " + who}, ${cand}, ${ids[who]})`;
  return ids;
}

const sqls = [];
const open = (url) => { const s = postgres(url, { max: 1 }); sqls.push(s); return s; };

try {
  // 1 members
  {
    console.log("\n# 1 members");
    const db = cloneDb("stm_eg_members"); const sql = open(db); const ids = await seed(sql);
    const stop = await fake("ok");
    const r1 = await run(db, "fec_member_committees");
    const s1 = await lastStats(sql, "fec_member_committees");
    check(r1.code === 0 && s1.status === "success", `first run ok (${s1.status})`);
    const rows = await sql`select committee_fec_id, person_id::text as person_id, role, members_in_jfc from member_committees order by role, committee_fec_id, person_id`;
    const by = (role) => rows.filter((r) => r.role === role);
    check(by("principal").length === 4, `4 principal rows seeded (${by("principal").length})`);
    const lead = by("leadership");
    check(lead.length === 2, `2 leadership rows (${lead.length}): the non-member sponsor and the sponsorless PAC are left out`);
    check(lead.some((r) => r.committee_fec_id === "C00800001" && Number(r.person_id) === ids["Member One"]), "leadership PAC linked by sponsor candidate id to Member One");
    check(lead.some((r) => r.committee_fec_id === "C00800002" && Number(r.person_id) === ids["Member Two"]), "leadership PAC linked through the roster to Member Two by their House id (sponsor_candidate_list)");
    const jfc = by("jfc");
    check(jfc.length === 3, `3 JFC rows (${jfc.length})`);
    const shared = jfc.filter((r) => r.committee_fec_id === "C00900001");
    check(shared.length === 2 && shared.every((r) => r.members_in_jfc === 2), "a JFC with two members: both rows have members_in_jfc 2");
    const solo = jfc.filter((r) => r.committee_fec_id === "C00900002");
    check(solo.length === 1 && solo[0].members_in_jfc === 1 && Number(solo[0].person_id) === ids["Member One"], "a JFC with one member: members_in_jfc 1");
    check(!rows.some((r) => ["C00800003", "C00800004"].includes(r.committee_fec_id)), "no row for a PAC sponsored by a non-member or with no sponsor");
    check(s1.stats.jfc_asked === 4 && s1.stats.jfc_key_seen === 3, `4 committee records read, the jfc key seen on 3 (${s1.stats.jfc_asked}, ${s1.stats.jfc_key_seen})`);
    const r2 = await run(db, "fec_member_committees");
    const s2 = await lastStats(sql, "fec_member_committees");
    check(r2.code === 0 && s2.stats.jfc_asked === 0, `second run asks no committee record again (${s2.stats.jfc_asked})`);
    const n2 = (await sql`select count(*)::int as n from member_committees`)[0].n;
    check(n2 === rows.length, `second run leaves the table as it was (${n2} rows)`);
    // a member drops out of a JFC: the row goes at the next scan of that committee
    await sql`update member_committees set checked_at = now() - interval '40 days' where role = 'principal' and committee_fec_id = 'C00000002'`;
    await sql`insert into member_committees (committee_fec_id, person_id, role, members_in_jfc, source) values ('C00900077', ${ids["Member Two"]}, 'jfc', 1, 'fec_jfc')`;
    await run(db, "fec_member_committees");
    const gone = (await sql`select count(*)::int as n from member_committees where committee_fec_id = 'C00900077'`)[0].n;
    check(gone === 0, "a JFC the committee no longer lists is removed at its next scan");
    const noKey = await run(db, "fec_member_committees", { FEC_API_KEY: "", FEC_API_KEY_EMPLOYER: "" });
    const sk = await lastStats(sql, "fec_member_committees");
    check(noKey.code === 0 && typeof sk.stats.skipped === "string", "no key: a skip, not a failure");
    check(!JSON.stringify(sk.stats).includes("TESTKEY") && !r1.out.includes("TESTKEY"), "the key is in no log line or stat");
    await stop();
  }

  // 2 totals
  {
    console.log("\n# 2 totals");
    const db = cloneDb("stm_eg_totals"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const stop = await fake("ok");
    const t0 = Date.now();
    const r1 = await run(db, "fec_employer_totals");
    const s1 = await lastStats(sql, "fec_employer_totals");
    check(r1.code === 0 && s1.status === "success", `first run ok in ${Math.round((Date.now() - t0) / 1000)} s (${s1.status})`);
    const chk = Object.fromEntries((await sql`select committee_fec_id, status, pages_read, pages_total, rows from employer_gift_checked order by 1`).map((r) => [r.committee_fec_id, r]));
    check(chk.C00000001?.status === "complete" && chk.C00000001.rows === 150 && chk.C00000001.pages_read === 2, "small committee: complete, 150 rows, 2 pages");
    check(chk.C00000002?.status === "capped" && chk.C00000002.pages_read === 40 && chk.C00000002.pages_total === 45 && chk.C00000002.rows === 4000, `big committee: capped at 40 of 45 pages, 4000 rows (${JSON.stringify(chk.C00000002)})`);
    check(chk.C00000003?.status === "empty" && chk.C00000003.rows === 0, "committee with no rows: empty");
    check(chk.C00000004?.status === "complete" && chk.C00000004.rows === 100 && chk.C00000004.pages_total === 1, "exactly one full page: complete, 1 page");
    const [{ n }] = await sql`select count(*)::int as n from employer_gift_totals`;
    check(n === 150 + 4000 + 100, `4250 rows stored (${n})`);
    const [{ nul }] = await sql`select count(*)::int as nul from employer_gift_totals where employer like '%' || chr(1) || '%'`;
    const sample = (await sql`select employer from employer_gift_totals where committee_fec_id = 'C00000001' and employer like 'EMPLOYER 00005%'`)[0]?.employer;
    check(sample === "EMPLOYER 00005  INC" || sample === "EMPLOYER 00005 INC", `employer kept as the FEC gave it, NUL scrubbed (${JSON.stringify(sample)})`);
    check((await sql`select count(*)::int as n from employer_gift_totals where employer = 'GOOGLE'`)[0].n === 3, "employer GOOGLE stored once in each of the 3 committees that list it (probe rows not stored)");
    const probe = s1.stats.employer_filter_probe;
    check(probe?.result === "exact" && JSON.stringify(probe.distinct) === '["GOOGLE"]', `probe recorded: exact (${JSON.stringify(probe)})`);
    check(s1.stats.committees_checked === 4 && s1.stats.complete === 2 && s1.stats.capped === 1 && s1.stats.empty === 1 && s1.stats.remaining === 0, "stats: 4 checked, 2 complete, 1 capped, 1 empty, 0 remaining");
    const r2 = await run(db, "fec_employer_totals");
    const s2 = await lastStats(sql, "fec_employer_totals");
    check(r2.code === 0 && s2.status === "success" && s2.stats.requests === 0 && s2.stats.committees_checked === 0, `second run reads nothing (${s2.stats.requests} requests)`);
    check(s2.stats.employer_filter_probe === undefined, "the probe is not repeated");
    // a stale row of a completed committee is removed at its next full read
    await sql`insert into employer_gift_totals (committee_fec_id, cycle, employer, total, count, fetched_at) values ('C00000001', 2026, 'STALE EMPLOYER', 1, 1, now() - interval '30 days')`;
    await sql`update employer_gift_checked set checked_at = now() - interval '9 days' where committee_fec_id = 'C00000001'`;
    await run(db, "fec_employer_totals");
    check((await sql`select count(*)::int as n from employer_gift_totals where employer = 'STALE EMPLOYER'`)[0].n === 0, "an employer the FEC no longer lists is removed after a complete re-read");
    check((await sql`select count(*)::int as n from employer_gift_totals where committee_fec_id = 'C00000002'`)[0].n === 4000, "the capped committee's rows were not touched");
    check(!r1.out.includes("TESTKEY"), "the key is in no log line");
    await stop();
  }

  // 3 budget + resume + probe partial
  {
    console.log("\n# 3 budget and resume");
    const db = cloneDb("stm_eg_budget"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const stop = await fake("ok", { FAKE_SLOW_MS: "400", FAKE_PROBE: "partial" });
    const r1 = await run(db, "fec_employer_totals", { FEC_EMPLOYER_MAX_MINUTES: "0.05" });
    const s1 = await lastStats(sql, "fec_employer_totals");
    check(r1.code === 0 && s1.status === "partial" && s1.stats.remaining > 0, `tiny budget: partial with ${s1.stats.remaining} left`);
    check(s1.stats.stopped === "budget reached", "stopped says budget reached");
    const half = await sql`select committee_fec_id, status from employer_gift_checked order by 1`;
    check(half.every((r) => r.status !== "complete" || r.committee_fec_id === "C00000001"), "a committee cut off mid-way is marked partial, not complete");
    const probe = s1.stats.employer_filter_probe;
    check(probe?.result === "partial" && probe.distinct.length === 3, `probe sees whole-string mismatch (${JSON.stringify(probe?.distinct)})`);
    const r2 = await run(db, "fec_employer_totals");
    const s2 = await lastStats(sql, "fec_employer_totals");
    check(r2.code === 0 && s2.status === "success" && s2.stats.remaining === 0, `second run finishes (${s2.status})`);
    const st = Object.fromEntries((await sql`select committee_fec_id, status from employer_gift_checked`).map((r) => [r.committee_fec_id, r.status]));
    check(st.C00000001 === "complete" && st.C00000002 === "capped" && st.C00000003 === "empty" && st.C00000004 === "complete", `all four committees end as they do in one run (${JSON.stringify(st)})`);
    await stop();
  }

  // 4 noshape
  {
    console.log("\n# 4 noshape");
    const db = cloneDb("stm_eg_noshape"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const stop = await fake("noshape");
    const r = await run(db, "fec_employer_totals", { FEC_EMPLOYER_BAD_SHAPE_LIMIT: "2" });
    const s = await lastStats(sql, "fec_employer_totals");
    check(r.code === 1 && s.status === "failed", `failed (${s.status}, exit ${r.code})`);
    check((await sql`select count(*)::int as n from employer_gift_totals`)[0].n === 0 && (await sql`select count(*)::int as n from employer_gift_checked`)[0].n === 0, "nothing written, nothing marked");
    await stop();
  }

  // 5 down
  {
    console.log("\n# 5 down");
    const db = cloneDb("stm_eg_down"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const stop = await fake("down");
    const r = await run(db, "fec_employer_totals", { FEC_EMPLOYER_FAILURES: "2" });
    const s = await lastStats(sql, "fec_employer_totals");
    check(r.code === 1 && s.status === "failed", `employer totals: failed after consecutive failures (${s.status})`);
    check((await sql`select count(*)::int as n from employer_gift_totals`)[0].n === 0 && (await sql`select count(*)::int as n from employer_gift_checked`)[0].n === 0, "nothing written, nothing marked");
    const m = await run(db, "fec_member_committees", { FEC_MEMBER_FAILURES: "2" });
    const ms = await lastStats(sql, "fec_member_committees");
    check(m.code === 1 && ms.status === "failed", `member committees: failed (${ms.status})`);
    check((await sql`select count(*)::int as n from member_committees where role <> 'principal'`)[0].n === 0, "no leadership or JFC rows written");
    await stop();
  }

  // 6 limited
  {
    console.log("\n# 6 limited");
    const db = cloneDb("stm_eg_limited"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const stop = await fake("limited", { FAKE_LIMIT_AFTER: "3" });
    const t0 = Date.now();
    const r = await run(db, "fec_employer_totals");
    const s = await lastStats(sql, "fec_employer_totals");
    check(r.code === 0 && s.status === "partial" && s.stats.stopped === "rate limited (429)", `429: partial, stopped says rate limited (${s.status})`);
    check(Date.now() - t0 < 60_000, "did not wait on Retry-After: 3600");
    await stop();
  }
} finally {
  for (const s of sqls) await s.end({ timeout: 2 }).catch(() => {});
  for (const n of ["members", "totals", "budget", "noshape", "down", "limited"]) { try { execFileSync("dropdb", ["--if-exists", `stm_eg_${n}`], { env: pgEnv }); } catch { /* ignore */ } }
}
console.log(`\n${checks - failures} of ${checks} checks pass`);
process.exit(failures ? 1 : 0);
