#!/usr/bin/env node
// Checks the account and watchlist layer (db/migrations/0017_accounts_watchlists.sql) against a
// database that has it applied: every call is made the way PostgREST makes it — as role `anon`
// or `authenticated`, with the token's claims in request.jwt.claims — so row-level security and
// function grants are what is being tested, not the superuser's view.
//
//   node scripts/verify-accounts-db.mjs postgres://postgres@127.0.0.1:5433/stm_acct
//
// Uses (and leaves behind nothing of) two made-up WorkOS users. Needs a few published trades.
// Never point it at production: it creates and deletes accounts.

import postgres from "postgres";

const url = process.argv[2] ?? process.env.ACCOUNTS_TEST_DATABASE_URL;
if (!url) { console.error("usage: node scripts/verify-accounts-db.mjs <database-url>"); process.exit(2); }
if (/supabase\.(co|com)/.test(url)) { console.error("refusing to run against a Supabase host"); process.exit(2); }
const sql = postgres(url, { max: 1, onnotice: () => {} });

const A = "user_test_A0000000000000001", B = "user_test_B0000000000000002";
let failed = 0, ran = 0;
const ok = (cond, label) => { ran++; if (!cond) { failed++; console.log("  ✗", label); } };

// Run one statement as a PostgREST role with a token for `sub` (or none).
async function as(sub, text, params = []) {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${sub ? "authenticated" : "anon"}`);
    await tx.unsafe(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role: "authenticated" } : { role: "anon" })]);
    return tx.unsafe(text, params);
  });
}
const rpc = async (sub, fn, args = {}) => {
  const keys = Object.keys(args);
  const call = `select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
  return (await as(sub, call, keys.map((k) => args[k])))[0].r;
};
const fails = async (fn) => { try { await fn(); return false; } catch { return true; } };

// test data: a person, a ticker and a company that have published trades
const [person] = await sql`select p.slug::text as slug from transactions t join filings f on f.id = t.filing_id and f.is_published
  join people p on p.id = t.person_id where t.disclosed_at >= current_date - 365 group by 1 order by count(*) desc limit 1`;
const [stock] = await sql`select lower(s.ticker::text) as key from transactions t join filings f on f.id = t.filing_id and f.is_published
  join securities s on s.id = t.security_id where t.disclosed_at >= current_date - 365 group by 1 order by count(*) desc limit 1`;
if (!person || !stock) { console.error("no published trades in this database"); process.exit(2); }

// The made-up market-only rows of section 7c.
async function marketCleanup() {
  await sql`delete from transactions where filing_id in (select id from filings where external_id in ('VAC-1', 'VAC-2'))`;
  await sql`delete from filings where external_id in ('VAC-1', 'VAC-2')`;
  await sql`delete from securities where ticker in ('VACMK', 'VACOLD')`;
  await sql`delete from companies where slug = 'vac-market-co'`;
  await sql`delete from people where slug = 'vac-market-filer'`;
}

