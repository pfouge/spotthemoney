// Accounts on static pages (2026-10-10, item 4): the header's Watchlist link and badge, and every
// Follow button. Pages stay static; this script asks the Worker who the visitor is only when the
// readable `stm_signed_in` cookie says they signed in, so anonymous visitors cost nothing.
//
// Signed out + Follow: the intent is kept in sessionStorage (this tab only), the visitor signs in
// on WorkOS's page, comes back to the same page, and the follow happens then.

import { h } from "./dom";
import { ACCOUNTS_ENABLED, SIGNED_IN, type Kind } from "../lib/account";

export interface Me {
  signedIn: boolean; available: boolean; email?: string | null; new_count?: number;
  lists?: { id: string; name: string; is_default: boolean; is_public: boolean; share_slug: string | null; items: { kind: Kind; key: string; label: string | null }[] }[];
}

const INTENT = "stm_follow_intent";
const signedInHint = (): boolean => document.cookie.split(";").some((c) => c.trim() === `${SIGNED_IN}=1`);

// One /api/me request at a time per page. Two at once (the header script and the watchlist
// page both asking on load) could both refresh an expired session with the same single-use
// refresh token; see getSession() in src/lib/server/session.ts. `force` re-asks only once the
// request in flight, if any, has finished.
let mePromise: Promise<Me> | null = null;
let meInFlight = false;
export function loadMe(force = false): Promise<Me> {
  if (!ACCOUNTS_ENABLED) return Promise.resolve({ signedIn: false, available: false });
  if (mePromise && (!force || meInFlight)) return mePromise;
  meInFlight = true;
  mePromise = (signedInHint()
    ? fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : { signedIn: false, available: true }))
        .catch(() => ({ signedIn: false, available: true }))
    : Promise.resolve({ signedIn: false, available: true })
  ).finally(() => { meInFlight = false; }) as Promise<Me>;
  return mePromise;
}

export async function api<T = unknown>(action: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/${action}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}

export const signInUrl = (returnTo = location.pathname + location.search + location.hash): string =>
  `/auth/login?return=${encodeURIComponent(returnTo)}`;

export function toast(text: string): void {
  let el = document.getElementById("acctToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "acctToast"; el.className = "acct-toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add("on");
  window.clearTimeout(Number(el.dataset.t ?? 0));
  el.dataset.t = String(window.setTimeout(() => el!.classList.remove("on"), 3500));
}

function followed(me: Me, kind: string, key: string): boolean {
  return !!me.lists?.some((l) => l.items.some((i) => i.kind === kind && i.key === key));
}

function paintHeader(me: Me): void {
  const btn = document.getElementById("acctBtn");
  if (!btn) return;
  document.documentElement.classList.toggle("signed-in", me.signedIn);
  btn.hidden = !me.available;   // shown only once accounts are switched on
  const n = me.signedIn ? me.new_count ?? 0 : 0;
  for (const badge of document.querySelectorAll<HTMLElement>("#siteHeader .acct-badge")) { badge.hidden = n === 0; badge.textContent = n > 99 ? "99+" : String(n); }
  const mail = document.querySelector<HTMLElement>("[data-acct-email]");
  if (mail) { mail.hidden = !me.email; mail.textContent = me.email ?? ""; }
  btn.setAttribute("aria-label", me.signedIn ? (n ? `Watchlist, ${n} new` : "Watchlist") : "Watchlist (sign in)");
}

function paintFollow(me: Me): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-follow]")) {
    if (!me.available) { b.hidden = true; continue; }
    const on = me.signedIn && followed(me, b.dataset.kind!, b.dataset.key!);
    b.hidden = false;
    b.setAttribute("aria-pressed", String(on));
    b.classList.toggle("on", on);
    const t = b.querySelector("[data-follow-text]");
    if (t) t.textContent = on ? "Following" : "Follow";
    b.title = on ? "Remove from your watchlist" : "Add to your watchlist";
  }
}

async function setFollow(b: HTMLButtonElement, on: boolean): Promise<void> {
  b.disabled = true;
  try {
    const me = await api<Me>("follow", { kind: b.dataset.kind, key: b.dataset.key, label: b.dataset.label, on });
    mePromise = Promise.resolve({ ...me, signedIn: true, available: true });
    paintFollow({ ...me, signedIn: true, available: true });
    paintHeader({ ...me, signedIn: true, available: true });
    toast(on ? `Following ${b.dataset.label}. New trades will show on your watchlist.` : `Stopped following ${b.dataset.label}.`);
  } catch (e) {
    toast((e as Error).message);
  } finally { b.disabled = false; }
}

/**
 * The dialog that says what the free account is for before leaving for the sign-in page. Used by
 * Follow and by "Sign in to save screens". `keep` runs when the visitor chooses to go.
 */
export function signInDialog(heading: string, text: string, back: HTMLElement, keep: () => void = () => {}): void {
  const go = (signup: boolean) => `${signInUrl()}${signup ? "&signup=1" : ""}`;
  const d = document.createElement("dialog");
  if (typeof d.showModal !== "function") { keep(); location.href = signInUrl(); return; }
  d.className = "follow-dlg"; d.setAttribute("aria-labelledby", "followDlgH");
  const link = (href: string, label: string, cls = "") => { const a = h("a", { href, class: cls || undefined }, label); a.addEventListener("click", keep); return a; };
  const no = h("button", { type: "button" }, "Not now"); no.addEventListener("click", () => d.close());
  d.append(
    h("h2", { id: "followDlgH" }, heading),
    h("p", {}, text),
    h("div", { class: "fd-act" }, link(go(true), "Create a free account", "fd-main"), link(go(false), "Sign in"), no),
  );
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => { d.remove(); back.focus(); });
  document.body.appendChild(d);
  d.showModal();
}

/** Signed out + Follow: keep the intent, then explain. */
function explainFollow(b: HTMLButtonElement): void {
  const keep = () => { try { sessionStorage.setItem(INTENT, JSON.stringify({ kind: b.dataset.kind, key: b.dataset.key, path: location.pathname })); } catch { /* still signs in */ } };
  signInDialog(`Follow ${b.dataset.label ?? "this page"}`, "Following saves this page to your watchlist and marks new trades there when they are filed. It needs a free account, so the list is there the next time you visit: enter your email and the code we send you. No password and no card.", b, keep);
}

async function init(): Promise<void> {
  // Header links come back to the page they were clicked on.
  for (const el of document.querySelectorAll<HTMLAnchorElement>("a[data-signin]")) el.addEventListener("click", () => { el.href = `${signInUrl()}${el.classList.contains("hdr-up") ? "&signup=1" : ""}`; });
  const me = await loadMe();
  paintHeader(me);
  paintFollow(me);
  document.addEventListener("click", async (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-follow]");
    if (!b) return;
    const now = await loadMe();
    if (!now.signedIn) {
      explainFollow(b);
      return;
    }
    await setFollow(b, b.getAttribute("aria-pressed") !== "true");
  });
  // Back from signing in with a Follow pending on this page: do it now.
  let intent: { kind?: string; key?: string; path?: string } | null = null;
  try { intent = JSON.parse(sessionStorage.getItem(INTENT) ?? "null"); sessionStorage.removeItem(INTENT); } catch { intent = null; }
  if (intent && me.signedIn && intent.path === location.pathname) {
    const b = [...document.querySelectorAll<HTMLButtonElement>("[data-follow]")].find((x) => x.dataset.kind === intent!.kind && x.dataset.key === intent!.key);
    if (b && b.getAttribute("aria-pressed") !== "true") await setFollow(b, true);
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void init());
else void init();
