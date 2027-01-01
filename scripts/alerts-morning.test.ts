// The morning email where it meets the site: the setups file and the reason labels.
//   npx tsx --test scripts/alerts-morning.test.ts
// The wording and the sender's guards: ingest/src/lib/morning.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSetupsFile, REASON_LABEL, SETUPS_MAX_AGE_HOURS } from "../ingest/src/lib/morning";
import { SETUP_REASON_LABEL, type Setups } from "../web/src/lib/setups";
import { setupsFile } from "../web/src/lib/setups-file";
import { ACTIONS, MORNING_PARTS, alertActionAllowed } from "../web/src/lib/account";

test("the setups file: the site's layout is read back, and an old or broken one is refused", () => {
  const s: Setups = { newest: "2027-01-04", since: "2026-12-06", list: [{ tk: "ABC", tp: "/stocks/abc/", co: "Example Co", reasons: ["large"], v: 600000,
    buyers: [{ n: "Doe Jane", p: "/insiders/doe/", r: "CEO", v: 600000, s: null }], members: [], filed: "2027-01-04", form4: null, px: null }] };
  const now = new Date("2027-01-04T12:00:00Z");
  const file = JSON.parse(JSON.stringify(setupsFile(s, "2027-01-04T06:00:00Z")));
  assert.deepEqual(Object.keys(file), ["built", "newest", "since", "setups"], "the layout /developers/ states");
  const read = parseSetupsFile(file, now)!;
  assert.equal(read.setups[0]!.ticker, "ABC");
  assert.equal(read.setups[0]!.buyers[0]!.amount, 600000);
  assert.equal(parseSetupsFile({ ...file, built: new Date(now.getTime() - (SETUPS_MAX_AGE_HOURS + 1) * 3_600_000).toISOString() }, now), null);
  assert.equal(parseSetupsFile({ setups: "no" }, now), null);
  assert.equal(parseSetupsFile(null, now), null);
});

test("the reason labels are the site's", () => assert.deepEqual(REASON_LABEL, { ...SETUP_REASON_LABEL }));

test("the morning choices pass through the save action; turning off is still always allowed", () => {
  assert.deepEqual(MORNING_PARTS.map((p) => p[0]), ["morning_setups", "morning_followed"]);
  assert.deepEqual(ACTIONS["alerts-save"]!.args({ digest: "morning", morning_setups: false, morning_followed: "x" }), { p_digest: "morning", p_morning_setups: false });
  assert.equal(alertActionAllowed("alerts-save", { p_digest: "morning" }, false), false);
  assert.equal(alertActionAllowed("alerts-save", { p_digest: "off" }, false), true);
});
