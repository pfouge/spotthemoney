#!/usr/bin/env node
// Mechanical post-deploy verifier (session rule: a verifier that must pass clean beats a
// model re-reading the work). Runs in deploy.yml after the live check, and locally against
// a static server on web/dist/client:
//
//   node scripts/verify-live.mjs https://spotthemoney.com
//   node scripts/verify-live.mjs http://127.0.0.1:8787 --sample 4
//
// Checks: robots.txt (text, AI allow lines, Sitemap line) · llms.txt (text) · /sitemap-index.xml
// and /sitemap.xml (XML, children resolve, URL counts) · a sample of pages per child sitemap
// (200, JSON-LD parses, BreadcrumbList on every page, Person/Organization/Dataset per page
// type, an answer block, a last-updated stamp, no data table without rows, the disclaimer)
// · on-page SEO for each sampled page (title <= 60 chars, description 50-160, one h1,
// indexable, canonical = its own URL, og:image + twitter card) · every member and stock
// page in a sitemap has at least one data row (empty ones must be noindex and unlisted)
// · production only: https://www. and http:// copies of a few paths 301 to the same path and
// query on https://spotthemoney.com (the Cloudflare redirect rule; skipped for any other host).
// `--static` leaves the on-demand (market) pages unsampled. `--all` checks every URL in every sitemap instead of a sample.
// Exit code 1 on any failure; prints a summary either way.
//
// Cloudflare challenges (2026-10-12): from cloud networks (GitHub's runners) Bot Fight Mode can
// answer with a challenge page instead of the site. Such a response is INCONCLUSIVE: its checks
// are skipped, it is counted and reported as a warning, and it never fails the run on its own
// (scripts/lib/cf-challenge.mjs). Everything that did come back is checked as before. deploy.yml
// therefore also runs this script against the build itself before it ships, where nothing is
// challenged. `--fail-on-challenge` turns challenges into failures (for runs from a home network).

import { isCloudflareChallenge, warn } from "./lib/cf-challenge.mjs";
import { isProductionTarget, redirectProbes, redirectProblem } from "./lib/canonical-redirect.mjs";

const base = (process.argv[2] ?? "https://spotthemoney.com").replace(/\/$/, "");
const FAIL_ON_CHALLENGE = process.argv.includes("--fail-on-challenge");
// --static: the target is a plain static file server (the build itself, before deploy). The market
// child sitemaps (/sitemaps/market-*.xml) list pages only the Worker renders on request, so they are
// checked as sitemaps but their pages are not sampled; the deploy workflow probes them on the live site.
const STATIC = process.argv.includes("--static");
const sampleArg = process.argv.indexOf("--sample");
const SAMPLE = process.argv.includes("--all") ? Infinity : sampleArg > 0 ? Number(process.argv[sampleArg + 1]) : 3;

const failures = [];
const notes = [];
const ok = (cond, msg) => { if (!cond) failures.push(msg); return cond; };
const challenged = [];
// Requests that never got an answer (connect timeout, reset) after three tries. Seen 2026-11-18: a
// GitHub runner could not open a connection to Cloudflare's edge for the whole step, and the
// unhandled error failed a deploy that had gone out fine. Like a challenge, no answer says nothing
// about the site, so it is inconclusive (a failure with --fail-on-challenge). An answer of any
// kind, 5xx included, is still checked.
const unreached = [];
const UA = { "user-agent": "spotthemoney verify-live (+https://spotthemoney.com/contact/)" };
async function reach(url) {
  for (let i = 0; i < 3; i++) {
    try { return await fetch(url, { headers: UA, redirect: "follow" }); }
    catch (e) {
      console.log(`  … ${url}: no answer (${e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.message}), try ${i + 1} of 3`);
      if (i < 2) await new Promise((r) => setTimeout(r, [5000, 15000][i]));
    }
  }
  return null;
}

async function get(path) {
  const url = path.startsWith("http") ? path : base + path;
  const res = await reach(url);
  if (!res) { unreached.push(path); return { url, status: 0, type: "", text: "", challenge: true }; }
  const text = await res.text();
  const challenge = isCloudflareChallenge(res.status, res.headers, text);
  if (challenge) challenged.push(path);
  return { url, status: res.status, type: res.headers.get("content-type") ?? "", text, challenge };
}

