// Home-page feed: tabs, presets, search, sort, "Show more" and the URL hash. The rules and the
// selection live in lib/notable.ts (shared with the build, which writes the default view into the
// HTML). All text goes in as text nodes (scripts/dom.ts): names and labels come from filings.
import { h, type Kids } from "./dom";
import { sentence, alsoTraded, clusterFacts, effectiveSort, hasStrongSort, listsClusterBuys, smallCount, smallLine, longDate, FEED_PAGE, PREVIEW_ROWS, PREVIEW_ROWS_PHONE, REASON_LABEL, countLine, capLine, emptyLine, stateFromHash, hashWithState, resolveView, type Entry, type FeedItem, type FeedCluster, type FeedState, type NotableData, type Preset, type SortKey, type Win } from "../lib/notable";


const cell = (cls: string, ...kids: Kids) => h("div", { class: `nf-c ${cls}` }, ...kids);
const sub = (t: string) => h("span", { class: "nf-sub" }, t);
const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function expander(label: string): HTMLElement {
  const b = h("button", { type: "button", class: "nf-exp", "aria-expanded": "false", "aria-label": label });
  b.innerHTML = CHEVRON; // a fixed icon, no data in it
  return b;
}

const day = (e: Entry) => cell("nf-date", h("time", { datetime: e.d }, longDate(e.d)));
/** "4 insiders bought $10.5M of JUSH": the words come from lib/notable.ts, as in the built page. */
const say = (e: Entry) => {
  const facts = e.k === "c" ? clusterFacts(e) : "";
  return h("p", { class: "nf-c nf-say" }, ...sentence(e).map((p) => (p.href ? h("a", { href: p.href, class: p.cls }, p.t) : p.cls ? h("span", { class: p.cls }, p.t) : p.t)), ...(facts ? [h("span", { class: "nf-facts" }, facts)] : []));
};

function itemEl(e: FeedItem): HTMLElement {
  return h("li", { class: "nf-item" }, day(e), say(e),
    cell("nf-tags", ...e.tg.map((t) => h("span", { class: "nf-tag" }, REASON_LABEL[t]))),
    expander(`Details: ${e.tk}, ${e.n}`),
    h("div", { class: "nf-detail", hidden: true },
      sub(`Traded ${longDate(e.t)}`), ...(e.vs ? [sub(e.vs)] : []),
      ...(e.ch && e.ch !== "—" ? [sub(`${e.ch} of holding`)] : []),
      ...(e.u ? [h("a", { class: "nf-src", href: e.u, rel: "noopener nofollow", target: "_blank" }, `${e.ul} ↗`)] : [])),
  );
}

function clusterEl(e: FeedCluster): HTMLElement {
  const names: Kids = [];
  e.who.forEach((w, i) => { if (i) names.push(", "); names.push(w.p ? h("a", { href: w.p }, w.n) : w.n); });
  const also = alsoTraded(e);
  return h("li", { class: "nf-item nf-cluster" }, day(e), say(e),
    cell("nf-tags", h("span", { class: "nf-tag" }, e.b ? REASON_LABEL.cluster : REASON_LABEL["cluster-sell"])),
    expander(`Details: ${e.tk}, ${e.n} insiders`),
    h("div", { class: "nf-detail", hidden: true },
      sub(`Traded ${longDate(e.f)}${e.f !== e.l ? ` to ${longDate(e.l)}` : ""}`),
      h("span", { class: "nf-sub nf-names" }, ...names),
      sub(`${e.ids.length} ${e.b ? "purchases" : "sales"}`), ...(also ? [sub(also)] : [])),
  );
}

const writeState = (s: FeedState): void => {
  const str = hashWithState(location.hash, s);
  history.replaceState(null, "", str ? `#${str}` : location.pathname + location.search);
};

