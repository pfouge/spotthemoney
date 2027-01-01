// Trades marked on the price chart (item 16). Pure: the model, the SVG and the card's markup, so the
// page, the unit tests (scripts/pricechart.test.ts) and scripts/pricechart-preview.mjs draw the same
// thing. Shown only when the price switch is on (lib/prices.ts); otherwise the page keeps TradingView.
// Styles are a string printed with the card, not a <style> or global.css: with the switch off no page
// may change. The client half (date switch, details panel) is scripts/pricechart.ts.
import { adjust, isCountedSale, isRealBuy, isStalePrice, isTradingDay, newYorkTime, nextTradingDay, shiftDays, type PriceAction, type PriceBar } from "@stm/shared";
import { amountLabel, num, personPath, type Flagship, type Security, type Txn } from "./flagship-core";
import { formatDate } from "./format";
import { barsOf, PRICE_SOURCE_CREDIT, PRICES_ENABLED } from "./prices";
import { edgarFilingUrl } from "./seo";
import { usd } from "./viz";

/** Fewer daily bars than this inside the window and there is no chart. */
export const PRICE_CHART_MIN_BARS = 30;
/** Calendar days of bars drawn, counted back from the newest bar. */
export const PRICE_CHART_DAYS = 365;
/** viewBox widths: the narrow build (a half-width panel and phones, where it scrolls) and the wide one. */
export const PRICE_CHART_NARROW_W = 560;
export const PRICE_CHART_WIDE_W = 960;

export type Basis = "public" | "trade";
export const BASES: readonly Basis[] = ["public", "trade"];
export type MarkerKind = "insider-buy" | "insider-sale" | "congress-buy" | "congress-sale";
const KINDS: readonly MarkerKind[] = ["insider-buy", "insider-sale", "congress-buy", "congress-sale"];
const NOUNS: Record<MarkerKind, [string, string]> = {
  "insider-buy": ["insider buy", "insider buys"], "insider-sale": ["insider sale", "insider sales"],
  "congress-buy": ["Congress purchase", "Congress purchases"], "congress-sale": ["Congress sale", "Congress sales"],
};
export const markerLabel = (kind: MarkerKind, n: number) => `${n} ${NOUNS[kind][n === 1 ? 0 : 1]}`;

export interface ChartTrade {
  kind: MarkerKind; who: string; path: string | null; ticker: string;
  /** Dollars for Form 4, the filed range for Congress, as the tables print them. */
  amount: string;
  /** "1,000 shares at $12.50 as filed" on Form 4 rows. */
  asFiled: string | null;
  txnDate: string | null; publicDate: string | null; href: string | null; review: boolean; congress: boolean;
}
export interface ChartPoint { day: string; close: number; volume: number | null }
/** One kind on one bar: `i` indexes points, `ids` index trades. */
export interface ChartMarker { kind: MarkerKind; i: number; ids: number[] }
export interface PriceChartModel {
  ticker: string; points: ChartPoint[]; trades: ChartTrade[];
  markers: Record<Basis, ChartMarker[]>;
  /** Rows dated after the newest bar (no marker yet), and rows with no trade date. */
  newer: Record<Basis, number>; undated: number;
}

/** The marker kind of a row, or null when it gets none. */
export function markerKind(t: Txn): MarkerKind | null {
  if (t.source === "sec_form4") return isRealBuy(t) && t.side === "buy" ? "insider-buy" : isCountedSale(t) && t.side === "sell" ? "insider-sale" : null;
  return t.side === "buy" ? "congress-buy" : t.side === "sell" ? "congress-sale" : null;
}

/** The bar a date is drawn on: its own day, or the next trading day that has a bar. Null before the first bar or after the newest. */
export function snapIndex(points: readonly { day: string }[], date: string): number | null {
  if (!points.length || (isTradingDay(date) ? date : nextTradingDay(date)) < points[0]!.day) return null;
  const i = points.findIndex((p) => p.day >= date);
  return i < 0 ? null : i;
}

export interface ChartInput {
  ticker: string; bars: readonly PriceBar[]; actions: readonly PriceAction[]; rows: readonly Txn[];
  /** New York date of the build: a stale newest price counts as no price (shared/prices.ts). */
  today: string;
  describe: (t: Txn) => { who: string; path: string | null; ticker: string };
}

