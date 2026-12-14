// Checks the employer gifts page (/employer-gifts/), its data file, its CSV file, the sections on company and
// member pages and the gate (web/src/lib/employergifts.ts) against the CSV file other code writes:
//   node scripts/verify-employer-page.mjs <base-url> [--sample N]
//   DATABASE_URL=postgres://... node scripts/verify-employer-page.mjs <base-url>   (also recounts from the tables)
// No browser. Oracle: /downloads/employer-gifts-<cycle>.csv, with THIS script's own copy of the employer key,
// the non-employer words and the credit rule (employerKey below must stay in step with lib/employergifts.ts;
// the unit test and this script both pin the spelling cases). Shown build: the CSV's own rows must obey the rules
// (no non-employer key, no joint fundraising committee while the credit constant is false, keys that are keys),
// then the hub's table, chart links, printed details and data file are recounted from it, sampled company and
// member sections are compared cell for cell, and the wording rule is checked. With DATABASE_URL every CSV row is
// also recomputed from member_committees and employer_gift_totals. Hidden build (a committee not yet read): the
// page is noindex, says "N of M committees read", has no tables and is in no sitemap, search index, llms.txt or
// catalogue, and no company or member page has a section.
import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4321").replace(/\/$/, "");
const sampleAt = args.indexOf("--sample");
const sample = sampleAt >= 0 ? Number(args[sampleAt + 1]) : 12;
const HUB = "/employer-gifts/";
// The credit rule, restated. Flip with web/src/lib/employergifts.ts CREDIT_SINGLE_MEMBER_JFC.
const CREDIT_ROLES = ["principal", "leadership"], CREDIT_SINGLE_MEMBER_JFC = false;
const VIA = { principal: "campaign committee", leadership: "leadership PAC", jfc: "joint fundraising committee" };
const credited = (r) => CREDIT_ROLES.includes(r.role) || (CREDIT_SINGLE_MEMBER_JFC && r.role === "jfc" && Number(r.members_in_jfc) === 1);
let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failures++; console.log(`✗ ${msg}`); } return !!cond; };
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, text: await r.text() }; };
const text = (s) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const rowsOf = (html) => [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => ({ tag: m[0].slice(0, m[0].indexOf(">") + 1), cells: [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]) })).filter((r) => r.cells.length);
const attr = (tag, name) => (tag.match(new RegExp(`${name}="([^"]*)"`)) ?? [])[1];
const mainOf = (html) => (html.match(/<main[\s\S]*?<\/main>/) ?? [html])[0];
const usd = (x) => `$${Math.round(x).toLocaleString("en-US")}`;
const nf = (n) => Number(n).toLocaleString("en-US");
const cents = (x) => Math.round(Number(x) * 100);
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