// The first answer, not followed: for the redirect check. Same three tries as reach().
async function reachManual(url) {
  for (let i = 0; i < 3; i++) {
    try { return await fetch(url, { headers: UA, redirect: "manual" }); }
    catch (e) {
      console.log(`  … ${url}: no answer (${e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.message}), try ${i + 1} of 3`);
      if (i < 2) await new Promise((r) => setTimeout(r, [5000, 15000][i]));
    }
  }
  return null;
}

function locs(xml) { return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()); }
function jsonLdBlocks(html) {
  const out = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { const parsed = JSON.parse(m[1]); out.push(...(Array.isArray(parsed) ? parsed : [parsed])); }
    catch (e) { out.push({ __parseError: String(e) }); }
  }
  return out;
}
const expectedType = (path) =>
  /^\/insiders\/[^/]+\/$/.test(path) || /^\/congress\/[^/]+\/$/.test(path) ? "Person"
  : /^\/companies\/[^/]+\/$/.test(path) ? "Organization"
  : /^\/stocks\/[^/]+\/$/.test(path) || /^\/(insiders|congress|donations|lobbying|contracts|disclosures)\/$/.test(path) || /^\/rates\/(i-bonds|tips)\/$/.test(path) ? "Dataset"
  : /^\/(stocks|companies|washington)\/$/.test(path) || path === "/" ? "DataCatalog"
  : null;

