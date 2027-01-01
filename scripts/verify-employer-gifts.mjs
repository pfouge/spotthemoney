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
//               name); a non-member sponsor and a sponsorless PAC left out; JFCs listed and read from
//               their own history record (participants stored; 404 and empty answers marked), links
//               derived in SQL from principal and leadership committees (a JFC shared by two members
//               has members_in_jfc 2 on both rows; one with no member has none); second run asks
//               nothing again; stale participants replaced at a re-read; a stale link removed
//   2 totals    first run (complete, capped at 40 of 45 pages, empty, one-page), probe recorded
//               (exact), employer strings kept as filed (NUL scrubbed), second run reads nothing
//   3 budget    a tiny time budget -> partial with remaining; a second run finishes; probe "partial"
//   4 noshape   by_employer items without the keys -> failed, nothing written or marked
//   5 down      503 everywhere -> failed (members and totals), nothing written
//   6 limited   429 after two calls -> partial, no wait on Retry-After
//   7 jfcbudget a time budget that ends before any JFC is read -> partial, yet the links are still derived
//               from stored participants; and history answers with no jfc_committee key -> failed, nothing written
//   8 pull      fec_employer_totals reads every committee in member_committees, JFCs of one or of several members included
//   9 turn      no cycle set: the job reads readingCycle(), a first read that stopped halfway goes first, and the
//               cycle before is topped up only for committees never read in full (and only if it was ever loaded)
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
    check(jfc.length === 5, `5 JFC rows (${jfc.length})`);
    const shared = jfc.filter((r) => r.committee_fec_id === "C00900001");
    check(shared.length === 2 && shared.every((r) => r.members_in_jfc === 2), "a JFC with two members (principal committees): both rows have members_in_jfc 2");
    check(shared.some((r) => Number(r.person_id) === ids["Member One"]) && shared.some((r) => Number(r.person_id) === ids["Member Two"]), "the shared JFC is linked to members One and Two");
    const solo = jfc.filter((r) => r.committee_fec_id === "C00900002");
    check(solo.length === 1 && solo[0].members_in_jfc === 1 && Number(solo[0].person_id) === ids["Member One"], "a JFC with one member: members_in_jfc 1");
    const viaLead = jfc.filter((r) => r.committee_fec_id === "C00900006");
    check(viaLead.length === 2 && viaLead.some((r) => Number(r.person_id) === ids["Member One"]) && viaLead.some((r) => Number(r.person_id) === ids["Member Three"]) && viaLead.every((r) => r.members_in_jfc === 2), "a JFC joined through a leadership PAC counts for its sponsor (One) and for Three, 2 members");
    check(!jfc.some((r) => ["C00900003", "C00900004", "C00900005"].includes(r.committee_fec_id)), "no link for a JFC with no member, a 404 and an empty answer");
    check(!rows.some((r) => ["C00800003", "C00800004"].includes(r.committee_fec_id)), "no row for a PAC sponsored by a non-member or with no sponsor");
    const parts = await sql`select jfc_fec_id, participant_fec_id, participant_name, cycle from jfc_participants order by 1, 2`;
    check(parts.length === 8 && parts.every((r) => r.cycle === 2026), `8 participant rows stored for cycle 2026 (${parts.length})`);
    check(parts.some((r) => r.jfc_fec_id === "C00900001" && r.participant_fec_id === "C00700099" && r.participant_name === "SOME STATE PARTY"), "a participant that is no member's committee is stored with its name");
    const chk = Object.fromEntries((await sql`select jfc_fec_id, status, participants from jfc_checked order by 1`).map((r) => [r.jfc_fec_id, r]));
    check(chk.C00900001?.status === "ok" && chk.C00900001.participants === 3 && chk.C00900003?.status === "ok" && chk.C00900006?.status === "ok", "jfc_checked: ok with participant counts");
    check(chk.C00900004?.status === "not_found" && chk.C00900005?.status === "no_record", "jfc_checked: 404 is not_found, empty answer is no_record");
    const st1 = s1.stats;
    check(st1.jfc_listed === 6 && st1.jfc_checked_this_run === 6 && st1.jfc_remaining === 0 && st1.jfc_not_found === 1 && st1.jfc_with_member === 3 && st1.jfc_shared_by_members === 2 && st1.table_jfc_rows === 5, `stats: 6 listed, 6 checked, 0 remaining, 1 not found, 3 JFCs with a member, 2 shared, 5 rows (${JSON.stringify({ l: st1.jfc_listed, c: st1.jfc_checked_this_run, r: st1.jfc_remaining, n: st1.jfc_not_found, w: st1.jfc_with_member, s: st1.jfc_shared_by_members, t: st1.table_jfc_rows })})`);
    check(st1.jfc_shape_warning === undefined && st1.jfc_list_shape_warning === undefined, "no shape warning");
    const r2 = await run(db, "fec_member_committees");
    const s2 = await lastStats(sql, "fec_member_committees");
    check(r2.code === 0 && s2.status === "success" && s2.stats.jfc_checked_this_run === 0 && s2.stats.jfc_listed === 6, `second run lists the JFCs but reads none again (${s2.stats.jfc_checked_this_run})`);
    const n2 = (await sql`select count(*)::int as n from member_committees`)[0].n;
    check(n2 === rows.length, `second run leaves the table as it was (${n2} rows)`);
    // a link no participant supports any more goes at the next run, with no new request about it
    await sql`insert into member_committees (committee_fec_id, person_id, role, members_in_jfc, source) values ('C00900077', ${ids["Member Two"]}, 'jfc', 1, 'fec_jfc')`;
    // stale participants: an extra participant row for the solo JFC, and the JFC due for a re-read
    await sql`insert into jfc_participants (jfc_fec_id, participant_fec_id, participant_name, cycle) values ('C00900002', 'C00000002', 'STALE', 2026)`;
    await sql`update jfc_checked set checked_at = now() - interval '40 days' where jfc_fec_id = 'C00900002'`;
    await run(db, "fec_member_committees");
    const s3 = await lastStats(sql, "fec_member_committees");
    check(s3.stats.jfc_checked_this_run === 1, `only the JFC checked more than 30 days ago is read again (${s3.stats.jfc_checked_this_run})`);
    check((await sql`select count(*)::int as n from member_committees where committee_fec_id = 'C00900077'`)[0].n === 0, "a JFC link no participant supports is removed");
    check((await sql`select count(*)::int as n from jfc_participants where participant_name = 'STALE'`)[0].n === 0, "a re-read replaces the JFC's participants");
    const soloAfter = await sql`select person_id::text as person_id from member_committees where committee_fec_id = 'C00900002' and role = 'jfc'`;
    check(soloAfter.length === 1 && Number(soloAfter[0].person_id) === ids["Member One"], "the solo JFC is linked to One only again");
    check((await sql`select count(*)::int as n from member_committees where role in ('principal', 'leadership')`)[0].n === 6, "principal and leadership rows untouched (6)");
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
  // 7 jfcbudget + nokey
  {
    console.log("\n# 7 jfcbudget and nokey");
    const db = cloneDb("stm_eg_jfcbudget"); const sql = open(db); const ids = await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    // participants stored by an earlier run; this run's budget ends before any JFC is read
    await sql`insert into jfc_participants (jfc_fec_id, participant_fec_id, participant_name, cycle) values ('C00900001', 'C00000001', 'FOR ONE', 2026), ('C00900001', 'C00000002', 'FOR TWO', 2026)`;
    await sql`insert into jfc_checked (jfc_fec_id, cycle, status, participants) values ('C00900001', 2026, 'ok', 2)`;
    const stop = await fake("ok", { FAKE_SLOW_MS: "300" });
    const r = await run(db, "fec_member_committees", { FEC_MEMBER_JFC_MAX_MINUTES: "0.001" });
    const s = await lastStats(sql, "fec_member_committees");
    check(r.code === 0 && s.status === "partial" && s.stats.jfc_remaining === 5 && s.stats.stopped === "budget reached", `budget ended before reading: partial, 5 left (${s.status}, ${s.stats.jfc_remaining})`);
    const links = await sql`select person_id::text as person_id, members_in_jfc from member_committees where role = 'jfc' and committee_fec_id = 'C00900001'`;
    check(links.length === 2 && links.every((l) => l.members_in_jfc === 2) && links.some((l) => Number(l.person_id) === ids["Member Two"]), "the links are derived from stored participants even when the budget ran out");
    await stop();
    const stop2 = await fake("nokey");
    const db2 = cloneDb("stm_eg_nokey"); const sql2 = open(db2); await seed(sql2);
    await sql2`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const r2 = await run(db2, "fec_member_committees", { FEC_MEMBER_NOKEY_LIMIT: "3" });
    const s2 = await lastStats(sql2, "fec_member_committees");
    check(r2.code === 1 && s2.status === "failed", `history answers without jfc_committee: failed (${s2.status}, exit ${r2.code})`);
    check((await sql2`select count(*)::int as n from jfc_participants`)[0].n === 0 && (await sql2`select count(*)::int as n from jfc_checked`)[0].n === 0 && (await sql2`select count(*)::int as n from member_committees where role = 'jfc'`)[0].n === 0, "nothing written or marked");
    await stop2();
  }

  // 8 pull
  {
    console.log("\n# 8 pull");
    const db = cloneDb("stm_eg_pull"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const stop = await fake("ok");
    await run(db, "fec_member_committees");
    const r = await run(db, "fec_employer_totals");
    const s = await lastStats(sql, "fec_employer_totals");
    const got = (await sql`select committee_fec_id from employer_gift_checked order by 1`).map((x) => x.committee_fec_id);
    check(r.code === 0 && ["C00900001", "C00900002", "C00900006"].every((c) => got.includes(c)), `employer totals reads JFC committees of one member and of several (${got.join(",")})`);
    check(s.stats.committees_checked === got.length && got.length === 9, `every committee in member_committees is read once: 4 principal + 2 leadership + 3 JFC = 9 (${got.length})`);
    await stop();
  }

  // 9 turn of a cycle: no cycle set, so the job reads readingCycle() and tops up the cycle before it
  {
    console.log("\n# 9 turn of a cycle");
    const now = new Date(), y = now.getUTCFullYear();
    const main = y % 2 === 1 && now.getUTCMonth() < 3 ? y - 1 : (y % 2 === 0 ? y : y + 1);
    const before = main - 2;
    const db = cloneDb("stm_eg_turn"); const sql = open(db); await seed(sql);
    await sql`insert into member_committees (committee_fec_id, person_id, role, source) select fec_id, person_id, 'principal', 'committees' from committees on conflict do nothing`;
    const all = (await sql`select distinct committee_fec_id from member_committees order by 1`).map((x) => x.committee_fec_id);
    // the cycle before: read in full for all but the last committee, whose first read stopped halfway
    for (const c of all.slice(0, -1)) await sql`insert into employer_gift_checked (committee_fec_id, cycle, status, pages_read, pages_total, rows, last_full_at) values (${c}, ${before}, 'complete', 1, 1, 0, now())`;
    const late = all[all.length - 1];
    await sql`insert into employer_gift_checked (committee_fec_id, cycle, status, pages_read, pages_total, rows, checked_at) values (${late}, ${before}, 'partial', 1, 3, 100, now())`;
    // the main cycle: one committee's first read stopped halfway just now; it must not wait behind the others
    await sql`insert into employer_gift_checked (committee_fec_id, cycle, status, pages_read, pages_total, rows, checked_at) values (${all[0]}, ${main}, 'partial', 1, 3, 100, now())`;
    const stop = await fake("ok");
    const r = await run(db, "fec_employer_totals", { FEC_EMPLOYER_CYCLE: "" });
    const s = await lastStats(sql, "fec_employer_totals");
    check(r.code === 0 && s.stats.cycle === main && s.stats.only_missing === false, `with no cycle set the main pass reads the ${main} cycle (${s.stats.cycle})`);
    check(s.stats.top_up?.cycle === before && s.stats.top_up?.checked === 1 && s.stats.top_up?.queued === 1, `the cycle before (${before}) is topped up for the one committee never read in full (${JSON.stringify(s.stats.top_up)})`);
    const lateRow = (await sql`select status, (last_full_at is not null) as full from employer_gift_checked where committee_fec_id = ${late} and cycle = ${before}`)[0];
    check(["complete", "capped", "empty"].includes(lateRow?.status) && lateRow.full, `that committee is now read in full for ${before} (${lateRow?.status})`);
    const mainRows = await sql`select committee_fec_id, status from employer_gift_checked where cycle = ${main}`;
    check(mainRows.length === all.length && mainRows.every((x) => x.status !== "partial"), `every committee is read for ${main}, the stopped one included (${mainRows.length} of ${all.length})`);
    const untouched = (await sql`select count(*)::int as n from employer_gift_checked where cycle = ${before} and status = 'complete' and rows = 0`)[0].n;
    check(untouched === all.length - 1, `committees already read in full for ${before} are not read again (${untouched})`);
    // a second run has nothing to top up
    const r2 = await run(db, "fec_employer_totals", { FEC_EMPLOYER_CYCLE: "" });
    const s2 = await lastStats(sql, "fec_employer_totals");
    check(r2.code === 0 && s2.stats.top_up == null && s2.stats.committees_checked === 0, `a second run tops up nothing and re-reads nothing (${s2.stats.committees_checked})`);
    // a cycle this site never loaded is not started by the top-up
    await sql`delete from employer_gift_checked where cycle = ${before}`;
    const r3 = await run(db, "fec_employer_totals", { FEC_EMPLOYER_CYCLE: "" });
    const s3 = await lastStats(sql, "fec_employer_totals");
    check(r3.code === 0 && s3.stats.top_up == null && (await sql`select count(*)::int as n from employer_gift_checked where cycle = ${before}`)[0].n === 0, "a cycle that was never loaded is not started by the top-up");
    await stop();
  }
} finally {
  for (const s of sqls) await s.end({ timeout: 2 }).catch(() => {});
  for (const n of ["members", "totals", "budget", "noshape", "down", "limited", "jfcbudget", "nokey", "pull", "turn"]) { try { execFileSync("dropdb", ["--if-exists", `stm_eg_${n}`], { env: pgEnv }); } catch { /* ignore */ } }
}
console.log(`\n${checks - failures} of ${checks} checks pass`);
process.exit(failures ? 1 : 0);
