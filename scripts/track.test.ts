// GA4 events through one helper (web/src/lib/track.ts, 2026-11-29). Run:
//   npx tsx --test scripts/track.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { track, cleanParams, filingSource, csvFile, TRACK_EVENTS, PARAM_MAX } from "../web/src/lib/track";

const recorder = () => { const calls: unknown[][] = []; const gtag = (...a: unknown[]) => { calls.push(a); }; return { calls, gtag }; };

test("an event goes to gtag with its parameters", () => {
  const r = recorder();
  assert.equal(track("share", { method: "x", page_type: "stock" }, { gtag: r.gtag }), true);
  assert.deepEqual(r.calls, [["event", "share", { method: "x", page_type: "stock" }]]);
  assert.equal(track("signal_click", { ticker: "NVDA", rank: 1 }, { gtag: r.gtag }), true);
  assert.deepEqual(r.calls[1], ["event", "signal_click", { ticker: "NVDA", rank: 1 }]);
  assert.equal(track("weekly_signup_start", {}, { gtag: r.gtag }), true);
  assert.deepEqual(r.calls[2], ["event", "weekly_signup_start", {}]);
});

test("no gtag on the page: nothing is sent and nothing throws", () => {
  for (const gtag of [undefined, null, "gtag", {}, 1]) assert.equal(track("csv_download", { file: "/downloads/x.csv" }, { gtag }), false);
});

test("navigator.webdriver true: nothing is sent, even with gtag present", () => {
  for (const name of TRACK_EVENTS) {
    const r = recorder();
    assert.equal(track(name, { ticker: "A", rank: 1, method: "x", page_type: "home", file: "/a.csv", source: "sec" }, { gtag: r.gtag, webdriver: true }), false);
    assert.equal(r.calls.length, 0, name);
  }
  const r = recorder();
  assert.equal(track("share", { method: "x" }, { gtag: r.gtag, webdriver: false }), true, "webdriver false is an ordinary browser");
});

test("a dev build says why an event was skipped; a production build says nothing", () => {
  const logs: string[] = [];
  track("share", {}, { webdriver: true, dev: true, log: (m) => logs.push(m) });
  track("share", {}, { dev: true, log: (m) => logs.push(m) });
  track("share", {}, { webdriver: true, dev: false, log: (m) => logs.push(m) });
  assert.deepEqual(logs, ["[track] share not sent: navigator.webdriver is true", "[track] share not sent: no gtag on this page"]);
});

test("a gtag that throws does not break the page", () => {
  assert.equal(track("share", { method: "x" }, { gtag: () => { throw new Error("blocked"); } }), false);
});

test("parameters: empty and missing values dropped, text cleaned and cut to GA4's 100 characters", () => {
  assert.deepEqual(cleanParams({ a: "  x  ", b: "", c: undefined, d: null, e: 3, f: NaN, g: "a\nb\tc" }), { a: "x", e: 3, g: "a b c" });
  assert.equal((cleanParams({ file: "y".repeat(300) }).file as string).length, PARAM_MAX);
});

test("filing_outbound: the agency of a link to an original filing", () => {
  const base = "https://spotthemoney.com/stocks/nvda/";
  const cases: [string, string | null][] = [
    ["https://www.sec.gov/Archives/edgar/data/1045810/000104581026000104/", "sec"],
    ["https://sec.gov/cgi-bin/browse-edgar?action=getcompany", "sec"],
    ["https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20033725.pdf", "house"],
    ["https://clerk.house.gov/Votes/2026123", "house"],
    ["https://efdsearch.senate.gov/search/view/ptr/abc/", "senate"],
    ["https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00001.htm", "senate"],
    ["https://lda.gov/filings/public/filing/abc/print/", "lda"],
    ["https://lda.senate.gov/filings/public/filing/abc/print/", "lda"],
    ["https://docquery.fec.gov/cgi-bin/fecimg/?123", "fec"],
    ["https://www.fec.gov/data/committee/C00401224/", "fec"],
    ["https://www.usaspending.gov/award/CONT_AWD_X", "usaspending"],
    ["https://notsec.gov/x", null],
    ["https://sec.gov.evil.example/x", null],
    ["https://x.com/intent/tweet?url=https%3A%2F%2Fwww.sec.gov%2F", null],
    ["/stocks/aapl/", null],
    ["mailto:contact@spotthemoney.com", null],
    ["javascript:void(0)", null],
    ["", null],
  ];
  for (const [href, want] of cases) assert.equal(filingSource(href, base), want, href);
});

test("csv_download: a .csv file on this site, or a screener's file made in the browser", () => {
  const base = "https://spotthemoney.com/downloads/";
  assert.equal(csvFile("/downloads/congress-trades.csv", null, base), "/downloads/congress-trades.csv");
  assert.equal(csvFile("https://spotthemoney.com/downloads/stocks/nvda.csv", "", base), "/downloads/stocks/nvda.csv");
  assert.equal(csvFile("congress/jane-doe.csv", null, base), "/downloads/congress/jane-doe.csv");
  assert.equal(csvFile("blob:https://spotthemoney.com/0b1c", "congress-trades-view-2026-11-29.csv", base), "congress-trades-view-2026-11-29.csv");
  assert.equal(csvFile("blob:x", "C:\\Users\\a\\b.csv", base), "b.csv", "a path in a download name is cut to the name");
  assert.equal(csvFile("/downloads/congress-trades.csv", "congress-trades.csv", base), "/downloads/congress-trades.csv", "a file on the site gives its path even with a download name");
  assert.equal(csvFile("https://other.example/x", "x.csv", base), null, "a download name does not make another site's link a CSV download");
  assert.equal(csvFile("/downloads/", null, base), null);
  assert.equal(csvFile("https://www.sec.gov/files/x.csv", null, base), null, "another site's CSV is not a download from this site");
  assert.equal(csvFile("blob:x", "chart.png", base), null);
  assert.equal(csvFile(null, null, base), null);
});

test("nothing outside the helper sends a GA4 event", () => {
  const root = new URL("../web/src/", import.meta.url).pathname;
  const offenders: string[] = [];
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.(ts|astro|mjs|js)$/.test(f) || p.endsWith("lib/track.ts")) continue;
      if (/gtag\(\s*["']event["']/.test(readFileSync(p, "utf8"))) offenders.push(p.slice(root.length));
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
});
