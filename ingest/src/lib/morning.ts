// The morning email, the pure part (item 12). No database, no network, no clock: the job
// (jobs/alerts_morning.ts) passes everything in, so each rule is unit tested (morning.test.ts).
// Wording rules (the site's): what was filed, never why; no advice, no rating. Setups come from
// /data/setups.json, worked out by the site build; nothing about them is decided here.

import { isTradingDay, MARKET_OPEN_MINUTES, newYorkTime } from "@stm/shared";
import { longDate, MAX_ITEMS, unsubscribeUrl, type DigestItem } from "./digest.js";

/** A setup is offered as new for this many days from the newest filing it had when first seen. */
export const SETUP_NEW_DAYS = 7;
/** A ticker not seen in the setups for longer than this counts as a new setup when it returns. */
export const SETUP_RELIST_GAP_DAYS = 7;
/** A setups file built longer ago than this is not used. */
export const SETUPS_MAX_AGE_HOURS = 96;
export const MAX_SETUPS_LISTED = 20;
export const SETUP_BUYERS_LISTED = 4;
/** Rows shown per saved screen; the rest are counted and reached through the screen's link. */
export const SCREEN_ROWS_LISTED = 10;
/** The same words as SETUP_REASON_LABEL in web/src/lib/setups.ts (a unit test compares them). */
export const REASON_LABEL: Record<string, string> = { cluster: "Cluster buy", large: "Large insider buy", congress: "Insiders and Congress" };
export const ORDER_NOTE = "Order only, not a rating.";
export const DISCLAIMER = "Not investment advice. Public filings shown as filed.";

const DAY = 86_400_000;

/** May a morning run go ahead now? Only on a US trading day, before the opening bell, in New York. */
export function morningGate(now: Date, force = false): { run: boolean; day: string; reason?: string } {
  const ny = newYorkTime(now);
  if (force) return { run: true, day: ny.day };
  if (!isTradingDay(ny.day)) return { run: false, day: ny.day, reason: `${ny.day} is not a US trading day` };
  if (ny.minutes >= MARKET_OPEN_MINUTES) return { run: false, day: ny.day, reason: "the US market has already opened (09:30 New York time)" };
  return { run: true, day: ny.day };
}

export interface MorningSetup {
  ticker: string; company: string; path: string | null; reasons: string[]; total: number; filed: string;
  buyers: { name: string; role: string; amount: number }[];
  members: { name: string; range: string; disclosed: string }[];
}
export interface SetupsFile { since: string; setups: MorningSetup[] }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** The file as the site serves it, or null when it is not that or is too old to mail from. */
export function parseSetupsFile(json: unknown, now: Date): SetupsFile | null {
  const f = json as { built?: unknown; since?: unknown; setups?: unknown } | null;
  if (!f || !str(f.built) || !str(f.since) || !ISO_DAY.test(f.since) || !Array.isArray(f.setups)) return null;
  const age = now.getTime() - Date.parse(f.built);
  if (!(age <= SETUPS_MAX_AGE_HOURS * 3_600_000)) return null;
  const setups = (f.setups as MorningSetup[]).filter((s) => s && str(s.ticker) && str(s.company) && str(s.filed) && ISO_DAY.test(s.filed)
    && Array.isArray(s.reasons) && s.reasons.length > 0 && Array.isArray(s.buyers) && Array.isArray(s.members));
  return { since: f.since, setups };
}

// ── saved screens (item 15) ─────────────────────────────────────────────────────────────
// The rules are the screener's own, handed in by the job (web/src/lib/stockscreen.ts), and they run
// over the same data file the page loads, so the email cannot disagree with the page.
export interface ScreenStock {
  t: string; company: string; href: string; newest: string;
  buyers: unknown[]; sellers: number; cBuyers: unknown[]; cSellers: unknown[];
}
export interface ScreenData { built: string; prices: boolean; stocks: unknown[]; people: unknown[]; members: unknown[]; divisions: unknown[] }
export interface ScreenRules {
  parseHash(hash: string): { f: { w: number } };
  windowFacts(d: never, w: number): ScreenStock[];
  matches(x: never, f: never, built: string, prices: boolean): boolean;
}
export interface SavedScreen { id: string; name: string; screen: string; since: Date | null }
export interface ScreenSection { id: string; name: string; screen: string; rows: ScreenStock[]; total: number; keys: string[] }

