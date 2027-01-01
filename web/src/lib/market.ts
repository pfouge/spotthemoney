// Market-scope entities for the sitemaps (stage 3a): the companies, tickers and insiders that have
// no static page but are rendered by the Worker on request (pages/{insiders,stocks,companies}/
// [...rest].astro). Build time only. An entity is listed iff its page would be indexable, which is
// the page's own rule: it has at least one open-market (code P or S, non-derivative) row that
// passes the publishing bar (od_vis in migration 0020). lastmod is the newest filing date behind
// the page. Never read by the Worker, and not part of flagship's model: the model stays the
// tracked set.
import { FORM4_FLOOR } from "@stm/shared";
import { flagshipSql } from "./flagship";

export interface MarketEntry { key: string; lastmod: string }
export interface MarketIndexable { insiders: MarketEntry[]; stocks: MarketEntry[]; companies: MarketEntry[] }

export const SITEMAP_URL_LIMIT = 10000;

let marketOnce: Promise<MarketIndexable> | null = null;

/**
 * Empty when there is no database, or migration 0020 is not applied yet. Never throws.
 * Read once per build: three sitemap files ask for it, and each read is three joins over every
 * insider row (they go through filings_live_idx, migration 0052; without it each one read the
 * whole filings table).
 */
export function getMarketIndexable(): Promise<MarketIndexable> {
  return (marketOnce ??= readTwice());
}

const NONE: MarketIndexable = { insiders: [], stocks: [], companies: [] };

/**
 * A failed read (a statement timeout while a loader is writing, say) is tried once more. If it
 * fails again the market sitemap files are left out of this build, and the log says so as a
 * GitHub Actions warning: on 2027-01-01 a build went out without them and only one log line said it.
 */
async function readTwice(): Promise<MarketIndexable> {
  const sql = flagshipSql();
  if (!sql) return NONE;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await readMarketIndexable(sql);
    } catch (e) {
      console.warn(`[web] market sitemaps: read ${attempt} of 2 failed: ${(e as Error).message}`);
    }
  }
  console.warn("::warning title=market sitemaps left out::The market sitemap files are not in this build: the read failed twice. The pages still work; the next build puts the files back.");
  console.warn("[web] market sitemaps skipped");
  return NONE;
}

async function readMarketIndexable(sql: NonNullable<ReturnType<typeof flagshipSql>>): Promise<MarketIndexable> {
  const vis = sql`od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, false, ${FORM4_FLOOR}::date)`;
  const open = sql`bool_or(t.txn_code in ('P', 'S') and not coalesce(t.is_derivative, false))`;
    // Grouped by person first, so the "is this person on the static site" test (od_person_visible,
    // two lookups in filings) is made once for each person and not once for each row joined.
  const insiders = await sql<{ k: string; d: string }[]>`
    with agg as (
      select t.person_id, max(f.filed_at) as last, ${open} as open
        from transactions t join filings f on f.id = t.filing_id
       where ${vis}
       group by t.person_id)
    select p.slug::text as k, ((agg.last) at time zone 'UTC')::date::text as d
      from agg join people p on p.id = agg.person_id
     where agg.open and p.slug is not null
       and not exists (select 1 from person_roles r where r.person_id = p.id and r.role_kind = 'congress')
       and not (od_person_visible(p.id) and exists (select 1 from person_roles r where r.person_id = p.id and r.role_kind = 'insider'
                 and (r.company_id is null or exists (select 1 from companies c where c.id = r.company_id and c.tracked))))
     order by p.slug::text`;
  const stocks = await sql<{ k: string; d: string }[]>`
    -- one page per company (migration 0041): a ticker is listed under the ticker whose page shows it
    with sec as (select s.id, od_stock_page(s.ticker::text) as k from securities s
                  where not exists (select 1 from securities a where lower(a.ticker::text) = lower(s.ticker::text) and a.is_active))
    select sec.k, ((max(f.filed_at)) at time zone 'UTC')::date::text as d
      from sec join transactions t on t.security_id = sec.id join filings f on f.id = t.filing_id
     where ${vis}
     group by sec.k having ${open} order by 1`;
  const companies = await sql<{ k: string; d: string }[]>`
    select c.slug::text as k, ((max(f.filed_at)) at time zone 'UTC')::date::text as d
      from companies c join securities s on s.company_id = c.id join transactions t on t.security_id = s.id join filings f on f.id = t.filing_id
     where c.slug is not null and not c.tracked and ${vis}
     group by c.slug
    -- a company is shown on its home ticker's page (pages/companies/[...rest].astro redirects): listed here only when it has none
    having ${open} and coalesce((select a.company_id from securities a where lower(a.ticker::text) = lower(od_home_ticker(min(c.id))) order by (a.type = 'equity') desc, a.id limit 1), -1) <> min(c.id) order by c.slug::text`;
  const m = (r: { k: string; d: string }[]) => r.map((x) => ({ key: x.k, lastmod: x.d }));
  return { insiders: m(insiders), stocks: m(stocks), companies: m(companies) };
}
