// One stock, two kinds of share (2026-12-27).
//
// A foreign company's insiders can report trades in its ordinary shares and in the US-listed
// shares (American Depositary Shares), and one ADS can stand for several ordinary shares: TSM's
// is five. Drawn on one axis as filed, a $70 ordinary share beside a $359 ADS reads as a crash.
// The filings state the ratio in a footnote; rows priced as ordinary shares are multiplied by it.
// Pure: no database, no clock.
const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, sixteen: 16, twenty: 20, "twenty-five": 25, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const RE = /\b(?:American\s+Depositary\s+(?:Shares?|Receipts?)|ADSs?|ADRs?)\b["”')\s,]{0,6}(?:[^.;]{0,40}?\s)?(?:represent(?:s|ing)?|is\s+equal\s+to|equals)\s+(?:the\s+right\s+to\s+receive\s+)?(?:([a-z]+(?:-[a-z]+)?)\s*)?\(?\s*(\d{1,4})?\s*\)?\s*(?:[A-Za-z-]+\s+){0,3}(?:shares?|stock)\b/i;

/** Ordinary shares in one ADS, when a note states a whole number of 2 or more. */
export function adsRatioIn(note: string): number | null {
  const m = RE.exec(note.replace(/\s+/g, " "));
  if (!m) return null;
  const n = m[2] ? Number(m[2]) : m[1] ? WORDS[m[1].toLowerCase()] ?? null : null;
  return n != null && n >= 2 && n <= 1000 ? n : null;
}
/** The ratio most of the filings state (ties: the larger), or null when none states one. */
export function adsRatio(notes: Iterable<readonly string[]>): number | null {
  const votes = new Map<number, number>();
  for (const ns of notes) { const r = ns.map(adsRatioIn).find((x) => x != null); if (r != null) votes.set(r, (votes.get(r) ?? 0) + 1); }
  let best: number | null = null, n = 0;
  for (const [r, c] of votes) if (c > n || (c === n && r > (best ?? 0))) { best = r; n = c; }
  return best;
}
/** Smallest jump between the two groups of prices for them to count as two kinds of share. */
export const MIN_GAP = 1.5;
/**
 * The price below which a row is an ordinary share, or null when every price looks like one kind.
 * The split sits a factor of the square root of the ratio under the highest price, and the two
 * groups must be clearly apart.
 */
export function ordinaryBelow(prices: readonly number[], ratio: number | null): number | null {
  if (ratio == null || prices.length < 2) return null;
  const hi = Math.max(...prices), cut = hi / Math.sqrt(ratio);
  const low = prices.filter((p) => p < cut), high = prices.filter((p) => p >= cut);
  if (!low.length || Math.min(...high) / Math.max(...low) < Math.min(MIN_GAP, Math.sqrt(ratio))) return null;
  return cut;
}