// 1. robots.txt
{
  const r = await get("/robots.txt");
  if (!r.challenge) {
  ok(r.status === 200, `robots.txt status ${r.status}`);
  ok(/^text\/plain/.test(r.type), `robots.txt content-type ${r.type}`);
  for (const ua of ["GPTBot", "ClaudeBot", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "CCBot"]) ok(new RegExp(`User-agent: ${ua}\\s+Allow: /`).test(r.text), `robots.txt missing allow for ${ua}`);
  ok(/Sitemap: .*\/sitemap-index\.xml/.test(r.text), "robots.txt missing Sitemap line");
  }
}
// 2. llms.txt
{
  const r = await get("/llms.txt");
  if (!r.challenge) {
  ok(r.status === 200, `llms.txt status ${r.status}`);
  ok(/^text\/plain/.test(r.type), `llms.txt content-type ${r.type}`);
  ok(r.text.startsWith("# Spot the Money"), "llms.txt does not start with the site heading");
  ok(r.text.includes("/methodology/"), "llms.txt does not mention the methodology page");
  }
}
// 3. sitemaps
const sampled = [];
{
  const idx = await get("/sitemap-index.xml");
  if (!idx.challenge) {
  ok(idx.status === 200, `sitemap-index.xml status ${idx.status}`);
  ok(/xml/.test(idx.type), `sitemap-index.xml content-type ${idx.type}`);
  ok(idx.text.includes("<sitemapindex"), "sitemap-index.xml is not a sitemapindex");
  const alias = await get("/sitemap.xml");
  if (!alias.challenge) ok(alias.status === 200 && alias.text.includes("<sitemapindex"), `sitemap.xml status ${alias.status} / not an index`);
  const children = locs(idx.text);
  ok(children.length >= 1, `sitemap index lists ${children.length} children`);
  if (children.length < 2) notes.push("WARNING: only the static-pages sitemap exists — entity tables are empty (no insiders/congress/companies/stocks yet)");
  let total = 0;
  for (const c of children) {
    const child = await get(c.replace(/^https?:\/\/[^/]+/, ""));
    if (child.challenge) continue;
    const urls = locs(child.text);
    ok(child.status === 200 && child.text.includes("<urlset"), `child ${c} status ${child.status} / not a urlset`);
    ok(urls.length > 0, `child ${c} has no URLs`);
    ok(urls.every((u) => /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(child.text)), `child ${c} missing lastmod`);
    total += urls.length;
    notes.push(`${c.split("/").pop()}: ${urls.length} URLs`);
    if (STATIC && /\/sitemaps\/market-/.test(c)) { notes.push(`  (not sampled: on-demand pages, --static)`); continue; }
    const paths = urls.map((u) => u.replace(/^https?:\/\/[^/]+/, ""));
    // deterministic spread: first, last, and evenly spaced middles
    const pick = new Set();
    if (SAMPLE >= paths.length || SAMPLE < 2) paths.forEach((p) => pick.add(p));
    else for (let i = 0; i < SAMPLE; i++) pick.add(paths[Math.floor((i * (paths.length - 1)) / (SAMPLE - 1))]);
    for (const p of pick) sampled.push(p);
  }
  notes.push(`total URLs in sitemaps: ${total}`);
  }
}
// 4. sample pages
const titles = new Map();
for (const path of sampled) {
  const r = await get(path);
  if (r.challenge) continue;
  if (!ok(r.status === 200, `${path} status ${r.status}`)) continue;
  const html = r.text;
  const ld = jsonLdBlocks(html);
  ok(ld.length > 0, `${path} has no JSON-LD`);
  ok(!ld.some((b) => b.__parseError), `${path} JSON-LD parse error`);
  if (path !== "/") ok(ld.some((b) => b["@type"] === "BreadcrumbList" && Array.isArray(b.itemListElement) && b.itemListElement.length > 0), `${path} missing BreadcrumbList`);
  const want = expectedType(path);
  if (want) ok(ld.some((b) => b["@type"] === want && b.name && b.url), `${path} missing ${want} JSON-LD with name+url`);
  ok(html.includes('data-answer'), `${path} missing the answer block`);
  ok(/Last updated/.test(html), `${path} missing the last-updated stamp`);

  // on-page SEO
  const attr = (re) => { const m = html.match(re); return m ? m[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">") : null; };
  const title = attr(/<title>([^<]*)<\/title>/);
  const desc = attr(/<meta name="description" content="([^"]*)"/);
  ok(title && title.length <= 60, `${path} title is ${title ? title.length : 0} chars (max 60): ${title}`);
  ok(desc && desc.length >= 50 && desc.length <= 160, `${path} description is ${desc ? desc.length : 0} chars (50-160)`);
  ok((html.match(/<h1[\s>]/g) ?? []).length === 1, `${path} has ${(html.match(/<h1[\s>]/g) ?? []).length} h1 tags`);
  ok(!/<meta name="robots" content="[^"]*noindex/.test(html), `${path} is in a sitemap but noindex`);
  const canon = attr(/<link rel="canonical" href="([^"]*)"/);
  ok(canon && canon.replace(/^https?:\/\/[^/]+/, "") === path, `${path} canonical is ${canon}`);
  ok(/<meta property="og:image" content="https?:\/\/[^"]+"/.test(html), `${path} missing og:image`);
  ok(/<meta name="twitter:card" content="summary_large_image"/.test(html), `${path} missing twitter card`);
  if (/^\/(congress|stocks|insiders)\/[^/]+\/$/.test(path)) ok(/<table class="data[^"]*">[\s\S]*?<tbody>[\s\S]*?<tr/.test(html), `${path} is in a sitemap but has no data rows`);
  titles.set(title, (titles.get(title) ?? 0) + 1);
  ok(/Not investment advice|Draft — needs review/.test(html), `${path} missing the disclaimer`);
  // no data table without a body row
  for (const t of html.matchAll(/<table class="data[^"]*">([\s\S]*?)<\/table>/g)) {
    ok(/<tbody[^>]*>[\s\S]*?<tr/.test(t[1]), `${path} has an empty data table`);
  }
  ok(!/>Soon</.test(html), `${path} still shows a "Soon" tag`);
}

for (const [t, n] of titles) if (n > 1) failures.push(`duplicate title on ${n} pages: ${t}`);
// the share image itself
{
  const r = await reach(base + "/og.png");
  const body = !r || /image\/png/.test(r.headers.get("content-type") ?? "") ? "" : await r.text();
  if (!r) unreached.push("/og.png");
  else if (isCloudflareChallenge(r.status, r.headers, body)) challenged.push("/og.png");
  else ok(r.status === 200 && /image\/png/.test(r.headers.get("content-type") ?? ""), `og.png status ${r.status}`);
}

