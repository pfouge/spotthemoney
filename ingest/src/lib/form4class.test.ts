import { test } from "node:test";
import assert from "node:assert/strict";
import type { TradeLabel } from "@stm/shared";
import { classInput, clusterBuys, countedSide, CLUSTER_MIN_BUYERS, type BuyRow, type Form4Payload, type Form4Row } from "./form4class.js";

const row = (o: Partial<Form4Row>): Form4Row => ({ id: 1, filing_id: 10, person_id: 1, security_id: 5, txn_code: "P", is_derivative: false,
  txn_date: "2026-12-01", shares: 100, price: 5, is_10b5_1: false, ...o });
const real: TradeLabel = { kind: "buy", excl: null };

test("classInput: the n-th row takes the n-th payload entry, unless the share counts disagree", () => {
  const payload: Form4Payload = { id: 10, footnotes: ["a", "b"], footnote_ids: ["F1", "F2"],
    transactions: [{ shares: 100, noteIds: ["F2"] }, { shares: 999, noteIds: ["F1"], underlyingShares: 5 }] };
  const { rows, notes } = classInput([row({ id: 2, shares: 200 }), row({ id: 1 })], [payload]);
  assert.deepEqual(rows.map((r) => [r.id, r.noteIds, r.underlyingShares]), [[1, ["F2"], null], [2, null, null]]);
  assert.deepEqual(notes.get(10), { texts: ["a", "b"], ids: ["F1", "F2"] });
});

test("classInput: stored filings without footnote ids keep a flat list", () => {
  const { rows, notes } = classInput([row({})], [{ id: 10, footnotes: ["a"], footnote_ids: null, transactions: [{ shares: 100 }] }]);
  assert.equal(rows[0]!.noteIds, null);
  assert.deepEqual(notes.get(10), { texts: ["a"], ids: null });
});

test("countedSide: an excluded Form 4 purchase or sale is not spoken of as one; Congress is untouched", () => {
  assert.equal(countedSide("sec_form4", "buy", real), "buy");
  assert.equal(countedSide("sec_form4", "buy", { kind: "buy", excl: "espp" }), "other");
  assert.equal(countedSide("sec_form4", "buy", undefined), "other");
  assert.equal(countedSide("sec_form4", "sell", { kind: "sale", excl: "plan_10b5_1" }), "other");
  assert.equal(countedSide("sec_form4", "sell", { kind: "sale", excl: null }), "sell");
  assert.equal(countedSide("sec_form4", "option", undefined), "option");
  assert.equal(countedSide("house_ptr", "buy", undefined), "buy");
});

test("clusterBuys: only real buys make a buyer, and the latest must be in the window", () => {
  const buy = (id: number, person: number, filed = "2026-12-20T00:00:00Z"): BuyRow => ({ id, ticker: "ABC", person_id: person, filing_id: id, filed_at: filed, value: 10 });
  const buys = [buy(1, 1), buy(2, 2), buy(3, 3), buy(4, 4)];
  const labels = new Map<number, TradeLabel>([[1, real], [2, real], [3, real], [4, { kind: "buy", excl: "option_exercise" }]]);
  assert.deepEqual(clusterBuys(buys, labels, "2026-12-19T00:00:00Z").map((c) => [c.ticker, c.buyers, c.total]), [["ABC", CLUSTER_MIN_BUYERS, 30]]);
  labels.set(3, { kind: "buy", excl: "plan_10b5_1" });
  assert.deepEqual(clusterBuys(buys, labels, "2026-12-19T00:00:00Z"), []);
  labels.set(3, real);
  assert.deepEqual(clusterBuys(buys, labels, "2026-12-21T00:00:00Z"), []);
});
