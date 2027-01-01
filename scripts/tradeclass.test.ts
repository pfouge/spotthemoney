// The one classification of Form 4 trades (shared/src/tradeclass.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyTrades, isRealBuy, isCountedSale, isExerciseNote, exclusionLabel, clsBits, type ClassRow, type FilingNotes, type TradeLabel } from "../shared/src/tradeclass.ts";
import { planPurchaseKind, isPlanPurchase } from "../shared/src/planpurchase.ts";
import { jointDuplicates } from "../web/src/lib/joint.ts";

let nextId = 1;
const row = (o: Partial<ClassRow> & { filingId: number; code: string }): ClassRow => ({
  id: nextId++, personId: 1, securityId: 100, source: "sec_form4", isDerivative: false, txnDate: "2026-12-09", shares: 1000, price: 10, is10b51: false, ...o,
});
const label = (rows: ClassRow[], notes?: Record<number, FilingNotes>, dup?: Map<number, number>) => {
  const m = classifyTrades(rows, { notes: notes ? new Map(Object.entries(notes).map(([k, v]) => [Number(k), v])) : undefined, duplicateOf: dup });
  return (r: ClassRow): TradeLabel => m.get(r.id)!;
};
const real = (l: TradeLabel) => isRealBuy({ cls: l });

test("a normal open-market purchase is a real buy", () => {
  const p = row({ filingId: 1, code: "P" });
  const l = label([p])(p);
  assert.deepEqual(l, { kind: "buy", excl: null });
  assert.equal(real(l), true);
  assert.equal(exclusionLabel(l), null);
});

test("option exercise: a P row at the exercise price of a same-day code M row is not a buy", () => {
  const p = row({ filingId: 1, code: "P", shares: 150000, price: 1.66 });
  const s = row({ filingId: 1, code: "S", shares: 150000, price: 4.7629 });
  const m = row({ filingId: 1, code: "M", isDerivative: true, shares: 150000, price: 1.66 });
  const of = label([p, s, m]);
  assert.equal(of(p).excl, "option_exercise"); assert.equal(of(p).basis, "rows");
  assert.equal(real(of(p)), false);
  assert.equal(exclusionLabel(of(p)), "Option exercise, not counted as a buy");
  assert.equal(of(s).excl, "exercise_sale");
  assert.equal(exclusionLabel(of(s)), "Option exercise sale");
  assert.equal(isCountedSale({ cls: of(s) }), false);
  assert.equal(of(m).kind, "none");
});

test("option exercise by share count: the stored exercise price is zero, the shares match", () => {
  const p = row({ filingId: 1, code: "P", shares: 5000, price: 12.5 });
  const m = row({ filingId: 1, code: "M", isDerivative: true, shares: 5000, price: 0 });
  assert.equal(label([p, m])(p).excl, "option_exercise");
  // the stored exercise price and underlying shares are used when the filing has them
  const p2 = row({ filingId: 2, code: "P", shares: 700, price: 3.2, personId: 2 });
  const m2 = row({ filingId: 2, code: "M", isDerivative: true, shares: 7, price: 0, exercisePrice: 3.2, underlyingShares: 700, personId: 2 });
  assert.equal(label([p2, m2])(p2).excl, "option_exercise");
});

test("split exercises: several code M rows are added up before the share count is compared", () => {
  const p = row({ filingId: 1, code: "P", shares: 550000, price: 2.1 });
  const ms = [183334, 183333, 183333].map((sh) => row({ filingId: 1, code: "M", isDerivative: true, shares: sh, price: 0 }));
  assert.equal(label([p, ...ms])(p).excl, "option_exercise");
  // and split purchases against one exercise
  const ps = [300, 700].map((sh) => row({ filingId: 2, code: "P", shares: sh, price: 9, personId: 3 }));
  const m = row({ filingId: 2, code: "M", isDerivative: true, shares: 1000, price: 0, personId: 3 });
  const of = label([...ps, m]);
  assert.deepEqual(ps.map((x) => of(x).excl), ["option_exercise", "option_exercise"]);
});