// ── the employer key, restated (lib/employergifts.ts employerKey; the site's name rule is shared/src/orgname.ts) ──
const SUFFIX = /\b(INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LLC|LTD|LIMITED|PLC|THE|HOLDINGS?|GROUP)\b/g;
const TRAIL = new Set(["PBC", "LP", "LLP", "PC", "NA", "USA", "AND"]);
function employerKey(s) {
  const t = String(s ?? "").toUpperCase().replace(/&/g, " AND ").replace(/[!-/:-@[-`{-~]/g, " ");
  const toks = t.replace(/[.,'"()]/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  while (toks.length > 1 && TRAIL.has(toks[toks.length - 1])) toks.pop();
  return toks.join(" ");
}
const NON = JSON.parse(readFileSync(new URL("../web/src/lib/employer-nonemployer.json", import.meta.url), "utf8"));
const nonEmployer = (k) => k === "" || NON.keys.includes(k) || NON.prefixes.some((p) => k.startsWith(p));
const ALIASES = JSON.parse(readFileSync(new URL("../web/src/lib/employer-aliases.json", import.meta.url), "utf8")).aliases;
const BLOCKED = JSON.parse(readFileSync(new URL("../web/src/lib/employer-blocked.json", import.meta.url), "utf8")).keys;
for (const [c, k] of [["ANTHROPIC PBC", "ANTHROPIC"], ["MICROSOFT CORPORATION", "MICROSOFT"], ["GOOGLE, LLC", "GOOGLE"], ["NOT-EMPLOYED", "NOT EMPLOYED"], ["N/A", "N A"]]) ok(employerKey(c) === k, `employerKey(${c}) is ${k}`);

function parseCsv(txt) {
  const out = []; let row = [], cell = "", q = false;
  const s = txt.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); out.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  const head = out.shift() ?? [];
  return out.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const unquote = (s) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s);

const hub = await get(HUB);
if (hub.status !== 200) { console.log(`✗ ${HUB} answered ${hub.status}`); process.exit(1); }
const hubMain = text(mainOf(hub.text));
const cat = JSON.parse((await get("/data/catalog.json")).text);
const files = cat.csv.files.filter((f) => /^\/downloads\/employer-gifts-\d{4}\.csv$/.test(f.path));
const sitemap = (await get("/sitemaps/pages.xml")).text;
const llms = (await get("/llms.txt")).text;
const search = (await get("/data/search.json")).text;
const dataRes = await get("/data/employer-gifts.json");
const data = dataRes.status === 200 ? JSON.parse(dataRes.text) : null;
ok(!!data && ["built", "defaultCycle", "cycles", "data"].every((k) => k in data) && Object.keys(data).join(",") === "built,defaultCycle,cycles,data", "the data file is served with its four top-level keys");
ok((await get("/methodology/")).text.includes('id="employer-gifts"'), "the methodology has #employer-gifts");
const guide = await get("/guides/campaign-donations-fec-data/");
ok(guide.status === 200 && guide.text.includes('id="employer-gifts"'), "the FEC guide has #employer-gifts");
ok(/href="\/employer-gifts\/"/.test(hub.text), "the Washington menu links to the hub");

// ── hidden build ─────────────────────────────────────────────────────────────────────────────
if (files.length === 0) {
  ok(/<meta name="robots" content="[^"]*noindex/.test(hub.text), "a hub that is not shown is noindex");
  ok(/data-eg-state="loading"/.test(hub.text), "a hub that is not shown says the load is in progress");
  ok(/\d[\d,]* of \d[\d,]* committees read/.test(hubMain) || /No employer figures/.test(hubMain), `the hidden hub says how far the load is (${hubMain.match(/\d[\d,]* of \d[\d,]* committees read[^.]*/)?.[0] ?? "no committees on file"})`);
  ok(!/data-eg-root|<table[^>]*data-eg-table|data-eg="rows"/.test(hub.text), "the hidden hub has no controls, chart or table");
  ok(!/<section class="eg-detail"|<tr[^>]*data-co=/.test(hub.text), "the hidden hub has no group detail");
  ok(!sitemap.includes(`${HUB}</loc>`), "the sitemap omits the hidden hub");
  ok(!llms.includes(HUB), "llms.txt omits the hidden hub");
  ok(!search.includes(HUB), "the search index omits the hidden hub");
  ok(!cat.csv.files.some((f) => /employer-gifts/.test(f.path)), "the catalogue lists no employer gifts CSV file while hidden (the data file is a working file and is always listed, empty)");
  ok(!!data && data.cycles.length === 0 && Object.keys(data.data).length === 0, "the data file holds no cycle while hidden");
  const dl = await get("/downloads/");
  ok(!dl.text.includes("employer-gifts-"), "/downloads/ lists no employer gifts file while hidden");
  let sections = 0, pagesRead = 0;
  for (const path of ["/stocks/msft/", "/stocks/nvda/", "/stocks/pltr/", "/stocks/lmt/", "/stocks/aapl/", "/stocks/amd/", "/congress/jordan-whitfield/", "/congress/elena-marsh/", "/congress/samuel-okafor/", "/congress/priya-lindqvist/"]) {
    const r = await get(path); if (r.status !== 200) continue;
    pagesRead++; if (/data-employer-gifts/.test(r.text)) sections++;
  }
  ok(sections === 0, `no company or member page has an employer gifts section while hidden (${pagesRead} read)`);
  console.log(`${failures === 0 ? "✓" : "✗"} employer gifts: hidden build, ${checks} checks, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

// ── shown build: the CSV is the oracle ───────────────────────────────────────────────────────
ok(files.length === 1, `one employer gifts CSV file is listed (${files.length})`);
const file = files[0];
const cycle = Number(file.path.match(/(\d{4})\.csv$/)[1]);
const csv = parseCsv((await get(file.path)).text).map((r) => ({ ...r, employer_label: unquote(r.employer_label), member: unquote(r.member) }));
const COLS = ["cycle", "employer_key", "employer_label", "company", "company_page", "member", "bioguide_id", "party", "chamber", "state", "total", "contributions", "committee_roles"];
ok(csv.length > 0 && Object.keys(csv[0]).join(",") === COLS.join(","), "the CSV has the documented columns in order");
ok(csv.length === file.rows, "the CSV rows equal the catalogue's row count");
ok(file.about.length >= 50 && file.title.length > 0, "the CSV's catalogue description is 50 characters or more");
ok(csv.every((r) => Number(r.cycle) === cycle), "every CSV row is for the file's cycle");
ok(!(await get("/downloads/")).text.includes(file.name) ? false : true, "/downloads/ lists the CSV file");
ok(cat.workingFiles.some((w) => w.path === "/data/employer-gifts.json"), "the catalogue lists the data file as a working file");

function partyBucket(party) {
  const p = String(party ?? "").toLowerCase();
  return p === "d" || p.startsWith("dem") ? "D" : p === "r" || p.startsWith("rep") ? "R" : "O";
}
const groups = new Map();
for (const r of csv) {
  let g = groups.get(r.employer_key);
  if (!g) { g = { key: r.employer_key, label: r.employer_label, company: r.company, companyPage: r.company_page, rows: [], total: 0, contributions: 0, dem: 0, rep: 0, other: 0 }; groups.set(r.employer_key, g); }
  const c = cents(r.total);
  g.rows.push(r); g.total += c; g.contributions += Number(r.contributions);
  // The roster writes the party either as a letter or as a word (production: "Democrat"); bucket as the page does.
  const pb = partyBucket(r.party);
  if (pb === "D") g.dem += c; else if (pb === "R") g.rep += c; else g.other += c;
}
const all = [...groups.values()];
ok(all.filter((g) => !g.company).length <= 500, `the CSV holds at most 500 unmatched groups (${all.filter((g) => !g.company).length})`);
for (let i = 1; i < all.length; i++) if (all[i].total > all[i - 1].total) { ok(false, `CSV groups are ordered by total (${all[i - 1].key} then ${all[i].key})`); break; }
ok(all.every((g) => g.rows.every((r) => r.employer_label === g.label && r.company === g.company && r.company_page === g.companyPage)), "a group's label and company are the same on every row");
ok(all.every((g) => !nonEmployer(g.key) && !nonEmployer(employerKey(g.label))), "no group is a non-employer word (retired, not employed, none ...)");
ok(all.every((g) => employerKey(g.key) === g.key), "every group key is a key (employerKey of it is itself)");
ok(all.filter((g) => !g.company).every((g) => employerKey(g.label) === g.key), "an unmatched group's key is the key of its label");
ok(all.filter((g) => g.company).every((g) => /^https?:\/\/[^/]+\/(stocks|companies)\/[^/]+\/$/.test(g.companyPage)), "a matched group has a company page address");
ok(all.filter((g) => g.company).every((g) => g.label === g.company), "a matched group is labelled with the company's name");
ok(all.every((g) => g.rows.every((r) => r.committee_roles.split("; ").every((x) => Object.entries(VIA).some(([role, v]) => v === x && (CREDIT_ROLES.includes(role) || (CREDIT_SINGLE_MEMBER_JFC && role === "jfc"))))) ), "committee_roles holds only credited roles (no joint fundraising committee while the constant is false)");
ok(all.every((g) => g.total > 0 && g.rows.every((r) => cents(r.total) > 0)), "every group and member amount is above zero");
ok(all.every((g) => new Set(g.rows.map((r) => r.member + "|" + r.state)).size === g.rows.length), "a member appears once in a group");
ok(!all.some((g) => BLOCKED.includes(g.key) && g.company), "no blocked key is matched");
ok(all.every((g) => g.rows.every((r, i, a) => i === 0 || cents(a[i - 1].total) >= cents(r.total))), "members within a group are ordered by amount");
const aliasKeys = new Set(Object.keys(ALIASES));
ok(all.filter((g) => g.company).every((g) => g.company === g.label), "alias and name matches carry the company name");
void aliasKeys;

const matchedAll = all.filter((g) => g.company);
const defaultPool = matchedAll.length ? "site" : "all";
const pools = { site: matchedAll, all };
const pool = pools[defaultPool];
const members = new Set(pool.flatMap((g) => g.rows.map((r) => r.member + "|" + r.state)));

// ── the hub page ─────────────────────────────────────────────────────────────────────────────
ok(!/<meta name="robots" content="[^"]*noindex/.test(hub.text), "a shown hub is indexable");
ok(hub.text.includes("data-answer"), "the hub has an answer block");
ok(sitemap.includes(`${HUB}</loc>`), "the sitemap lists the hub");
ok(llms.includes(HUB), "llms.txt lists the hub");
ok(JSON.parse(search).some((r) => r[0] === "Employer gifts" && r[3] === HUB), "the search index lists the hub with kind Employer gifts");
ok(/"@type":"Dataset"/.test(hub.text) && /"description":"[^"]{50,}/.test(hub.text), "the hub has a Dataset with a description of 50 characters or more");
const title = (hub.text.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? "";
ok(title.length > 0 && title.length <= 70 && /cycle|employer/i.test(title), `the title is short and names the page (${title.length} characters)`);
const stripVals = Object.fromEntries([...hub.text.matchAll(/data-eg="(cycle|groups|total|contributions|members)">([^<]*)</g)].map((m) => [m[1], m[2]]));
const poolTotal = pool.reduce((a, g) => a + g.total, 0), poolCount = pool.reduce((a, g) => a + g.contributions, 0);
ok(stripVals.cycle === String(cycle), `the figures strip says cycle ${cycle}`);
// The CSV holds every matched group, so the default (site) pool can always be recounted from it.
if (matchedAll.length >= 1 || all.length < 500) {
  ok(stripVals.groups === nf(pool.length), `the strip counts ${pool.length} groups (${stripVals.groups})`);
  ok(stripVals.total === usd(poolTotal / 100), `the strip's total is the CSV's ${usd(poolTotal / 100)} (${stripVals.total})`);
  ok(stripVals.contributions === nf(poolCount), `the strip's contributions are the CSV's ${nf(poolCount)} (${stripVals.contributions})`);
  ok(stripVals.members === nf(members.size), `the strip counts ${members.size} members credited (${stripVals.members})`);
}
const trs = rowsOf((hub.text.match(/<tbody data-eg="rows">[\s\S]*?<\/tbody>/) ?? [""])[0]);
const expectTop = pool.slice(0, 100);
ok(trs.length >= Math.min(expectTop.length, 100) && trs.length <= 100, `the table has ${trs.length} rows (CSV expects ${expectTop.length})`);
const hubKeys = [];
trs.forEach((r, i) => {
  const key = decodeURIComponent((r.cells[0].match(/#co=([^&"]+)/) ?? [])[1] ?? "");
  hubKeys.push(key);
  const g = pool.find((x) => x.key === key);
  if (!g) { ok(i >= expectTop.length || false, `table row ${i + 1} (${key}) is a group in the CSV`); return; }
  ok(g === expectTop[i], `table row ${i + 1} is ${expectTop[i]?.key} (${key})`);
  ok(text(r.cells[0]) === g.label, `${key}: label`);
  ok(text(r.cells[1]) === usd(g.total / 100), `${key}: total ${text(r.cells[1])} vs ${usd(g.total / 100)}`);
  ok(text(r.cells[2]) === nf(g.contributions), `${key}: contributions`);
  ok(text(r.cells[3]) === nf(g.rows.length), `${key}: members credited ${text(r.cells[3])} vs ${g.rows.length}`);
  ok(text(r.cells[4]) === pct(g.dem, g.total) && text(r.cells[5]) === pct(g.rep, g.total), `${key}: party shares ${text(r.cells[4])}/${text(r.cells[5])} vs ${pct(g.dem, g.total)}/${pct(g.rep, g.total)}`);
  ok(g.company ? text(r.cells[6]) === g.company && r.cells[6].includes(new URL(g.companyPage).pathname) : text(r.cells[6]) === "—", `${key}: company page cell`);
});
// the chart: one linked bar per group, in the table's order, in series colours only
const svg = (hub.text.match(/<figure[^>]*id="employer-gifts-chart"[\s\S]*?<\/figure>/) ?? [""])[0];
const links = [...svg.matchAll(/<a href="([^"]*#co=[^"]+)"/g)].map((m) => decodeURIComponent(m[1].match(/#co=([^&]+)/)[1]));
ok(links.length === Math.min(20, trs.length), `the chart has ${links.length} bars, one per top group up to 20`);
ok(links.every((k, i) => k === hubKeys[i]), "the chart's bars are the table's first groups in order");
ok(!/v-buy|v-sell/.test(svg), "the chart never uses the buy and sell colours");
ok((svg.match(/class="v-c[124]"/g) ?? []).length >= links.length, "the chart bars use the series classes");
ok(/Democrats/.test(svg) && /Republicans/.test(svg), "the chart's legend names Democrats and Republicans");
// printed detail for the top three groups
const details = [...hub.text.matchAll(/<section class="eg-detail" data-co="([^"]*)"[\s\S]*?<\/section>/g)];
ok(details.length === Math.min(3, trs.length), `${details.length} groups are printed in full without JavaScript`);
details.forEach((d, i) => {
  const g = pool.find((x) => x.key === d[1].replace(/&amp;/g, "&"));
  if (!ok(!!g && g === expectTop[i], `printed detail ${i + 1} is the table's group ${i + 1}`)) return;
  const rs = rowsOf(d[0]);
  ok(rs.length === g.rows.length, `${g.key}: ${rs.length} member rows printed vs ${g.rows.length} in the CSV`);
  rs.forEach((r, j) => {
    const c = g.rows[j];
    ok(text(r.cells[0]) === c.member && text(r.cells[4]) === usd(Number(c.total)) && text(r.cells[5]) === nf(c.contributions) && text(r.cells[6]) === c.committee_roles.replace(/; /g, ", "), `${g.key} / ${c.member}: row ${text(r.cells[0])} ${text(r.cells[4])} ${text(r.cells[6])}`);
  });
});

// ── the data file ────────────────────────────────────────────────────────────────────────────
if (data) {
  ok(data.cycles.includes(cycle) && data.defaultCycle === cycle, "the data file's default cycle is the CSV's cycle");
  const dc = data.data[String(cycle)];
  ok(!!dc && ["stats", "site", "all", "extra"].every((k) => k in dc), "the data file has stats, site, all and extra for the cycle");
  if (dc) {
    ok(dc.site.length <= 100 && dc.all.length <= 100, "each pool holds at most 100 groups");
    ok(dc.extra.every((g) => g.company), "the groups beyond the top 100 are matched ones");
    for (const [name, list] of [["site", dc.site], ["all", dc.all], ["extra", dc.extra]]) {
      ok(list.every((g) => g.rows.length === g.members), `${name}: member counts equal rows`);
      ok(list.every((g) => cents(g.rows.reduce((a, r) => a + cents(r[5]), 0) / 100) === cents(g.total)), `${name}: member amounts add up to the group total`);
      ok(list.every((g) => Math.abs(cents(g.dem) + cents(g.rep) + cents(g.other) - cents(g.total)) <= 1), `${name}: party parts add up to the group total`);
      ok(list.every((g) => !nonEmployer(g.key)), `${name}: no non-employer group`);
    }
    ok(dc.all.map((g) => g.key).join("|") === all.slice(0, dc.all.length).map((g) => g.key).join("|"), "the data file's all pool is the CSV's top groups in order");
    ok(dc.site.slice(0, matchedAll.length).map((g) => g.key).join("|") === matchedAll.slice(0, dc.site.length).map((g) => g.key).join("|"), "the data file's site pool is the CSV's matched groups in order");
    for (const g of dc.all) { const c = groups.get(g.key); if (c) ok(cents(g.total) === c.total && g.rows.length === c.rows.length, `data file ${g.key}: total and members equal the CSV's`); }
    ok(JSON.stringify(dc).length < 6_000_000, "the data file stays small");
  }
}

// ── company sections ─────────────────────────────────────────────────────────────────────────
const redirects = JSON.parse((await get("/data/stock-redirects.json")).text || "{}");
void redirects;
let sectionsChecked = 0;
const matchedPages = [...new Map(matchedAll.map((g) => [new URL(g.companyPage).pathname, g])).entries()];
for (const [path, g] of matchedPages) {
  const page = await get(path);
  if (!ok(page.status === 200, `${path} answers`)) continue;
  const sec = (page.text.match(/<section[^>]*data-employer-gifts[^>]*>[\s\S]*?<\/section>/) ?? [""])[0];
  if (!ok(!!sec, `${path} has the employer gifts section`)) continue;
  sectionsChecked++;
  const sm = text(sec);
  ok(sm.includes(`People who list ${g.label} as their employer made ${nf(g.contributions)} itemized`) && sm.includes(`worth ${usd(g.total / 100)}`), `${path}: summary names ${g.label}, ${nf(g.contributions)} contributions, ${usd(g.total / 100)}`);
  ok(sm.includes(`${pct(g.dem, g.total)} to Democrats and ${pct(g.rep, g.total)} to Republicans`), `${path}: party split`);
  const rs = rowsOf(sec);
  ok(rs.length === Math.min(10, g.rows.length), `${path}: ${rs.length} member rows (CSV: ${Math.min(10, g.rows.length)})`);
  rs.forEach((r, j) => ok(text(r.cells[0]) === g.rows[j].member && text(r.cells[3]) === usd(Number(g.rows[j].total)) && text(r.cells[4]) === nf(g.rows[j].contributions), `${path}: member row ${j + 1} is ${g.rows[j].member}`));
  ok(sec.includes(`href="/employer-gifts/#co=${encodeURIComponent(g.key)}`), `${path}: links to the hub's group`);
  ok(/is a floor|floor/.test(sm) && /own PAC is not included/.test(sm), `${path}: the caveat is there`);
  ok(!new RegExp(`${g.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (gave|donated)`, "i").test(sm), `${path}: never says the company gave or donated`);
}
// pages with a section are exactly the matched companies
const pagesSample = [...new Set([...hubKeys.length ? [] : [], ...[...sitemap.matchAll(/<loc>[^<]*?(\/stocks\/[a-z0-9.-]+\/|\/companies\/[a-z0-9-]+\/)<\/loc>/g)].map((m) => m[1])])].slice(0, 60);
const matchedPaths = new Set(matchedPages.map(([p]) => p));
let extraSections = 0;
for (const p of pagesSample) if (!matchedPaths.has(p)) { const r = await get(p); if (/data-employer-gifts[ =>]/.test(r.text) && !/data-employer-gifts-member/.test(r.text)) extraSections++; }
ok(extraSections === 0, `no company page outside the CSV's matched groups has a section (${pagesSample.length} pages read)`);

// ── member sections ──────────────────────────────────────────────────────────────────────────
const memberPaths = new Map();
if (data) for (const g of [...data.data[String(cycle)].all, ...data.data[String(cycle)].site, ...data.data[String(cycle)].extra]) for (const r of g.rows) if (r[1]) memberPaths.set(r[1], r[0]);
const byMember = new Map();
for (const g of all) for (const r of g.rows) { const l = byMember.get(r.member) ?? []; l.push({ g, r }); byMember.set(r.member, l); }
let memberChecked = 0;
for (const [path, name] of [...memberPaths.entries()].slice(0, Math.max(sample, 4))) {
  const page = await get(path);
  if (!ok(page.status === 200, `${path} answers`)) continue;
  const sec = (page.text.match(/<section[^>]*data-employer-gifts-member[^>]*>[\s\S]*?<\/section>/) ?? [""])[0];
  if (!ok(!!sec, `${path} has the employer section`)) continue;
  memberChecked++;
  const sm = text(sec);
  ok(sm.includes(`Largest employers of donors to ${name}'s committees`), `${path}: heading names ${name}`);
  const rs = rowsOf(sec);
  ok(rs.length >= 1 && rs.length <= 10, `${path}: ${rs.length} employer rows`);
  const amounts = rs.map((r) => Number(text(r.cells[1]).replace(/[$,]/g, "")));
  ok(amounts.every((a, i) => i === 0 || amounts[i - 1] >= a), `${path}: employers are ordered by amount`);
  const mine = new Map((byMember.get(name) ?? []).map(({ g, r }) => [g.label, Number(r.total)]));
  for (const r of rs) {
    const label = text(r.cells[0]);
    if (mine.has(label)) ok(usd(mine.get(label)) === text(r.cells[1]), `${path}: ${label} ${text(r.cells[1])} vs CSV ${usd(mine.get(label))}`);
    ok(!nonEmployer(employerKey(label)), `${path}: ${label} is an employer`);
    const link = (r.cells[0].match(/href="([^"]+)"/) ?? [])[1];
    const g = all.find((x) => x.label === label);
    if (g) ok(g.company ? !!link && link === new URL(g.companyPage).pathname : !link, `${path}: ${label} links to a company page only when matched`);
  }
  ok(/itemized contributions with no employer given/.test(sm) || !/Left out of the table/.test(sm), `${path}: the none line says what it is`);
}
ok(memberChecked > 0, `${memberChecked} member sections were checked`);

// ── wording ──────────────────────────────────────────────────────────────────────────────────
const bodies = [hubMain];
for (const [path] of matchedPages.slice(0, 3)) bodies.push(text((await get(path)).text.match(/<section[^>]*data-employer-gifts[^>]*>[\s\S]*?<\/section>/)?.[0] ?? ""));
for (const b of bodies) {
  ok(!/\b(donated|donates)\b/i.test(b) && !/\b[A-Z][A-Za-z&.]+ (gave|gives) (to|\$)/.test(b), "the page never says a company or employer gave or donated");
  ok(!/\bPAC money\b|\bbribe|\binfluence|\bbought\b/i.test(b), "no word about motive or effect");
}
ok(/people who list/i.test(hubMain) && /floor/.test(hubMain) && /own PAC is not included/.test(hubMain), "the hub says people who list an employer, a floor, and no company PAC");
ok(!/—/.test((hub.text.match(/<p class="lede">[\s\S]*?<\/p>/) ?? [""])[0]) && !/ — /.test(hubMain.replace(/ — /g, " — ").slice(0, 0)), "no em-dash in the lede");

// ── recount from the tables ──────────────────────────────────────────────────────────────────
if (process.env.DATABASE_URL) {
  let postgres;
  try { postgres = (await import("postgres")).default; } catch { postgres = null; }
  if (postgres) {
    const sql = postgres(process.env.DATABASE_URL, { max: 1 });
    const mc = await sql`select m.committee_fec_id, m.role, m.members_in_jfc, p.full_name from member_committees m join people p on p.id = m.person_id`;
    const credit = new Map();
    for (const r of mc.filter(credited)) { const l = credit.get(r.committee_fec_id) ?? new Set(); l.add(r.full_name); credit.set(r.committee_fec_id, l); }
    const mine = new Map([...credit].filter(([, v]) => v.size === 1).map(([k, v]) => [k, [...v][0]]));
    const roleOf = new Map(mc.filter(credited).map((r) => [r.committee_fec_id, r.role]));
    const totals = await sql`select committee_fec_id, employer, total::float8 as total, count from employer_gift_totals where cycle = ${cycle}`;
    // key -> member -> { cents, count }; the keys of a company's group are its name's key and the aliases that resolve to its page
    const byKey = new Map();
    for (const t of totals) {
      const m = mine.get(t.committee_fec_id); if (!m) continue;
      const k = employerKey(t.employer); if (nonEmployer(k)) continue;
      const x = byKey.get(k) ?? new Map(); byKey.set(k, x);
      const y = x.get(m) ?? { c: 0, n: 0, roles: new Set() }; x.set(m, y);
      y.c += cents(t.total ?? 0); y.n += Number(t.count ?? 0); y.roles.add(VIA[roleOf.get(t.committee_fec_id)]);
    }
    let bad = 0;
    for (const g of all) {
      const keys = new Set([g.key]);
      if (g.company) {
        keys.add(employerKey(g.company));
        const tail = new URL(g.companyPage).pathname;
        for (const [k, tk] of Object.entries(ALIASES)) if ((redirects[tk.toLowerCase()] ?? `/stocks/${tk.toLowerCase()}/`) === tail) keys.add(k);
      }
      const sums = new Map();
      for (const k of keys) for (const [m, v] of byKey.get(k) ?? []) { const s = sums.get(m) ?? { c: 0, n: 0, roles: new Set() }; sums.set(m, s); s.c += v.c; s.n += v.n; for (const r of v.roles) s.roles.add(r); }
      const exp = [...sums].filter(([, v]) => v.c > 0);
      if (!ok(exp.length === g.rows.length, `SQL ${g.key}: ${exp.length} members vs ${g.rows.length} in the CSV`)) { bad++; continue; }
      for (const r of g.rows) {
        const e = sums.get(r.member);
        const same = e && e.c === cents(r.total) && e.n === Number(r.contributions) && [...e.roles].sort((a, b) => Object.values(VIA).indexOf(a) - Object.values(VIA).indexOf(b)).join("; ") === r.committee_roles;
        if (!ok(!!same, `SQL ${g.key} / ${r.member}: ${e ? `${e.c / 100} ${e.n} ${[...e.roles].join("; ")}` : "none"} vs CSV ${r.total} ${r.contributions} ${r.committee_roles}`)) bad++;
      }
    }
    // an unmatched key outside the CSV must not outrank the CSV's last group
    const last = all.at(-1);
    if (last && all.length >= 500) for (const [k, x] of byKey) if (!groups.has(k)) { const t = [...x.values()].reduce((a, v) => a + Math.max(0, v.c), 0); ok(t <= last.total || all.some((g) => g.company), `SQL: ${k} (${t / 100}) is below the CSV's last group`); }
    console.log(`SQL recount: ${all.length} groups, ${totals.length} stored rows, ${bad} problems`);
    await sql.end();
  }
}

console.log(`${failures === 0 ? "✓" : "✗"} employer gifts: cycle ${cycle}, ${all.length} groups (${matchedAll.length} matched), ${csv.length} CSV rows, ${sectionsChecked} company sections, ${memberChecked} member sections; ${checks} checks, ${failures} failed`);
process.exit(failures ? 1 : 0);
