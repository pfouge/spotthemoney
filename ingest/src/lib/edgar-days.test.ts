// Offline tests for the EDGAR index fallback (fakes only, no network, no database). Run:
//   npx tsx --test ingest/src/lib/edgar-days.test.ts
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import {
  EdgarIndexDays, Through, DayLog, planDays, recheckWindow, parseIndexLine, parseIndexText, parseFullIndex,
  readLines, isMissing, easternToday, masterDaysFromListing, missingDaysError, GRACE_BUSINESS_DAYS,
  type IndexLine, type LineMeter,
} from "./edgar-days.js";
import {
  federalHolidays, isHoliday, isBusinessDay, businessDaysAfter, weekdaysBetween,
} from "../../../scripts/lib/sec-calendar.mjs";

// ── fakes ─────────────────────────────────────────────────────────────────

const BASE = "https://sec.test";
const HEADER = [
  "Description:           Master Index of EDGAR Dissemination Feed",
  "Last Data Received:    December 11, 2026",
  "Comments:              webmaster@sec.gov",
  "Anonymous FTP:         ftp://ftp.sec.gov/edgar/",
  " ",
  "CIK|Company Name|Form Type|Date Filed|Filename",
  "--------------------------------------------------------------------------------",
];

/** Two lines per accession (issuer and owner), as the real files have. */
function filing(day: string, acc: string, form = "4", full = true): string[] {
  const d = full ? day : day.replace(/-/g, "");
  return [`1045810|NVIDIA CORP|${form}|${d}|edgar/data/1045810/${acc}.txt`, `1234567|DOE JANE|${form}|${d}|edgar/data/1234567/${acc}.txt`];
}

interface FakeSec {
  listing: string[];          // days named in daily-index index.json
  daily: Record<string, string[]>; // day -> accessions; a listed day missing here answers 403
  full: Record<string, string[]> | null; // full index: day -> accessions (null = 403)
  amend?: Record<string, number>;
  requests: string[];
}

function http403(url: string): Error {
  return new Error(`HTTP 403 from ${new URL(url).host}${new URL(url).pathname} — likely a WAF`);
}

function deps(f: FakeSec, today: string, keep = (x: string) => x === "4") {
  const enc = new TextEncoder();
  return {
    base: BASE,
    today,
    keepForm: keep,
    countForm: (x: string) => x === "4" || x === "4/A",
    getJson: async (url: string) => {
      f.requests.push(url);
      if (!url.endsWith("/2026/QTR4/index.json")) throw http403(url);
      return { directory: { item: f.listing.map((d) => ({ name: `master.${d.replace(/-/g, "")}.idx` })) } };
    },
    getText: async (url: string) => {
      f.requests.push(url);
      const m = /master\.(\d{4})(\d{2})(\d{2})\.idx$/.exec(url);
      const day = m ? `${m[1]}-${m[2]}-${m[3]}` : "";
      const accs = f.daily[day];
      if (!accs) throw http403(url);
      return [...HEADER, ...accs.flatMap((a) => filing(day, a, "4", false))].join("\n") + "\n";
    },
    getStream: async (url: string) => {
      f.requests.push(url);
      if (!f.full || !url.endsWith("/full-index/2026/QTR4/master.idx")) throw http403(url);
      const lines = [...HEADER];
      for (const [day, accs] of Object.entries(f.full)) {
        for (const a of accs) lines.push(...filing(day, a));
        for (let i = 0; i < (f.amend?.[day] ?? 0); i++) lines.push(...filing(day, `9999999999-26-${String(i).padStart(6, "0")}`, "4/A"));
        lines.push(`1045810|NVIDIA CORP|10-Q|${day}|edgar/data/1045810/0001045810-26-${day.slice(8)}0000.txt`);
      }
      const bytes = enc.encode(lines.join("\n") + "\n");
      return (async function* () { for (let i = 0; i < bytes.length; i += 4096) yield bytes.subarray(i, i + 4096); })();
    },
  };
}

// ── the six required cases ────────────────────────────────────────────────

