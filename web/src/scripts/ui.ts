// Site chrome behaviour: theme switch, the phone menu, the header search, and "show more" on
// long answer blocks. No dependencies. Everything degrades: without this script the menu
// links are simply visible (html lacks the `js` class) and search does nothing.
import { badgeText, cellAt } from "../lib/logos-view";

function initTheme(): void {
  const root = document.documentElement, all = [...document.querySelectorAll<HTMLElement>("[data-theme-toggle]")];
  const paint = (): void => { for (const b of all) b.setAttribute("aria-checked", String(root.classList.contains("dark"))); };
  paint();
  for (const b of all) b.addEventListener("click", () => {
    const next = root.classList.contains("dark") ? "light" : "dark";
    root.classList.remove("dark", "light"); root.classList.add(next);
    document.getElementById("themeColor")?.setAttribute("content", next === "dark" ? "#0F1215" : "#FFFFFF");
    // Keep the browser's own surfaces (form controls, scrollbars, the canvas before CSS loads) on the chosen scheme.
    document.getElementById("colorScheme")?.setAttribute("content", next);
    try { localStorage.setItem("theme", next); } catch { /* private mode */ }
    paint();
    window.dispatchEvent(new CustomEvent("themechange", { detail: next }));
  });
}

// Every menu in the header is .navm > [data-menu-btn] + .navm-panel: the four sections, Settings and
// Account. One is open at a time. An outside click, Escape (focus goes back to the button) and focus
// leaving the menu close it. Under 960px the sections sit in #siteMenu, which #menuBtn opens; it
// counts as a menu too, so opening Account closes it. Nothing opens on hover.
function initMenus(): void {
  const header = document.getElementById("siteHeader"), sheet = document.getElementById("siteMenu"), sheetBtn = document.getElementById("menuBtn");
  if (!header || !sheet) return;
  const menus = [...header.querySelectorAll<HTMLElement>(".navm")];
  const btnOf = (m: HTMLElement) => m.querySelector<HTMLButtonElement>("[data-menu-btn]")!;
  const set = (m: HTMLElement, open: boolean): void => { m.classList.toggle("open", open); btnOf(m).setAttribute("aria-expanded", String(open)); };
  const setSheet = (open: boolean): void => { sheet.classList.toggle("open", open); sheetBtn?.setAttribute("aria-expanded", String(open)); };
  const closeMenus = (except?: HTMLElement): void => { for (const m of menus) if (m !== except && m.classList.contains("open")) set(m, false); };
  const folded = (): boolean => !!sheetBtn && getComputedStyle(sheetBtn).display !== "none";
  for (const m of menus) {
    btnOf(m).addEventListener("click", () => {
      const open = !m.classList.contains("open");
      closeMenus(m);
      if (!sheet.contains(m)) setSheet(false);
      set(m, open);
    });
    m.addEventListener("focusout", (e) => {
      const to = (e as FocusEvent).relatedTarget as Node | null;
      if (to && !m.contains(to) && !(folded() && sheet.contains(m))) set(m, false);
    });
  }
  sheetBtn?.addEventListener("click", () => { const open = !sheet.classList.contains("open"); closeMenus(); setSheet(open); });
  document.addEventListener("click", (e) => {
    const t = e.target as Node;
    if (sheet.contains(t) || sheetBtn?.contains(t)) { if (!(t as Element).closest?.(".navm")) closeMenus(); return; }
    setSheet(false);
    if (!menus.some((m) => m.contains(t))) closeMenus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const m = menus.find((x) => x.classList.contains("open"));
    if (m) { const back = m.contains(document.activeElement); set(m, false); if (back) btnOf(m).focus(); return; }
    if (sheet.classList.contains("open")) { setSheet(false); sheetBtn?.focus(); }
  });
}

type Row = [kind: string, title: string, sub: string, url: string, weight: number, logo?: string];