/** The screener's data file, or null when it is not that or is too old to mail from (the setups file's rule). */
export function parseScreenerFile(json: unknown, now: Date): ScreenData | null {
  const f = json as Partial<ScreenData> | null;
  if (!f || !str(f.built) || !ISO_DAY.test(f.built) || ![f.stocks, f.people, f.members, f.divisions].every(Array.isArray)) return null;
  if (!(now.getTime() - Date.parse(`${f.built}T00:00:00Z`) <= SETUPS_MAX_AGE_HOURS * 3_600_000)) return null;
  return f as ScreenData;
}

/** "Never twice": one stock, on one screen, at one newest public date. */
export const screenKey = (screenId: string, ticker: string, newest: string): string => `screen:${screenId}|${ticker}|${newest}`.slice(0, 100);

/**
 * The new matches of each saved screen, newest public date first. A match is new when it was made
 * public on or after the New York day the alert was turned on and has not been sent before.
 */
export function screenMatches(rules: ScreenRules, data: ScreenData, screens: SavedScreen[], sent: Set<string>): ScreenSection[] {
  const out: ScreenSection[] = [];
  for (const s of screens) {
    const f = rules.parseHash(s.screen).f;
    const since = s.since ? newYorkTime(s.since).day : "";
    const rows = rules.windowFacts(data as never, f.w)
      .filter((x) => x.newest >= since && rules.matches(x as never, f as never, data.built, data.prices) && !sent.has(screenKey(s.id, x.t, x.newest)))
      .sort((a, b) => b.newest.localeCompare(a.newest) || a.t.localeCompare(b.t));
    if (rows.length) out.push({ id: s.id, name: s.name, screen: s.screen, rows: rows.slice(0, SCREEN_ROWS_LISTED), total: rows.length, keys: rows.map((x) => screenKey(s.id, x.t, x.newest)) });
  }
  return out;
}

export function screenLine(x: ScreenStock): string {
  const who: string[] = [];
  const people = (n: number, one: string) => `${whole(n)} ${plural(n, one, `${one}s`)}`;
  if (x.buyers.length) who.push(`${people(x.buyers.length, "insider")} bought`);
  if (x.sellers) who.push(`${people(x.sellers, "insider")} sold`);
  if (x.cBuyers.length) who.push(`${people(x.cBuyers.length, "member")} of Congress bought`);
  if (x.cSellers.length) who.push(`${people(x.cSellers.length, "member")} of Congress sold`);
  return `${x.t}, ${x.company}: ${who.join(", ")}. Newest public date: ${longDate(x.newest) ?? x.newest}.`;
}

export function isNewSetup(firstPublic: string, today: string): boolean {
  return Date.parse(`${today}T00:00:00Z`) - Date.parse(`${firstPublic}T00:00:00Z`) <= SETUP_NEW_DAYS * DAY;
}

const whole = (n: number): string => Math.round(n).toLocaleString("en-US");
const dollars = (n: number): string => `$${whole(n)}`;
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * "3 new setups and 4 trades in stocks you follow". A followed page can also be a person, and a
 * Form 4 item can be an award or a gift: the words say what is really there.
 */
export function morningSubject(setups: number, items: Pick<DigestItem, "key">[], stocksOnly: boolean, matches = 0): string {
  const parts: string[] = [];
  if (setups > 0) parts.push(`${whole(setups)} new ${plural(setups, "setup", "setups")}`);
  const n = items.length;
  if (n > 0) {
    const trades = !items.some((i) => i.key.endsWith("-other"));
    const noun = trades ? plural(n, "trade", "trades") : plural(n, "new disclosure", "new disclosures");
    parts.push(`${whole(n)} ${noun} ${stocksOnly ? "in stocks you follow" : "from pages you follow"}`);
  }
  if (matches > 0) parts.push(`${whole(matches)} new ${plural(matches, "match", "matches")} for your saved screens`);
  return parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(" and ");
}