function init(root: HTMLElement): void {
  const allBtn = () => { const b = h("button", { type: "button", class: "btn nf-all", "data-nf-all": true }, "Show all notable trades"); b.addEventListener("click", () => set({ preset: "all" })); return b; };
  const src = root.dataset.src!;
  const list = () => root.querySelector<HTMLUListElement>("[data-nf-list]");
  const count = root.querySelector<HTMLElement>("[data-nf-count]")!;
  const capEl = root.querySelector<HTMLElement>("[data-nf-cap]");
  const emptyEl = root.querySelector<HTMLElement>("[data-nf-empty]")!;
  const more = root.querySelector<HTMLButtonElement>("[data-nf-more]")!;
  const input = root.querySelector<HTMLInputElement>("[data-nq]")!;
  const sortSel = root.querySelector<HTMLSelectElement>("[data-ns]")!;
  const orderEl = root.querySelector<HTMLElement>("[data-nf-order]");
  const smallRow = root.querySelector<HTMLElement>("[data-nf-smallrow]");
  const smallBox = root.querySelector<HTMLInputElement>("[data-nf-small]");
  const hiddenEl = root.querySelector<HTMLElement>("[data-nf-hidden]");
  let data: NotableData | null = null;
  let state = stateFromHash(location.hash);
  let visible = FEED_PAGE;
  let preview = true; // only the first rows show until the first "Show more"
  const previewRows = () => (matchMedia("(max-width: 640px)").matches ? PREVIEW_ROWS_PHONE : PREVIEW_ROWS);

  let shownWin: Win = state.win;
  const paintControls = () => {
    root.querySelectorAll<HTMLButtonElement>("[data-nw]").forEach((b) => { const on = Number(b.dataset.nw) === shownWin; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    root.querySelectorAll<HTMLButtonElement>("[data-np]").forEach((b) => { const on = b.dataset.np === state.preset; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    if (document.activeElement !== input) input.value = state.q;
    const strongOpt = sortSel.querySelector<HTMLOptionElement>('option[value="strong"]');
    if (strongOpt) strongOpt.hidden = strongOpt.disabled = !hasStrongSort(state.preset);
    sortSel.value = effectiveSort(state);
    if (orderEl) orderEl.hidden = effectiveSort(state) !== "strong";
    if (smallRow) smallRow.hidden = !listsClusterBuys(state.preset);
    if (smallBox) smallBox.checked = state.small;
  };

  const render = () => {
    paintControls();
    if (!data) return;
    const view = resolveView(data, state);
    const all = view.entries;
    shownWin = view.win; paintControls();
    const shown = all.slice(0, visible);
    let ul = list();
    if (!ul) { ul = h("ul", { class: "nf-list", "data-nf-list": true }); count.after(ul); }
    ul.toggleAttribute("data-preview", preview);
    ul.replaceChildren(...shown.map((e: Entry) => (e.k === "c" ? clusterEl(e) : itemEl(e))));
    ul.hidden = all.length === 0;
    // with the switch on nothing is hidden, so there is no count
    if (hiddenEl) hiddenEl.textContent = state.small ? "" : smallLine(smallCount(data, { ...state, win: view.win }));
    if (capEl) capEl.textContent = capLine(data, { ...state, win: view.win });
    count.textContent = all.length ? countLine(all.length, shown.length, { ...state, win: view.win }, data.newest, view.fellBack) : "";
    emptyEl.hidden = all.length > 0;
    emptyEl.replaceChildren(...(all.length ? [] : [emptyLine(state, view.offerAll), ...(view.offerAll ? [" ", allBtn()] : [])]));
    more.hidden = !(preview && all.length > previewRows()) && all.length <= shown.length;
  };

  const set = (patch: Partial<FeedState>) => { state = { ...state, ...patch }; visible = FEED_PAGE; preview = true; writeState(state); render(); };

  root.querySelectorAll<HTMLButtonElement>("[data-nw]").forEach((b) => b.addEventListener("click", () => set({ win: Number(b.dataset.nw) as Win })));
  root.querySelectorAll<HTMLButtonElement>("[data-np]").forEach((b) => b.addEventListener("click", () => set({ preset: b.dataset.np as Preset })));
  smallBox?.addEventListener("change", () => set({ small: smallBox.checked }));
  input.addEventListener("input", () => set({ q: input.value }));
  sortSel.addEventListener("change", () => set({ sort: sortSel.value as SortKey }));
  more.addEventListener("click", () => { if (preview) preview = false; else visible += FEED_PAGE; render(); });
  root.addEventListener("click", (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>(".nf-exp");
    if (!b) return;
    const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", String(open));
    b.closest("li")?.querySelector<HTMLElement>(".nf-detail")?.toggleAttribute("hidden", !open);
  });
  window.addEventListener("hashchange", () => { const s = stateFromHash(location.hash); if (JSON.stringify(s) !== JSON.stringify(state)) { state = s; visible = FEED_PAGE; preview = true; input.value = state.q; render(); } });

  paintControls();
  root.dataset.nf = "loading";
  fetch(src).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((d: NotableData) => {
    data = d; root.dataset.nf = "ready"; render();
  }).catch(() => { root.dataset.nf = "failed"; count.textContent = "The filters could not load. The list below is the default view from the last update."; });
}

document.querySelectorAll<HTMLElement>("[data-notable]").forEach(init);
