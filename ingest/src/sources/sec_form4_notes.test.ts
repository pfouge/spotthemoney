// Offline tests for the Form 4 footnote re-read, and an end-to-end run against a fake SEC when a
// LOCAL database is given (its own filings, deleted afterwards). Run:
//   npx tsx --test ingest/src/sources/sec_form4_notes.test.ts
//   STM_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5433/stm npx tsx --test ingest/src/sources/sec_form4_notes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseForm4Xml } from "./sec_form4.js";
import { mergeNotes, notesUrl, pairRows, NOTES_MATCHER } from "./sec_form4_notes.js";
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
    assert.deepEqual(m.payload, { ...c, notesReadAt: READ_AT, notesMismatch: true, notesMatcher: NOTES_MATCHER });
  }
});

// ── rows stored in another order than the file's (filings from the SEC's quarterly data sets) ──
type Row = (typeof parsed)["transactions"][number];
const xmlRow = (o: Partial<Row>): Row => ({
  isDerivative: false, transactionDate: "2026-06-30", transactionCode: "S", transactionShares: 100, transactionPricePerShare: 10,
  sharesOwnedAfter: null, ownership: "D", noteIds: [], exercisePrice: null, underlyingShares: null, ...o,
});
const parsedWith = (transactions: Row[]) => ({ ...parsed, footnotes: ["one", "two"], footnoteIds: ["F1", "F2"], transactions }) as unknown as typeof parsed;

test("rows in another order are paired by what they state, and the stored order is kept", () => {
  // The file: exercise, then two sales. Stored: a sale first (the data set's order).
  const file = parsedWith([
    xmlRow({ transactionCode: "M", transactionShares: 37500, transactionPricePerShare: 13.34, noteIds: ["F1"] }),
    xmlRow({ transactionCode: "S", transactionShares: 14040, transactionPricePerShare: 118.67, noteIds: ["F2"] }),
    xmlRow({ transactionCode: "S", transactionShares: 37500, transactionPricePerShare: 118.75 }),
    xmlRow({ isDerivative: true, transactionCode: "M", transactionShares: 37500, transactionPricePerShare: 0, exercisePrice: 13.34, underlyingShares: 37500, noteIds: ["F1"] }),
  ]);
  const storedRows = [
    { code: "S", date: "2026-06-30", price: 118.75, shares: 37500, isDerivative: false },
    { code: "M", date: "2026-06-30", price: 13.34, shares: 37500, isDerivative: false },
    { code: "M", date: "2026-06-30", price: 0, shares: 37500, isDerivative: true },
    { code: "S", date: "2026-06-30", price: 118.67, shares: 14040, isDerivative: false },
  ];
  assert.deepEqual(pairRows(storedRows, file.transactions as never), [2, 0, 3, 1]);
  const m = mergeNotes({ accession: "a", footnotes: [], transactions: storedRows, notesMismatch: true, notesReadAt: "old" }, file, READ_AT);
  assert.equal(m.matched, true);
  const p = m.payload as Record<string, any>;
  assert.equal("notesMismatch" in p, false, "the old mark is taken off");
  assert.equal(p.notesMatcher, NOTES_MATCHER);
  assert.deepEqual(p.transactions.map((t: any) => [t.code, t.shares, t.isDerivative]), storedRows.map((t) => [t.code, t.shares, t.isDerivative]));
  assert.deepEqual(p.transactions.map((t: any) => t.noteIds), [[], ["F1"], ["F1"], ["F2"]]);
  assert.deepEqual(p.transactions.map((t: any) => t.exercisePrice), [null, null, 13.34, null]);
});

test("two rows of one size: the date, the price or the holding says which is which", () => {
  const file = parsedWith([
    xmlRow({ transactionDate: "2026-06-29", transactionPricePerShare: 11, sharesOwnedAfter: 900, noteIds: ["F1"] }),
    xmlRow({ transactionDate: "2026-06-30", transactionPricePerShare: 10, sharesOwnedAfter: 800, noteIds: ["F2"] }),
  ]);
  // Same code and share count in both positions: matcher 1 paired these by position and swapped the notes.
  const storedRows = [
    { code: "S", date: "2026-06-30", price: 10, shares: 100, isDerivative: false, sharesOwnedAfter: 800 },
    { code: "S", date: "2026-06-29", price: 11, shares: 100, isDerivative: false, sharesOwnedAfter: 900 },
  ];
  assert.deepEqual(pairRows(storedRows, file.transactions as never), [1, 0]);
  // A time zone on the file's date does not matter.
  const tz = parsedWith(file.transactions.map((t) => ({ ...t, transactionDate: `${t.transactionDate}-05:00` })));
  assert.deepEqual(pairRows(storedRows, tz.transactions as never), [1, 0]);
});

test("two file rows that fit a stored row equally well: the same footnotes are fine, different ones are not guessed", () => {
  const twins = (a: string[], b: string[]) => parsedWith([xmlRow({ noteIds: a }), xmlRow({ noteIds: b }), xmlRow({ transactionCode: "P", transactionShares: 5 })]);
  const storedRows = [
    { code: "P", date: "2026-06-30", price: 10, shares: 5, isDerivative: false },
    { code: "S", date: "2026-06-30", price: 10, shares: 100, isDerivative: false },
    { code: "S", date: "2026-06-30", price: 10, shares: 100, isDerivative: false },
  ];
  assert.deepEqual(pairRows(storedRows, twins(["F1"], ["F1"]).transactions as never), [2, 0, 1]);
  assert.equal(pairRows(storedRows, twins(["F1"], ["F2"]).transactions as never), null);
  assert.equal(mergeNotes({ accession: "a", footnotes: [], transactions: storedRows }, twins(["F1"], ["F2"]), READ_AT).matched, false);
});

