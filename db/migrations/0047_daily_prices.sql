-- 0047: price plumbing with no provider yet (swing tool, items 6, 9, 10 and 21).
--
-- The owner has not chosen a price data provider (licences differ). These tables are what any
-- provider fills, through one adapter (ingest/src/lib/priceprovider.ts) and the source
-- `prices_daily`. Nothing on the site reads them while the switch is off. The old table
-- security_prices (Twelve Data rows, licence forbids display) is not read or changed.
--
-- daily_prices holds prices AS TRADED (unadjusted), in the listing's currency (US listings only
-- for now). Splits and dividends are in price_actions and are applied when a figure is worked out
-- (shared/src/prices.ts), never written back. A split's `ratio` is new shares per old share (4 for
-- a 4-for-1); a cash dividend's `amount` is dollars per share. `ads_ratio` is ordinary shares in
-- one US-listed share (TSM: 5), null for an ordinary US stock.
--
-- Access (rules of 0022 and 0023): row-level security on, no policy and no grant to anon or
-- authenticated, so the tables are closed to the API. The read-only build role `site_build` may
-- read them. app_settings 'prices_enabled' (table of 0025) is the database-side switch for
-- showing prices; it starts false. Idempotent.

create table if not exists daily_prices (
  security_id bigint not null references securities(id) on delete cascade,
  day         date not null,
  open        numeric,
  high        numeric,
  low         numeric,
  close       numeric,
  volume      bigint,
  source      text not null,
  loaded_at   timestamptz not null default now(),
  primary key (security_id, day)
);

create table if not exists price_actions (
  id          bigserial primary key,
  security_id bigint not null references securities(id) on delete cascade,
  ex_date     date not null,
  kind        text not null check (kind in ('split', 'dividend', 'symbol_change', 'delisting')),
  ratio       numeric,
  amount      numeric,
  old_symbol  text,
  new_symbol  text,
  source      text not null,
  unique (security_id, ex_date, kind)
);

create table if not exists security_facts (
  security_id        bigint primary key references securities(id) on delete cascade,
  market_cap         numeric,
  shares_outstanding numeric,
  ads_ratio          numeric,
  as_of              date,
  source             text not null,
  updated_at         timestamptz not null default now()
);

create table if not exists earnings_dates (
  security_id bigint not null references securities(id) on delete cascade,
  day         date not null,
  is_estimate boolean not null,
  time_of_day text,
  source      text not null,
  fetched_at  timestamptz not null default now(),
  primary key (security_id, day)
);

alter table daily_prices enable row level security;
alter table price_actions enable row level security;
alter table security_facts enable row level security;
alter table earnings_dates enable row level security;

revoke all on daily_prices from anon, authenticated;
revoke all on price_actions from anon, authenticated;
revoke all on security_facts from anon, authenticated;
revoke all on earnings_dates from anon, authenticated;

insert into app_settings (key, value) values ('prices_enabled', 'false'::jsonb) on conflict (key) do nothing;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'site_build') then
    grant select on daily_prices to site_build;
    grant select on price_actions to site_build;
    grant select on security_facts to site_build;
    grant select on earnings_dates to site_build;
  end if;
end $$;
