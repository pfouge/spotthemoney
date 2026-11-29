// Saved screens for the company financials screener (pages/company-financials.astro,
// scripts/finscreen.ts). The same rules as the Congress trade screener's (lib/savedscreens.ts),
// bound to the financials screener's own address reader and writer, under its own key
// (FIN_SAVED_KEY, named on the privacy page). A stored address is taken apart and written again by
// `parseFinHash` and `toFinHash`, so only the screener's keys and values survive; the chosen set
// of columns and the sort order are part of the address, the page number never is.
import { savedRules } from "./savedscreens";
import { parseFinHash, toFinHash, isFsViewHash, type FsView } from "./finscreen";

const fin = savedRules<FsView>({ isView: isFsViewHash, parse: parseFinHash, write: toFinHash });
export const cleanFinHash = fin.cleanHash;
export const finHashToSave = fin.hashToSave;
export const parseFinSaved = fin.parseSaved;
export const addFinSaved = fin.addSaved;