test("a figure the data set rounded to two decimals is the same figure; a real difference is not", () => {
  const file = parsedWith([xmlRow({ transactionCode: "P", transactionShares: 3.5912, transactionPricePerShare: 35.7512, sharesOwnedAfter: 8560.1284, noteIds: ["F1"] })]);
  const storedRow = { code: "P", date: "2026-06-30", price: 35.75, shares: 3.59, isDerivative: false, sharesOwnedAfter: 8560.13 };
  assert.deepEqual(pairRows([storedRow], file.transactions as never), [0]);
  const m = mergeNotes({ accession: "a", footnotes: [], transactions: [storedRow], notesMismatch: true, notesMatcher: 2 }, file, READ_AT);
  assert.equal(m.matched, true);
  assert.equal((m.payload as any).transactions[0].shares, 3.59, "the stored figure is kept as stored");
  assert.deepEqual((m.payload as any).transactions[0].noteIds, ["F1"]);
  assert.equal(pairRows([{ ...storedRow, shares: 3.61 }], file.transactions as never), null);
  assert.equal(pairRows([{ ...storedRow, shares: 4 }], file.transactions as never), null);
  // Two rows a cent apart in price are told apart by the closer figure only when they really differ.
  const two = parsedWith([xmlRow({ transactionPricePerShare: 10.02, noteIds: ["F1"] }), xmlRow({ transactionPricePerShare: 10.5, noteIds: ["F2"] })]);
  assert.deepEqual(pairRows([{ code: "S", shares: 100, price: 10.5, isDerivative: false }, { code: "S", shares: 100, price: 10.02, isDerivative: false }], two.transactions as never), [1, 0]);
});

test("lists that are not the same rows stay a mismatch: another count, a code or a share count with no partner", () => {
  const file = parsedWith([xmlRow({}), xmlRow({ transactionCode: "P", transactionShares: 5 })]);
  assert.equal(pairRows([{ code: "S", shares: 100 }], file.transactions as never), null);
  assert.equal(pairRows([{ code: "S", shares: 100 }, { code: "P", shares: 6 }], file.transactions as never), null);
  assert.equal(pairRows([{ code: "S", shares: 100 }, { code: "S", shares: 100 }], file.transactions as never), null);
  // A derivative row never stands in for a stock row of the same code and size.
  const der = parsedWith([xmlRow({ isDerivative: true }), xmlRow({ transactionCode: "P", transactionShares: 5 })]);
  assert.equal(pairRows([{ code: "P", shares: 5, isDerivative: false }, { code: "S", shares: 100, isDerivative: false }], der.transactions as never), null);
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
  // Marked a mismatch by matcher 1 because its rows are stored in another order: taken back and matched.
  const reordered = await add(4, "2098-12-31", { ...stored(), transactions: [...stored().transactions].reverse(), notesReadAt: "2027-01-01T00:00:00.000Z", notesMismatch: true });
  // A mismatch this matcher has already seen is newer than all of them and must not be asked for again.
  const settled = await add(5, "2099-01-04", { ...stored(), transactions: [], notesReadAt: "2027-01-01T00:00:00.000Z", notesMismatch: true, notesMatcher: NOTES_MATCHER });
  process.env.SEC_NOTES_LIMIT = "4";
  const before = await sql`select * from transactions where filing_id in ${sql([ok, gone, changed])} order by id`;

  // A child process: sec_form4 reads SEC_EDGAR_BASE once, when it is first imported (above).
  const out = await new Promise<string>((resolve, reject) => {
    const job = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./sec_form4_notes.ts", import.meta.url))], { env: process.env });
    let text = "";
    job.stdout.on("data", (d) => (text += d));
    job.stderr.on("data", (d) => (text += d));
    job.on("exit", (code) => (code === 0 ? resolve(text) : reject(new Error(text))));
  });
  assert.match(out, /read 3, updated 2, mismatched 1, missing 1, with note ids 2/);

  const rows = await sql`select id::int as id, payload, is_published, scope from filings where id in ${sql([ok, gone, changed, reordered, settled])}`;
  const by = new Map(rows.map((r) => [r.id as number, r]));
  assert.deepEqual(by.get(ok)!.payload.footnoteIds, ["F1", "F2"]);
  assert.equal(by.get(gone)!.payload.notesMissing, true);
  assert.equal(by.get(changed)!.payload.notesMismatch, true);
  assert.equal(by.get(changed)!.payload.notesMatcher, NOTES_MATCHER);
  const re = by.get(reordered)!.payload;
  assert.equal("notesMismatch" in re, false);
  assert.deepEqual(re.transactions.map((t: any) => [t.code, t.shares]), [["M", 250], ["P", 250], ["P", 1000]], "the stored order is kept");
  assert.deepEqual(re.transactions.map((t: any) => t.noteIds), [["F2"], ["F2"], ["F1"]]);
  assert.equal(by.get(settled)!.payload.notesReadAt, "2027-01-01T00:00:00.000Z", "not read again");
  assert.equal(by.get(ok)!.is_published, false);
  assert.deepEqual(await sql`select * from transactions where filing_id in ${sql([ok, gone, changed])} order by id`, before);

  const counts = (await (await fetch(`http://127.0.0.1:${port}/__stats`)).json()) as Record<string, number>;
  assert.deepEqual(Object.values(counts), [1, 1, 1, 1]);
});
