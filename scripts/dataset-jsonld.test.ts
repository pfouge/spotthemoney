// Every node typed Dataset in the JSON-LD of the home page, /downloads/, a stock page and a hub page
// must carry name, a description of 50 to 5,000 characters, url, creator and license (Search
// Console, 2026-11: 38 invalid Dataset items, from isBasedOn source entries typed Dataset and from
// short /downloads/ descriptions). Two parts:
//   1. the pure JSON-LD builders those pages call, with inputs shaped like the pages' own;
//   2. the built pages themselves in web/dist/client, when a build newer than the JSON-LD code is
//      there (run `npm run build`, then this test again). Skipped otherwise, with the reason.
//   npx tsx --test scripts/dataset-jsonld.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { homeJsonLd } from "../web/src/lib/home-catalog";
import { downloadsLd } from "../web/src/lib/downloads-ld";
import { insiderTradesAbout, outsideSpendingAbout } from "../web/src/lib/downloads";
import { datasetLd, organizationLd, fitDescription, SOURCES } from "../web/src/lib/seo";

type Node = Record<string, unknown>;
const isType = (n: Node, t: string) => n["@type"] === t || (Array.isArray(n["@type"]) && (n["@type"] as unknown[]).includes(t));

/** Every object node in a JSON-LD value, nested ones included. */
function nodes(v: unknown, out: Node[] = []): Node[] {
  if (Array.isArray(v)) for (const x of v) nodes(x, out);
  else if (v && typeof v === "object") { out.push(v as Node); for (const x of Object.values(v)) nodes(x, out); }
  return out;
}