function initSearch(): void {
  const dlg = document.getElementById("searchDlg") as HTMLDialogElement | null;
  const input = document.getElementById("searchInput") as HTMLInputElement | null;
  const list = document.getElementById("searchResults");
  if (!dlg || !input || !list || typeof dlg.showModal !== "function") return;
  let rows: Row[] | null = null, loading: Promise<void> | null = null, active = 0, shown: Row[] = [];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const load = (): Promise<void> => (loading ??= fetch("/data/search.json").then((r) => r.json()).then((d: Row[]) => { rows = d; }).catch(() => { rows = []; }));
  // rank: exact ticker, then title starts with the query, then a word starts with it, then anywhere.
  // A member of Congress is usually looked up by surname, so a word match counts as a title match there.
  const score = (r: Row, q: string): number => {
    const t = r[1].toLowerCase(), s = r[2].toLowerCase();
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (t.split(/[\s,.-]+/).some((w) => w.startsWith(q))) return r[0] === "Congress" ? 1 : 2;
    if (s.startsWith(q) || s.split(/[\s,.-]+/).some((w) => w.startsWith(q))) return 3;
    if (t.includes(q) || s.includes(q)) return 4;
    return -1;
  };
  // The company's small logo, or its letter, before a ticker or company row (the markup of CompanyLogo.astro).
  const avatar = (r: Row): string => {
    if (r[0] !== "Ticker" && r[0] !== "Company") return "";
    const m = /^(\d+):(\d+):([0-9a-f]+)$/.exec(r[5] ?? "");
    if (!m) return `<span class="co-logo co-logo-sm" data-logo="badge" data-mark="${esc(badgeText(r[0] === "Ticker" ? r[1] : r[2] || r[1], "sm"))}" aria-hidden="true"></span>`;
    const at = cellAt(Number(m[2]));
    return `<span class="co-logo co-logo-sm" data-logo="picture" aria-hidden="true"><i><img src="/logos/sheet-${m[1]}-${m[3]}.webp" width="200" height="200" alt="" loading="lazy" decoding="async" style="--x:${at.x};--y:${at.y}"></i></span>`;
  };
  const render = (): void => {
    const q = input.value.trim().toLowerCase();
    if (!rows) { list.innerHTML = `<p class="search-note">Loading…</p>`; return; }
    shown = q === ""
      ? [...rows].filter((r) => r[0] !== "Page").sort((a, b) => b[4] - a[4]).slice(0, 8)
      : rows.map((r) => [score(r, q), r] as const).filter((x) => x[0] >= 0).sort((a, b) => a[0] - b[0] || Number(b[1][0] === "Congress") - Number(a[1][0] === "Congress") || b[1][4] - a[1][4]).slice(0, 12).map((x) => x[1]);
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.innerHTML = shown.length === 0
      ? `<p class="search-note">Nothing on record matches “${esc(input.value.trim())}”.</p>`
      : (q === "" ? `<p class="search-note">Most active on record</p>` : "") + shown.map((r, i) =>
          `<a class="search-row${i === active ? " on" : ""}" href="${esc(r[3])}" role="option" aria-selected="${i === active}">${avatar(r)}<span class="tk">${esc(r[0] === "Ticker" ? r[1] : r[0])}</span><span class="nm"><b>${esc(r[0] === "Ticker" ? r[2] || "Stock" : r[1])}</b>${r[0] !== "Ticker" && r[2] ? `<small>${esc(r[2])}</small>` : ""}</span></a>`).join("");
  };
  const open = (): void => { if (dlg.open) return; dlg.showModal(); input.value = ""; active = 0; render(); void load().then(render); input.focus(); };
  document.querySelectorAll("[data-search-open]").forEach((b) => b.addEventListener("click", open));
  document.getElementById("searchClose")?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  input.addEventListener("input", () => { active = 0; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { active = Math.min(shown.length - 1, active + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter") { const r = shown[active]; if (r) location.href = r[3]; e.preventDefault(); }
    else if (e.key === "Escape") { dlg.close(); e.preventDefault(); } // a search field would otherwise just clear itself first
  });
  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null, typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); open(); }
  });
}

// Long answer blocks are clamped on phones (global.css); offer the rest on request.
function initAnswerMore(): void {
  document.querySelectorAll<HTMLElement>(".answer-text").forEach((p) => {
    if (p.scrollHeight <= p.clientHeight + 4) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "answer-more"; b.textContent = "Show more";
    b.addEventListener("click", () => { const open = p.classList.toggle("open"); b.textContent = open ? "Show less" : "Show more"; });
    p.after(b);
  });
}

