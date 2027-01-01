// Source: the footnotes of Form 4 filings already stored (2027-01). On demand, never daily.
//
// Filings stored before 2027-01 keep a flat list of footnote texts, and the ones loaded from the
// SEC's quarterly data sets keep none, so nothing says which note belongs to which row. This job
// reads the ownership XML of each filing again and writes into filings.payload ONLY:
// footnoteIds, footnotes (when the stored list is empty), and per transaction noteIds,
// exercisePrice and underlyingShares. It never inserts, updates or deletes a transactions row and
// touches no other column (is_published, review and scope stay as they are).
//
// QUEUE. Form 4 filings filed on or after FORM4_FLOOR with a non-derivative code P or S row and
// neither `footnoteIds` nor `notesReadAt` in the payload (or marked a mismatch by an older matcher,
// see ROW ORDER). Filings with a purchase come first, then
// newest first. One request per filing: the stored ownership XML address when source_url is one,
// else the full submission <accession>.txt (the same file sec_form4_index reads).
//
// GUARDS. SEC_NOTES_MAX_MINUTES (default 40) and SEC_NOTES_LIMIT end the run "partial" with
// stats.remaining; SEC_NOTES_MAX_CONSECUTIVE_FAILURES (5) failed requests in a row end it
// "failed"; a 404 marks the filing notesReadAt + notesMissing so it is not asked again. A row list
// that no longer agrees with the XML (count, code or shares) marks notesReadAt + notesMismatch and
// changes nothing else. SEC_NOTES_RETRIES and SEC_EDGAR_BASE are for tests.
//
// ROUNDING (matcher 3, 2027-01-01). The data sets also round share counts, prices and holdings to
// two decimals, so a one-row filing of 3.5912 shares (stored 3.59) was still a mismatch under
// matcher 2: about one re-read in four, and mostly the fractional-share plan purchases the
// footnotes are wanted for. Numbers within a cent of one another are now the same figure.
//
// ROW ORDER (matcher 2, 2027-01-01). Filings loaded from the SEC's quarterly data sets store
// their rows in the data set's order, which is often not the XML's (a sale before the exercise it
// followed). The first matcher compared rows by position and marked about one such filing in four
// as a mismatch (11,205 on production). Matcher 2 pairs each stored row with the XML row that has
// the same kind, code and share count, choosing by date, price, holding and ownership when several
// do; the stored order is kept and only the footnote fields are copied across. When two XML rows
// would fit a stored row equally well and their footnote fields differ, nothing is guessed: the
// filing stays a mismatch. Every payload a matcher has read carries notesMatcher (its version), and the
// queue takes back the filings an older matcher marked as a mismatch, and the ones it matched that
// hold two rows of one kind, code and share count with different footnotes (1,320 on production).

import { FORM4_FLOOR, type IngestRunResult } from "@stm/shared";
import { fetchText } from "../lib/http.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import { scrubDeep } from "../lib/sanitize.js";
import { SEC_BASE, sec, parseForm4Xml, outageCounter, isNotFound, type ParsedForm4 } from "./sec_form4.js";
import { extractOwnershipXml } from "./sec_form4_index.js";

const SOURCE = "sec_form4_notes";
export const DEFAULT_NOTES_MINUTES = 40;
export const NOTES_OUTAGE_LIMIT = 5;

type Json = Record<string, unknown>;

export interface MergeResult {
  payload: Json;
  /** False: the stored rows and the XML disagree, and only the "read, did not match" marks were set. */
  matched: boolean;
  /** At least one row points at a footnote. */
  withNoteIds: boolean;
}

/** The matcher's version: a payload marked notesMismatch by an older one is asked for again. */
export const NOTES_MATCHER = 3;

/**
 * The SEC's quarterly data sets round share counts, prices and holdings to two decimals; the filing
 * itself can state more (3.5912 shares of a reinvested dividend). Two numbers within a cent of one
 * another are the same figure.
 */
