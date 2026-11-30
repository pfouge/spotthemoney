// Internal traffic: the stm_internal cookie and /internal/ (2026-11-29). Run:
//   npx tsx --test scripts/internal.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INTERNAL_COOKIE, INTERNAL_MAX_AGE, isInternal, internalCookie } from "../web/src/lib/internal";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the cookie is read exactly", () => {
  assert.equal(INTERNAL_COOKIE, "stm_internal");
  assert.equal(isInternal("stm_internal=1"), true);
  assert.equal(isInternal("theme=dark; stm_internal=1; _ga=GA1.1.2"), true);
  for (const c of ["", null, undefined, "stm_internal=", "stm_internal=0", "xstm_internal=1", "stm_internal=11", "stm_internal_x=1"]) assert.equal(isInternal(c), false, String(c));
});

test("setting lasts 400 days, clearing expires it at once; Secure on https only", () => {
  assert.equal(INTERNAL_MAX_AGE, 34_560_000);
  assert.equal(internalCookie(true, true), "stm_internal=1; Max-Age=34560000; Path=/; SameSite=Lax; Secure");
  assert.equal(internalCookie(false, true), "stm_internal=; Max-Age=0; Path=/; SameSite=Lax; Secure");
  assert.equal(internalCookie(true, false), "stm_internal=1; Max-Age=34560000; Path=/; SameSite=Lax");
});

test("Analytics reads the same cookie and marks every hit internal while it is set", () => {
  const a = read("../web/src/components/Analytics.astro");
  assert.match(a, /internalCookie: INTERNAL_COOKIE/);
  assert.match(a, /gtag\("set", \{ traffic_type: "internal" \}\)/);
  assert.match(a, /config\.traffic_type = "internal"/);
  // the set comes before the config, so the config's page_view carries it too
  assert.ok(a.indexOf('gtag("set", { traffic_type') < a.indexOf('gtag("config"'));
});

test("/internal/ is noindex, has no ads, and is in no sitemap, search index or llms.txt", () => {
  const page = read("../web/src/pages/internal.astro");
  assert.match(page, /noindex=\{true\}/);
  assert.match(page, /ads=\{false\}/);
  for (const f of ["../web/src/lib/sitemap.ts", "../web/src/pages/data/search.json.ts", "../web/src/pages/llms.txt.ts", "../web/src/lib/nav.ts"]) {
    assert.doesNotMatch(read(f), /\/internal\//, f);
  }
});

test("the privacy page names the cookie", () => {
  assert.match(read("../web/src/pages/privacy.astro"), /<code>stm_internal<\/code>/);
});
