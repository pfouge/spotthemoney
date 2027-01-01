-- 0049: saved screens on the stock screener (item 15) and the trade journal (item 22).
--
--   saved_screens     a name and the screener's address hash, per account (at most 20); alert = email
--                     new matches in the morning email (built, off: app_settings 'alerts_enabled')
--   journal_entries   a private notebook of trades, per account (at most 500)
--
-- Access, as in 0025: row-level security on, NO policy and no grant to the API roles, so neither
-- table can be read or written directly by anyone, signed in or not. Everything goes through
-- definer-rights functions that take the caller from the WorkOS token (app_require_user) and name
-- that account in every statement: one user can never reach another's rows, whatever id is sent.
-- site_build (0023 gives it select on every new table, and it bypasses row-level security) is
-- revoked from both. Deleting an account (account_delete, 0017) deletes the rows through the
-- foreign keys. No sharing and no public function.
--
-- (db/migrate.mjs runs each file inside one transaction.)

create table saved_screens (
    id          uuid primary key default gen_random_uuid(),
    account_id  text not null references accounts(id) on delete cascade,
    name        text not null check (length(btrim(name)) between 1 and 60 and name !~ '[[:cntrl:]]'),
    -- the part of the screener's address after /screener/: "" or "#key=value&…"
    screen      text not null check (length(screen) <= 500 and screen ~ '^(#[A-Za-z0-9*._%+&=-]+)?$'),
    alert       boolean not null default false,
    alert_since timestamptz,                    -- matches made public before this day are not "new"
    created_at  timestamptz not null default now()
);
create unique index saved_screens_name_idx on saved_screens (account_id, lower(name));
alter table saved_screens enable row level security;

create table journal_entries (
    id           uuid primary key default gen_random_uuid(),
    account_id   text not null references accounts(id) on delete cascade,
    ticker       text not null check (ticker ~ '^[A-Z0-9.-]{1,12}$'),
    side         text not null default 'long' check (side in ('long', 'short')),
    entry_date   date not null check (entry_date between date '1990-01-01' and date '2100-01-01'),
    -- "< 1e12" also refuses NaN and Infinity, which numeric accepts and counts as greater than 0
    entry_price  numeric not null check (entry_price > 0 and entry_price < 1e12),
    shares       numeric not null check (shares > 0 and shares < 1e12),
    stop_price   numeric check (stop_price > 0 and stop_price < 1e12),
    target_price numeric check (target_price > 0 and target_price < 1e12),
    exit_date    date check (exit_date <= date '2100-01-01'),
    exit_price   numeric check (exit_price > 0 and exit_price < 1e12),
    notes        text not null default '' check (length(notes) <= 2000),
    source_kind  text check (source_kind in ('setup', 'filing', 'screen', 'other')),
    -- a page on this site, or an official filing
    source_ref   text check (length(source_ref) <= 300 and
                   (source_ref ~ '^/(?!/)[A-Za-z0-9._~!$&''()*+,;=:@%/?#-]*$'
                    or source_ref ~ '^https://([a-z0-9-]+\.)*(sec|house|senate)\.gov(/[A-Za-z0-9._~!$&''()*+,;=:@%/?#-]*)?$')),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    check ((exit_date is null) = (exit_price is null)),
    check (exit_date >= entry_date)
);
create index journal_entries_account_idx on journal_entries (account_id, entry_date desc);
alter table journal_entries enable row level security;

-- ── saved screens ───────────────────────────────────────────────────────────────────────────
create function screens_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user();
begin
  return jsonb_build_object(
    'available', alerts_enabled(),
    'screens', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'screen', s.screen, 'alert', s.alert, 'created_at', s.created_at)
                                          order by s.created_at, s.id)
                         from saved_screens s where s.account_id = uid), '[]'::jsonb));
end $$;

-- A pending morning email that only screens asked for must not go out once the last screen
-- alert is off. Internal: no API role may call it.
create function screen_alerts_tidy(p_account text) returns void
language sql set search_path = public, pg_temp as $$
  update alert_outbox o set status = 'cancelled'
   where o.account_id = p_account and o.kind = 'digest_morning' and o.status = 'pending'
     and not exists (select 1 from saved_screens s where s.account_id = p_account and s.alert)
     and not exists (select 1 from alert_prefs p where p.account_id = p_account and p.digest = 'morning')
$$;

