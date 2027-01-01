// The strategy tester's data: every Form 4 real buy (tracked, market and history scopes; the
// site's Form 4 floor does NOT apply) and every published Congress purchase, read from the base
// tables the way lib/market-model.ts reads them, labelled by the one classification, turned into
// point-in-time signals (shared/src/backtest.ts) and priced for each holding period. Server only,
// and only run when the tester is switched on. No build model is needed, so
// scripts/verify-tester.mjs can call it against a database directly.
import type postgres from "postgres";
import {
  BENCHMARK_LABEL, BENCHMARK_TICKER, HOLD_PERIODS, SIC_DIVISIONS, SIGNAL_KINDS, entryDay, isRealBuy, priceTrade, seriesOf, sicDivision, signalsFrom,
  type BuyInput, type CongressInput, type FilingNotes, type PriceAction, type PriceActionKind, type PriceBar, type Series, type Signal,
} from "@stm/shared";
import { buildTxn, filingNotes, jointMap, labelTrades, type RawTxn } from "./txnbuild";
import { rolePoints, stakeGrowth } from "./setups";
import { partyKey } from "./directory";
import { divisionSlug } from "./industries";
import { PRICE_SOURCE_CREDIT } from "./prices";
import { TESTER_MAX_FILE_BYTES, type PackedOutcome, type PackedSignal, type TesterIndex, type YearFile } from "./tester";

type Sql = ReturnType<typeof postgres>;
/** Securities whose price bars are held in memory at once (years of bars for thousands of stocks would not fit). */
export const TESTER_PRICE_BATCH = 200;
const BATCH = 10000;

interface Row extends RawTxn {
  filed_day: string; accepted_at: string | null; source_url: string | null; company_id: number | null; ticker: string | null; cik: string | null;
  officer: boolean | null; director: boolean | null; title: string | null;
}