/** Fails on the first Dataset node that Google would report; returns how many it checked. */
function assertDatasets(ld: unknown, where: string): number {
  const datasets = nodes(JSON.parse(JSON.stringify(ld))).filter((n) => isType(n, "Dataset"));
  assert.ok(datasets.length > 0, `${where}: no Dataset node at all`);
  for (const n of datasets) {
    const label = `${where}: Dataset "${String(n.name ?? n["@id"])}"`;
    assert.ok(typeof n.name === "string" && n.name.trim().length > 0, `${label} has no name`);
    const d = n.description;
    assert.ok(typeof d === "string", `${label} has no description`);
    assert.ok(d.length >= 50 && d.length <= 5000, `${label} description is ${d.length} characters (50 to 5,000 required): ${d}`);
    assert.ok(typeof n.url === "string" && /^https:\/\//.test(n.url), `${label} has no absolute url`);
    assert.ok(typeof n.license === "string" && n.license.length > 0, `${label} has no license`);
    const c = n.creator as Node | undefined;
    assert.ok(c && typeof c === "object" && (isType(c, "Organization") || isType(c, "Person")) && typeof c.name === "string" && c.name.length > 0, `${label} has no creator with a name`);
  }
  return datasets.length;
}

/** isBasedOn entries are sources, never Dataset nodes. */
function assertSources(ld: unknown, where: string) {
  for (const n of nodes(JSON.parse(JSON.stringify(ld)))) {
    if (!("isBasedOn" in n) || typeof n.isBasedOn === "string") continue;
    for (const s of [n.isBasedOn].flat() as Node[]) {
      assert.equal(s["@type"], "CreativeWork", `${where}: isBasedOn entry "${String(s.name)}" is typed ${String(s["@type"])}`);
      assert.ok(typeof s.name === "string" && typeof s.url === "string", `${where}: isBasedOn entry lacks name or url`);
    }
  }
}

// ── 1. builders ──────────────────────────────────────────────────────────────────────────

test("home page: every Dataset node is complete", () => {
  assertDatasets(homeJsonLd(), "home");
});

test("/downloads/: every Dataset node is complete, period files included", () => {
  // Period labels as splitByPeriod and mergeOldSmall write them, the shortest and the odd ones.
  const insider = ["the last 90 days", "2026 Q4", "June 2026", "2026 Q1, part 2", "before 2025 Q1", "no date"];
  const outside = ["2026 Q4", "May 2026", "no date, part 2"];
  const files = [
    ...insider.map((l, i) => ({ path: `/downloads/insider-${i}.csv`, group: "insiders" as const, title: `Insider transactions, ${l}`, about: insiderTradesAbout(l), updated: "2026-11-28" })),
    ...outside.map((l, i) => ({ path: `/downloads/ie-${i}.csv`, group: "washington" as const, title: `Independent expenditures, ${l}`, about: outsideSpendingAbout(l), updated: null })),
    { path: "/downloads/congress-trades.csv", group: "congress" as const, title: "Every congressional trade on record", about: "One row per trade from House and Senate periodic transaction reports.", updated: "2026-11-28" },
  ];
  const ld = downloadsLd({ files, description: "Free CSV downloads.", updated: "2026-11-28" });
  assert.equal(assertDatasets(ld, "/downloads/"), files.length);
  assert.match(insiderTradesAbout("2026 Q4"), /SEC Form 4, disclosed in 2026 Q4\.$/);
  assert.match(insiderTradesAbout("before 2025 Q1"), /disclosed before 2025 Q1\.$/);
  assert.match(insiderTradesAbout("no date"), /with no disclosure date on record\.$/);
  assert.match(outsideSpendingAbout("no date, part 2"), /with no spending date on record, part 2,/);
});

test("stock page: Dataset complete, sources are CreativeWork", () => {
  // As web/src/pages/stocks/[ticker].astro builds it.
  const [ticker, name, path] = ["HGTY", "Hagerty, Inc.", "/stocks/hgty/"];
  const description = fitDescription([
    `${ticker} (${name}) insider trades and congressional stock trades: SEC Form 4 and STOCK Act disclosures on record, with dates, values and source links.`,
    `${ticker} insider trades and congressional stock trades: SEC Form 4 and STOCK Act disclosures on record, with dates, values and source links.`,
  ]);
  const ld = [
    datasetLd({ downloads: ["/downloads/stocks/hgty.csv"], name: `${ticker} insider and congressional transactions`, path, description, dateModified: "2026-11-28",
      keywords: [ticker, name, "insider trading", "Form 4"], sources: [SOURCES.edgar, SOURCES.house], parentCatalogPath: "/stocks/" }),
    organizationLd({ name, path, tickerSymbol: ticker, description }),
  ];
  assert.equal(assertDatasets(ld, path), 1, "the source entries must not count as Datasets");
  assertSources(ld, path);
});

test("hub page (/insiders/): Dataset complete, sources are CreativeWork", () => {
  const description = "Newest SEC Form 4 insider trades with preset feeds: cluster buys, CEO and CFO purchases, large officer sales, and the biggest buys and sells this week.";
  const ld = [datasetLd({ downloads: ["/downloads/insider-trades-latest.csv"], name: "Corporate insider transactions (SEC Form 4)", path: "/insiders/", description, dateModified: "2026-11-28", sources: [SOURCES.edgar], parentCatalogPath: "/" })];
  assert.equal(assertDatasets(ld, "/insiders/"), 1);
  assertSources(ld, "/insiders/");
});

// ── 2. the built pages ───────────────────────────────────────────────────────────────────

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "web/dist/client");
const JSONLD_CODE = ["web/src/lib/seo.ts", "web/src/lib/downloads.ts", "web/src/lib/downloads-ld.ts", "web/src/lib/home-catalog.ts", "web/src/pages/downloads/index.astro", "web/src/pages/stocks/[ticker].astro"];

function builtSkipReason(): string | null {
  const probe = join(dist, "downloads/index.html");
  if (!existsSync(probe)) return "no build in web/dist/client (run npm run build to check the built pages)";
  const built = statSync(probe).mtimeMs;
  const newer = JSONLD_CODE.filter((f) => statSync(join(root, f)).mtimeMs > built);
  return newer.length ? `build older than ${newer.join(", ")} (run npm run build, then this test again)` : null;
}

function builtLd(rel: string): unknown[] {
  const html = readFileSync(join(dist, rel), "utf8");
  return [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
}

test("built pages: home, /downloads/, a stock page and /insiders/", { skip: builtSkipReason() ?? false }, () => {
  const stocksDir = join(dist, "stocks");
  const stock = existsSync(join(stocksDir, "hgty/index.html")) ? "stocks/hgty/index.html"
    : `stocks/${readdirSync(stocksDir).find((d) => existsSync(join(stocksDir, d, "index.html")))}/index.html`;
  for (const rel of ["index.html", "downloads/index.html", stock, "insiders/index.html"]) {
    const ld = builtLd(rel);
    assertDatasets(ld, rel);
    assertSources(ld, rel);
  }
});
