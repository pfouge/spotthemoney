// Source: SEC EDGAR "latest filings" Atom feed, Form 4 (item 17: several loads each trading day).
//
// The daily index (sec_form4_index) is published once a night. This source reads the feed of the
// newest filings instead, which lists a Form 4 shortly after EDGAR accepts it, and is run by
// intraday.yml. It is an early pass only: the nightly index stays the completeness check, so a
// filing that scrolls past the page limit or a time budget here is picked up that night.
//
// THE FEED LAYOUT BELOW IS WRITTEN FROM MEMORY AND UNPROVEN (2027-01-01: sec.gov could not be
// reached while this was written). The reader is tolerant, and a first page that has entries but
// yields no accession with a form type ends the run "failed" with the element names in
// stats.sample, having stored nothing. After the first live run read stats: first_page_entries,
// first_page_usable, with_accepted_time, filings_listed.
//
// WHAT IT READS
//   <base>/cgi-bin/browse-edgar?action=getcurrent&type=4&...&count=100&output=atom[&start=100...]
//       `type=4` is a prefix match; only form type exactly "4" is stored (4/A is counted).
//       One entry per filer, so an accession appears more than once.
//   <base>/Archives/edgar/data/<cik>/<accession>.txt   one request per new filing.
//
// WHAT IT WRITES: storeForm4Filing, with the same scope rule as sec_form4_index (tracked company:
// tracked; any other: market), plus the label payload.acceptedAt (the feed's <updated> time).
// A stored accession is never stored again; it only gains acceptedAt when it has none.
//
// Env: SEC_EDGAR_BASE (tests only), SEC_CURRENT_MAX_MINUTES, SEC_CURRENT_MAX_PAGES,
// SEC_CURRENT_RETRIES (tests only). Tests: sec_form4_current.test.ts (pure) and
// scripts/verify-form4-current.mjs (end to end against scripts/fake-edgar-current.mjs).

import { fetchText } from "../lib/http.js";
import { createRunContext } from "../lib/run.js";
import { getDb, closeDb } from "../lib/db.js";
import { easternToday } from "../lib/edgar-days.js";
import type { IngestRunResult } from "@stm/shared";
import { SEC_BASE, sec, parseForm4Xml, storeForm4Filing, outageCounter, isNotFound, type ParsedForm4 } from "./sec_form4.js";
import { extractOwnershipXml } from "./sec_form4_index.js";
import { padCik } from "./sec_form4_bulk.js";

const SOURCE = "sec_form4_current";
export const CURRENT_PAGE_SIZE = 100;
export const CURRENT_MAX_PAGES = 10;
export const CURRENT_MAX_MINUTES = 10;
export const CURRENT_MAX_FAILURES = 5;

export interface CurrentEntry {
  accession: string | null;
  form: string | null;
  /** Filer folder in the entry's link; any of a filing's filers serves the submission. */
  cik: string | null;
  /** UTC ISO time from <updated>; null when absent or without a UTC offset. */
  acceptedAt: string | null;
}

