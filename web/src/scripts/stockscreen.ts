// Stock screener (pages/screener.astro, lib/stockscreen.ts). Progressive: the page already holds
// the first rows; this script loads the packed data file once, then filters, sorts and pages in the
// browser with the same functions the build and the unit tests use. Text always goes in as text
// nodes (scripts/dom.ts): names come from filings. Nothing is stored and nothing is sent anywhere.
import { h } from "./dom";
import {
  stockScreen, summaryLine, namesShown, memberTag, rangeText, roleText, stakeCell, dollars, shortDate, firstDir, isDefaultFilter, isViewHash, parseHash, toHash, viewCsv, viewCsvName,
  capLabel, priceLabel, volumeLabel, changeText, earningsDays,
  SS_DATA_PATH, SS_DEFAULT_VIEW, SS_DEFAULT_PER, SS_DEFAULT_WINDOW, SS_NO_FILTER, type StockData, type Facts, type SsView, type SsFilter, type SsSortKey,
} from "../lib/stockscreen";

const root = document.querySelector<HTMLElement>("[data-stockscreen]");
if (root) void start(root);

async function start(root: HTMLElement): Promise<void> {
  const ctl = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-ss="${name}"]`);
  const q = ctl<HTMLInputElement>("q"), tbody = ctl<HTMLTableSectionElement>("rows"), count = ctl<HTMLElement>("count"), empty = ctl<HTMLElement>("empty"),
    reset = ctl<HTMLButtonElement>("reset"), prev = ctl<HTMLButtonElement>("prev"), next = ctl<HTMLButtonElement>("next"),
    pageinfo = ctl<HTMLElement>("pageinfo"), pager = ctl<HTMLElement>("pager"), per = ctl<HTMLSelectElement>("per"),
    pins = ctl<HTMLElement>("pins"), download = ctl<HTMLButtonElement>("download");
  const heads = Array.from(root.querySelectorAll<HTMLTableCellElement>("th[data-sort]"));
  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>(".scr-controls select"));
  if (!tbody) return;

  let data: StockData;
  root.dataset.loading = "";
  try {
    const res = await fetch(root.dataset.src ?? SS_DATA_PATH);
    if (!res.ok) throw new Error(String(res.status));
    data = (await res.json()) as StockData;
  } catch {
    // The rows the page came with stay; say the filters are not available.
    delete root.dataset.loading;
    root.dataset.ready = "failed";
    if (count) count.textContent = `${count.textContent ?? ""} The filters could not be loaded; reload the page to try again.`;
    return;
  }
  delete root.dataset.loading;
  let view: SsView = { ...SS_DEFAULT_VIEW };
  const memberNames = new Map(data.members.map((m) => [(m.p ?? "").replace(/\/+$/, "").split("/").pop() ?? "", m.n] as [string, string]).filter(([s]) => s));

  const NUMERIC = new Set(["w", "n", "usd", "last", "pmin", "vmin", "earn"]);
  const readFilter = (): SsFilter => {
    const f: Record<string, unknown> = { ...SS_NO_FILTER, q: q?.value ?? "", member: view.f.member };
    for (const s of selects) { const k = s.dataset.ss!; f[k] = NUMERIC.has(k) ? Number(s.value) : s.value; }
    return f as unknown as SsFilter;
  };
  const writeControls = (v: SsView): void => {
    if (q) q.value = v.f.q;
    for (const s of selects) {
      const k = s.dataset.ss as keyof SsFilter, want = String(v.f[k]);
      s.value = Array.from(s.options).some((o) => o.value === want) ? want : String(SS_NO_FILTER[k]);
    }
    if (per) per.value = String(v.per);
  };

  const link = (p: { n: string; p: string }): Node | string => (p.p ? h("a", { href: p.p }, p.n) : p.n);
  const nameList = <T extends { n: string; p: string }>(list: T[], tag: (x: T) => string): HTMLElement => {
    const { shown, more } = namesShown(list);
    const kids: (Node | string)[] = [];
    shown.forEach((x, i) => { if (i > 0) kids.push(", "); kids.push(link(x)); const t = tag(x); if (t) kids.push(` (${t})`); });
    if (more > 0) kids.push(` and ${more.toLocaleString("en-US")} more`);
    return h("span", { class: "small" }, ...kids);
  };
  const sub = (text: string) => h("span", { class: "soft small ss-sub" }, text);
  const rowEl = (x: Facts): HTMLTableRowElement => h("tr", { "data-t": x.t },
    h("td", { class: "ss-stock" }, h("a", { class: "mono strong", href: x.href }, x.t), " ", h("span", { class: "soft small" }, x.company),
      x.cluster ? " " : null, x.cluster ? h("a", { class: "flag", href: "/methodology/#notable", title: "Three or more insiders bought within 30 days" }, "cluster buy") : null),
    h("td", { class: "ss-wrap" }, x.division?.name ?? "—"),
    h("td", { class: "ss-wrap" }, ...(x.buyers.length ? [h("span", { class: "strong" }, x.buyers.length.toLocaleString("en-US")), " ", nameList(x.buyers, () => "")] : ["—"])),
    h("td", { class: "num strong" }, dollars(x.bought)),
    h("td", {}, roleText(x) || "—"),
    h("td", { class: "num" }, stakeCell(x)),
    h("td", { class: "mono" }, shortDate(x.lastBuy)),
    h("td", {}, ...(x.sellers ? [`${x.sellers.toLocaleString("en-US")} · ${dollars(x.sold)} `, sub(`newest ${shortDate(x.lastSell)}`)] : ["—"])),
    h("td", { class: "ss-wrap" }, ...(x.cBuyers.length ? [h("span", { class: "strong" }, x.cBuyers.length.toLocaleString("en-US")), " ", nameList(x.cBuyers, memberTag), rangeText(x) ? sub(rangeText(x)) : ""] : ["—"])),
    h("td", {}, ...(x.cSellers.length ? [`${x.cSellers.length.toLocaleString("en-US")} `, sub(`newest ${shortDate(x.lastCs)}`)] : ["—"])),
    h("td", { class: "mono" }, shortDate(x.lastCb)),
    ...(data.prices ? [capLabel(x.px?.cap), priceLabel(x.px?.price), volumeLabel(x.px?.vol), changeText(x.px?.chg), earningsDays(x.px, data.built)].map((t) => h("td", { class: "num" }, t)) : []),
  );

  const render = (updateHash: boolean): void => {
    const res = stockScreen(data, view);
    view = { ...view, page: res.page };
    tbody.replaceChildren(...res.rows.map(rowEl));
    if (count) count.textContent = summaryLine(res, view.f.w);
    if (empty) empty.hidden = res.total > 0;
    if (pager) pager.hidden = res.total === 0;
    if (reset) reset.hidden = isDefaultFilter(view.f);
    if (pins) {
      const kids: HTMLElement[] = [];
      if (view.f.member) {
        const label = `Only stocks traded by ${memberNames.get(view.f.member) ?? view.f.member}`;
        const b = h("button", { type: "button", "aria-label": `Remove: ${label}` }, "Remove");
        b.addEventListener("click", () => { view = { ...view, f: { ...view.f, member: "" }, page: 1 }; render(true); });
        kids.push(h("span", { class: "pin" }, label, b));
      }
      pins.replaceChildren(...kids);
      pins.hidden = kids.length === 0;
    }
    if (download) download.disabled = res.total === 0;
    if (prev) prev.disabled = res.page <= 1;
    if (next) next.disabled = res.page >= res.pages;
    if (pageinfo) pageinfo.textContent = `Page ${res.page.toLocaleString("en-US")} of ${res.pages.toLocaleString("en-US")}`;
    for (const th of heads) {
      const on = th.dataset.sort === view.sort;
      th.setAttribute("aria-sort", on ? (view.dir === "asc" ? "ascending" : "descending") : "none");
      const arr = th.querySelector(".arr"); if (arr) arr.textContent = on ? (view.dir === "asc" ? "▲" : "▼") : "";
    }
    root.dataset.shown = String(res.total);
    root.dataset.window = String(view.f.w);
    root.dataset.member = view.f.member;
    root.dataset.page = String(res.page);
    root.dataset.pages = String(res.pages);
    root.dataset.ready = "1";
    if (updateHash) history.replaceState(null, "", toHash(view) || location.pathname + location.search);
  };

  const filterChanged = (): void => { view = { ...view, f: readFilter(), page: 1 }; render(true); };
  selects.forEach((s) => s.addEventListener("change", filterChanged));
  q?.addEventListener("input", filterChanged);
  per?.addEventListener("change", () => { view = { ...view, per: Number(per.value) || SS_DEFAULT_PER, page: 1 }; render(true); });
  prev?.addEventListener("click", () => { view = { ...view, page: view.page - 1 }; render(true); root.scrollIntoView({ block: "start" }); });
  next?.addEventListener("click", () => { view = { ...view, page: view.page + 1 }; render(true); root.scrollIntoView({ block: "start" }); });
  for (const th of heads) th.querySelector("button")?.addEventListener("click", () => {
    const k = th.dataset.sort as SsSortKey;
    // First click: the column's natural direction; again: the reverse; a third time: back to the default order.
    if (view.sort !== k) view = { ...view, sort: k, dir: firstDir(k), page: 1 };
    else if (view.dir === firstDir(k)) view = { ...view, dir: view.dir === "asc" ? "desc" : "asc", page: 1 };
    else view = { ...view, sort: SS_DEFAULT_VIEW.sort, dir: SS_DEFAULT_VIEW.dir, page: 1 };
    render(true);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-ss="reset"], [data-ss="reset2"]').forEach((b) => b.addEventListener("click", () => {
    view = { ...view, f: { ...SS_NO_FILTER, w: SS_DEFAULT_WINDOW }, page: 1 }; writeControls(view); render(true);
  }));
  download?.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([viewCsv(data, view)], { type: "text/csv;charset=utf-8" }));
    const a = h("a", { href: url, download: viewCsvName(view, data.built) });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  // A member the file does not hold, or a value the controls do not offer, falls back to "any".
  const open = (hash: string): void => {
    const v = parseHash(hash);
    view = { ...v, f: { ...v.f, member: memberNames.has(v.f.member) ? v.f.member : "" } };
    writeControls(view);
    view = { ...view, f: { ...readFilter(), q: view.f.q } };
  };
  // A hash without one of the screener's keys is a jump link (the skip link, a heading): leave the view alone.
  window.addEventListener("hashchange", () => {
    if (location.hash.length > 1 && !isViewHash(location.hash)) return;
    open(location.hash); render(false);
  });

  open(isViewHash(location.hash) ? location.hash : "");
  render(false);
}
