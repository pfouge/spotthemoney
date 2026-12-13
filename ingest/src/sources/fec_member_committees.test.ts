// Offline tests for the member-committees source that need no database (run with `tsx --test`).
// The database paths (seeding, leadership links by id only, JFC counts, resume) are exercised by
// scripts/verify-employer-gifts.mjs against scripts/fake-fec-byemployer.mjs.
//   npx tsx --test ingest/src/sources/fec_member_committees.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ingestFecMemberCommittees } from "./fec_member_committees.js";

test("no key: a no-op that says why, and touches no database", async () => {
  const keep = { a: process.env.FEC_API_KEY, b: process.env.FEC_API_KEY_EMPLOYER };
  delete process.env.FEC_API_KEY; process.env.FEC_API_KEY_EMPLOYER = "";
  try {
    const r = await ingestFecMemberCommittees();
    assert.equal(r.status, "success");
    assert.equal(r.rowsChanged, 0);
    assert.match(String((r.stats as Record<string, unknown>)["skipped"]), /not set/);
  } finally {
    if (keep.a !== undefined) process.env.FEC_API_KEY = keep.a;
    if (keep.b !== undefined) process.env.FEC_API_KEY_EMPLOYER = keep.b; else delete process.env.FEC_API_KEY_EMPLOYER;
  }
});