test("daily file answers 403 and the full index has the day: lines come from the full index", async () => {
  const f: FakeSec = { listing: ["2026-12-04", "2026-12-07"], daily: { "2026-12-04": ["0000000001-26-000001"] }, full: { "2026-12-07": ["0000000001-26-000007", "0000000001-26-000008"] }, amend: { "2026-12-07": 3 }, requests: [] };
  const idx = new EdgarIndexDays(deps(f, "2026-12-12"));
  await idx.listDaily("2026-12-04");
  const daily = await idx.resolve("2026-12-04");
  assert.equal(daily.kind, "daily");
  assert.deepEqual(daily.lines.map((l) => l.accession), ["0000000001-26-000001"]);
  const r = await idx.resolve("2026-12-07");
  assert.equal(r.kind, "full");
  assert.deepEqual(r.lines.map((l) => l.accession), ["0000000001-26-000007", "0000000001-26-000008"]);
  assert.equal(r.lines[0]!.filedAt, "2026-12-07");
  assert.equal(r.lines[0]!.file, "edgar/data/1045810/0000000001-26-000007.txt");
  assert.deepEqual(await idx.fullCounts("2026-12-07"), { "4": 4, "4/A": 6 });
  // A second day of the same quarter does not fetch the full index again.
  f.full!["2026-12-08"] = ["0000000001-26-000009"];
  const r2 = await idx.resolve("2026-12-08");
  assert.equal(r2.kind, "pending", "the full index was read once; a day added later waits for the next run");
  assert.equal(idx.stats.full_index_fetches, 1);
  assert.equal(f.requests.filter((u) => u.includes("full-index")).length, 1);
  const log = new DayLog();
  log.record("2026-12-04", "daily");
  log.record("2026-12-07", "full");
  assert.equal(log.stats().index_used, "daily+full");
  assert.deepEqual(log.stats().full_days, ["2026-12-07"]);
});

test("day missing from both indexes, inside the grace: pending, not an error", async () => {
  const f: FakeSec = { listing: ["2026-12-04"], daily: { "2026-12-04": ["a-1"] }, full: { "2026-12-04": ["0000000001-26-000001"] }, requests: [] };
  const idx = new EdgarIndexDays(deps(f, "2026-12-10"));
  await idx.listDaily("2026-12-04");
  const r = await idx.resolve("2026-12-07"); // Mon; Tue, Wed and Thu (today) have passed: 3 business days
  assert.equal(businessDaysAfter("2026-12-07", "2026-12-10"), 3);
  assert.equal(r.kind, "pending");
  assert.equal(r.lines.length, 0);
  const t = new Through("2026-12-04");
  t.notDone("2026-12-07");
  t.done("2026-12-08");
  assert.equal(t.value, "2026-12-04", "the resume point does not pass a pending day");
});

test("day missing from both indexes beyond the grace: error, with the fix named in the message", async () => {
  const f: FakeSec = { listing: [], daily: {}, full: { "2026-12-04": ["0000000001-26-000001"] }, requests: [] };
  const idx = new EdgarIndexDays(deps(f, "2026-12-11"));
  await idx.listDaily("2026-12-04");
  const r = await idx.resolve("2026-12-07");
  assert.equal(r.late, 4);
  assert.ok(r.late > GRACE_BUSINESS_DAYS);
  assert.equal(r.kind, "error");
  const log = new DayLog();
  log.record("2026-12-07", r.kind);
  assert.deepEqual(log.errorDays, ["2026-12-07"]);
  assert.match(missingDaysError(log.errorDays), /2026-12-07.*EXTRA_CLOSURES/);
  // The full index itself missing (403) is the same: nothing to read.
  const g: FakeSec = { listing: [], daily: {}, full: null, requests: [] };
  const idx2 = new EdgarIndexDays(deps(g, "2026-12-11"));
  assert.equal((await idx2.resolve("2026-12-07")).kind, "error");
  assert.equal((await idx2.resolve("2026-12-10")).kind, "pending");
  assert.equal(idx2.stats.full_index_missing, 1);
});

test("holiday missing from both indexes: holiday, no error, and the resume point moves over it", async () => {
  const f: FakeSec = { listing: ["2026-11-25", "2026-11-27"], daily: { "2026-11-25": ["x"], "2026-11-27": ["y"] }, full: null, requests: [] };
  const idx = new EdgarIndexDays(deps(f, "2026-12-11"));
  await idx.listDaily("2026-11-25");
  const r = await idx.resolve("2026-11-26"); // Thanksgiving, 11 business days ago
  assert.equal(r.kind, "holiday");
  assert.equal(f.requests.filter((u) => u.includes("full-index")).length, 0, "a holiday needs no full-index fetch");
  const t = new Through("2026-11-24");
  for (const d of ["2026-11-25", "2026-11-26", "2026-11-27"]) t.done(d);
  assert.equal(t.value, "2026-11-27");
  // Christmas 2026 is a Friday; Independence Day 2026 (a Saturday) is observed Friday July 3.
  assert.ok(isHoliday("2026-12-25"));
  assert.ok(isHoliday("2026-07-03"));
  assert.ok(!isHoliday("2026-07-04") && !isBusinessDay("2026-07-04"));
});

