// History mode of the bulk loader (scope 'history', migration 0050) and the footnotes both modes
// load. Offline:
//   npx tsx --test ingest/src/sources/sec_form4_bulk_history.test.ts
// With HISTORY_DB=postgres://postgres@127.0.0.1:5433/<scratch copy of the local database, 0050
// applied> the end-to-end test runs too. It writes to that database: never point it elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FORM4_FLOOR, classifyTrades, isRealBuy } from "@stm/shared";
import {
  readQuarter, toPayload, footnoteRefIds, quarterOf, quarterBounds, historyRange, historySlug, ingestSecForm4Bulk,
  HISTORY_SCOPE, FOOTNOTE_TABLE, FOOTNOTE_COLUMNS, FOOTNOTE_REF_SUFFIX, ORIGINAL_DATE_COLUMNS, EXERCISE_PRICE_COLUMN, UNDERLYING_SHARES_COLUMN,
  type BulkFiling,
} from "./sec_form4_bulk.js";
import { classInput, type Form4Row } from "../lib/form4class.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "fixtures", "form345history");
const Q2 = path.join(ROOT, "2024q2_form345"), Q3 = path.join(ROOT, "2024q3_form345");
const history = { floor: "0000-00-00", before: FORM4_FLOOR, amendments: true, skip: () => false };
const EX = "0009000001-24-000001", ESPP = "0009000002-24-000001", BUY = "0009000003-24-000001", AMD = "0009000003-24-000002";

test("constants of the data set layout", () => {
  assert.equal(HISTORY_SCOPE, "history");
  assert.equal(FOOTNOTE_TABLE, "FOOTNOTES");
  assert.deepEqual(FOOTNOTE_COLUMNS, ["ACCESSION_NUMBER", "FOOTNOTE_ID", "FOOTNOTE_TXT"]);
  assert.equal(FOOTNOTE_REF_SUFFIX, "_FN");
  assert.deepEqual(ORIGINAL_DATE_COLUMNS, ["DATE_OF_ORIG_SUB"]);
  assert.equal(EXERCISE_PRICE_COLUMN, "CONV_EXERCISE_PRICE");
  assert.equal(UNDERLYING_SHARES_COLUMN, "UNDLYNG_SEC_SHARES");
});

test("quarters, ranges, footnote references and history slugs", () => {
  assert.deepEqual(footnoteRefIds("F1, F2;f3  F4"), ["F1", "F2", "F3", "F4"]);
  assert.deepEqual(footnoteRefIds(""), []);
  assert.equal(quarterOf("2025q3_form345"), "2025q3");
  assert.equal(quarterOf("stray"), null);
  assert.deepEqual(quarterBounds("2024q4"), { start: "2024-10-01", next: "2025-01-01" });
  assert.equal(historyRange({}), null);
  assert.equal(historyRange({ BULK_SCOPE: "market" }), null);
  assert.deepEqual(historyRange({ BULK_SCOPE: "history", BULK_FROM: "2020Q4", BULK_TO: "2025q3" }), { from: "2020q4", to: "2025q3" });
  assert.throws(() => historyRange({ BULK_SCOPE: "history", BULK_FROM: "2020q4" }), /BULK_TO/);
  assert.throws(() => historyRange({ BULK_SCOPE: "history", BULK_FROM: "2025q1", BULK_TO: "2024q1" }), /after/);
  assert.throws(() => historyRange({ BULK_SCOPE: "older" }), /BULK_SCOPE/);
  assert.equal(historySlug("jane-doe", "0000000007"), "jane-doe-0000000007");
  assert.equal(historySlug("cik-0000000007", "0000000007"), "cik-0000000007");
});

test("history reading: pre-floor filings only, 4/A kept with the original's date; market reading drops 4/A", async () => {
  const q2 = await readQuarter(Q2, history);
  assert.equal(q2.filings.length, 3);
  assert.equal(q2.stats.postFloorDropped, 1);
  const q3 = await readQuarter(Q3, history);
  const a = toPayload(q3.filings.find((f) => f.accession === AMD)!) as Record<string, unknown>;
  assert.equal(a.amendment, true);
  assert.equal(a.originalFiled, "2024-06-10");
  assert.equal(q3.stats.originalDateColumn, "DATE_OF_ORIG_SUB");
  assert.equal(q3.stats.noFootnoteTable, true, "a quarter without the footnote file loads, and says so");
  assert.equal("footnoteIds" in a, false);
  assert.equal((await readQuarter(Q3, { floor: FORM4_FLOOR, skip: () => false })).filings.length, 0);
});

