// The browser side of lib/track.ts: the one place the site sends GA4 events from. Loaded on
// every page by BaseLayout. Two delegated listeners cover links on any page (CSV files and links
// to original filings); the Share menu calls shareEvent(). signalClick and the weekly sign-up
// calls are here for features not built yet.
import { track, csvFile, filingSource, type TrackParams, type TrackEvent } from "../lib/track";

const env = () => ({
  gtag: (window as unknown as { gtag?: unknown }).gtag,
  webdriver: (() => { try { return navigator.webdriver === true; } catch { return false; } })(),
  dev: import.meta.env.DEV,
});
const send = (name: TrackEvent, params: TrackParams = {}): boolean => track(name, params, env());

/** The page's type (BaseLayout writes it on <html data-page-type>), as GA4's content_group. */
export const pageType = (): string => document.documentElement.dataset.pageType || "other";

export const signalClick = (ticker: string, rank: number): boolean => send("signal_click", { ticker, rank });
export const weeklySignupStart = (): boolean => send("weekly_signup_start");
export const weeklySignupDone = (): boolean => send("weekly_signup_done");
export const shareEvent = (method: string): boolean => send("share", { method, page_type: pageType() });

function onLink(e: MouseEvent): void {
  if (e.type === "auxclick" && e.button !== 1) return; // middle click opens a link too; a right click does not
  const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
  if (!a) return;
  const file = csvFile(a.getAttribute("href"), a.getAttribute("download"), location.href);
  if (file) { send("csv_download", { file }); return; }
  const source = filingSource(a.getAttribute("href"), location.href);
  if (source) send("filing_outbound", { source });
}

if (!(window as unknown as { __stmTrack?: boolean }).__stmTrack) {
  (window as unknown as { __stmTrack?: boolean }).__stmTrack = true;
  // Capture phase, so a handler that stops the click (or the screeners' synthetic click on a
  // temporary download link, which is appended to <body>) is still counted.
  document.addEventListener("click", onLink, true);
  document.addEventListener("auxclick", onLink, true);
}