export const ROUNDING = 0.0101; // a cent: covers a figure rounded or cut to two decimals (seen live: 3.5934 stored as 3.59)
const near = (a: number, b: number) => Math.abs(a - b) <= ROUNDING;
const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
const sameNum = (a: unknown, b: number | null) => (a == null || b == null ? a == null && b == null : near(Number(a), b));
const day = (v: unknown) => (typeof v === "string" && v.length >= 10 ? v.slice(0, 10) : null);
const numOf = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

interface XmlRow {
  isDerivative: boolean; transactionDate: string | null; transactionCode: string | null; transactionShares: number | null;
  transactionPricePerShare: number | null; sharesOwnedAfter: number | null; ownership: string | null;
  noteIds: string[]; exercisePrice: number | null; underlyingShares: number | null;
}

/** The further fields of a pair: how many both rows state and agree on, and how many they state and differ on. */
function agreement(r: Json, t: XmlRow): { agree: number; differ: number; score: number } {
  let agree = 0, differ = 0;
  const cmp = (a: unknown, b: unknown) => {
    if (a == null || b == null) return;
    if (typeof a === "number" && typeof b === "number" ? near(a, b) : a === b) agree++; else differ++;
  };
  cmp(day(r.date), day(t.transactionDate));
  cmp(numOf(r.price), t.transactionPricePerShare);
  cmp(numOf(r.sharesOwnedAfter), t.sharesOwnedAfter);
  cmp(typeof r.ownership === "string" ? r.ownership.toUpperCase() : null, t.ownership ? t.ownership.toUpperCase() : null);
  return { agree, differ, score: agree - differ };
}
const noteData = (t: XmlRow) => JSON.stringify([t.noteIds, t.exercisePrice, t.underlyingShares]);

/**
 * For each stored row, the index of the XML row it is; null when the two lists are not the same
 * rows, or when a stored row fits two XML rows equally well and their footnote fields differ.
 * Rows in the same order are paired by position. Matcher 1 did that on code and share count alone,
 * which could swap the footnotes of two rows of the same size stored in another order; position is
 * now trusted only when no pair states a date, price, holding or ownership that differs.
 */
export function pairRows(rows: Json[], xml: XmlRow[]): number[] | null {
  if (rows.length !== xml.length) return null;
  const fits = (r: Json, t: XmlRow) =>
    same(r.code, t.transactionCode) && sameNum(r.shares, t.transactionShares) && (typeof r.isDerivative !== "boolean" || r.isDerivative === t.isDerivative);
  if (rows.every((r, i) => fits(r, xml[i]!) && agreement(r, xml[i]!).differ === 0)) return rows.map((_, i) => i);
  const taken = new Set<number>();
  const out: number[] = [];
  for (const r of rows) {
    let best: number[] = [];
    let bestScore = -Infinity;
    xml.forEach((t, j) => {
      if (taken.has(j) || !fits(r, t)) return;
      const sc = agreement(r, t).score;
      if (sc > bestScore) { bestScore = sc; best = [j]; } else if (sc === bestScore) best.push(j);
    });
    if (!best.length) return null;
    // Equal candidates are interchangeable only when they would give the row the same footnote fields.
    if (best.length > 1 && new Set(best.map((j) => noteData(xml[j]!))).size > 1) return null;
    taken.add(best[0]!);
    out.push(best[0]!);
  }
  return out;
}

