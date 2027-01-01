// Client side of the price chart with trade markers (lib/pricechart.ts): the date switch and the
// details panel. Without it the chart is a static picture with links to the tables. No imports, so
// scripts/pricechart-preview.mjs can run this same file.
interface Trade { who: string; path: string | null; ticker: string; amount: string; asFiled: string | null; href: string | null; review: boolean; verb: string; txn: string; filedAs: string; filed: string; source: string }
interface Marker { title: string; day: string; close: string; ids: number[] }
interface Data { ticker: string; markers: Record<string, Marker[]>; trades: Trade[] }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); e.textContent = text; return e; };
const link = (text: string, href: string | null, external = false): Node => {
  if (!href || !/^(https?:\/\/|\/)/.test(href)) return document.createTextNode(text);
  const a = el("a", text);
  a.href = href;
  if (external) { a.target = "_blank"; a.rel = "noopener nofollow"; }
  return a;
};

function fill(dlg: HTMLDialogElement, data: Data, m: Marker): void {
  const title = el("h3", m.title);
  title.id = "pc-dlg-title";
  const list = el("ul");
  for (const id of m.ids) {
    const t = data.trades[id]!, li = el("li"), head = el("strong");
    head.append(link(t.who, t.path));
    li.append(head, ` ${t.verb} ${t.amount}${t.ticker === data.ticker ? "" : ` of ${t.ticker}`}`);
    if (t.asFiled) li.append(el("div", t.asFiled));
    li.append(el("div", `Traded: ${t.txn}. ${t.filedAs}: ${t.filed}.${t.review ? " Under review." : ""}`));
    const src = el("div");
    src.append(link(t.href ? `${t.source} ↗` : t.source, t.href, true));
    li.append(src);
    list.append(li);
  }
  const close = el("button", "Close");
  close.type = "button";
  close.addEventListener("click", () => dlg.close());
  dlg.replaceChildren(title, el("div", `${data.ticker} close on ${m.day}: ${m.close} (that day's close, adjusted for splits)`), list, close);
}

export function initPriceChart(): void {
  document.querySelectorAll<HTMLElement>("[data-pricechart]").forEach((root) => {
    const json = root.querySelector("[data-pc-data]")?.textContent, dlg = root.querySelector<HTMLDialogElement>("dialog");
    if (!json || !dlg || root.dataset.pcInit) return;
    root.dataset.pcInit = "1";
    const data = JSON.parse(json) as Data;
    // A narrow box shows the newest end first, like the other time-series charts.
    const toEnd = () => root.querySelectorAll<HTMLElement>(".pc-scroll").forEach((box) => { box.scrollLeft = box.scrollWidth; });
    toEnd();

    const fields = root.querySelector<HTMLFieldSetElement>(".pc-switch");
    if (fields) {
      const apply = () => { root.dataset.show = fields.querySelector<HTMLInputElement>("input:checked")?.value ?? "public"; };
      fields.hidden = false;
      fields.addEventListener("change", apply);
      apply(); // a browser may restore the choice after "back"
    }

    let opener: SVGGElement | null = null;
    const open = (g: SVGGElement) => {
      const [basis, i] = (g.dataset.m ?? "").split(":");
      const m = data.markers[basis!]?.[Number(i)];
      if (!m) return;
      opener = g;
      fill(dlg, data, m);
      dlg.showModal();
    };
    root.querySelectorAll<SVGGElement>(".pc-m").forEach((g) => {
      g.setAttribute("role", "button");
      g.setAttribute("tabindex", "0");
      g.setAttribute("aria-haspopup", "dialog");
      g.addEventListener("click", () => open(g));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(g); } });
    });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); } });
    dlg.addEventListener("close", () => opener?.focus());
  });
}
