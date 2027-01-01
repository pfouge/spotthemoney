import { test } from "node:test";
import assert from "node:assert/strict";
import { mapNote, NOTE_ALL_CODES, NOTE_OPEN_ONLY, type MapNoteState } from "../web/src/lib/mapnote.ts";

const def: MapNoteState = { codes: "open", plan: false, ex: false, cp: false };

test("default note", () => {
  assert.equal(mapNote(def), "Counts open-market trades only. Option exercises, employee plan purchases, dividend reinvestments and 10b5-1 plan trades are not included.");
});

test("each switch moves its type to 'Also shown'", () => {
  assert.equal(mapNote({ ...def, ex: true }), `${NOTE_OPEN_ONLY} Employee plan purchases, dividend reinvestments and 10b5-1 plan trades are not included. Also shown: option exercises.`);
  assert.equal(mapNote({ ...def, cp: true }), `${NOTE_OPEN_ONLY} Option exercises and 10b5-1 plan trades are not included. Also shown: employee plan purchases and dividend reinvestments.`);
  assert.equal(mapNote({ ...def, plan: true }), `${NOTE_OPEN_ONLY} Option exercises, employee plan purchases and dividend reinvestments are not included. Also shown: 10b5-1 plan trades.`);
  assert.equal(mapNote({ ...def, ex: true, cp: true }), `${NOTE_OPEN_ONLY} 10b5-1 plan trades are not included. Also shown: option exercises, employee plan purchases and dividend reinvestments.`);
  assert.equal(mapNote({ ...def, ex: true, cp: true, plan: true }), `${NOTE_OPEN_ONLY} Also shown: option exercises, employee plan purchases, dividend reinvestments and 10b5-1 plan trades.`);
});

test("all codes: says so, then what is still left out", () => {
  assert.equal(mapNote({ ...def, codes: "all" }), `${NOTE_ALL_CODES} Purchases and sales tied to option exercises, employee plan purchases, dividend reinvestments and 10b5-1 plan trades are not included.`);
  assert.equal(mapNote({ codes: "all", plan: true, ex: true, cp: true }), `${NOTE_ALL_CODES} Also shown: option exercises, employee plan purchases, dividend reinvestments and 10b5-1 plan trades.`);
});

test("all 16 states name every type exactly once, on the right side", () => {
  for (const codes of ["open", "all"] as const) for (let n = 0; n < 8; n++) {
    const s: MapNoteState = { codes, plan: !!(n & 1), ex: !!(n & 2), cp: !!(n & 4) };
    const note = mapNote(s).toLowerCase(), [left = "", shown = ""] = note.split("also shown:");
    for (const [on, word] of [[s.plan, "10b5-1"], [s.ex, "option exercises"], [s.cp, "employee plan purchases"], [s.cp, "dividend reinvestments"]] as const) {
      assert.equal((on ? shown : left).includes(word), true, `${JSON.stringify(s)}: ${word}`);
      assert.equal((on ? left : shown).includes(word), false, `${JSON.stringify(s)}: ${word} on the wrong side`);
    }
    assert.equal(note.includes("—"), false);
  }
});
