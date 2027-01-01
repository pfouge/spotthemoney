-- 0046: following a stock covers every ticker its company's page shows.
--
-- The Follow button is now on the on-demand stock pages too. Following and the feed already
-- accepted companies and insiders outside the tracked set (published filings, whatever their
-- scope). What they missed: one page per company (0041, and lib/onepage.ts for the tracked set)
-- lists the rows of a company's other tickers (an older symbol, a second share class) on one
-- ticker's page, but a follow of that ticker matched only securities with that exact ticker.
-- watch_feed_rows and public_watchlist now also match the other securities of the same company.
--
-- Nothing else changes: published filings only, new = loaded since the last visit and disclosed
-- in the last 30 days (0026). Same names, arguments and return types, so the grants of 0017 and
-- 0022 stand; create or replace drops a function's settings, so search_path is restated.
-- No table or new function. Idempotent.

create or replace function watch_feed_rows(p_limit int default 200)
returns table (txn_id bigint, kind text, key text, is_new boolean, disclosed_at date, txn_date date,
               side text, txn_code text, is_derivative boolean, amount_low numeric, amount_high numeric,
               shares numeric, price numeric, owner_type text, person_name text, person_slug text,
               ticker text, security_name text, source text, source_url text, loaded_at timestamptz)
language sql stable
set search_path = public, pg_temp
as $$
  with mine as (
    select distinct i.kind, i.key from watchlist_items i
    join watchlists w on w.id = i.watchlist_id where w.account_id = app_user_id()
  ),
  named as (
    select m.key, s.id, s.company_id, s.is_active from mine m
    join securities s on m.kind = 'stock' and lower(s.ticker::text) = m.key
  ),
  -- The company a followed ticker belongs to: by its security with a page (is_active) when there
  -- is one, otherwise by any. Then every security of that company.
  stock_secs as (
    select key, id from named
    union
    select n.key, s.id from named n join securities s on s.company_id = n.company_id
     where n.is_active or not exists (select 1 from named a where a.key = n.key and a.is_active)
  ),
  seen as (select coalesce((select last_seen_feed_at from accounts where id = app_user_id()), now()) as at),
  hits as (
    select t.id, m.kind, m.key from mine m
    join people p on m.kind in ('member', 'insider') and p.slug = m.key
    join transactions t on t.person_id = p.id
    union all
    select t.id, 'stock', s.key from stock_secs s
    join transactions t on t.security_id = s.id
    union all
    select t.id, m.kind, m.key from mine m
    join companies c on m.kind = 'company' and c.slug = m.key
    join securities s on s.company_id = c.id
    join transactions t on t.security_id = s.id
  )
  select distinct on (t.id)
         t.id, h.kind, h.key,
         f.created_at > (select at from seen) and t.disclosed_at >= current_date - 30,
         t.disclosed_at, t.txn_date,
         t.side::text, t.txn_code, t.is_derivative, t.amount_low, t.amount_high, t.shares, t.price, t.owner_type,
         p.full_name, p.slug::text, s.ticker::text, s.name, f.source::text, f.source_url, f.created_at
  from hits h
  join transactions t on t.id = h.id
  join filings f on f.id = t.filing_id and f.is_published
  left join people p on p.id = t.person_id
  left join securities s on s.id = t.security_id
  where t.disclosed_at >= current_date - 365
  order by t.id
$$;

create or replace function public_watchlist(p_slug text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with w as (select id, name, updated_at from watchlists where share_slug = p_slug and is_public),
  items as (select i.kind, i.key, i.label, i.created_at from watchlist_items i join w on w.id = i.watchlist_id),
  named as (
    select m.key, s.id, s.company_id, s.is_active from items m
    join securities s on m.kind = 'stock' and lower(s.ticker::text) = m.key
  ),
  stock_secs as (
    select id from named
    union
    select s.id from named n join securities s on s.company_id = n.company_id
     where n.is_active or not exists (select 1 from named a where a.key = n.key and a.is_active)
  ),
  hits as (
    select t.id from items m join people p on m.kind in ('member', 'insider') and p.slug = m.key
    join transactions t on t.person_id = p.id
    union
    select t.id from stock_secs s join transactions t on t.security_id = s.id
    union
    select t.id from items m join companies c on m.kind = 'company' and c.slug = m.key
    join securities s on s.company_id = c.id join transactions t on t.security_id = s.id
  ),
  recent as (
    select t.id as txn_id, t.disclosed_at, t.txn_date, t.side::text as side, t.txn_code, t.is_derivative,
           t.amount_low, t.amount_high, t.shares, t.price, t.owner_type, p.full_name as person_name,
           p.slug::text as person_slug, s.ticker::text as ticker, s.name as security_name,
           f.source::text as source, f.source_url
    from hits h join transactions t on t.id = h.id
    join filings f on f.id = t.filing_id and f.is_published
    left join people p on p.id = t.person_id left join securities s on s.id = t.security_id
    where t.disclosed_at >= current_date - 90
    order by t.disclosed_at desc, t.id desc limit 100
  )
  select case when not exists (select 1 from w) then null else jsonb_build_object(
    'name', (select name from w),
    'updated_at', (select updated_at from w),
    'items', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'key', key, 'label', label) order by created_at desc) from items), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(to_jsonb(r)) from recent r), '[]'::jsonb)
  ) end
$$;