export async function loadSignals(sql: Sql): Promise<Signal[]> {
  // Only the codes the buy rules read: P, and M or X for the option exercise test. Amended
  // filings (4/A, payload.amendment) are left out: a reader saw the original first.
  const rows = await sql<Row[]>`
    with f as (select id, filed_at, filer_company_id, source_url, payload from filings
                where source = 'sec_form4' and review in ('auto_approved','approved') and confidence >= 0.9 and filed_at is not null
                  and coalesce(payload->>'amendment', 'false') <> 'true'
                  and id in (select filing_id from transactions where txn_code in ('P','M','X'))),
         t as (select x.*, (row_number() over (partition by x.filing_id order by x.id) - 1)::int as ord from transactions x where x.filing_id in (select id from f))
    select t.id, t.filing_id, t.person_id, t.security_id, t.side::text as side, t.txn_code, t.is_derivative,
           t.txn_date::text as txn_date, t.disclosed_at::text as disclosed_at,
           t.amount_low::float8 as amount_low, t.amount_high::float8 as amount_high,
           t.shares::float8 as shares, t.price::float8 as price, t.disclosure_lag_days, t.is_10b5_1, t.owner_type, t.asset_type,
           case when (f.payload->'transactions'->t.ord->>'shares') ~ '^[0-9]+(\\.[0-9]+)?$'
                 and (f.payload->'transactions'->t.ord->>'shares')::float8 = t.shares::float8
                 and (f.payload->'transactions'->t.ord->>'sharesOwnedAfter') ~ '^[0-9]+(\\.[0-9]+)?$'
                then (f.payload->'transactions'->t.ord->>'sharesOwnedAfter')::float8 end as owned_after,
           case when jsonb_typeof(f.payload->'transactions'->t.ord->'noteIds') = 'array' then f.payload->'transactions'->t.ord->'noteIds' end as note_ids,
           case when (f.payload->'transactions'->t.ord->>'exercisePrice') ~ '^[0-9]+(\\.[0-9]+)?$' then (f.payload->'transactions'->t.ord->>'exercisePrice')::float8 end as exercise_price,
           case when (f.payload->'transactions'->t.ord->>'underlyingShares') ~ '^[0-9]+(\\.[0-9]+)?$' then (f.payload->'transactions'->t.ord->>'underlyingShares')::float8 end as underlying_shares,
           (f.filed_at at time zone 'UTC')::date::text as filed_day, f.payload->>'acceptedAt' as accepted_at, f.source_url,
           coalesce(s.company_id, f.filer_company_id) as company_id, coalesce(s.ticker::text, f.payload->'issuer'->>'ticker') as ticker, c.cik,
           (f.payload->'relationship'->>'isOfficer') = 'true' as officer, (f.payload->'relationship'->>'isDirector') = 'true' as director,
           nullif(f.payload->'relationship'->>'officerTitle', '') as title
      from t join f on f.id = t.filing_id
      left join securities s on s.id = t.security_id
      left join companies c on c.id = coalesce(s.company_id, f.filer_company_id)
     where t.review in ('auto_approved','approved') and t.confidence >= 0.9 and t.txn_code in ('P','M','X')
     order by t.id`;

  // The price-box yardstick: the median open-market price per security, as the pages take it.
  const ref = new Map<number, { price: number; rows: number }>();
  for (const r of await sql<{ security_id: number; price: number; rows: number }[]>`
    select t.security_id, percentile_cont(0.5) within group (order by t.price)::float8 as price, count(*)::int as rows
      from transactions t join filings f on f.id = t.filing_id
     where f.source = 'sec_form4' and t.security_id is not null and t.is_derivative is not true and t.txn_code in ('P','S') and t.price > 0
     group by t.security_id`) ref.set(Number(r.security_id), r);
  const shares = new Map<string, number>();
  for (const r of await sql<{ cik: string; so: number }[]>`select cik, shares_outstanding::float8 as so from company_size where shares_outstanding > 0`) shares.set(r.cik.padStart(10, "0"), r.so);
  const sector = new Map<string, string>(); // cik -> division slug
  for (const r of await sql<{ cik: string; sic: string }[]>`select cik, sic from company_sic where sic is not null`) {
    const d = sicDivision(r.sic)?.name; if (d) sector.set(r.cik.padStart(10, "0"), divisionSlug(d));
  }
  const sectorOf = (cik: string | null) => (cik ? sector.get(cik.padStart(10, "0")) ?? "" : "");

  const built = rows.map((r) => {
    const s = r.security_id != null ? ref.get(Number(r.security_id)) : undefined;
    return buildTxn(r, { source: "sec_form4", filedAt: r.filed_day, sourceUrl: r.source_url, isPublished: true }, s?.price ?? null,
      { rows: s?.rows ?? 0, sharesOutstanding: r.cik ? shares.get(r.cik.padStart(10, "0")) ?? null : null });
  });
  const raw = new Map(rows.map((r) => [r.id, r]));
  const joint = jointMap(built, new Map(rows.map((r) => [r.id, r.owned_after])));
  const notes = new Map<number, FilingNotes>();
  const want = [...new Set(rows.filter((r) => r.txn_code === "P" && r.is_derivative !== true).map((r) => r.filing_id))];
  for (let i = 0; i < want.length; i += BATCH) {
    for (const n of await sql<{ id: number; notes: unknown; ids: unknown }[]>`
      select id, payload->'footnotes' as notes, payload->'footnoteIds' as ids from filings
       where id = any(${sql.array(want.slice(i, i + BATCH))}::bigint[]) and jsonb_typeof(payload->'footnotes') = 'array' and jsonb_array_length(payload->'footnotes') > 0`) notes.set(n.id, filingNotes(n.notes, n.ids));
  }
  labelTrades(built, (id) => raw.get(id), joint, notes);

  // Titles on file, for filings whose payload does not say the role.
  const roles = new Map<string, string>();
  for (const r of await sql<{ person_id: number; company_id: number | null; officer_title: string | null; is_director: boolean | null }[]>`
    select person_id, company_id, officer_title, is_director from person_roles where role_kind = 'insider' order by id`)
    roles.set(`${r.person_id}|${r.company_id}`, r.officer_title || (r.is_director ? "Director" : ""));

  const buys: BuyInput[] = [];
  for (const t of built) {
    const r = raw.get(t.id)!;
    // The home feed's tests (notable.ts eligible): a real buy with a trade date and someone who made it.
    if (!(t.side === "buy" && isRealBuy(t)) || joint.has(t.id) || !t.txnDate || r.person_id == null) continue;
    const company = r.company_id != null ? `c${r.company_id}` : t.securityId != null ? `s${t.securityId}` : null;
    if (!company) continue;
    const role = r.officer ? r.title || "Officer" : r.director ? "Director" : roles.get(`${r.person_id}|${r.company_id}`) || "Insider";
    buys.push({ company, securityKey: t.securityId != null ? String(t.securityId) : company, ticker: r.ticker ?? "", person: String(r.person_id),
      publicAt: r.accepted_at && entryDay(r.accepted_at) ? r.accepted_at : r.filed_day, txnDate: t.txnDate, value: t.value,
      shares: t.shares, ownedAfter: t.ownedAfter ?? null, rolePoints: rolePoints(role), sector: sectorOf(r.cik) });
  }

  const congress: CongressInput[] = (await sql<{ person_id: number; security_id: number; company_id: number | null; ticker: string; cik: string | null; source: string; day: string; party: string | null }[]>`
    select t.person_id, t.security_id, s.company_id, s.ticker::text as ticker, c.cik, f.source::text as source,
           coalesce(t.disclosed_at, (f.filed_at at time zone 'UTC')::date)::text as day,
           (select p.party from person_roles p where p.person_id = t.person_id and p.role_kind = 'congress' order by p.id desc limit 1) as party
      from transactions t join filings f on f.id = t.filing_id join securities s on s.id = t.security_id left join companies c on c.id = s.company_id
     where f.source in ('house_ptr','senate_ptr') and f.is_published and f.review in ('auto_approved','approved') and f.confidence >= 0.9
       and t.review in ('auto_approved','approved') and t.confidence >= 0.9 and t.side::text = 'buy' and t.is_derivative is not true and t.person_id is not null
     order by t.id`).filter((r) => r.day).map((r) => ({
      company: r.company_id != null ? `c${r.company_id}` : `s${r.security_id}`, securityKey: String(r.security_id), ticker: r.ticker, person: String(r.person_id),
      publicAt: r.day, party: partyKey(r.party), chamber: r.source === "house_ptr" ? "house" : "senate", sector: sectorOf(r.cik),
    }));

  console.log(`[web] tester: ${rows.length} Form 4 rows of codes P, M, X read; ${buys.length} real buys, ${congress.length} Congress purchases`);
  return signalsFrom({ buys, congress, stakeOf: stakeGrowth });
}