/** One <entry> block. Tolerant: the accession may sit in any link or id, dashed or not. */
export function parseEntry(block: string): CurrentEntry {
  const folder = /\/Archives\/edgar\/data\/(\d+)\/(?:(\d{18})(?!\d))?/i.exec(block);
  let accession = /(?<!\d)\d{10}-\d{2}-\d{6}(?!\d)/.exec(block)?.[0] ?? null;
  if (!accession && folder?.[2]) accession = `${folder[2].slice(0, 10)}-${folder[2].slice(10, 12)}-${folder[2].slice(12)}`;

  const categories = [...block.matchAll(/<(?:\w+:)?category\b[^>]*>/gi)].map((m) => m[0]);
  const termOf = (tag: string | undefined) => /\sterm\s*=\s*["']([^"']*)["']/i.exec(tag ?? "")?.[1]?.trim() || null;
  const title = /<(?:\w+:)?title\b[^>]*>([\s\S]*?)<\/(?:\w+:)?title>/i.exec(block)?.[1]?.trim() ?? "";
  const form = termOf(categories.find((c) => /label\s*=\s*["']form type["']/i.test(c)))
    ?? (/^(\S.*?)\s+-\s/.exec(title)?.[1]?.trim() || null)
    ?? termOf(categories[0]);

  const updated = /<(?:\w+:)?updated\b[^>]*>\s*([^<]*?)\s*<\//i.exec(block)?.[1] ?? "";
  const t = /(?:Z|[+-]\d{2}:?\d{2})$/.test(updated) ? Date.parse(updated) : NaN;
  return { accession, form, cik: folder?.[1] ?? null, acceptedAt: Number.isFinite(t) ? new Date(t).toISOString() : null };
}

export function parseCurrentFeed(xml: string): { isFeed: boolean; entries: CurrentEntry[] } {
  const entries = [...xml.matchAll(/<(?:\w+:)?entry\b[^>]*>([\s\S]*?)<\/(?:\w+:)?entry>/gi)].map((m) => parseEntry(m[1]!));
  return { isFeed: /<(?:\w+:)?feed\b/i.test(xml), entries };
}

/** Element names only (never text), so an unexpected answer can be diagnosed from the run row. */
export function elementNames(xml: string): string[] {
  return [...new Set([...xml.matchAll(/<([A-Za-z][\w:.-]*)/g)].map((m) => m[1]!))].slice(0, 40);
}

export interface Listed { accession: string; cik: string | null; acceptedAt: string | null }

/** The page's filings of form type exactly "4", one per accession, and the 4/A accessions. */
export function form4Filings(entries: CurrentEntry[]): { filings: Listed[]; amendments: string[] } {
  const filings = new Map<string, Listed>();
  const amendments = new Set<string>();
  for (const e of entries) {
    if (!e.accession || !e.form) continue;
    if (e.form === "4/A") { amendments.add(e.accession); continue; }
    if (e.form !== "4") continue;
    const had = filings.get(e.accession);
    if (!had) filings.set(e.accession, { accession: e.accession, cik: e.cik, acceptedAt: e.acceptedAt });
    else { had.cik ??= e.cik; had.acceptedAt ??= e.acceptedAt; }
  }
  return { filings: [...filings.values()], amendments: [...amendments] };
}

export function currentFeedPath(start: number): string {
  return `/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=include&count=${CURRENT_PAGE_SIZE}&output=atom${start > 0 ? `&start=${start}` : ""}`;
}

/** The filing date: the submission header's own, else the New York date of the acceptance time. */
export function filingDateOf(submission: string, acceptedAt: string | null): string {
  const d = /FILED AS OF DATE:\s*(\d{4})(\d{2})(\d{2})/.exec(submission);
  if (d) return `${d[1]}-${d[2]}-${d[3]}`;
  return easternToday(acceptedAt ? new Date(acceptedAt) : new Date());
}

const envNumber = (name: string, fallback: number): number => {
  const raw = process.env[name];
  const n = raw == null || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export async function ingestSecForm4Current(): Promise<IngestRunResult> {
  const sql = getDb();
  const ctx = createRunContext(SOURCE, 300);
  const startedAt = Date.now();
  const budgetMs = envNumber("SEC_CURRENT_MAX_MINUTES", CURRENT_MAX_MINUTES) * 60_000;
  const overBudget = () => Date.now() - startedAt > budgetMs;
  const maxPages = envNumber("SEC_CURRENT_MAX_PAGES", CURRENT_MAX_PAGES);
  const retries = envNumber("SEC_CURRENT_RETRIES", -1);
  const outage = outageCounter(CURRENT_MAX_FAILURES);
  const c = {
    requests: 0, pages: 0, first_page_entries: 0, first_page_usable: 0, filings_listed: 0, with_accepted_time: 0,
    amendments_skipped: 0, filings_skipped_existing: 0, filings_inserted: 0, filings_market: 0, filings_tracked: 0,
    rows_written: 0, accepted_labeled: 0, filings_not_yet_served: 0, filings_without_address: 0, no_xml: 0,
  };
  let stoppedOnBudget = false;
  let allStored = false;
  let shapeError: string | null = null;
  let sample: string[] | null = null;
  let lastFailure = "";
  const seen = new Set<string>();
  const amendments = new Set<string>();

  const get = async (url: string): Promise<string> => {
    c.requests++;
    return fetchText(url, { ...sec(), ...(retries >= 0 ? { retries } : {}) });
  };
  const label = async (f: Listed) => {
    if (!f.acceptedAt) return;
    const done = await sql`
      update filings set payload = payload || jsonb_build_object('acceptedAt', ${f.acceptedAt}::text)
       where source = 'sec_form4' and external_id = ${f.accession} and not (payload ? 'acceptedAt')`;
    c.accepted_labeled += done.count;
  };

  const store = async (f: Listed): Promise<void> => {
    if (!f.cik) { c.filings_without_address++; return; }
    ctx.rowsSeen++;
    let submission: string;
    try {
      submission = await get(`${SEC_BASE}/Archives/edgar/data/${f.cik.replace(/^0+/, "") || "0"}/${f.accession}.txt`);
      outage.ok();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Listed before its folder is served: the next run asks again.
      if (isNotFound(message)) { c.filings_not_yet_served++; return; }
      lastFailure = message;
      outage.fail();
      ctx.quarantine(f.accession, `submission not fetched: ${message.slice(0, 200)}`);
      return;
    }
    const xml = extractOwnershipXml(submission);
    if (!xml) { c.no_xml++; ctx.quarantine(f.accession, "submission has no ownership XML"); return; }
    let parsed: ParsedForm4;
    try {
      parsed = parseForm4Xml(xml);
    } catch (err) {
      ctx.quarantine(f.accession, `unparseable Form 4 XML: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!parsed.issuerCik && !parsed.issuerName) { ctx.quarantine(f.accession, "parsed XML missing issuer identity"); return; }
    if (!parsed.rptOwnerName) { ctx.quarantine(f.accession, "parsed XML missing reporting owner name"); return; }
    try {
      const issuerCik = parsed.issuerCik ? padCik(parsed.issuerCik) : null;
      const tracked = issuerCik
        ? (await sql`select cik, primary_ticker from companies where cik = ${issuerCik} and tracked`)[0] ?? null
        : null;
      const idxUrl = `${SEC_BASE}/Archives/edgar/data/${(issuerCik ?? f.cik).replace(/^0+/, "") || "0"}/${f.accession.replace(/-/g, "")}/${f.accession}-index.htm`;
      const stored = await sql.begin(async (tx) => {
        // Asked again inside the transaction: the daily job may have stored it meanwhile.
        if ((await tx`select 1 from filings where source = 'sec_form4' and external_id = ${f.accession}`).length > 0) return null;
        return storeForm4Filing(tx as unknown as ReturnType<typeof getDb>, {
          accession: f.accession,
          filingDate: filingDateOf(submission, f.acceptedAt),
          xmlUrl: idxUrl,
          xmlText: xml,
          parsed,
          ticker: tracked ? ((tracked.primary_ticker as string | null) ?? null) : null,
          cik: tracked ? String(tracked.cik) : null,
          market: !tracked,
          warn: (m) => ctx.warn(m),
        });
      });
      if (stored && !stored.ok) { ctx.quarantine(f.accession, stored.reason); return; }
      if (!stored || !stored.inserted) c.filings_skipped_existing++;
      else {
        c.filings_inserted++;
        if (stored.scope === "market") c.filings_market++; else c.filings_tracked++;
        c.rows_written += stored.transactions;
        ctx.rowsChanged += stored.transactions;
      }
      await label(f);
    } catch (err) {
      // A database error on one filing is that filing's problem, not the SEC's.
      ctx.quarantine(f.accession, `write failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  for (let page = 0; page < maxPages && !outage.tripped && !shapeError && !stoppedOnBudget; ) {
    if (overBudget()) { stoppedOnBudget = true; break; }
    let xml: string;
    try {
      xml = await get(`${SEC_BASE}${currentFeedPath(page * CURRENT_PAGE_SIZE)}`);
      outage.ok();
    } catch (err) {
      lastFailure = err instanceof Error ? err.message : String(err);
      outage.fail();
      continue; // the same page again, until the failures in a row trip
    }
    const { isFeed, entries } = parseCurrentFeed(xml);
    const usable = entries.filter((e) => e.accession && e.form).length;
    if (page === 0) {
      c.first_page_entries = entries.length;
      c.first_page_usable = usable;
      if ((entries.length > 0 && usable === 0) || (entries.length === 0 && !isFeed)) {
        shapeError = entries.length > 0
          ? `the feed's ${entries.length} entries gave no accession with a form type: the layout is not the one expected`
          : "the answer is not an Atom feed";
        sample = elementNames(xml);
        break;
      }
    }
    c.pages++;
    page++;
    const found = form4Filings(entries);
    for (const a of found.amendments) amendments.add(a);
    if (entries.length === 0) break;
    const fresh = found.filings.filter((f) => !seen.has(f.accession));
    for (const f of fresh) seen.add(f.accession);
    c.filings_listed += fresh.length;
    c.with_accepted_time += fresh.filter((f) => f.acceptedAt).length;
    const have = new Set(fresh.length === 0 ? [] : (await sql`
      select external_id from filings where source = 'sec_form4' and external_id = any(${fresh.map((f) => f.accession)})`).map((r) => String(r.external_id)));
    for (const f of fresh) if (have.has(f.accession)) { c.filings_skipped_existing++; await label(f); }
    for (const f of fresh) {
      if (have.has(f.accession)) continue;
      if (overBudget()) { stoppedOnBudget = true; break; }
      if (outage.tripped) break;
      await store(f);
    }
    // A whole page already on file: everything older was read by an earlier run. A page of
    // amendments or other forms only says nothing either way, so paging goes on.
    if (found.filings.length > 0 && found.filings.every((f) => have.has(f.accession))) { allStored = true; break; }
  }

  // Market filings whose issuer has an active security join the tracked set, as on the index pass.
  if (c.filings_inserted > 0) {
    try {
      ctx.extra["market_filings_promoted"] = Number((await sql`select promote_market_scope() as n`)[0]?.n ?? 0);
    } catch (err) {
      ctx.warn(`promote_market_scope failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  c.amendments_skipped = amendments.size;
  Object.assign(ctx.extra, c);
  ctx.extra["stopped_on_stored_page"] = allStored;
  ctx.extra["stopped_on_budget"] = stoppedOnBudget;
  ctx.extra["stopped_on_outage"] = outage.tripped;
  ctx.extra["minutes"] = Math.round((Date.now() - startedAt) / 6000) / 10;
  if (sample) ctx.extra["sample"] = sample;
  // intraday.yml reads this line to decide whether to redeploy.
  console.log(`${SOURCE}: new filings stored: ${c.filings_inserted}`);

  const error = shapeError
    ?? (outage.tripped ? `SEC EDGAR is not answering: ${outage.count} requests in a row failed (last: ${lastFailure.slice(0, 160)})` : null);
  return {
    source: SOURCE,
    rowsSeen: ctx.rowsSeen,
    rowsChanged: ctx.rowsChanged,
    status: error ? "failed" : stoppedOnBudget ? "partial" : "success",
    ...(error ? { error } : {}),
    stats: ctx.stats(),
  };
}

// Allow running directly: `npx tsx src/sources/sec_form4_current.ts`
if (import.meta.url === `file://${process.argv[1]}`) {
  ingestSecForm4Current()
    .then((r) => console.log(`✓ ${SOURCE}: ${r.rowsSeen} seen, ${r.rowsChanged} written (${r.status})`))
    .catch((e) => {
      console.error(`✗ ${SOURCE} failed:`, e.message);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
