-- 0048: the morning email (item 12). An email before the US market opens on trading days, with
-- new setups and new trades on the pages an account follows. Nothing is switched on here: the
-- database switch (app_settings 'alerts_enabled', 0025) stays false and the site switch stays off.
--
--   alert_prefs.digest        also 'morning'; morning_setups and morning_followed say what is in it
--   alert_outbox              also kind 'digest_morning'; attempts counts the tries to send a row
--   setup_events              one row the first time a setup appears, so "new setup" has a meaning
--   alert_sent_items          what each account was already told, so nothing is emailed twice
--
-- Both new tables: row-level security on, no policy, no grant to the API roles. site_build (0023,
-- which gets select on new tables by default) gets nothing on alert_sent_items: it shows what an
-- account follows. Deleting an account deletes its rows through the foreign key.
--
-- (db/migrate.mjs runs each file inside one transaction.)

alter table alert_prefs drop constraint alert_prefs_digest_check;
alter table alert_prefs add constraint alert_prefs_digest_check check (digest in ('off', 'daily', 'weekly', 'morning'));
alter table alert_prefs add column morning_setups boolean not null default true;
alter table alert_prefs add column morning_followed boolean not null default true;

alter table alert_outbox drop constraint alert_outbox_kind_check;
alter table alert_outbox add constraint alert_outbox_kind_check check (kind in ('digest_daily', 'digest_weekly', 'digest_morning'));
alter table alert_outbox add column attempts int not null default 0;

create table setup_events (
    id           bigint generated always as identity primary key,
    setup_key    text not null unique check (length(setup_key) between 3 and 80),
    ticker       text not null,
    reasons      text[] not null,
    first_public date not null,                        -- newest filing date when the setup was first seen
    summary      jsonb not null,
    created_at   timestamptz not null default now(),
    last_seen_at timestamptz not null default now()    -- a setup that stays listed keeps its key
);
create index setup_events_ticker_idx on setup_events (ticker, last_seen_at desc);
alter table setup_events enable row level security;

create table alert_sent_items (
    account_id text not null references accounts(id) on delete cascade,
    item_key   text not null check (length(item_key) between 2 and 100),  -- 't<transaction id>' or 's:<setup_key>'
    sent_at    timestamptz not null default now(),
    primary key (account_id, item_key)
);
alter table alert_sent_items enable row level security;

-- ── functions ───────────────────────────────────────────────────────────────────────────────
create or replace function alert_state() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user();
begin
  return jsonb_build_object(
    'available',        alerts_enabled(),
    'email',            (select a.email from accounts a where a.id = uid),
    'digest',           coalesce((select p.digest from alert_prefs p where p.account_id = uid), 'off'),
    'morning_setups',   coalesce((select p.morning_setups from alert_prefs p where p.account_id = uid), true),
    'morning_followed', coalesce((select p.morning_followed from alert_prefs p where p.account_id = uid), true),
    'opted_in_at',      (select p.opted_in_at from alert_prefs p where p.account_id = uid),
    'unsubscribed_at',  (select p.unsubscribed_at from alert_prefs p where p.account_id = uid),
    'last_digest_at',   (select p.last_digest_at from alert_prefs p where p.account_id = uid));
end $$;

-- A new signature, so the old one is dropped first (two would make the one-argument call
-- ambiguous). The Worker's call with p_digest alone works through the defaults.
drop function alert_save(text);
create function alert_save(p_digest text, p_morning_setups boolean default null, p_morning_followed boolean default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid text := app_require_user(); v text := lower(btrim(coalesce(p_digest, '')));
begin
  if v not in ('off', 'daily', 'weekly', 'morning') then
    raise exception 'Choose off, daily, weekly or morning.' using errcode = '22023';
  end if;
  if v = 'off' then
    update alert_prefs set
      unsubscribed_at = case when digest <> 'off' then now() else unsubscribed_at end,
      digest = 'off', updated_at = now()
    where account_id = uid;
    update alert_outbox set status = 'cancelled' where account_id = uid and status = 'pending';
    return alert_state();
  end if;
  if not alerts_enabled() then
    raise exception 'Email alerts are not available yet.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from accounts a where a.id = uid and nullif(btrim(a.email), '') is not null) then
    raise exception 'Your account has no email address on file.' using errcode = 'P0001';
  end if;
  insert into alert_prefs (account_id, digest, opted_in_at, morning_setups, morning_followed)
  values (uid, v, now(), coalesce(p_morning_setups, true), coalesce(p_morning_followed, true))
  on conflict (account_id) do update set
    opted_in_at      = case when alert_prefs.digest = 'off' then now() else alert_prefs.opted_in_at end,
    last_digest_at   = case when alert_prefs.digest = 'off' then now() else alert_prefs.last_digest_at end,
    unsubscribed_at  = null,
    digest           = excluded.digest,
    morning_setups   = coalesce(p_morning_setups, alert_prefs.morning_setups),
    morning_followed = coalesce(p_morning_followed, alert_prefs.morning_followed),
    updated_at       = now();
  return alert_state();
end $$;

-- ── who may do what (0022: nothing is open until granted by name) ───────────────────────────
revoke all on setup_events, alert_sent_items from public;
revoke execute on function alert_state(), alert_save(text, boolean, boolean) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on setup_events, alert_sent_items from %I', r);
      execute format('revoke execute on function alert_save(text, boolean, boolean) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function alert_state(), alert_save(text, boolean, boolean) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'site_build') then
    revoke all on alert_sent_items from site_build;
  end if;
end $$;