export function setupLines(s: MorningSetup): string[] {
  const out = [`${s.ticker}, ${s.company}: ${s.reasons.map((r) => REASON_LABEL[r] ?? r).join(", ")}.`];
  if (s.total > 0) out.push(`Insider buys in all: ${dollars(s.total)}.`);
  for (const b of s.buyers.slice(0, SETUP_BUYERS_LISTED)) out.push(`${b.name} (${b.role}): ${dollars(b.amount)}.`);
  const more = s.buyers.length - SETUP_BUYERS_LISTED;
  if (more > 0) out.push(`${whole(more)} more ${plural(more, "insider buyer", "insider buyers")} on the page.`);
  for (const m of s.members.slice(0, SETUP_BUYERS_LISTED)) {
    out.push(`${m.name} (member of Congress): bought ${m.range} as reported, disclosed ${longDate(m.disclosed) ?? m.disclosed}.`);
  }
  out.push(`Newest filing: ${longDate(s.filed) ?? s.filed}.`);
  return out;
}

export interface MorningInput {
  setups: MorningSetup[];
  /** First day of the window the setups cover (from the file). */
  since: string;
  items: DigestItem[];
  /** True when every followed item is listed under a stock or a company. */
  stocksOnly: boolean;
  /** New matches of saved screens. */
  screens?: ScreenSection[];
  /** False when the account has no morning email, only screen alerts: the footer says so. */
  morning?: boolean;
  site: string;             // no trailing slash
  unsubToken: string;
  postalAddress?: string | null;
}
export interface MorningEmail { subject: string; text: string; html: string; itemCount: number }