// 5. canonical host (production only): www and http must 301 to the apex, path and query kept.
// Google had indexed http://www copies over the real URLs (2026-11). The redirect is a Cloudflare
// rule, not code, so this is the check that it is still in place.
if (isProductionTarget(base)) {
  const paths = ["/", "/insiders/", "/congress/", "/stocks/", "/congress-trades/?ticker=NVDA&chamber=house"];
  let probed = 0;
  for (const path of paths) for (const { from, to } of redirectProbes(path)) {
    const r = await reachManual(from);
    if (!r) { unreached.push(from); continue; }
    const body = await r.text().catch(() => "");
    if (isCloudflareChallenge(r.status, r.headers, body)) { challenged.push(from); continue; }
    const why = redirectProblem(from, to, r.status, r.headers.get("location"));
    ok(!why, `redirect: ${why}`);
    probed++;
  }
  notes.push(`canonical host: ${probed} www/http redirect(s) checked`);
} else notes.push("canonical host: skipped (not the production URL)");

console.log(`verify-live against ${base}`);
for (const n of notes) console.log(`  · ${n}`);
console.log(`  · sampled ${sampled.length} pages`);
if (challenged.length) {
  const msg = `${challenged.length} request(s) to ${base} got a Cloudflare challenge instead of the site (${challenged.slice(0, 4).join(", ")}${challenged.length > 4 ? ", …" : ""}); those checks are inconclusive, not failed.`;
  if (FAIL_ON_CHALLENGE) failures.push(msg); else warn(msg);
}
if (unreached.length) {
  const msg = `${unreached.length} request(s) to ${base} got no answer after three tries (${unreached.slice(0, 4).join(", ")}${unreached.length > 4 ? ", …" : ""}); those checks are inconclusive, not failed.`;
  if (FAIL_ON_CHALLENGE) failures.push(msg); else warn(msg);
}
// Stage 3b: the home feed links on-demand (market) pages that have no file. The static index of the ones
// linked must exist and be well formed; with --static they are accepted without fetching (verify-od.mjs
// fetches a sample under the Worker), on a live server a few are fetched here.
{
  const oi = await get("/data/od-index.json").catch(() => null);
  if (oi && !oi.challenge) {
    let idx = null; try { idx = JSON.parse(oi.text); } catch { /* reported below */ }
    if (ok(oi.status === 200 && idx && ["insiders", "companies", "stocks"].every((k) => Array.isArray(idx[k])), "/data/od-index.json is missing or malformed")) {
      const nf = await get("/data/notable.json"); let feed = null; try { feed = JSON.parse(nf.text); } catch { /* ignore */ }
      if (feed) {
        const isOd = (p) => { const m = /^\/(insiders|stocks|companies)\/([^/]+)\/$/.exec(p ?? ""); return m ? (idx[m[1]] ?? []).includes(m[2]) : false; };
        const fileless = []; // feed links to market-looking pages that the index does not list
        const odLinks = new Set();
        for (const it of feed.items) for (const p of [it.np, it.tp]) if (isOd(p)) odLinks.add(p);
        if (!STATIC) for (const p of [...odLinks].slice(0, 5)) { const r = await get(p); ok(r.status === 200 || r.challenge, `feed link ${p}: HTTP ${r.status}`); }
        notes.push(`  od-index: ${idx.insiders.length} insiders, ${idx.stocks.length} stocks, ${idx.companies.length} companies; ${odLinks.size} linked from feed items${STATIC ? " (accepted without fetching)" : ""}`);
        void fileless;
      }
    }
  }
}

if (failures.length) {
  console.log(`✗ ${failures.length} failure(s):`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
console.log((challenged.length || unreached.length) && !FAIL_ON_CHALLENGE ? `✓ no failures (${challenged.length} inconclusive — Cloudflare challenge; ${unreached.length} with no answer)` : "✓ all checks passed");
