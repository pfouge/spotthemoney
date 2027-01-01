// Offline tests for the latest-filings feed reader (no network, no database). Run:
//   npx tsx --test ingest/src/sources/sec_form4_current.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCurrentFeed, parseEntry, form4Filings, elementNames, currentFeedPath, filingDateOf,
  CURRENT_PAGE_SIZE, CURRENT_MAX_PAGES, CURRENT_MAX_MINUTES, CURRENT_MAX_FAILURES,
} from "./sec_form4_current.js";

const entry = (form: string, acc: string, cik: string, role = "Issuer") => `<entry>
<title>${form} - SOME NAME (000${cik}) (${role})</title>
<link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}/${acc}-index.htm"/>
<summary type="html">&lt;b&gt;Filed:&lt;/b&gt; 2027-01-04</summary>
<updated>2027-01-04T16:05:09-05:00</updated>
<category scheme="https://www.sec.gov/" label="form type" term="${form}"/>
<id>urn:tag:sec.gov,2008:accession-number=${acc}</id>
</entry>`;
const feed = (...e: string[]) => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Latest Filings</title><updated>2027-01-04T16:06:00-05:00</updated>${e.join("")}</feed>`;

test("one entry: accession, exact form, folder, UTC acceptance time", () => {
  const p = parseCurrentFeed(feed(entry("4", "0000000001-27-000001", "111")));
  assert.equal(p.isFeed, true);
  assert.deepEqual(p.entries, [{ accession: "0000000001-27-000001", form: "4", cik: "111", acceptedAt: "2027-01-04T21:05:09.000Z" }]);
});

test("one filing per accession; 4/A counted apart; other forms dropped", () => {
  const p = parseCurrentFeed(feed(
    entry("4", "0000000001-27-000001", "111"), entry("4", "0000000001-27-000001", "222", "Reporting"),
    entry("4/A", "0000000001-27-000002", "111"), entry("424B2", "0000000001-27-000003", "111"),
  ));
  const f = form4Filings(p.entries);
  assert.deepEqual(f.filings.map((x) => x.accession), ["0000000001-27-000001"]);
  assert.deepEqual(f.amendments, ["0000000001-27-000002"]);
});

test("tolerant: folder digits alone give the accession, the title gives the form", () => {
  const e = parseEntry(`<title>4 - X (0000000111) (Reporting)</title><link href="/Archives/edgar/data/111/000000000127000009/x.htm"/><updated>2027-01-04T16:05:09</updated>`);
  assert.equal(e.accession, "0000000001-27-000009");
  assert.equal(e.form, "4");
  assert.equal(e.acceptedAt, null, "a time without a UTC offset is not trusted");
});

test("an unknown layout gives nothing usable, and only element names", () => {
  const xml = "<feed><entry><headline>secret words</headline></entry></feed>";
  assert.equal(parseCurrentFeed(xml).entries.filter((e) => e.accession && e.form).length, 0);
  assert.deepEqual(elementNames(xml), ["feed", "entry", "headline"]);
  assert.equal(parseCurrentFeed("<html><body>Busy</body></html>").isFeed, false);
});

test("feed address, filing date and limits", () => {
  assert.equal(currentFeedPath(0), "/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=include&count=100&output=atom");
  assert.ok(currentFeedPath(200).endsWith("&start=200"));
  assert.equal(filingDateOf("FILED AS OF DATE:\t\t20270104\n", "2027-01-05T01:00:00.000Z"), "2027-01-04");
  assert.equal(filingDateOf("", "2027-01-05T01:00:00.000Z"), "2027-01-04", "New York date");
  assert.deepEqual([CURRENT_PAGE_SIZE, CURRENT_MAX_PAGES, CURRENT_MAX_MINUTES, CURRENT_MAX_FAILURES], [100, 10, 10, 5]);
});
