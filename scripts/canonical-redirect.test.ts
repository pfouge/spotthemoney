// Offline tests for verify-live's canonical-host check (2026-11-29): which targets are production,
// the URLs probed, and what counts as a correct redirect. Run:
//   npx tsx --test scripts/canonical-redirect.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain .mjs module
import { isProductionTarget, redirectProbes, redirectProblem } from "./lib/canonical-redirect.mjs";

test("production target: the apex and www only, any scheme; localhost and others are skipped", () => {
  assert.equal(isProductionTarget("https://spotthemoney.com"), true);
  assert.equal(isProductionTarget("https://spotthemoney.com/"), true);
  assert.equal(isProductionTarget("https://SpotTheMoney.com"), true);
  assert.equal(isProductionTarget("https://www.spotthemoney.com"), true);
  assert.equal(isProductionTarget("http://spotthemoney.com"), true);
  assert.equal(isProductionTarget("http://localhost:4321"), false);
  assert.equal(isProductionTarget("http://127.0.0.1:8787"), false);
  assert.equal(isProductionTarget("http://[::1]:4321"), false);
  assert.equal(isProductionTarget("https://spotthemoney.workers.dev"), false);
  assert.equal(isProductionTarget("https://staging.spotthemoney.com"), false);
  assert.equal(isProductionTarget("https://spotthemoney.com.evil.example"), false);
  assert.equal(isProductionTarget("not a url"), false);
});

test("probes: www over https and the apex over http, both to the same path and query on the apex", () => {
  assert.deepEqual(redirectProbes("/congress-trades/?ticker=NVDA&chamber=house"), [
    { from: "https://www.spotthemoney.com/congress-trades/?ticker=NVDA&chamber=house", to: "https://spotthemoney.com/congress-trades/?ticker=NVDA&chamber=house" },
    { from: "http://spotthemoney.com/congress-trades/?ticker=NVDA&chamber=house", to: "https://spotthemoney.com/congress-trades/?ticker=NVDA&chamber=house" },
  ]);
  assert.equal(redirectProbes("/")[0].to, "https://spotthemoney.com/");
  assert.equal(redirectProbes("insiders/")[1].from, "http://spotthemoney.com/insiders/");
});

const FROM = "https://www.spotthemoney.com/stocks/?q=a&b=2";
const TO = "https://spotthemoney.com/stocks/?q=a&b=2";

test("a 301 to the exact apex URL passes, absolute or relative Location", () => {
  assert.equal(redirectProblem(FROM, TO, 301, TO), null);
  assert.equal(redirectProblem("http://spotthemoney.com/stocks/?q=a&b=2", TO, 301, TO), null);
  assert.equal(redirectProblem(FROM, TO, 301, "https://SPOTTHEMONEY.com:443/stocks/?q=a&b=2"), null, "host case and the default port do not matter");
});

test("wrong status, missing Location or a changed URL fails with a reason", () => {
  assert.match(redirectProblem(FROM, TO, 302, TO)!, /answered 302/);
  assert.match(redirectProblem(FROM, TO, 308, TO)!, /answered 308/);
  assert.match(redirectProblem(FROM, TO, 200, null)!, /answered 200, expected 301/);
  assert.match(redirectProblem(FROM, TO, 301, null)!, /no Location/);
  assert.match(redirectProblem(FROM, TO, 301, "https://spotthemoney.com/")!, /redirects to https:\/\/spotthemoney\.com\/,/, "path dropped");
  assert.match(redirectProblem(FROM, TO, 301, "https://spotthemoney.com/stocks/")!, /expected/, "query dropped");
  assert.match(redirectProblem(FROM, TO, 301, "https://spotthemoney.com/stocks?q=a&b=2")!, /expected/, "trailing slash lost");
  assert.match(redirectProblem(FROM, TO, 301, "http://spotthemoney.com/stocks/?q=a&b=2")!, /expected/, "still http");
  assert.match(redirectProblem(FROM, TO, 301, "https://www.spotthemoney.com/stocks/?q=a&b=2")!, /expected/, "still www");
  assert.match(redirectProblem(FROM, TO, 301, "/stocks/?q=a&b=2")!, /expected/, "relative Location stays on www");
});
