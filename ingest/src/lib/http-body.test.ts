// A body the server cuts off is asked for again, then reported as BodyCutError (2026-12-12).
// Local server only, no network. Run: npx tsx --test ingest/src/lib/http-body.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fetchJson, BodyCutError, BODY_ATTEMPTS, looksCutShort, isBodyReadError } from "./http.js";

let server: Server;
let base = "";
const hits: Record<string, number> = {};
const full = JSON.stringify({ results: Array.from({ length: 200 }, (_, i) => ({ id: i, text: "x".repeat(200) })) });

before(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? "/";
    hits[path] = (hits[path] ?? 0) + 1;
    const cut = () => {
      res.writeHead(200, { "content-type": "application/json", "content-length": String(full.length) });
      res.write(full.slice(0, 5000));
      setTimeout(() => res.socket?.destroy(), 10);
    };
    if (path === "/always-cut") return cut();
    if (path === "/cut-once" && hits[path] === 1) return cut();
    if (path === "/short-json") { res.writeHead(200, { "content-type": "application/json" }); return res.end(full.slice(0, 5000)); }
    if (path === "/html") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>not json</html>"); }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(full);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test("a body cut off once is asked for again and read whole", async () => {
  const j = await fetchJson<{ results: unknown[] }>(`${base}/cut-once`);
  assert.equal(j.results.length, 200);
  assert.equal(hits["/cut-once"], 2);
});

test("a body cut off on every attempt ends in BodyCutError, after BODY_ATTEMPTS requests", async () => {
  await assert.rejects(fetchJson(`${base}/always-cut`), (err: unknown) => err instanceof BodyCutError && /cut off/.test(err.message));
  assert.equal(hits["/always-cut"], BODY_ATTEMPTS);
});

test("a complete answer that is JSON cut short (no closed connection) counts as cut", async () => {
  await assert.rejects(fetchJson(`${base}/short-json`), BodyCutError);
});

test("an HTML page answered with 200 is not asked again: it is the source's answer", async () => {
  await assert.rejects(fetchJson(`${base}/html`), SyntaxError);
  assert.equal(hits["/html"], 1);
});

test("helpers", () => {
  assert.equal(looksCutShort('{"a":1}'), false);
  assert.equal(looksCutShort('{"a":'), true);
  assert.equal(looksCutShort("<html>"), false);
  assert.ok(isBodyReadError(new TypeError("terminated")));
  assert.ok(!isBodyReadError(new Error("HTTP 500 from x")));
});
