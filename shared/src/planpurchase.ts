// Purchases a company plan made for an insider.
//
// Form 4 has no code of its own for shares bought through an employee stock purchase plan, a
// dividend reinvestment plan or a 401(k): many filers report them under code P, the open-market
// purchase code, and say so in a footnote. One payday then looks like dozens of insiders buying at
// once (TSM, December 2026: 30 people, every purchase made by the plan's administrator). Such rows
// stay in every table as filed; they are not counted as buyers in a cluster.
//
// A filing's notes are not tied to a row in the stored data, so the wording has to say that the
// PURCHASE went through the plan. A note that only describes where shares are held ("Includes
// shares acquired under the ESPP", "held through the 401(k)") is not enough.
const ESPP = "(?:employees?'?s?'?\\s+(?:stock|share)\\s+(?:purchase|ownership)\\s+(?:plan|program)|\\bE\\.?S\\.?P\\.?P\\b)";
const DRIP = "(?:dividend\\s+reinvest\\w*|\\bDRI?P\\b|\\bDRSPP\\b)";
const K401 = "(?:401\\s*\\(\\s*k\\s*\\))";
const PLAN = `(?:${ESPP}|${DRIP}|${K401})`;
const MADE = "(?:purchased|acquired|bought|made|effected|executed)";
const VIA = "(?:pursuant to|through|under|as part of|in connection with|via|by|in)";
const BY_PLAN: RegExp[] = [
  new RegExp(`\\b(?:shares?|securities|units?|purchases?|transactions?|stock|adss?)\\b[^.;]{0,90}\\b${MADE}\\b[^.;]{0,140}\\b${VIA}\\b[^.;]{0,140}${PLAN}`, "i"),
  new RegExp(`^\\W*(?:purchases?|acquisitions?)\\s+of\\s[^.;]{0,80}\\b${VIA}\\b[^.;]{0,140}${PLAN}`, "i"),
];
/** Wording about a holding, not about this purchase. */
const HOLDING = /^\W*(?:includes?|including|balance|total|reflects?|consists?|excludes?|also includes)\b|\b(?:held|beneficially owned|withheld|since the (?:date|last)|not (?:purchased|acquired|made))\b/i;

const text = (s: string) => s.replace(/&(?:apos|#39|#x27);/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, "&").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();

/** Which kind of company plan a note names: an employee stock purchase plan, a dividend reinvestment, or another plan (401(k)). */
export type PlanKind = "espp" | "drip" | "plan";
const KIND: [PlanKind, RegExp][] = [["espp", new RegExp(ESPP, "i")], ["drip", new RegExp(DRIP, "i")], ["plan", new RegExp(K401, "i")]];

/** The plan ONE note says made the purchase, or null. The wording has to be about the purchase, not a holding. */
export function planPurchaseKind(note: string): PlanKind | null {
  const t = text(note);
  const parts = t.split(/(?<=[.;])\s+/);
  if (HOLDING.test(parts[0]!)) return null;
  for (const s of parts) {
    if (HOLDING.test(s) || !BY_PLAN.some((re) => re.test(s))) continue;
    for (const [k, re] of KIND) if (re.test(s)) return k;
  }
  return null;
}

/** True when one of the filing's notes says the purchase itself was made through a company plan. */
export function isPlanPurchase(notes: readonly string[] | null | undefined): boolean {
  return (notes ?? []).some((n) => planPurchaseKind(n) != null);
}
