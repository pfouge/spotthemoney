-- 0050: older insider filings, stored and labelled, shown nowhere (scope 'history').
--
-- A history filing is a Form 4 FILED BEFORE FORM4_FLOOR (shared/src/floor.ts), for any company,
-- tracked or not, loaded by sec_form4_bulk with BULK_SCOPE=history for the strategy tester. It is
-- never published. The date floor alone would hide it from most readers today, but the floor is a
-- parameter of the od_* functions and may move, so every reader excludes the scope itself.
--   filings.scope           gains 'history'; a history filing can never be is_published
--   publish_approved_filings, site_filings, site_people, od_vis, od_person_visible, od_insider,
--   od_company              changed so that a history row, or a person or company known only from
--                           history rows, does not exist for them. Bodies are otherwise those of
--                           0009, 0019, 0020, 0023 and 0041.
--   od_current_names()      trigger: a company or person first created by a history load takes the
--                           current name (and ticker) when a newer filing arrives.
-- The history loader creates no securities and no insider roles, so od_stock, od_home_ticker,
-- site_securities, site_person_roles and promote_market_scope() need no change.
--
-- Idempotent.

alter table filings drop constraint if exists filings_scope_check;
alter table filings add constraint filings_scope_check check (scope in ('tracked', 'market', 'history'));
alter table filings drop constraint if exists filings_history_unpublished_check;
alter table filings add constraint filings_history_unpublished_check check (scope <> 'history' or not is_published);

-- ── publishing ──────────────────────────────────────────────────────────────────────────────
create or replace function publish_approved_filings() returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
    n integer;
begin
    update filings f
       set is_published = true
      from publish_gates g
     where g.source = f.source
       and not f.is_published
       and f.scope <> 'history'
       and f.review in ('auto_approved', 'approved')
       and f.confidence >= 0.9;
    get diagnostics n = row_count;
    return n;
end $$;
revoke execute on function publish_approved_filings() from public, anon, authenticated;

-- ── site views (column lists unchanged) ─────────────────────────────────────────────────────
create or replace view site_filings with (security_invoker = true) as
    select f.* from filings f
     where not (f.source = 'sec_form4' and f.scope in ('market', 'history'));

create or replace view site_people with (security_invoker = true) as
    select p.* from people p
     where not (
         exists (select 1 from filings f where f.filer_person_id = p.id and f.source = 'sec_form4' and f.scope in ('market', 'history'))
         and not exists (select 1 from filings f where f.filer_person_id = p.id and not (f.source = 'sec_form4' and f.scope in ('market', 'history')))
     );

-- ── on-demand pages and market sitemaps ─────────────────────────────────────────────────────
create or replace function od_vis(t_review review_status, t_conf numeric, f_source filing_source, f_review review_status, f_conf numeric,
                                  f_filed timestamptz, f_pub boolean, f_scope text, p_any boolean, p_floor date)
returns boolean language sql immutable as $$
  select f_source = 'sec_form4'
     and t_review in ('auto_approved', 'approved') and t_conf >= 0.9
     and f_review in ('auto_approved', 'approved') and f_conf >= 0.9
     and f_filed is not null and (f_filed at time zone 'UTC')::date >= p_floor
     and f_scope <> 'history'
     and case when p_any then f_scope <> 'market' else f_pub end
$$;

create or replace function od_person_visible(p_id bigint) returns boolean language sql stable as $$
  select not (
    exists (select 1 from filings f where f.filer_person_id = p_id and f.source = 'sec_form4' and f.scope in ('market', 'history'))
    and not exists (select 1 from filings f where f.filer_person_id = p_id and not (f.source = 'sec_form4' and f.scope in ('market', 'history')))
  )
$$;

create or replace function od_insider(p_slug text, p_any boolean default false, p_floor date default '2025-10-01')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp set timezone = 'UTC' set enable_hashjoin = off set enable_mergejoin = off as $$
declare
  v_p people%rowtype; v_static boolean; v_ids bigint[]; v_peer bigint[]; v_total int; v_stats jsonb; v_roles jsonb; v_colleagues jsonb; v_cids bigint[];
