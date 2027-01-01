-- 0053: the "is this person on the static site" test stops reading filing rows.
--
-- od_person_visible(person) and the site_people view ask two things of a person's filings: is
-- there a Form 4 of scope market or history, and is there any filing that is not one. Both were
-- answered from filings_filer_person_idx (filer_person_id alone), so every test fetched the
-- person's filing rows to read source and scope. Since the older filings were loaded a person can
-- have hundreds of them, spread over a 1.4 GB table: the market insiders sitemap query, which makes
-- the test for every row it joins, waited on the disk for over 100 seconds.
--
-- An index on (filer_person_id, source, scope) holds all three columns the test reads, so it is
-- answered from the index. It replaces the old index: it starts with the same column, so every
-- lookup by filer (and the foreign key to people) uses it.
--
-- No row is changed.

create index if not exists filings_person_source_scope_idx on filings (filer_person_id, source, scope);
drop index if exists filings_filer_person_idx;

analyze filings;