test("a same-day exercise that matches neither price nor shares leaves the purchase counted and flags it", () => {
  const p = row({ filingId: 1, code: "P", shares: 2000, price: 41 });
  const m = row({ filingId: 1, code: "M", isDerivative: true, shares: 90000, price: 3 });
  const l = label([p, m])(p);
  assert.equal(l.excl, null); assert.ok(l.review);
  // the exercise's shares are already a code M stock row: an equal share count alone is not enough
  const p2 = row({ filingId: 2, code: "P", shares: 1000, price: 55, personId: 4 });
  const mStock = row({ filingId: 2, code: "M", shares: 1000, price: 8, personId: 4 });
  const mDer = row({ filingId: 2, code: "M", isDerivative: true, shares: 1000, price: 0, personId: 4 });
  const l2 = label([p2, mStock, mDer])(p2);
  assert.equal(l2.excl, null); assert.ok(l2.review);
});

test("an exercise by another person, on another day or in another stock does not touch a purchase", () => {
  const p = row({ filingId: 1, code: "P", shares: 1000, price: 5 });
  const other = [
    row({ filingId: 2, code: "M", isDerivative: true, shares: 1000, price: 5, personId: 9 }),
    row({ filingId: 3, code: "M", isDerivative: true, shares: 1000, price: 5, txnDate: "2026-12-10" }),
    row({ filingId: 4, code: "M", isDerivative: true, shares: 1000, price: 5, securityId: 200 }),
  ];
  assert.deepEqual(label([p, ...other])(p), { kind: "buy", excl: null });
  // an exercise in ANOTHER filing of the same person, day and stock does count
  const m = row({ filingId: 5, code: "M", isDerivative: true, shares: 1000, price: 5 });
  assert.equal(label([p, m])(p).excl, "option_exercise");
});

test("a purchase whose own footnote says option exercise or cashless exercise is not a buy", () => {
  const notes = ["The reported purchase was effected in connection with a cashless exercise of vested stock options. The sale proceeds were used to pay the exercise price."];
  const p = row({ filingId: 1, code: "P", shares: 50000, price: 1.66, txnDate: "2026-12-16" });
  const l = label([p], { 1: { texts: notes } })(p);
  assert.equal(l.excl, "option_exercise"); assert.equal(l.basis, "note_filing"); assert.equal(l.review, undefined);
  assert.equal(isExerciseNote("Represents the exercise of vested stock options originally granted on 12 August 2021 at an exercise price of $1.66 per share."), true);
  assert.equal(isExerciseNote("Shares acquired upon exercise of stock options."), true);
  assert.equal(isExerciseNote("Includes 5,000 shares underlying options that are exercisable within 60 days."), false);
  assert.equal(isExerciseNote("The price is a weighted average. The reporting person also holds options exercisable for 10,000 shares."), false);
});

test("ESPP purchase", () => {
  const p = row({ filingId: 1, code: "P" });
  const l = label([p], { 1: { texts: ["Shares purchased pursuant to the Company's Employee Stock Purchase Plan."] } })(p);
  assert.equal(l.excl, "espp");
  assert.equal(exclusionLabel(l), "Employee stock purchase plan, not counted as a buy");
  assert.equal(planPurchaseKind("These shares were acquired under the ESPP."), "espp");
  // a note about a holding is not a plan purchase
  const q = row({ filingId: 2, code: "P" });
  assert.deepEqual(label([q], { 2: { texts: ["Includes 412 shares acquired under the ESPP since the last report."] } })(q), { kind: "buy", excl: null });
});

test("DRIP purchase and a 401(k) purchase", () => {
  const p = row({ filingId: 1, code: "P" }), k = row({ filingId: 2, code: "P" });
  const of = label([p, k], { 1: { texts: ["Shares acquired through the issuer's dividend reinvestment plan."] }, 2: { texts: ["Shares purchased through the reporting person's 401(k) plan account."] } });
  assert.equal(of(p).excl, "drip"); assert.equal(exclusionLabel(of(p)), "Dividend reinvestment, not counted as a buy");
  assert.equal(of(k).excl, "company_plan");
  assert.equal(isPlanPurchase(["Shares acquired through the issuer's dividend reinvestment plan."]), true);
});

