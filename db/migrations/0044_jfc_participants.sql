-- 0044: joint fundraising committees (JFCs), read from the JFC side.
--
-- WHY. 0043 looked for a member's JFCs in /committee/{id}/ -> jfc_committee. The live OpenFEC
-- answer does not carry that key there (294 principal committees asked, key seen 0 times). The
-- list of participants IS on the JFC's own record: /committee/{jfc}/history/{cycle}/ ->
-- results[0].jfc_committee[{ joint_committee_id, joint_committee_name }]. fec_member_committees
-- now lists every JFC (/committees/?designation=J), reads each one's participants into
-- jfc_participants, and derives the member_committees rows of role 'jfc' with SQL: a JFC counts
-- for a member when one of its participants is a committee already stored for that member as
-- 'principal' or 'leadership'. Links go through FEC committee ids only, never names.
--
--   jfc_participants   one row per JFC, participant committee and cycle, as the FEC lists them.
--   jfc_checked        when each JFC and cycle was last read and how it ended:
--                      ok (participants read, possibly none), not_found (HTTP 404),
--                      no_record (an answer with no results).
--
-- Closed to the API roles like 0043 (rule of 0022: a new table is closed until granted by name;
-- none is granted). The read-only build role site_build may read them. Idempotent.

create table if not exists jfc_participants (
  jfc_fec_id         text    not null,
  participant_fec_id text    not null,
  participant_name   text,
  cycle              integer not null,
  primary key (jfc_fec_id, participant_fec_id, cycle)
);

create index if not exists jfc_participants_participant_idx on jfc_participants (participant_fec_id);

create table if not exists jfc_checked (
  jfc_fec_id   text        not null,
  cycle        integer     not null,
  checked_at   timestamptz not null default now(),
  status       text        not null check (status in ('ok', 'not_found', 'no_record')),
  participants integer     not null default 0,
  primary key (jfc_fec_id, cycle)
);

-- The 0043 scan wrote role 'jfc' rows from a field the FEC does not return. None exist in
-- production; remove any so the next run derives them from the participant lists.
delete from member_committees where role = 'jfc';

alter table jfc_participants enable row level security;
alter table jfc_checked enable row level security;

revoke all on jfc_participants from anon, authenticated;
revoke all on jfc_checked from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'site_build') then
    grant select on jfc_participants to site_build;
    grant select on jfc_checked to site_build;
  end if;
end $$;