export function composeMorning(input: MorningInput): MorningEmail {
  const { setups, items, site } = input;
  const screens = input.screens ?? [], morning = input.morning ?? true;
  const matched = screens.reduce((n, s) => n + s.total, 0);
  if (setups.length + items.length + matched === 0) throw new Error("composeMorning: nothing to send");
  const subject = morningSubject(setups.length, items, input.stocksOnly, matched).slice(0, 200);
  const shownSetups = setups.slice(0, MAX_SETUPS_LISTED), shown = items.slice(0, MAX_ITEMS);
  const moreSetups = setups.length - shownSetups.length, more = items.length - shown.length;
  const setupIntro = `Stocks that met a setup rule in filings made public since ${longDate(input.since) ?? input.since}. ${ORDER_NOTE}`;
  const setupsMore = moreSetups > 0 ? `${whole(moreSetups)} more ${plural(moreSetups, "setup", "setups")} on the setups page: ${site}/setups/` : "";
  const itemsMore = more > 0 ? `${whole(more)} more ${plural(more, "item", "items")} on your watchlist: ${site}/watchlist/` : "";
  const why = morning ? "You are getting this email because you turned on the morning email for your Spot the Money watchlist."
    : "You are getting this email because you turned on email for a saved screen on Spot the Money.";
  const screenSettings = `${site}/screener/#saved-screens`;
  const settings = morning ? `${site}/watchlist/#email` : screenSettings, unsub = unsubscribeUrl(site, input.unsubToken);
  const postal = input.postalAddress?.trim() || "";
  const setupUrl = (s: MorningSetup) => `${site}${s.path?.startsWith("/") ? s.path : "/setups/"}`;

  const t: string[] = [];
  const h: string[] = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(subject)}</title></head>`,
    `<body style="font-family:-apple-system,BlinkMacSystemFont,'Trebuchet MS',Roboto,Ubuntu,sans-serif;line-height:1.5;color:#111;max-width:640px;margin:0 auto;padding:16px">`,
  ];
  const h2 = (x: string) => `<h2 style="font-size:17px;margin:24px 0 8px">${esc(x)}</h2>`;
  if (shownSetups.length) {
    t.push("New setups", "----------", setupIntro, "");
    h.push(h2("New setups"), `<p>${esc(setupIntro)}</p>`, `<ul style="padding-left:18px;margin:0">`);
    for (const s of shownSetups) {
      const lines = setupLines(s);
      t.push(...lines, `  On the site: ${setupUrl(s)}`, "");
      h.push(`<li style="margin:0 0 12px">${lines.map(esc).join("<br>")}<br><span style="font-size:14px"><a href="${esc(setupUrl(s))}">On the site</a></span></li>`);
    }
    h.push("</ul>");
    if (setupsMore) { t.push(setupsMore, ""); h.push(`<p>${esc(setupsMore)}</p>`); }
  }
  if (shown.length) {
    t.push("From the pages you follow", "-------------------------", "");
    h.push(h2("From the pages you follow"), `<ul style="padding-left:18px;margin:0">`);
    for (const it of shown) {
      t.push(it.sentence, `  On the site: ${it.siteUrl}`);
      if (it.sourceUrl) t.push(`  Original filing: ${it.sourceUrl}`);
      t.push("");
      const links = [`<a href="${esc(it.siteUrl)}">On the site</a>`];
      if (it.sourceUrl && /^https?:\/\//i.test(it.sourceUrl)) links.push(`<a href="${esc(it.sourceUrl)}">Original filing</a>`);
      h.push(`<li style="margin:0 0 12px">${esc(it.sentence)}<br><span style="font-size:14px">${links.join(" · ")}</span></li>`);
    }
    h.push("</ul>");
    if (itemsMore) { t.push(itemsMore, ""); h.push(`<p>${esc(itemsMore)}</p>`); }
  }
  if (screens.length) {
    const title = "New matches for your saved screens";
    t.push(title, "-".repeat(title.length), "");
    h.push(h2(title));
    for (const s of screens) {
      const url = `${site}/screener/${s.screen}`, rest = s.total - s.rows.length;
      const restText = rest > 0 ? `${whole(rest)} more ${plural(rest, "new match", "new matches")} on the screen's page.` : "";
      t.push(`Screen: ${s.name}`, `  Open the screen: ${url}`, "");
      h.push(`<h3 style="font-size:15px;margin:16px 0 6px">${esc(s.name)}</h3>`, `<p style="font-size:14px;margin:0 0 6px"><a href="${esc(url)}">Open the screen</a></p>`, `<ul style="padding-left:18px;margin:0">`);
      for (const x of s.rows) {
        const page = `${site}${x.href.startsWith("/") ? x.href : "/screener/"}`;
        t.push(screenLine(x), `  On the site: ${page}`, "");
        h.push(`<li style="margin:0 0 10px">${esc(screenLine(x))}<br><span style="font-size:14px"><a href="${esc(page)}">On the site</a></span></li>`);
      }
      h.push("</ul>");
      if (restText) { t.push(restText, ""); h.push(`<p>${esc(restText)}</p>`); }
    }
    if (morning) { t.push(`Screen emails are switched on and off here: ${screenSettings}`, ""); h.push(`<p style="font-size:14px"><a href="${esc(screenSettings)}">Screen email settings</a></p>`); }
  }
  const small = (x: string) => `<p style="font-size:13px;color:#444">${x}</p>`;
  t.push("--", why, `Email settings: ${settings}`, `Unsubscribe with one click: ${unsub}`);
  if (postal) t.push(`Spot the Money, ${postal}`);
  t.push(DISCLAIMER);
  h.push(`<hr style="border:0;border-top:1px solid #ccc;margin:24px 0">`,
    small(`${esc(why)} <a href="${esc(settings)}">Email settings</a> or <a href="${esc(unsub)}">unsubscribe with one click</a>.`),
    ...(postal ? [small(`Spot the Money, ${esc(postal)}`)] : []), small(esc(DISCLAIMER)), "</body></html>");
  return { subject, text: t.join("\n") + "\n", html: h.join("\n"), itemCount: setups.length + items.length + matched };
}