test("10b5-1 purchase and sale", () => {
  const p = row({ filingId: 1, code: "P", is10b51: true }), s = row({ filingId: 1, code: "S", is10b51: true });
  const of = label([p, s]);
  assert.equal(of(p).excl, "plan_10b5_1"); assert.equal(of(p).basis, "box");
  assert.equal(of(s).excl, "plan_10b5_1");
  assert.equal(clsBits({ is10b51: true, cls: of(p) }), 1);
});

test("a duplicate of a trade reported in another filing is counted once", () => {
  const a = row({ filingId: 1, code: "P", shares: 100000, price: 12, personId: 1 });
  const b = row({ filingId: 2, code: "P", shares: 100000, price: 12, personId: 2 });
  const dup = jointDuplicates([a, b].map((r) => ({ id: r.id, filingId: r.filingId, personId: r.personId, securityId: r.securityId, date: r.txnDate, code: r.code, isDerivative: r.isDerivative, shares: r.shares, price: r.price, value: r.shares! * r.price!, ownedAfter: 500000 })));
  assert.deepEqual([...dup], [[b.id, a.id]]);
  const of = label([a, b], undefined, dup);
  assert.equal(real(of(a)), true);
  assert.equal(of(b).excl, "duplicate"); assert.equal(real(of(b)), false);
});

test("a footnote is matched to its row: one plan note does not take out every purchase of a filing", () => {
  // the stored filing records which notes each row carries
  const plan = row({ filingId: 1, code: "P", shares: 37, price: 88.1, noteIds: ["F1"] });
  const open = row({ filingId: 1, code: "P", shares: 5000, price: 90, noteIds: ["F2"] });
  const none = row({ filingId: 1, code: "P", shares: 100, price: 91, noteIds: [] });
  const notes: FilingNotes = { texts: ["Shares purchased through the Employee Stock Purchase Plan.", "The price is a weighted average."], ids: ["F1", "F2"] };
  const of = label([plan, open, none], { 1: notes });
  assert.equal(of(plan).excl, "espp"); assert.equal(of(plan).basis, "note");
  assert.deepEqual(of(open), { kind: "buy", excl: null });
  assert.deepEqual(of(none), { kind: "buy", excl: null });
  // an older stored filing (no ids): the note names the row's figures
  const a = row({ filingId: 2, code: "P", shares: 37, price: 88.1, personId: 5 });
  const b = row({ filingId: 2, code: "P", shares: 5000, price: 90, personId: 5 });
  const of2 = label([a, b], { 2: { texts: ["The 37 shares were purchased through the Employee Stock Purchase Plan."] } });
  assert.equal(of2(a).excl, "espp");
  assert.equal(of2(b).excl, null); assert.ok(of2(b).review);
  // no ids and no figures: excluded as the note says, and flagged for a person to look at
  const c = row({ filingId: 3, code: "P", shares: 10, price: 5, personId: 6 }), d = row({ filingId: 3, code: "P", shares: 20, price: 6, personId: 6 });
  const of3 = label([c, d], { 3: { texts: ["Shares purchased through the Employee Stock Purchase Plan."] } });
  assert.deepEqual([of3(c).excl, of3(d).excl], ["espp", "espp"]);
  assert.ok(of3(c).review && of3(d).review);
});