initTheme();
initMenus();
initSearch();
initAnswerMore();

// Sideways-scrolling strips (figure rows, chips, wide charts on phones) must be reachable from
// the keyboard: a region that overflows and holds nothing focusable becomes a Tab stop itself,
// so arrow keys can scroll it. Re-checked on resize and when a strip's content changes.
const SCROLLERS = ".datastrip, .summary, .viz-body, .feeds, .tablewrap, .hm-bar, .strip-compact";
function markScrollers(): void {
  for (const el of document.querySelectorAll<HTMLElement>(SCROLLERS)) {
    const overflows = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    const hasStop = !!el.querySelector("a[href], button, select, input, [tabindex]:not([tabindex='-1'])");
    if (overflows && !hasStop) { el.tabIndex = 0; el.dataset.scrollStop = "1"; }
    else if (el.dataset.scrollStop) { el.removeAttribute("tabindex"); delete el.dataset.scrollStop; }
  }
}
markScrollers();
addEventListener("load", markScrollers);
let scrollerTimer = 0;
addEventListener("resize", () => { clearTimeout(scrollerTimer); scrollerTimer = window.setTimeout(markScrollers, 150); });
if ("MutationObserver" in window) {
  const mo = new MutationObserver(() => { clearTimeout(scrollerTimer); scrollerTimer = window.setTimeout(markScrollers, 150); });
  for (const el of document.querySelectorAll(".summary, .hm-bar")) mo.observe(el, { childList: true });
}

// Redesign: a link or address that points inside a closed disclosure, a previewed table or a hidden group tab opens it
// and lands on it (one implementation for all three: reveal.ts, which also runs the entity pages' group tabs).
import "./reveal";

// The contents list sits open beside the text on a wide screen and folds on a phone.
const tocMq = window.matchMedia("(min-width: 1024px)");
const syncToc = (): void => {
  document.querySelectorAll<HTMLDetailsElement>("details[data-toc]").forEach((d) => { d.open = tocMq.matches; });
};
syncToc();
tocMq.addEventListener("change", syncToc);

// Panel caveats (components/Panel.astro): one line, with "more" when the text is longer. Without JavaScript the
// whole note shows (the clamp in rd-kit.css only applies under html.js).
function initPanelNotes(): void {
  for (const note of document.querySelectorAll<HTMLElement>(".pn-note-wrap > .pn-note")) {
    if (note.scrollHeight <= note.clientHeight + 1 && note.scrollWidth <= note.clientWidth + 1) continue;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "pn-note-more";
    btn.setAttribute("aria-expanded", "false");
    if (!note.id) note.id = `pn-note-${Math.random().toString(36).slice(2, 8)}`;
    btn.setAttribute("aria-controls", note.id);
    btn.textContent = "more";
    btn.addEventListener("click", () => {
      const open = !note.hasAttribute("data-open");
      if (open) note.setAttribute("data-open", ""); else note.removeAttribute("data-open");
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "less" : "more";
    });
    note.after(btn);
  }
}
initPanelNotes();

// Footer link groups (BaseLayout): on a phone each group's list is folded under a chevron button beside its heading;
// from 640px the lists are open and the buttons are hidden. Without JavaScript every list is open.
const footMq = window.matchMedia("(max-width: 639px)");
const footGroups = [...document.querySelectorAll<HTMLElement>("footer.site .foot-cols > nav")].map((nav, i) => {
  const head = nav.querySelector<HTMLElement>(".foot-h"), list = nav.querySelector<HTMLUListElement>("ul");
  if (!head || !list) return null;
  if (!list.id) list.id = `foot-list-${i}`;
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "foot-tog";
  btn.setAttribute("aria-controls", list.id);
  btn.setAttribute("aria-label", `${(head.textContent ?? "").trim()}: show or hide the links`);
  head.appendChild(btn);
  const set = (open: boolean): void => { list.hidden = !open; btn.setAttribute("aria-expanded", String(open)); nav.classList.toggle("open", open); };
  btn.addEventListener("click", () => set(Boolean(list.hidden)));
  return set;
}).filter((f): f is (open: boolean) => void => !!f);
const syncFoot = (): void => { for (const set of footGroups) set(!footMq.matches); };
syncFoot();
footMq.addEventListener("change", syncFoot);
