// Offline tests for the Form 4 footnote re-read, and an end-to-end run against a fake SEC when a
// LOCAL database is given (its own filings, deleted afterwards). Run:
//   npx tsx --test ingest/src/sources/sec_form4_notes.test.ts
//   STM_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5433/stm npx tsx --test ingest/src/sources/sec_form4_notes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseForm4Xml } from "./sec_form4.js";
import { mergeNotes, notesUrl } from "./sec_form4_notes.js";
import { fakeNotesXml } from "../../../scripts/fake-edgar-notes.mjs";

const READ_AT = "2027-01-02T00:00:00.000Z";
const parsed = parseForm4Xml(fakeNotesXml());
const stored = () => ({
  accession: "a", footnotes: [] as string[], aff10b5One: false,
  transactions: [
    { code: "P", shares: 1000, price: 10, isDerivative: false },
    { code: "P", shares: 250, price: 8.5, isDerivative: false },
    { code: "M", shares: 250, price: 0, isDerivative: true },
  ],
});

test("mergeNotes adds ids and row fields when the rows agree, and does not touch its input", () => {
  const input = stored();
  const m = mergeNotes(input, parsed, READ_AT);
  assert.equal(m.matched, true);
  assert.equal(m.withNoteIds, true);
  const p = m.payload as ReturnType<typeof stored> & Record<string, any>;
  assert.deepEqual(p.footnoteIds, ["F1", "F2"]);
  assert.equal(p.footnotes.length, 2);
  assert.equal(p.notesReadAt, READ_AT);
  assert.deepEqual(p.transactions.map((t: any) => t.noteIds), [["F1"], ["F2"], ["F2"]]);
  assert.deepEqual(p.transactions.map((t: any) => t.exercisePrice), [null, null, 8.5]);
  assert.deepEqual(p.transactions.map((t: any) => t.underlyingShares), [null, null, 250]);
  assert.equal((p.transactions[0] as any).price, 10);
  assert.deepEqual(input, stored());
});

test("mergeNotes keeps a stored footnote list that equals the parsed one", () => {
  const m = mergeNotes({ ...stored(), footnotes: [...parsed.footnotes] }, parsed, READ_AT);
  assert.equal(m.matched, true);
  assert.deepEqual(m.payload.footnotes, parsed.footnotes);
});

test("mergeNotes marks a mismatch and changes nothing else: count, code, shares or notes differ", () => {
  const cases = [
    { ...stored(), transactions: stored().transactions.slice(1) },
    { ...stored(), transactions: stored().transactions.map((t, i) => (i === 0 ? { ...t, code: "S" } : t)) },
    { ...stored(), transactions: stored().transactions.map((t, i) => (i === 1 ? { ...t, shares: 251 } : t)) },
    { ...stored(), footnotes: ["some other note"] },
    { accession: "a" },
  ];
  for (const c of cases) {
    const m = mergeNotes(c, parsed, READ_AT);
    assert.equal(m.matched, false);
    assert.deepEqual(m.payload, { ...c, notesReadAt: READ_AT, notesMismatch: true });
  }
});

test("notesUrl: the stored XML address, else the full submission, on the configured host", () => {
  const base = "http://fake";
  const acc = "0000000000-26-000001";
  assert.equal(notesUrl({ sourceUrl: "https://www.sec.gov/Archives/edgar/data/5/000000000026000001/form4.xml", accession: acc, cik: "0000000009" }, base), "http://fake/Archives/edgar/data/5/000000000026000001/form4.xml");
  assert.equal(notesUrl({ sourceUrl: `https://www.sec.gov/Archives/edgar/data/5/000000000026000001/${acc}-index.htm`, accession: acc, cik: "0000000009" }, base), `http://fake/Archives/edgar/data/5/${acc}.txt`);
  assert.equal(notesUrl({ sourceUrl: null, accession: acc, cik: "0000000009" }, base), `http://fake/Archives/edgar/data/9/${acc}.txt`);
  assert.equal(notesUrl({ sourceUrl: null, accession: acc, cik: null }, base), null);
});

// ── end to end: fake SEC + local database ───────────────────────────────────────────────────
const DB = process.env.STM_TEST_DATABASE_URL ?? "";
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(DB);

test("the job fills payloads only, marks a 404 and a mismatch, and asks nothing twice", { skip: !local && "set STM_TEST_DATABASE_URL to a local database" }, async (t) => {
  const port = 4391;
  const server = spawn(process.execPath, [fileURLToPath(new URL("../../../scripts/fake-edgar-notes.mjs", import.meta.url)), String(port)], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  await new Promise<void>((resolve, reject) => { server.stdout!.once("data", () => resolve()); server.once("exit", () => reject(new Error("fake SEC did not start"))); });
  process.env.DATABASE_URL = DB;
  process.env.SEC_EDGAR_BASE = `http://127.0.0.1:${port}`;

  const { getDb, closeDb } = await import("../lib/db.js");
  const sql = getDb();
  const mine = "9999999999-27-%";
  const cleanup = () => sql`delete from filings where external_id like ${mine}`;
  await cleanup();
  t.after(async () => { await cleanup(); await closeDb(); });
  // The job runs with a limit of 3 and these three are the newest purchases in the queue, so it
  // touches no filing the database already held.
  const add = async (n: number, day: string, payload: object) => {
    const acc = `9999999999-27-00000${n}`;
    const url = `https://www.sec.gov/Archives/edgar/data/1/999999999927${String(n).padStart(6, "0")}/${acc}-index.htm`;
    const [f] = await sql`insert into filings (source, external_id, filed_at, source_url, payload, is_published) values ('sec_form4', ${acc}, ${day}, ${url}, ${sql.json(payload as never)}, false) returning id`;
    await sql`insert into transactions (filing_id, side, txn_code, is_derivative, shares) values (${f!.id}, 'buy', 'P', false, 1000)`;
    return Number(f!.id);
  };
  const ok = await add(1, "2099-01-03", stored());
  const gone = await add(2, "2099-01-02", stored());
  const changed = await add(3, "2099-01-01", { ...stored(), transactions: [] });
  process.env.SEC_NOTES_LIMIT = "3";
  const before = await sql`select * from transactions where filing_id in ${sql([ok, gone, changed])} order by id`;

  // A child process: sec_form4 reads SEC_EDGAR_BASE once, when it is first imported (above).
  const out = await new Promise<string>((resolve, reject) => {
    const job = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./sec_form4_notes.ts", import.meta.url))], { env: process.env });
    let text = "";
    job.stdout.on("data", (d) => (text += d));
    job.stderr.on("data", (d) => (text += d));
    job.on("exit", (code) => (code === 0 ? resolve(text) : reject(new Error(text))));
  });
  assert.match(out, /read 2, updated 1, mismatched 1, missing 1, with note ids 1/);

  const rows = await sql`select id::int as id, payload, is_published, scope from filings where id in ${sql([ok, gone, changed])}`;
  const by = new Map(rows.map((r) => [r.id as number, r]));
  assert.deepEqual(by.get(ok)!.payload.footnoteIds, ["F1", "F2"]);
  assert.equal(by.get(gone)!.payload.notesMissing, true);
  assert.equal(by.get(changed)!.payload.notesMismatch, true);
  assert.equal(by.get(ok)!.is_published, false);
  assert.deepEqual(await sql`select * from transactions where filing_id in ${sql([ok, gone, changed])} order by id`, before);

  const counts = (await (await fetch(`http://127.0.0.1:${port}/__stats`)).json()) as Record<string, number>;
  assert.deepEqual(Object.values(counts), [1, 1, 1]);
});