begin
  p_any := p_any and session_user <> 'authenticator';
  select * into v_p from people where slug = p_slug::citext;
  if not found then return null; end if;
  if exists (select 1 from person_roles r where r.person_id = v_p.id and r.role_kind = 'congress') then return null; end if;
  -- the static build makes a page for a person who is in site_people and holds an insider role in site_person_roles
  v_static := od_person_visible(v_p.id) and exists (
    select 1 from person_roles r where r.person_id = v_p.id and r.role_kind = 'insider'
       and (r.company_id is null or exists (select 1 from companies c where c.id = r.company_id and c.tracked)));
  if p_any <> v_static then return null; end if;
  if not p_any and not exists (select 1 from filings f where f.filer_person_id = v_p.id and f.source = 'sec_form4' and f.scope <> 'history') then return null; end if;

  select count(*)::int into v_total from transactions t join filings f on f.id = t.filing_id
   where t.person_id = v_p.id and od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor);
  select coalesce(array_agg(id order by ord), '{}') into v_ids from (
    select t.id, row_number() over (order by coalesce(t.disclosed_at, (f.filed_at at time zone 'UTC')::date) desc, t.id desc) as ord
      from transactions t join filings f on f.id = t.filing_id
     where t.person_id = v_p.id and od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor)
     order by 2 limit 400) x;
  -- other filers' rows that could repeat one of these (same security, date, code and share count)
  select coalesce(array_agg(x.id), '{}') into v_peer from (
    select distinct t2.id
      from (select t.security_id, t.txn_date, t.txn_code, t.shares from transactions t where t.id = any (v_ids)) k
      join transactions t2 on t2.security_id = k.security_id and t2.txn_date = k.txn_date and t2.txn_code is not distinct from k.txn_code and t2.shares = k.shares
      join filings f2 on f2.id = t2.filing_id
     where t2.person_id is distinct from v_p.id
       and od_vis(t2.review, t2.confidence, f2.source, f2.review, f2.confidence, f2.filed_at, f2.is_published, f2.scope, p_any, p_floor)
     limit 2000) x;

  select jsonb_build_object(
      'rowCount', v_total,
      'filingCount', count(*), 'firstFiledAt', min(f.filed_at)::text, 'lastFiledAt', max(f.filed_at)::text,
      'newestUrl', (array_agg(f.source_url order by f.filed_at desc, f.id desc))[1])
    into v_stats
    from filings f where f.filer_person_id = v_p.id
     and od_vis('auto_approved', 1, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor);

  -- insider roles, in role order (the first is the one the page names)
  select coalesce(jsonb_agg(jsonb_build_object('companyId', r.company_id, 'title', r.officer_title, 'isDirector', r.is_director,
           'company', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug::text, 'ticker', c.primary_ticker::text, 'cik', c.cik) end) order by r.id), '[]'::jsonb),
         coalesce(array_agg(r.company_id) filter (where r.company_id is not null), '{}')
    into v_roles, v_cids
    from person_roles r left join companies c on c.id = r.company_id
   where r.person_id = v_p.id and r.role_kind = 'insider'
     and (not p_any or r.company_id is null or c.tracked);

  -- other insiders at the same companies, most rows first
  select coalesce(jsonb_agg(jsonb_build_array(c.id, c.full_name, c.slug::text, c.title, c.dir, c.n) order by c.n desc, c.full_name), '[]'::jsonb) into v_colleagues from (
    select o.id, o.full_name, o.slug, x.n, r1.officer_title as title, r1.is_director as dir
      from (select distinct r.person_id as id from person_roles r where r.company_id = any (v_cids) and r.role_kind = 'insider' and r.person_id <> v_p.id) k
      join people o on o.id = k.id
      cross join lateral (select count(*)::int as n from transactions t join filings f on f.id = t.filing_id
                           where t.person_id = o.id and od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor)) x
      left join lateral (select pr.officer_title, pr.is_director from person_roles pr where pr.person_id = o.id and pr.role_kind = 'insider'
                          and (not p_any or pr.company_id is null or exists (select 1 from companies c2 where c2.id = pr.company_id and c2.tracked)) order by pr.id limit 1) r1 on true
     where x.n > 0 and o.slug is not null and (not p_any or od_person_visible(o.id))
     order by x.n desc, o.full_name limit 60) c;

  return od_pack(v_ids, v_peer, 150, p_any, p_floor) || jsonb_build_object(
    'kind', 'insider', 'entity', jsonb_build_object('id', v_p.id, 'name', v_p.full_name, 'slug', v_p.slug::text, 'cik', v_p.cik),
    'roles', v_roles, 'stats', v_stats, 'truncated', v_total > 400, 'colleagues', v_colleagues);
end $$;

create or replace function od_company(p_slug text, p_any boolean default false, p_floor date default '2025-10-01')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp set timezone = 'UTC' set enable_hashjoin = off set enable_mergejoin = off as $$
declare
  v_c companies%rowtype; v_secs bigint[]; v_ids bigint[]; v_total int; v_stats jsonb; v_list jsonb; v_insiders int; v_home text;