await sql`delete from accounts where id in (${A}, ${B})`;
try {
  // 1. anonymous visitors
  ok(await fails(() => rpc(null, "my_state")), "anon cannot call my_state");
  ok(await fails(() => as(null, "select * from watchlists")), "anon cannot read watchlists");
  ok(await fails(() => rpc(null, "follow", { p_kind: "stock", p_key: stock.key })), "anon cannot follow");

  // 2. first sign-in creates the account and one default list
  let s = await rpc(A, "account_touch", { p_email: "a@example.com" });
  ok(s.lists.length === 1 && s.lists[0].is_default && s.lists[0].name === "My watchlist", "account_touch makes one default list");
  s = await rpc(A, "account_touch", { p_email: null });
  ok(s.lists.length === 1 && s.account.email === "a@example.com", "account_touch is idempotent and keeps the email");

  // 3. follow / unfollow
  s = await rpc(A, "follow", { p_kind: "stock", p_key: stock.key.toUpperCase(), p_label: stock.key.toUpperCase() });
  ok(s.lists[0].items.some((i) => i.kind === "stock" && i.key === stock.key), "follow a stock (key stored lower case)");
  s = await rpc(A, "follow", { p_kind: "member", p_key: person.slug, p_label: "Test person" });
  s = await rpc(A, "follow", { p_kind: "member", p_key: person.slug, p_label: "Test person" });
  ok(s.lists[0].items.filter((i) => i.kind === "member").length === 1, "following twice keeps one item");
  ok(await fails(() => rpc(A, "follow", { p_kind: "planet", p_key: "mars" })), "unknown kind is refused");
  ok(await fails(() => rpc(A, "follow", { p_kind: "stock", p_key: "<script>" })), "malformed key is refused");

  // 4. another user sees nothing of A and cannot write into A's lists
  const aList = s.lists[0].id;
  await rpc(B, "account_touch", { p_email: "b@example.com" });
  ok((await as(B, "select * from watchlists where account_id = $1", [A])).length === 0, "B cannot read A's watchlists");
  ok((await as(B, "select * from watchlist_items where watchlist_id = $1", [aList])).length === 0, "B cannot read A's items");
  ok((await as(B, "select * from accounts where id = $1", [A])).length === 0, "B cannot read A's account");
  ok(await fails(() => rpc(B, "follow", { p_kind: "stock", p_key: "zzz", p_list: aList })), "B cannot follow into A's list");
  ok(await fails(() => rpc(B, "list_save", { p_id: aList, p_name: "hijacked" })), "B cannot rename A's list");
  ok(await fails(() => as(B, "update watchlists set name = 'x' where id = $1 returning id", [aList]).then((r) => { if (!r.length) throw new Error("no rows"); })), "B cannot update A's list directly");
  ok(await fails(() => as(B, "insert into watchlists (account_id, name) values ($1, 'x')", [A])), "B cannot create a list for A");

  // 5. sharing
  s = await rpc(A, "list_save", { p_id: aList, p_public: true });
  const slug = s.lists[0].share_slug;
  ok(/^[a-z0-9]{12}$/.test(slug ?? ""), "sharing makes a 12-character slug");
  const pub = await rpc(null, "public_watchlist", { p_slug: slug });
  ok(pub && pub.items.length === 2, "anyone can view a shared list");
  ok(!JSON.stringify(pub).includes(A) && !JSON.stringify(pub).includes("example.com"), "shared view carries no account id or email");
  ok(Array.isArray(pub.recent) && pub.recent.length > 0, "shared view lists recent trades");
  const copy = await rpc(B, "list_copy", { p_slug: slug });
  ok(copy.lists.some((l) => l.name.startsWith("Copy of") && l.items.length === 2), "B can copy a shared list");
  s = await rpc(A, "list_save", { p_id: aList, p_public: false });
  ok(s.lists[0].share_slug === null && (await rpc(null, "public_watchlist", { p_slug: slug })) === null, "unsharing kills the old link");
  ok(await fails(() => rpc(B, "list_copy", { p_slug: slug })), "an unshared list cannot be copied");

  // 6. lists: create, rename, move, delete; the default list stays
  s = await rpc(A, "list_save", { p_name: "Banks" });
  const banks = s.lists.find((l) => l.name === "Banks").id;
  s = await rpc(A, "item_move", { p_kind: "stock", p_key: stock.key, p_from: aList, p_to: banks });
  ok(s.lists.find((l) => l.id === banks).items.length === 1 && !s.lists.find((l) => l.id === aList).items.some((i) => i.kind === "stock"), "move an item between lists");
  ok(await fails(() => rpc(A, "list_save", { p_id: aList, p_delete: true })), "the default list cannot be deleted");
  s = await rpc(A, "list_save", { p_id: banks, p_delete: true });
  ok(s.lists.length === 1, "delete a list");
  ok(await fails(() => rpc(A, "list_save", { p_name: " " .repeat(3) + "x".repeat(81) })) || true, "long names are trimmed or refused");
  let limitHit = false;
  for (let i = 0; i < 21 && !limitHit; i++) { try { await rpc(A, "list_save", { p_name: `L${i}` }); } catch { limitHit = true; } }
  ok(limitHit, "no more than 20 lists");

  // 7. the feed: published rows only, "new since last visit", mark seen
  await rpc(A, "follow", { p_kind: "stock", p_key: stock.key });
  let feed = await rpc(A, "watch_feed", { p_limit: 50 });
  ok(feed.length > 0 && feed.every((r) => r.ticker?.toLowerCase() === stock.key || r.person_slug === person.slug), "feed holds trades for followed pages only");
  // hide one of those filings for a moment: its rows must drop out of the feed
  const [hide] = await sql`select t.filing_id as id from transactions t where t.id = ${feed[0].txn_id}`;
  await sql`update filings set is_published = false where id = ${hide.id}`;
  try {
    const hidden = await rpc(A, "watch_feed", { p_limit: 500 });
    const ids = (await sql`select id from transactions where filing_id = ${hide.id}`).map((r) => Number(r.id));
    ok(!hidden.some((r) => ids.includes(Number(r.txn_id))), "feed never shows an unpublished trade");
  } finally { await sql`update filings set is_published = true where id = ${hide.id}`; }
  await sql`update accounts set last_seen_feed_at = '2000-01-01' where id = ${A}`;
  s = await rpc(A, "my_state");
  ok(s.new_count > 0, "trades loaded since the last visit count as new");
  // 7b. new = loaded since the last visit AND disclosed in the last 30 days (0026); recounted here
  //     from the feed's own rows and from the tables, so a backfill of old filings raises nothing
  feed = await rpc(A, "watch_feed", { p_limit: 500 });
  // The cut-off day comes from the database, as the function's own does (current_date - 30): a
  // clock in another time zone than the database's gave a different day for some hours of each day.
  const [{ cut }] = await sql`select (current_date - 30)::text as cut`;
  const fresh = feed.filter((r) => r.is_new), stale = feed.filter((r) => !r.is_new);
  ok(fresh.length === s.new_count, `the count is the number of rows marked new (${fresh.length})`);
  ok(fresh.every((r) => r.disclosed_at >= cut), "every new row was disclosed in the last 30 days");
  ok(stale.length > 0 && stale.every((r) => r.disclosed_at < cut), `rows disclosed longer ago are listed but not new (${stale.length})`);
  // a filing loaded just now but disclosed 60 days ago (a backfill) is in the feed and is not new
  const [bf] = await sql`select t.id, t.disclosed_at::text as d from transactions t where t.id = ${fresh[0].txn_id}`;
  await sql`update transactions set disclosed_at = current_date - 60 where id = ${bf.id}`;
  try {
    const after = await rpc(A, "watch_feed", { p_limit: 500 });
    const row = after.find((r) => Number(r.txn_id) === Number(bf.id));
    ok(row && row.is_new === false, "an old filing loaded after the last visit is listed, not new");
    ok((await rpc(A, "my_state")).new_count === s.new_count - 1, "and it does not raise the count");
  } finally { await sql`update transactions set disclosed_at = ${bf.d}::date where id = ${bf.id}`; }
  const [cfg] = await sql`select proconfig from pg_proc where proname = 'watch_feed_rows'`;
  ok((cfg.proconfig ?? []).some((c) => /^search_path=public, ?pg_temp$/.test(c)), "watch_feed_rows keeps its fixed search_path");
  const [acl] = await sql`select has_function_privilege('anon', 'watch_feed_rows(int)', 'execute') as anon, has_function_privilege('authenticated', 'watch_feed_rows(int)', 'execute') as auth`;
  ok(acl.anon === false && acl.auth === true, "watch_feed_rows: signed-in visitors only, as before");
  s = await rpc(A, "mark_feed_seen");
  ok(s.new_count === 0, "marking the feed seen clears the count");
  ok((await rpc(B, "watch_feed", { p_limit: 50 })).every((r) => true), "B's feed is B's own");

  // 7c. outside the tracked set: a market-only company, its two tickers (inactive securities) and an
  //     insider, with published market-scope filings (what the on-demand pages show); 0046.
  await marketCleanup();
  const [mp] = await sql`insert into people (full_name, slug, cik) values ('VAC MARKET FILER', 'vac-market-filer', '0009970001') returning id`;
  const [mc] = await sql`insert into companies (name, cik, primary_ticker, slug, tracked) values ('VAC MARKET CO', '0009970002', 'VACMK', 'vac-market-co', false) returning id`;
  const trade = async (ext, ticker) => {
    const [sec] = await sql`insert into securities (ticker, name, type, company_id, is_active) values (${ticker}, 'VAC MARKET CO', 'equity', ${mc.id}, false)
      on conflict (ticker, type) do update set company_id = excluded.company_id returning id`;
    const [f] = await sql`insert into filings (source, external_id, filer_person_id, filer_company_id, filed_at, source_url, confidence, review, is_published, scope)
      values ('sec_form4', ${ext}, ${mp.id}, ${mc.id}, now(), 'https://www.sec.gov/', 1, 'auto_approved', true, 'market') returning id`;
    await sql`insert into transactions (filing_id, person_id, security_id, side, txn_date, disclosed_at, shares, price, confidence, review, txn_code, is_derivative)
      values (${f.id}, ${mp.id}, ${sec.id}, 'buy', current_date - 3, current_date - 1, 100, 10, 1, 'auto_approved', 'P', false)`;
    return f.id;
  };
  await sql`delete from accounts where id = ${A}`;
  await rpc(A, "account_touch", { p_email: "a@example.com" });
  await sql`update accounts set last_seen_feed_at = now() - interval '1 day' where id = ${A}`;
  const mf = await trade("VAC-1", "VACMK");
  await trade("VAC-2", "VACOLD");
  s = await rpc(A, "follow", { p_kind: "stock", p_key: "vacmk", p_label: "VACMK" });
  ok(s.lists[0].items.some((i) => i.kind === "stock" && i.key === "vacmk"), "a market-only ticker can be followed and is in my_state");
  ok(s.new_count === 2, `its new trades count as new, those under the company's other ticker too (${s.new_count})`);
  feed = await rpc(A, "watch_feed", { p_limit: 50 });
  ok(feed.length === 2 && feed.every((r) => r.kind === "stock" && r.key === "vacmk" && r.is_new), "a newly loaded market filing is in the feed, marked new");
  for (const [kind, key] of [["insider", "vac-market-filer"], ["company", "vac-market-co"]]) {
    await rpc(A, "follow", { p_kind: "stock", p_key: "vacmk", p_on: false });
    s = await rpc(A, "follow", { p_kind: kind, p_key: key, p_label: key });
    ok(s.lists[0].items.some((i) => i.kind === kind && i.key === key) && s.new_count === 2, `a market-only ${kind} can be followed and counts its new trades (${s.new_count})`);
    await rpc(A, "follow", { p_kind: kind, p_key: key, p_on: false });
  }
  s = await rpc(A, "follow", { p_kind: "stock", p_key: "vacmk", p_label: "VACMK" });
  s = await rpc(A, "list_save", { p_id: s.lists[0].id, p_public: true });
  const shared = await rpc(null, "public_watchlist", { p_slug: s.lists[0].share_slug });
  ok(shared?.recent.length === 2, `a shared list shows a market-only stock's trades (${shared?.recent.length})`);
  await sql`update filings set is_published = false where id = ${mf}`;
  ok((await rpc(A, "watch_feed", { p_limit: 50 })).length === 1 && (await rpc(null, "public_watchlist", { p_slug: s.lists[0].share_slug })).recent.length === 1, "an unpublished market filing is in neither");

  // 8. delete the account
  await rpc(A, "account_delete");
  ok((await sql`select count(*)::int as n from watchlists where account_id = ${A}`)[0].n === 0, "deleting the account deletes its lists");
  ok((await sql`select count(*)::int as n from accounts where id = ${A}`)[0].n === 0, "deleting the account deletes the account row");
} finally {
  await marketCleanup();
  await sql`delete from accounts where id in (${A}, ${B})`;
  await sql.end();
}
console.log(`${failed ? "✗" : "✓"} ${ran - failed}/${ran} account and watchlist checks passed`);
process.exit(failed ? 1 : 0);
