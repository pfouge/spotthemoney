// The sentence under the trade map that says which trades its figures count.
//
// The map leaves several kinds of Form 4 trade out by default and has a switch for each, so the note has to follow
// the switches: the server renders it (components/Heatmap.astro) and the browser rewrites it after every filter
// change (scripts/heatmap.ts). Both call this, so the two can never word it differently. Pure: no DOM.
// Tests: scripts/mapnote.test.ts.

/** What the map is showing. `plan`, `ex` and `cp`: true means that type is included. */
export interface MapNoteState { codes: "open" | "all"; plan: boolean; ex: boolean; cp: boolean }

export const NOTE_OPEN_ONLY = "Counts open-market trades only.";
export const NOTE_ALL_CODES = "Shows every Form 4 transaction as filed, including awards, gifts and tax withholding.";
/** The switchable types in the order the note names them; `key` is the field of MapNoteState that includes them. */
export const NOTE_TYPES = [
  { key: "ex", words: ["option exercises"] },
  { key: "cp", words: ["employee plan purchases", "dividend reinvestments"] },
  { key: "plan", words: ["10b5-1 plan trades"] },
] as const;
// With "All codes" the exercise rows themselves (code M) are listed, so only the P and S trades tied to one are out.
export const NOTE_EXERCISE_ALL_CODES = "purchases and sales tied to option exercises";

const list = (words: string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

export function mapNote(state: MapNoteState): string {
  const out: string[] = [], shown: string[] = [];
  for (const t of NOTE_TYPES) {
    const words: readonly string[] = t.key === "ex" && state.codes === "all" && !state.ex ? [NOTE_EXERCISE_ALL_CODES] : t.words;
    (state[t.key] ? shown : out).push(...words);
  }
  const parts: string[] = [state.codes === "all" ? NOTE_ALL_CODES : NOTE_OPEN_ONLY];
  if (out.length) { const s = list(out); parts.push(`${/^[a-z]/.test(s) ? s[0]!.toUpperCase() + s.slice(1) : s} are not included.`); }
  if (shown.length) parts.push(`Also shown: ${list(shown)}.`);
  return parts.join(" ");
}