test("turn of the year: the new quarter has no listing and no full index yet, and nothing fails", async () => {
  // 2027 Q1: the SEC answers 403 for the daily listing and for the full index until the first file is there.
  const f: FakeSec = { listing: ["2026-12-30", "2026-12-31"], daily: { "2026-12-30": ["a"], "2026-12-31": ["b"] }, full: { "2026-12-31": ["0000000001-26-000031"] }, requests: [] };
  const idx = new EdgarIndexDays(deps(f, "2027-01-05"));
  await idx.listDaily("2026-12-30");
  assert.equal(idx.stats.daily_listings_read, 1);
  assert.equal(idx.stats.daily_listings_missing, 1, "the 2027 Q1 listing is missing, and that is not an error");
  assert.equal((await idx.resolve("2026-12-31")).kind, "daily");
  assert.equal((await idx.resolve("2027-01-01")).kind, "holiday");
  const first = await idx.resolve("2027-01-04"); // the first business day of the year, one business day ago
  assert.equal(first.kind, "pending");
  assert.equal(idx.stats.full_index_missing, 1);
  const t = new Through("2026-12-29");
  for (const d of ["2026-12-30", "2026-12-31", "2027-01-01"]) t.done(d);
  t.notDone("2027-01-04");
  assert.equal(t.value, "2027-01-01", "the resume point crosses the year and waits at the first business day");
  assert.deepEqual(planDays({ prevThrough: "2026-12-30", since: "2025-10-01", today: "2027-01-05" }).filter((d) => d >= "2027-01-01"), ["2027-01-01", "2027-01-04", "2027-01-05"]);
});

test("a late line added on the next night: the recheck stores it once", async () => {
  const day = "2026-12-07";
  const stored = new Set<string>();
  const runs: { full_days: string[] }[] = [];

  async function run(today: string, full: Record<string, string[]>, prevThrough: string | null): Promise<{ added: string[]; through: string | null }> {
    const f: FakeSec = { listing: ["2026-12-04"], daily: { "2026-12-04": [] }, full, requests: [] };
    const idx = new EdgarIndexDays(deps(f, today));
    const recheck = recheckWindow(runs.map((r) => r.full_days), today);
    const days = planDays({ prevThrough, since: "2026-10-01", today, recheck });
    await idx.listDaily(days[0]!);
    const log = new DayLog();
    const thr = new Through(prevThrough);
    const added: string[] = [];
    for (const d of days) {
      const r = await idx.resolve(d);
      log.record(d, r.kind);
      if (r.kind === "pending" || r.kind === "error") { thr.notDone(d); continue; }
      for (const l of r.lines) if (!stored.has(l.accession)) { stored.add(l.accession); added.push(l.accession); }
      thr.done(d);
    }
    runs.push({ full_days: log.stats().full_days as string[] });
    return { added, through: thr.value };
  }

  // Monday night: the day is read from the full index while the SEC is still adding lines.
  const r1 = await run("2026-12-08", { [day]: ["0000000001-26-000001", "0000000001-26-000002"] }, "2026-12-04");
  assert.deepEqual(r1.added, ["0000000001-26-000001", "0000000001-26-000002"]);
  assert.equal(r1.through, day);
  // Tuesday: a third line has appeared for Monday. It is past the resume point, yet re-read.
  const late = { [day]: ["0000000001-26-000001", "0000000001-26-000002", "0000000001-26-000003"], "2026-12-08": ["0000000001-26-000004"] };
  const r2 = await run("2026-12-09", late, r1.through);
  assert.deepEqual(r2.added, ["0000000001-26-000003", "0000000001-26-000004"]);
  // Wednesday: nothing new; the late line is not stored twice.
  const r3 = await run("2026-12-10", late, r2.through);
  assert.deepEqual(r3.added, []);
  assert.equal(stored.size, 4);
  // Outside the window (5 business days) the day is no longer re-read.
  assert.deepEqual(recheckWindow([[day]], "2026-12-14"), [day]);
  assert.deepEqual(recheckWindow([[day]], "2026-12-15"), []);
});

