// API actions for saved screens and the trade journal (migration 0049), served by
// pages/api/[action].ts beside ACTIONS in lib/account.ts. Kept apart from that file because page
// scripts import account.ts, and these need the screener's and the journal's rules.
import { ALERTS_ENABLED, isUuid, JOURNAL_LIVE, SAVED_SCREENS_LIVE, type Action } from "./account";
import { cleanEntry } from "./journal";
import { parseHash, toHash } from "./stockscreen";

export const SCREEN_NAME_MAX = 60;
export const SCREEN_TEXT_MAX = 500;
export const SCREENS_MAX = 20;

/** `live` false: the action answers 404. `emails` true for a request that would turn email on: 404 while the site's email switch is off. */
export type PrivateAction = Action & { live: boolean; emails?: (args: Record<string, unknown>) => boolean };

/** The stored screen is what the screener itself would write: unknown keys and values are dropped, and the page number. */
export const cleanScreen = (raw: string): string => toHash({ ...parseHash(raw), page: 1 });

export const PRIVATE_ACTIONS: Record<string, PrivateAction> = {
  screens: { live: SAVED_SCREENS_LIVE, method: "GET", fn: "screens_list", args: () => ({}) },
  "screen-save": {
    live: SAVED_SCREENS_LIVE, method: "POST", fn: "screen_save", emails: (a) => a.p_alert === true,
    args: (b) => {
      const name = typeof b.name === "string" ? b.name.trim() : "";
      if (!name || name.length > SCREEN_NAME_MAX || /[\u0000-\u001f\u007f-\u009f]/.test(name)) return "Give the screen a name of 1 to 60 characters.";
      if (typeof b.screen !== "string" || b.screen.length > SCREEN_TEXT_MAX) return "That screen cannot be saved.";
      const screen = cleanScreen(b.screen);
      if (screen.length > SCREEN_TEXT_MAX) return "That screen cannot be saved.";
      return { p_name: name, p_screen: screen, p_alert: typeof b.alert === "boolean" ? b.alert : null };
    },
  },
  "screen-delete": { live: SAVED_SCREENS_LIVE, method: "POST", fn: "screen_delete", args: (b) => (isUuid(b.id) ? { p_id: b.id } : "Unknown saved screen.") },
  "screen-alert": {
    live: SAVED_SCREENS_LIVE, method: "POST", fn: "screen_alert", emails: (a) => a.p_on === true,
    args: (b) => (isUuid(b.id) && typeof b.on === "boolean" ? { p_id: b.id, p_on: b.on } : "Unknown saved screen."),
  },
  journal: { live: JOURNAL_LIVE, method: "GET", fn: "journal_list", args: () => ({}) },
  "journal-save": {
    live: JOURNAL_LIVE, method: "POST", fn: "journal_save",
    args: (b) => { const e = cleanEntry(b, new Date().toISOString().slice(0, 10)); return typeof e === "string" ? e : { p: e }; },
  },
  "journal-delete": { live: JOURNAL_LIVE, method: "POST", fn: "journal_delete", args: (b) => (isUuid(b.id) ? { p_id: b.id } : "No such entry.") },
};

/** Whether the email switch lets this request through. Turning email off is never refused. */
export const emailsAllowed = (a: PrivateAction, args: Record<string, unknown>, enabled: boolean = ALERTS_ENABLED): boolean => enabled || !a.emails?.(args);
