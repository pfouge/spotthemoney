import { test } from "node:test";
import assert from "node:assert/strict";
import { labelTrades, type RawTxn } from "../web/src/lib/txnbuild.ts";
import { isSignal } from "../web/src/lib/vizdata.ts";
import { exerciseLog, isExerciseSale } from "../web/src/lib/exercise.ts";
import type { Txn } from "../web/src/lib/flagship-core.ts";

const t = (id: number, filingId: number, code: string, o: Partial<Txn> = {}): Txn => ({
  id, filingId, personId: 1, securityId: 5, source: "sec_form4", code, isDerivative: false, txnDate: "2026-11-03",
  side: code === "P" ? "buy" : code === "S" ? "sell" : "other", shares: 100, price: 10, value: 1000, is10b51: false, ...o,
} as Txn);
const label = (rows: Txn[], raw: Record<number, Partial<RawTxn>> = {}) => { labelTrades(rows, (id) => raw[id] as RawTxn | undefined, new Map()); return rows; };

test("a sale with an exercise by the same person that day is an exercise sale and no signal", () => {
  const rows = label([t(1, 10, "M"), t(2, 10, "S"), t(3, 10, "S", { txnDate: "2026-11-04" })]);
  assert.deepEqual(rows.map(isExerciseSale), [false, true, false]);
  assert.equal(isSignal(rows[1]!), false);
  assert.equal(rows[1]!.side, "other"); assert.equal(rows[1]!.filedSide, "sell");
  assert.equal(isSignal(rows[2]!), true);
});

test("also across two filings, and with code X", () => {
  for (const code of ["M", "X"]) {
    const rows = label([t(1, 10, code), t(2, 11, "S")]);
    assert.equal(isExerciseSale(rows[1]!), true);
    assert.equal(isSignal(rows[1]!), false);
  }
  assert.equal(isExerciseSale(label([t(1, 10, "M", { personId: 2 }), t(2, 10, "S")])[1]!), false);
});

test("a purchase that is an option exercise is no signal", () => {
  const rows = label([t(1, 10, "M", { isDerivative: true }), t(2, 10, "P")], { 1: { exercise_price: 10 } as Partial<RawTxn> });
  assert.equal(rows[1]!.cls?.excl, "option_exercise");
  assert.equal(isSignal(rows[1]!), false);
});

test("a plain purchase and a plain sale are signals", () => {
  const rows = label([t(1, 10, "P"), t(2, 11, "S", { txnDate: "2026-11-05" })]);
  assert.deepEqual(rows.map(isSignal), [true, true]);
});

test("the build log counts exercise sales by the side the form gave", () => {
  const rows = label([t(1, 10, "M"), t(2, 10, "S"), t(3, 11, "S", { txnDate: "2026-11-05" })]);
  assert.match(exerciseLog(rows, "x"), /: 1 of 2 open-market sale rows/);
});