test("a 60 MB full index is parsed as a stream, never held whole", async () => {
  const enc = new TextEncoder();
  const target = 60 * 1024 * 1024;
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  let produced = 0;
  let n = 0;
  async function* body(): AsyncGenerator<Uint8Array> {
    yield enc.encode(HEADER.join("\n") + "\n");
    while (produced < target) {
      const parts: string[] = [];
      for (let i = 0; i < 2000; i++, n++) {
        const day = days[n % days.length]!;
        const form = n % 10 === 0 ? "4" : n % 10 === 1 ? "4/A" : "8-K";
        const acc = `00${String(1000000 + (n % 900000)).padStart(8, "0")}-26-${String(n).padStart(6, "0").slice(-6)}`;
        parts.push(`${1000 + (n % 50000)}|SOME COMPANY NAME NUMBER ${n} INCORPORATED|${form}|${day}|edgar/data/${1000 + (n % 50000)}/${acc}.txt`);
      }
      const chunk = enc.encode(parts.join("\n") + "\n");
      produced += chunk.byteLength;
      yield chunk;
    }
  }
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  gc();
  const heapBefore = process.memoryUsage().heapUsed;
  const meter: LineMeter = { bytes: 0, lines: 0, maxBuffered: 0 };
  const idx = await parseFullIndex(readLines(body(), meter), (f) => f === "4", (f) => f === "4" || f === "4/A", meter);
  gc();
  const heapGrowth = process.memoryUsage().heapUsed - heapBefore; // what is still held: the kept lines
  assert.ok(meter.bytes >= target, `read ${meter.bytes} bytes`);
  assert.equal(meter.lines, n + HEADER.length);
  assert.ok(meter.maxBuffered < 512 * 1024, `held at most ${meter.maxBuffered} characters at once`);
  const kept = [...idx.byDay.values()].reduce((s, a) => s + a.length, 0);
  assert.equal(kept, Math.ceil(n / 10));
  assert.equal(idx.daysSeen.size, days.length);
  // Holding the 60 MB file as one JS string alone would keep about 60 to 120 MB.
  console.log(`# 60 MB test: ${meter.bytes} bytes, ${meter.lines} lines, max held ${meter.maxBuffered} chars, heap kept ${Math.round(heapGrowth / 1048576)} MB`);
  assert.ok(heapGrowth < 40 * 1024 * 1024, `heap grew ${Math.round(heapGrowth / 1048576)} MB`);
});

// ── the pieces ────────────────────────────────────────────────────────────

test("index lines: both date formats, header and dashes skipped, form kept as written", () => {
  assert.deepEqual(parseIndexLine("1001250|ESTEE LAUDER COMPANIES INC|4|2026-12-07|edgar/data/1001250/0001628280-26-073892.txt"), {
    cik: "1001250", company: "ESTEE LAUDER COMPANIES INC", form: "4", filedAt: "2026-12-07",
    file: "edgar/data/1001250/0001628280-26-073892.txt", accession: "0001628280-26-073892",
  });
  assert.equal(parseIndexLine("1001250|X|4|20261207|edgar/data/1001250/0001628280-26-073892.txt")?.filedAt, "2026-12-07");
  assert.equal(parseIndexLine("CIK|Company Name|Form Type|Date Filed|Filename"), null);
  assert.equal(parseIndexLine("777|SOME | PIPE CO|4|20261113|edgar/data/777/0000000777-26-000001.txt"), null);
  assert.equal(parseIndexLine("888|NO DATE|4|2026127|edgar/data/888/0000000888-26-000001.txt"), null);
  const text = [...HEADER, "9|LOOKS|4|20261207|edgar/data/9/0000000009-26-000001.txt", ...filing("2026-12-07", "0000000001-26-000001", "4", false), ...filing("2026-12-07", "0000000001-26-000002", "4/A", false)].join("\n");
  // The line above the dashes is header: it is skipped even though it has the shape of data.
  const withHeaderLine = text.replace(HEADER[6]!, `9|LOOKS|4|20261207|edgar/data/9/0000000009-26-000009.txt\n${HEADER[6]}`);
  assert.deepEqual(parseIndexText(withHeaderLine, (f) => f === "4").map((l) => l.accession), ["0000000009-26-000001", "0000000001-26-000001"]);
  assert.deepEqual(parseIndexText(text, (f) => f === "4" || f === "4/A").map((l) => l.form), ["4", "4", "4/A"]);
});

