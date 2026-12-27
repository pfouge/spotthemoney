import { test } from "node:test";
import assert from "node:assert/strict";
import { isPlanPurchase } from "../shared/src/planpurchase";
import { adsRatioIn, adsRatio, ordinaryBelow } from "../web/src/lib/adsratio";
import { dominantMember, medianOf } from "../web/src/lib/profile";

test("a purchase made through a company plan is recognised by its note", () => {
  for (const n of [
    "Common Shares purchased by the administrator of the issuer's Employee Stock Purchase Plan (\"ESPP\") on behalf of the filer.",
    "The shares were acquired pursuant to the Kingsway Employee Share Purchase Plan.",
    "Shares were purchased as part of the Company's ESPP plan.",
    "The reported transaction was effected pursuant to the Issuer's Dividend Reinvestment and Stock Purchase Plan.",
    "Purchase of shares through the Dividend Reinvestment and Stock Purchase Plan.",
    "Purchases made with optional cash contribution pursuant to the Company\u2019s Dividend Reinvestment and Stock Purchase Plan.",
    "These shares were purchased pursuant to a dividend reinvestment program.",
    "Shares purchased through 401(k) plan.",
    "Common Shares purchased by the administrator of the issuer&apos;s Employee Stock Purchase Plan on behalf of the filer.",
    "Represents shares of common stock purchased under the Company's Employee Stock Purchase Plan.",
  ]) assert.equal(isPlanPurchase([n]), true, n);
});
test("a note about a holding, or another kind of plan, is not a plan purchase", () => {
  for (const n of [
    "Includes shares acquired under the Employee Stock Purchase Plan.",
    "Includes 1,200 shares. These shares were acquired under the ESPP.",
    "Balance includes shares acquired through dividend reinvestment.",
    "Includes Common Shares purchased and held under the issuer's Employee Stock Purchase Plan.",
    "Shares purchased and held under the issuer's ESPP.",
    "Held in the reporting person's 401(k) account.",
    "Reflects shares beneficially owned, including shares acquired under a dividend reinvestment plan.",
    "Shares acquired through dividend reinvestment since the date of the last report.",
    "Purchase made under a Rule 10b5-1 purchase plan adopted on March 1, 2026.",
    "Shares held by the Profit Sharing and Money Purchase Plan.",
    "The price is a weighted average.",
  ]) assert.equal(isPlanPurchase([n]), false, n);
  assert.equal(isPlanPurchase([]), false); assert.equal(isPlanPurchase(undefined), false);
});
test("the ADS ratio is read from the note", () => {
  assert.equal(adsRatioIn("Each American Depositary Share represents five (5) Common Shares."), 5);
  assert.equal(adsRatioIn("Each ADS represents 10 ordinary shares."), 10);
  assert.equal(adsRatioIn("American Depositary Shares (\"ADSs\"), each ADS representing eight Class A ordinary shares"), 8);
  assert.equal(adsRatioIn("Each ADS represents one ordinary share."), null);
  assert.equal(adsRatioIn("The price is a weighted average."), null);
  assert.equal(adsRatio([["Each ADS represents 5 ordinary shares."], ["x"], ["Each ADS represents 5 ordinary shares."], ["Each ADS represents 8 ordinary shares."]]), 5);
});
test("ordinary shares are told apart only when the two groups are clearly apart", () => {
  const cut = ordinaryBelow([54, 70.14, 76, 300, 359, 405], 5)!;
  assert.ok(cut > 76 && cut < 300);
  assert.equal(ordinaryBelow([54, 70, 76], 5), null);
  assert.equal(ordinaryBelow([100, 150, 200, 260, 320, 400], 5), null);
  assert.equal(ordinaryBelow([54, 359], null), null);
});
test("one member behind most of a month's trades is named; a spread is not", () => {
  const t = (personId: number, n: number) => Array.from({ length: n }, () => ({ personId }));
  assert.deepEqual(dominantMember([...t(1, 89), ...t(2, 11)]), { personId: 1, trades: 89, share: 89 });
  assert.equal(dominantMember([...t(1, 40), ...t(2, 60)].slice(0, 80)), null);
  assert.equal(dominantMember(t(1, 5)), null);
  assert.equal(medianOf([1, null, 900, 3]), 3);
});
