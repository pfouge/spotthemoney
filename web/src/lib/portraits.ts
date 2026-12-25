// Portraits of the people on member and insider pages (2026-12-25). Pure lookups over the manifest that
// scripts/portraits/build.py writes; tests in scripts/portraits.test.ts. A person is found only by an exact
// official number (Bioguide ID, or the filer's own SEC number), never by name, so a shared name cannot
// put the wrong face on a page. Build time only: never import this from an on-demand route.
import manifest from "../data/portraits.json";

export interface Portrait {
  name: string;
  imagePath: string; width: number; height: number;
  thumbPath: string; thumbWidth: number; thumbHeight: number;
  sourceUrl: string; author: string; license: string; licenseUrl: string | null; via: string;
  attributionText: string; attributionRequired: boolean;
}
export type PortraitBook = Record<string, Portrait>;
const BOOK = (manifest as { people: PortraitBook }).people;

export interface PortraitPerson { name: string; bioguideId?: string | null; cik?: string | null; isCongress?: boolean }

/** Words that only an organization's name holds. EDGAR lists funds and trusts as filers beside people. */
const ENTITY = /\b(inc|incorporated|corp|corporation|co|company|llc|l\.l\.c|lp|l\.p|llp|ltd|limited|plc|sa|nv|ag|gmbh|trust|trusts|fund|funds|holdings?|partners|partnership|capital|foundation|group|management|ventures?|associates|investments?|investors|advisors|advisers|bank|estate|family|equity|securities|enterprises|international)\b\.?/i;
export const isEntityName = (name: string): boolean => ENTITY.test(name) || /&/.test(name);

export function portraitKey(p: PortraitPerson): string | null {
  if (p.isCongress) return p.bioguideId ? `bioguide:${p.bioguideId}` : null;
  const cik = p.cik?.replace(/\D/g, "");
  return cik ? `cik:${cik.padStart(10, "0")}` : null;
}

export function portraitFor(p: PortraitPerson, book: PortraitBook = BOOK): Portrait | null {
  if (!p.isCongress && isEntityName(p.name)) return null;
  const k = portraitKey(p);
  return (k && book[k]) || null;
}
export const portraitCount = (book: PortraitBook = BOOK): number => Object.keys(book).length;

const SUFFIX = /^(jr|sr|ii|iii|iv|v|md|phd|dr|mr|mrs|ms|hon)$/i;
/** One or two letters for the badge. EDGAR writes a person surname first ("HUANG JEN HSUN" is JH). */
export function initials(p: PortraitPerson): string {
  const words = p.name.normalize("NFC").replace(/\([^)]*\)|"[^"]*"/g, " ").split(/[\s,]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter((w) => w && !SUFFIX.test(w.replace(/\./g, "")));
  if (!words.length) return "?";
  const at = (w: string | undefined) => (w ? [...w][0]!.toLocaleUpperCase("en-US") : "");
  if (words.length === 1) return at(words[0]);
  if (p.isCongress) return at(words[0]) + at(words.at(-1));
  if (isEntityName(p.name)) return at(words[0]) + at(words[1]);
  return at(words[1]) + at(words[0]);
}

/** "Portrait of Rep. Jane Roe (D-NJ)". `party` is already a word ("Democrat"). */
export function memberAlt(o: { name: string; chamber?: string | null; party?: string | null; state?: string | null; former?: boolean }): string {
  const seat = [o.party?.[0]?.toUpperCase(), o.state].filter(Boolean).join("-");
  return `Portrait of ${o.former ? "former " : ""}${o.chamber === "senate" ? "Sen." : "Rep."} ${o.name}${seat ? ` (${seat})` : ""}`;
}

/** schema.org image with the license fields search engines read. */
export function portraitLd(p: Portrait, site: string) {
  return { "@type": "ImageObject", contentUrl: `${site}${p.imagePath}`, width: p.width, height: p.height, creditText: p.author,
    creator: { "@type": "Person", name: p.author }, ...(p.licenseUrl ? { license: p.licenseUrl } : {}), acquireLicensePage: p.sourceUrl };
}
