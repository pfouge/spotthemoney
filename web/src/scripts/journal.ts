// The /journal/ page. Loads the signed-in visitor's entries and draws them; adding, editing and
// deleting go through /api/journal-save and /api/journal-delete. Every rule and sum is in
// lib/journal.ts. Text goes in as text nodes only (scripts/dom.ts): notes and links are typed.
import { h, fmtDate, type Kids } from "./dom";
import { api, loadMe, signInUrl, toast } from "./account";
import {
  cleanEntry, gain, isSourceRef, journalCsv, money, prefill, priceText, riskMultiple, riskPerShare, signed, split, totals, SOURCE_KIND_LABEL, type Entry,
} from "../lib/journal";

interface State { entries: Entry[] }

async function init(root: HTMLElement): Promise<void> {
  const part = <T extends Element = HTMLElement>(name: string) => root.querySelector<T>(`[data-jn-${name}]`)!;
  const me = await loadMe();
  if (!me.signedIn) {
    part("out").hidden = false;
    part("off").hidden = me.available;
    // come back to the same address, so a ticker carried in it is still filled in
    const a = part<HTMLAnchorElement>("signin");
    a.hidden = !me.available;
    a.addEventListener("click", () => { a.href = signInUrl(); });
    return;
  }
  let state: State;
  try { state = await api<State>("journal"); } catch (e) {
    const msg = part("msg"); msg.hidden = false; msg.textContent = `${(e as Error).message} Reload the page to try again.`;
    return;
  }
  part("in").hidden = false;

  const form = part<HTMLFormElement>("form"), heading = part("form-h"), cancel = part<HTMLButtonElement>("cancel"), save = part<HTMLButtonElement>("save");
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const fill = (e: Partial<Record<keyof Entry, unknown>>): void => {
    form.reset();
    field("id").value = "";   // reset() leaves a hidden field as it was set
    for (const [k, v] of Object.entries(e)) if (v != null && form.elements.namedItem(k)) field(k).value = String(v);
  };
  const adding = (): void => { fill({}); heading.textContent = "Add a trade"; cancel.hidden = true; };
  cancel.addEventListener("click", adding);

  const send = async (action: string, body: unknown, done: string): Promise<boolean> => {
    try { state = await api<State>(action, body); render(); toast(done); return true; }
    catch (e) { toast((e as Error).message); return false; }
  };
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const raw = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const clean = cleanEntry(raw, new Date().toISOString().slice(0, 10));
    if (typeof clean === "string") { toast(clean); return; }
    save.disabled = true;
    void send("journal-save", clean, "Saved.").then((ok) => { save.disabled = false; if (ok) adding(); });
  });

  const edit = (e: Entry): void => {
    fill(e); heading.textContent = `Edit ${e.ticker}, entered ${fmtDate(e.entry_date)}`; cancel.hidden = false;
    heading.scrollIntoView({ block: "start" }); field("ticker").focus({ preventScroll: true });
  };
  const actions = (e: Entry): HTMLElement => {
    const ed = h("button", { type: "button", class: "jn-linklike", "aria-label": `Edit ${e.ticker}, entered ${fmtDate(e.entry_date)}` }, "Edit");
    ed.addEventListener("click", () => edit(e));
    const del = h("button", { type: "button", class: "jn-linklike", "aria-label": `Delete ${e.ticker}, entered ${fmtDate(e.entry_date)}` }, "Delete");
    del.addEventListener("click", () => {
      if (!confirm(`Delete the ${e.ticker} trade entered ${fmtDate(e.entry_date)}? This cannot be undone.`)) return;
      void send("journal-delete", { id: e.id }, "Deleted.").then((ok) => { if (ok && field("id").value === e.id) adding(); });
    });
    return h("span", {}, ed, del);
  };
  const source = (e: Entry): Kids[number] => {
    const label = e.source_kind ? SOURCE_KIND_LABEL[e.source_kind] : e.source_ref ? "Link" : "—";
    // only an address that passes the check again becomes a link
    if (!e.source_ref || !isSourceRef(e.source_ref)) return label;
    return h("a", { href: e.source_ref, ...(e.source_ref.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" }) }, label);
  };

  type Col = [head: string, cell: (e: Entry) => Kids[number], cls?: string];
  const head: Col[] = [["Ticker", (e) => h("span", { class: "mono strong" }, e.ticker)], ["Side", (e) => (e.side === "short" ? "Short" : "Long")],
    ["Entry date", (e) => fmtDate(e.entry_date)], ["Entry price", (e) => priceText(e.entry_price), "num"], ["Shares", (e) => e.shares.toLocaleString("en-US", { maximumFractionDigits: 8 }), "num"]];
  const tail: Col[] = [["Led by", source], ["Notes", (e) => e.notes || "—", "jn-notes"], ["Change", actions]];
  const risk: Col = ["Risk per share", (e) => priceText(riskPerShare(e)), "num"];
  const openCols: Col[] = [...head, ["Stop", (e) => priceText(e.stop_price), "num"], ["Target", (e) => priceText(e.target_price), "num"], risk,
    ["Current price", () => "—", "num"], ["Unrealized gain", () => "—", "num"], ...tail];
  const closedCols: Col[] = [...head, ["Exit date", (e) => fmtDate(e.exit_date)], ["Exit price", (e) => priceText(e.exit_price), "num"],
    ["Gain or loss", (e) => money(gain(e)?.usd ?? null), "num strong"],
    ["Percent", (e) => { const g = gain(e); return g ? signed(`${g.pct > 0 ? "+" : ""}${g.pct.toFixed(2)}%`) : "—"; }, "num"],
    ["Stop", (e) => priceText(e.stop_price), "num"], risk,
    ["Times risk", (e) => { const r = riskMultiple(e); return r == null ? "—" : signed(`${r.toFixed(2)}x`); }, "num"], ...tail];
  const table = (cols: Col[], rows: Entry[], none: string): HTMLElement => rows.length
    ? h("div", { class: "tablewrap", "data-nocap": true }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, ...cols.map(([t, , cls]) => h("th", { class: cls?.startsWith("num") ? "num" : undefined }, t)))),
        h("tbody", {}, ...rows.map((e) => h("tr", {}, ...cols.map(([, cell, cls]) => h("td", { class: cls }, cell(e))))))))
    : h("p", { class: "empty-reason" }, none);

  const exportBtn = part<HTMLButtonElement>("export");
  const render = (): void => {
    const { open, closed } = split(state.entries), t = totals(state.entries);
    part("open").replaceChildren(table(openCols, open, "No open trades."));
    part("closed").replaceChildren(table(closedCols, closed, "No closed trades yet. A trade is closed once it has an exit date and price."));
    part("totals").textContent = t.count
      ? `${t.count} closed ${t.count === 1 ? "trade" : "trades"}: ${t.winners} ${t.winners === 1 ? "winner" : "winners"}, ${t.losers} ${t.losers === 1 ? "loser" : "losers"}. Total gain or loss: ${money(t.sum)}.`
      : "";
    exportBtn.disabled = state.entries.length === 0;
  };
  exportBtn.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([journalCsv(state.entries)], { type: "text/csv;charset=utf-8" }));
    const a = h("a", { href: url, download: `trade-journal-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  render();
  // a link from elsewhere on the site: /journal/?ticker=BORR&from=/stocks/borr/
  const pre = prefill(location.search);
  if (pre.ticker || pre.source_ref) fill(pre);
}

const root = document.querySelector<HTMLElement>("[data-journal]");
if (root) void init(root);