-- Turning an alert on needs the database switch and an address; turning it off always works.
create function screen_alert(p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user();
begin
  if not exists (select 1 from saved_screens where id = p_id and account_id = uid) then
    raise exception 'No such saved screen.' using errcode = 'P0002';
  end if;
  if coalesce(p_on, false) then
    if not alerts_enabled() then raise exception 'Email alerts are not available yet.' using errcode = 'P0001'; end if;
    if not exists (select 1 from accounts a where a.id = uid and nullif(btrim(a.email), '') is not null) then
      raise exception 'Your account has no email address on file.' using errcode = 'P0001';
    end if;
    -- the row holds the unsubscribe code every email needs; its digest choice is not changed
    insert into alert_prefs (account_id) values (uid) on conflict (account_id) do nothing;
    update alert_prefs set unsubscribed_at = null, updated_at = now() where account_id = uid;
    update saved_screens set alert_since = case when alert then alert_since else now() end, alert = true
     where id = p_id and account_id = uid;
  else
    perform 1 from alert_prefs where account_id = uid for update;
    update saved_screens set alert = false where id = p_id and account_id = uid;
    perform screen_alerts_tidy(uid);
  end if;
  return screens_list();
end $$;

-- The same name replaces. p_alert null keeps what the screen had.
create function screen_save(p_name text, p_screen text, p_alert boolean default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user(); v_name text := btrim(coalesce(p_name, '')); v_screen text := coalesce(p_screen, ''); v_id uuid;
begin
  if length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Give the screen a name of 1 to 60 characters.' using errcode = 'P0001';
  end if;
  if length(v_screen) > 500 or v_screen !~ '^(#[A-Za-z0-9*._%+&=-]+)?$' then
    raise exception 'That screen cannot be saved.' using errcode = 'P0001';
  end if;
  perform account_touch(null);
  perform pg_advisory_xact_lock(hashtextextended('saved_screens:' || uid, 0));
  select id into v_id from saved_screens where account_id = uid and lower(name) = lower(v_name);
  if v_id is null then
    if (select count(*) from saved_screens where account_id = uid) >= 20 then
      raise exception 'You can save up to 20 screens.' using errcode = 'P0001';
    end if;
    insert into saved_screens (account_id, name, screen) values (uid, v_name, v_screen) returning id into v_id;
  else
    -- a changed screen starts its "new matches" clock again
    update saved_screens set name = v_name, screen = v_screen,
           alert_since = case when alert and screen <> v_screen then now() else alert_since end
     where id = v_id and account_id = uid;
  end if;
  if p_alert is not null then perform screen_alert(v_id, p_alert); end if;
  return screens_list();
end $$;

create function screen_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user();
begin
  perform 1 from alert_prefs where account_id = uid for update;
  delete from saved_screens where id = p_id and account_id = uid;
  if not found then raise exception 'No such saved screen.' using errcode = 'P0002'; end if;
  perform screen_alerts_tidy(uid);
  return screens_list();
end $$;

-- "Off" in the digest control and the unsubscribe link of any email (alert_save, alert_unsubscribe:
-- both write digest = 'off', even when it was off already) turn every screen alert off too.
create function screen_alerts_off() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update saved_screens set alert = false where account_id = new.account_id and alert;
  return null;
end $$;
create trigger alert_prefs_screens_off after update of digest on alert_prefs
  for each row when (new.digest = 'off') execute function screen_alerts_off();

-- ── trade journal ───────────────────────────────────────────────────────────────────────────
create function journal_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user();
begin
  return jsonb_build_object('entries', coalesce((
    select jsonb_agg(to_jsonb(j) - 'account_id' order by j.entry_date desc, j.created_at desc, j.id)
      from journal_entries j where j.account_id = uid), '[]'::jsonb));
end $$;

-- Insert (no id) or update the caller's own entry. Everything is checked again here, because the
-- function can be called without the Worker.
create function journal_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid text := app_require_user();
  k text; v text;
  v_id uuid;
  v_ticker text; v_side text; v_notes text; v_kind text; v_ref text;
  v_entry date; v_exit date;
  v_price numeric; v_shares numeric; v_stop numeric; v_target numeric; v_exit_price numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save.' using errcode = 'P0001'; end if;

  v := nullif(p ->> 'id', '');
  if v is not null then
    if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'No such entry.' using errcode = 'P0002'; end if;
    v_id := v::uuid;
  end if;

  v_ticker := upper(btrim(coalesce(p ->> 'ticker', '')));
  if v_ticker !~ '^[A-Z0-9.-]{1,12}$' then raise exception 'Enter a ticker of up to 12 letters, digits, dots or dashes.' using errcode = 'P0001'; end if;
  v_side := coalesce(nullif(p ->> 'side', ''), 'long');
  if v_side not in ('long', 'short') then raise exception 'Choose long or short.' using errcode = 'P0001'; end if;

  -- plain decimals only: no NaN, Infinity, exponent or sign
  foreach k in array array['entry_price', 'shares', 'stop_price', 'target_price', 'exit_price'] loop
    v := nullif(btrim(p ->> k), '');
    if v is not null and (v !~ '^[0-9]{1,12}(\.[0-9]{1,8})?$' or v::numeric <= 0) then
      raise exception 'Prices and shares must be numbers above zero.' using errcode = 'P0001';
    end if;
  end loop;
  foreach k in array array['entry_date', 'exit_date'] loop
    v := nullif(p ->> k, '');
    if v is not null then
      if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Enter dates as year-month-day.' using errcode = 'P0001'; end if;
      begin
        if v::date < date '1990-01-01' or v::date > current_date + 1 then
          raise exception 'A date must be between 1990 and today.' using errcode = 'P0001';
        end if;
      exception when datetime_field_overflow or invalid_datetime_format then
        raise exception 'That date does not exist.' using errcode = 'P0001';
      end;
    end if;
  end loop;
  v_price := nullif(btrim(p ->> 'entry_price'), '')::numeric;
  v_shares := nullif(btrim(p ->> 'shares'), '')::numeric;
  v_stop := nullif(btrim(p ->> 'stop_price'), '')::numeric;
  v_target := nullif(btrim(p ->> 'target_price'), '')::numeric;
  v_exit_price := nullif(btrim(p ->> 'exit_price'), '')::numeric;
  v_entry := nullif(p ->> 'entry_date', '')::date;
  v_exit := nullif(p ->> 'exit_date', '')::date;
  if v_entry is null or v_price is null or v_shares is null then
    raise exception 'Entry date, entry price and shares are needed.' using errcode = 'P0001';
  end if;
  if (v_exit is null) <> (v_exit_price is null) then raise exception 'Give both the exit date and the exit price, or neither.' using errcode = 'P0001'; end if;
  if v_exit < v_entry then raise exception 'The exit date cannot be before the entry date.' using errcode = 'P0001'; end if;

  v_notes := coalesce(p ->> 'notes', '');
  if length(v_notes) > 2000 then raise exception 'Notes can be up to 2,000 characters.' using errcode = 'P0001'; end if;
  v_kind := nullif(p ->> 'source_kind', '');
  if v_kind is not null and v_kind not in ('setup', 'filing', 'screen', 'other') then raise exception 'Unknown source type.' using errcode = 'P0001'; end if;
  v_ref := nullif(btrim(p ->> 'source_ref'), '');
  if v_ref is not null and (length(v_ref) > 300 or not (v_ref ~ '^/(?!/)[A-Za-z0-9._~!$&''()*+,;=:@%/?#-]*$'
       or v_ref ~ '^https://([a-z0-9-]+\.)*(sec|house|senate)\.gov(/[A-Za-z0-9._~!$&''()*+,;=:@%/?#-]*)?$')) then
    raise exception 'The source must be a page on this site or an https address on sec.gov, house.gov or senate.gov.' using errcode = 'P0001';
  end if;

  if v_id is null then
    perform account_touch(null);
    perform pg_advisory_xact_lock(hashtextextended('journal_entries:' || uid, 0));
    if (select count(*) from journal_entries where account_id = uid) >= 500 then
      raise exception 'A journal can hold up to 500 entries.' using errcode = 'P0001';
    end if;
    insert into journal_entries (account_id, ticker, side, entry_date, entry_price, shares, stop_price, target_price, exit_date, exit_price, notes, source_kind, source_ref)
    values (uid, v_ticker, v_side, v_entry, v_price, v_shares, v_stop, v_target, v_exit, v_exit_price, v_notes, v_kind, v_ref);
  else
    update journal_entries set ticker = v_ticker, side = v_side, entry_date = v_entry, entry_price = v_price, shares = v_shares,
           stop_price = v_stop, target_price = v_target, exit_date = v_exit, exit_price = v_exit_price, notes = v_notes,
           source_kind = v_kind, source_ref = v_ref, updated_at = now()
     where id = v_id and account_id = uid;
    if not found then raise exception 'No such entry.' using errcode = 'P0002'; end if;
  end if;
  return journal_list();
end $$;

create function journal_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user();
begin
  delete from journal_entries where id = p_id and account_id = uid;
  if not found then raise exception 'No such entry.' using errcode = 'P0002'; end if;
  return journal_list();
end $$;

-- ── who may do what (0022: nothing is open until granted by name) ───────────────────────────
revoke all on saved_screens, journal_entries from public;
revoke execute on function screens_list(), screen_save(text, text, boolean), screen_delete(uuid), screen_alert(uuid, boolean),
  screen_alerts_tidy(text), screen_alerts_off(), journal_list(), journal_save(jsonb), journal_delete(uuid) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on saved_screens, journal_entries from %I', r);
      execute format('revoke execute on function screens_list(), screen_save(text, text, boolean), screen_delete(uuid), screen_alert(uuid, boolean), screen_alerts_tidy(text), screen_alerts_off(), journal_list(), journal_save(jsonb), journal_delete(uuid) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function screens_list(), screen_save(text, text, boolean), screen_delete(uuid), screen_alert(uuid, boolean),
      journal_list(), journal_save(jsonb), journal_delete(uuid) to authenticated;
  end if;
  -- the build role bypasses row-level security: it must hold nothing on the private tables
  if exists (select 1 from pg_roles where rolname = 'site_build') then
    revoke all on saved_screens, journal_entries from site_build;
  end if;
end $$;