test("footnotes: texts in id order, ids per row, exercise price and underlying shares", async () => {
  const { filings, stats } = await readQuarter(Q2, history);
  const p = (acc: string) => toPayload(filings.find((f) => f.accession === acc)!);
  const buy = p(BUY) as { footnotes: string[]; footnoteIds?: string[]; transactions: { noteIds?: string[] }[] };
  assert.deepEqual(buy.footnoteIds, ["F1", "F2"]);
  assert.equal(buy.footnotes[0], "The price is a weighted average.");
  assert.deepEqual(buy.transactions[0]!.noteIds, ["F1", "F2"]);
  assert.match(p(ESPP).footnotes[0]!, /Company's Employee Stock Purchase Plan/);
  const deriv = p(EX).transactions[1] as unknown as Record<string, unknown>;
  assert.equal(deriv.exercisePrice, 4);
  assert.equal(deriv.underlyingShares, 5000);
  assert.deepEqual(stats.fnColumns, ["CONV_EXERCISE_PRICE_FN", "TRANS_PRICEPERSHARE_FN", "TRANS_SHARES_FN"]);
  assert.equal(stats.withFootnotes, 3);
  assert.equal(stats.noteIdsOnRows, 4);
});

test("proof: a loaded option exercise, ESPP purchase and normal purchase classify as exercise, espp, real buy", async () => {
  const { filings } = await readQuarter(Q2, history);
  const rows: Form4Row[] = [];
  const payloads = filings.map((f: BulkFiling, i) => {
    const p = toPayload(f);
    for (const t of p.transactions) rows.push({ id: rows.length + 1, filing_id: i + 1, person_id: Number(f.owner!.cik), security_id: 1,
      txn_code: t.code, is_derivative: t.isDerivative, txn_date: t.date, shares: t.shares, price: t.price, is_10b5_1: f.aff10b5One });
    return { id: i + 1, footnotes: p.footnotes, footnote_ids: (p as { footnoteIds?: string[] }).footnoteIds, transactions: p.transactions };
  });
  const input = classInput(rows, payloads);
  const labels = classifyTrades(input.rows, { notes: input.notes });
  const labelOf = (acc: string) => labels.get(rows.find((r) => r.filing_id === filings.findIndex((f) => f.accession === acc) + 1 && r.txn_code === "P")!.id)!;
  assert.equal(labelOf(EX).excl, "option_exercise");
  assert.equal(labelOf(ESPP).excl, "espp");
  assert.equal(isRealBuy({ cls: labelOf(BUY) }), true);
});

// ── end to end, on a scratch database ──────────────────────────────────────────────────────
const DB = process.env.HISTORY_DB;
// A path built at run time, so that type-checking this package does not follow it into the web package.
const web = (name: string) => import(`../../../web/src/lib/${name}.js`);

test("end to end: history is stored and nothing a visitor sees changes", { skip: DB ? false : "HISTORY_DB not set" }, async () => {
  assert.match(DB!, /@127\.0\.0\.1:5433\/(?!stm$)\w+$/, "a scratch database on the local server only");
  process.env.DATABASE_URL = DB;
  const { getDb, closeDb } = await import("../lib/db.js");
  const sql = getDb();
  const load = async (env: Record<string, string>) => {
    for (const k of ["BULK_SCOPE", "BULK_FROM", "BULK_TO"]) delete process.env[k];
    Object.assign(process.env, env);
    return ingestSecForm4Bulk();
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bulk-history-"));
  try {
    // market-scope pages to protect: today's loader on today's fixture
    const m = await load({ SEC_BULK_DIR: path.join(HERE, "fixtures", "form345") });
    assert.equal(m.stats!["no_footnote_table"], 1);
    await sql`update filings set is_published = true where scope = 'market'`;
    await sql`select publish_approved_filings()`;

    // the history set: the fixtures plus old filings by companies and people that already have pages
    fs.cpSync(ROOT, tmp, { recursive: true });
    const known = await sql<{ cik: string; owner: string }[]>`
      select distinct on (c.tracked) c.cik, p.cik as owner from filings f join companies c on c.id = f.filer_company_id join people p on p.id = f.filer_person_id
       where f.source = 'sec_form4' and c.cik is not null and p.cik is not null order by c.tracked, f.id`;
    assert.ok(known.length >= 1);
    const add = (table: string, lines: string[][]) => fs.appendFileSync(path.join(tmp, "2024q2_form345", `${table}.tsv`), lines.map((l) => l.join("\t") + "\n").join(""));
    known.forEach((k, i) => {
      const acc = `0009000009-24-00000${i + 1}`;
      add("SUBMISSION", [[acc, "20-JUN-2024", "", "4", k.cik, "AN OLD NAME", `OLDSYM${i}`, "0"]]);
      add("REPORTINGOWNER", [[acc, k.owner, "Old Spelling", "Director", ""]]);
      add("NONDERIV_TRANS", [[acc, "18-JUN-2024", "P", "50", "", "9.00", "", "50", "D"]]);
    });

    const keys = async () => ({
      people: (await sql`select slug::text as k from people where slug is not null order by 1`).map((r) => String(r.k)),
      companies: (await sql`select slug::text as k from companies where slug is not null order by 1`).map((r) => String(r.k)),
      stocks: (await sql`select distinct lower(ticker::text) as k from securities order by 1`).map((r) => String(r.k)),
    });
    const before = await keys();
    const snapshot = async () => {
      const out: Record<string, unknown> = {};
      for (const t of ["site_filings", "site_people", "site_companies", "site_securities", "site_person_roles", "securities", "person_roles"]) {
        out[t] = (await sql.unsafe(`select count(*)::int as n, md5(coalesce(string_agg(x::text, ',' order by x.id), '')) as h from ${t} x`))[0];
      }
      out.published = (await sql`select count(*)::int as n from filings where is_published`)[0];
      // od_* as the Worker calls them, and with the floor wide open (anyone may pass p_floor)
      for (const floor of [FORM4_FLOOR, "1990-01-01"]) for (const any of [false, true]) {
        for (const [fn, list] of [["od_insider", before.people], ["od_company", before.companies], ["od_stock", before.stocks]] as const) {
          out[`${fn} ${floor} ${any}`] = (await sql.unsafe(`select k, md5(coalesce(${fn}(k, $2::boolean, $3::date)::text, '')) as h from unnest($1::text[]) k order by 1`, [list, any, floor])).map((r) => `${r.k}:${r.h}`);
        }
      }
      // the market sitemap queries themselves
      const { getMarketIndexable } = await web("market");
      out.sitemaps = await getMarketIndexable();
      return out;
    };
    const s0 = await snapshot();
    assert.ok((s0.sitemaps as { insiders: unknown[] }).insiders.length > 0, "the market pages are really there");

    const env = { SEC_BULK_DIR: tmp, BULK_SCOPE: "history", BULK_FROM: "2024q2", BULK_TO: "2024q3" };
    const r = await load(env);
    const st = r.stats as Record<string, unknown>;
    assert.equal(st["filings_history"], 5 + known.length);
    assert.equal(st["securities_created"], 0);
    assert.equal(st["amendments_labelled"], 1);
    assert.equal(st["amendments_unmatched"], 1);
    assert.equal(st["issuers_with_symbol_change"], 1);
    assert.equal(st["issuers_gone_quiet"], 1 + known.length);
    assert.equal(st["original_date_column"], "DATE_OF_ORIG_SUB");
    const [orig] = await sql`select payload->>'supersededBy' as by, (select count(*)::int from transactions t where t.filing_id = f.id) as n from filings f where external_id = ${BUY}`;
    assert.deepEqual({ ...orig }, { by: AMD, n: 1 });

    await sql`select publish_approved_filings()`;
    await sql`select promote_market_scope()`;
    assert.equal((await sql`select count(*)::int as n from filings where scope = 'history' and not is_published`)[0]!.n, 5 + known.length);
    await assert.rejects(async () => { await sql`update filings set is_published = true where scope = 'history'`; }, /filings_history_unpublished_check/);
    assert.deepEqual(await snapshot(), s0);

    // what exists only in history has no page
    const added = await keys();
    const fresh = (a: string[], b: string[]) => a.filter((k) => !b.includes(k));
    assert.equal(fresh(added.people, before.people).length, 3);
    for (const k of fresh(added.people, before.people)) assert.equal((await sql`select od_insider(${k}, false, '1990-01-01') as d`)[0]!.d, null, k);
    assert.equal(fresh(added.companies, before.companies).length, 2);
    for (const k of fresh(added.companies, before.companies)) assert.equal((await sql`select od_company(${k}, false, '1990-01-01') as d`)[0]!.d, null, k);

    const again = await load(env);
    assert.equal(again.rowsChanged, 0);
    assert.equal(again.stats!["amendments_labelled"], 0);

    // a newer filing for a company first seen in history brings the current name and ticker
    const [c] = await sql`select id, primary_ticker from companies where cik = '0009000001'`;
    assert.equal(c!.primary_ticker, null);
    await sql`insert into filings (source, external_id, filer_company_id, filed_at, confidence, review, scope, payload)
      values ('sec_form4', 'NEWER-1', ${c!.id}, '2026-11-02', 1, 'auto_approved', 'market', ${sql.json({ issuer: { name: "NEW NAME INC", ticker: "NEWH, NEWHW" } })})`;
    const [n] = await sql`select name, primary_ticker::text as t from companies where id = ${c!.id}`;
    assert.deepEqual({ ...n }, { name: "NEW NAME INC", t: "NEWH" });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    // the sitemap queries open the site's own connection; left open it keeps the test process alive
    const { flagshipSql } = await web("flagship");
    await flagshipSql()?.end();
    await closeDb();
  }
});
