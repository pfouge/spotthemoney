-- 0051: independent expenditures carry the election cycle they were loaded for.
--
-- Until 2027-01-01 every row was loaded by asking the FEC for the 2026 cycle, the table had no
-- cycle column, and the pages took "the cycle" from the newest spending date. From the first
-- row of the next cycle that label would have moved to 2028 while every total still held the 2026
-- money. The job now stores the cycle it asked for, and the pages total one cycle at a time.
--
-- Backfill: rows loaded before 2027-01-01 (UTC) were all loaded for the 2026 cycle. Rows loaded on
-- or after that day and before this migration came from runs that asked for the 2028 cycle.
-- No row is changed otherwise, nothing is deleted. Grants are unchanged (column only). Idempotent.

alter table independent_expenditures add column if not exists cycle int;

update independent_expenditures
   set cycle = case when loaded_at < timestamptz '2027-01-01 00:00:00+00' then 2026 else 2028 end
 where cycle is null;

create index if not exists independent_expenditures_cycle_idx on independent_expenditures (cycle);
