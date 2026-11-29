// Saved screens for the Congress trade screener (pages/congress-trades.astro, scripts/screener.ts)
// and the company financials screener (pages/company-financials.astro, scripts/finscreen.ts, lib/finsaved.ts).
// A saved screen is a name the visitor typed and the screener's own address for a view (its
// filters, sort order and rows per page; never the page number). The list lives in the visitor's
// browser only, under one localStorage key per screener: nothing is sent to the site, no account is involved,
// and the privacy page says so (pages/privacy.astro, "What is stored in your browser").
// Everything here is pure, so the browser script and the unit tests (scripts/savedscreens.test.ts)
// use the same rules. Whatever is read back from storage is treated as untrusted text: a name is
// cleaned and cut, and an address is taken apart and written again by the screener's own
// `parseHash` and `toHash`, so only the screener's keys and values survive.
import { parseHash, toHash, isViewHash, type ScreenView } from "./screener";

/** The Congress trade screener's localStorage key. Named on the privacy page: change both together. */
export const SAVED_KEY = "stm.screens.congress";
/** The company financials screener's localStorage key (lib/finsaved.ts). Named on the privacy page too. */
export const FIN_SAVED_KEY = "stm.screens.financials";
/** Most screens kept. The oldest is never dropped silently: a save past the limit is refused. */
export const MAX_SAVED = 20;
/** Longest name, in characters. */
export const NAME_MAX = 60;

export interface SavedScreen {
  /** The name the visitor gave it. */
  n: string;
  /** The screener's address for the view, "#chamber=senate&side=buy". Never empty. */
  h: string;
}
export type SaveProblem = "name" | "view" | "full";

/** A name as typed, tidied: control characters out, white space collapsed, cut to NAME_MAX. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}
/** What a screener gives the saved-screens rules: its own reader and writer of addresses. */
export interface ScreenAddress<V extends { page: number }> {
  /** True when a hash carries one of the screener's keys (a view, not a jump link). */
  isView: (hash: string) => boolean;
  parse: (hash: string) => V;
  /** "" for the view the page opens on. */
  write: (v: V) => string;
}
/** The rules for one screener's saved screens, bound to its address reader and writer. Both
 *  screeners (Congress trades, company financials) use these, each under its own key. */
export function savedRules<V extends { page: number }>(addr: ScreenAddress<V>) {
  /** An address for a view, rewritten by the screener itself and without a page number.
   *  "" when the text is not a view at all, or is the view the page opens on. */
  const cleanHash = (raw: unknown): string => {
    if (typeof raw !== "string" || raw.length > 600 || !addr.isView(raw)) return "";
    return addr.write({ ...addr.parse(raw), page: 1 });
  };
  /** The address to save for the view on screen: "" when it is the view the page opens on. */
  const hashToSave = (v: V): string => addr.write({ ...v, page: 1 });
  /** The stored text → a list. Anything that is not a list of well-formed screens is dropped,
   *  piece by piece: a bad entry never costs the good ones. */
  const parseSaved = (raw: string | null | undefined): SavedScreen[] => {
    if (!raw) return [];
    let data: unknown;
    try { data = JSON.parse(raw); } catch { return []; }
    if (!Array.isArray(data)) return [];
    const out: SavedScreen[] = [];
    for (const item of data) {
      if (!item || typeof item !== "object") continue;
      const n = cleanName((item as Record<string, unknown>).n), h = cleanHash((item as Record<string, unknown>).h);
      if (!n || !h || out.some((s) => same(s.n, n))) continue;
      out.push({ n, h });
      if (out.length >= MAX_SAVED) break;
    }
    return out;
  };
  /** Add a screen, newest first. A name already in use (whatever its capitals) is replaced.
   *  Refused, with the reason, when the name is empty, the view is the one the page opens on,
   *  or the list is full. The list passed in is never changed. */
  const addSaved = (list: SavedScreen[], name: unknown, hash: unknown): { list: SavedScreen[]; problem: SaveProblem | null; replaced: boolean } => {
    const n = cleanName(name), h = cleanHash(hash);
    if (!n) return { list, problem: "name", replaced: false };
    if (!h) return { list, problem: "view", replaced: false };
    const rest = list.filter((s) => !same(s.n, n));
    const replaced = rest.length < list.length;
    if (rest.length >= MAX_SAVED) return { list, problem: "full", replaced: false };
    return { list: [{ n, h }, ...rest], problem: null, replaced };
  };
  return { cleanHash, hashToSave, parseSaved, addSaved };
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export function serializeSaved(list: SavedScreen[]): string { return JSON.stringify(list.map((s) => ({ n: s.n, h: s.h }))); }
export function removeSaved(list: SavedScreen[], name: string): SavedScreen[] { return list.filter((s) => !same(s.n, name)); }

// The Congress trade screener's rules (the names the browser script and the tests have always used).
const congress = savedRules<ScreenView>({ isView: isViewHash, parse: parseHash, write: toHash });
export const cleanHash = congress.cleanHash;
export const hashToSave = congress.hashToSave;
export const parseSaved = congress.parseSaved;
export const addSaved = congress.addSaved;

export const SAVE_PROBLEM: Record<SaveProblem, string> = {
  name: "Give the screen a name first.",
  view: "Set a filter or a sort order first: there is nothing to save yet.",
  full: `${MAX_SAVED} screens are saved already. Remove one to save another.`,
};
/** A name to offer in the box, from the labels of the filters that are set. */
export function suggestName(parts: string[]): string {
  return cleanName(parts.map((p) => p.trim()).filter(Boolean).join(", ")) || "My screen";
}
