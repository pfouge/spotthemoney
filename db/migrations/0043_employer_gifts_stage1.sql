-- 0043: employer gifts to members of Congress, stage 1 (stored, not shown).
--
-- GOAL. Later stages rank companies by "people who list X as their employer gave members of
-- Congress $Y". The FEC publishes, per committee and election cycle, the totals of ITEMIZED
-- individual contributions grouped by the employer the donor stated (OpenFEC
-- /schedules/schedule_a/by_employer/). Unitemized contributions are not in it.
--
-- Three tables, all closed to the API roles (rules of 0022, 0023 and 0042):
--
--   member_committees      which FEC committees count as "a member's": the member's principal
--                          campaign committee, a leadership PAC the member sponsors, a joint
--                          fundraising committee (JFC) the member's committee takes part in.
--                          Links go through FEC ids only (candidate id, committee id), never names.
--                          `members_in_jfc` is how many members of Congress take part in that JFC
--                          (1 = the member can be credited; more = later stages must not credit).
--   employer_gift_totals   the FEC's totals, one row per committee, cycle and employer string
--                          exactly as the FEC returns it (cleaned of control characters only;
--                          never normalised: matching a string to a company is a later stage).
--   employer_gift_checked  when each committee and cycle was last read, how far (pages read of
--                          pages the FEC reports) and how it ended: complete, capped (the page
--                          cap stopped the read; a targeted pass is stage 2) or empty.
--
-- Nothing on the site reads these tables yet. Row-level security on, no policy, no grant to
-- anon or authenticated. The read-only build role `site_build` may read them (public data).
-- Idempotent.

create table if not exists member_committees (
  committee_fec_id text        not null,
  person_id        bigint      not null references people(id) on delete cascade,
  role             text        not null check (role in ('principal', 'leadership', 'jfc')),
  members_in_jfc   smallint    check (members_in_jfc is null or members_in_jfc >= 1),
  source           text        not null,       -- 'committees' (seeded), 'fec_sponsor', 'fec_jfc'
  checked_at       timestamptz,                -- principal rows: when the JFC scan last asked about it
  primary key (committee_fec_id, person_id)
);

create index if not exists member_committees_person_idx on member_committees (person_id);
create index if not exists member_committees_role_idx on member_committees (role);

create table if not exists employer_gift_totals (
  committee_fec_id text        not null,
  cycle            integer     not null,
  employer         text        not null,       -- as the FEC returns it
  total            numeric,                    -- US dollars; the FEC can return null
  count            integer,                    -- number of itemized contributions; can be null
  fetched_at       timestamptz not null default now(),
  primary key (committee_fec_id, cycle, employer)
);

create index if not exists employer_gift_totals_employer_idx on employer_gift_totals (cycle, employer);

create table if not exists employer_gift_checked (
  committee_fec_id text        not null,
  cycle            integer     not null,
  status           text        not null check (status in ('complete', 'capped', 'empty', 'partial')),
  pages_read       integer     not null default 0,
  pages_total      integer,                    -- pages the FEC reported for this committee and cycle
  rows             integer     not null default 0,
  checked_at       timestamptz not null default now(),
  primary key (committee_fec_id, cycle)
);

-- Principal campaign committees already linked to a member by FEC id (0040). Never replaced
-- later by this seed: a row that exists keeps its scan time.
insert into member_committees (committee_fec_id, person_id, role, members_in_jfc, source)
select c.fec_id, c.person_id, 'principal', null, 'committees'
  from committees c
 where c.fec_id is not null and c.person_id is not null
on conflict (committee_fec_id, person_id) do nothing;

alter table member_committees enable row level security;
alter table employer_gift_totals enable row level security;
alter table employer_gift_checked enable row level security;

revoke all on member_committees from anon, authenticated;
revoke all on employer_gift_totals from anon, authenticated;
revoke all on employer_gift_checked from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'site_build') then
    grant select on member_committees to site_build;
    grant select on employer_gift_totals to site_build;
    grant select on employer_gift_checked to site_build;
  end if;
end $$;
