-- 0052: two partial indexes on filings, so the site build stops reading the whole table.
--
-- Why. The older filings loaded on 2027-01-01 (scope 'history', about 930,000 rows) took the
-- table from 210,000 to 1.1 million rows and its heap from about 0.3 GB to 1.4 GB. No page reads
-- a history row, but every build query that filters filings by "not history" or by the site
-- views had no index to use and read the whole heap (25 queries a build; the database has 1 GB
-- of memory). The build went from 14 minutes to over 20.
--
-- What. Each index holds only the rows a page can show, with the columns the build's joins and
-- filters read, so those queries touch a few megabytes:
--   filings_live_idx  rows with scope <> 'history'. Serves every query through od_vis() (its
--                     inlined body states f_scope <> 'history') and every "scope = 'market'" query.
--   filings_site_idx  the rows of the site_filings view. Its predicate is the view's own WHERE
--                     clause, word for word: the planner uses a partial index only when it can
--                     prove the query implies the predicate, and an identical clause is the proof.
--                     IF THE VIEW'S WHERE CLAUSE EVER CHANGES, CHANGE THIS INDEX WITH IT.
--
-- No row is changed. Plain "create index" (the migration runner uses a transaction): writes to
-- filings wait while each index is built, about a minute each.

create index if not exists filings_live_idx
    on filings (id)
    include (source, scope, is_published, review, confidence, filed_at, filer_person_id, filer_company_id)
    where scope <> 'history';

create index if not exists filings_site_idx
    on filings (id)
    include (source, is_published, review, confidence, filed_at, filer_person_id, filer_company_id)
    where not (source = 'sec_form4' and scope in ('market', 'history'));

analyze filings;
