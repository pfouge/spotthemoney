// The home page's JSON-LD (2026-11-29): Search Console reported 9 Dataset errors on the home page
// (missing description; creator and license warnings) from the catalog's nested entries. Every
// Dataset node anywhere in the home page's JSON-LD must carry name, description, url, creator and
// license, and each catalog entry must reference its page's Dataset by the same @id datasetLd() uses.
//   npx tsx --test scripts/home-jsonld.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { homeJsonLd, HOME_DATASETS } from "../web/src/lib/home-catalog";
import { dataCatalogLd, datasetLd } from "../web/src/lib/seo";

type Node = Record<string, unknown>;
const isType = (n: Node, t: string) => n["@type"] === t || (Array.isArray(n["@type"]) && (n["@type"] as unknown[]).includes(t));

/** Every object node in a JSON-LD value, nested ones included. */
function nodes(v: unknown, out: Node[] = []): Node[] {
  if (Array.isArray(v)) for (const x of v) nodes(x, out);
  else if (v && typeof v === "object") { out.push(v as Node); for (const x of Object.values(v)) nodes(x, out); }
  return out;
}

function assertCompleteDataset(n: Node, where: string) {
  const label = `${where}: Dataset ${String(n["@id"] ?? n.name)}`;
  for (const k of ["name", "description", "url", "license"]) assert.ok(typeof n[k] === "string" && (n[k] as string).trim().length > 0, `${label} has no ${k}`);
  assert.match(n.url as string, /^https:\/\//, `${label} url is not absolute`);
  const c = n.creator as Node | undefined;
  assert.ok(c && typeof c === "object" && (isType(c, "Organization") || isType(c, "Person")) && typeof c.name === "string" && c.name.length > 0, `${label} has no creator with a name`);
}

test("every Dataset node in the home page's JSON-LD has name, description, url, creator and license", () => {
  const ld = homeJsonLd();
  // The page stringifies what it is given (JsonLd.astro); check the serialized form, as Google reads it.
  const datasets = nodes(JSON.parse(JSON.stringify(ld))).filter((n) => isType(n, "Dataset"));
  assert.equal(datasets.length, HOME_DATASETS.length, "one Dataset node per catalog entry");
  for (const d of datasets) assertCompleteDataset(d, "home");
});

test("home catalog entries reference each page's own Dataset node by @id", () => {
  const catalog = nodes(homeJsonLd()).find((n) => isType(n, "DataCatalog"))!;
  const entries = catalog.dataset as Node[];
  for (const [i, d] of HOME_DATASETS.entries()) {
    const own = datasetLd({ name: d.name, path: d.path, description: d.description, dateModified: "2026-11-29" });
    assert.equal(entries[i]["@id"], own["@id"], `${d.path}: @id differs from datasetLd()`);
    assert.equal(entries[i].url, own.url);
    assert.equal(entries[i].license, own.license, `${d.path}: license differs from the page's own Dataset`);
    assert.equal((entries[i].creator as Node)["@id"], (own.creator as Node)["@id"], `${d.path}: creator is not the site's organization`);
  }
});

test("home catalog descriptions are one line, no em-dash", () => {
  for (const d of HOME_DATASETS) {
    assert.ok(!/[\n—]/.test(d.description), `${d.path}: description is not one plain line`);
    assert.ok(d.description.length <= 120, `${d.path}: description is ${d.description.length} chars`);
  }
});

test("dataCatalogLd: any catalog's entries are complete Dataset references", () => {
  const ld = dataCatalogLd({ path: "/x/", name: "X", description: "X catalog.", datasets: [{ name: "A", path: "/a/", description: "One line about A." }] });
  const [d] = ld.dataset;
  assert.equal(d["@id"], "https://spotthemoney.com/a/#dataset");
  assertCompleteDataset(d as unknown as Node, "dataCatalogLd");
});