async function historiesOf(sql: Sql, ids: number[]): Promise<Map<number, Series | null>> {
  const h = new Map<number, { bars: PriceBar[]; actions: PriceAction[] }>(ids.map((id) => [id, { bars: [], actions: [] }]));
  const arr = sql.array(ids);
  for (const { security_id, ...b } of await sql<(PriceBar & { security_id: number })[]>`
    select security_id, day::text as day, open::float8 as open, high::float8 as high, low::float8 as low, close::float8 as close, volume::float8 as volume
      from daily_prices where security_id = any(${arr}::bigint[]) order by security_id, day`) h.get(Number(security_id))!.bars.push(b);
  for (const a of await sql<{ security_id: number; ex_date: string; kind: PriceActionKind; ratio: number | null; amount: number | null }[]>`
    select security_id, ex_date::text as ex_date, kind, ratio::float8 as ratio, amount::float8 as amount from price_actions where security_id = any(${arr}::bigint[]) order by security_id, ex_date`)
    h.get(Number(a.security_id))!.actions.push({ exDate: a.ex_date, kind: a.kind, ratio: a.ratio, amount: a.amount });
  return new Map([...h].map(([id, x]) => [id, seriesOf(x)]));
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
function pack(entry: string, s: Series | null, bench: Series | null, hold: number): PackedOutcome {
  const o = priceTrade(entry, s, bench, hold);
  if (o.status !== "ok") return o.status === "no_price" ? 0 : 1;
  const t = o.trade;
  return [t.exitDay, r4(t.exitPrice), r6(t.factor), r6(t.benchFactor), (t.end === "ended" ? 1 : 0) | (t.end === "delisted" ? 2 : 0) | (t.dividend ? 4 : 0), r6(t.split)];
}

export interface TesterData { index: TesterIndex; years: Map<number, YearFile> }

export async function buildTesterData(sql: Sql, builtAt: string): Promise<TesterData> {
  const signals = await loadSignals(sql);
  // The database's price switch counts here too (app_settings prices_enabled, as lib/prices-build.ts).
  const [on] = await sql<{ on: boolean }[]>`select value = 'true'::jsonb as on from app_settings where key = 'prices_enabled'`;
  let bench: Series | null = null;
  if (on?.on) {
    const [spy] = await sql<{ id: number }[]>`select s.id from securities s where s.ticker = ${BENCHMARK_TICKER}
      order by exists (select 1 from daily_prices p where p.security_id = s.id) desc, s.id limit 1`;
    if (spy) bench = (await historiesOf(sql, [Number(spy.id)])).get(Number(spy.id)) ?? null;
  }
  const bySec = new Map<string, Signal[]>();
  for (const s of signals) { const a = bySec.get(s.securityKey); if (a) a.push(s); else bySec.set(s.securityKey, [s]); }
  // A key that is a number is a security; "c12" is a company with no security row, which cannot be priced.
  const keys = [...bySec.keys()];
  const packed: { sig: Signal; entry: string; price: number; out: PackedOutcome[] }[] = [];
  for (let i = 0; i < keys.length; i += TESTER_PRICE_BATCH) {
    const part = keys.slice(i, i + TESTER_PRICE_BATCH);
    const ids = part.filter((k) => /^\d+$/.test(k)).map(Number);
    const hist = bench && ids.length ? await historiesOf(sql, ids) : new Map<number, Series | null>();
    for (const key of part) {
      const s = /^\d+$/.test(key) ? hist.get(Number(key)) ?? null : null;
      for (const sig of bySec.get(key)!) {
        const entry = entryDay(sig.publicAt)!;
        const out = HOLD_PERIODS.map((h) => pack(entry, s, bench, h));
        const j = s?.index.get(entry);
        packed.push({ sig, entry, price: j != null ? r4(s!.raw[j]!.open ?? -1) : -1, out });
      }
    }
  }
  packed.sort((a, b) => a.entry.localeCompare(b.entry) || a.sig.key.localeCompare(b.sig.key));

  const years = new Map<number, YearFile>(), secIdx = new Map<string, number>();
  const used = new Set<string>();
  for (const { sig, entry, price, out } of packed) {
    const year = Number(entry.slice(0, 4));
    let file = years.get(year);
    if (!file) years.set(year, (file = { year, secs: [], rows: [] }));
    const a = sig.attrs;
    if (a.sector) used.add(a.sector);
    const k = `${year}|${sig.securityKey}|${a.sector}`;
    let i = secIdx.get(k);
    if (i == null) secIdx.set(k, (i = file.secs.push([sig.securityKey, sig.ticker, a.sector]) - 1));
    const row: PackedSignal = [SIGNAL_KINDS.indexOf(sig.kind), i, sig.publicAt, entry, price, out[0]!, out[1]!, out[2]!,
      a.buyers, a.usd == null ? -1 : Math.round(a.usd), a.role, a.stake === "new" ? -2 : a.stake == null ? -1 : Math.round(a.stake * 10) / 10, a.members.join(",")];
    file.rows.push(row);
  }
  for (const f of years.values()) {
    const bytes = Buffer.byteLength(JSON.stringify(f));
    if (bytes > TESTER_MAX_FILE_BYTES) throw new Error(`tester-${f.year}.json is ${bytes} bytes, over the limit of ${TESTER_MAX_FILE_BYTES}`);
    console.log(`[web] tester: ${f.year}: ${f.rows.length} signals, ${f.rows.filter((r) => Array.isArray(r[6])).length} with a finished 20-day trade, ${bytes} bytes`);
  }
  const sectors = SIC_DIVISIONS.map((d) => ({ slug: divisionSlug(d.name), name: d.name })).filter((d) => used.has(d.slug)).sort((a, b) => a.name.localeCompare(b.name));
  return { years, index: { built: builtAt.slice(0, 10), years: [...years.keys()].sort(), sectors, priceEnd: bench?.lastDay ?? "", credit: PRICE_SOURCE_CREDIT, benchmark: BENCHMARK_LABEL, signals: packed.length } };
}

let cached: Promise<TesterData> | null = null;
/** Built once per build and shared by the page and the data files. */
export function testerData(sql: Sql | null): Promise<TesterData> {
  const builtAt = new Date().toISOString();
  return (cached ??= sql ? buildTesterData(sql, builtAt)
    : Promise.resolve({ years: new Map(), index: { built: builtAt.slice(0, 10), years: [], sectors: [], priceEnd: "", credit: PRICE_SOURCE_CREDIT, benchmark: BENCHMARK_LABEL, signals: 0 } }));
}