/** The stored payload with the footnote fields of a fresh parse. Pure: the input is not changed. */
export function mergeNotes(stored: Json, parsed: ParsedForm4, readAt: string = new Date().toISOString()): MergeResult {
  const clean = scrubDeep({ footnotes: parsed.footnotes, footnoteIds: parsed.footnoteIds, transactions: parsed.transactions });
  const mismatch: MergeResult = { payload: { ...stored, notesReadAt: readAt, notesMismatch: true, notesMatcher: NOTES_MATCHER }, matched: false, withNoteIds: false };
  const rows = Array.isArray(stored.transactions) ? (stored.transactions as Json[]) : null;
  if (!rows) return mismatch;
  const pairs = pairRows(rows, clean.transactions as XmlRow[]);
  if (!pairs) return mismatch;

  // footnoteIds are positions in `footnotes`: a stored list that is not the parsed one cannot take them.
  const kept = Array.isArray(stored.footnotes) ? (stored.footnotes as unknown[]) : [];
  if (kept.length && (kept.length !== clean.footnotes.length || kept.some((t, i) => t !== clean.footnotes[i]))) return mismatch;

  const { notesMismatch: _was, ...rest } = stored;
  return {
    matched: true,
    withNoteIds: clean.transactions.some((t) => t.noteIds.length > 0),
    payload: {
      ...rest,
      footnotes: kept.length ? kept : clean.footnotes,
      footnoteIds: clean.footnoteIds,
      notesReadAt: readAt,
      notesMatcher: NOTES_MATCHER,
      transactions: rows.map((r, i) => {
        const t = clean.transactions[pairs[i]!]!;
        return { ...r, noteIds: t.noteIds, exercisePrice: t.exercisePrice, underlyingShares: t.underlyingShares };
      }),
    },
  };
}

/** The one address to ask for a stored filing, on the configured SEC host; null when none can be built. */
export function notesUrl(f: { sourceUrl: string | null; accession: string; cik: string | null }, base: string = SEC_BASE): string | null {
  const path = /\/Archives\/edgar\/data\/.*$/.exec(f.sourceUrl ?? "")?.[0];
  if (path && /\.xml$/i.test(path)) return `${base}${path}`;
  const cik = /\/edgar\/data\/(\d+)\//.exec(path ?? "")?.[1] ?? f.cik;
  return cik && Number(cik) > 0 ? `${base}/Archives/edgar/data/${Number(cik)}/${f.accession}.txt` : null;
}

interface Queued { id: number; accession: string; source_url: string | null; cik: string | null }

