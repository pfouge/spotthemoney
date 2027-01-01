// Sales of shares from options exercised the same day ("exercise and sell").
//
// An executive paid in options turns them into cash by exercising them (Form 4 code M, or X) and selling the shares
// at once (code S). Such a sale says little about what the insider thinks of the stock: it is how the pay is
// collected. The label is given by shared/src/tradeclass.ts and set on `Txn.exerciseSale` by labelTrades
// (lib/txnbuild.ts); charts and the trade map leave these sales out by default (Peter, 2026-11-24) and every table
// still lists them. This module only reads the label. Tests: scripts/exercise.test.ts.

import type { Txn } from "./flagship-core";

/** True for a sale of shares from options exercised the same day. */
export const isExerciseSale = (t: { exerciseSale?: boolean }): boolean => t.exerciseSale === true;

/** One build-log line to compare with SQL: marked rows and their dollars (open-market, outside plans, buy/sell side only). */
export function exerciseLog(txns: Iterable<Txn>, label: string): string {
  let rows = 0, dollars = 0, sales = 0, saleDollars = 0;
  for (const t of txns) {
    // An exercise sale is moved off the sell side by labelTrades; `filedSide` is what the form said.
    if (t.source !== "sec_form4" || t.code !== "S" || (t.filedSide ?? t.side) !== "sell" || t.is10b51 === true) continue;
    sales++; saleDollars += t.value ?? 0;
    if (t.exerciseSale) { rows++; dollars += t.value ?? 0; }
  }
  const b = (v: number) => `$${(v / 1e9).toFixed(2)}B`;
  return `[web] exercise sales (${label}): ${rows} of ${sales} open-market sale rows outside 10b5-1 plans are tied to an option exercise, ${b(dollars)} of ${b(saleDollars)}`;
}
