-- 0045: remember when each committee's employer totals were last read in full.
--
-- WHY. employer_gift_checked.status is overwritten by every read. The weekly re-read of a committee
-- can stop on the job's time budget halfway through ("partial"). The stored rows stay whole (rows are
-- upserted, and only a full read deletes rows it did not see), but the page's gate counted only the
-- last status, so one stopped re-read would hide /employer-gifts/ until the next run. last_full_at is
-- set by every read that ended complete, capped or empty, and a partial read leaves it as it was. The
-- page is shown when every credited committee has a last_full_at for the cycle (or a full status).
-- Idempotent. No grant changes (0043's grants cover the table).

alter table employer_gift_checked add column if not exists last_full_at timestamptz;

update employer_gift_checked
   set last_full_at = checked_at
 where last_full_at is null and status in ('complete', 'capped', 'empty');