test("full index: header up to the dashes skipped, one line per accession per day, counts per form", async () => {
  async function* lines() { for (const l of [...HEADER, ...filing("2026-12-07", "A-1"), ...filing("2026-12-07", "0000000001-26-000001"), ...filing("2026-12-08", "0000000001-26-000002", "4/A")]) yield l; }
  const idx = await parseFullIndex(lines(), (f) => f === "4", (f) => f === "4" || f === "4/A");
  assert.deepEqual([...idx.byDay.keys()], ["2026-12-07"]);
  assert.equal(idx.byDay.get("2026-12-07")!.length, 2);
  assert.deepEqual(idx.counts.get("2026-12-08"), { "4/A": 2 });
  assert.ok(idx.daysSeen.has("2026-12-08"));
});

test("readLines: CRLF, a line split across chunks, a multi-byte character split across chunks, no final newline", async () => {
  const bytes = new TextEncoder().encode("a|b\r\nsé|c\nlast");
  async function* chunks() { for (let i = 0; i < bytes.length; i += 3) yield bytes.subarray(i, i + 3); }
  const out: string[] = [];
  for await (const l of readLines(chunks())) out.push(l);
  assert.deepEqual(out, ["a|b", "sé|c", "last"]);
});

test("plan: weekdays from the re-read days to today, recheck days added, weekends never", () => {
  assert.deepEqual(planDays({ prevThrough: "2026-12-04", since: "2026-10-01", today: "2026-12-12" }),
    ["2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
  assert.deepEqual(planDays({ prevThrough: "2026-12-10", since: "2026-10-01", today: "2026-12-11", recheck: ["2026-12-07", "2026-12-06"] }),
    ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"]);
  assert.deepEqual(planDays({ prevThrough: null, since: "2026-12-10", today: "2026-12-14" }), ["2026-12-10", "2026-12-11", "2026-12-14"]);
});

test("today is never read from the full index: it is still being filed", async () => {
  const f: FakeSec = { listing: [], daily: {}, full: { "2026-12-11": ["0000000001-26-000001"] }, requests: [] };
  const idx = new EdgarIndexDays(deps(f, "2026-12-11"));
  assert.equal((await idx.resolve("2026-12-11")).kind, "pending");
  assert.equal(f.requests.length, 0);
});

test("errors other than a missing file are thrown, for the caller's outage count", async () => {
  const d = deps({ listing: [], daily: {}, full: {}, requests: [] }, "2026-12-11");
  const idx = new EdgarIndexDays({ ...d, getStream: async () => { throw new Error("HTTP 503 from www.sec.gov/Archives/edgar/full-index/2026/QTR4/master.idx"); } });
  await assert.rejects(idx.resolve("2026-12-07"), /503/);
  const idx2 = new EdgarIndexDays({ ...d, getJson: async () => { throw new Error("fetch failed"); } });
  await assert.rejects(idx2.listDaily("2026-12-01"), /fetch failed/);
  assert.ok(isMissing(new Error("HTTP 403 from www.sec.gov/x")));
  assert.ok(isMissing(new Error("HTTP 404 from www.sec.gov/x")));
  assert.ok(!isMissing(new Error("HTTP 429 from www.sec.gov/x")));
});

test("calendar: 2026 federal holidays, observed days, business-day counts", () => {
  assert.deepEqual(federalHolidays(2026), [
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03",
    "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25",
  ]);
  assert.ok(federalHolidays(2027).includes("2027-12-31"), "New Year's Day 2028 is a Saturday: observed Friday Dec 31, 2027");
  assert.ok(federalHolidays(2027).includes("2027-12-24"), "Christmas 2027 is a Saturday: observed Friday Dec 24");
  assert.ok(isHoliday("2025-12-24") && isHoliday("2025-12-26"), "EDGAR closed by executive order");
  assert.equal(businessDaysAfter("2026-12-04", "2026-12-08"), 2);
  assert.equal(businessDaysAfter("2026-11-25", "2026-11-30"), 2, "Thanksgiving is not a business day");
  assert.deepEqual(weekdaysBetween("2026-12-04", "2026-12-08"), ["2026-12-04", "2026-12-07", "2026-12-08"]);
});

test("Eastern today: 02:30 UTC is still the previous day in New York", () => {
  assert.equal(easternToday(new Date("2026-12-12T02:30:00Z")), "2026-12-11");
  assert.equal(easternToday(new Date("2026-12-12T17:00:00Z")), "2026-12-12");
});

test("daily listing: master files only", () => {
  assert.deepEqual(masterDaysFromListing({ directory: { item: [{ name: "master.20261204.idx" }, { name: "form.20261204.idx" }, { name: "master.20261201.idx" }] } }),
    ["2026-12-01", "2026-12-04"]);
});

// keep the type import used
export type _L = IndexLine;
