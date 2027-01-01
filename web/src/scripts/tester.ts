// Strategy tester (pages/strategy-tester): loads the priced signals once per year, then filters,
// applies costs and the one-position rule, and draws the results, with the same functions the unit
// tests use (shared/src/backtest.ts, lib/tester.ts). Text goes in as text nodes (scripts/dom.ts).
import { MIN_TRADES_WARN, runTrades, type Run, type Stats } from "@stm/shared";
import { h } from "./dom";
import {
  DEFAULT_RULES, FILTERS_FOR, SIGNAL_LABEL, TESTER_INDEX_PATH, TESTER_KEYS, TESTER_PER_PAGE, candidatesFrom, clampCost, parseRules, pct, rulesHash,
  testerYearPath, tradeNotes, tradesCsv, type RuleKey, type TestRules, type TesterIndex, type YearFile,
} from "../lib/tester";

const root = document.querySelector<HTMLElement>("[data-tester]");
if (root) void start(root);

async function json<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

async function start(root: HTMLElement): Promise<void> {
  const el = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-tt="${name}"]`)!;
  const status = el("status"), results = el("results");
  const inputs = TESTER_KEYS.map((k) => el<HTMLInputElement | HTMLSelectElement>(k));
  const files = new Map<number, Promise<YearFile>>();
  let index: TesterIndex, run: Run, page = 0, latest = 0;
  const failed = "The trades could not be loaded; reload the page to try again.";
  try { index = await json<TesterIndex>(root.dataset.src ?? TESTER_INDEX_PATH); }
  catch { status.textContent = failed; return; }

  const read = (): TestRules => {
    const p = new URLSearchParams();
    TESTER_KEYS.forEach((k, i) => p.set(k, inputs[i]!.value));
    const r = parseRules(p.toString());
    return { ...r, cost: inputs[TESTER_KEYS.indexOf("cost")]!.value === "" ? DEFAULT_RULES.cost : clampCost(r.cost) };
  };
  const write = (r: TestRules) => TESTER_KEYS.forEach((k, i) => {
    const input = inputs[i]!, want = String(r[k]);
    input.value = input instanceof HTMLSelectElement && !Array.from(input.options).some((o) => o.value === want) ? String(DEFAULT_RULES[k]) : want;
  });
  const showRules = (r: TestRules) => {
    for (const box of root.querySelectorAll<HTMLElement>("[data-rule]")) box.hidden = !FILTERS_FOR[r.sig].includes(box.dataset.rule as RuleKey);
  };

  const cell = (k: string, v: string) => h("div", { class: "cell" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));
  const rate = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);
  const statCells = (s: Stats) => [
    cell("Trades", s.n.toLocaleString("en-US")), cell("Win rate", rate(s.winRate)), cell("Average return", pct(s.avg)), cell("Median return", pct(s.median)),
    cell("Worst loss", pct(s.worst)), cell("Comparison average", pct(s.benchAvg)), cell("Comparison median", pct(s.benchMedian)),
  ];
  const num = (v: string) => h("td", { class: "num" }, v);

  function drawTrades(): void {
    const pages = Math.max(1, Math.ceil(run.trades.length / TESTER_PER_PAGE));
    page = Math.min(Math.max(0, page), pages - 1);
    el("rows").replaceChildren(...run.trades.slice(page * TESTER_PER_PAGE, (page + 1) * TESTER_PER_PAGE).map((t) => h("tr", {},
      h("td", { class: "mono strong" }, t.ticker || "—"), h("td", {}, SIGNAL_LABEL[t.kind]), h("td", { class: "mono" }, t.publicAt.slice(0, 10)),
      h("td", { class: "mono" }, t.entryDay), num(`$${t.entryPrice.toFixed(2)}`), h("td", { class: "mono" }, t.exitDay), num(`$${t.exitPrice.toFixed(2)}`),
      h("td", { class: `num ${t.ret < 0 ? "neg" : "pos"}` }, pct(t.ret)), num(pct(t.bench)), h("td", {}, tradeNotes(t)))));
    el("pageinfo").textContent = `Page ${page + 1} of ${pages}`;
    el<HTMLButtonElement>("prev").disabled = page === 0;
    el<HTMLButtonElement>("next").disabled = page >= pages - 1;
  }

  async function draw(): Promise<void> {
    const r = read(), turn = ++latest;
    showRules(r);
    const years = index.years.filter((y) => (!r.from || y >= Number(r.from.slice(0, 4))) && (!r.to || y <= Number(r.to.slice(0, 4))));
    status.textContent = "Loading the trades.";
    let loaded: YearFile[];
    try {
      loaded = await Promise.all(years.map((y) => { let f = files.get(y); if (!f) files.set(y, (f = json<YearFile>(testerYearPath(y)))); return f; }));
    } catch { files.clear(); status.textContent = failed; results.hidden = true; return; }
    if (turn !== latest) return; // a newer choice is already being drawn
    run = runTrades(candidatesFrom(loaded, r), r.cost);
    status.textContent = run.trades.length ? "" : "No finished trade matches these rules.";
    results.hidden = false;
    const warn = el("warn");
    warn.hidden = !run.stats.fewTrades;
    warn.textContent = `Only ${run.stats.n} trades. With fewer than ${MIN_TRADES_WARN}, these figures say very little.`;
    el("summary").replaceChildren(...statCells(run.stats));
    const s = run.skipped;
    el("skipped").textContent = `Skipped: ${s.positionOpen.toLocaleString("en-US")} because the stock was already held, ${s.noPrice.toLocaleString("en-US")} with no price, ${s.unfinished.toLocaleString("en-US")} not finished yet.`;
    el("years").replaceChildren(...run.years.map((y) => h("tr", {}, h("td", {}, String(y.year)), num(y.n.toLocaleString("en-US")), num(rate(y.winRate)),
      num(pct(y.avg)), num(pct(y.median)), num(pct(y.worst)), num(pct(y.benchAvg)), num(pct(y.benchMedian)))));
    page = 0;
    drawTrades();
  }

  const changed = () => {
    const hash = rulesHash(read());
    history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
    void draw();
  };
  for (const input of inputs) input.addEventListener("change", changed);
  el("prev").addEventListener("click", () => { page--; drawTrades(); });
  el("next").addEventListener("click", () => { page++; drawTrades(); });
  el("download").addEventListener("click", () => {
    const a = h("a", { href: URL.createObjectURL(new Blob([tradesCsv(run.trades)], { type: "text/csv;charset=utf-8" })), download: `strategy-test-${read().sig}-${read().hold}d-${index.built}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  window.addEventListener("hashchange", () => { if (location.hash.includes("=") || !location.hash) { write(parseRules(location.hash)); void draw(); } });
  write(parseRules(location.hash));
  await draw();
}