export async function ingestSecForm4Notes(): Promise<IngestRunResult> {
  const sql = getDb();
  const ctx = createRunContext(SOURCE, 200);
  const startedAt = Date.now();
  const num = (v: string | undefined, dflt: number) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : dflt);
  const budgetMs = num(process.env.SEC_NOTES_MAX_MINUTES, DEFAULT_NOTES_MINUTES) * 60_000;
  const limit = num(process.env.SEC_NOTES_LIMIT, 0);
  const outage = outageCounter(num(process.env.SEC_NOTES_MAX_CONSECUTIVE_FAILURES, NOTES_OUTAGE_LIMIT));
  const retries = num(process.env.SEC_NOTES_RETRIES, -1);
  const reqOpts = { ...sec(), ...(retries >= 0 ? { retries } : {}) };

  const queue = await sql<Queued[]>`
    select f.id::int as id, f.external_id as accession, f.source_url, coalesce(f.payload->'issuer'->>'cik', c.cik) as cik
    from filings f
    join lateral (
      select bool_or(t.txn_code = 'P') as has_buy
      from transactions t
      where t.filing_id = f.id and t.is_derivative is not true and t.txn_code in ('P', 'S')
    ) r on r.has_buy is not null
    left join companies c on c.id = f.filer_company_id
    where f.source = 'sec_form4' and f.external_id is not null and f.filed_at >= ${FORM4_FLOOR}
      and f.payload is not null
      and (
        (not (f.payload ? 'footnoteIds') and not (f.payload ? 'notesReadAt'))
        -- Read by an older matcher: the ones it marked a mismatch, and the ones it matched that hold
        -- two rows of one kind, code and share count with different footnotes (it may have swapped them).
        or (f.payload ? 'notesReadAt' and not (f.payload ? 'notesMissing')
            and coalesce((f.payload->>'notesMatcher')::int, 1) < ${NOTES_MATCHER}
            and (f.payload ? 'notesMismatch'
                 or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(f.payload->'transactions') = 'array' then f.payload->'transactions' else '[]'::jsonb end) x
                            group by x->>'code', x->>'shares', x->>'isDerivative'
                            having count(*) > 1 and count(distinct x->'noteIds') > 1)))
      )
    order by r.has_buy desc, f.filed_at desc, f.id desc
  `;

  const c = { queued: queue.length, read: 0, updated: 0, mismatched: 0, missing: 0, with_note_ids: 0, unreadable: 0, failed_requests: 0, no_address: 0, remaining: queue.length };
  let stoppedOnBudget = false;
  let stoppedOnOutage = false;
  let lastFailure = "";

  /** Write the payload column and nothing else. */
  const save = async (id: number, payload: Json) => {
    await sql`update filings set payload = ${sql.json(payload as never)} where id = ${id}`;
    c.remaining--;
  };

  let asked = 0;
  for (const f of queue) {
    if ((limit > 0 && asked >= limit) || Date.now() - startedAt > budgetMs) { stoppedOnBudget = true; break; }
    const url = notesUrl({ sourceUrl: f.source_url, accession: f.accession, cik: f.cik });
    if (!url) { c.no_address++; ctx.quarantine(f.accession, "no address can be built for this filing"); continue; }
    asked++;
    ctx.rowsSeen++;
    let parsed: ParsedForm4 | null = null;
    try {
      const body = await fetchText(url, reqOpts);
      const xml = /\.xml$/i.test(url) ? body : extractOwnershipXml(body);
      if (xml && /<(?:\w+:)?ownershipDocument[\s>]/.test(xml)) parsed = parseForm4Xml(xml);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isNotFound(message)) {
        outage.ok();
        const [row] = await sql`select payload from filings where id = ${f.id}`;
        await save(f.id, { ...(row!.payload as Json), notesReadAt: new Date().toISOString(), notesMissing: true });
        c.missing++;
        continue;
      }
      lastFailure = message;
      c.failed_requests++;
      ctx.quarantine(f.accession, `request failed: ${message}`);
      outage.fail();
      if (outage.tripped) { stoppedOnOutage = true; break; }
      continue;
    }
    // An answer without an ownership document (a block page, say) is left for a later run, and counts
    // toward the stop: marking it read would lose the filing.
    if (!parsed) {
      lastFailure = "answer has no ownership XML";
      c.unreadable++;
      ctx.quarantine(f.accession, lastFailure);
      outage.fail();
      if (outage.tripped) { stoppedOnOutage = true; break; }
      continue;
    }
    outage.ok();
    c.read++;
    // Read the payload now, not with the queue: the daily pass may have rewritten it since.
    const [row] = await sql`select payload from filings where id = ${f.id}`;
    const merged = mergeNotes(row!.payload as Json, parsed);
    await save(f.id, merged.payload);
    if (merged.matched) {
      c.updated++;
      ctx.rowsChanged++;
      if (merged.withNoteIds) c.with_note_ids++;
    } else c.mismatched++;
  }

  Object.assign(ctx.extra, c);
  ctx.extra["stopped_on_budget"] = stoppedOnBudget;
  ctx.extra["stopped_on_outage"] = stoppedOnOutage;
  ctx.extra["minutes"] = Math.round((Date.now() - startedAt) / 6000) / 10;
  console.log(`  ${SOURCE}: queued ${c.queued}, read ${c.read}, updated ${c.updated}, mismatched ${c.mismatched}, missing ${c.missing}, with note ids ${c.with_note_ids}, remaining ${c.remaining}`);
  return {
    source: SOURCE,
    rowsSeen: ctx.rowsSeen,
    rowsChanged: ctx.rowsChanged,
    status: stoppedOnOutage ? "failed" : stoppedOnBudget ? "partial" : "success",
    ...(stoppedOnOutage ? { error: `SEC EDGAR is not answering: ${outage.count} requests in a row failed (last: ${lastFailure.slice(0, 160)})` } : {}),
    stats: ctx.stats(),
  };
}

// Allow running directly: `npx tsx src/sources/sec_form4_notes.ts`
if (import.meta.url === `file://${process.argv[1]}`) {
  ingestSecForm4Notes()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => {
      console.error(`✗ ${SOURCE} failed:`, e.message);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