begin
  p_any := p_any and session_user <> 'authenticator';
  select * into v_c from companies where slug = p_slug::citext;
  if not found then return null; end if;
  if p_any <> v_c.tracked then return null; end if;
  -- 0050: a company known only from history filings has no page
  if not v_c.tracked and exists (select 1 from filings f where f.filer_company_id = v_c.id and f.scope = 'history')
     and not exists (select 1 from filings f where f.filer_company_id = v_c.id and f.scope <> 'history') then return null; end if;
  select coalesce(array_agg(s.id order by s.id), '{}') into v_secs from securities s where s.company_id = v_c.id and (not p_any or s.is_active);

  select count(*)::int into v_total from transactions t join filings f on f.id = t.filing_id
   where t.security_id = any (v_secs) and od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor);
  select coalesce(array_agg(id order by ord), '{}') into v_ids from (
    select t.id, row_number() over (order by coalesce(t.disclosed_at, (f.filed_at at time zone 'UTC')::date) desc, t.id desc) as ord
      from transactions t join filings f on f.id = t.filing_id
     where t.security_id = any (v_secs) and od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor)
     order by 2 limit 2500) x;

  select jsonb_build_object('rowCount', v_total, 'filingCount', count(distinct t.filing_id), 'firstFiledAt', min(f.filed_at)::text, 'lastFiledAt', max(f.filed_at)::text,
         'newestUrl', (array_agg(f.source_url order by f.filed_at desc, f.id desc))[1])
    into v_stats from transactions t join filings f on f.id = t.filing_id
   where t.security_id = any (v_secs) and od_vis(t.review, t.confidence, f.source, f.review, f.confidence, f.filed_at, f.is_published, f.scope, p_any, p_floor);
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'ticker', s.ticker::text, 'type', s.type::text, 'name', s.name) order by s.id), '[]'::jsonb) into v_list from securities s where s.id = any (v_secs);
  -- people holding an insider role here (static: role holders who are in site_people)
  select count(distinct r.person_id)::int into v_insiders from person_roles r
   where r.company_id = v_c.id and r.role_kind = 'insider' and (not p_any or od_person_visible(r.person_id));

  -- One page per company (0041): the ticker page that shows this company, when its home ticker's
  -- page is this company's (the Worker answers 301 to it).
  if not p_any then
    v_home := od_home_ticker(v_c.id);
    if v_home is not null and (select s.company_id from securities s where lower(s.ticker::text) = lower(v_home) order by (s.type = 'equity') desc, s.id limit 1) is distinct from v_c.id then v_home := null; end if;
  end if;

  return od_pack(v_ids, '{}', 150, p_any, p_floor) || jsonb_build_object(
    'kind', 'company', 'entity', jsonb_build_object('id', v_c.id, 'name', v_c.name, 'slug', v_c.slug::text, 'cik', v_c.cik, 'ticker', v_c.primary_ticker::text),
    'siblings', v_list, 'insiderCount', v_insiders, 'stats', v_stats, 'truncated', v_total > 2500, 'homeTicker', lower(v_home));
end $$;

-- create or replace keeps grants; stated so the file stands alone.
revoke execute on function od_vis(review_status, numeric, filing_source, review_status, numeric, timestamptz, boolean, text, boolean, date) from public, anon, authenticated;
revoke execute on function od_person_visible(bigint) from public, anon, authenticated;
revoke execute on function od_insider(text, boolean, date), od_company(text, boolean, date) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on site_filings, site_people from anon;
    grant execute on function od_insider(text, boolean, date), od_company(text, boolean, date) to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on site_filings, site_people from authenticated;
    grant execute on function od_insider(text, boolean, date), od_company(text, boolean, date) to authenticated;
  end if;
end $$;

-- ── current names ───────────────────────────────────────────────────────────────────────────
-- The market loaders insert companies and people "if missing", so one first created from a history
-- filing would keep that old name, and no ticker, for good. Before a newer filing is stored for a
-- company or person whose only filings are history, take the name as this filing states it.
create or replace function od_current_names() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare v_name text; v_ticker text;
begin
  if new.filer_company_id is not null
     and exists (select 1 from filings f where f.filer_company_id = new.filer_company_id and f.scope = 'history')
     and not exists (select 1 from filings f where f.filer_company_id = new.filer_company_id and f.scope <> 'history') then
    v_name := nullif(new.payload->'issuer'->>'name', '');
    v_ticker := (regexp_split_to_array(upper(btrim(coalesce(new.payload->'issuer'->>'ticker', ''))), '[,;/[:space:]]+'))[1];
    if v_ticker !~ '^[A-Z][A-Z0-9.-]{0,9}$' or v_ticker in ('NONE', 'NA', 'NULL') then v_ticker := null; end if;
    update companies set name = coalesce(v_name, name), primary_ticker = coalesce(v_ticker, primary_ticker::text), updated_at = now()
     where id = new.filer_company_id and not tracked;
  end if;
  if new.filer_person_id is not null
     and exists (select 1 from filings f where f.filer_person_id = new.filer_person_id and f.scope = 'history')
     and not exists (select 1 from filings f where f.filer_person_id = new.filer_person_id and f.scope <> 'history') then
    update people set full_name = coalesce(nullif(new.payload->'owner'->>'name', ''), full_name) where id = new.filer_person_id;
  end if;
  return new;
end $$;
revoke execute on function od_current_names() from public, anon, authenticated;

drop trigger if exists filings_current_names on filings;
create trigger filings_current_names before insert on filings
  for each row when (new.scope <> 'history' and new.source = 'sec_form4') execute function od_current_names();
