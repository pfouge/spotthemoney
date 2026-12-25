// npx tsx --test scripts/portraits.test.ts
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { initials, isEntityName, memberAlt, portraitFor, portraitKey, type Portrait } from "../web/src/lib/portraits";
import manifest from "../web/src/data/portraits.json";

const pic = { name: "X" } as Portrait;
const book = { "bioguide:G000001": pic, "cik:0000315090": pic };

test("a portrait is found by official number only", () => {
  assert.equal(portraitFor({ name: "Any Name", isCongress: true, bioguideId: "G000001" }, book), pic);
  assert.equal(portraitFor({ name: "Any Name", isCongress: true, bioguideId: null, cik: "315090" }, book), null);
  assert.equal(portraitFor({ name: "BUFFETT WARREN E", cik: "315090" }, book), pic);
  assert.equal(portraitFor({ name: "BUFFETT HOWARD G", cik: "0000000009" }, book), null);
  assert.equal(portraitKey({ name: "x" }), null);
});

test("a company, fund or trust never gets one, whatever the manifest says", () => {
  for (const name of ["BERKSHIRE HATHAWAY INC", "Walton Family Holdings Trust", "Rice Family Foundation", "SC US (TTGP), LTD.", "Magnetar Financial LLC", "BlackRock Portfolio Management LLC", "Smith & Co"]) {
    assert.ok(isEntityName(name), name);
    assert.equal(portraitFor({ name, cik: "315090" }, book), null, name);
  }
  for (const name of ["HUANG JEN HSUN", "Su Lisa T", "Fink Laurence", "COOK TIMOTHY D", "Collison Patrick"]) assert.ok(!isEntityName(name), name);
});

test("initials", () => {
  const m = (name: string) => initials({ name, isCongress: true });
  assert.equal(m("Josh Gottheimer"), "JG");
  assert.equal(m("Donald S. Beyer, Jr."), "DB");
  assert.equal(m('Rick "Rich" W. Allen'), "RA");
  assert.equal(initials({ name: "HUANG JEN HSUN" }), "JH");
  assert.equal(initials({ name: "Núñez Ángel" }), "ÁN");
  assert.equal(initials({ name: "BERKSHIRE HATHAWAY INC" }), "BH");
  assert.equal(initials({ name: "Cher" }), "C");
  assert.equal(initials({ name: "" }), "?");
});

test("alt text", () => {
  assert.equal(memberAlt({ name: "Josh Gottheimer", chamber: "house", party: "Democrat", state: "NJ" }), "Portrait of Rep. Josh Gottheimer (D-NJ)");
  assert.equal(memberAlt({ name: "A B", chamber: "senate", party: null, state: null, former: true }), "Portrait of former Sen. A B");
});

test("the manifest in the repo: every file is there, nothing is left over, every credit is complete", () => {
  const dir = "web/public/portraits", people = manifest.people as unknown as Record<string, Portrait>;
  const want = new Set<string>();
  for (const [k, p] of Object.entries(people)) {
    assert.match(k, /^(bioguide:[A-Z]\d{6}|cik:\d{10})$/);
    for (const f of [p.imagePath, p.thumbPath]) {
      assert.match(f, /^\/portraits\/[a-z0-9-]+\.webp$/, k);
      want.add(f.split("/").pop()!);
      assert.equal(readFileSync(`web/public${f}`).subarray(8, 12).toString(), "WEBP", f);
    }
    assert.deepEqual([p.width, p.height, p.thumbWidth, p.thumbHeight], [400, 400, 96, 96], k);
    assert.ok(p.author && p.license && p.via && /^https?:\/\//.test(p.sourceUrl), `${k}: credit`);
    assert.doesNotMatch(p.license, /\b(NC|ND)\b/i, k);
    assert.match(p.license, /^(public domain|cc0|cc by(-sa)? \d)/i, k);
    if (/^cc by/i.test(p.license)) assert.ok(p.attributionRequired && /^https?:\/\//.test(p.licenseUrl ?? ""), `${k}: license link`);
    if (k.startsWith("bioguide:")) assert.doesNotMatch(p.license, /^cc by/i, k);
  }
  const have = existsSync(dir) ? readdirSync(dir) : [];
  assert.deepEqual(have.filter((f) => !want.has(f)), []);
});