export function buildPriceChart({ ticker, bars, actions, rows, today, describe }: ChartInput): PriceChartModel | null {
  const priced = adjust(bars, actions).filter((b) => b.close != null && b.close > 0);
  const newest = priced.at(-1)?.day;
  if (!newest || isStalePrice(newest, today)) return null;
  const from = shiftDays(newest, -PRICE_CHART_DAYS);
  const points = priced.filter((b) => b.day > from).map((b) => ({ day: b.day, close: b.close!, volume: b.volume }));
  if (points.length < PRICE_CHART_MIN_BARS) return null;

  const trades: ChartTrade[] = [];
  const groups: Record<Basis, Map<string, ChartMarker>> = { public: new Map(), trade: new Map() };
  const newer = { public: 0, trade: 0 };
  let undated = 0;
  for (const t of rows) {
    const kind = markerKind(t);
    if (!kind) continue;
    const txnDate = t.txnDate?.slice(0, 10) ?? null, publicDate = t.disclosedAt?.slice(0, 10) ?? null;
    const at: Record<Basis, number | null> = { public: publicDate ? snapIndex(points, publicDate) : null, trade: txnDate ? snapIndex(points, txnDate) : null };
    const late = { public: publicDate != null && publicDate > newest, trade: txnDate != null && txnDate > newest };
    if (at.public == null && at.trade == null && !late.public && !late.trade) continue; // older than the window
    if (late.public) newer.public++;
    if (late.trade) newer.trade++;
    if (!txnDate) undated++;
    if (at.public == null && at.trade == null) continue;
    const congress = t.source !== "sec_form4";
    const id = trades.push({
      kind, ...describe(t), amount: amountLabel(t), congress,
      asFiled: !congress && t.shares != null && t.price != null && t.price > 0 ? `${num(t.shares)} shares at ${dollars(t.price)} as filed` : null,
      txnDate, publicDate, href: congress ? t.sourceUrl : edgarFilingUrl(t.sourceUrl), review: !t.isPublished,
    }) - 1;
    for (const basis of BASES) {
      const i = at[basis];
      if (i == null) continue;
      const key = `${i}:${kind}`, m = groups[basis].get(key);
      if (m) m.ids.push(id); else groups[basis].set(key, { kind, i, ids: [id] });
    }
  }
  const sorted = (g: Map<string, ChartMarker>) => [...g.values()].sort((a, b) => a.i - b.i || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  return { ticker, points, trades, markers: { public: sorted(groups.public), trade: sorted(groups.trade) }, newer, undated };
}

/** The chart of one stock page, or null (then the page keeps the TradingView block). */
export function priceChartOf(m: Flagship, security: Pick<Security, "id" | "ticker">, rows: readonly Txn[], enabled: boolean = PRICES_ENABLED): PriceChartModel | null {
  const p = enabled ? barsOf(m, security) : null;
  if (!p) return null;
  return buildPriceChart({
    ticker: security.ticker, bars: p.bars, actions: p.actions, rows, today: newYorkTime(new Date(m.builtAt)).day,
    describe: (t) => {
      const person = t.personId != null ? m.people.get(t.personId) : undefined;
      return { who: person?.name ?? "Filer not named", path: person ? personPath(person) : null, ticker: (t.securityId != null ? m.securities.get(t.securityId)?.ticker : null) ?? security.ticker };
    },
  });
}

// ── axis ticks ────────────────────────────────────────────────────────────────────────────
/** Round gridline values covering lo..hi: the 1/2/5 step of the trade price chart in lib/viz.ts, three to six lines. */
export function niceTicks(lo: number, hi: number): number[] {
  const span = hi - lo || hi * 0.1 || 1;
  const raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= raw)!;
  const out: number[] = [];
  for (let k = Math.max(0, Math.floor(lo / step)); k <= Math.ceil(hi / step - 1e-9); k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The first bar of each month, as [point index, label]; January carries the year. */
export function monthTicks(points: readonly { day: string }[]): [number, string][] {
  const out: [number, string][] = [];
  for (let i = 1; i < points.length; i++) {
    const d = points[i]!.day;
    if (d.slice(0, 7) !== points[i - 1]!.day.slice(0, 7)) out.push([i, d.slice(5, 7) === "01" ? d.slice(0, 4) : MONTH[Number(d.slice(5, 7)) - 1]!]);
  }
  return out;
}

// ── layout and drawing ────────────────────────────────────────────────────────────────────
/** Marker half-size, its distance from the line, and the step used to move off another marker (viewBox units). */
export const MARKER_R = 9, MARKER_GAP = 15, MARKER_STEP = 21;
/** Two markers closer than this in both directions would cover each other. */
export const MARKER_CLEAR = 2 * MARKER_R + 2;
const PLOT_H = 220, VOL_H = 36, LEFT = 10, RIGHT = 52;

export interface Placed extends ChartMarker { x: number; y: number }
/** Buys hang below the line and sales sit above it; one that would cover another moves further from the line. */
export function placeMarkers(markers: readonly ChartMarker[], x: (i: number) => number, y: (i: number) => number): Placed[] {
  const placed: Placed[] = [];
  // Insider markers first, so they stay nearest the line.
  for (const m of [...markers].sort((a, b) => Number(a.kind.startsWith("congress")) - Number(b.kind.startsWith("congress")) || a.i - b.i)) {
    const dir = m.kind.endsWith("buy") ? 1 : -1, X = x(m.i);
    let Y = y(m.i) + dir * MARKER_GAP;
    while (placed.some((p) => Math.abs(p.x - X) < MARKER_CLEAR && Math.abs(p.y - Y) < MARKER_CLEAR)) Y += dir * MARKER_STEP;
    placed.push({ ...m, x: X, y: Y });
  }
  return placed.sort((a, b) => a.i - b.i || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f1 = (n: number) => n.toFixed(1);
const dollars = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Triangles for insiders (▲ buy, ▼ sale), pointed boxes with a C for Congress: shape and side of the line, never colour alone. */
function shape(kind: MarkerKind, n: number, x: number, y: number): string {
  const R = MARKER_R, buy = kind.endsWith("buy"), cls = buy ? "v-buy" : "v-sell", s = buy ? 1 : -1;
  const P = (dx: number, dy: number) => `${f1(x + dx)},${f1(y + s * dy)}`;
  const congress = kind.startsWith("congress");
  const d = congress ? `M${P(0, -R - 1)}L${P(R, -R / 3)}L${P(R, R)}L${P(-R, R)}L${P(-R, -R / 3)}Z` : `M${P(0, -R - 1)}L${P(R + 1, R)}L${P(-R - 1, R)}Z`;
  const count = n > 9 ? "9+" : n > 1 ? String(n) : "";
  const label = congress ? `C${n > 9 ? "+" : count}` : count;
  return `<path d="${d}" class="${cls} ring" stroke-width="1.5"/>${label ? `<text x="${f1(x)}" y="${f1(y + (buy ? (congress ? 6 : 7) : congress ? 2 : 1))}" class="v-on vb pc-n" text-anchor="middle">${label}</text>` : ""}`;
}

const markerText = (c: PriceChartModel, m: ChartMarker, basis: Basis) =>
  `${markerLabel(m.kind, m.ids.length)}, ${basis === "public" ? "became public" : "traded"}, shown on ${formatDate(c.points[m.i]!.day)}, day's close ${dollars(c.points[m.i]!.close)}`;

/** One build of the chart holding both marker layers, so the date switch moves nothing else. */
export function chartSvg(c: PriceChartModel, W: number): string {
  const closes = c.points.map((p) => p.close);
  const ticks = niceTicks(Math.min(...closes), Math.max(...closes));
  const lo = ticks[0]!, hi = ticks[ticks.length - 1]!, r = W - RIGHT, n = c.points.length;
  const x = (i: number) => LEFT + (i * (r - LEFT)) / (n - 1), py = (v: number) => PLOT_H - ((v - lo) / (hi - lo || 1)) * PLOT_H;
  const layers = BASES.map((b) => ({ basis: b, marks: placeMarkers(c.markers[b], x, (i) => py(c.points[i]!.close)) }));
  const all = layers.flatMap((l) => l.marks.map((m) => m.y));
  // Room for whichever date basis needs more, so switching never changes the height.
  const top = Math.max(10, MARKER_R + 4 - Math.min(0, ...all)), volTop = Math.max(PLOT_H, ...all.map((v) => v + MARKER_R)) + 10;
  const base = volTop + VOL_H, H = Math.ceil(base + 20 + top);
  let o = `<svg class="vz vz-time" viewBox="0 ${f1(-top)} ${W} ${H}" width="100%" role="group" aria-label="${esc(`${c.ticker} daily closing price, ${formatDate(c.points[0]!.day)} to ${formatDate(c.points[n - 1]!.day)}, with insider and Congress trades marked`)}">`;
  for (const g of ticks) o += `<line x1="${LEFT}" x2="${r}" y1="${f1(py(g))}" y2="${f1(py(g))}" class="v-grid"/><text x="${r + 6}" y="${f1(py(g) + 4)}">$${g >= 1000 ? g.toLocaleString("en-US") : Number(g.toFixed(2))}</text>`;
  const maxVol = Math.max(0, ...c.points.map((p) => p.volume ?? 0));
  if (maxVol > 0) {
    const bw = Math.max(1, ((r - LEFT) / n) * 0.7);
    c.points.forEach((p, i) => { const h = ((p.volume ?? 0) / maxVol) * VOL_H; if (h > 0) o += `<rect x="${f1(x(i) - bw / 2)}" y="${f1(base - h)}" width="${f1(bw)}" height="${f1(h)}" class="v-muted" fill-opacity="0.55"/>`; });
    o += `<text x="${r + 6}" y="${f1(volTop + 10)}">${usd(maxVol).replace("$", "")}</text><text x="${r + 6}" y="${f1(base)}">volume</text>`;
  }
  o += `<line x1="${LEFT}" x2="${r}" y1="${f1(base)}" y2="${f1(base)}" class="v-axis"/>`;
  let lastX = -99;
  for (const [i, label] of monthTicks(c.points)) {
    const X = x(i);
    if (X - lastX < 30 || X > r - 12) continue;
    o += `<text x="${f1(X)}" y="${f1(base + 15)}" text-anchor="middle">${label}</text>`; lastX = X;
  }
  o += `<path d="${c.points.map((p, i) => `${i ? "L" : "M"}${f1(x(i))},${f1(py(p.close))}`).join("")}" class="v-line" fill="none" stroke-width="2" stroke-linejoin="round"/>`;
  for (const { basis, marks } of layers) {
    o += `<g class="pc-l-${basis}">`;
    marks.forEach((m) => {
      const label = markerText(c, m, basis);
      o += `<g class="pc-m" role="img" data-m="${basis}:${c.markers[basis].findIndex((k) => k.i === m.i && k.kind === m.kind)}" data-kind="${m.kind}" aria-label="${esc(label)}" data-tip="${esc(`${markerLabel(m.kind, m.ids.length)}|${formatDate(c.points[m.i]!.day)}|Day's close ${dollars(c.points[m.i]!.close)}`)}">${shape(m.kind, m.ids.length, m.x, m.y)}</g>`;
    });
    o += "</g>";
  }
  return o + "</svg>";
}

/** The data of the details panel, safe inside a script element. */
export function chartJson(c: PriceChartModel): string {
  const markers = Object.fromEntries(BASES.map((b) => [b, c.markers[b].map((m) => ({ title: markerLabel(m.kind, m.ids.length), day: formatDate(c.points[m.i]!.day), close: dollars(c.points[m.i]!.close), ids: m.ids }))]));
  const trades = c.trades.map((t) => ({
    who: t.who, path: t.path, ticker: t.ticker, amount: t.amount, asFiled: t.asFiled, href: t.href, review: t.review,
    verb: t.kind.endsWith("buy") ? "Bought" : "Sold",
    txn: t.txnDate ? formatDate(t.txnDate) : "—", filedAs: t.congress ? "Disclosed" : "Filed", filed: t.publicDate ? formatDate(t.publicDate) : "—",
    source: t.congress ? "Periodic transaction report" : "Form 4",
  }));
  return JSON.stringify({ ticker: c.ticker, markers, trades }).replace(/</g, "\\u003c");
}

export const PRICE_CHART_CSS = `
.pc { container-type: inline-size; margin: var(--s-5) 0; }
.pc-switch { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-4); margin: 0 0 var(--s-2); padding: 0; border: 0; font-size: var(--t-sm); }
.pc-switch[hidden] { display: none; }
.pc-switch legend { float: left; padding: 0; margin-right: var(--s-4); color: var(--ink-2); }
.pc-switch label { display: inline-flex; align-items: center; gap: var(--s-1); min-height: 32px; margin: 0; font-size: var(--t-sm); color: var(--ink); cursor: pointer; }
.pc-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.pc-scroll svg.vz { min-width: ${PRICE_CHART_NARROW_W}px; }
.pc-wide { display: none; }
@container (min-width: 820px) { .pc-narrow { display: none; } .pc-wide { display: block; } }
.pc-l-trade, .pc[data-show="trade"] .pc-l-public, .pc [data-on="trade"], .pc[data-show="trade"] [data-on="public"] { display: none; }
.pc[data-show="trade"] .pc-l-trade, .pc[data-show="trade"] [data-on="trade"] { display: inline; }
svg.vz text.pc-n { font-size: 10px; pointer-events: none; }
.pc-m[role="button"] { cursor: pointer; outline: none; }
.pc-m:focus-visible path { stroke: var(--ink); stroke-width: 3px; }
.pc-key { display: flex; flex-wrap: wrap; gap: var(--s-1) var(--s-4); margin: 0 0 var(--s-2); font-size: var(--t-xs); color: var(--ink-2); }
.pc-key b { font-weight: 600; } .pc-key .b { color: var(--viz-buy); } .pc-key .s { color: var(--viz-sell); }
.pc-note { margin: var(--s-2) 0 0; font-size: var(--t-xs); line-height: var(--lh-xs); color: var(--ink-2); }
dialog.pc-dlg { width: min(420px, calc(100vw - 32px)); max-height: 80vh; overflow: auto; padding: var(--s-4); border: 1px solid var(--line-2); border-radius: var(--r-2); background: var(--bg); color: var(--ink); box-shadow: var(--shadow); font-size: var(--t-sm); }
dialog.pc-dlg::backdrop { background: rgba(0,0,0,.35); }
.pc-dlg h3 { margin: 0 0 var(--s-1); font-size: var(--t-md); }
.pc-dlg ul { list-style: none; margin: var(--s-3) 0; padding: 0; }
.pc-dlg li { border-top: 1px solid var(--line); padding: var(--s-2) 0; overflow-wrap: anywhere; }
.pc-dlg li > div { color: var(--ink-2); }
.pc-dlg button { font: inherit; min-height: 32px; padding: 0 var(--s-3); border: 1px solid var(--line-2); border-radius: var(--r-1); background: transparent; color: var(--ink); cursor: pointer; }
`;

const switchOption = (value: Basis, label: string) => `<label><input type="radio" name="pc-basis" value="${value}"${value === "public" ? " checked" : ""}> ${label}</label>`;

/** Everything inside the chart's panel. `credit` is the licence wording under the chart. */
export function chartHtml(c: PriceChartModel, credit: string = PRICE_SOURCE_CREDIT): string {
  const newest = c.points[c.points.length - 1]!.day;
  const waiting = BASES.map((b) => (c.newer[b] ? `<span data-on="${b}"> ${c.newer[b] === 1 ? "1 trade is" : `${c.newer[b]} trades are`} dated after the newest close and not marked yet.</span>` : "")).join("");
  const undated = c.undated ? `<span data-on="trade"> ${c.undated === 1 ? "1 trade has" : `${c.undated} trades have`} no trade date and no marker here.</span>` : "";
  return `<style>${PRICE_CHART_CSS}</style>
<h2 id="price-chart">Share price and trades</h2>
<fieldset class="pc-switch" hidden><legend>Show trades on:</legend>${switchOption("public", "the date they became public")}${switchOption("trade", "the trade date")}</fieldset>
<div class="pc-key"><span><b class="b">▲</b> Insider buy, below the line</span><span><b class="s">▼</b> Insider sale, above the line</span><span><b class="b">C</b> Congress purchase, below</span><span><b class="s">C</b> Congress sale, above</span></div>
<div class="pc-scroll pc-narrow">${chartSvg(c, PRICE_CHART_NARROW_W)}</div>
<div class="pc-scroll pc-wide">${chartSvg(c, PRICE_CHART_WIDE_W)}</div>
<p class="pc-note">Insider markers are real buys and counted sales only: option exercises and the sales tied to them, plan purchases, 10b5-1 plan trades and repeat filings have no marker (<a href="/methodology/#real-buys">how this is decided</a>). A date with no trading is shown on the next trading day.${waiting}${undated}</p>
<p class="pc-note">All trades are listed in the tables: <a href="#insider-transactions">insider transactions</a> and <a href="#congress-trades">Congressional trades</a>.</p>
<p class="pc-note">${credit ? `${esc(credit)} ` : ""}Prices are daily closes, adjusted for splits. Newest close: ${formatDate(newest)}. Not investment advice.</p>
<dialog class="pc-dlg" aria-labelledby="pc-dlg-title"></dialog>
<script type="application/json" data-pc-data>${chartJson(c)}</script>`;
}