test("sales: an exercise the same day by the same person makes an option exercise sale; a cashless note needs its row", () => {
  const m = row({ filingId: 1, code: "M", isDerivative: true }), s = row({ filingId: 1, code: "S" });
  const later = row({ filingId: 1, code: "S", txnDate: "2026-12-10" });
  const x = row({ filingId: 2, code: "X", personId: 2 }), sx = row({ filingId: 3, code: "S", personId: 2 }); // across filings
  const c = row({ filingId: 4, code: "C", personId: 3 }), sc = row({ filingId: 4, code: "S", personId: 3 });   // a conversion is not an exercise
  const of = label([m, s, later, x, sx, c, sc]);
  assert.equal(of(s).excl, "exercise_sale"); assert.equal(of(later).excl, null);
  assert.equal(of(sx).excl, "exercise_sale"); assert.equal(of(sc).excl, null);
  assert.equal(clsBits({ cls: of(s) }), 2);
  const tied = row({ filingId: 5, code: "S", personId: 4, noteIds: ["F1"] }), flat = row({ filingId: 6, code: "S", personId: 4 });
  const note = "Shares sold to pay the exercise price in a cashless exercise of stock options.";
  const of2 = label([tied, flat], { 5: { texts: [note], ids: ["F1"] }, 6: { texts: [note] } });
  assert.equal(of2(tied).excl, "exercise_sale"); assert.equal(of2(flat).excl, null);
});

test("rows that are not Form 4 stock purchases or sales get no label", () => {
  const rows = [row({ filingId: 1, code: "A" }), row({ filingId: 1, code: "F" }), row({ filingId: 1, code: "P", isDerivative: true }), row({ filingId: 2, code: "P", source: "house_ptr" })];
  const of = label(rows);
  for (const r of rows) assert.equal(of(r).kind, "none");
});

// BORR (Borr Drilling), December 2026, as stored: three officers exercised options at $1.66 and sold
// the same day; their Form 4s report the exercise shares under code P. Only Troim bought on the market.
test("BORR, December 2026: only Troim's purchases are real buys, so there is no cluster", () => {
  const BORR = 7;
  const T = 1, V = 2, M = 3, S = 4;
  const b = (personId: number, filingId: number, code: string, txnDate: string, shares: number, price: number, isDerivative = false) => row({ personId, filingId, code, txnDate, shares, price, isDerivative, securityId: BORR });
  const rows = [
    b(T, 1, "P", "2026-11-24", 1000000, 3.9373), b(T, 2, "P", "2026-11-27", 500000, 4.1757),
    b(V, 3, "P", "2026-12-09", 550000, 1.66), b(V, 3, "S", "2026-12-09", 379525, 4.4274),
    b(V, 3, "M", "2026-12-09", 183334, 1.66, true), b(V, 3, "M", "2026-12-09", 183333, 1.66, true), b(V, 3, "M", "2026-12-09", 183333, 1.66, true),
    b(M, 4, "P", "2026-12-16", 50000, 1.66), b(M, 4, "P", "2026-12-17", 50000, 1.66), b(M, 4, "S", "2026-12-16", 50000, 4.55), b(M, 4, "S", "2026-12-17", 50000, 4.8),
    b(M, 4, "M", "2026-12-16", 50000, 1.66, true), b(M, 4, "M", "2026-12-17", 50000, 1.66, true),
    b(S, 5, "P", "2026-12-17", 150000, 1.66), b(S, 5, "S", "2026-12-17", 150000, 4.7629), b(S, 5, "M", "2026-12-17", 150000, 1.66, true),
    b(T, 6, "P", "2026-12-21", 500000, 4.9985), b(T, 7, "P", "2026-12-30", 4000000, 4.55),
  ];
  const m = classifyTrades(rows);
  const buys = rows.filter((r) => r.code === "P");
  const realBuyers = new Set(buys.filter((r) => isRealBuy({ cls: m.get(r.id) })).map((r) => r.personId));
  assert.deepEqual([...realBuyers], [T]);
  assert.equal(buys.filter((r) => r.personId === T).every((r) => isRealBuy({ cls: m.get(r.id) })), true);
  for (const r of buys.filter((x) => x.personId !== T)) assert.equal(m.get(r.id)!.excl, "option_exercise");
  for (const r of rows.filter((x) => x.code === "S")) assert.equal(m.get(r.id)!.excl, "exercise_sale");
  assert.equal([...m.values()].filter((l) => l.review).length, 0);
  assert.ok(realBuyers.size < 3, "fewer than three real buyers: not a cluster buy");
});
