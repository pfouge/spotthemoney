// The browser half of /employer-gifts/. Progressive: the page already holds the default view (companies
// on this site, newest cycle) and the detail of its top three groups; this loads the packed data file
// once, then switches pool and cycle, sorts the table, draws the chart and shows the group named in
// the address (#co=KEY&pool=all&cycle=2024), with the same helpers the build uses. Text always goes in as
// text nodes (scripts/dom.ts): employer names are what donors typed. Nothing is sent and nothing is stored.
import { h } from "./dom";
import { rankBarsSvg, usd } from "../lib/viz";
import {
  CHART_ROWS, TABLE_ROWS, chartRowsFor, defaultPool, findGroup, groupHref, groupSentence, isViewHash, parseHash, shareText, toHash,
  type DataFile, type PackedCycle, type PackedGroup, type View,
} from "../lib/employergifts-view";
import { usdFull } from "../lib/outsidespending";

const CHAMBER: Record<string, string> = { h: "House", s: "Senate" };
type SortKey = "label" | "total" | "contributions" | "members" | "dem" | "rep";
const SORT_ORDER: SortKey[] = ["label", "total", "contributions", "members", "dem", "rep"];

async function run(root: HTMLElement): Promise<void> {
  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-eg="${name}"]`);
  const tbody = q<HTMLTableSectionElement>("rows"), detail = q("detail"), count = q("count"), note = q("detailnote");
  const poolSel = root.querySelector<HTMLSelectElement>('[data-eg-ctl="pool"]'), cycleSel = root.querySelector<HTMLSelectElement>('[data-eg-ctl="cycle"]');
  const body = root.querySelector<HTMLElement>("[data-eg-chart] .viz-body"), sum = root.querySelector<HTMLElement>("[data-eg-chart] .viz-sum");
  if (!tbody || !detail) return;
  let data: DataFile;
  try {
    const res = await fetch(root.dataset.src ?? "");
    if (!res.ok) throw new Error(String(res.status));
    data = (await res.json()) as DataFile;
  } catch {
    root.dataset.ready = "failed";
    if (count) count.textContent = `${count.textContent ?? ""} The switches could not be loaded; reload the page to try again.`;
    return;
  }
  const first = data.cycles[0] ?? data.defaultCycle;
  let sort: { key: SortKey; dir: "asc" | "desc" } = { key: "total", dir: "desc" };
  let view: View = { pool: "site", cycle: null, co: null };

  const cycleOf = (v: View): number => v.cycle ?? data.defaultCycle ?? first;
  const cyc = (v: View): PackedCycle | null => data.data[String(cycleOf(v))] ?? null;
  const val = (g: PackedGroup, k: SortKey): number | string => (k === "label" ? g.label.toLowerCase() : k === "total" ? g.total : k === "contributions" ? g.contributions : k === "members" ? g.members : k === "dem" ? (g.total ? g.dem / g.total : 0) : (g.total ? g.rep / g.total : 0));
  const sorted = (l: PackedGroup[]): PackedGroup[] => {
    const out = [...l].sort((a, b) => { const x = val(a, sort.key), y = val(b, sort.key); const c = typeof x === "string" ? (x < (y as string) ? -1 : x > (y as string) ? 1 : 0) : (x as number) - (y as number); return c || (a.key < b.key ? -1 : 1); });
    return sort.dir === "desc" ? out.reverse() : out;
  };
  const text = (el: Element | null, s: string) => { if (el) el.textContent = s; };

  function memberTable(g: PackedGroup): HTMLElement {
    const heads = ["Member", "Party", "Chamber", "State", "Amount", "Contributions", "Through"];
    return h("div", { class: "tablewrap eg-scroll" }, h("table", { class: "data" },
      h("thead", {}, h("tr", {}, ...heads.map((t) => h("th", { class: t === "Amount" || t === "Contributions" ? "num" : "" }, t)))),
      h("tbody", {}, ...g.rows.map((m) => h("tr", {},
        h("td", { class: "wrap" }, m[1] ? h("a", { href: m[1] }, m[0]) : m[0]),
        h("td", {}, m[2]), h("td", {}, CHAMBER[m[3]] ?? "—"), h("td", {}, m[4] || "—"),
        h("td", { class: "num strong" }, usdFull(m[5])), h("td", { class: "num" }, m[6].toLocaleString("en-US")), h("td", { class: "wrap" }, m[7]))))));
  }
  function detailEl(g: PackedGroup, cycle: number): HTMLElement {
    return h("section", { class: "eg-detail", "data-co": g.key, "aria-label": `Members credited with ${g.label}` },
      h("h3", {}, g.label), h("p", {}, groupSentence(g, cycle)),
      g.company ? h("p", {}, "Company page: ", h("a", { href: g.company.path }, g.company.name)) : null, memberTable(g));
  }

  function render(): void {
    const c = cyc(view);
    if (!c) return;
    const cycle = cycleOf(view);
    const list = c[view.pool];
    const st = c.stats[view.pool];
    text(q("cycle"), String(cycle));
    text(q("groups"), st.groups.toLocaleString("en-US"));
    text(q("total"), usdFull(st.total));
    text(q("contributions"), st.contributions.toLocaleString("en-US"));
    text(q("members"), st.members.toLocaleString("en-US"));
    text(count, `${Math.min(TABLE_ROWS, list.length).toLocaleString("en-US")} of ${st.groups.toLocaleString("en-US")} groups, largest first. ${view.pool === "site" ? "Only groups matched to a company page on this site." : "Every employer a donor wrote, matched ones linked."}`);
    if (body) body.innerHTML = rankBarsSvg(chartRowsFor(list, usd, view.pool), `Itemized contributions to members of Congress by donors' employer, top ${Math.min(CHART_ROWS, list.length)} groups, ${cycle} cycle`, 640);
    if (sum) text(sum, list[0] ? `${list[0].label} is first at ${usdFull(list[0].total)}, with ${usdFull(list[0].dem)} to Democrats and ${usdFull(list[0].rep)} to Republicans.` : "");
    tbody!.replaceChildren(...sorted(list).map((g) => h("tr", { "data-key": g.key },
      h("td", { class: "wrap" }, h("a", { href: groupHref(g.key, view.pool) }, g.label)),
      h("td", { class: "num strong" }, usdFull(g.total)), h("td", { class: "num" }, g.contributions.toLocaleString("en-US")), h("td", { class: "num" }, g.members.toLocaleString("en-US")),
      h("td", { class: "num" }, shareText(g.dem, g.total)), h("td", { class: "num" }, shareText(g.rep, g.total)),
      h("td", {}, g.company ? h("a", { href: g.company.path }, g.company.name) : "—"))));
    const chosen = view.co ? findGroup(c, view.co) : null;
    const shown = chosen ?? list[0] ?? null;
    detail!.replaceChildren(...(shown ? [detailEl(shown, cycle)] : []));
    text(note, chosen ? "The members credited with the group you selected, largest first." : view.co ? "That group is not in the top lists for this pool and cycle; the largest group is shown instead." : "The members credited with the largest group, largest first. Select any group above to see its members.");
    if (poolSel) poolSel.value = view.pool;
    if (cycleSel) cycleSel.value = String(cycle);
    heads.forEach((th, i) => {
      const k = SORT_ORDER[i];
      th.setAttribute("aria-sort", sort.key === k ? (sort.dir === "asc" ? "ascending" : "descending") : "none");
      const arr = th.querySelector(".arr");
      if (arr) arr.textContent = sort.key === k ? (sort.dir === "asc" ? "▲" : "▼") : "↕";
    });
  }

  // Sortable columns: the header's text becomes a button.
  const heads = Array.from(root.querySelectorAll<HTMLTableCellElement>("table[data-eg-table] thead th")).slice(0, SORT_ORDER.length);
  heads.forEach((th, i) => {
    const label = th.textContent ?? "";
    const btn = h("button", { type: "button", class: "sort", "aria-label": `Sort by ${label.toLowerCase()}` }, label, h("span", { class: "arr", "aria-hidden": "true" }, "↕"));
    th.replaceChildren(btn);
    btn.addEventListener("click", () => {
      const k = SORT_ORDER[i];
      sort = sort.key === k ? { key: k, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "label" ? "asc" : "desc" };
      render();
    });
  });

  const write = (replace = false) => {
    const next = toHash(view, data.defaultCycle);
    if (next === location.hash || (!next && !location.hash)) return;
    const url = `${location.pathname}${location.search}${next}`;
    if (replace) history.replaceState(null, "", url); else history.pushState(null, "", url);
  };
  poolSel?.addEventListener("change", () => { view = { ...view, pool: poolSel.value === "all" ? "all" : "site", co: null }; write(); render(); });
  cycleSel?.addEventListener("change", () => { const c = Number(cycleSel.value); view = { ...view, cycle: data.cycles.includes(c) ? c : null, co: null }; write(); render(); });
  // A group link inside the page changes the address; the table and chart links are plain anchors with a #co hash.
  window.addEventListener("hashchange", () => {
    if (location.hash.length > 1 && !isViewHash(location.hash)) return;
    view = parseView();
    render();
    if (view.co) detail!.scrollIntoView({ block: "start" });
  });
  function parseView(): View {
    if (!isViewHash(location.hash)) {
      const c0 = data.data[String(data.defaultCycle)];
      return { pool: c0 ? defaultPool(c0) : "site", cycle: null, co: null };
    }
    const v = parseHash(location.hash, data.cycles);
    const hasPool = new URLSearchParams(location.hash.replace(/^#/, "")).has("pool");
    if (!hasPool) { const c0 = data.data[String(v.cycle ?? data.defaultCycle)]; if (c0) v.pool = defaultPool(c0); }
    return v;
  }
  view = parseView();
  root.dataset.ready = "1";
  render();
  if (view.co) detail!.scrollIntoView({ block: "start" });
}

const root = document.querySelector<HTMLElement>("[data-eg-root]");
if (root) void run(root as HTMLElement);
