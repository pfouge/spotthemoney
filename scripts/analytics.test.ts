// The GA4 snippet in web/src/components/Analytics.astro, run as written in a sandbox
// (2026-11-29): no hits from a browser driven by automation, content_group on the config, and
// traffic_type=internal while the stm_internal cookie is set. Run:
//   npx tsx --test scripts/analytics.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { track } from "../web/src/lib/track";

const src = readFileSync(new URL("../web/src/components/Analytics.astro", import.meta.url), "utf8");
const m = src.match(/<script is:inline define:vars=\{\{[^}]*\}\}>([\s\S]*?)<\/script>/);
if (!m) throw new Error("GA snippet not found in Analytics.astro");
const body = m[1];

function run(opts: { webdriver?: boolean; cookie?: string; dev?: boolean; gpc?: boolean }) {
  const appended: { src: string; async: boolean }[] = [];
  const logs: string[] = [];
  const ctx: Record<string, unknown> = {
    gaId: "G-TEST", regions: ["FR"], contentGroup: "stock", internalCookie: "stm_internal", dev: opts.dev ?? false,
    navigator: { webdriver: opts.webdriver ?? false, globalPrivacyControl: opts.gpc ?? false },
    document: {
      cookie: opts.cookie ?? "",
      createElement: () => ({ async: false, src: "" }),
      head: { appendChild: (el: { src: string; async: boolean }) => { appended.push(el); } },
    },
    console: { info: (s: string) => logs.push(s), log: () => {}, debug: () => {} },
    Object, Date,
  };
  ctx.window = ctx;
  vm.runInNewContext(body, ctx);
  // JSON: arrays and objects made inside the sandbox belong to another realm, which deepEqual rejects
  const dl = JSON.parse(JSON.stringify((ctx.dataLayer as ArrayLike<unknown>[]).map((a) => Array.from(a)))) as unknown[][];
  return { ctx, dl, appended, logs };
}

test("navigator.webdriver true: no gtag, no gtag.js, no config, only the consent defaults", () => {
  const r = run({ webdriver: true });
  assert.equal(r.ctx.gtag, undefined, "no gtag, so the event helper sends nothing");
  assert.equal(r.appended.length, 0, "gtag.js is not loaded, so not even a page_view goes out");
  assert.deepEqual(r.dl.map((a) => a[0]), ["consent", "consent"], "only the consent defaults the AdSense tag reads");
  assert.equal(track("share", { method: "x" }, { gtag: r.ctx.gtag, webdriver: true }), false);
  assert.deepEqual(r.logs, [], "a production build says nothing");
});

test("a dev build says in the console why nothing was sent", () => {
  const r = run({ webdriver: true, dev: true });
  assert.equal(r.logs.length, 1);
  assert.match(r.logs[0], /navigator\.webdriver is true/);
});

test("an ordinary browser: gtag, the config with content_group, gtag.js loaded once", () => {
  const r = run({});
  assert.equal(typeof r.ctx.gtag, "function");
  const config = r.dl.find((a) => a[0] === "config");
  assert.deepEqual(config?.slice(0, 2), ["config", "G-TEST"]);
  assert.equal((config![2] as Record<string, unknown>).content_group, "stock");
  assert.equal("traffic_type" in (config![2] as object), false, "no traffic_type without the cookie");
  assert.equal(r.dl.some((a) => a[0] === "set"), false);
  assert.equal(r.appended.length, 1);
  assert.equal(r.appended[0].src, "https://www.googletagmanager.com/gtag/js?id=G-TEST");
  assert.equal(r.appended[0].async, true);
  // an event from the helper reaches the same queue
  assert.equal(track("csv_download", { file: "/downloads/x.csv" }, { gtag: r.ctx.gtag }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(Array.from((r.ctx.dataLayer as ArrayLike<unknown>[]).at(-1)!))), ["event", "csv_download", { file: "/downloads/x.csv" }]);
});

test("the stm_internal cookie: every hit carries traffic_type=internal", () => {
  const r = run({ cookie: "theme=dark; stm_internal=1" });
  const set = r.dl.findIndex((a) => a[0] === "set");
  const config = r.dl.findIndex((a) => a[0] === "config");
  assert.ok(set >= 0 && set < config, "set comes before config");
  assert.deepEqual(r.dl[set][1], { traffic_type: "internal" });
  assert.equal((r.dl[config][2] as Record<string, unknown>).traffic_type, "internal");
  for (const cookie of ["stm_internal=0", "xstm_internal=1"]) assert.equal(run({ cookie }).dl.some((a) => a[0] === "set"), false, cookie);
});

test("consent defaults are the same for automated and ordinary browsers", () => {
  const a = run({ webdriver: true }).dl.filter((x) => x[0] === "consent");
  const b = run({}).dl.filter((x) => x[0] === "consent");
  assert.deepEqual(JSON.stringify(a), JSON.stringify(b));
  const g = run({ gpc: true }).dl.filter((x) => x[0] === "consent");
  assert.equal((g[1][2] as Record<string, string>).analytics_storage, "denied", "Global Privacy Control is still a refusal");
});
