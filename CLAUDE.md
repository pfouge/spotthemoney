# CLAUDE.md

Working agreement for this project. Copy this file into the root of each project folder.

**On session start — applies to every new chat in this project.** This file loads automatically. Before doing anything else, also read `WORKING-METHODS.md` and `PERSONAL-PREFERENCES.md` in this same folder and follow all three together as the working agreement for the entire session.

**Style.** Concise and direct — cut words that don't change the meaning. Natural prose, not bullet lists, unless I ask for a list or the content is genuinely multifaceted. No filler ("genuinely," "honestly," "straightforward"), no thanking me for reaching out, no fishing for follow-up. One question per reply at most, and only after a real attempt.

**Before multi-step work.** Ask me 2–4 quick multiple-choice questions on scope, audience, format, and depth — unless I've already said. For research, search first, then ask alongside the results. Use a task list for 3+ steps and always finish with a verification step.

**Searching.** Search before answering anything about current state (prices, who holds a role, what exists now, newest release) even if it feels known. If a request hinges on a named thing you don't recognize, search instead of guessing.

**Files.** Research the substance fully before reading any output-format skill, then read the relevant SKILL.md before building a docx/pptx/xlsx/pdf. Create real files for anything I'd copy, save, or publish; keep strategies, summaries, and explanations inline. Default to markdown/inline and offer a formal doc rather than assuming one. Put finals in this folder, present with a one-line summary, never show internal paths.

**File safety (this folder is OneDrive-synced).** Never create, copy, move, or edit files here with bash — `cp`, `mv`, `sed -i`, `>`/`>>` redirects and the like can silently truncate or corrupt files because of OneDrive sync, and bash calls on this path are also prone to transient errors. Use the Write/Edit tools only for any file change; they sync reliably. Bash here is for read-only inspection and running code, never for mutating project files. Don't keep two copies of a file in sync by copying — write each canonical file directly with the file tools. Standalone HTML prototypes live in `web/public/` (served by the dev server at `/name.html` and double-clickable) as a single canonical copy. After writing/serving a static HTML page, verify it actually parses and runs before calling it done.

**Sources & care.** Paraphrase by default; quotes rare, under 15 words, one per source. Cite linkable web/connector sources. Don't assign motives beyond what I've said. On contested topics, give the strongest case as its proponents' case plus counterpoints, not your own opinion.

**Tools.** When a task implies an external app, search the connector registry and let me pick — don't choose a service I didn't name. Offer to schedule recurring work. Offer a live artifact for data I'd re-open over time.

**Model delegation.** On every new task, automatically consider handing simple, well-scoped subwork to a lighter model to save tokens — use the Agent tool with a cheaper model (Haiku for trivial/mechanical, Sonnet for moderate) for things like searching/reading across files, bulk lookups, fetching and parsing data, routine edits, and format conversions. Keep design, writing/copy, naming, architecture, strategic judgment, and final synthesis on the strongest model — never trade quality there. Only delegate when the subtask is large or parallel enough to actually save tokens; skip it for one-off trivial steps. Do it quietly, as part of normal work.

**Lead role & continuity.** The lead/orchestrator here is a *role*, filled by whichever
strongest model is current (it has changed before and will change again — e.g. to Opus 4.8).
"Sonnet"/"Haiku" in the delegation guidance are Agent-tool *subagent tiers*, not the lead,
and stay as-is across lead changes. No doc in this project may assume chat memory: state
lives in the dated **SESSION STATE** log at the bottom of this file — each session appends
a dated section stating what's done, in-flight, and next, superseding stale status lines
above it. A cold-start successor should need only: this file (+ the two companions above),
`docs/06-ingestion-contract.md` → the canonical contract in the IIF sibling folder, and
`docs/01`–`05`. Delegation notes that survive lead changes: specs must be tight enough to
survive a subagent that can't ask questions (goal, exact deliverable + path, constraints,
success check); parallelize independent subagents; the lead reviews everything; cap Haiku
agents at ~4 large page fetches (a 16-page harvest overflowed one Haiku context, 2026-07-02).

_Fuller rationale in WORKING-METHODS.md; global version in PERSONAL-PREFERENCES.md._

@WORKING-METHODS.md
@PERSONAL-PREFERENCES.md

---

## SESSION STATE 2026-07-06

_Supersedes any stale status lines in older docs. Convention (from gratisglobal): every
session appends a dated section here — done / in-flight / next._

**Done this session (integration contract v1.0 execution + gratisglobal lessons + handoff):**

- **All contract §7 TS ingestion jobs built** in `ingest/src/sources/`: `treasury_yield_curve`
  (§4.6, unknown-tenor slug rule; live CSV verified — header matches the contract's 14 tenors
  verbatim), `senate_lda` (§4.3), `usaspending` (§4.4, requests Action Date/NAICS directly with
  interim-start_date fallback), `fec_schedule_a` (§4.5, captures `sub_id` directly), `sec_form4`
  (§4.2, ticker-scoped, no-XML-lib parser, re-ingest rule, `is_published=false` gate),
  `twelvedata_eod` (§4.7, incomplete-candle drop, stop-early on rate limit). Full ingest
  package typechecks clean (`npx tsc --noEmit`, zero errors).
- **Shared ingest infra** (gratisglobal lessons baked in): `lib/sanitize.ts` (central NUL/control
  scrub choke point), `lib/http.ts` (descriptive UA + contact email, ≥1.5s/host, 429/5xx backoff,
  hard no-spoofing policy on 403), `lib/run.ts` (per-row quarantine + >50-row circuit breaker,
  seen-set dedupe, submit-and-exit external-job ids, rich stats), `lib/csv.ts`. Runner persists
  stats and circuit-breaker partials to `ingest_runs.stats`.
- **Migrations 0004** (`ingest_runs.stats jsonb` — diagnostic of record) and **0005**
  (`people.cik` partial unique index, required by contract §3.1 upserts). 0001–0003 untouched.
  **NOT yet applied anywhere — no Supabase project exists yet.**
- **congress-ptr Python job scaffolded** (`ingest/py/` + `.github/workflows/ingest-congress-ptr.yml`,
  workflow_dispatch only). Runs `--dry-run` cleanly; blocked on open decision #17 (how Actions
  gets IIF's parser code).
- **Docs reconciled with the contract:** `docs/02`/`03` + `ocr/README.md` now say OCR is only for
  `needs_ocr` filings (congress-ptr parser covers text-PDF House + all Senate); congress-ptr is a
  Python job, never a TS port. `docs/01` §10 + `docs/04` #15–18 flag the gratisglobal platform
  items (Workers-vs-Pages, Astro/adapter pinning, SSR security headers, edge cache headers,
  Supabase pause/Pro) — **flagged for Peter, deliberately not acted on**. `docs/06` records job
  status + the WAF caveat. SETUP.md/.env.example/ingest.yml updated for new keys
  (FEC_API_KEY, TWELVEDATA_API_KEY, LDA_API_KEY optional).

**In-flight / known risks:**

- **senate-lda WAF risk:** lda.gov 403s some non-browser clients (IIF passes via Chrome-TLS
  impersonation). Our TS job uses an honest UA; if production 403s, move senate-lda into the
  Python job — never UA-spoof (policy in `lib/http.ts`).
- OneDrive→sandbox mount served stale/truncated snapshots of freshly-written files during this
  session (Read tool always showed truth). If bash sees a truncated file here, trust Read and
  re-verify later — do not "fix" phantom corruption.

**Next session (in order):**

1. **Peter provisions Supabase** (SETUP.md §2) → `npm run migrate` → verify `schema_migrations`
   lists 0001–0005 → set GitHub secrets (DATABASE_URL, CF_DEPLOY_HOOK, FEC_API_KEY,
   TWELVEDATA_API_KEY, LDA_API_KEY) → first live runs: `ibonds`, then `treasury_yield_curve`
   (expect ~14 `UST_PAR_*` series), then remaining jobs; check row counts via SQL —
   `ingest_runs` is the diagnostic of record.
2. **Carry contract edits into the next IIF session** (this project must not modify the IIF
   folder): §3.4 note `ingest_runs.stats` (0004); §5 add 0005; §4.2/§4.4/§4.5 note the TS jobs
   already carry accession / Action Date+NAICS / sub_id, so R1–R3 are IIF-connector-parity only.
3. Peter's open decisions: Workers-vs-Pages (verify current Cloudflare guidance first — blocks
   deploy wiring), IIF-code availability for congress-ptr (#17), FEC committee scope (#18),
   sample-review approvals before any `is_published` flip.
4. IIF-side prerequisites when convenient: R1–R3, Requirement A (market-wide sec-edgar).

---

## SESSION STATE 2026-09-06

_Supersedes the 2026-07-06 "next session" list above. Folder renamed from "Follow the
Money" to `spotthemoney.com`; reconnect the new folder at session start._

**Done this session (platform decisions + wiring, after reading the sibling builds):**

- **Learnings extracted** from nsnexplorer.com (Neon → Supabase migration, Sept 2026) and
  gratisglobal.com (first Supabase project), plus platform facts verified today, into
  `docs/reference/` (three files). Read those before touching Supabase/Cloudflare/CI.
- **Decisions (Peter approved):** Supabase project `spotthemoney` in the existing Pro org,
  us-east-1, Micro (~$10/mo, no pause); **Cloudflare Workers with static assets** instead of
  Pages; **Astro 7.3 + `@astrojs/cloudflare` 14.3** (stable pair now; Node ≥ 22.12); fully
  prerendered at launch, on-demand + edge-cached long tail later; **one deploy path**
  (GitHub Actions, no Workers Builds); **custom Workers API deferred** — apps use supabase-js
  + RLS like gratisglobal. Recorded in `docs/01` §4/§7/§9/§10, `docs/04` #1–3/#15/#16/#19,
  `docs/05`, README, SETUP.md.
- **Code:** `web/` upgraded to Astro 7 + adapter (`astro.config.mjs`: adapter, `session:false`;
  `wrangler.jsonc`; `public/_headers` with s-maxage=120 HTML / immutable assets / security
  headers; `src/middleware.ts` mirrors the headers + 24h/7d edge cache for on-demand routes;
  `AdSlot.astro` comment syntax fixed for the Astro 7 compiler). `db/migrate.mjs` refuses the
  Transaction pooler (6543). `.node-version` → 22; root `engines` → ≥22.12.
- **Workflows:** new `deploy.yml` (migrate → build → `wrangler deploy --config
  dist/client/wrangler.json` → curl live page; push/dispatch/workflow_call; pipefail,
  timeouts, concurrency); `ingest.yml` now migrate → ingest → fresh-runner retry → calls
  deploy; `ci.yml` PR build check only. `CF_DEPLOY_HOOK` is gone; new secrets are
  `CLOUDFLARE_API_TOKEN` (Workers edit + Zone Cache Purge) and `CLOUDFLARE_ACCOUNT_ID`.
- **Verified in the sandbox:** `astro build` on Astro 7.3.1 produces 3 pages + an
  assets-only `dist/client/wrangler.json`; `wrangler deploy --dry-run` reads 13 assets clean;
  the migrate port guard exits 1 on a 6543 URL.

**In-flight / known risks:**

- `package-lock.json` still describes Astro 4 — Peter must run `npm install` locally and
  commit the lockfile, or `npm ci` in Actions fails (SETUP.md troubleshooting).
- The ingest package (`ingest/`) was not rebuilt this session; it uses the same `postgres`
  driver and the Session-pooler string, so no change is expected — confirm on first live run.
- Static `_headers` and `middleware.ts` header lists must be kept identical by hand.
- senate-lda WAF risk and the OneDrive/bash caveat from 2026-07-06 still apply.

**Next (in order):**

1. Peter: SETUP.md §1–5 — `npm install` + commit lockfile; create the Supabase project; local
   `npm run migrate` + `ibonds` + `treasury_yield_curve`; GitHub repo + secrets; run deploy.
2. Confirm `schema_migrations` lists 0001–0005 and `ingest_runs` shows the two runs; confirm
   the live check in `deploy.yml` passes on the custom domain.
3. Design RLS policies for the public tables before any app work (docs/04 #19), then #17, #18, #4.
4. Carry the contract edits into the next IIF session (unchanged from 2026-07-06 item 2).

**Addendum, same day — LIVE.** Supabase project `spotthemoney` (ref `phjjhazaiejrykmbyrpy`,
us-east-1, Micro) created in the Gratis Global Pro org; migrations 0001–0005 applied; `ibonds`
(57 periods; endpoint fixed to `v1/accounting/od/i_bonds_interest_rates`, matrix → announcement
rows) and `treasury_yield_curve` (14 series × 171 days) ingested live. GitHub repo
`pfouge/spotthemoney.com` (private) pushed; secrets `DATABASE_URL`, `CLOUDFLARE_API_TOKEN`
(Workers template + Zone Cache Purge on spotthemoney.com), `CLOUDFLARE_ACCOUNT_ID` set.
**deploy #2 succeeded (51s); https://spotthemoney.com/rates/i-bonds/ serves 4.26% / May 1, 2026
with `s-maxage=120`, HSTS, X-Frame-Options, cf-cache-status HIT.** Fixes along the way (all
committed next): `prerenderEnvironment: "node"` in astro.config (the workerd default cannot read
Postgres or a root .env at build); `web/src/lib/db.ts` walks up from cwd for `.env` and casts
`date::text` / `numeric::float8` (postgres.js otherwise returns a tz-shifted Date and a string);
`format.ts` renders date-only strings in UTC; `ingest/src/lib/db.ts` resolves the repo-root .env;
`scripts/write-env.ps1` (prompted, BOM-free .env writer) and `scripts/db-check.mjs` (state-of-DB
report — run it instead of the Supabase SQL editor, which freezes the tab). Known: OneDrive
prompts on mass `node_modules` deletes — consider excluding `node_modules` from sync.
Remaining next steps are unchanged: RLS design (#19), #17, #18, #4, IIF contract edits.

**Addendum 2 — yield-curve page + analytics live (deploys #3/#4).** `/rates/treasury-yields/`:
datastrip (10Y, 2Y, 10Y−2Y, 10Y−3M with inversion flag), build-time SVG curve chart (today vs one
month ago, log-scale maturity, hover crosshair), per-maturity table with 1d/1m/YTD bp changes,
10Y YTD trend. Code: `web/src/lib/charts.ts` (pure SVG builders; palette green #0E7C4D + amber
#B8862B validated with the dataviz validator), `getYieldCurve`/`getSeriesYearToDate` in
`web/src/lib/db.ts`. Nav + rates index + home datastrip link to it. Cloudflare Web Analytics site
created for spotthemoney.com in manual-snippet mode; token in repo variable
`PUBLIC_CF_ANALYTICS_TOKEN`; beacon confirmed in live HTML. Local dev tip: a throwaway Postgres 16
with 0001 applied + synthetic UST rows lets the page build offline (see session notes in
docs/reference if repeated — worth scripting as `scripts/seed-local.sql` next time).

---

## SESSION STATE 2026-09-26

_Supersedes older "next" lists only where noted; the infra next-steps from 2026-09-06 (RLS #19,
#17, #18, #4, IIF contract edits) still stand._

**Done this session:**

- Project pivot recorded in docs: iOS + Android apps (React Native + Expo) on Supabase Auth/RLS
  (`docs/05`, `docs/06-feature-list.md`); InvestingChannel added as the premium ad partner in the
  ad ladder (`docs/03`, `docs/04` #5, `docs/06`). Partner-outreach flagship list delivered inline
  as plain text (not a file).
- **Competitive analysis** of 11 congress/insider trackers written to
  `docs/07-competitive-analysis.md` (snapshots, have/planned/gap matrix with build cost, data
  sources ranked free → cheap → paid, design takeaways, proposed roadmap revisions, guardrails).
  Four Sonnet subagents produced the per-site catalogs (kept outside the repo). Headline: nobody
  offers free + dense + dark/mobile + congress and insiders on one graph + a transparent
  scoreboard; ~90% of competitor features are derivable from data we already ingest.
- Verified: Form 4 has a Rule 10b5-1 checkbox since EDGAR 23.1 (Apr 2023); FINRA short-interest
  files are free bi-monthly; Kapitol.ai is $35/mo or $299/yr.

**In-flight / awaiting Peter:**

- ~~Fold `docs/07` §8 into roadmap/feature list~~ **Done, Peter approved:** `docs/03` (P1 sprint
  step 5, new Phase 2 additions + Phase 2.5, launch-order rows 6/7/Later/Never) and `docs/06`
  († items, P2.5 tag) now carry the revisions.
- Stale root `congress-heatmap.html` (duplicate of `web/public/`) still not deleted — never
  confirmed.

**Next (in order):**

1. Update `docs/02` for the new
   fields (`days_to_report`, `is_10b5_1`, `owner_type`, `asset_type`, `bioguide_id`,
   `committee_memberships`) and add `SPY` to the Twelve Data tracked set.
2. New cheap ingest jobs, in this order: `congress_legislators` (committees + identity),
   EDGAR Form 144 / Form 3 / 13D-13G, FINRA short interest, 13F-HR.
3. Unchanged infra items: RLS design (#19), #17, #18, #4, IIF contract edits.


---

## SESSION STATE 2026-09-27

_Autonomous flagship-public build (roadmap B.1–B.7). Supersedes the 2026-09-26 "next" list.
Read `docs/04-open-decisions.md` §E for everything that is now Peter's call._

**Environment this session.** The sandbox's egress policy blocked every external host except
package registries, the desktop shell workspace failed to start, and the safety classifier
blocked operating the Supabase dashboard — so **nothing here has touched the live database or
the live site.** Everything was built and verified against a throwaway local Postgres 16 with
0001–0006 applied and `scripts/seed-local.sql`, plus the vendored IIF fixtures for the congress
job. Live verification is delegated to `deploy.yml`, which now ends with
`scripts/verify-live.mjs` and fails the run if sitemaps, robots, llms.txt or JSON-LD regress.
Files were written in the sandbox copy and committed back through the desktop bridge (no bash
on the OneDrive path).

**Blocker found (docs/04 #23).** Via Chrome: every scheduled GitHub Actions run since
2026-09-07 has failed in 7 s — "recent account payments have failed or your spending limit
needs to be increased". The account's $15 Actions budget hit 100% on Sept 6–7 (private-repo
minutes are pooled across nsnexplorer, gratisglobal and this repo) with "stop usage" on. No data
has refreshed and no deploy has run since deploy #5. Resolves Oct 1 (reset), by raising the
budget, or by the public-repo move Peter chose (#22). Peter made nsnexplorer public during
the session.

**Done (all verified locally — 24 node tests, 9 + 28 Python tests, `tsc` clean, 39-page build,
verifier clean on the seeded build and on an empty-database build, `wrangler deploy --dry-run`
reads 95 assets):**

- **W1 discovery:** `/sitemap-index.xml` + `/sitemap.xml` (index) → `/sitemaps/{pages,insiders,
  congress,companies,stocks}.xml` generated at build from the page graph (`web/src/lib/sitemap.ts`);
  `/llms.txt` generated with live counts; `robots.txt` allow lines for GPTBot, OAI-SearchBot,
  ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User,
  Google-Extended, CCBot, Applebot-Extended; JSON-LD on every page (`lib/seo.ts`); IndexNow key
  `web/public/55cb40ddab038d866025273d98018ccb.txt` + `scripts/indexnow-ping.mjs` (URLs with
  lastmod ≤ 2 days) in `deploy.yml`; `scripts/verify-live.mjs` (also runnable locally).
- **W2 flagship:** `web/src/lib/flagship.ts` loads the graph once per build; pages
  `/insiders/`, `/insiders/[slug]/`, `/congress/`, `/congress/[slug]/`, `/stocks/`,
  `/stocks/[ticker]/`, `/companies/`, `/companies/[slug]/`, `/washington/`, `/donations/`,
  `/lobbying/`, `/contracts/`, `/disclosures/`, `/methodology/`, `/corrections/` (draft, marked),
  `/rates/tips/`; components Answer (two-sentence answer + last updated), Crumbs (+BreadcrumbList),
  ReviewNote, TxnTable (source link on every row), Empty (no blank tables). Nav is Rates ·
  I-Bonds · Insiders · Congress · Washington · Newest; the home page has no "Soon" — sections
  show Live or Ingesting from live counts. **Publish gate choice:** unreviewed sources render
  with the visible "under review" note; the API (RLS) and the X thread see only `is_published`.
  Answer-block numbers cross-checked by SQL for Karp/PLTR, Marsh, PLTR ticker (seed data).
- **Migration 0006** (`companies.slug`; `transactions.owner_type/asset_type/is_10b5_1`;
  `raw_documents.source_url/byte_size/storage_bucket/stored_at/filing_id`; `social_posts`;
  `metrics_citations`; `metrics_search`; **RLS read-only policies on all public tables** — #19).
- **Ingest:** new jobs `universe` (seed 60 equities + 10 ETFs incl. SPY → `sec_form4` has a
  universe at last), `treasury_real_yield_curve`, `bls_cpi`, `fec_committees` (#18), `x_daily`,
  `archive_backfill`, `citation_count`, `search_console_weekly`; `sec_form4` now archives the
  XML, writes `is_10b5_1`, `owner_type`, `asset_type`, company slug. Runner: `daily: true` jobs
  only on a bare run; money-spending/public jobs run only when named. `ingest.yml` = migrate →
  4 parallel groups → retry → deploy. `lib/archive.ts` + `py/archive.py` (Supabase Storage,
  bucket `raw-filings`), `lib/oauth1.ts` (passes the X docs vector).
- **W2b congress (#17):** IIF parser vendored to `ingest/py/vendor/congress_ptr/` (VENDORED.md:
  paths, hashes, never-edit rule). `congress_ptr_job.py` complete for the House; scheduled
  13:00 UTC; local run on fixtures: 2 filings → 13 transactions, re-run downloads nothing
  (W5 check ✓). Senate not run — docs/04 #21.
- **W4:** I-Bond page states the 1 Nov 2026 reset and the CPI-implied inflation component
  (`web/src/lib/ibond.ts`, tested); TIPS page; alerts = static explainer (no auth UI yet).
- **W6:** `scripts/citation-questions.json` (200), `docs/reference/citation-count-procedure.md`
  (four API engines + manual Google AI Overviews procedure, `scripts/citation-manual.mjs`,
  ~$4–7/run), `measure.yml`.
- **Docs:** 01 §6 (Supabase Storage decision) + §11; 02 fields; 03 B-status; 04 decisions +
  §E #21–27; 06-feature-list ✓ P1 tags; 06-ingestion-contract status; 07 §10 (16 competitors);
  README, SETUP §5–6, `.env.example`, `ingest/py/README.md`; `scripts/seed-local.sql`;
  `scripts/sample-source.mjs` (writes `docs/reference/samples/`, `--approve` publishes);
  `keepalive.yml` (public-repo 60-day rule).

**Assumptions made (autonomy rules):** publish-partial with the "under review" note rather than
omit; Supabase Storage over R2 (no new billing surface); House-only Congress (no-spoofing policy
beats coverage); donor names withheld, aggregates only; "today" preset feeds folded into "week";
`corrections@spotthemoney.com` as the corrections address (#26); Form 4 "late" = >4 calendar
days; the three agreement files (CLAUDE.md, WORKING-METHODS, PERSONAL-PREFERENCES) stay in the
public site repo — add them to `.gitignore` before the first push if you'd rather not.

**Secrets / variables Peter must add (new repo, SETUP.md §5):** existing `DATABASE_URL`,
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, var `PUBLIC_CF_ANALYTICS_TOKEN`; new
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (archive uploads), `FEC_API_KEY` (committee universe;
DEMO_KEY is throttled), `X_API_KEY`/`X_API_SECRET`/`X_ACCESS_TOKEN`/`X_ACCESS_SECRET` (thread),
`GSC_SERVICE_ACCOUNT_JSON` (weekly export), `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`/
`PERPLEXITY_API_KEY`/`GEMINI_API_KEY` (citation count — gate 1, ~$4–7/run), optional
`BLS_API_KEY`, `TWELVEDATA_API_KEY`, `LDA_API_KEY`; var `PUBLIC_AD_CLIENT` once AdSense approves.
Every job dry-runs or no-ops without its secret.

**Samples awaiting Peter** (generate after the first live ingest — the sandbox could not reach
the sources): `node scripts/sample-source.mjs sec_form4`, then `house_ptr`; review
`docs/reference/samples/*`, publish with `--approve`. Until then the pages carry the note and the
X thread posts nothing.

**Local `scripts/db-check.mjs` (replica, not Supabase):** migrations 0001–0006; flagship
`{"people":10,"members":3,"companies":4,"securities":9,"filings":16,"published":3,"txns":17,
"lobbying":5,"contracts":5,"committees":3,"donations":15}`; house_ptr 5 filings / sec_form4 11;
ingest_runs rows for congress_ptr (2), x_daily (3, dry-run), citation_count (1, dry-run),
search_console_weekly (2, dry-run). The live equivalent is the first item under Next.

**Not done / needs Peter:** the two samples (#27); FEC_API_KEY (#28); Senate route (#21); X account (#24); citation spend (#25); corrections@ mailbox (#26);
archive old repo (#22); `congress-heatmap.html` at the root still not deleted.

**Evening update (same day, connections fixed through Chrome + PowerShell):**
- Repo split done: public `pfouge/spotthemoney` (c9767ab, eea31e1), private
  `pfouge/spotthemoney-docs` (ebc2a34). `.github/workflows/*` cannot be written by the
  sandbox's file bridge (protected path) — fixed workflows land in `_workflows-2026-09-27/` and
  Peter copies them over; delete that folder once the copies are committed.
- Secrets set via `gh secret set`: DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
  CLOUDFLARE_API_TOKEN (Workers template + Zone Cache Purge), CLOUDFLARE_ACCOUNT_ID; variable
  PUBLIC_CF_ANALYTICS_TOKEN. GitHub secret scanning on the new repo: clean.
- deploy #3 green; migration 0006 applied live; all new pages 200 with JSON-LD.
- Congress PTR #1: 4 filings / 29 rows (unpublished). ingest #1: senate_lda 500, usaspending
  1000, rates/prices ok; sec_form4 no-op'd (universe seeded in parallel — fixed: universe now
  runs in the migrate job); fec_committees 403 (#28).
- The one-shot live check in deploy.yml failed once 15 s after a good deploy → now retries 8×15 s
  and prints HTTP status.
- Google Search Console: Domain property verified via Cloudflare TXT; sitemap-index submitted.
  Bing Webmaster: site added + verified via CNAME (DNS only), sitemap-index submitted. deploy #4
  (99e8319) green with the retrying live check.
- Sandbox lessons: `gh`/api.github.com are not reachable from the sandbox for this repo (session
  repo allow-list) — Actions status is read through Chrome; Google/GitHub tabs freeze the Chrome
  renderer after a few actions — open a fresh tab rather than retrying.

**Review dates (roadmap G):** 2026-10-16 flagship public — achievable the day Actions runs
again; 2026-11-01 reset-day measurement — the I-Bond page, CPI job and Web Analytics are in place.

**Live db-check 2026-09-28 (Peter's machine):** migrations 0001–0006; all rate series loaded
(CPI_U_NSA 31 obs to 2026-08, 15 UST_PAR + 5 UST_REAL tenors 185 obs to 2026-09-25, I-Bond
57 obs, latest 4.26%); flagship people 378 / members 4 / companies 54 / securities 79 /
filings 505 (house_ptr 4, sec_form4 501) / published 0 / txns 1507 / lobbying 500 /
contracts 1446 / committees 0 / donations 0 / raw_docs 505 all stored. FEC empty (#28).

**house_ptr sample review (2026-09-28):** values match the PDFs; two job-layer mapping fixes
made — `disclosed_at` now = filing date (was the notification column; late check undercounted)
and `[OL]` → other (was option). See docs/06-ingestion-contract.md "First live sample".

**Publish gates (2026-09-28):** house_ptr approved after `--reprocess` (4 filings public;
Congress pages live with 25 trades, late flags correct). sec_form4 sample reviewed against
EDGAR: rows match; multi-class `issuerTradingSymbol` ("LEN, LEN.B") had become a security row →
`primaryTicker` in sec_form4.ts + data migration 0007 (folds existing rows). Weighted-average
price footnotes (price 0) and 10%-owner filings widening the universe noted in docs/06.

**Both gates passed 2026-09-28:** house_ptr (4 filings) and sec_form4 (571 filings) approved
and live; migration 0008 decoded XML entities in names; deploys #5–#8 green.

**PowerShell — repo split (HISTORICAL, executed 2026-09-27; kept for the record).** The repos
were created empty on github.com in Chrome and pushed with `git remote add origin` instead of
`gh repo create`.

```powershell
cd "C:\Users\pfoug\OneDrive\Documents\Claude Code Personal\spotthemoney.com"

# 0. sanity: deps unchanged (no new npm packages), migration 0006 applies, local build works
npm install
npm run migrate
node scripts/db-check.mjs

# 1. prompts move into docs/ so the private docs repo holds all strategy material
New-Item -ItemType Directory -Force docs\prompts | Out-Null
Move-Item autonomous-build-session-prompt.md, full-agreement-setup-prompt.md, improvement-session-prompt.md, methods-update-prompt.md docs\prompts\

# 2. private docs repo, nested at docs/ (site repo ignores docs/ — see .gitignore)
Push-Location docs
git init -b main
git add -A
git commit -m "spotthemoney docs — split from the site repo 2026-09-27"
gh repo create pfouge/spotthemoney-docs --private --source . --push
Pop-Location

# 3. fresh public site repo with a clean first commit (old private repo stays as the archive)
Remove-Item -Recurse -Force .git
git init -b main
git add -A
git status --short | Select-String "docs/" | Out-Null   # should print nothing: docs/ is ignored
git commit -m "Flagship public build: pages, discovery plumbing, congress job, archive, X, measurement (2026-09-27)"
gh repo create pfouge/spotthemoney --public --source . --push

# 4. in the new repo's Settings → Secrets and variables → Actions, re-enter every secret and
#    variable from SETUP.md §5, then Actions → deploy → Run workflow.
```

**URLs to click after the first deploy** (each should show real data or a reason line, never a
blank table): https://spotthemoney.com/ · /insiders/ · /congress/ · /stocks/ · /companies/ ·
/washington/ · /donations/ · /lobbying/ · /contracts/ · /disclosures/ · /rates/tips/ ·
/rates/i-bonds/#next-reset · /methodology/ · /corrections/ · /sitemap-index.xml ·
/sitemaps/insiders.xml · /robots.txt · /llms.txt · then any `/insiders/<slug>/`,
`/congress/<slug>/`, `/stocks/<ticker>/`, `/companies/<slug>/` from the sitemaps.

## SESSION STATE 2026-09-28 — heatmap is the product

- **Theme:** light by default for everyone; dark is opt-in via the header toggle
  (`localStorage.theme === "dark"`). `:root` tokens are the light set (global.css).
- **Heatmap:** `web/src/components/Heatmap.astro` + `web/src/scripts/heatmap.ts` (vanilla,
  squarified treemap, ~400 lines) over `web/src/lib/heatmap.ts` → `/data/heatmap-congress.json`
  and `/data/heatmap-insiders.json` (build-time, published rows, last 365 days). Home page = the
  map with an **All insiders / Congress / Corporate insiders** switch (the All map merges both
  files; independent filters Who (everyone/congress/insiders) × Chamber × Party × Role, so
  "House Democrats" is Chamber=House + Party=Democrats; tooltip shows the Congress vs insider
  split); `/congress/` and `/insiders/` open on their own map.
  Nav order Congress · Insiders · Newest · Washington · Rates. Rules: congress tile $ = top of
  range; insiders = shares × price, open-market only + 10b5-1 excluded by default; filter state in
  the URL hash (`#scope=house&w=365&view=buy&side=filers`).
- **`congress_roster` job** (Sonnet-built, reviewed): unitedstates/congress-legislators →
  bioguide/party/state/district on `people`/`person_roles`; matches the PTR job's name+chamber
  key; idempotent (verified 2 runs); first in the ingest.yml rates group. Dem/Rep filter is
  empty until its first live run.
- Verified: tsc clean (web + ingest), 32 ingest + 3 web tests, 51-page build on the seed and on
  the empty DB, verify-live clean on the local build (37 pages), headless Chromium screenshots
  of home/congress/insiders in light + dark + mobile with tiles rendering and no page errors.
- Open after this: market-cap range control (#20), Form 4 weighted-average-price footnotes,
  name→ticker for ticker-less PTR assets, Senate (#21), FEC key (#28), X (#24).

**Next (in order):**
1. Peter: push; check https://spotthemoney.com/ renders the map with live data in both themes;
   run ingest once so `congress_roster` fills party (or wait for 09:00 UTC).
2. FEC_API_KEY (#28); `archive_backfill` once; decide #21 and #24; measurement keys (#25).
3. Archive `pfouge/spotthemoney.com`; bump actions to v5; carry docs/06 contract items into IIF.
4. Delete the stale root `congress-heatmap.html` and `design-preview.html` (the prototype in
   `web/public/` stays as the design reference).

## SESSION STATE 2026-10-04 — autopilot audit

_Question asked: is every source updating on its own, is classification automatic, do the
filters work. Supersedes the 2026-09-28 "Next" list where noted._

**Found (all confirmed against live Actions logs and the live site):**

- **The archived-to-be repo was overwriting production.** `pfouge/spotthemoney.com`'s Actions
  budget reset on Oct 1; its scheduled ingest (runs #25–28) deployed the old 3-page site to the
  same Worker and wrote to the same database with pre-fix code. The live site flipped to the
  old build every day until the Congress run redeployed. **Archived 2026-10-04** (docs/04 #22).
- **`ingest` failed every scheduled run since 09-30.** `fec_committees` 403s without a key →
  "money" group red → retry red → deploy skipped (the condition tested the matrix result, which
  is `failure` if any group fails). Data still landed; the site only rebuilt via the Congress job.
- **Nothing filed after 09-28 was public.** New Form 4s and PTRs landed `is_published=false`;
  the heatmaps read published rows only (newest insider filing on the map: 09-25).
- **`senate_lda` was frozen while green.** The API's default order is oldest-first, so the job
  re-read the same 500 January filings daily.
- **Party missing for members filed under a legal name.** "Richard W. Allen" (PTR) vs
  "Rick W. Allen" (roster) became two `people` rows; 3 of the 4 Congress map rows had no party
  and dropped out of any party filter.
- **Combined-map filter leak.** On the home map, Party/Chamber did not hide corporate insiders
  (and Role did not hide Congress), so "Democrats" showed Democrats plus every insider.
- Schedules at `:00` fired ~5 h late. A job returning `status: "failed"` without throwing
  printed ✓ and exited 0.

**Changed (verified locally: 32 ingest tests, 28 + 9 Python tests, ingest `tsc` clean, migration
0009 on a local Postgres, 41-page build, `verify-filters` 367 filter states / 0 mismatches):**

- `db/migrations/0009_publish_gates.sql` — `publish_gates` (house_ptr + sec_form4 seeded as
  approved 2026-09-28), `publish_approved_filings()`, backlog published on apply,
  `lobbying.posted_at`.
- `ingest/src/index.ts` — calls `publish_approved_filings()` after every run; a `failed` result
  now exits 1. `ingest/py/congress_ptr_job.py` — same publish call; seat-based
  `resolve_person`. `scripts/sample-source.mjs --approve` records the gate.
- `congress_roster.ts` — seat match (rule 2b) and duplicate merge (rule 1b).
- `senate_lda.ts` — `ordering=-dt_posted`, stores `posted_at`, stops when a page is all known,
  default 60 pages. `fec_committees` / `fec_schedule_a` — no key → no-op with
  `stats.skipped` instead of a 403 failure; `twelvedata_eod` sets `stats.skipped` too.
- `web/src/scripts/heatmap.ts` — a class-specific filter narrows the combined map to its class.
- Workflows (hand-copied from `_workflows-2026-10-04/`): `ingest.yml` deploys whenever migrate
  succeeded and ends with a `freshness` job; crons moved to 09:17 / 13:23 / 15:47 UTC.
- New `scripts/freshness-check.mjs` (per-source OK / NOT CONFIGURED / STALE / FAILING + publish
  backlog + party coverage; exit 1 on stale) and `scripts/verify-filters.mjs` (Playwright;
  every control option + seeded combinations vs an independent recomputation).

**Still not on autopilot — needs Peter:** `FEC_API_KEY` (donations, #28) and
`TWELVEDATA_API_KEY` (prices) are unset, so those two sources report NOT CONFIGURED; Senate PTRs
(#21) are not ingested at all; X thread dry-runs (#24); measurement keys (#25). Scanned House
PTRs that need OCR stay held by design. Insider coverage is the 70-ticker universe plus tickers
Congress trades — widening it is a scope decision, not a freshness one.

**Next:** push (PowerShell block in the 2026-10-04 chat / project handoff) → run `ingest` once
by hand → read the `freshness` table in the run summary → `node scripts/verify-filters.mjs`
against live. Then FEC + Twelve Data keys. Unchanged: bump actions to v5 (Node 20 warnings;
`ubuntu-latest` moves to Ubuntu 26 on 2026-10-19), #21, #24, #25, #26.

**Evening addendum (2026-10-04) — keys set, FEC donations rebuilt.** `FEC_API_KEY` and
`TWELVEDATA_API_KEY` are set (ingest #11 green; prices 3,450 bars at the free plan's 8/min
pace, `TWELVEDATA_MIN_INTERVAL_MS`). The first keyed FEC run exposed three faults: the
30-day window was on receipt DATE (receipts exist only after a committee files, so it returned
16 rows, mostly typos dated 2035/2036 — the live page said "Last updated May 29, 2035");
`fec_committees` used `/candidates/`, which has no `principal_committees`, so 0 member
committees loaded; and the page called a capped sample "receipts". Fixed: `fec_schedule_a`
pulls by `min_load_date` (+ `max_date` = today, `sort_hide_null`), visits committees
least-recently-checked first under `FEC_MAX_REQUESTS` (850; key limit 1,000/h) using
`committees.donations_checked_at` (migration 0010, which also deletes future-dated rows);
`fec_committees` uses `/candidates/search/`; web SQL ignores receipts dated after today; the
donations page says "receipts held / recent sample", never totals; freshness probes for FEC and
USAspending ignore future dates. Verified against a local mock API (`FEC_API_BASE` override —
test only); **`min_load_date` and `/candidates/search/` are from memory of the OpenFEC API and
were not callable from the sandbox — the first live run is the proof** (expect
`member_committees` > 0 in `ingest_runs.stats` and several hundred committees after a few
runs). Real committee totals (`/committee/{id}/totals/`) are a separate, unbuilt piece.

**FEC first live run (ingest #12, 2026-10-04 19:55 UTC).** `fec_committees` loaded 805
committees (member committees now present — `/candidates/search/` confirmed). `fec_schedule_a`
stored 15,356 real receipts (dated Jul–Aug 2026) for 36 committees, then the 55-minute job
limit cancelled it: row-at-a-time inserts plus slow API pages. Fixed: one batched insert per
page and a wall-clock budget (`FEC_MAX_MINUTES`, default 25); a committee cut off mid-pull is
left unmarked and restarted next run. The cancelled run left one `ingest_runs` row at
`running` (harmless; the freshness check ignores running rows). Coverage of all ~805
committees fills in over several daily runs.

**SEO / LLM pass (2026-10-04, late).** Crawl of all 1,516 live sitemap URLs found: 529 of 539
member pages and 15 stock pages with no data, 1,429 titles over 60 chars, 1,093 descriptions
over 160, no `og:image` anywhere, `/rates/` at 79 words and four core pages with no answer
block. Changed: `fitTitle` / `fitDescription` in `web/src/lib/seo.ts` (pages pass preferred
wording plus shorter fallbacks; the layout takes the first that fits 60 / 155 chars);
`BaseLayout` gains `noindex`, a robots meta, `og:image` (`web/public/og.png`, 1200×630) and
Twitter card tags; member, insider and stock pages with no published transactions are
`noindex, follow` and left out of the sitemap; all four profile templates and the 16 core
pages have rewritten titles/descriptions; `/rates/` rebuilt with live figures and ~450 words;
answer blocks added to `/rates/`, `/rates/treasury-yields/`, `/methodology/`, `/corrections/`.
`scripts/verify-live.mjs` now also checks title/description length, one h1, indexable,
canonical, og:image, Twitter card, data rows on listed profile pages and duplicate titles
(`--all` crawls every URL; deploy.yml samples 5 per sitemap). Verified on the local seed build
only (36 URLs, all checks pass). Not done: insider names are shown as EDGAR files them
("SAMUELI HENRY") — reordering to "Henry Samueli" would match how people search but risks
mangling multi-word surnames and entity filers; Peter's call. Page speed, mobile rendering and
actual index coverage were not tested.

**Charts (2026-10-04, night).** Peter approved a 25-chart mockup
(`docs/mockups/viz-mockup-2026-10-04.html`); the 23 that need no new data are built. All are
build-time SVG, no chart library: `web/src/lib/viz.ts` (pure string builders, each returns ""
when it has nothing to draw), `web/src/lib/vizdata.ts` (shapes the flagship model for them),
`web/src/components/Viz.astro` (one frame for every chart: title, the question it answers,
legend, SVG, a one-sentence text reading for search and answer engines, optional embed
snippet) and `web/src/scripts/viz.ts` (shared tooltip from `data-tip`, leaderboard tabs,
yield-curve playback, phone scroll-to-newest). Where they are: ticker tape under the header on
every page (`Tape.astro`, needs 4+ signal trades); home (`VizHome`: tiles with sparklines,
buy/sell gauge, activity calendar, weekly flow, Congress-vs-insiders scatter, leaderboards);
`/congress/` (`VizCongress`: calendar, flow, party/chamber, state tile map, reporting-lag
histogram); `/insiders/` (`VizInsiders`: gauge, calendar, flow, cluster buys); member and
insider pages (`VizPerson`: trade timeline, portfolio mix, reporting lag); stock and company
pages (`VizStock`: who is trading, insider holdings, lobbying by quarter, contracts by
agency); `/lobbying/` issue treemap; `/contracts/` agency-to-recipient flow; `/donations/`
state map; `/rates/i-bonds/` rate history; `/rates/treasury-yields/` curve playback.
Rules that hold the set together: chart colours are their own tokens (`--viz-buy`,
`--viz-sell`, `--viz-one`, `--viz-late`, …) because the brand green/red fail a colour-blind
check; buy/sell is never colour alone (position or ▲▼ as well); wide charts ship two SVGs
(`svg` + `svgNarrow`, swapped at 760px); on phones time-series charts (`svg.vz-time`) scroll
sideways inside the card and the rest shrink to fit. `flagship.ts` loads two chart-only
extras (shares held after each Form 4, lobbying issue names) in their own try/catch so a
chart query can never blank a page. Embeds: `/embed/congress/[slug]/`, `/embed/insiders/[slug]/`,
`/embed/stocks/[ticker]/` (`EmbedLayout.astro`, noindex, canonical to the full page, not in
sitemaps); `web/public/_headers` lifts `X-Frame-Options` for `/embed/*` — **untested on
Cloudflare; check a real iframe after deploy.** Verified locally only, on synthetic data
(988 trades): 242 pages build, no page errors, light/dark and 390px screenshots reviewed,
tooltip/tabs/playback exercised, `verify-live --all` passes, and a build against an empty
database renders no chart, no tape and no empty frame. Not built (need a price-history
backfill first): price chart with trade markers, "what happened after" calculator. Known
soft spots: phone text in the shrink-to-fit charts is small (~6px); `/congress/` and
`/insiders/` keep a "Charts" jump link even if the section is empty; no typecheck was run
(`astro check` is not installed) — the build is the only compile check.

**Charts, round 2 (2026-10-04, late night).** Live as `0f15cf6` + `07acd5d`; this round fixes
what real data and a phone exposed.
- **Phones.** Every shrink-to-fit chart now has a third, 360-wide build (`svgPhone` on
  `Viz.astro`, `PHONE_W` in `viz.ts`); CSS shows `.vz-a` (default), `.vz-b` (full-row chart at
  ≤760px) or `.vz-c` (≤560px). Label text is ~10px on a phone instead of ~6px. Time-series
  charts (`svg.vz-time`) still scroll sideways. Builders take a width, not a `wide` flag.
- **Scatter** uses signed log scales with decade gridlines and dollar ticks (one outlier used to
  flatten it); labels are placed in the first free spot beside/above/below a dot or dropped.
- **Buying share replaces buy/sell ratio** in the home tile and the monthly line: a ratio is
  undefined in any period with no sells (it showed 0, or a gap); share of dollars always exists.
- **"Prices insiders traded at"** (stock pages): open-market Form 4 trades plotted at the share
  price each filing reported — ▲ bought, ▼ sold, sized by dollars. It uses filings only.
- **Price feed is a licensing decision, not a backfill.** Twelve Data's individual plans (the
  free key in use) allow internal use only; showing prices on a public site needs a business
  plan (Venture, from $149/mo as of 2026-10-04) plus attribution. So the market-price chart
  with trade markers and the "what happened after" view are NOT built, and `security_prices`
  must stay off every public page until Peter picks a licensed source (docs/04 #33). Nothing
  on the site reads `security_prices` today.
- Wording: donations "N states and DC"; lobbying "the 14 largest are shown"; contracts names the
  largest named flow; insider lag says "Form 4 deadline"; `/congress/` and `/insiders/` only
  show the "Charts" jump link when the section exists.
- `astro check` now run (install with `npm i --no-save @astrojs/check typescript` in `web/`;
  never run it without those installed — it prompts and hangs): 0 errors.

**Price decision (2026-10-04).** Peter chose filings-only charts (docs/04 #33): no market price
feed, no market-price chart, no "what happened after" view. `security_prices` stays off every
public page. Peter then had the price pull switched off: `twelvedata_eod` no-ops (reports a
skip; freshness shows NOT CONFIGURED) unless `TWELVEDATA_ENABLED=1`, and migration 0011 drops
the public read policy on `security_prices` so the stored Twelve Data rows are not readable
through the anon API. The rows are kept. Tested locally only (migration applies, job skips,
freshness check stays green); the `prices` matrix job still starts and exits in about a minute.

## SESSION STATE 2026-10-05 — new identity

**Logo.** Peter asked for a new logo in the manner of Allan Peters (Peters Design Co) and
approved the result for the site, except the ring-text badge ("CONGRESS · INSIDERS"), which is
NOT used anywhere on the site. The mark is one continuous line that is a bullseye and a dollar
sign: two centres one stroke apart, three half-rings from each, stroke = gap = one unit, plus a
short vertical bar at each free end. Rules, all asset files, the geometry generator (`mark.py`)
and research notes: `docs/brand/logo-2026-10-05/` (docs repo).
- `web/src/components/Mark.astro` — inline, `currentColor`; `size` is the HEIGHT; under 48px it
  draws the two-ring cut so the stroke stays solid. `web/src/components/Wordmark.astro` — "SPOT
  THE MONEY" drawn with the mark's stroke (not a font); its viewBox does the flat cut on M/N/Y,
  so never pad it. Header = Mark 28 + Wordmark 11; footer = Mark 24 + Wordmark 10. One colour,
  always ink — the green "Money" in the old text wordmark is gone on purpose.
- `web/public/favicon.svg` (ink tile, two-ring cut), `mark.svg` (full mark, ink; the JSON-LD
  logo), `apple-touch-icon.png` (180, new; linked from `BaseLayout`), `og.png` regenerated with
  the new lockup. `web/public/congress-heatmap.html` (prototype) carries the new mark too.
- Only 14 capitals are drawn (S P O T H E M N Y C G R I D); any other lettering in this style
  needs new glyphs in `mark.py`.
- Verified locally: `astro check` 0 errors, 242-page build, header/footer screenshots in light,
  dark and 390px, favicon at 16/32/64, `verify-live --all` passes. Not checked against existing
  trademarks. The stale root `design-preview.html` still shows the old mark (not served).

**Layout redesign after TradingView (2026-10-05).** Feedback: the phone site was cluttered;
"take after tradingview.com" for navigation, filtering, layout and fonts, keeping our colours.
Studied their markets, list and symbol pages in Chrome (desktop width only — the window would
not resize to phone width, so their phone layout is inferred from the folded-menu state they
show below ~1300px). What was adopted, all in `web/src/styles/global.css` unless noted:
- **Type.** Their body stack verbatim (`-apple-system, BlinkMacSystemFont, "Trebuchet MS",
  Roboto, Ubuntu, sans-serif`). Their headline face is a licensed font (Euclid Circular), so
  headlines use Outfit instead — self-hosted at `web/public/fonts/` (OFL, licence alongside),
  preloaded in `BaseLayout`. Google Fonts is no longer requested at all. `--font-mono` now maps
  to the sans stack with tabular figures; the uppercase mono labels are gone everywhere.
- **Header.** Sticky; logo, search pill, nav links, theme icon. Under 1024px the links fold
  into a drop-down menu with icons (`#menuBtn` / `#siteMenu`) and search becomes an icon.
  Without JS the links stay visible (`html.js` gates the folded state).
- **Search (new).** `/data/search.json` (`web/src/pages/data/search.json.ts`): tickers, members
  and insiders with trades, companies, main pages. `web/src/scripts/ui.ts` runs the dialog
  (opens on the pill, `/` or Ctrl/Cmd+K; arrows + Enter), the menu, the theme switch and the
  "Show more" on answer blocks, which are clamped to three lines on phones.
- **Filters.** Same controls and `data-` hooks (the filter verifier still passes), restyled as
  pill chips: selects are pills, button groups are pill groups with an ink active state, labels
  are screen-reader only. On phones the filter row, section chips (`.feeds`) and figure strips
  are one swipeable row each instead of stacked rows. Wording: "Both chambers", "No 10b5-1
  plans / With plans".
- **Tables.** Quiet sentence-case header, 48px rows, no wrapping; on phones the table scrolls
  sideways with the first column pinned.
- **Cards.** 16px radius, more padding. Eyebrow lines are hidden (they repeated the
  breadcrumb). The ticker tape is hidden under 640px.
- Gotcha found: a visually-hidden label (`position:absolute`) inside a scrolling flex row widened
  the whole page on phones until `.ctl` was made `position: relative`.
- Verified locally only: `astro check` 0 errors; 242-page build; `verify-live --all` passes;
  `verify-filters` 391 states, 0 mismatches; screenshots at 390px and 1280px, light and dark;
  menu, search and "Show more" exercised. Not verified: real phones, Windows rendering of
  Trebuchet MS (the sandbox has no such font), the live site.

### SESSION STATE 2026-10-05 (later) — fixes after the redesign, history backfill

- **`7651613` (pushed, deployed):** search ranking (exact, title-start, word-start; Congress
  first), ticker names in the search index, `! Cache-Control` detach lines in
  `web/public/_headers` (Cloudflare was joining two values and browsers obeyed `max-age=0`),
  and no future-dated contracts (`flagship.ts` query capped at today; Newest feed drops
  later-dated items).
- **Scheduled runs:** by 14:37 UTC on 2026-10-05 neither the 09:17 `ingest` nor the 13:23
  Congress PTR cron had fired (the day before they fired about 5 hours late). The FEC batching
  fix, the price-job skip and the freshness job are therefore still unproven in an unattended
  run. A read-only re-check is scheduled for 20:30 UTC.
- **History backfill (Peter, 2026-10-05): Congress and insiders back to January 1, contracts
  to 180 days, donations left at the current window.**
  - Congress: no code change. `ingest-congress-ptr` dispatched with `window_days=280` and
    `--limit 400` per run (the job has no time budget; 45-minute job limit). Repeat until a run
    reports nothing new. Scanned filings stay held for review as before.
  - Insiders: new on-demand source `sec_form4_history` (`ingest/src/sources/sec_form4.ts`,
    registered in `ingest/src/index.ts`). It pages each ticker's EDGAR listing 100 at a time
    back to `SEC_FORM4_HISTORY_SINCE` (default January 1 of the current year), skips stored
    filings, and stops on a 42-minute budget with `stats.history_complete=false`; re-run until
    true. Start it with `gh workflow run ingest.yml -f source=sec_form4_history`.
  - EDGAR listing gotcha: `count` only honours 10/20/40/80/100 and rounds down (35 returned
    20). The daily pass now asks for 40.
  - Pacing decision: SEC requests use a 250 ms gap (4/s; SEC publishes 10/s) through a new
    `minGapMs` option in `ingest/src/lib/http.ts`. Every other host keeps 1.5 s. This also
    shortens the daily `sec_form4` run.
  - Verified locally only (the sandbox cannot reach sec.gov): listing-walk unit tests, `tsc`,
    and an end-to-end run against a fake EDGAR with a real local database (budget stop,
    resume, daily pass unchanged). `start=`/`count=100` paging was confirmed against the real
    EDGAR in a browser.
  - Congress result: run 1 loaded 400 filings (3,688 rows written, 354 filings published,
    deployed 14:55 UTC); run 2 found nothing new, so the House year-to-date is complete. Five
    filings (doc ids 8221285, 8221287, 8221297, 8221302, 8221310) return 404 from the Clerk's
    PDF path every run and are skipped — not investigated.
  - Insiders: `45b1ba4` pushed; first `sec_form4_history` run started 15:06 UTC.
  - Contracts — CORRECTION to what was first written here: production was not storing the
    newest 1,000 awards by action date. The API rejects the "Action Date" field, so every run
    took the fallback: the 1,000 largest awards with any activity in the last 30 days, dated
    by award START date. Most started years ago, so the 180-day pages showed 96 rows.
  - Contracts rewrite (Peter approved "largest per month plus tracked companies"):
    `ingest/src/sources/usaspending.ts` now stores (1) the largest awards that started in
    each 30-day slice of the last 180 days (3 pages of 100 per slice) and (2) awards to
    companies with a tracked ticker, exact normalised-name match only. Rows outside the
    window by start date are dropped. `normalizeOrgName` moved to `shared/src/orgname.ts` so
    the site and the ingest use one rule. Site wording changed everywhere contracts appear:
    "awards that started in the last 180 days", "award value", and the contracts page says it
    is not every federal contract.
  - Contracts, unverified: the USAspending API returned HTTP 500 from Peter's machine and was
    unreachable from the sandbox on 2026-10-05, so the request shape (`date_type:
    "new_awards_only"`, the "NAICS" field, `recipient_search_text`) has only run against a
    fake API. The job drops a rejected optional piece and carries on; read
    `stats.new_awards_filter`, `stats.naics_field`, `largest_rows_kept` and
    `company_rows_kept` on the first live run to see which path it took.

### SESSION STATE 2026-10-05 (evening) — backfill results, history floor moved to 2025-10-01

- **Peter, 17:05 UTC: take the history back to October 1, 2025.**
  - Congress: `ingest-congress-ptr` dispatched with `window_days=370 --limit 1400`.
  - Insiders: `HISTORY_FLOOR = "2025-10-01"` in `sec_form4.ts` is now the default floor for
    `sec_form4_history` (was January 1, 2026).
  - Contracts: `USASPENDING_WINDOW_DAYS` default is now 400 (14 slices). The site still shows
    180 days; the older rows are stored but not displayed until Peter decides the display
    window. Company searches now page up to 3 × 100. Worst case the job makes ~870 requests
    (~22 minutes); it shares the 55-minute "money" job with FEC's 25-minute budget — watch it.
  - Lobbying and donations: NOT extended. Finding: `senate_lda` stores the newest 60 pages
    of the current filing year per run, so the lobbying totals on the site are a sample, the
    same kind of problem contracts had. A full pull is its own piece of work.
- **Results so far.** Congress Jan 1 → today complete (400 filings; site: 97 members, 3,431
  trades). Contracts rewrite live: 3,333 rows on the first run, NAICS populated, site shows
  3,334 awards / $93.91B. Insiders: run 1 4,527 filings, run 2 4,357, zero quarantines,
  run 3 in progress at 17:10 UTC.
- **The Congress backfill grew the tracked-ticker universe from ~106 to ~762 tickers**, so
  the insider history is several times larger than first sized (dozens of thousands of
  filings; each 42-minute run loads ~4,400). Completion signal: a `sec_form4_history` job
  that ends well under 42 minutes (the log line says "partial" either way; `history_complete`
  is only in `ingest_runs.stats`).
- **Freshness job fails** on "Members with trades but no party: 1" (a member added by the
  backfill). Run `congress_roster` with the next manual ingest; if it stays 1, find the name.

### SESSION STATE 2026-10-05 (night) — lobbying and donations history, self-restarting backfill

Peter, ~17:15 UTC: pull lobbying in full back to October 2025 and extend donations too.

- **Lobbying** — new on-demand source `senate_lda_history` (in `senate_lda.ts`). Walks every
  filing POSTED since 2025-10-01, oldest first; 112,256 filings in that window (live API,
  2026-10-05). Resumes from `ingest_runs.stats.cursor`; 42-minute budget; "partial" until
  done. Issue descriptions are not stored (site uses codes only). With `LDA_API_KEY` it paces
  at 750 ms (lda.gov publishes 120/minute for keyed clients).
  - Site: the lobbying query in `flagship.ts` now keeps ONE row per registrant + client +
    period (latest posted wins) so amended reports are not counted twice, orders "newest" by
    the Senate's posted date instead of our load time, and reads up to 400,000 rows.
    Coverage wording changed to "every filing posted since October 2025" — true only once
    the history pass reports success.
- **Donations** — new on-demand source `fec_schedule_a_history` (own file) + migration 0012
  (`committees.donations_history_floor`, `_note`). Per committee, once: all receipts since
  2025-10-01 when the committee has <= 3,000 of them; otherwise the newest 200 from each
  30-day slice (conduits hold tens of millions — ActBlue 47M). 600 requests / 30 minutes a
  run. Stops if the database exceeds 400 MB (`FEC_HISTORY_MAX_DB_MB`) and logs the size.
  FEC facts found: `sort=-contribution_receipt_amount` times out (504) even for one member
  committee; the first page's `pagination.count` gives the committee's receipt count.
  - The site still shows donations for 90 days and contracts for 180; the older rows are
    stored, not displayed. Peter has not decided the display windows.
- **`backfill.yml`** (delivered in `_workflows-2026-10-05/` for Peter to copy into
  `.github/workflows/`): runs the three history sources in parallel jobs, redeploys, and
  re-dispatches itself with whatever still printed "(partial)", counting `remaining` down
  from 30. A failed job is not retried — a red run stops that source's chain. Replaces the
  manual re-dispatching done earlier today. `sec_form4_history` now reports "partial" only
  when it stopped on its budget.
- Tested locally only (fake APIs + local Postgres): resume, failure mid-run, completion,
  budget stop, database guard, site build, `astro check`. Not yet run live.

### Size (market-cap band) filter — 2026-10-05, Peter: "filter by market cap ranges"

- **No price feed** (docs/04 #33 stands). Size is estimated from SEC filings only:
  shares outstanding (10-Q/10-K cover) × median of the company's latest open-market Form 4
  prices in its primary ticker (400 days); fallback public float from the latest 10-K;
  if the two differ by more than 20×, the float wins. Logic and bands: `web/src/lib/capband.ts`
  (mega ≥ $200B, large ≥ $10B, mid ≥ $2B, small ≥ $300M, micro below).
- **Data:** migration 0013 `company_size` (RLS on, no public policy). New source
  `sec_company_size` (`ingest/src/sources/sec_company_size.ts`): the SEC XBRL frames API
  returns one fact for every filer per quarter in one request (~4,400 rows); 14 requests
  cover shares (6 quarters) and float (8 quarters). It also runs at the end of the daily
  `sec_form4` pass, so no workflow change was needed. Multi-class filers (Alphabet, Meta,
  Berkshire, Visa, NVIDIA in some quarters) have no single shares figure in frames and use
  float. Funds/ETFs have neither and drop out when a band is selected.
- **Site:** `/data/heatmap-*.json` now carry `caps` (ticker → band). `Heatmap.astro` has a
  `data-ctl="cap"` select; `scripts/heatmap.ts` filters on it and keeps it in the URL hash
  (`#cap=large`). `scripts/verify-filters.mjs` drives the new control and has its own oracle
  for it. Methodology page explains the estimate.
- Verified locally only: fake frames API + local DB; build; `astro check` 0 errors;
  `verify-filters` 427 states, 0 mismatches; screenshot of the bar. The frames API shape was
  checked against the real SEC in a browser. First live run still to be read — check that
  obvious names land in the right band before trusting it.

### Deploy race found and fixed — 2026-10-05 ~19:20 UTC

- Peter: "the size dropdown should be called market cap, also it disappeared."
- **Why it disappeared:** `deploy.yml` is also called at the end of `ingest.yml` and
  `backfill.yml`, and it checked out the commit THAT RUN started on. The backfill run that
  began at 18:01 on `e62bf01` finished at 18:44 and redeployed `e62bf01`, undoing the 18:34
  deploy of `b14d770` (the filter). Any long run that straddles a push did this.
- **Fix:** `deploy.yml` now checks out `ref: main`, so every deploy builds the newest code.
  Delivered as `_workflows-2026-10-05/deploy.yml` (workflow files cannot be written by the
  bridge; Peter copies it into `.github/workflows/`).
- The filter is now labelled **Market cap** ("Any market cap" when unset). Bands and logic
  unchanged; the methodology page still says the figure is an estimate from filings.

### Daily insider run was failing — found 2026-10-05 19:40 UTC

- The scheduled `ingest` (fired 18:25 UTC, nine hours late) failed in `sec_form4`:
  "52 rows quarantined (limit 50)". The TS jobs did not print quarantine reasons, so the cause
  is inferred, not read: the Congress backfill grew the tracked set to ~760 tickers, and
  tickers with no SEC company CIK (funds, ETFs, foreign, delisted) were each quarantined.
- Fix: such tickers are counted and sampled in stats (`tickers_unresolved_sample`) and
  named in one log line, not quarantined. `lib/run.ts` now prints the first 60 quarantine
  reasons to the job log for every TS source. If the next daily run still trips the breaker,
  the log will say why.
- Deploy flip-flop on 2026-10-05 evening: runs started before `c9688a4` still carry the old
  `deploy.yml` and redeploy their own commit when they finish. Settles once those runs are
  done; a manual `deploy` run from main fixes it at any time.

### TradingView price + chart on ticker pages — 2026-10-05 (Peter: add the free widgets, hold the paid feed)

- `web/src/components/TradingView.astro` + `web/src/scripts/tradingview.ts`, placed on
  `/stocks/[ticker]/` (equity/etf/adr only) under the figure strip: TradingView's free
  Symbol Info widget (price, change) and Advanced Chart. Loaded lazily, rebuilt on theme
  change, TradingView branding kept, note says US prices are delayed.
- Not a change to docs/04 #33: TradingView shows its own data in its own frames; the site
  stores and publishes no prices. The data cannot be read back out, so market-cap bands stay
  the filings-based estimate. A licensed feed (Twelve Data Venture, $414/month billed yearly,
  external display allowed — priced 2026-10-05) is on hold.
- Symbol is passed without an exchange prefix ("AAPL"); TradingView resolves it. Some
  tickers may show "only available on TradingView" or resolve to a non-US listing — not yet
  checked across the ~760 tickers.
- Verified locally only (the sandbox blocks tradingview.com): both embed scripts are created
  with the right config, re-created on theme change, no layout overflow at 390px, build and
  `astro check` clean, `verify-live --all` passes. Rendering to be confirmed on the live site.

### First live market-cap bands — checked 2026-10-05 22:20 UTC

- Live after GitHub's Actions outage cleared (~21:30 UTC): dropdown labelled "Market cap" on
  the three maps; TradingView block renders on ticker pages (two frames, 181 px and 438 px).
- First band data (build 22:15 UTC): insiders map 459 of 493 tickers banded; Congress map 393
  of 797. The Congress gap is mostly tickers whose insider filings are not loaded yet (no
  company row, e.g. JPM, XOM, GS at that time) — it closes as `sec_form4_history` proceeds
  and the daily pass refreshes `company_size`.
- Two wrong bands found and the rules changed (`capband.ts`, tests in
  `scripts/capband.test.ts`, run `npx tsx --test scripts/capband.test.ts`):
  - NOVT showed mega: its 10-K states a public float of $3.5 trillion (a units mistake). The
    old rule trusted the float when the two estimates disagreed; now shares × price wins.
  - NTES showed mega: Form 20-F filers count ordinary shares but trade as ADSs. Shares ×
    price is now used only for companies that also report a public float; 20-F filers are
    left unbanded. (Foreign-issuer insiders file Form 4s since March 2026, which is why they
    have prices at all.)
  - Anything above $6 trillion is discarded.
- Not verified: SNDK and STX show mega; plausible only if their 2026 share prices are very
  high — no price source here to check against.

### Backfill state at 02:30 UTC, 2026-10-06 — lobbying done, donations pass fixed

- **Lobbying history: complete.** Eight cycles (18:01 → 01:15 UTC); the last one ended early
  and the chain did not re-queue it. Live `/lobbying/`: 55,894 filings for 2026 reporting
  $3.39B (was 2,133 / $37M as a sample). Ran keyless (~600 pages a cycle) — `LDA_API_KEY`
  is not set or not accepted.
- **Donations history: stalled, fixed in code.** The 00:42 UTC job was cancelled by its
  45-minute timeout: 600 requests in the first 15 minutes of each ~47-minute cycle put
  ~1,200 calls in one hour, the FEC answered 429 with a long Retry-After, and `lib/http`
  slept on it. Fixes: `lib/http.ts` no longer waits on a Retry-After above 90 s (and has a
  `noRetryOn429` option); `fec_schedule_a_history` paces at one request per 3.7 s (973/hour
  ceiling), runs 36 minutes, and on a 429 pauses five minutes and retries inside its budget.
  The cancelled job also ended the backfill chain (nothing reported "partial").
- **Insider history: fell out of the chain during GitHub's Actions outage** (its job was
  cancelled while queued at 20:55 UTC, so it never reported "partial"). One manual run at
  21:43 UTC; none since. Restarted 02:30 UTC via `backfill.yml` defaults.
- **Market-cap bands after the rule fix:** NOVT mid, NTES unbanded — confirmed live. Congress
  map 378 of 797 tickers banded; JPM, XOM, GS still unbanded until their insider filings load.
- GitHub's unauthenticated API allows ~60 calls an hour from the browser; the checks were
  hitting that. Job logs sometimes do not render in the hidden browser window.

### Trade values: a row total in the Form 4 price box (2026-10-06)

- **Symptom:** `/stocks/crwv` showed Magnetar Financial LLC selling "$68618B". Cause: on its
  CoreWeave call-option sales (e.g. accession 0001104659-26-097430, 2026-08-12) Magnetar put the
  total premium for the row in "price per share" (627,486 options, "price" $12,502,658.55 =
  $19.925 each). `flagship.ts` multiplied shares × price, squaring the quantity.
- **Rule, in `shared/src/tradevalue.ts` (tests: `npx tsx --test scripts/tradevalue.test.ts`):**
  the price box holds the row total when a derivative's price is over 3× the stock's typical
  price (median of its open-market insider trades; over $25,000 when there is none), or a stock
  row's price is over 50× that median. Then value = the box, displayed price = box ÷ units. Any
  value above $1 trillion is dropped. The database keeps the numbers exactly as filed.
- `flagship.ts` applies it once when building the model, so every chart, table and heatmap gets
  the corrected value and per-unit price. `x_daily.ts` gives derivative rows no dollar value
  and leaves them out of cluster buys. `viz.ts` `usd()` now prints trillions as "T".

### Deploys failed 04:49–11:13 UTC, 2026-10-06: insiders heatmap file over 25 MiB

- **Symptom:** every deploy (backfill runs and the push of `b1706a1`) failed at "Deploy to
  Cloudflare Workers": `Asset too large … data/heatmap-insiders.json with a size of 41.4 MiB`.
  Cloudflare's limit is 25 MiB per static asset. The insider history pass had filled a year of
  Form 4 rows; the site stayed on the 04:05 UTC build until this fix.
- **Fix:** the insiders rows are packed (`web/src/lib/heatmap-pack.ts`: each ticker, filer and
  filing written once, a row is a short array; lossless) and split by age —
  `/data/heatmap-insiders.json` holds the last 90 days, `/data/heatmap-insiders-older.json` the
  rest of the year, fetched by `scripts/heatmap.ts` only when the 1Y window is chosen
  (`root.dataset.older`: none / idle / loading / loaded / failed). Estimate for the live data:
  about 4 MiB and 11 MiB.
- **Guard:** `splitInsiders` cuts the older file's far end a month at a time if it would pass
  20 MiB, and the build log prints both sizes (`heatmap-insiders: N rows in the last 90 days …`).
  A shorter 1Y map, never a failed deploy.
- Tests: `npx tsx --test scripts/heatmap-pack.test.ts`; `scripts/verify-filters.mjs` reads both
  files with its own unpacker. The build was 55,761 files at the time — watch the file count too.
- **Insider history:** the 10:04 UTC backfill run finished its insiders job in 19 minutes and
  the chain stopped re-queuing, which is the completion signal (final count not yet read).

### Second deploy failure, 11:37 UTC 2026-10-06: over 20,000 files (Workers Free)

- With the 25 MiB file fixed, `wrangler deploy` failed on the next limit: "27,889 static asset
  files, which exceeds the Workers Free limit of 20,000 … per Worker version" (code 10304;
  Workers Paid allows 100,000). The 04:05 UTC build had 7,394 insider pages (about 17,600 files);
  the finished insider history brought roughly 12,500 insiders, each with a page **and** an
  `/embed/insiders/<slug>/` page.
- **Fix:** `web/src/pages/embed/insiders/[slug].astro` deleted; `VizPerson.astro` offers
  "Embed this chart" for members of Congress only. Stock and Congress embeds are unchanged.
  Expected count about 15,400 files.
- **Headroom is about 4,600 files.** Every new insider adds one page. If the tracked universe
  grows much, either move to Workers Paid or stop giving a page to insiders with no
  open-market trades. `wrangler` prints the count it read; the API error states the real one.

### Derivative rows are out of every buy/sell total (2026-10-06, after the Magnetar fix went live)

- Deploy of `6146262` succeeded 11:47 UTC: live `/stocks/crwv/` shows Magnetar at $4.3B (was
  "$68618B"); heatmap files are 1.8 MiB (24,168 rows, last 90 days) and 7.1 MiB (103,412 older).
- Peter's follow-up: option rows distort the collective numbers generally. They did — a put
  bought counted as dollars "bought" of the stock, a call sold as dollars "sold".
- **Rule:** in `flagship.ts`, a Form 4 row with `is_derivative` and side buy/sell gets side
  `option`. Every aggregate keys on side buy/sell, so derivative rows drop out of who-is-trading,
  net buying/selling, the tape, biggest trades and ratios; they stay in the tables as
  "Option / conversion · derivative" with their value. `insiderRows` leaves them off the heatmap.
  Methodology says so. The database is unchanged.
- Not changed: codes F (shares withheld for tax) and D (returned to the issuer) on stock rows
  still count as "sell" in who-is-trading (`codeToSide` in `sec_form4.ts`); the heatmap's default
  view and `isSignal` already count only P and S.

### Joint filings counted once; partial month off the trend line (2026-10-06)

- Peter asked whether the insiders "Buy / sell pressure" chart is really that skewed (14.7% buying
  over 30 days; a 97% point for October; busiest day $7.7B). Checked against the live heatmap
  files: selling far above buying is real, but two things were wrong.
- **Joint filers:** funds and trusts that hold a stake together each file a Form 4 for the same
  trade. Carlyle's Medline sale (26,105,840 shares at $41, 2026-03-10, $1.07B) was on file under
  seven owners and summed to $7.6B; same pattern for ROL (three Rollins entities) and FANG.
  `web/src/lib/joint.ts`: Form 4 buy/sell rows from different filers with the same stock, date,
  code, share count and price, worth $250,000 or more, are one transaction; the earliest filing
  keeps it. In `flagship.ts` the others get `jointOf` and, in every list that spans filers
  (`model.txns`, security and company lists), side `other`; the filer's own `p.txns` keeps the row
  as filed. Off the heatmap; flagged "joint filing" in tables. Build log prints the count.
  Tests: `npx tsx --test scripts/joint.test.ts`.
- **Partial month:** `gaugeData` plotted the month in progress (33 trades, mostly Berkshire buying
  Lennar → 97%). The line is now the last twelve complete months.
- `x_daily.ts` "largest" skips a trade already taken (same ticker, date, value).
- Left as is, Peter's call: 10% owners account for about $60B of the $92B of open-market selling
  in the year (pre-dedupe); officers $13.6B, directors $18.8B. Cluster buys in `x_daily` still
  count joint filers as distinct insiders.

### Joint filings, second pass: match on holdings after the trade (2026-10-06, ~12:30 UTC)

- `6f66363` live 12:11 UTC: year of open-market insider selling fell from $92.4B to $75.9B,
  busiest day from $7.7B (Mar 10) to $3.8B (Sep 16).
- That $3.8B was still double: SGF FANG Holdings' 9,079,675 FANG shares at $205.26 sit in two
  consecutive accessions (…037009, …037010) under the **same** filer, which the first rule (different
  filers only) skipped. Eight such groups, about $2.1B over the year. But the same shape can be
  real: W. Nicholas Howley's TDG rows repeat 1,925 shares at one average price across three
  filings, which may be three accounts each selling an equal slice.
- **Rule now** (`lib/joint.ts`): rows are one trade when stock, date, code, shares, price **and
  shares owned after the transaction** match across different filings, value $250,000 or more.
  Different filers with no holding on file still merge; the same filer merges only when a
  holding is on file. `flagship.ts` reads the holding from the stored Form 4 payload
  (`owned_after`: n-th row of a filing = n-th payload entry, share count cross-checked).
  A same-filer repeat is also taken out of that filer's own page totals.
- Table flag is "also in another filing" (covers both cases).

### Data audit, part 1: coverage report and what it is for (2026-10-06, ~12:40 UTC)

Peter, after the 30-day Congress view showed 6 members: "stop and take a holistic view of the
way you ingest data … and the filtering." Measured against the sources (House Clerk index via
his local Congress PTR tool; live `/data/heatmap-congress.json`):

- **Senate: zero rows.** Known and documented (docs/04 #21, methodology), but the home page said
  "every STOCK Act trade" and the map offered a Senate filter. The Senate eFD listing shows at
  least 100 PTRs from 27 senators since March 2026.
- **House: 250 of 409** PTRs filed in 2026 have ticker rows on the map (362 electronic, 47
  paper per the Clerk index). Where the other ~160 are (held as needs_ocr, parsed with no
  ticker, never fetched) could not be told from outside the database — hence this report.
- **Buys vs sells is not skewed for Congress:** 1,787 buys ($98M) vs 1,948 sells ($131M) over
  the year. The 30-day view was 46 trades because the window used the **trade** date and
  members have 45 days to file; by filing date the same 30 days hold 292 trades by 15 members.
- One trade dated 2026-12-26 on a filing from 2026-02-09.

Changes in this push:
- `web/src/lib/coverage.ts` + `/data/coverage.json`: per source and month — filings on file,
  published, pending review, needs_ocr, paper, with rows, with ticker rows; transaction rows by
  side; last six runs per source (numeric stats only, e.g. `index_ptrs_2026`); row counts for
  lobbying / contracts / donations; data-quality counters. **Read this file first in any future
  data question.** Summary at `/methodology/#coverage`.
- Heatmap windows (7D/30D/90D/1Y) now count by **disclosure date** (`r.f ?? r.d`), in the
  client, the verifier oracle and the recent/older file split.
- `flagship.ts`: a trade date after its filing date is dropped (row kept).
- Home lede no longer claims every STOCK Act trade; Senate filter option says "not yet included".

Open, needs the coverage numbers and Peter's decisions: the House gap; a Senate route (his
machine can reach eFD; GitHub runners cannot); `--reprocess` is the only way a filing once
marked needs_ocr gets re-read; the 7-day default window loses filings if runs are skipped
for a week; late/missing scheduled runs.

### Data audit, part 2: what the coverage report showed (2026-10-06, 13:10 UTC)

Read from live `/data/coverage.json` (build 13:09 UTC):

- **House: ingestion is complete for what can be read.** 409 PTRs filed in 2026 on file = the
  Clerk index (409). 362 published (all the electronic ones); 47 paper filings held as
  `needs_ocr` (62 held in all, 12 months; `reviewQueuePending` 62). 113 House filers on file,
  103 with something published — ten members are invisible until their scans are transcribed.
  105 published 2026 filings have no ticker row: checked on the member pages, the no-ticker rows
  are bonds (454), other assets (136), funds (27), crypto (5) and 62 "stock (no ticker)".
- **Senate: 0 filings.** 100 senators are on the roster with no trades.
- **Database is 402 MB.** `fec_schedule_a_history` stopped itself at its 400 MB guard
  (requests 0 on the 12:17 UTC run): 423 of 806 committees have donation history. It was
  262 MB at 02:00 UTC — the insider history and donations added ~140 MB in ten hours.
  Supabase's free plan allows 500 MB. This push adds table sizes to the report to see where.
- **Form 4:** history pass complete (48,730 filings fetched, 896 tickers processed, 0 remaining,
  5 truncated at the page cap, 131 of 1,027 universe tickers have no SEC CIK). 2,600–6,800
  filings per month since 2025-10. **The daily `sec_form4` run's last two runs failed** (Oct 5,
  quarantine limit); the fix (`69b524a`) has not had a daily run since.
- **Donations daily pass covers 50 of 806 committees per run** (756 deferred), so a committee is
  refreshed about every 16 days.
- Quality counters: 10 trades dated after their filing (3 in the future), 20 Form 4 rows whose
  shares × price exceeds $1T (the price-box rule handles them), 759 rows with no ticker.
- No scheduled daily run had started by 13:11 UTC on Oct 6.

### Database plan and size (2026-10-06, 13:20 UTC)

- **The Supabase project is on the Pro plan ($25/month, 8 GB disk included)** — Peter, 2026-10-06.
  The 400 MB guard in `fec_schedule_a_history.ts` was written for the free plan's 500 MB and
  stopped donations history at 423 of 806 committees. Default is now 6,000 MB.
- Sizes at 401 MB total: donations 96 MB (464,131 rows), filings 74 MB (Form 4 payload 48 MB),
  lobbying 59 MB (104,757), raw_documents 37 MB, transactions 28 MB (128,112), contracts 4 MB.
  About 97 MB is outside the public tables (not traced).
- The site still displays donations for the last 90 days only; the stored history has no page yet.

### Senate PTRs: import from saved browser exports (2026-10-06, built, not yet run on real data)

Peter: "we need to fix this now" (Senate missing). Constraints that shaped it:
- eFD (efdsearch.senate.gov) sits behind bot protection; datacenter IPs and non-browser clients
  are refused. The vendored IIF client gets through by impersonating Chrome's TLS fingerprint —
  **not used here and not to be built** (project no-spoofing policy, docs/04 #21).
- The site loads normally in Peter's own Chrome. It requires accepting a statutory agreement
  (5 U.S.C. app. § 105(c): no commercial use except news and communications media disseminating
  to the general public; no credit rating; no solicitation). **Peter accepts that himself**;
  whether the site fits the media exception is his call.

Design:
- Reports are read in his browser session, and saved as
  `ingest/data/senate_ptr/export-YYYY-MM-DD.json` (`filings[]`: id, first, last, filer, title,
  url, date_received, kind ptr|paper, html). Later export files win per report id.
- `ingest/py/senate_import.py` (called from `congress_ptr_job.py` after the House loop, no
  workflow change): one `filings` row per report (source `senate_ptr`, external_id = eFD uuid),
  rows parsed by the vendored `senate_client.parse_ptr_html` (parser only). Paper → `needs_ocr`,
  no rows. An amendment ("… (Amendment N)") supersedes earlier versions of the same filer +
  report date: those keep `payload.superseded_by` and lose their rows. Senators are matched to
  the roster by surname, first name settling shared surnames (`pick_senator`); no match falls
  back to `resolve_person` (stat `senate_people_not_on_roster`). eFD's free-text asset type is
  mapped to the short codes (`job_asset_type`). Already-stored reports are skipped.
- `senate_ptr` has **no publish gate row**: rows stay unpublished until Peter approves the source
  (`node scripts/sample-source.mjs senate_ptr --approve`, or a gate migration).
- Web: `senateShown(model)` flips the House-only wording (home lede, map's Senate option,
  Congress/stock source notes, methodology) once a Senate report is public.
- Tests: `python3 ingest/py/test_senate_import.py` (10). End-to-end against a local database
  with the fixture: original, amendment, paper filing all correct; re-run processes nothing.
- Not yet seen: a real eFD report page (the fixture is synthetic). Updates are batches, not daily.

### Senate PTRs: first real read (2026-10-06, ~14:10 UTC)

- Peter accepted the eFD agreement in his Chrome. Read through that session, 1.5 s apart: the
  site's own report search (PTRs received since 10/01/2025) → **177 reports** (162 electronic,
  15 paper) from **32 senators**, 1,860 transaction rows, 1,106 with a ticker; all 162 pages
  fetched, 0 errors, every table has the nine expected columns. Export is 590 KB.
- Real pages parse with the vendored parser unchanged (checked on Fetterman 08/10/2026). Types
  seen: Purchase, Sale (Full), Sale (Partial), Exchange. Asset types: Stock, Municipal Security,
  Corporate Bond, Other, Stock Option, Non-Public Stock, Cryptocurrency.
- **Amendments are full copies** (Boozman 12/08/2025: 14 rows, Amendment 1: 14 rows, 13
  identical). 17 amendments in the window: 7 replace a report in the window, 10 amend reports
  from before October 2025 (their originals are not on file, so nothing is double-counted).
  A senator can file two reports on one day (13 such days), so `mark_superseded` now picks the
  earlier version by row overlap; on the real set every amendment matched (0 unmatched).
  Amendment rows carry no disclosure lag (it would be measured to the correction date).
- Expected after import: 155 live electronic reports (~1,745 rows), 7 superseded, 15 paper held.
- The export reaches the repo as one browser download that Peter moves into
  `ingest/data/senate_ptr/` — tool output is too small a channel for 590 KB.

### Senate PTRs loaded (2026-10-06, 14:04 UTC run 37475856200) — awaiting approval

- Export file verified after Peter's push (`f8f8d87`): 590,312 bytes, hash equal to the one
  computed in the browser. Local dry run and the live run agree exactly:
  **177 filings** (months match the eFD list), 15 paper held as needs_ocr, 7 superseded by an
  amendment, 155 with rows, **1,791 rows** (1,143 buys, 646 sells, 2 exchanges; 1,044 with a
  ticker; 33 options), 0 quarantined, 0 unmatched amendments. Published: 0 (no gate yet).
- 31 senators matched to the roster; **1 filer not on the roster: Alan Armstrong** — created as
  a new person with no state or party. Check the roster job picks him up.
- `db/migrations/0014_senate_ptr_gate.sql` adds the `senate_ptr` publish gate and publishes.
  **Pushing it is Peter's approval of the source.** After that the site's House-only wording
  switches off by itself (`senateShown`).
- To add newer Senate reports later: repeat the browser read (Peter accepts the eFD agreement,
  reports are fetched in his session, one download), save as a new
  `ingest/data/senate_ptr/export-YYYY-MM-DD.json`, push, run the Congress PTR workflow.

### Senate live — and a wrong-person match found on the live site (2026-10-06, 14:15 UTC)

- `786210b` (gate migration 0014) deployed 14:12 UTC: 818 Senate rows on the Congress map from
  20 senators; home lede and the Senate filter switched over.
- **Wrong attribution, live:** the reports of the late **Lindsey Graham** (filed Oct 2025 – Jan
  2026) were attached to **Darline Graham**, his sister, appointed to his seat and sworn in July
  2026. `pick_senator` matched on surname alone when only one sitting senator had it.
- The filer "not on the roster" was **Markwayne Mullin** (no longer a senator; Alan Armstrong
  holds an Oklahoma seat and matched correctly) — not Armstrong, as the previous note said.
- **Fix:** `pick_senator` now also requires the first names to agree (`first_names_agree`: same
  name, one the start of the other, a nickname table, or a nickname whose formal name starts
  with a filer initial). All 30 distinct filers in the first export map to the right roster
  row in the test; "Lindsey Graham" and "Markwayne Mullin" match nobody and become their own
  people (no state or party — former members are still not on the roster).
- Apply with the Congress PTR workflow, `extra_args: --reprocess` (re-attaches the filings and
  rewrites their rows).
- Lesson: a seat changes hands. Never match a filer to the roster on surname + seat alone when
  the filing may predate the current holder.

### 15:20 UTC check: deploy "failures" since the Senate went live; state of the day

- Every deploy since 14:11 UTC shows **failure**, but the site is updated each time: the failing
  step is the post-deploy link check, on one page — `/stocks/-- amcr/`. A Senate exchange row's
  ticker cell reads "-- AMCR" (one side has no symbol) and went through as a ticker.
  `senate_import.clean_ticker` now takes the cell's single valid symbol or none, and the import
  deletes securities whose ticker contains a space or starts with "--" once no row uses them.
  Needs the Congress PTR workflow with `--reprocess` (same run that applies the Graham fix).
- **Still unpushed at 15:18 UTC: the Lindsey/Darline Graham fix** — the wrong attribution is live.
- Donations history: running, past the old 400 MB stop — 508 of 806 committees, database 422 MB.
- No scheduled run fired on Oct 6: `ingest` (09:17 UTC) and Congress PTR (13:23 UTC) both
  absent by 15:18 UTC; the only Congress run was the manual one at 14:04. `sec_form4` daily has
  therefore not run since its two failures on Oct 5.
- The "cancelled" run conclusions seen all day are deploy jobs replaced by a newer deploy
  (concurrency group `deploy-web`), not errors.

### Former members get their party; why scheduled runs look missing (2026-10-06, ~15:50 UTC)

**Scheduled runs.** Nothing is broken or disabled (all workflows `active`, GitHub status
operational). GitHub starts this repo's scheduled runs hours after the cron time, every day:

| Workflow (cron, UTC) | Oct 2 | Oct 3 | Oct 4 | Oct 5 |
|---|---|---|---|---|
| ingest (09:17) | 15:28 | 14:10 | 14:40 | 18:25 |
| Congress PTR (13:23) | 18:18 | 17:08 | 17:23 | 21:08 |
| x-daily (15:47) | 20:01 | 18:45 | — | 22:12 |

So "no run by 15:18 UTC" on Oct 6 is the usual 5–9 hour delay, not a missed run. GitHub documents
schedule events as best-effort (delayed, sometimes dropped, under load). The only way to run at
a set time is to trigger `workflow_dispatch` from outside GitHub (dispatched runs start within
seconds — every manual run today did). Also: `ingest` has ended in **failure** on each of those
four days.

**Former members** (`congress_roster.ts`, `linkUnlinkedFilers`). The roster file holds sitting
members only. After the normal pass, filers that have reports but no Bioguide ID are looked up
in current + `legislators-historical.json` (fetched only when needed; last term within 4 years):
same chamber, same state if the filer row has one, surname present, first names agree
(`isSameMember` / `findMember`, unique match only). A match gets the Bioguide ID, party, state,
district and term dates; an ended term closes the role (`valid_to`). If the roster already has
that member, the filer row is merged into it. Checked in the dataset: Greene (R-GA-14, left
2026-01-05), Mullin (R-OK, left 2026-03-23), Lindsey Graham (R-SC, died 2026-07-11) are present.
- `findUnlinkedFilerBySeat` now skips a filer whose reports all predate the member's term start
  (a predecessor in the same seat with the same surname is not a duplicate).
- Because roles can now be closed: `resolve_person` (Python) matches an exact name in the
  chamber whether or not the role is active (active first), and `resolve_senator` tries sitting
  senators, then former ones — otherwise `--reprocess` would create a second person.
- Tests: `npx tsx --test ingest/src/sources/congress_roster.test.ts` (14). End to end on a local
  database with fixture rosters: the three former members linked with party and closed roles,
  Lindsey Graham not merged into Darline Graham, an unknown filer left alone.
- Run with: Actions → ingest → source `congress_roster`.

### Legal, privacy and trust basics (2026-10-07) — Peter: "do 2, look at NSNExplorer.com for ideas"

Not reviewed by a lawyer. Peter's answers: operator is "a Wyoming limited liability company"
(same wording as nsnexplorer.com; no company name published), contact address
`contact@spotthemoney.com` (**Peter sets up the forwarding** — until he does, mail to it bounces),
and the pages cover advertising now, before AdSense is switched on.

- **New pages:** `/privacy/`, `/terms/`, `/about/` (`web/src/pages/*.astro`; in the sitemap and
  `llms.txt`). Each has the answer block and a dated constant (`POLICY_UPDATED`, `TERMS_UPDATED`,
  `PAGE_UPDATED`) — change the date whenever the wording changes. Structure follows
  nsnexplorer.com's pages; the text is written for what this site does.
- **One contact address:** `CONTACT_EMAIL` in `web/src/lib/seo.ts` (footer, the three pages,
  corrections, `llms.txt`). `corrections@` is no longer used. The ingest user-agent strings still
  carry Peter's Gmail address (they identify the crawler to SEC and others) — unchanged.
- **Footer:** About · Methodology · Corrections · Terms · Privacy · Contact · llms.txt, plus a
  not-affiliated line. **Corrections page:** the draft "Use of this site" paragraph now points
  to Terms; the "Draft — needs review" note on the corrections policy itself is still there.
- **What the privacy page promises — keep these true:** no accounts, forms or email list; the
  site sets no cookies; one localStorage key (`theme`); Cloudflare Web Analytics only; TradingView
  widgets load from TradingView on stock pages; ads may be shown through Google AdSense with
  consent asked "where the law requires it"; requests answered within 30 days; future email
  alerts or accounts will be opt-in with unsubscribe and deletion.
  **Before setting `PUBLIC_AD_CLIENT`:** turn on Google's consent message (AdSense → Privacy &
  messaging) for EEA/UK/Swiss visitors, or the consent sentence is false. **Before adding any
  third-party script, form or account feature:** update the privacy page and its date first.
- **Third-party services (the audit):** Cloudflare (hosting, Web Analytics), Supabase (database,
  public records only, no visitor data), GitHub (code, scheduled jobs), TradingView (widgets on
  `/stocks/<ticker>/`), Google AdSense (off), self-hosted Outfit font (OFL). Nothing else loads
  from another host.
- **Reuse limits stated in Terms:** 5 U.S.C. § 13107(c) (congressional disclosure reports) and
  52 U.S.C. § 30111(a)(4) (FEC filings). Liability cap US$100; Wyoming law and courts.
- **Unsupported claims removed:** "every disclosed trade" / "every STOCK Act disclosure" /
  "every Form 4" in the default description, home JSON-LD, member, insider and stock page
  descriptions and two link labels — the site holds back scanned filings and tracks a set of
  tickers, so "every" was not true. `VizCongress` no longer says "Senate filings are not yet
  covered" once Senate reports are public. Ad slots now carry a visible "Advertisement" label.
- **Accessibility pass.** New `scripts/verify-a11y.mjs` (axe-core, WCAG 2 A/AA, one page of each
  type × light/dark × desktop/phone, plus the skip link). First run: 202 findings; now 0. Fixed:
  skip link + `<main id="main">`; text colours `--green-ink` / `--red-ink` (the fill green was
  4.29:1 as text; use the `-ink` tokens for any green/red TEXT); heatmap tile text is pure
  black or white (the softer inks fell to 4.2:1 on mid greens) and every tile has an
  `aria-label` (ticker, dollars, direction, trades); the map is a `group`, not an `img`; charts
  with links inside are `role="group"` (`linked()` in `viz.ts`); hover tooltips are
  `aria-hidden` (pointer-only; the facts are in labels and chart summaries); links inside running
  text are underlined; sideways-scrolling strips with nothing focusable become a Tab stop
  (`markScrollers` in `ui.ts`); the home map switch's tablist no longer contains a link; the
  search button's label matches its visible text; under-review rows are no longer dimmed.
  Run: `npm i --no-save playwright axe-core`, then
  `node scripts/verify-a11y.mjs http://127.0.0.1:4321` (or the live URL). **Install every
  `--no-save` tool in ONE npm command** (`playwright axe-core @astrojs/check typescript`): a
  second `npm i --no-save` removes the first set, and `astro check` then hangs on a prompt.
- Not covered by the check: TradingView and ad frames (excluded — not ours), real screen-reader
  use, the trade map's keyboard order (tiles are in size order, there can be hundreds).
  Provenance of the header/menu line icons is not recorded; the About page credits only the
  logo and charts as made for the site.
- Verified on the local build only: `astro check` 0 errors, 233-page build, `verify-live --all`,
  `verify-filters` (427 states, 0 mismatches), `verify-a11y` clean, 30 unit tests, screenshots.

**State carried over from 2026-10-06 (not written down then):** roster run linked 3 former
members and merged 1 duplicate — no member on the Congress map lacks a party; the scheduled
`ingest` at 15:55 UTC was fully green (daily `sec_form4` fix confirmed); donations history is
complete (806 of 806 committees, 924,040 receipts; database about 500 MB of 8 GB).

### Built-in sharing (2026-10-08) — Peter: "Built-in sharing now"

Peter's choices: every channel offered plus TikTok; pages, charts **and single trades** are
shareable; link previews keep the one site-wide image for now (per-member and per-stock preview
cards are on the roadmap, `docs/03` "Additions — 2026-10-08").

- **One dialog, four kinds of button.** `#shareDlg` in `BaseLayout.astro`, run by
  `web/src/scripts/share.ts`. Any element with `data-share` opens it:
  `page` (the button in every answer block — so every page with an answer block is shareable
  with no per-page work), `chart` (in every `Viz.astro` card), `trade` (the last column of
  `TxnTable.astro`), `map` ("Share this view" under the trade map; the link keeps the filter hash).
- **Channels:** Copy link; the phone's own share sheet ("More apps…", only where the browser has
  one); X, WhatsApp, Reddit, LinkedIn, Facebook, email; Copy text; Copy embed code (charts that
  have one); Save image (charts). **All are plain links built in the browser at click time — no
  SDK, pixel or third-party script, and nothing records a share.** The privacy page says so
  (date bumped to 2026-10-08); keep it true. Network names are text chips on purpose: no brand
  logos are drawn.
- **TikTok has no way to receive a link from a website** (no web share URL; checked 2026-10-08).
  Its chip hands over what TikTok does take: on a chart it makes the image (phone: opens the
  share sheet with the image file; desktop: downloads it) and copies the caption; elsewhere it
  copies the caption and says so.
- **Chart image.** `chartPng` copies the visible inline SVG, writes each element's computed
  colours onto the copy, and draws it on a 1200-wide canvas with the chart title, page title,
  legend, "spotthemoney.com" and the date. Follows the current theme. The trade map is HTML,
  not SVG, so it has a link but no image.
- **Anchors.** Every chart card has an id (`chartId(title)` → `#chart-weekly-flow`; pass `id` to
  `Viz` if two cards on one page ever share a title — the verifier fails on repeats). Every
  trade row has `id="t<transaction id>"` on its first appearance in a page (tracked in
  `Astro.locals.txnAnchors`; the preset feeds on `/insiders/` repeat rows). A shared trade link
  goes to the **filer's own page** at that row (`data-share-path`), falling back to the stock
  page, then the current page. Rows and charts highlight on arrival (`:target`).
  Known limit: tables show the newest 200 rows, so a link to an older trade of a very active
  filer opens the page without a highlighted row.
- **Wording.** `web/src/lib/sharetext.ts` `tradeSentence` builds the pre-filled line from the
  labels the row already shows ("Jane Doe sold $1M–$5M of NVDA on Sep 3, 2026; disclosed Sep 20,
  2026, 17 days later."). Option, exchange and other rows are never called buys or sells; no
  motive is stated. Under-review rows have no share button. Page shares use the page title;
  chart shares use the chart title + page title, with the chart's summary sentence as the
  longer text. Tests: `npx tsx --test scripts/sharetext.test.ts` (7).
- **Verifier:** `node scripts/verify-share.mjs <base-url>` (Playwright; axe-core optional) —
  222 checks: each button kind opens the dialog with the canonical link, every network link
  carries it, copy/caption/embed reach the clipboard, Save image yields a 1200-wide PNG, shared
  chart and trade links land on screen, the map link keeps `w=90`, row and chart anchors are
  unique, focus returns to the button, the dialog passes axe, and opening the menu contacts no
  other host. Runs against the live site too.
- Without JavaScript the buttons are hidden (`html:not(.js) [data-share]`).
- Verified on the local build only: `astro check` 0 errors, `verify-share` 222/222,
  `verify-a11y` clean, `verify-live --all`, `verify-filters` 427 states / 0 mismatches, 37 unit
  tests, screenshots (desktop light, phone dark) and one saved chart image looked at.
  Not tested: real phones' share sheets, the networks' own preview rendering.

### Guides and FAQ (2026-10-08) — Peter: "FAQ and beginner guides now"

Peter's choices: all four subject areas; 15 or more guides, "well SEO and GEO optimized with
internal linking and external linking"; FAQ answers also on the section pages; reader is a
retail investor; and **"when we change the site the necessary guide pages are also altered to
fit the changes."**

**STANDING RULE — guides move with the site.** After ANY change under `web/`, `ingest/` or
`shared/`, build, serve and run `node scripts/verify-guides.mjs http://127.0.0.1:4321` with the
other verifiers. If it reports STALE or LABEL: read the named guide against the change, fix
its wording (and set its `updated` date) if what it describes is now different, then
`node scripts/verify-guides.mjs --accept <slug>` and ship `reviewed.json` in the same push.
Never `--accept` without reading. A change that adds a feature, filter, source or rule a reader
would ask about gets a paragraph in the right guide (or a new guide) in the same push.

- **What exists.** 19 guides at `/guides/<slug>/` (Congress 5, insiders 6, Washington money 3,
  rates 3, using the site 2; about 14,400 words), a hub at `/guides/`, `/faq/` (70 questions,
  grouped), and a "Common questions" block at the foot of `/congress/`, `/insiders/`,
  `/stocks/`, `/washington/`, `/rates/` (`SectionFaq.astro`). "Guides" is in the header menu;
  Guides and FAQ are in the footer, the sitemap, the search index and `llms.txt`.
- **Guides are data, not pages.** `web/src/lib/guides/`: `types.ts` (the model, and the
  explanation of the three keep-in-step mechanisms), `congress.ts`, `insiders.ts`,
  `washington.ts`, `rates.ts`, `site.ts` (the text), `ctx.ts` (live values), `facts.ts` (dated
  outside facts), `index.ts`, `html.ts`, `reviewed.json`. One renderer:
  `pages/guides/[slug].astro`. The FAQ page and section blocks reuse the guides' own answers,
  so they cannot disagree with them.
- **Three mechanisms that keep them true:**
  1. *Live values* (`ctx.ts`): the 45-day deadline, the Form 4 late rule, market-cap bands, the
     joint-filing threshold, counts, held paper filings and the current I-Bond rate are read
     from the code and database at build time. Never type one of these into a guide.
  2. *`covers`* on each guide: the files (or `file#symbol`, one declaration) whose behaviour it
     describes. `verify-guides` hashes them (line endings ignored) against `reviewed.json`.
  3. *`ui`* on each guide: on-screen labels it quotes, and the page they must be on (36 today,
     mostly the trade map's filters).
  Plus *`facts.ts`*: nine outside facts, each with `asOf`, `recheckBy` and a source URL.
  `verify-guides` fails when one is past due. **First due: `tradingBan`, 2026-11-20** (status
  of the congressional stock-trading bill); then `fecLimits` 2027-02-15.
- **`scripts/verify-guides.mjs <base-url>`** — STALE, LABEL, LINK (113 internal links and their
  anchors), FACT, SHAPE (≥450 words, ≥4 sections, ≥3 questions, ≥4 internal links, ≥2 outside
  sources, Article + FAQPage markup). `--external` also requests every outside link (not run
  here: the sandbox cannot reach most of those hosts). Reads `/data/guides.json`, so it runs
  against the live site too. Self-tested: changing `JOINT_MIN_VALUE` or
  `CONGRESS_DEADLINE_DAYS` flags the right guides; a CRLF copy of a covered file does not.
- **SEO / answer-engine structure of every guide:** two-sentence answer block first; "In brief"
  facts; question headings whose first sentence answers them; tables for codes and ranges; the
  guide's own Q&A; "See it on this site" links; related guides; primary sources; Article +
  FAQPage JSON-LD (FAQPage also on `/faq/`; the section blocks carry none, on purpose).
  Titles ≤ 60 and descriptions ≤ 155 characters via `fitTitle` / `fitDescription`.
- **Facts were checked on 2026-10-08** by two research sweeps against primary sources, with a
  lead re-check of three (House roll call 280, Senate vote 253, FEC limits). Things worth
  knowing: no trading ban is law — H.R. 7008 passed the House 232–198 on 2026-07-22 and failed
  cloture 53–47 on 2026-09-30; insiders of foreign private issuers file Section 16 reports
  since 2026-03-18; `lda.senate.gov` now redirects to `lda.gov` (the ingest already uses `lda.gov`; the
  site's source link was updated to match). Not confirmed
  against a primary page: TreasuryDirect (blocks automated readers) — the I-Bond formula and
  rules are stated from the regulation and the rate comes from our own database.
- **Editorial rules for guides:** state what a filing shows, never why someone traded; no
  advice; on contested questions (a trading ban, 10b5-1 plans) give each side's case as its
  supporters make it; every outside claim has a primary source in `sources`.
- Verified on the local build only: `astro check` 0 errors, 254 pages / 287 files in the seed
  build (+22 pages), `verify-guides` clean, `verify-live --all`, `verify-a11y` (24 pages ×
  4, now including four guide pages), `verify-share` 222/222, `verify-filters`, 37 unit tests.

### Citation and source features (2026-10-08) — Peter: "Citation and source features now"

Peter's choices: all four features; formats plain + APA, MLA, Chicago; the data licence label
points to the Terms page instead of Creative Commons.

- **Cite.** `web/src/lib/cite.ts` (`citation(style, input)` → text + HTML with italics; tests
  `npx tsx --test scripts/cite.test.ts`, 8). The share dialog has a "Cite" block: style switch,
  the citation, "Copy citation" (copies rich text so italics survive in a word processor).
  Every answer block has a **Cite** button beside Share (`data-share-focus="cite"` opens the
  dialog at the citation, headed "Cite this page"). Charts and trades get the same block
  through their Share buttons. A citation gives the page's last-updated date
  (`data-updated` on the answer block; a trade uses its disclosure date) and today as the
  access date. **A trade's citation also names the original filing** with the row's source link.
- **Sources panel.** `SourcePanel.astro` under "Sources and method" on member, insider, stock
  and company pages: per official source, filings and rows on record, first and newest filing
  date (newest linked), and a link to the originals (EDGAR Form 4 list by CIK or ticker; House
  Clerk and Senate eFD search pages, which have no per-member address). Company pages add
  contracts and lobbying counts. It counts everything on record, not only the rows displayed.
- **Guide.** `/guides/how-to-cite-and-reuse/` (20th guide; footer link "How to cite"; linked
  from Terms). Its example table is produced by `cite.ts`, so it cannot show a format the menu
  does not produce.
- **For search and answer engines.** Every page: `citation_title` / `citation_author` /
  `citation_publication_date` / `citation_public_url`, `dcterms.*`, `article:modified_time`,
  `<link rel="license">`. `BaseLayout` takes an optional `modified` date (guides, privacy, terms
  and about pass theirs; data pages use the build date). Dataset JSON-LD gained `usageInfo`,
  `creditText` and `citation`. `llms.txt` states how to attribute.
- **Licence label changed:** Dataset JSON-LD said CC BY 4.0, which the Terms do not grant.
  It now points to `/terms/#reuse`. Not legal advice; for the lawyer's read with the Terms.
- Stale wording fixed on the way: member and stock pages said Senate reports appear "when
  that feed is live".
- The guide check did its job twice in this change: five guides flagged STALE (TxnTable,
  share.ts, terms.astro), each re-read; the trade-map guide gained a sentence about citing.
- `verify-share` now also checks the Cite button, all four formats, the copied citation, the
  original filing in a trade citation, and the sources panel (250 checks).
- Not done: archived copies of filings are not offered (the `raw-filings` bucket is private,
  and Senate reports carry use limits); no BibTeX/RIS; citations for the trade map view use the
  page title, not the filter state.
- Verified on the local build only: `astro check` 0 errors, `verify-guides` (20 guides),
  `verify-share` 250/250, `verify-live --all`, `verify-a11y`, `verify-filters`, 45 unit tests.

### Better politician profile pages (2026-10-08) — Peter: "Better politician profile pages now"

Peter said to go ahead without the usual questions; the choices below are mine and can be changed.

- **Member page rebuilt** (`web/src/pages/congress/[slug].astro`). Order: header facts (chamber,
  seat with the state spelled out, party, current term or "Left office", committee count, latest
  trade) → answer → jump links → figure strip (now also Purchases, Sales, Stocks traded) →
  Most-traded stocks → charts → Year by year / whose trades → How this record compares →
  Committee assignments → Disclosed trades → Filings → Related members → Questions → Sources.
  Members with no trades keep the header, committees and empty states and stay `noindex`.
- **Figures live in `web/src/lib/profile.ts`** (pure, tested in `scripts/profile.test.ts`, 5 tests):
  `memberProfile`, `peerStats` (members with ≥1 trade; medians; rank by trade count),
  `sameState`, `sameStocks`, `seatGroups`, `memberQa`, `stateName`, `seatName`, `partyName`.
  Every number is a count, a date or a sum of ranges as filed. No prices, no returns.
- **Committee assignments are new data.** Migration `0015_congress_committees.sql`
  (`congress_committees`, `congress_committee_members`; RLS on, no public policy). The
  `congress_roster` job now also reads `committees-current.json` and
  `committee-membership-current.json` from the same congress-legislators project (two more
  requests a day) and replaces the stored set in one transaction. A membership file with fewer
  than 500 seats is treated as broken and ignored; a failure in the committee pass never fails
  the roster (`stats.committees_error`). Env overrides: `CONGRESS_COMMITTEES_URL`,
  `CONGRESS_MEMBERSHIP_URL`. Until the job has run once after the migration, pages simply have
  no committee section. `flagship.ts` gained `Seat`, `model.seats`, and `Role.validFrom/validTo`.
- **Wording rules kept:** committees are "listed for context only"; the "Also on record" column
  (company has lobbying reports or federal contracts on its own page) says it describes the
  company, not the member; the questions never give a reason for a trade (tested). No photos.
- **Per-member questions** carry FAQPage data; Person data gained `identifier` (Bioguide),
  `affiliation` and `memberOf`.
- **Guides:** new section "What does a member's page on this site show?" in
  `how-to-read-a-congressional-trade-report`, which now covers `profile.ts` and the page file.
  Methodology has a "Member pages" paragraph (`#member-pages`); About names committee data.
- **New verifier:** `node scripts/verify-profile.mjs <base-url> [--sample N]` — on a sample of
  member pages checks that totals, year rows, owner rows, stock rows, the trade table, the
  questions and the structured data all agree, and that nothing runs off the side at 390 and
  1100px. Run it with the other verifiers after any change to the member page or `profile.ts`.
- **Header fix found on the way:** between 1024 and 1199px the six header links ran 32px past
  the edge on every page (since "Guides" joined the nav). Tightened in `global.css`.
- Stale sentence fixed: the empty-state answer for senators no longer says Senate filings are
  not ingested.
- Not done: committee pages (members of one committee and their trades); matching trades to
  committee remit (deliberately not attempted); donations to a member's campaign committee
  (committees are not linked to people in the database); former members have no committee
  history (the source lists current seats only); insider profile pages are unchanged.
- Verified on the local build only (real roster and committee files, synthetic trades):
  `astro check` 0 errors, `verify-profile` 755 checks on 25 members, `verify-guides` (20 guides),
  `verify-live --all`, `verify-a11y` 96 checks, `verify-share` 250, `verify-filters`, 66 unit
  tests. The committee job ran locally against the real files: 230 committees, 3,895 seats,
  531 members, none unmatched. Not verified: the job on GitHub Actions, live data.

### Free CSV downloads (2026-10-09) — Peter: "now Free CSV downloads"

No questions were asked (Peter: "just do it"); the choices below are mine and can be changed.

- **Hub at `/downloads/`** (footer link "Downloads", in the sitemap, search and `llms.txt`): every
  site-wide file with rows, size and newest date; how to get one member's or one ticker's file;
  a column dictionary; format notes; reuse limits (5 U.S.C. § 13107(c) for congressional rows).
- **Files** (all static, built with the site, no sign-up, nothing recorded):
  `congress-trades.csv`, `congress-members.csv`, `congress-committee-assignments.csv`,
  `insider-trades-latest.csv` (90 days) and `insider-trades-<period>.csv`,
  `lobbying-<period>.csv`, `federal-contracts.csv`, `treasury-yields.csv`,
  `tips-real-yields.csv`, `i-bond-rates.csv`, `cpi-u.csv`; plus
  `/downloads/congress/<slug>.csv` per member with trades and `/downloads/stocks/<ticker>.csv`
  per ticker with trades (same rows as the stock page, sibling securities included).
- **One catalogue:** `web/src/lib/downloads.ts` (`getDownloads()` → `files`, `member`, `stock`)
  feeds the hub, the endpoints (`pages/downloads/[file].csv.ts`, `congress/[slug].csv.ts`,
  `stocks/[ticker].csv.ts`), the `DownloadCsv.astro` link and Dataset `distribution` markup
  (`datasetLd({ downloads })`). A file with no rows is not built and not linked.
- **Writer:** `web/src/lib/csv.ts` — RFC 4180, CRLF, UTF-8 BOM (Excel), and a leading
  apostrophe on any text cell that starts with `= + - @` so a name from a filing can never run
  as a formula. Numbers plain, dates `YYYY-MM-DD`, `true`/`false`, blank for missing.
- **Size and count limits:** big sets are cut by quarter of disclosure, an over-size quarter by
  month, an over-size month into parts (`MAX_ROWS` 50,000 ≈ 15 MB; Cloudflare's limit is
  25 MiB a file). No file per corporate insider: that would add thousands of files against the
  20,000-file cap. Insider pages link to the file of the ticker they file most for. Expect
  roughly 1,100 new files on live data (about 900 tickers, 135 members, 40 site-wide).
- **Deliberately not offered:** campaign donations (the site holds a recent sample, not totals,
  and FEC sale-and-use limits cover donor details), market prices, anything not on a page.
  Rows flagged "under review" are included with `under_review = true`, as on the pages.
- **Download links** sit above the table on: member pages, stock pages, company pages (ticker
  file), insider pages (ticker file), `/congress/`, `/insiders/`, `/lobbying/`, `/contracts/`,
  and the three rates pages.
- **Words changed elsewhere:** Terms (`#reuse`, date 2026-10-09) and Privacy (new "Downloads"
  sentence, date 2026-10-09); Methodology `#downloads`; guide `how-to-cite-and-reuse` — the
  "bulk data" section is now "Can I download the data?", two new FAQs, new covers and labels.
- **New verifier:** `node scripts/verify-downloads.mjs <base-url> [--sample N]` (no browser):
  every listed file downloads, parses, has the stated row count and stays under 20 MB; trade
  files share one header and are well-formed; member and ticker files match their pages;
  totals agree with `congress-members.csv` and `/llms.txt`; pages that should link do; no
  donor or contact columns; no formula cells. Tests: `scripts/csv.test.ts`,
  `scripts/downloads.test.ts`.
- Also fixed: the comparison table said "41th" (live on Lloyd Doggett's page); `ordinal()` in
  `profile.ts`. `seo.ts` reads `import.meta.env?.` so the libraries load in unit tests.
  `verify-a11y` now includes `/downloads/` (25 pages).
- Live check of the member pages (`020368c`, 2026-10-09): header facts, jump links, stocks,
  by-year, owners, comparison (135 members), related members, 4 questions with matching FAQ
  data all present on `/congress/lloyd-doggett/`. Committees not yet shown: the roster job had
  not run since the migration.
- Not done: no JSON or Excel versions; no per-insider files; no "download this filtered map
  view"; no `X-Robots-Tag` on the files (the `_headers` pattern for `*.csv` is unconfirmed on
  Cloudflare, so it was left out rather than guessed).
- Verified on the local build only: `astro check` 0 errors, `verify-downloads` 1,261 checks,
  `verify-guides` (20 guides, 9 re-read and accepted), `verify-live --all`, `verify-profile`
  755, `verify-a11y` 100, `verify-share` 250, `verify-filters`, 74 unit tests.

### Stock, company and insider page layout; automatic internal linking (2026-10-09) — Peter: "next Stock, company and insider pages layout polish and Automatic internal linking enhancements"

These are items 2 and 3 of the suggestions list (Peter pasted the full list on 2026-10-09; the
numbering is: 1 politician pages, 2 stock/company/insider pages, 3 automatic internal linking,
4 accounts/follow/watchlists, 5 email signup on pages, 6 sharing, 7 FAQ and guides, 8 citation,
9 CSV downloads, then the unnumbered "Legal, Privacy & Website Trust" block). No questions asked.

- **One layout for every entity page**, matching the member page: header facts (`dl.facts`),
  answer, jump links, figures, charts, "who" tables, the transaction tables, related pages,
  "Guides for this page", sources.
  - Stock: facts (company, security type, size band, counts, latest trade); **Insiders trading
    X** and **Members of Congress trading X** tables (linked names, rows, open-market buys and
    sales, values or ranges, latest date); a folded table of rows by Form 4 code; **Related
    stocks**. The old "Who is filing" bullet list is gone.
  - Company: facts incl. EDGAR link and matched contract/lobbying counts; richer Insiders table;
    **Members of Congress who traded <ticker>** (the page computed these rows before and never
    showed them); issue names instead of codes in the lobbying table; **Related companies**.
  - Insider: facts; **What kind of transactions** (by code) beside rows by year; **Other
    insiders at <company>**.
- **Figures in `web/src/lib/entity.ts`** (pure; tests in `scripts/entity.test.ts`): `codeRows`,
  `yearRows`, `insiderRows`, `memberRows`, `relatedTickers`, `relatedCompanies`, `colleagues`,
  `sizeOf` (cached), `tickerPages`, `CODE_LABEL`. "Bought" for Form 4 means code P only.
  "Related" = filers in common, stated on the page as overlap in public filings and nothing else.
  There is no sector data (companies.sector is empty), so nothing is related by industry.
- **Automatic links in `web/src/lib/links.ts`:**
  - `orgPath` links a lobbying client, registrant or contract recipient to a company page on an
    exact normalised-name match, never when two companies share the name. Now used in the
    newest-filings and largest-awards tables and on company pages.
  - `flagHref`: flags in every trade table ("late", "10b5-1 plan", "derivative", "also in
    another filing", spouse/joint/child) are links to the guide that explains them.
  - `autolink` + `GLOSSARY`: in guides, the first mention of a term another guide explains
    becomes a link (max two per section, one per target per page, never to itself, never inside
    an existing link, heading, code or table, never where the guide already links by hand).
    Marked `data-auto`. A test checks every glossary and flag target is a real guide.
  - `LearnMore.astro`: "Guides for this page" on stock, company and insider pages; titles come
    from the guides data.
- **New verifier:** `node scripts/verify-links.mjs <base-url> [--sample N]` (no browser):
  broken internal links and anchors, orphans, click depth from home (full crawl only), entity
  pages missing facts / guide links / jump targets, automatic-link rules, flag links.
  Local full crawl: 5,232 checks, no orphans, deepest page 3 clicks from home. Against the live
  site use `--sample` (a full crawl is ~17,000 requests).
- **Downloads follow-up from the live check of `e305810`:** all 76 files matched their stated
  row counts, the largest was 14.9 MB (insider 2026 Q1, 44,499 rows), but about 60 of them were
  old quarters with a handful of rows. `mergeOldSmall` now folds the run of small old quarters
  into one `insider-trades-before-<period>.csv`.
- Guides: `what-is-form-4` gained the description of the three page types (now covers
  `entity.ts`, `links.ts` and the three page files); methodology `#related-pages`.
- Not done from list items 1–3: profile photos (no licensed source; About says none are used),
  holdings (annual disclosures are not ingested), performance statistics (no price data
  licensed for display). Committees on member pages still wait on the first roster run.
- Verified on the local build only: `astro check` 0 errors, `verify-links` 5,232,
  `verify-guides` (20 guides, 7 re-read and accepted), `verify-downloads` 1,261,
  `verify-live --all`, `verify-profile` 755, `verify-a11y` 100, `verify-share` 250,
  `verify-filters`, 83 unit tests.

### Live check of `6c2f546` and a title repair (2026-10-09)

- `6c2f546` (stock/company/insider layout, automatic linking) is live. Checked on
  `/stocks/nvda/`, `/companies/nvidia-corp/`, `/insiders/huang-jen-hsun/`: header facts, working
  jump links, insider and member tables, related lists, "Guides for this page", flags linked
  (no unlinked "late" flags). Downloads hub now lists 26 files; the old small quarters are one
  `insider-trades-before-2025-q4.csv`. Committees still absent on member pages (roster job has
  not run since migration 0015).
- **Found live:** officer titles showed XML escapes as text ("EVP &amp; Chief Financial
  Officer" on `/insiders/kress-colette/` and wherever a role is printed). Old data: migration
  0008 repaired names, not titles. Fix: migration `0016_decode_xml_entities_in_titles.sql`
  (idempotent) plus `decodeEntities()` in `flagship.ts` applied to every officer title at build
  time, so the pages are right as soon as the deploy finishes whichever runs first.

### Trade map opens on a scatter chart; heatmap behind a switch (2026-10-09) — Peter, with a sketch

Peter's instructions: the main chart on the main pages defaults to the scatter in his sketch;
a switch **under the chart**, with a scatter icon on one side and a tile ("quadrant") icon on
the other, changes it to the heatmap; dots green for mostly buying, red for mostly selling,
red–yellow–green in between; default view Buying showing the right half, Net showing four
quadrants, Selling the left half; dots labelled with tickers; the small scatter stays at the
foot of those pages and a small heatmap joins it.

- **One component, two drawings.** `Heatmap.astro` + `scripts/heatmap.ts` still own the
  filters, summary, side list and URL hash. `state.chart` is `scatter` or `map`; the scatter is
  drawn by `web/src/scripts/scatter.ts` (pure: points in, SVG string out; tests in
  `scripts/scatter.test.ts`). Full-size maps open on `scatter` + view `buy`
  (`data-chart`, `data-view` on the root); `compact` maps open on `map` + `net`.
- **What a dot is.** Across = the page's own group (insiders on `/` and `/insiders/`, Congress
  on `/congress/`; on the combined map, whichever group the filters single out — `xClass()`):
  dollars bought (Buying, right half), dollars sold (Selling, left half), bought minus sold
  (Net, four quadrants). Up and down = the other group's buying minus selling. Size = dollars.
  Colour = share of all those dollars that were purchases, five stops red → orange → yellow →
  lime → green (`shareColor`). Signed log scales with a $10,000 dead zone; decade gridlines.
  The dot set is exactly the heatmap's tile set (`aggregate(filtered())`), so the summary's
  "Tickers" always equals the number of dots.
- **Labels:** biggest dots first, each in the first free spot beside its dot; never over a dot,
  another label or a corner caption; at most 90 (28 on a phone). Every dot links to the stock
  page, has an `aria-label`, and shows a tooltip with both groups' bought / sold / net.
- **The other group's numbers.** Home page: from the loaded rows, each group under its own
  filters. One-group pages: `/data/trade-cross.json` (`web/src/lib/trade-cross.ts`), per ticker
  and window, Congress = all members, insiders = open-market non-plan trades, windows counted
  back from the build date. Fetched the first time the scatter draws (`root.dataset.cross`).
  The line under the chart says which rule applies.
- **Switch.** `.hm-chart-switch` sits inside `.hm-mapcol`, directly under the chart on every
  screen size: icon · `role="switch"` button · icon (the icons are click targets, hidden from
  assistive tech; the switch carries the label). Reset clears filters, not the chart.
- **Links.** New links always carry `chart=`. A hash with filters but no `chart` key was
  shared before this change and opens the heatmap in the Net view, as it did then.
- **Small charts.** `MiniCharts.astro` ("More views") near the foot of `/`, `/congress/`,
  `/insiders/`: the small static Congress-vs-insiders scatter (already on the home page among
  its charts, so not repeated there) and a compact heatmap (window and view controls only).
- View buttons are now ordered Buying · Net · Selling. Section heading and chip on
  `/congress/` and `/insiders/` read "Trade map" (anchor still `#heatmap`). Home title unchanged.
- `verify-filters` runs its whole suite on whichever chart a page opens on, requires one dot per
  ticker and at least one label, then tests the switch, the hash, Reset and an old-style link.
- Guide `how-to-use-the-trade-map` rewritten for the scatter (new section `#heatmap`).
- Peter's sketch shows many dots on the centre line; that is real — most stocks are traded by
  one group only, so the other group's value is zero.
- Not done: no saved image of the scatter from "Share this view" (the map share is a link);
  the cross file ignores a one-group page's filters by design; labels are not user-toggleable.
- Verified on the local build only: `astro check` 0 errors, `verify-filters` 430 states / 0
  mismatches, `verify-a11y` 100, `verify-guides`, `verify-live --all`, `verify-links`,
  `verify-share` 250, 90 unit tests; a 1,200-dot render takes 28 ms and yields a 217 KB SVG.

### Small heatmap moved beside Leaderboards on the home page (2026-10-09)

- Live check of `5a8f97d`: scatter is the default on `/` (107 dots at 30 days, Buying) and
  `/congress/` (74); the switch, Reset, the hash and the small charts all behave as built.
  Read from the page's DOM — screenshots of the live site timed out, so the look with real
  data has not been seen by Claude.
- Peter: "Trade heatmap should not be under More Views, it should be to the right of
  Leaderboards." The small heatmap card is now its own component (`MiniHeatmap.astro`), placed
  after the Leaderboards card in `VizHome.astro`'s grid (right-hand column on desktop, below it
  on a phone). The home page no longer has a "More views" section. `/congress/` and
  `/insiders/` have no leaderboards and keep "More views" (small scatter + small heatmap).

### Trade map default is 90 days, Net view (2026-10-09) — Peter, with a screenshot of the filter bar

- Peter: "now that I look at it, make this the default view" — All insiders, every filter at its
  first option, Open-market, No 10b5-1 plans, **90D**, **Net**. Every map now opens that way
  (the three full-size maps and the small heatmaps); it was 30D, and Buying on the scatter.
  `Heatmap.astro` props `win` (default 90) and `view` (default `net`) → `data-window`,
  `data-view`; `heatmap.ts` reads both into `DEFAULTS`, so Reset returns to 90D / Net.
- **Shared links keep their meaning.** A link written from now on always carries `chart`, `w`
  and `view`. A link without `w` is older and means 30 days; without `view` it means Net (no
  `chart` key, before the scatter) or Buying (with one, shared on 2026-10-09).
- Fixed on the way: any hash at all was read as a saved view, so `/congress/#heatmap` (a jump
  link) opened the heatmap in place of the scatter. Only a hash with one of the map's own keys
  counts now.
- `verify-filters` checks what each page opens on, the jump link, three generations of old
  link, and that a written link states chart, window and view. Guide
  `how-to-use-the-trade-map` reworded (opens on 90 days / Net).
- Not changed: the answer blocks and figure strips above the maps still talk about the last 30
  days (they are separate counts, not the map's window).
- Verified on the local build only: `astro check` 0 errors, `verify-filters` 448 states + link
  checks / 0 mismatches, `verify-guides`, `verify-live --all`, `verify-a11y` 100, 90 unit tests.

### Google Analytics 4 (2026-10-10) — Peter: "set up a GA4 property for this site"

Peter's choices: its own GA account (not under pfouge.com or a client account); consent mode by
region; keep Cloudflare Web Analytics alongside.

- **GA setup (done in Chrome; Peter created the account and accepted Google's terms himself):**
  account `spotthemoney.com` (411497541), property `spotthemoney.com` (558401102), web stream
  `https://spotthemoney.com` (16103187243), **measurement ID `G-Y9940NMJKF`**. Account
  data-sharing boxes all off. Time zone New York (Eastern), USD, industry Finance. Event and
  user data retention 14 months. Google signals off; user-provided data off.
  Enhanced measurement: page views (history-change page views OFF) and scrolls only — outbound
  clicks, site search, forms, video and file downloads OFF.
- **Why those switches are off — keep them off:** outbound clicks would record share links
  (privacy page: "we do not record what you share"); file downloads would log CSV downloads per
  visitor; history-change page views would count every trade-map filter change (it rewrites
  the URL hash) as a page view.
- **Code:** `web/src/components/Analytics.astro` (in `BaseLayout`; not in `EmbedLayout`, so
  embeds carry no analytics). Consent defaults: EEA + UK + CH → `analytics_storage` denied
  (cookieless pings, no banner); elsewhere granted unless the browser sends Global Privacy
  Control; all ad consent types denied everywhere. Config: signals and ad personalisation off,
  `cookie_expires` 13 months. `PUBLIC_GA_MEASUREMENT_ID` overrides the ID; empty turns GA off.
- **Privacy page rewritten** (`POLICY_UPDATED` 2026-10-10): what GA records, the two `_ga`
  cookies and their lifetime, the region rule, GPC honoured, 14-month retention, Google as
  processor, opt-out add-on. About credits list both analytics tools.
  **Before ads go on:** a Google consent message must grant ad consent in the EEA/UK/CH, and
  the privacy page must say so first. Nothing on the site asks for consent today.
- `verify-share` map check now uses a 30-day window (90 is the default since 2026-10-09, so it
  never appears in a link).
- Verified on the local build: `astro check` 0 errors, `verify-guides`, `verify-live --all`,
  `verify-share` 250/250, `verify-a11y` 100, `verify-filters` 0 mismatches; in Chromium the page
  queues the region default, then `granted` (or `denied` with GPC), then config with the ID;
  embeds load no Google script. GA receiving hits is checked on the live site after the push.

### Accounts and watchlists with WorkOS (2026-10-10) — Peter: "start item 4 (watchlists and alerts) on spotthemoney with WorkOS"

Peter's choices: one WorkOS team (`pfouge.com`) for all his sites, one project per site
(`spotthemoney`); sign-in by emailed code plus Google, Microsoft and GitHub (no Apple); alerts
on the site now, email alerts with item 5; lists private until shared with a link.

- **WorkOS (set up in Chrome; Peter created the team and added billing himself):** project
  `spotthemoney`, Production environment `environment_01M4KVTRT7PSY6KV0GBQ3ZQQQ0`, application
  `spotthemoney.com`, **client ID `client_01M4KVTS09DN5NFTRKV5GH7ZCG`** (public). Magic Auth on
  (email code). Redirect URI `https://spotthemoney.com/auth/callback`; initiate-login URI
  `/auth/login`; sign-out URI `https://spotthemoney.com/`. Sessions: 365-day max, 5-minute access
  token, **30-day inactivity** (was 2). JWT template `{"role": "authenticated"}` (Supabase needs
  it). Google, Microsoft and GitHub sign-in are enabled (see "Sign-in providers" below); each is an
  OAuth app at that company whose client ID + secret is pasted into WorkOS → Authentication →
  Providers (Peter pastes secrets).
- **Supabase:** Third-party auth → WorkOS, issuer
  `https://api.workos.com/user_management/client_01M4KVTS09DN5NFTRKV5GH7ZCG` (enabled). The Worker
  uses the publishable key `sb_publishable_…` (public by design; in `web/wrangler.jsonc` vars).
- **Database:** `db/migrations/0017_accounts_watchlists.sql` replaces the unused 0002 account
  tables (refuses if any has rows) with `accounts` (WorkOS user id, text), `watchlists`,
  `watchlist_items` (kind member/insider/stock/company + the page's slug or ticker). RLS keys on
  `app_user_id()` = `auth.jwt()->>'sub'`. All access goes through functions called by PostgREST
  as the visitor: `my_state`, `account_touch`, `follow`, `list_save`, `item_move`, `watch_feed`
  (+`watch_feed_rows`), `mark_feed_seen`, `list_copy`, `account_delete`; `public_watchlist` is
  the only definer-rights function and returns no account id or email. Limits: 20 lists, 500 items.
- **Worker routes (first on-demand routes on the site):** `/auth/login` (state cookie, canonical
  host), `/auth/callback`, `/auth/logout` (POST only), `/api/[action]` (me, feed, follow, list,
  move, copy, seen, delete-account, public). Code: `web/src/lib/account.ts` (pure),
  `web/src/lib/server/session.ts` (WorkOS SDK `@workos-inc/node` 10.14.0, sealed session cookie,
  refresh, `rpc()`). POSTs must carry the request's own Origin. Responses `private, no-store`.
- **Build output moved:** with on-demand routes the adapter writes `web/dist/server/wrangler.json`
  (Worker + assets) instead of `dist/client/wrangler.json`. `deploy.yml` must deploy whichever
  exists — new copy in `_workflows-2026-10-10/deploy.yml` (Peter copies it into
  `.github/workflows/`; the bridge cannot write there). Static pages are still served as assets
  without running the Worker. `postgres` must never be imported by an on-demand route, and an
  on-demand page may not use `BaseLayout` (its ticker tape reads the database) — the watchlist
  pages are static shells filled by `src/scripts/watchlist.ts`.
- **Pages:** `Follow.astro` beside the h1 on member, insider, stock and company pages; header
  bookmark link `#acctBtn` with a new-trades badge; `/watchlist/` and `/watchlist/shared/#<slug>`
  (noindex). Anonymous visitors never call the Worker: `src/scripts/account.ts` asks `/api/me`
  only when the readable `stm_signed_in` cookie exists. Master switch `ACCOUNTS_ENABLED` in
  `web/src/lib/account.ts` — **false in the first push** (secrets cannot be added to an
  assets-only Worker), flipped to true once `WORKOS_API_KEY` and `WORKOS_COOKIE_PASSWORD` are
  set as Worker secrets.
- **Words:** privacy page `#accounts` (what an account keeps, WorkOS, three cookies, session
  storage, shared lists, deletion, 7-day backups, no emails yet); Terms `#accounts` (date
  2026-10-10); About credits WorkOS; new guide `how-to-follow-members-insiders-and-stocks`;
  member and Form 4 guides mention the Follow button.
- **Verifiers:** `node scripts/verify-accounts-db.mjs <local-db>` (35 checks: anon refused,
  isolation between two users, sharing, copy, limits, unpublished rows never in the feed,
  delete); `node scripts/verify-accounts-e2e.mjs <local-db>` (36 checks: the real Worker under
  `wrangler dev --local-upstream` against `scripts/accounts-fakes.mjs` — fake WorkOS with RS256
  tokens and fake PostgREST over local Postgres — sign-in, follow-after-sign-in, cookies,
  badge, feed, share, copy, cross-user refusal, token refresh, sign-out, delete); unit tests
  `scripts/account.test.ts`. The e2e run is flaky in this sandbox (wrangler dev's proxy drops
  connections now and then; a stray workerd on port 8787 also caused false 403s) — it passed
  36/36 on clean runs, with `ACCOUNTS_ENABLED` true.
- **Second push (same day):** `ba374ba` deployed; Peter set `WORKOS_API_KEY` (Production key
  `spotthemoney-worker`) and `WORKOS_COOKIE_PASSWORD` as Worker secrets in the Cloudflare
  dashboard. Live checks before the flip: `/api/me` → `{signedIn:false, available:true}`,
  `/api/public` reaches Supabase with the publishable key, `/auth/login` redirects to WorkOS,
  signed-out POST → 401. `ACCOUNTS_ENABLED` then set to true.
- Verified locally: `astro check` 0 errors, the two account verifiers, `verify-guides` (21),
  `verify-live --all`, `verify-a11y` 104, `verify-share` 250, `verify-filters`, 96 unit tests.
- **Sign-in providers (later the same day):** GitHub (OAuth app "Spot the Money" under
  github.com/pfouge, client `Ov23liwLFLJbqNTZKX9Z`) and Google (Cloud project `spotthemoney-511223`
  in the pfouge.com organisation, owner peter@pfouge.com; consent screen External, **In
  production**, no logo so no Google review; client `881333258431-iseqkn648lf9hfmcnc5734rabfpn0mud`)
  are enabled in WorkOS Production. "Return OAuth tokens" stays OFF for every provider. Google's
  screen says "continue to workos.com" until a WorkOS custom auth domain exists. **Microsoft:** app
  "Spot the Money" in Peter's own free Entra directory "Default Directory" (peterpfouge.onmicrosoft.com,
  signed in as peter@pfouge.com; never register it in a work account's directory), any Entra tenant +
  personal Microsoft accounts, Web redirect = the WorkOS Microsoft callback, client
  `3120d97b-c8e2-4498-a455-62569d2f6f0c`. Its client secret "WorkOS" **expires 2028-10-09**: make a
  new one under Certificates & secrets and paste its *Value* (not the Secret ID) into WorkOS before
  then. A Google project made by mistake under pfouge@gmail.com (`spotthemoney-511222`) was shut down.
- **Sign-out bug fixed (same push):** WorkOS refresh tokens are single-use. The watchlist page
  asked `/api/me` twice at once (header script + page), both refreshed an expired 5-minute token,
  one failed, and the failure cleared the cookies. Now `loadMe()` shares an in-flight request and
  `getSession()` clears cookies only when the cookie itself is unreadable; `verify-accounts-e2e`
  checks both (40 checks). `/auth/callback` with no code and no state now says "Sign-in did not
  complete": in Peter's main Chrome profile AuthKit returns to the callback with nothing (seen
  in Worker logs; a clean browser works) — cause not found, likely that profile's WorkOS state.
- Cloudflare Workers observability (Logs) works on the free plan: dashboard → spotthemoney →
  Observability shows every Worker request with its full URL. Bots probe `/api/.env` etc. daily (404s).

### Watchlist cards (2026-10-10, evening) — Peter: "widgets next to each stock I follow, stacked"

Peter's choices: widgets for every kind of followed page; 3-month price charts; shared lists show
them too; and each stock's line lists the insiders (and members) who traded it in the window.

- **What a row shows** (`/watchlist/` and `/watchlist/shared/`): name | widget | details on one
  line (stacked under 900px). Stock or company: TradingView's free **Mini Chart**
  (`embed-widget-mini-symbol-overview.js`, `dateRange: "3M"`, `largeChartUrl` = our stock or
  company page) beside **Who traded it, last 90 days**: corporate insiders and members of Congress,
  five of each (bought / sold, or buys, sales and range sum; latest date), "N more on the page".
  Member or insider: bars of trades disclosed per month for 12 months (buys up, sales down; counts),
  latest trade, last-90-day totals, tickers traded. Members' seats are short ("Rep. D-AZ-4").
- **No price data passes through the site** (docs/04 #33 unchanged): the chart is TradingView's
  frame; only the slot is ours. Charted only for equity / ETF / ADR, the stock page's rule.
- **Data:** build-time `/data/watch/<kind>-<n>.json` (60 files: stock 16, company 8, member 4,
  insider 32 shards; `shardOf` = FNV-1a, in `web/src/lib/watchcards.ts`, which is pure and loaded
  by the browser). Built by `web/src/lib/watchcards-build.ts` from the same `insiderRows` /
  `memberRows` / labels the pages use, so cards cannot disagree with pages — only cover a shorter
  window (`WATCH_WINDOW_DAYS` = 90, by disclosure date, counted back from the build). One file per
  page was rejected: ~14,000 insider files against the 20,000-file limit.
- **Browser:** `web/src/scripts/watchcards.ts` (fetches only the shards a list needs, renders the
  cards), `scripts/dom.ts` (shared `h()`), `observeMini()` in `scripts/tradingview.ts` (lazy, one
  IntersectionObserver, rebuilt on theme change). No database or API change.
- **Words:** privacy page TradingView paragraph now names watchlists and shared lists (TradingView
  gets IP, browser and the ticker; never the account, email or lists). Guide
  `how-to-follow-members-insiders-and-stocks` describes the cards (window from `ctx.watchWindowDays`)
  and has a FAQ on where the charts come from.
- **Verifier:** `node scripts/verify-watchlist.mjs <base-url>` — reads the served card files, picks
  a stock, company, member and insider with trades, renders own list (desktop light, phone dark) and
  shared list with the account API answered in the browser; checks rows, chart slots, bars, counts
  vs the files, no overflow, no page errors, axe clean. Works against the live site. Unit tests:
  `npx tsx --test scripts/watchcards.test.ts` (4).
- Verified locally (synthetic data in `stm_acct`): `astro check` 0 errors, 84 unit tests,
  `verify-watchlist` all pass, `verify-guides` (21), `verify-live --all` (198 pages),
  `verify-accounts-e2e` 40/40 (one clean run after two flaky ones). TradingView is blocked in the
  sandbox; the mini chart itself was mounted on the live NVDA page in the browser pane before
  building and renders (price, change, 3-month line). Check a real watchlist after deploy.
- Not done: a window switch (30/90/365) on the cards; cards are as fresh as the last deploy, the
  trade list above them is live.
- **Live check of `754cc0f` (deploy #53):** 60 card files served (stock 1,218 / company 968 /
  member 542 / insider 12,771 cards; 8 MB in all, largest file 209 KB). Rendered on the live
  shared-list page in Chrome with a sample list fed in the browser: NVDA and AAPL mini charts load
  with real "who traded" lists, member (Alan Armstrong) and insider (Huang Jen Hsun) rows show bars,
  latest trade and totals; no sideways scroll. Note: the Claude desktop browser pane, when hidden,
  pauses IntersectionObserver, so charts there stay empty — check in Chrome or a visible pane.
  `verify-watchlist` now also requires the first chart to mount once on screen.

### Daily import failures fixed (2026-10-12) — Peter: "fix the setup first, then re-run"

Diagnosed from the Actions logs of runs 38152113545, 38294749376, 38312732656 (deploy check)
and 37957144123, 38063262128 (timeouts) before anything was changed.

- **Deploy check blocked by Cloudflare.** Since about 10:47 UTC on 2026-10-11 every request
  from a GitHub runner to spotthemoney.com gets a managed challenge ("Just a moment...",
  `cf-mitigated: challenge`). Cause: **Bot Fight Mode** on the zone (Free plan), almost certainly
  switched on in the security-settings session that morning; the toggle is not in the audit
  log. Bot Fight Mode cannot be skipped by WAF custom/skip rules or Page Rules (Cloudflare docs),
  so a secret-header skip rule would not work; the workers.dev URL would need workers.dev turned
  on for the Worker, which publishes a copy of the site outside Bot Fight Mode — **keep
  workers.dev off**. Chosen: a challenge is **inconclusive, never a failure**, and the proof of
  the deploy moved off the public website:
  `scripts/check-deployed-version.mjs` (the version `wrangler deploy` printed must serve 100% of
  traffic per `wrangler deployments status --json`), `scripts/verify-live.mjs` run against the
  build itself on the runner before deploying (`--fail-on-challenge`), then `scripts/probe-live.mjs`
  and `verify-live` against the live site, where a challenge is an Actions warning.
  Shared detector: `scripts/lib/cf-challenge.mjs`. Tests: `scripts/deploycheck.test.ts`.
- **Crawlers (read from Cloudflare's firewall events):** crawlers on Cloudflare's
  verified-bot list pass. **PerplexityBot and AzureAI-SearchBot
  are mostly challenged** — Peter's call whether to allow their published IP ranges with IP
  Access rules (the only thing that bypasses Bot Fight Mode on Free).
- **"money" group timeouts.** usaspending re-read 400 days every day (23–26 min) and FEC spent
  ~2.5 min a run retrying the same committees that answer 504, in series in one 55-minute job.
  Now: groups `lobbying-contracts` (senate_lda, usaspending) and `donations` (fec_committees,
  fec_schedule_a) run in parallel; usaspending does the newest 60 days daily and a full 400-day
  sweep when the last complete one is over 7 days old (`stats.mode`, `full_sweep_complete`),
  stopping at 35 minutes as "partial"; FEC's budget is 35 minutes, a request gets one retry, and
  a committee that answers 5xx is set aside for 3 days (`committees.donations_retry_after`,
  migration 0018) without moving its load-date floor. `politeFetch` gained a `retries` option.
- **Retry never ran after a timeout.** GitHub reports a job killed by `timeout-minutes` as
  "cancelled", and the retry only ran on "failure". It now runs on either (still not when a
  person cancels the run), per group, and passes `--skip-done-since=<migrate start>` so sources
  that already finished in this run are skipped. Test knob: dispatch `ingest` with
  `job_timeout_minutes` (default 55).
- **One upstream outage failed the whole run.** Rule in `scripts/lib/freshness-rule.mjs`
  (tests `scripts/freshness.test.ts`): a failed last run is **WARN** (Actions warning, run stays
  green) while a successful run happened within the allowance (`runDays × 24 h`, 48 h for daily
  sources); **FAILING** once that passes. STALE and NOT CONFIGURED unchanged.
- Verified locally: 89 unit tests, ingest `tsc`; migration 0018 twice; freshness check with
  faked runs (one-day failure → WARN and not counted, long failure → FAILING with last error);
  `--skip-done-since` skips and runs as expected; FEC set-aside and usaspending
  budget/full/recent against a fake API (`FEC_API_BASE`, `USASPENDING_API_BASE` — tests only);
  the build check under `python3 -m http.server` exactly as the workflow runs it (198 URLs).
  **The real proof is the Actions runs after the push** — see the next entry.

## Writing section (2026-11-01)

An articles section so an outside contributor can publish by adding one Markdown file and opening
a pull request. Built as a second content type beside the data-driven guides; nothing about the
guides changed.

- **Content.** `web/src/content.config.ts` defines two collections (Astro content layer, glob
  loader; `z` from `astro/zod`, `reference` from `astro:content`). `articles`:
  `web/src/content/articles/<slug>.md`, the file name is the URL slug (must match
  `^[a-z0-9]+(-[a-z0-9]+)*$`, otherwise the build throws a clear error). Fields: title (1–60),
  deck (70–155), published, updated?, author (reference to `authors`), tags (lowercase, default
  `[]`), original? (http/https URL), image? (path starting `/writing/`, file in
  `web/public/writing/<slug>/`), draft (default false). `authors`: `web/src/content/authors/<slug>.json`
  with name, bio (≤300), url, x, linkedin, github (handles or URLs). Both folders hold only a
  `.gitkeep`: **no sample article or author is committed**, and the build passes with none.
- **Data.** `web/src/lib/articles.ts`: `getArticles({ publicOnly? })` (newest first; excludes
  `draft: true` and `published` later than today UTC), `getAuthors`, `articlePath`, `authorPath`,
  `readingMinutes` (220 wpm, minimum 2). A missing author file fails the build with a message
  naming the article. **Scheduling:** a future-dated article goes live on its own at the first
  daily deploy on or after its date (ingest calls deploy every day); no second commit.
  `PUBLIC_SHOW_DRAFTS=1` (local preview only) also builds drafts and future-dated articles with a
  "Draft — not public" banner and noindex; sitemap, `llms.txt` and RSS always use `publicOnly`.
- **Pages.** `web/src/pages/writing/index.astro` (hub; empty state and noindex while nothing is
  published; CollectionPage + ItemList), `writing/[slug].astro` (article: byline, "Originally
  published at", hero image, body in `.prose.article-body`, tags, author box, More writing,
  disclaimer; Article JSON-LD with Person author, `isBasedOn`/`sameAs` when `original` is set),
  `writing/authors/[slug].astro` (Person JSON-LD; noindex when the author has no published
  article), `writing/rss.xml.ts` (hand-written RSS 2.0, newest 50). CSS at the end of
  `web/src/styles/writing.css` ("Writing section"), reusing `.guide-cards`, `.prose`, `.chip`, `.tag`.
- **Layout.** `BaseLayout.astro` gained optional `author`, `canonical`, `ogImage`, `ogType`,
  `published` props and a `head` slot (used for the RSS `<link rel="alternate">`); a page that
  passes none renders as before. An article with `original` set passes it as `canonical`. The
  footer links "Writing" next to "Guides" (the header nav is unchanged); the footer link is always
  present, even before the first article, and leads to the noindex empty hub.
- **Sitemap and llms.txt.** `lib/sitemap.ts` adds `/writing/` (only with ≥1 published article),
  each published article (lastmod = updated ?? published) and each author with ≥1 published
  article, all in the `pages` child sitemap. `llms.txt` gets a `## Writing` section (title link:
  deck) only when there is at least one.
- **Checker.** `scripts/check-articles.mjs`, run as `npm run check:articles` (root `package.json`).
  Plain Node, tiny front-matter parser, no dependencies. Checks every article and author file
  against the schema above plus: author file exists and parses, `updated` ≥ `published`, image
  file exists, links in the body to `/writing/<slug>/`, `/writing/authors/<slug>/` and files under
  `/writing/` resolve. One line per file, WARN for a future `published` date, exit 1 on any error.
  CI (`ci.yml`) does not run it; the build enforces the schema anyway.
- **Contributor guide.** `PUBLISHING-ARTICLES.md` at the repo root (not `docs/`: `/docs/` is
  gitignored here because it is the private nested docs repo). Branch `article/<slug>`, one article
  per pull request, open as draft against `main`; Peter merges and the next deploy publishes.

Live 2026-11-01 as 1de5782 (deploy 41363903954 green; /writing/ empty state, noindex, rss.xml 200, footer link checked in Chrome).

QA copy for article pull requests (2026-11-01): `.github/workflows/qa.yml` ("qa") runs on every pull request to `main` that touches `web/src/content/**` (same-repo branches only; `workflow_dispatch` with `pr_number` re-runs one). It builds the merge of the PR like `deploy.yml` (no migrations) with `PUBLIC_SHOW_DRAFTS=1`, rewrites the generated `wrangler.json` to Worker `spotthemoney-qa` on the custom domain `qa.spotthemoney.com`, adds `X-Robots-Tag: noindex, nofollow` to `_headers` and a disallow-all `robots.txt`, deploys, and keeps one comment (`<!-- stm-qa -->`) on the PR with a QA link per changed article. Concurrency group `qa`, so the last PR built is what QA shows. Production Worker, routes and `deploy.yml` are untouched. Documented for contributors in `PUBLISHING-ARTICLES.md` ("QA").

Pending articles in one QA, one-click publish (2026-11-01): `qa.yml` now builds main plus EVERY open article pull request (same-repo branches, drafts included), not just the latest. `scripts/pending-articles.sh qa|publish` lists the open PRs against main and copies ONLY files under `web/src/content/articles/`, `web/src/content/authors/` and `web/public/writing/` from each PR head over main (never code, workflows or packages; symlinks skipped; oldest PR first, newer wins on the same file). qa.yml triggers: PR opened/synchronize/reopened/ready_for_review/closed, push to main and `workflow_dispatch`, all on the content paths; concurrency group `qa` cancels older runs, so the newest run is the whole picture. `https://qa.spotthemoney.com/writing/` lists every article not live yet, and each included PR keeps its `<!-- stm-qa -->` comment (article links, main + PR head commit, "QA copy only, not indexed.", how to publish). A failed build comments on the PR that triggered the run. New `.github/workflows/publish.yml` ("publish", `workflow_dispatch` only, input `dry_run`): job `merge` qualifies only PRs whose every changed file is an article, author or image file (others are listed as skipped, never merged), builds the combined tree, runs `npm run check:articles` and a full build (any failure: nothing is merged), then marks drafts ready and squash-merges oldest first with `--delete-branch`, and writes a job summary (merged, skipped with reasons, merged articles still `draft: true` or future-dated); job `deploy` calls `deploy.yml` with the three secrets passed explicitly (merges by the workflow token do not trigger the push workflows); job `qa` runs `gh workflow run qa.yml` for the same reason. Contributor view in `PUBLISHING-ARTICLES.md` ("QA", "Publishing").

## SESSION STATE 2026-11-15 — parity project starts shipping

Peter's brief: bring the site to feature parity with every comparable tracker, then past it; Claude
makes the decisions and ships on its own (merges, deploys, tested migrations); the homepage redesign
is decided with Peter by Q&A. **The plan, decisions, queue and change notes live in the claude.ai
Project "spotthemoney.com"**: `claude/parity-state.md` (resume from here), `claude/parity-changelog.md`,
`claude/parity-phase3-gaps.md` (41-row gap list and build order), phase 1 and 2 docs. Spreadsheets are
in Peter's folder under `Claude outputs/parity/`.

Shipped today (details in the changelog):
- PR #4 `3206bb6` — `senate_lda` daily pass pages until it reaches stored filings or `LDA_MAX_MINUTES`
  (15); an unfinished run is `partial` with `gap_possible` and the next run closes the gap. Cause:
  the 1,500-a-run cap dropped ~14,000 filings around the 20 October deadline (69,404 held vs 83,547
  at the source); history pass re-run to backfill. Trade dates later than the filing date are stored
  as NULL at ingest (`stats.future_dates_nulled`).
- PR #5 `37a7131` — sortable trade tables (`lib/tablesort.ts`, `scripts/tablesort.ts`, `TxnTable.astro`).
- PR #6 `1d824a7` — "Held after" and "Change" columns on insider rows (`lib/holdings.ts`), CSV columns
  `shares_owned_after`, `holdings_change_pct`, methodology `#holdings`.
- This PR — guides brought back in step; `verify-downloads` now matches under-review rows
  (`<tr class="review" id="t…">`); `scripts/seed-local.sql` ends with `select publish_approved_filings();`
  so the seeded site has published rows like production. With that, every verifier is green on the
  local seed build.

Working notes for the next lead:
- From a cloud sandbox: `gh run list` and `gh api` (REST) work; GraphQL-backed `gh` commands do not.
  Dispatch with `gh api -X POST repos/pfouge/spotthemoney/actions/workflows/<file>/dispatches`.
- The PR `build` check finishes in ~25 s and is not a data build; the gate is the local build, unit
  tests and verifiers, then `deploy.yml`.
- Local environment: Postgres 16 on a spare port, all migrations, `scripts/seed-local.sql` (needs an
  `auth.jwt()` stub for 0017), build, serve `web/dist/client`, run the verifiers with system Chrome
  through a no-sandbox wrapper when Playwright cannot download its own browser.
- `facts.ts` `tradingBan` is due for re-check by 2026-11-20.
- Next in the queue: market-wide Form 4 from the SEC bulk Insider Transactions Data Sets (free
  Workers plan only — limit which insiders get a page), then the homepage notable-trades feed.

### AdSense readiness and Modern Web Guidance pass (2026-11-15) — Peter's brief

**Superseded the same day, see "PRs #11 to #13" below: the account now exists** (publisher ID
pub-9671575911691889, owner Google account is Peter's Gmail one, not peter@pfouge.com). Publisher
ID pub-7904173988271272 belongs to the goldprice.org network: never put it on this site.

- **One switch:** `web/src/lib/ads.ts` `ADSENSE_CLIENT` (empty today, so no ad code renders
  anywhere). Filled with `ca-pub-` + 16 digits, production builds render the
  `google-adsense-account` meta tag and the AdSense script in the head (BaseLayout) and the
  in-page `AdSlot` units. Add `web/public/ads.txt` in the same commit as the ID, not before.
  `PUBLIC_AD_CLIENT` is no longer read.
- **No tag on pages without content:** BaseLayout `ads={false}` (privacy, terms, contact, 404,
  watchlist pages); any `noindex` page; `AdSlot show={false}` on profiles with no records;
  embeds use EmbedLayout, which has none. Checked by building with a dummy ID: 66 pages with the
  tag, 19 without.
- **Consent:** `Analytics.astro` queues Consent Mode v2 defaults before any Google tag; the
  region default now carries `wait_for_update: 500`. Before the first ad is served, turn on
  Google's consent message for the EEA, UK and Switzerland in AdSense (Privacy & messaging):
  the privacy page (dated 2026-11-15) says those visitors are asked first.
- **No CSP exists** in `_headers` or `middleware.ts`, so nothing blocks Google's ad hosts.
- **New pages:** `/contact/` (footer link replaces the mailto), `404.astro`.
- **Writing:** three articles under the byline `spot-the-money`, counted by SQL on production
  on 2026-11-15 (figures and method are in each article). `/writing/` and author pages now
  carry an answer block (verify-live requires one on every sitemap page).
- **Thin pages:** `/companies/` and `/disclosures/` gained "What this page shows" and "Where the
  data comes from" sections. The methodology coverage table is wrapped in `.tablewrap` (the
  page was 525px wide on a 390px phone).
- **Modern Web Guidance:** `<meta name="color-scheme">` kept in step with the theme switch
  (BaseLayout inline script and `ui.ts`); a forced-colors block and a reduced-motion rule for
  the toast at the end of `global.css`; `fetchpriority="high"` on the article hero image.
  Held: declarative dialog controls (`command`, `closedby`), `vh` to `dvh`, global
  `scroll-padding-top`, SRI on the d3 script in `web/public/congress-heatmap.html`, view
  transitions, speculation rules.
- **Cloudflare:** custom rule "Challenge SG and CN (bot traffic)",
  `(ip.src.country in {"SG" "CN"} and not cf.client.bot)`, Managed Challenge, Active.
- **Visual check (session workspace, not in the repo):** two captures of the unchanged build
  were pixel-identical (347 of 347); the changed build differs only on the pages changed on
  purpose and in the build timestamp on the methodology page. Chromium only.
- `qa.yml` on branch `feat/home-feed` builds the branch it is started from (manual runs only);
  that is how the new homepage (notable-trades feed, partial coverage) is shown on QA. It is
  NOT merged: Peter reviews it on https://qa.spotthemoney.com first.

### Remaining data faults (2026-11-15, scheduled parity run) — queue item 1

- **Form 4 floor.** `shared/src/floor.ts` `FORM4_FLOOR` ("2025-10-01") is the one date for both
  sides. Web: `flagship.ts` leaves out Form 4 filings filed before it (318 filings, 826 rows, 66
  insiders with nothing else, on production that day; the rows stay in the database).
  Methodology said "filed 2003-.. onward" from the raw coverage months; it now counts from the
  floor and says so. Ingest: the daily `sec_form4` pass ignores listing entries older than the
  floor (it was re-fetching and quarantining a 2002 filing every day). `verify-downloads` fails
  if a Form 4 row disclosed before the floor reaches a CSV; the seed holds one such filing.
  `/data/coverage.json` is the raw diagnostic and still counts everything.
- **Daily `sec_form4` guards** (header of `sec_form4.ts`): SEC answered 503 for hours on Sunday
  2026-11-15 and both the job and its retry were killed at 55 minutes. Now 5 failures in a row
  (`SEC_FORM4_MAX_CONSECUTIVE_FAILURES`) end the run as `failed` with stats in about 4 minutes;
  `SEC_FORM4_MAX_MINUTES` (40) ends a slow run as `partial`; the ticker order starts from a point
  that moves each day (`rotateByDay`). `SEC_EDGAR_BASE` exists for tests against a local fake only.
- **Abandoned runs.** `ingest/src/index.ts` closes a source's `running` rows older than 2 hours
  as `failed` ("abandoned: ...") before opening a new one, so a job killed by the timeout shows
  in the freshness check instead of vanishing.
- **Measurement jobs.** `search_console_weekly` and `citation_count` report `stats.skipped`
  when their keys are missing (they logged plain success with empty tables). The tables stay
  empty until Peter adds `GSC_SERVICE_ACCOUNT_JSON` and the answer-engine keys (the latter
  costs money per run).
- **Lobbying.** History backfill finished (`history_complete: true`, 18:23 UTC): 83,532 filings
  for 2026 against 83,547 counted at the source earlier the same day.
- **`facts.ts` `tradingBan`** re-checked: nothing enacted; next check by 2027-01-20. congress.gov
  and GovTrack refuse automated readers, so the check rests on press reports dated 2026-11-13.
- `scripts/verify-live.mjs` identifies itself with the site's contact page, not a personal
  email address.
- Contracts and lobbying need no floor on the site: pages already read contracts by a 180-day
  window and lobbying from two years back.
- Cloud sandbox notes: sec.gov and lda.gov are not reachable from it; a shell command that
  names a file holding a personal email address beside a user agent is refused by the session's
  privacy guard, so read and edit those files (`sec_form4.ts`, `lib/http.ts`, this file) with
  the file tools, and run tests by glob.

### PRs #11 to #13 (2026-11-15, interactive session) — recorded here on 2026-11-16

Written from the project state doc (`claude/parity-state.md` in the claude.ai Project), which is
the fuller record.

- **#11 AdSense.** `ADSENSE_CLIENT = "ca-pub-9671575911691889"` in `web/src/lib/ads.ts`; head tag
  and meta on content pages only; `web/public/ads.txt`; in-page slots are held by
  `AD_SLOTS_ON = false` until Google approves the site (review requested 2026-11-15). Before ads
  are served: Google's consent message for the EEA, UK and Switzerland.
- **#12 Homepage.** Notable-trades feed above the trade map (`web/src/lib/notable.ts`,
  `notable-build.ts`, `NotableFeed.astro`, `/data/notable.json`, methodology `#notable`). Default
  preset Cluster buys, 7 days (cluster presets fall back to 30). Labelled partial coverage.
- **#13 Market-wide Form 4, stage 1.** Migration 0019: `filings.scope` ('tracked' | 'market'),
  `companies.tracked`, `promote_market_scope()`, and five views `site_filings`, `site_companies`,
  `site_people`, `site_person_roles`, `site_securities`. **Every build-time query reads the
  `site_*` views**, so market-scope rows are not on the site yet. Their column lists are frozen:
  a column added to one of the five tables needs a `create or replace view` too. Source
  `sec_form4_bulk` + workflow `form4-bulk.yml` (manual) load the SEC quarterly Insider
  Transactions Data Sets; 2025 Q4 to 2026 Q3 are loaded (125,746 filings, 120,428 of them
  scope market). The deploy read 37,883 files after the load: file headroom on the free
  Workers plan is thin. Stages 2 (filings since 2026-10-01) and 3 (switch the site over) are open.
  Next free migration number: 0020.

### Stock pages: insider buying and selling over 3 and 12 months (2026-11-16, scheduled parity run) — gap T0-02

- **What.** `/stocks/<ticker>/` has a table "Insider buying and selling in X: 3 and 12 months"
  (anchor `#insider-summary`, `data-entity-periods`) above "Insiders trading X": purchases,
  insiders who bought, shares and dollars bought; the same for sales; sales under a 10b5-1 plan;
  net shares and net dollars. Shown whenever the page has Form 4 rows.
- **Rule** (`insiderPeriods`, `isOpenSale`, `INSIDER_PERIODS` in `web/src/lib/entity.ts`; test in
  `scripts/entity.test.ts`): Form 4 code P with side buy and code S with side sell only, so
  awards, exercises, gifts, code F and D, derivative rows (side `option`) and repeat filings of
  one trade (side `other`) stay out. A row is in a period by its **disclosure** date, 90 and 365
  days back from the build, the trade map's rule. Dollars are the model's `value`; a row with no
  usable price adds shares only (`unpriced`). Methodology `#insider-summary`; guide
  `what-is-form-4` gained a sentence.
- **Changed with it:** the page's figure strip and answer sentence counted every row with side
  `sell` (codes S, F and D) under the label "open-market ... sales". Both now count code S only.
- **Verifier:** `verify-links` checks, on every stock page it reads, that a page listing insiders
  has the table, that net shares equal bought minus sold, and that no 3-month figure exceeds its
  12-month figure.
- **I-Bond job.** `ibonds` had reported `partial` every day since 2026-11-02: the Treasury matrix
  passed 10,000 rows (the API's largest page) with the November period. It read newest first,
  so the stored rates were right (5.51% from 2026-11-01), but the run was never clean. It now
  reads every page (`MAX_PAGES` 10).
- Not done: no 3 and 12 month table on company or insider pages; no market-wide figures (the
  table covers filings on the site, which is stated on the methodology page).

### Form 4 footnotes under the trade tables (2026-11-16, scheduled parity run) — gap T0-08

- **What.** A Form 4 row whose filing has footnotes carries a link in its Flags cell
  (`a.flag.notes`, "2 notes", `href="#fn<filing id>"`). Under the table, a folded
  `details.fnotes[data-fnotes]` prints each filing's footnotes once (`section.fnote#fn<id>`):
  filer, filing date, link to the Form 4, the notes as an ordered list. Everywhere `TxnTable`
  is used (stock, insider, company pages, `/insiders/`). No new files.
- **Data.** `filings.payload.footnotes` is a list of strings per filing (written by the daily
  `sec_form4` job since the start). `flagship.ts` loads it in its own try/catch into
  `model.footnotes` (filing id to clean notes; the build log prints
  `[web] Form 4 footnotes: N filings, M notes`). `web/src/lib/footnotes.ts` (pure; tests in
  `scripts/footnotes.test.ts`): `cleanFootnotes` undoes XML escapes (stored text holds `&amp;`,
  `&quot;`), collapses white space, drops empty and repeated notes; `tableFootnotes` gives one
  block per filing in row order; `MAX_NOTES_PER_FILING` = 10, the rest are counted ("2 more
  footnotes in the filing").
- **Limits, stated on the page and in methodology `#footnotes`:** the payload does not record
  which row or box a footnote is attached to, so the notes are the filing's, shown with every
  row of it. Filings loaded by `sec_form4_bulk` have an empty list (the SEC sets' FOOTNOTES
  table is not loaded). Both belong with the parser fixes (queue item 3): store the
  `footnoteId` references per transaction, load the bulk FOOTNOTES table. Nothing on the site
  is derived from footnote text (no flag, label or total). Footnotes are not in the CSV files.
- **One block per page.** A filing printed by an earlier table on the same page is linked, not
  printed again (`Astro.locals.noteBlocks`), so ids stay unique. `scripts/tablesort.ts` opens
  the folded list when a notes link is clicked or the page is opened at `#fn<id>`.
- **Verifier.** `verify-links` (NOTES): every notes link has its block inside the folded list,
  no block twice, 1 to 10 non-empty notes per block, no XML escape shown as text, and the
  seed's pre-floor filing's note never appears.
- Guides: `what-is-form-4` (now covers `footnotes.ts` and `TxnTable.astro`),
  `form-4-transaction-codes`, `rule-10b5-1-trading-plans`,
  `ten-percent-owners-and-joint-filings` each gained a sentence.

### Member directory with filters (2026-11-16, scheduled parity run) — gap T0-03

- **What.** New page `/congress-members/` (`web/src/pages/congress-members.astro`): one row per
  member of Congress on record (member, chamber, party, seat, committees, trades, trades in 12
  months, latest disclosure), a name search and five filters (chamber, party, state, committee,
  activity), sortable columns (the shared `scripts/tablesort.ts`), a count line with "Reset
  filters". The filter state is in the URL hash (`#chamber=senate&party=D&state=TX`); a hash
  with no `=` is a jump link and leaves the filters alone. Without JavaScript the whole table
  shows and the controls are hidden. In the `pages` sitemap, the search index and `llms.txt`.
- **Why the address is not `/congress/members/`:** four verifiers (live, links, profile, share)
  and the a11y sampler treat every `/congress/<x>/` as a member profile. Do not put a
  non-profile page under `/congress/`.
- **Rules** (`web/src/lib/directory.ts`, pure; tests `scripts/directory.test.ts`; the browser
  script `web/src/scripts/directory.ts` uses the same `matches`): "Trades" = `p.txns.length`;
  12 months and the activity filter go by **disclosure** date; a subcommittee seat counts for
  its full committee; the committee filter lists full committees only; former members
  (`valid_to` in the past) stay listed, marked "left office". Default order is by surname
  (`sortName`, a sort key only; the name is shown as stored). Committee seats are context:
  nothing ties a trade to one (stated on the page, in methodology `#member-directory` and in
  the guide).
- **`/congress/`:** the "All members on record" name list is replaced by one sentence and a
  link to the directory (the chip reads "Member directory"). The answer sentence no longer says
  "House filings only until the Senate feed is live" once Senate reports are public.
- **Build log** prints `[web] member directory: N members (H House, S Senate), W with trades,
  R disclosed in the last 90 days, F former, C committees, T states` for comparison with SQL.
- **Verifier:** `node scripts/verify-directory.mjs <base-url>` (Playwright): every option of
  every filter against a count made from the text in the rows, row count against
  `congress-members.csv`, committee members against their own pages, combined filters, the
  hash and its reload, Reset, a jump link, search, the empty state, sorting, 390 px, no
  JavaScript. Run it with the other verifiers (ten now). `verify-a11y` includes the page.
- **Seed:** `scripts/seed-local.sql` gained three members with no trades (two senators, one
  independent; one representative who left office) and committee seats, so the directory, the
  member pages' committee section and the no-trades member page are exercised locally.
- Guide `how-to-read-a-congressional-trade-report`: new section `#directory`, one FAQ, covers
  the two new files, four new labels.
- Not done: no committee page or committee view of trades (that is T0-07, next); no filter by
  ticker or by late filings; the directory is one static page (no per-state pages).

### Committee pages: members and their disclosed trades (2026-11-16, scheduled parity run) — gap T0-07

- **What.** `/congress-committees/` (list: committee, chamber, members, members with trades,
  trades in 12 months, latest disclosure; sortable) and one page per full committee at
  `/congress-committees/<slug>/` (49 on production): header facts, answer, the committee's
  remit in the dataset's wording, **Members** (leaders first; party, seat, role, trades, trades
  in 12 months, latest disclosure), **Most-traded stocks, last 12 months** (15 tickers by report
  rows, with the number of members), **Trades disclosed by members** (`TxnTable`, newest 200),
  other committees of the same chamber. In the `pages` sitemap, the search index (kind
  "Committee") and `llms.txt`. A committee named on a member page now opens its page here (the
  official site link moved to the committee page). `/congress/` and the directory link to the list.
- **Rules** (`web/src/lib/committees.ts`, pure; tests `scripts/committees.test.ts`):
  `buildCommittees(model, today, personPath)` is the one source for the pages, the sitemap and
  the search index. A subcommittee-only seat counts for its full committee; no page for
  subcommittees (230 would cost file headroom). Counts are the directory's: trades =
  `p.txns.length`, 12 months by **disclosure** date. The slug is made from the name
  (`committeeSlug`: "House Committee on Financial Services" → `house-financial-services`, at
  most 60 characters, the code appended on a clash); a renamed committee gets a new address.
- **Limits, stated on every page, in methodology `#committees` and in the guide:** the roster
  holds today's seats and no history, so a committee's trades are every trade on record for its
  current members (including trades made before they joined), and members who left are not on
  it. A seat is context: no page compares a trade with a committee's work. The verifier fails a
  committee page that uses conflict wording.
- **Not under `/congress/`** for the reason given for the directory.
- **Build log** prints `[web] committees: N pages, S seats, M members seated, W of them with
  trades, Z committees with no trades; members/with trades/trades/12 months: HSBA …, SSBK …,
  HSAS …, SLIN …` for comparison with SQL.
- **Verifier:** `node scripts/verify-committees.mjs <base-url> [--sample N]` (Playwright): list
  row against the committee's page, facts against the member table, member counts against
  `congress-members.csv` and the directory's committee filter, trade table rows (at most 200,
  all by listed members), member pages linking back, sorting, wording, 390 px. Eleven verifiers
  now. `verify-a11y` includes the list and one committee page.
- Guide `how-to-read-a-congressional-trade-report`: new section `#committees`, one FAQ, three
  new covered files, two labels; `ctx.committeeTradeRows` is the live value for "200".
- Not done: no committee filter on the trade map (it belongs with the table screener, T0-12:
  the map's filter script and its verifier oracle would both need the seat list); no CSV per
  committee; no subcommittee pages; no history of assignments.

### Market-wide Form 4, stage 2 (2026-11-16, interactive session) — PR #19

Full status, numbers and the stage 3 plan: Project doc `claude/parity-form4-marketwide.md`.

- **Source `sec_form4_index`** (`ingest/src/sources/sec_form4_index.ts`, daily): walks the EDGAR
  daily index (`/Archives/edgar/daily-index/<year>/QTR<n>/index.json`, then each
  `master.YYYYMMDD.idx`), keeps form type exactly `4`, skips stored accessions, fetches the
  submission `.txt` (one request; the ownership XML is between `<XML>` and `</XML>`) and writes
  through the shared `storeForm4Filing` in `sec_form4.ts`. New companies get `tracked=false`,
  new securities `is_active=false`, scope `market` unless the company is tracked, so the site
  build (which reads the `site_*` views of migration 0019) does not change for them.
- Resume point `ingest_runs.stats.through`; the last 2 index days are re-read every run; budget
  `SEC_INDEX_MAX_MINUTES` (40, "partial"); 5 submission failures in a row end the run as failed;
  start `SEC_INDEX_SINCE` (default 2026-10-01, the day after the last bulk quarter).
- Workflow `form4-index.yml` (manual, chains itself). In `ingest.yml` the source is its own
  group `insiders-market`. `scripts/freshness-check.mjs` lists it. Test fake:
  `scripts/fake-edgar-index.mjs` (through `SEC_EDGAR_BASE`, tests only).
- **Catch-up on production (2026-11-16, two chained runs, about 50 minutes):** through index day
  2026-11-13, 9,875 filings stored (9,614 market, 261 tracked). 2026-11-13: 661 stored against
  663 accessions in that day's index.
- **Open:** 31 filings quarantined, about 30 with "write failed: Invalid time value" (a date the
  shared write path cannot parse; the ticker-by-ticker daily job uses the same path). Store such
  a filing with the date NULL, add a test, re-run the catch-up once.
- The ticker-by-ticker `sec_form4` daily source still runs; the index source now stores tracked
  companies' filings too. Retire the old one with stage 3 (the site switch-over), not before.
- AdSense correction to the 2026-11-15 section above: the account exists, under Peter's personal
  Google account (not the pfouge.com one), publisher ID pub-9671575911691889, site review
  requested 2026-11-15; in-page slots stay off (`AD_SLOTS_ON`) until Google approves.

### Lobbying: every issue on a filing, and a page per issue (2026-11-16, scheduled parity run) — gap T0-11

- **What.** Lobbying tables showed a filing's first issue code only. Now the "Issues" cell
  (`web/src/components/IssueList.astro`; on `/lobbying/`, company pages and the issue pages)
  lists every general issue area the filing names, the first six when there are more
  (`ISSUES_INLINE`), each linked to that issue's page. New pages: `/lobbying-issues/` (one
  sortable row per issue area: filings this year, filings that list no other issue, clients,
  registrants, amount reported on those filings) and `/lobbying-issues/<slug>/` (79 on
  production: facts, 25 largest clients and registrants, the 100 newest filings that list it,
  any period on record). `/lobbying/` gained "Browse by issue" (the 12 issues on the most
  filings). In the `pages` sitemap, the search index (kind "Lobbying issue") and `llms.txt`.
  Lobbying CSVs gained `all_issue_codes` and `all_issues` (semicolon-separated).
- **Rules** (`web/src/lib/lobbyissues.ts`, pure; tests `scripts/lobbyissues.test.ts`):
  `buildIssues(model.lobbying, model.issueNames, year)` is the one source for the pages, the
  sitemap and the search index. A filing counts under EVERY issue it lists. A filing reports
  one amount for all its issues, so the amount beside an issue is the total on the filings
  that list it: amounts overlap between issues, are never added together, and no page calls
  one "spent on" an issue (the verifier fails that wording). The treemap on `/lobbying/` still
  counts each filing once, under its first issue, so its tiles add up to the year's total.
  The slug comes from the Senate's name for the code with brackets dropped (`issueSlug`).
- **Data.** `lobbying.issues` is a JSON list of `{code, display}` (all rows; 79 codes).
  `flagship.ts` reads the codes into `LobbyingRow.issues` and fills `model.issueNames` from
  every entry, not only the first. `scripts/seed-local.sql` now uses that shape (it held bare
  strings, so issue names never showed locally) and gained a one-issue filing and a
  registration with no issue.
- **Build log** prints `[web] lobbying issues: N issues, F filings on record, Y for <year>,
  Z of them with no issue, S with several; filings/only issue/clients/registrants/amount:
  TAX …, DEF …, HCR …, BUD …, WEL …, DOC …` for comparison with SQL.
- **Verifier:** `node scripts/verify-lobbying.mjs <base-url> [--sample N]` (no browser):
  recounts every issue's figures from the lobbying CSV files (written by `downloads.ts`, a
  different code path) and compares them with the list row and the issue page's facts; table
  caps; every row of an issue page lists the issue; the Issues cells on `/lobbying/`; wording.
  Twelve verifiers now. `verify-a11y` includes the list and one issue page.
- Guide `lobbying-disclosure-reports`: new section `#issues`, one FAQ, three new covered files,
  three labels; `ctx.issuesInline`, `issueTopRows`, `issueFilingRows` are the live values.
  `how-to-cite-and-reuse` names the two new CSV columns. Methodology `#lobbying-issues`.
- **T0-09 (capital-gains flag) was NOT built: the data is not there.** `cap_gains_over_200`
  is null on every stored congressional row (5,658 House, 1,860 Senate). The vendored House
  parser reads the tick from the letters "gfedc"/"gfedcb" that 2021-era PDFs carried in their
  text; the 2025 and 2026 PDFs have no such text, and the Senate report has no such column.
  It needs a new way to read the House checkbox from the PDF itself (parser work, with the
  PDFs, which the cloud sandbox cannot fetch).
- Not done: no issue filter on company pages; no per-issue CSV; the specific-issue text of a
  filing (the bills named) is not stored; no history chart per issue.

### RSS feeds of the newest disclosed trades (2026-11-16, scheduled parity run) — gap T0-10

- **What.** Three static RSS 2.0 files and a page about them: `/feeds/congress-trades.xml`
  (the 200 newest published rows of House and Senate periodic transaction reports, one item per
  row), `/feeds/insider-purchases.xml` (100 items) and `/feeds/insider-trades.xml` (200 items),
  and `/feeds/` (what each carries, item counts, how to use one). Every page advertises the
  three feeds in its head (`BaseLayout`), the footer links "RSS feeds", `/congress/` and
  `/insiders/` link their feeds above "Newest disclosures". In the `pages` sitemap, the search
  index and `llms.txt`. Four new files in the deploy. `/writing/rss.xml` is unchanged.
- **Rules** (`web/src/lib/feeds.ts`, pure; tests `scripts/feeds.test.ts`; wired to the model in
  `web/src/lib/feeds-build.ts`, which builds the items once per build): an insider item is one
  Form 4 filing and direction, its open-market purchases (code P, side buy) or sales (code S,
  side sell) added up, because a sale filled in lots is many rows (200 to 340 rows a day on the
  tracked set, 60 to 130 filings). Awards, exercises, gifts, code F and D, derivative rows
  (side `option`) and repeat filings (side `other`) are out, as are rows under review, rows
  with no disclosure date and rows dated after the build day. Order: disclosure day, then
  filing id, purchases first. An item's title is the share menu's sentence
  (`tradeSentence`) for one row, `filingSentence` for several; the description adds the role
  at that company (never a role held elsewhere), owner, late flag, a 10b5-1 note "as stated on
  the form", and the original filing's address. The link is the filer's page at the row
  (`#t<id>`). Guids: `stm-txn-<id>`, `stm-form4-<filing id>-buy|sell` (a `--reprocess` of a
  congressional filing gives its rows new ids, so readers will see those items again).
- **Scope.** Feeds read `model.txns` (the tracked set), like the tables on `/congress/` and
  `/insiders/`; the page says so. Market-wide insider feeds belong with stage 3b of the
  market-wide work. No per-member or per-ticker feeds (file headroom).
- **Build log** prints one line per feed: `[web] feed insider-trades: N items (R rows), newest
  D, oldest D, n items (r rows) on the newest day`, for comparison with SQL.
- **Verifier:** `node scripts/verify-feeds.mjs <base-url> [--sample N]` (no browser; the
  thirteenth): well-formed XML, unique ids, newest first, no future dates, every link opens a
  page that holds the row, the description ends with the original filing, items per disclosure
  day recounted from `congress-trades.csv` and `insider-trades-latest.csv`, the counts on
  `/feeds/`, the head links, wording. `verify-a11y` includes `/feeds/`.
- Guide `how-to-follow-members-insiders-and-stocks`: new section `#feeds`, one FAQ, one key
  fact, two new covered files, one label; the item limits come from `ctx.feedCongressItems`,
  `feedPurchaseItems`, `feedInsiderItems`. Methodology `#feeds`.
- A plain table did not suit `/feeds/` (table cells do not wrap on this site): the feeds are a
  list of cards with a scoped style in the page.
- Not done: no feed of notable trades or clusters; no Atom or JSON Feed; no feed per page.

### Industry from the SEC's SIC code (2026-11-17, scheduled parity run) — queue item 3, "sector from SIC", stage 1

- **What.** Company pages and stock pages carry a header fact "Industry, as the SEC classifies
  it": the SEC's wording, the four-digit SIC code and the division of the SIC manual the code
  falls in, for example "Semiconductors & Related Devices (SIC 3674, Manufacturing)"
  (`div[data-industry]` in `dl.facts`). A company with no code on file has no such line.
  Static pages of the tracked set only; the on-demand pages do not show it yet.
- **Data.** Migration **0021** `company_sic(cik, sic, sic_description, checked_at, updated_at)`,
  keyed by 10-digit CIK like `company_size`, RLS on with no public policy. A table of its own so
  `companies` and the frozen `site_*` views are untouched; `companies.sector` stays unused. A
  row with `sic` NULL means "asked, the SEC lists none" (or HTTP 404). Next free migration: 0022.
- **Source `sec_company_sic`** (`ingest/src/sources/sec_company_sic.ts`; tests beside it): one
  request per company to `data.sec.gov/submissions/CIK<10 digits>.json`, fields `sic` and
  `sicDescription`. Companies never asked come first (tracked before market), then at most 300
  rows a run last checked over 90 days ago. `SEC_SIC_MAX_MINUTES` (40) ends a run as `partial`
  with `remaining`; 5 failures in a row end it as `failed`; it also fails if the first 50
  answers hold no `sic` key (wrong shape) instead of filling the table with NULLs. Its own
  daily group `company-facts` in `ingest.yml` (both matrix lists); `freshness-check.mjs` lists
  it. Test fake: `scripts/fake-sec-submissions.mjs` through `SEC_DATA_BASE` (tests only), modes
  `ok`, `down`, `noshape`. **The request shape was written from memory of the SEC API (data.sec.gov
  is not reachable from the cloud sandbox); the first run on a GitHub runner is the proof.**
- **Division.** `shared/src/sic.ts` (`cleanSicCode`, `sicDivision`, `SIC_DIVISIONS`): a lookup on
  the code's first two digits with the SIC manual's ranges; null for a code in no division.
  Nothing is inferred and nothing on the site uses the industry for a total, ranking or flag.
- **Web.** `model.companySic` (CIK to code and wording, loaded in `flagship.ts` in its own
  try/catch, so a missing table or an empty one only leaves the fact out), `industryOf` in
  `web/src/lib/entity.ts` (test in `scripts/entity.test.ts`). The build log prints
  `[web] industry codes: N of M companies on the site have a SIC code (K codes on file); <division> n, ...`
  for comparison with SQL. Methodology `#industry`; a paragraph in guide `what-is-form-4`.
- **Verifier.** `verify-links` (INDUSTRY): an industry fact is "wording (SIC ####, division)",
  the division is one of the manual's eleven names (its own list, not the code's), and the fact
  is only on stock and company pages. The seed has two companies with a code, one with a NULL
  row and one with no row.
- Not done: industry on the on-demand pages (needs the `od_*` functions, the interactive
  thread's files), an industry filter on the trade map or in a screener, ratios by industry,
  related companies by industry, the code in the CSV files or in JSON-LD.

### Congress trade screener (2026-11-17, scheduled parity run) — queue item 6, stage 1 (congressional trades only)

- **What.** New page `/congress-trades/` (`web/src/pages/congress-trades.astro`): every published
  row of the House and Senate periodic transaction reports on record in one table (member with
  party and seat, asset, side, owner, trade date, disclosed, lag with the late flag, amount range,
  link to the report). A search box (member or ticker) and ten filters: chamber, party, state,
  committee, side, amount, owner, asset (with a ticker or without), disclosure window (30, 90,
  365 days) and reporting time (late or on time). Six sortable columns, pages of 25, 50 or 100
  rows (opens on 50), a count line (trades, members, purchases, sales, tickers), Reset. The
  filters, sort order, page and rows per page are in the URL hash
  (`#chamber=senate&side=buy&min=100001&sort=amount&dir=desc`); a hash without one of the
  screener's keys is a jump link. In the `pages` sitemap, the search index and `llms.txt`;
  `/congress/` links to it (chip "Trade screener"). Two new files in the deploy.
- **How it is built.** The page prints the first 50 rows itself (so they are there without
  JavaScript, with the controls and pager hidden). `web/src/scripts/screener.ts` then loads
  `/data/congress-screener.json` (`pages/data/congress-screener.json.ts`; packed: each member and
  each report link written once, a row is a 12-item array) and filters, sorts and pages in the
  browser. A static table of every row was rejected: about 7,500 rows would be several MB of HTML.
- **Rules** (`web/src/lib/screener.ts`, pure; tests `scripts/screener.test.ts`; the page, the
  browser script and the tests use the same `matches`, `screen`, `parseHash`, `toHash`):
  rows are `model.txns` that are congressional, published, with a disclosure date and a filer
  (`screenerTxns`), so rows under review are NOT in the screener (they are on member pages and
  in the CSV, flagged). Date windows count back from the BUILD day (`data.built`), by disclosure
  date. Late = the member pages' rule (`lagDays > CONGRESS_DEADLINE_DAYS`); a row with no lag is
  neither late nor on time. The amount filter compares the LOW end of the reported range
  (`MIN_STEPS`); sorting by amount is low end, then high end, an open-topped range above the
  rest. Empty values sort last in both directions; ties fall back to newest disclosure, then id.
  The committee filter uses today's seats (a subcommittee seat counts for its full committee)
  and is context only. No dollar totals anywhere: reports give ranges.
- **Do not give the table `data-sortable`**: `scripts/tablesort.ts` would sort only the rows of
  the current page. The screener sorts the whole result itself (`th[data-sort]`).
- **Build log** prints `[web] congress screener: N rows (H House, S Senate) by M members in R
  reports; B purchases, S sales, X exchanges; T tickers, W rows with no ticker, L late; disclosed
  D to D` for comparison with SQL.
- **Verifier:** `node scripts/verify-screener.mjs <base-url>` (Playwright; the fourteenth). Its
  oracle is the CSV downloads, written by other code: `congress-trades.csv` for the rows and
  `congress-committee-assignments.csv` for the seats. Every option of every filter (trades and
  members against the recount), combined filters paged through and compared id by id, paging,
  rows per page, sorting, the address and its reload, Reset, a jump link, junk values, search,
  the empty state, that the rows printed without JavaScript are the first page with JavaScript
  cell for cell, a sample of row links, the late flag, wording, 390 px. `verify-a11y` includes
  the page.
- **Seed:** `scripts/seed-local.sql` gained 48 generated House rows (every side, owner and
  amount step, late reports, an open-topped range, bonds and other assets with no ticker) and one
  Senate report with three rows (Walter Abara Jr.), so the local site has Senate rows, exchanges
  and more than one page. The seed's `exchange` type now maps to side `exchange` (was `other`).
- Guide `how-to-read-a-congressional-trade-report`: new section `#screener`, one FAQ, two new
  covered files, four labels; `ctx.screenerRows` is the live value for the page size.
  Methodology `#congress-screener`.
- Run notes: the cloud sandbox only advances while a tool call is running, so a background gate
  needs repeated short polls; start it with `setsid nohup` (a foreground command that hits the
  2-minute limit takes background children with it); Node's own `fetch` crashed once against
  `python3 -m http.server` (undici assertion), so the verifier uses Playwright's request API.
- Not done: Form 4 rows (the insider screener waits for market-wide stage 3b-2), saved screens,
  a "download these rows" button, links into the screener from committee and member pages
  (`verify-links` treats `#committee=HSBA` as a missing anchor; teach it the screener's keys
  first), a maximum-amount filter, a filter by trade date, asset-type detail beyond ticker or
  no ticker.

### Screener: links in from other pages, one member or ticker alone, download the rows (2026-11-17, scheduled parity run) — queue item 6, stage 1 follow-ups

- **Links in.** `web/src/components/ScreenerLink.astro` prints "Open all N rows ... in the trade
  screener" (`p[data-screener-link][data-n]`) above the trade table on member pages
  (`/congress-trades/#member=<slug>`), committee pages (`#committee=<code>`) and the
  congressional section of stock pages (`#ticker=<SYMBOL>`). N comes from `screenerCountsFor`
  in `web/src/lib/screener.ts` (memoised per build; counted with the screener's own rows, so it
  is the number the screener opens on, and can be lower than a count elsewhere on the page when
  rows are under review). No link when N is 0. The directory and the committee list link to the
  screener in their text.
- **Two exact filters with no control.** `ScreenFilter.member` (the slug of the member's page)
  and `ScreenFilter.ticker` (upper case), hash keys `member` and `ticker`. Exact on purpose: a
  search for "A" matches every name with an a in it, and two members can share a surname. On the
  screener they show as a line above the count (`[data-scr="pins"]`: "Only trades by X",
  "Only NVDA", each with a Remove button); the other filters apply on top, Reset clears them, a
  value the data file does not hold falls back to every trade.
- **Download these rows.** `[data-scr="download"]`: `viewCsv` writes every row the view matches,
  in the view's order and across all pages, with `lib/csv.ts` (BOM, CRLF, formula guard); the
  file is a Blob made in the browser, named by `viewCsvName`. Column names follow
  `congress-trades.csv` where the meaning is the same. Nothing is sent anywhere, so the privacy
  page is unchanged. Hidden without JavaScript; off when nothing matches.
- **Verifiers.** `verify-links` no longer reads a screener view as an anchor and has a SCREEN
  check: a link's keys are the screener's (its own list), its committee, member or ticker has
  rows in `/data/congress-screener.json`, the number beside the link equals a recount from that
  file, and a member or stock page whose member or ticker has rows carries the link.
  `verify-screener` opens `#member=` and `#ticker=` views (the shortest ticker included) and
  compares them with the CSV oracle by `page_url` and ticker, tests Remove, Reset and unknown
  values, and downloads the file for an unfiltered and a filtered, sorted view and compares it
  with the screen row for row and with `congress-trades.csv` cell for cell.
- Guide `how-to-read-a-congressional-trade-report`: a paragraph in `#screener`, one FAQ
  sentence, one label, `ScreenerLink.astro` covered. Methodology `#congress-screener` extended.
- Guide `what-is-form-4`: one sentence in the stock page's description.
- Build log: `[web] screener links: N rows; C committees (top five with counts); M members
  (top five); T tickers (top five)`, for comparison with SQL.
- Not done: a maximum amount, a trade-date window, saved screens, the insider screener.

### Companies by industry (2026-11-17, scheduled parity run) — sector from SIC, stage 2

- **What.** `/industries/` (one sortable row per SIC division with a company on the site:
  industry codes, companies, companies with an insider purchase, with an insider sale, traded by
  Congress, each over 12 months) and `/industries/<slug>/` per division (9 on production; a
  page per code would be about 258 files). A division page has header facts, a table of the SIC
  codes its companies carry, and a table of the companies (ticker, code and the SEC's wording,
  open-market purchases, open-market sales, congressional rows, latest Form 4), by code then
  name, sortable. The first company row of each code carries `id="sic-<code>"`. The Industry
  line on company and stock pages is now a link to its division page at that anchor
  (`industryHref`). `/companies/` links to the list. In the `pages` sitemap, the search index
  (kind "Industry"), `llms.txt`. New download `companies.csv` (company, cik, ticker, tickers,
  sic_code, sic_description, sic_division, insiders_on_file, page_url; kind `companies`).
- **Rules** (`web/src/lib/industries.ts`, pure; tests `scripts/industries.test.ts`;
  `siteIndustries(model)` in `industries-build.ts` is the one call for pages, sitemap and
  search): a company is listed when it has a CIK, a page and a code that falls in a division.
  Purchases = Form 4 code P with side buy, sales = code S with side sell (so awards, F, D,
  derivative rows and repeat filings are out), congressional rows = non-Form 4 rows in the
  company's securities; all by **disclosure** date, 365 days back from the BUILD day
  (`model.builtAt`), never after it. Division figures count companies with at least one such
  row. Counts only: no dollars, no ranking of industries, no ratio, and no page compares a
  trade with a company's industry (the verifier fails ranking or verdict wording).
- **Build log** prints `[web] industries: N divisions, W of C companies with a code, K codes,
  Z in no division; companies/codes/purchases/sales/congress rows in 12 months: A …, B …`
  for comparison with SQL.
- **Verifier:** `node scripts/verify-industries.mjs <base-url>` (no browser; the fifteenth).
  Oracle: `companies.csv` (written in `downloads.ts` from the stored codes, not from
  `industries.ts`), the insider trade files and `congress-trades.csv`, with its own copy of
  the manual's ranges. Recounts every division's and every company's figures, the code table,
  anchors, the back links from company and stock pages, sitemap, wording. `verify-links`
  INDUSTRY now also requires the Industry line to link to `/industries/<division>/#sic-<code>`.
  `verify-a11y` includes the list and one division page.
- **Seed:** Apple (3571) and AMD (3674) are now companies with a code and no insider filings;
  the AAPL and AMD securities belong to them.
- Fixed on the way: `/companies/` said "998 companys" (`plural` needs the plural form for a
  word ending in y).
- Guides `what-is-form-4` (covers `industries.ts`, one new label) and `how-to-cite-and-reuse`
  (names `companies.csv`) updated, re-read, accepted. Methodology `#industries`.
- Not done: an industry filter on the trade map or in a screener, ratios by industry, related
  companies by industry, industry on the on-demand pages, market-wide companies on these pages
  (all touch the market-wide thread's files or wait for it).

### Screener: an upper limit on the amount and a trade-date window (2026-11-17, scheduled parity run) — queue item 6, stage 1, last follow-ups

- **What.** Two more filters on `/congress-trades/`, each a select and a hash key:
  `max` ("Upper limit": "$15,000 or less" to "$1,000,000 or less", `MAX_STEPS`) and `tw`
  ("Traded": last 30 days, 90 days, 12 months; `TRADE_WINDOW_LABEL`, the same `WINDOWS` as the
  disclosure filter). The disclosure select's first option now reads "Any disclosure date".
- **Rules** (`matches` in `web/src/lib/screener.ts`; tests in `scripts/screener.test.ts`):
  `max` passes a row whose range's HIGH end is at most the step, so `min` and `max` together
  select one band (`#min=15001&max=50000`); a range with no stated top passes no upper limit;
  an impossible pair (min above max) shows the empty state. `tw` counts back from the BUILD day
  (`data.built`) by trade date, edge inclusive, never the future; a row with no trade date
  (missing, or dated after the report and blanked by `flagship.ts`) is in no trade window.
  Junk values are ignored like the other keys. The download's file name carries `max…` and
  `traded…d`.
- **A new hash key goes in three places:** `KEYS` / `parseHash` / `toHash` in `screener.ts`,
  `SCREEN_KEYS` in `scripts/verify-links.mjs`, and the `oracle` object in
  `scripts/verify-screener.mjs` (its filter loop tries every option of every key in `oracle`).
- **Build log** prints `[web] congress screener limits: high end at most 15000 N, ...; no stated
  top N; band 15001 to 50000 N; traded in the last 30 days N, 90 days N, 365 days N; no trade
  date N` for comparison with SQL.
- **Verifier.** `verify-screener` tries every option of both new filters against the CSV oracle,
  pages through four more combined views (a band, an upper limit with a side and a trade window,
  both windows together, an impossible band), and checks the address, a reload, the controls,
  Reset, that a higher limit or longer window never keeps fewer rows, and junk values.
- **Data fault found, not fixed here (parser, queue item 3):** 14 House rows in 11 reports have a
  high end below the low end (for example low 318, high 74). The report gave an exact amount
  with cents ("$318.74") and the House parser split it at the decimal point. They display as
  "$318–$74". All are under $3,000, so every filter still places them correctly.
- Guide `how-to-read-a-congressional-trade-report` (`#screener` paragraph, FAQ sentence, two
  labels) and methodology `#congress-screener` updated.
- Not done: saved screens; the insider screener (waits for market-wide stage 3b-2); a custom
  date range.

### SESSION STATE 2026-11-17: security audit (interactive session)

Scope: database privileges and row-level security, Supabase and WorkOS sign-in settings, Worker
routes, secrets in git history and in the build, GitHub workflows, 7 days of Supabase API logs.

- **How the site reaches the database (corrects older notes):** the browser never calls Supabase.
  The Worker calls `/rest/v1/rpc/*` with the publishable key, plus the visitor's WorkOS token for
  account calls. The publishable key and project URL are public, and anyone can obtain their own
  WorkOS token, so grants and row-level security are still the whole defence.
- **Found and fixed, migration `0022_api_privileges.sql` (applied to production the same day,
  dry-run first in a rolled-back transaction):** anon and authenticated held TRUNCATE, REFERENCES,
  TRIGGER and MAINTAIN on every table in public (row-level security does not cover TRUNCATE; not
  reachable through PostgREST, which has no such verb); the cause was the migrating role's default
  privileges, now removed, together with the default that made every new function executable by
  PUBLIC. **Consequence for every later migration: a new table or function is closed to the API
  roles until the migration grants by name** (`grant select on … to authenticated`,
  `grant execute on function … to anon`). `app_user_id()` answers only for a WorkOS user id
  (`user_…`). All API-callable functions have a fixed search_path; `od_vis` and
  `od_person_visible` are left without one on purpose (inlined per row, not executable by API roles).
- **Found and fixed in code:** `web/src/lib/db.ts` and `flagship.ts` read
  `import.meta.env.DATABASE_URL`, which the bundler replaces with the value, so the database
  connection string was inside the deployed Worker script (not in any public file: checked).
  **Never read a secret through `import.meta.env`; use `process.env` at build time and
  `cloudflare:workers` env in the Worker.** `scripts/check-build-secrets.mjs` now fails `deploy`
  and `qa` if a secret value or credential shape is in `web/dist`.
- **Workflows:** `ci`, `deploy`, `ingest`, `ingest-congress-ptr`, `measure`, `x-daily` now set
  `permissions: contents: read`. No workflow uses `pull_request_target`; `qa` skips pull requests
  from forks, and `ci` uses no secrets.
- **Checked and fine:** every table in public has row-level security on; tables with no policy
  have no API grants; isolation between two signed-in users and anon tested on every policy and
  function (reads, writes, moving rows across accounts, the definer functions); storage bucket
  `raw-filings` is private with no policies; no GraphQL, no realtime publication; WorkOS JWT
  template is `{"role":"authenticated"}` and Supabase trusts only the production WorkOS client;
  session cookie is HttpOnly, Secure, SameSite=Lax; POSTs check Origin; account responses are
  `private, no-store`; git history (96 commits) holds only placeholders and test vectors; 7 days
  of API logs show the Worker's `od_*` calls and the ingest jobs' storage uploads, nothing else.
- **Left for Peter:** rotate the database password (it was in the Worker script, and one audit
  tool call printed it inside the audit session), then update the `DATABASE_URL` GitHub secret;
  turn off "Allow new users to sign up" in Supabase Auth (email sign-up is on; no user ever
  signed up, and 0022 makes such a token useless for account data).
- **Left open, by choice:** no rate limit on `/api/*`, `/auth/*` or the on-demand pages (one free
  Cloudflare rate-limiting rule would cover it); no Content-Security-Policy header (ads, analytics
  and the TradingView frames make it a project of its own); `od_*` accept `p_any` and `p_floor`
  from any caller, which only returns public filings the static site shows anyway; `citext` stays
  in public (moving it risks operator lookups under the pinned search_path); the `qa` and `deploy`
  builds connect as the database owner (a read-only build role would be better); supabase_admin's
  default privileges in public cannot be changed by this role.

### Security audit follow-ups (2026-11-17, same interactive session)

Peter's choices: rate limit by a Cloudflare rule, Content-Security-Policy in report-only mode
first, rotate the database password, a read-only role for builds, Claude merges and deploys.

- **Migration `0023_parity_switch_build_role.sql`** (applied to production after a rolled-back
  dry run). `od_insider`, `od_stock`, `od_company` drop `p_any` when the call arrives through the
  API (`session_user = 'authenticator'`); a direct connection keeps it, so the local parity test
  is unchanged. **A later migration that rewrites one of the three must keep that first line.**
  New role `site_build`: select on every table in public except `accounts`, `watchlists`,
  `watchlist_items`; no writes, no function grants, bypasses row-level security, not a member of
  `authenticator`. **A new private table is readable by it by default: revoke in the migration.**
- **Builds use `BUILD_DATABASE_URL`** when that secret exists (`deploy.yml` build step, `qa.yml`,
  the `merge` job of `publish.yml`), otherwise `DATABASE_URL` as before. Migrations and ingest
  keep the owner's `DATABASE_URL`. Every caller of `deploy.yml` passes the new secret through.
- **`Content-Security-Policy-Report-Only`** in `web/public/_headers` and `web/src/middleware.ts`
  (keep the two identical). Nothing is blocked; violations show in the browser console. It
  allows inline scripts (the theme switch, JSON-LD and the analytics snippet are inline), so its
  value today is the list of hosts. To enforce: read the console on a stock page, a page with
  ads on and the watchlist, fix what it reports, rename the header, and drop `frame-ancestors`
  for `/embed/*`.
- **Dashboard settings changed** (not in the repo): Supabase Auth "Allow new users to sign up"
  off. **Correction (2026-11-18): no Cloudflare rate-limiting rule was set.** The zone's one
  free rate-limiting rule is taken by "Leaked credential check"; replacing it waits for Peter's answer.
- Still open: `citext` in public; supabase_admin's default privileges; `p_floor` on the `od_*`
  functions is not clamped (published public filings only).

### Ticker history flags on congressional rows: "first on record" and runs (2026-11-18, scheduled parity run) — queue item 6, first-time and streak flags

- **What.** Congressional rows can carry two flags: "first on record" (the member's earliest trade
  in that ticker among the reports on record) and "3rd buy in a row" / "4th sale in a row" and so
  on (a purchase, or a sale, on the third or a later one-sided trade date running). They show in
  the Flags cell of every `TxnTable` (member, stock, committee pages, `/congress/`), in the Side
  cell of the screener, as the screener filter "Ticker history" (hash key `hist=first|run`), and
  in the screener's download as `first_in_ticker_on_record` and `same_side_run`. Each flag links
  to guide `how-to-read-a-congressional-trade-report#ticker-history`; its `title` states the fact
  in full. Form 4 rows never carry them.
- **Rules** (`web/src/lib/tickerhistory.ts`, pure; tests `scripts/tickerhistory.test.ts`): rows
  are grouped by member and ticker (upper case) and ordered by TRADE date; several rows on one
  date are one date. `RECORD_START` = "2025-10-01" (the site holds reports FILED since then: the
  House backfill and the Senate export), so "first" is given only to trades made
  `FIRST_MIN_DAYS` (90) or more after it (2025-12-30 on). A date with purchases and sales both
  is mixed: no run, and it ends the count. An exchange never carries a run and does not end one,
  but an exchange-only date can be the first date. `RUN_MIN` = 3. Rows with no ticker or no
  usable trade date, rows under review and Form 4 rows take no part. **If the House backfill or
  the Senate export is ever extended further back, change `RECORD_START`.**
- **One map for tables and screener:** `historyFor(model)` in `web/src/lib/screener.ts`
  (memoised per build, over `screenerTxns`). `PackedRow` gained two fields at the end
  (first 0/1, run number); `unpack` tolerates a file without them.
- **Build log** prints `[web] ticker history: N of M rows have a ticker and a trade date, P member
  and ticker pairs; first on record F rows (...); in a run of 3 or more: B purchase rows, S sale
  rows; longest run L` and `[web] congress screener history: ...` for comparison with SQL.
- **Verifier.** `verify-screener` recomputes both flags from `congress-trades.csv` with its own
  copy of the rule and compares: every option of the `hist` filter, the flags in the Side cell of
  the rows on screen, the address and a reload, Reset, a junk value, the two download columns,
  and the Flags cell of sampled rows on member pages. `hist` is in `SCREEN_KEYS`
  (`verify-links`). The seed gained a report with AMD bought on four dates running, a sale, and
  a mixed day.
- Not done: the two columns are not in `congress-trades.csv` (all trade files share one header);
  no flag for Form 4 rows (waits for the market-wide work); no "first" count on member pages or
  in the feeds; sorting by run length.

### House amounts: exact figures and the open-topped spouse box (2026-11-18, scheduled parity run) — queue item (e2)

- **Fault.** The vendored House parser reads "any two dollar figures" from the amount cell, so
  two shapes were stored wrongly: an exact amount with cents ("$2,761.57" became low 2761,
  high 57, shown as "$2,761–$57"; 14 rows in 11 reports on production) and the form's
  open-topped box for an asset held only by a spouse or dependent child ("Spouse/DC Over
  $1,000,000" became 1,000,000 to 1,000,000; 10 rows in 4 reports, found in this run).
- **Job layer** (`fix_amounts` in `ingest/py/congress_ptr_job.py`, used by `map_transaction_record`,
  so by the House loop and the Senate import; tests `ingest/py/test_amounts.py`): reads the
  cell's own text (`amount_range_text`, which the parser keeps). Exact amount: low = high = the
  figure rounded to the dollar, half up. "... Over $X" with no dash: low X, high NULL. A high end
  below the low end that neither rule explains: both NULL (the row shows no amount). Stats
  `amounts_exact`, `amounts_over`, `amounts_unreadable`. The vendored parser is untouched and the
  payload keeps its values as parsed.
- **Stored rows: migration 0024, not `--reprocess`.** `--reprocess` re-reads every report in the
  window and gives every row a new id (row anchors, feed ids, shared trade links). The migration
  updates the 24 rows in place, each tied to the payload text and the stored pair; idempotent.
  Next free migration number: 0025.
- **Web.** `amountLabel` (`flagship-core.ts`) and `rangeLabel` (`screener.ts`) print one figure
  when low equals high ("$319", not "$319–$319"); an open top was already "over $1.0M". An
  open-topped row has no top to add, so it is off the trade map, as the one "over $50,000,000"
  row already was. The screener build log gained "one exact figure N; high end below low end N"
  (expect 14 and 0, and "no stated top" 11, on production).
- Methodology `#values`, guides `congress-trade-amount-ranges` and
  `how-to-read-a-congressional-trade-report` each gained a sentence. The seed has one exact row
  and one open-topped spouse row.
- **Known, not fixed:** on a row with an exact amount the parser never sees a complete range, so
  following lines can run into the asset name (report 20033725: the asset text of the $15.00
  exchange row starts with a comment from the row before). Parser work, queue item 3.

### Email alerts, stage 1: tables and the ways out (2026-11-18, scheduled parity run) — queue item 7

Nothing is sent, nothing on the site changed, and the privacy page is still true ("no emails").
This stage is the database only, built first so that turning a digest off, the one-click
unsubscribe link and account deletion exist and are tested before there is any way in.

- **Stage plan.** 1 (this change): tables, functions, tests. 2: a job that builds each
  account's digest of newly published trades by the pages it follows and writes it to
  `alert_outbox`; it sends nothing. 3: privacy page wording first, then the controls on
  `/watchlist/` and the Worker routes (`/api/alerts`, an unsubscribe page that accepts the
  one-click POST of RFC 8058), behind a site switch like `ACCOUNTS_ENABLED`. 4, with Peter: a
  provider adapter and the key; only then is the database switch turned on.
- **Migration 0025** (`db/migrations/0025_email_alerts_stage1.sql`). Next free number: 0026.
  - `app_settings(key, value jsonb)`: one row, `alerts_enabled` = false. **The database-side
    switch.** While false, `alert_save` refuses to turn a digest ON whatever the site does;
    turning off and unsubscribing always work. Turn it on only in stage 4:
    `update app_settings set value = 'true'::jsonb where key = 'alerts_enabled'`.
  - `alert_prefs`: one row per account that ever chose a digest (`digest` off, daily, weekly;
    `unsub_token`, 64 hex characters, never changes; `opted_in_at`, `unsubscribed_at`,
    `last_digest_at` = trades loaded up to here are covered, reset when a digest is turned on).
    No second email address: a digest goes to `accounts.email`.
  - `alert_outbox`: what would be sent (kind `digest_daily` or `digest_weekly`, period, address,
    subject, text, optional HTML, `item_count` > 0, status pending, sent, failed, cancelled;
    one row per account, kind and period end).
  - All three: row-level security on, **no policy, no grant to anon or authenticated**, and
    nothing for `site_build` on the two private ones. A signed-in visitor cannot read even
    their own row. Access is three definer-rights functions with a fixed search_path:
    `alert_state()` and `alert_save(p_digest)` for `authenticated` (the caller comes from the
    WorkOS token), `alert_unsubscribe(p_token)` for `anon` and `authenticated` (returns `{ok}`
    only). `alerts_enabled()` is not callable through the API.
  - Turning off or unsubscribing sets pending outbox rows to `cancelled` and keeps sent ones.
    `account_delete()` (0017) removes the setting and the outbox rows through the foreign keys.
- **Verifier:** `node scripts/verify-alerts-db.mjs <local-db>` (62 checks, as `anon` and
  `authenticated` the way PostgREST calls; refuses a Supabase host; puts the switch back). It
  and `verify-accounts-db.mjs` need `grant usage on schema auth to anon, authenticated` on the
  local database (the local `auth` stub; Supabase has it).
- **For stage 2:** write the digest job in `ingest/` (owner connection; it may read the private
  tables); what counts as "new" is `filings.created_at > last_digest_at` on published rows, the
  watchlist feed's rule (`watch_feed_rows`); delete or blank sent outbox bodies after a set
  time (they show what an account follows) and say so on the privacy page in stage 3; the
  postal address a commercial email must carry is Peter's to give.

### Email alerts, stage 2: the digest builder (2026-11-18, scheduled parity run) — queue item 7

Still nothing is sent, nothing on the site changed, and the privacy page is still true. This
stage is the job that works out what each digest would say and stores it.

- **Job `alerts_digest`** (`ingest/src/jobs/alerts_digest.ts`; pure rules and wording in
  `ingest/src/lib/digest.ts`, tests beside it). In the daily batch, last in the `company-facts`
  group of `ingest.yml`; listed in `scripts/freshness-check.mjs`. No migration.
- **While the database switch is off it reports a skip** (`stats.skipped`; NOT CONFIGURED in
  the freshness table) and builds nothing. `ALERTS_DRY_RUN=1` builds every digest and writes
  nothing, switch on or off; with `ALERTS_DRY_RUN_OUT=<dir>` it saves them for a look (never
  commit those files). `ALERTS_NOW` sets the clock, tests only. `ALERTS_POSTAL_ADDRESS`, when
  set, is the last line of every digest (`stats.postal_address_set`).
- **What is new for an account:** rows of published filings loaded (`filings.created_at`) after
  its `last_digest_at` and up to the run time less `SETTLE_MINUTES` (120), for the pages on any
  of its watchlists (members and insiders by slug, stocks by ticker, companies by slug; a row
  that matches several is listed under the person first). Three rules the watchlist feed does
  not have: the settling time (a filing is published at the END of the job that loaded it, so
  the last two hours wait for the next digest); only rows disclosed in the last `MAX_AGE_DAYS`
  (30), because a backfill loads old filings as new (130,000 in one week in November 2026);
  superseded Senate reports are out. It reads `filings`, not `site_filings`, so a followed
  insider outside the tracked set is covered. **Known limit:** a filing held for review and
  published more than two hours after it was loaded is in no digest (it is on the watchlist
  page); a `published_at` column would close that.
- **What an item is:** a House or Senate row is one item (the range as reported, the owner when
  not the member). A Form 4 is summed per filing: its open-market purchases (code P) one item,
  its sales (code S) one item, everything else one item that is only a count. **No dollar
  figure is computed for a Form 4** (shares and the price or price range as filed), so the
  price-box fault of `shared/src/tradevalue.ts` cannot reach an email. No reason for a trade,
  no advice, no em-dash (a unit test checks). At most `MAX_ITEMS` (40) are printed, the rest
  counted with a link to the watchlist; at most `MAX_ROWS` (2,000) rows are read per account.
- **When** (`isDue`): daily once the last digest is 12 hours old; weekly on Mondays UTC, or any
  day once the last one is 8 days old. A second run the same day builds nothing.
- **Per account, one transaction:** lock the setting, check the digest and its clock are
  unchanged, insert at most one `alert_outbox` row (`pending`; text and HTML; none when nothing
  is new), move `last_digest_at` to the period end. An account with no address is skipped and
  keeps its period. One account's failure does not stop the others (`partial`).
- **Housekeeping, every run, switch on or off:** a `pending` row older than 3 days is
  cancelled; the body of a row sent over 30 days ago is blanked. **Stage 3 must say both on the
  privacy page.**
- **The unsubscribe address is fixed here:** `/alerts/unsubscribe/?token=<64 hex>`
  (`unsubscribeUrl`). Stage 3 must answer it (GET and the one-click POST).
- **Stats and log carry counts only**: no address, account id or token (the verifier checks).
- **Verifier:** `node scripts/verify-alerts-digest.mjs <local-db>` (54 checks; `SHOW=1` prints
  two digests). It runs the real job through the runner with the clock set, against the seed:
  skip, dry run, daily and weekly rows, item counts against its own SQL, own token only,
  unpublished and old filings left out, a three-lot sale as one item, second run, a quiet day,
  the settling time, unsubscribe, housekeeping, no personal data in stats. It moves a few seeded
  values and puts them back. Eighteen verifiers now.
- For stage 3: the watchlist page's "new" badge (`watch_feed_rows`) has no 30-day rule, so a
  backfill inflates it; worth the same rule when that function is next touched.

### Email alerts, stage 3: the site side, switched off (2026-11-18, scheduled parity run) — queue item 7

Still nothing is sent and a visitor sees no change: the watchlist page, the privacy page, the
terms and the guide read as before. One thing is live: the unsubscribe address. No migration.

- **Two switches, both off.** `ALERTS_LIVE` (false) in `web/src/lib/account.ts` is the site
  switch; `ALERTS_ENABLED` is that, or a local build with `PUBLIC_ALERTS_PREVIEW=1` (no workflow
  sets it; it exists so the verifiers can exercise the "on" state). The database switch
  (`app_settings` `alerts_enabled`, 0025) still decides whether anyone can turn a digest on.
- **What the site switch turns on:** the "Email digest" section on `/watchlist/` (Off, Daily,
  Weekly on Mondays; saved on pick; shown only when the database switch is on too), the API
  actions `GET /api/alerts` (`alert_state`) and `POST /api/alerts-save` (`alert_save`), and the
  "on" wording of the privacy page (`#email-alerts`, the list of companies, retention), the terms
  (`#accounts`) and the guide `how-to-follow-members-insiders-and-stocks` (section `#alerts`,
  one FAQ). The wording lives in those files behind the same constant, so the policy and the
  feature cannot be out of step. While the switch is off the two actions are a 404, except
  saving "off" (`alertActionAllowed`): a way out never depends on a switch.
- **Stage 4 checklist (with Peter):** fill `ALERTS_PROVIDER` (name and the provider's privacy
  page) and `ALERTS_SINCE` (the day), then set `ALERTS_LIVE`; `alertsLaunchProblem()` stops the
  build otherwise. **The privacy page promises that opens and clicks are not recorded: switch
  the provider's open and click tracking off.** Then the database switch, then the sender.
  `/watchlist/` carries `data-alerts="on|off"` so a verifier can tell which build it is reading.
- **`/alerts/unsubscribe/?token=<64 hex>`** (`web/src/pages/alerts/unsubscribe.ts`, rules and
  HTML in `web/src/lib/unsubscribe.ts`), live whatever the switches say. GET shows one button
  and changes nothing (mail scanners open every link). POST calls `alert_unsubscribe` as `anon`
  and answers "You are unsubscribed" for a known and an unknown token alike. A token that is
  not 64 hex characters gets "this link is incomplete" (400). No sign-in, no Origin check.
  The page is a document of its own (no layout, script, analytics or outside file), never
  cached or indexed, and sends no referrer (the token is in the address).
- **Cross-site check moved from Astro to `middleware.ts`.** Astro's `security.checkOrigin`
  refuses a form POST without this site's Origin and cannot exempt a route, which would break
  the one-click unsubscribe of RFC 8058. It is now off in `astro.config.mjs`, and
  `crossSiteRefused` (`lib/account.ts`, called first in `middleware.ts`) refuses every POST,
  PUT, PATCH and DELETE without this site's Origin, whatever its content type, except
  `/alerts/unsubscribe`. **A new on-demand route that accepts requests from elsewhere must be
  added to `ORIGIN_EXEMPT` on purpose; nothing else should be.**
- **Verifiers.** `scripts/unsubscribe.test.ts` (13 unit tests: switch off, launch guard, action
  arguments, the page, the cross-site rule, the periods the privacy page states against the
  job's constants, the off-state wording). `verify-watchlist` reads `data-alerts`: off = no
  control and no request for the setting; on = the control, a save, a refused save put back.
  `verify-accounts-e2e` (63 checks on a preview build, 58 on a normal one) runs the unsubscribe
  page and both switch states through the real Worker. **It needs `pkill -9 -f workerd` before
  each run and often needs a second try**: `wrangler dev` in the cloud sandbox dies on the
  "follow while signed out" request about two runs in three (a wrangler proxy fault, seen on
  unchanged code too). The verifier now kills wrangler's whole process group when it ends.
- To see the "on" state locally: `PUBLIC_ALERTS_PREVIEW=1 npm run build`, then
  `verify-watchlist`, `verify-guides`, `verify-links`, `verify-a11y`, `verify-accounts-e2e`.
- Not done: the Cloudflare rate-limiting rule (dashboard) covers `/api/`, `/auth/` and the
  entity pages, not `/alerts/`; a guessed token is 244 random bits, so this is about load, not
  access. No `List-Unsubscribe` headers yet (they belong to the sender, stage 4). The watchlist
  "new" badge still has no 30-day rule.

### Watchlist: a trade is "new" only when disclosed in the last 30 days (2026-11-18, scheduled parity run) — queue item (g1)

- **Fault.** `watch_feed_rows` (0017) marked a row new when its filing was LOADED after the
  visitor's last visit. A backfill loads old filings as new, so the header badge and "New since
  your last visit" filled with trades disclosed months ago (on production one account had 83
  rows marked new, 40 of them disclosed more than 30 days before).
- **Migration 0026** (`db/migrations/0026_watch_feed_new_age.sql`): `is_new` = loaded after the
  last visit AND `disclosed_at >= current_date - 30`, the digest builder's rule (`MAX_AGE_DAYS`).
  Nothing else changes: the feed still lists every trade disclosed in the last 365 days, so an
  old filing loaded late is under "Earlier trades". Same name, arguments and return type, so the
  grants of 0017 and 0022 stand. **`create or replace function` drops a function's settings**:
  the `set search_path` that 0022 added by `alter function` is written into the definition
  again. Any later migration that replaces a function listed in 0022 section 5 must do the same.
  Next free migration number: 0027.
- **One number, three places:** the SQL, `FEED_NEW_MAX_AGE_DAYS` in `web/src/lib/account.ts`
  (the guide reads it through `ctx.feedNewMaxAgeDays`), and a unit test in
  `scripts/unsubscribe.test.ts` that reads the migration file and compares, and requires it to
  equal the digest's `ALERT_MAX_AGE_DAYS`.
- **Verifier.** `verify-accounts-db` (42 checks, was 35): the count equals the rows marked new,
  every new row was disclosed within 30 days, older rows are listed and not new, a filing loaded
  now but disclosed 60 days ago is listed, not new and does not raise the count, the function
  keeps its search_path and is still for signed-in visitors only.
- Guide `how-to-follow-members-insiders-and-stocks`: one paragraph in `#watchlist`; covers 0026.
- No page file changed: the watchlist script already splits rows by `is_new`.
- **Deploy run 44392224095 of this change ended red although the deploy was fine** (migration
  applied, version serving 100% of traffic): in the live check the runner could not open a
  connection to Cloudflare's edge (`ETIMEDOUT`) and `verify-live.mjs` crashed on the unhandled
  error. `verify-live.mjs` now tries each request three times (5 s and 15 s apart); a request
  with no answer at all is **inconclusive**, like a challenge (a warning; a failure with
  `--fail-on-challenge`, which the pre-deploy check of the build on the runner uses). Any answer,
  5xx included, is still checked. `verify-od.mjs` has the same bare `fetch` calls and was left
  alone (the market-wide thread's file).

### A good deploy is a green deploy: live checks moved to their own workflow (2026-11-18, interactive session)

Peter, after "Run failed: deploy" for a deploy that had gone out (run 44392224095: the runner timed
out reaching the edge during the live check): the public-site checks must not make a deploy look failed.

- `deploy.yml` ends at "Verify the deployed version" (Cloudflare's API: the uploaded version serves
  100% of traffic) and the IndexNow ping. It no longer reads the public website, and is about three
  minutes shorter.
- New `.github/workflows/live-check.yml` ("live check"): starts when `deploy`, `ingest`, `backfill`,
  `publish` or the Congress PTR workflow finishes (`workflow_run`; a cancelled run is skipped), or by
  hand. Runs `probe-live`, `verify-live --sample 5` (after one edge TTL) and `probe-od-live`. A
  failure here arrives as "Run failed: live check", which means the public site needs a look, not
  that a deploy failed. Challenges and unanswered requests stay inconclusive (warnings).
- `scripts/probe-od-live.mjs` reads the market sitemaps from the live sitemap index when no build
  directory is on disk.
- **A workflow that calls `deploy.yml` must be added to the `workflows:` list in `live-check.yml`**
  (by its `name:`), or its deploys go unchecked.

### Contract awards: sub-agency, end date and description (2026-11-19, scheduled parity run) — queue item 8, extra contract fields

- **Finding first.** Neither `contracts` nor `lobbying` has a payload column, so there were no
  "extra fields already stored". But the contracts job has always ASKED USAspending for
  "Awarding Sub Agency", "End Date" and "Description" (`BASE_FIELDS`) and thrown the answers away.
  They are now stored. Lobbying has nothing comparable: lobbyist names, government entities and
  the specific-issue text would need a new pull of every filing (lda.gov), which is its own piece.
- **Migration 0027** (`db/migrations/0027_contract_details.sql`): `contracts.awarding_sub_agency`,
  `end_date`, `description`, all nullable. The table keeps its public read policy; no grant
  changes. Next free migration number: 0028.
- **Ingest** (`ingest/src/sources/usaspending.ts`; tests beside it): `cleanText` (white space
  collapsed, description cut at `DESCRIPTION_MAX` 1,000, sub-agency at 200), `dateOnly` (a real
  calendar date or NULL). An update never blanks a stored value (`coalesce`). **A full sweep
  counts for the weekly rule only if it ran with this code (`stats.details_stored`)**, so the
  first run after the change re-reads all 400 days and fills awards already held. New stats:
  `rows_with_description`, `rows_with_sub_agency`, `rows_with_end_date`. Test fake:
  `scripts/fake-usaspending.mjs` through `USASPENDING_API_BASE` (tests only; `FAKE_BLANK=1`
  answers with the details blank).
- **Web** (`web/src/lib/contracts.ts`, pure; tests `scripts/contracts.test.ts`): the largest-awards
  table on `/contracts/` and the contracts table on company pages gained "Description, as
  reported" (first `DESCRIPTION_SHOWN` = 140 characters, cut at a word, then an ellipsis; the
  full text is in the CSV and on USAspending) and "End date"; the sub-agency prints under the
  agency when it differs from it (`subAgencyLabel`). New section on `/contracts/`,
  `#sub-agencies` (`section[data-sub-agencies]`): awards and award value per sub-agency, the 25
  largest (`SUB_AGENCY_ROWS`), sortable, with a sentence saying how many awards carry a
  sub-agency. `federal-contracts.csv` gained `awarding_sub_agency`, `end_date`, `description`.
  Nothing is derived from a description (no label, category, flag or total). The on-demand
  company pages (`server/od.ts`) do not show contracts and were not touched.
- **Build log** prints `[web] contract details: N awards in the window; with a description D, a
  sub-agency S, an end date E; K sub-agencies; longest description L; awards/value: <top five>`
  for comparison with SQL.
- **Verifier:** `node scripts/verify-contracts.mjs <base-url> [--sample N]` (no browser; the
  nineteenth). Oracle: `federal-contracts.csv`. Every row of the awards table and of sampled
  company pages against its CSV row (description whole or a true prefix, sub-agency only when
  different, end date), the sub-agency table recounted with the script's own grouping, the
  sentence above it, column names, wording.
- Guides: `federal-contracts-usaspending` has a new section `#details`, one FAQ, two labels and
  covers `contracts.ts` (`ctx.contractDescriptionShown` is the live value for "140");
  `how-to-cite-and-reuse` names the new CSV columns; `what-is-form-4` re-read, unchanged.
  Methodology `#contract-details`.
- The seed's contracts carry the details: a long description, one with quotes and angle
  brackets, a sub-agency equal to its agency, and one award with none.
- Not done: no filter or search by description, no NAICS names, no place of performance, no
  product or service code, no award type, no extra lobbying fields.
- **First live sweep (ingest run 44431795386, 2026-11-19 00:47 UTC): the request shape is proven,
  and coverage is partial by design of the job.** `success`, mode full, 7,608 rows seen, 7,607 with
  a description, 7,608 with a sub-agency and an end date, longest description 250 characters. But
  the table holds 17,907 awards and the 180-day window 5,921, of which 3,415 carry details: the
  other 2,506 were stored by earlier runs and are no longer among "the 300 largest of each 30-day
  slice" (the slices move by a day every day) or a tracked company's first 300, so no sweep
  reads them again. The page, the guide and the CSV dictionary say so. **Closing the gap needs a
  fetch by award id** (USAspending `/api/v2/awards/<generated_internal_id>/`; shape unverified):
  about 2,500 requests for the window, a job with a time budget of its own. Not built.

### Contract details for awards the searches no longer return, by award id (2026-11-19, scheduled parity run) — queue item (g2a)

- **Source `usaspending_details`** (`ingest/src/sources/usaspending_details.ts`; tests beside it): for
  every award with a blank description, sub-agency or end date that was never asked for by id, one
  `GET /api/v2/awards/<generated_internal_id>/` (the id is `contracts.source_ref`). It reads
  `description`, `awarding_agency.subtier_agency.name` and `period_of_performance.end_date`, cleans
  them with the search job's `cleanText` and `dateOnly`, and **fills blanks only** (a value the search
  stored is kept). Newest start date first, so the site's 180-day window is filled first.
- **Migration 0028** `contracts.details_checked_at` (NULL = never asked by id). Every award answered
  gets it, also on a 404 or when the answer adds nothing, so it is not asked for again. A failed
  request leaves it NULL. Next free migration number: 0029.
- **Guards.** `USASPENDING_DETAILS_MAX_MINUTES` (40) ends a run as `partial` with `remaining`; 5
  failures in a row end it as `failed`; if the first 20 answers carry none of the keys
  `description`, `awarding_agency`, `period_of_performance` it ends as `failed` and marks nothing
  (answers are held, not written, until one has the shape). An odd answer among good ones is counted
  (`odd_answers`) and left for another run. One retry per request, 1.5 s apart (about 1,500 awards a
  run). Stats: `to_check`, `checked`, `filled_description`, `filled_sub_agency`, `filled_end_date`,
  `nothing_to_add`, `not_found`, `remaining`, `window_180_with_description` of `window_180_rows`.
- **Where it runs:** daily, last in the `company-facts` group of `ingest.yml` (both matrix lists);
  listed in `scripts/freshness-check.mjs`. With no backlog it is a success in seconds. Backlog on
  2026-11-19: 10,300 awards (2,506 in the 180-day window), about seven runs.
- **Test fake:** `scripts/fake-usaspending.mjs` also answers `GET /api/v2/awards/<id>/`
  (`FAKE_DETAILS=noshape|down`; an id holding GONE answers 404, ODD `{}`, BARE the keys with nothing
  in them). Through `USASPENDING_API_BASE`, tests only.
- **Wording:** `/contracts/`, guide `federal-contracts-usaspending` (now also covers the new file) and
  the CSV dictionary say a dash means USAspending lists none or the daily job has not reached the
  award yet. The sentence on `/contracts/` disappears by itself once every award carries a description.
- **First live run (ingest run 44458703744, 2026-11-19 04:30 UTC): the request shape is proven.**
  `partial` on its 40-minute budget as designed: 1,581 awards asked, 1,579 filled with all three
  details, 2 answered 404, 0 failures, 0 odd answers, 8,719 left. The 180-day window went from 3,415
  to 4,994 of 5,921 awards with details (build log = SQL). The sub-agency names that come by id are
  the names the search stores. About 1,580 awards a run, so the window completes on the second run
  and the whole table after about six.

### SEC Form 144 notices, stage 1: stored, not shown (2026-11-19, scheduled parity run) — queue item (g2b)

A Form 144 is a notice that a holder PROPOSES to sell restricted or control securities under Rule
144. It is not a report of a sale. Stage 1 stores the notices; no page, file or feed reads them yet,
so nothing on the site, in the guides or on the privacy page changed.

- **Migration 0029 `form144_notices`** (one row per submission, keyed by accession; 144 and 144/A).
  Columns hold the figures as filed: issuer CIK (10 digits, as `companies.cik`) and name, the
  submission's filer CIK, the seller ("person for whose account"), stated relationships, class,
  `shares` and `market_value` (sums over the form's securities lines), units outstanding, earliest
  approximate sale date, exchange, broker name, earliest Rule 10b5-1 plan adoption date, notice
  date, the past-3-months sales (summed), `payload` (the lines as parsed), `source_url`,
  `parser_version`. Addresses, phone numbers and signatures are not stored. A table of its own,
  not `filings` (`filings.source` is an enum under the `site_*` views and the `od_*` functions).
  Row-level security on, no policy, no API grants; `site_build` may read. Next free number: 0030.
- **Source `sec_form144`** (`ingest/src/sources/sec_form144.ts`; tests beside it): the EDGAR daily
  index walk of `sec_form4_index.ts` (it imports that file's helpers and does not change it), form
  type exactly `144` or `144/A`, every issuer, one request per submission. Start
  `SEC_144_SINCE` (default the Form 4 floor, 2025-10-01); resume `ingest_runs.stats.through`;
  the 2 newest processed days are re-read; `SEC_144_MAX_MINUTES` (30) ends a run `partial`; 5
  request failures in a row end it `failed`. A submission with no data file is counted
  (`no_xml`), not stored.
- **The XML element names were written from memory** (sec.gov is not reachable from the cloud
  sandbox). Guards: nothing is written until one parsed notice has an issuer, a seller and a
  number of units; 20 notices without that shape end the run `failed` with nothing stored and
  the resume point unmoved; `stats.sample_tags` lists the first notice's element names (names
  only); `stats.with_*` count the filled fields. **A parser fix = bump `PARSER_VERSION`**: rows
  written by an older version are fetched and rewritten in place, and the walk restarts from
  the start date (the resume point is per parser version).
- **Where it runs:** daily, after `sec_form4_index` in the `insiders-market` group of
  `ingest.yml` (both matrix lists). `scripts/freshness-check.mjs` lists it by run only; add the
  data date (`dataDays: 6`, newest `filed_at`) once the first catch-up has reached today.
- **Test fake:** `scripts/fake-edgar-144.mjs` through `SEC_EDGAR_BASE` (tests only;
  `FAKE_144=noshape`, `FAKE_FAIL_500=1`, `FAKE_SLOW_MS`). Checked end to end on copies of the
  local database: first run, second run (nothing fetched again), rewrite of older-version rows,
  unknown shape (failed, 0 rows), source down, budget stop and resume.
- **First live run (ingest run 44487281192, 2026-11-19 08:24 UTC): the XML shape is proven.**
  `partial` on its 30-minute budget as designed: 3,428 notices stored through index day
  2025-11-12, and every one carries issuer CIK, filer CIK, seller, relationship, units, market
  value, sale date and broker (1,652 a plan adoption date, 2,261 past-3-month sales, 35 are
  amendments, 0 without a data file). 1,317 are for tracked companies. About 110 notices a
  minute, so the catch-up to today takes about eight runs.
- **Retry list (follow-up the same day).** On that run the SEC answered 502 or 504 for 5
  submissions after four attempts each; their days were marked done, so the walk would never
  have asked again. Now a submission that could not be fetched goes into `stats.retry`
  (`{a, f, t, d, n}`), and the next run asks for those first (form type and date are read from
  the submission's own SEC-HEADER; given up after 10 runs or on a 404; `retry_tried`,
  `retry_stored`, `retry_given_up`). A run from before the list existed is read from its
  quarantine sample, which recovers the 5. Rows of the current parser version in the table
  count as the shape proof, so a retried submission or a quiet day is not held back by the guard.
  Fake: `FAKE_FAIL_ONCE=<accession>` (`FAKE_FAIL_ONCE_TIMES`).
- **For stage 2 (showing them):** a section on stock and company pages (and insider pages where
  the filer CIK or name matches a person) with the notice's own figures; say on the page that a
  notice is a plan, not a sale, and never add its value to any buy or sell total; 144/A rows
  are amendments and the form does not say which notice they replace; a CSV; a guide; the
  methodology. Market-only issuers need the `od_*` functions (the market-wide thread's files).

### Developers page and a catalogue of the public data files (2026-11-19, scheduled parity run) — queue item (g2c), "API docs"

- **What.** New page `/developers/` (`web/src/pages/developers.astro`) and new file
  `/data/catalog.json` (`web/src/pages/data/catalog.json.ts`). The site has no query API and no
  key, and the page says so: the "API" is the files. The page lists the site-wide CSV files
  (rows, columns, newest date), the one-member and one-ticker address patterns with the number
  of files that exist, the three RSS feeds, what stays the same between builds, the JSON files
  the site's own pages load, how to fetch, what is not offered, and the reuse limit. The
  catalogue holds the same in a form a program can read: `version`, `built`, `csv.files`
  (with every column's name and meaning), `csv.perMember` and `csv.perTicker` (pattern, count
  and the list of files that exist), `feeds`, `other`, `workingFiles`, `terms`, `credit`.
  Footer link "Developers"; in the `pages` sitemap, the search index and `llms.txt`;
  `/downloads/`, `/feeds/` and methodology `#downloads` link to it. Two new files in the deploy.
- **Rules** (`web/src/lib/datafiles.ts`, pure; tests `scripts/datafiles.test.ts`;
  `getCatalog()` in `datafiles-build.ts` builds it once per build from `getDownloads()` and
  `getFeeds()`, so nothing is counted a second time):
  - **Kept stable** (the page promises it): the CSV files, the feeds and the catalogue. An
    address stays; a column keeps its name and meaning; columns can be added anywhere, so a
    reader goes by name. Period files (insider and lobbying quarters, the "before" file) come
    and go by design, so the list is to be read from the catalogue. **A change that breaks any
    of this must raise `CATALOG_VERSION` and be written on the page.**
  - **Working files** (`WORKING_FILES`): eight `/data/*.json` files the pages load (coverage,
    screener, three trade-map files, trade-cross, notable, search). Listed with what they hold
    and their top-level layout, marked `"stable": false`, and the page says the layout can
    change without notice. **When a change adds, removes or renames a top-level key of one of
    them, update its `top` list in `datafiles.ts`** (the verifier fails otherwise). Not listed:
    `guides.json`, `od-guides.json`, `od-index.json` and the watchlist shards (plumbing).
  - A working file's "stable alternative" is shown only when that CSV file exists in the build.
- **Said plainly on the page, because it is true today:** automated requests from data-center
  addresses and some countries can get Cloudflare's challenge page (Bot Fight Mode; see
  "Daily import failures fixed", 2026-10-12), and the files carry no CORS headers, so a script
  in another site's web page cannot read them. If either changes, change the page.
- **Build log** prints `[web] data catalogue: N site-wide CSV files, R rows, B bytes; M member
  files, T ticker files; 3 feeds, I items; 8 working files; rows: congress-trades …,
  congress-members …, committee assignments …, companies …, federal-contracts …` for comparison
  with SQL.
- **Verifier:** `node scripts/verify-developers.mjs <base-url> [--sample N]` (no browser; the
  twentieth). Oracle: the served files. Every CSV file's header line, row count and byte size
  against the catalogue; the member files against `congress-members.csv` (`trades_csv`,
  `trades_on_record`); sampled member and ticker files; made-up names answer 404; feed item
  counts; every working file's top-level layout against the page; the page against the
  catalogue; `/downloads/` lists the same files; sitemap, `llms.txt`, footer, search; wording
  (main content only: the footer says "no buy/sell recommendations"). `verify-a11y` includes
  the page (a scrolling `pre` needs `tabindex="0"`).
- Guide `how-to-cite-and-reuse`: one paragraph in `#bulk`, one FAQ ("Does Spot the Money have
  an API?"), two new covered files, two labels (re-read, accepted);
  `how-to-follow-members-insiders-and-stocks` re-read, unchanged.
- A wide table does not suit a phone here either (file names broke letter by letter): the file
  lists use the downloads page's `ul.files`, and the catalogue's key table stacks under 640 px.
- Not done: CORS headers for `/downloads/*`, `/feeds/*` and the catalogue (a `_headers` change
  that needs a look at the live response headers, so an interactive session); an OpenAPI file
  (there is nothing to query); JSON versions of the CSV files; an MCP server (queue item 8).

### SEC Schedules 13D and 13G, stage 1: stored, not shown (2026-11-19, scheduled parity run) — queue item (g2e)

A Schedule 13D or 13G is the statement a person or group files after coming to own more than 5%
of a class of a company's voting shares (13D long form with a stated purpose; 13G short form for
passive and institutional holders). It states what the filer says it owned on a date; it is not a
report of trades. Stage 1 stores the statements; no page, file or feed reads them yet, so nothing
on the site, in the guides or on the privacy page changed.

- **Migration 0030 `schedule13_filings`** (one row per submission, keyed by accession; form types
  `SCHEDULE 13D`, `SCHEDULE 13D/A`, `SCHEDULE 13G`, `SCHEDULE 13G/A`; columns `schedule`,
  `is_amendment`). Issuer CIK (10 digits, as `companies.cik`), name and CUSIP, class, event date,
  the submission's filer CIK, `reporter_name` (first reporting person), `reporter_count`,
  `rules` (13G: the rule the schedule is filed under), `payload.persons` (every reporting person
  on the cover pages: name, CIK when given, citizenship, type code, 13D source-of-funds code, the
  four voting and dispositive figures, amount, percent), `payload.purpose` (13D Item 4, cut at
  2,000 characters), `source_url`, `parser_version`. **`shares_owned` and `percent_of_class` are
  the LARGEST figures any one reporting person states, never a sum:** members of a group each
  report the same combined holding. Not stored: addresses, phone numbers, signatures, the
  authorized-persons block, the legal-proceedings answers, the other narrative items. Row-level
  security on, no policy, no API grants; `site_build` may read. Next free number: 0031.
- **Source `sec_schedule13`** (`ingest/src/sources/sec_schedule13.ts`; tests beside it): the
  daily index walk of `sec_form144.ts` (it imports helpers from that file and from
  `sec_form4_index.ts` and edits neither). Old-style `SC 13D` / `SC 13G` rows (before December
  2024, no XML) are ignored. Start `SEC_13DG_SINCE` (default the Form 4 floor, 2025-10-01);
  resume `ingest_runs.stats.through`; `SEC_13DG_MAX_MINUTES` (40) ends a run `partial`; 5 request
  failures in a row end it `failed`; a submission the SEC would not serve goes on `stats.retry`.
- **The XML element names come from one real filing of each schedule** (read through the web
  fetch tool on 2026-11-19: 13D accession 0001493152-26-007602, 13G 0001897612-25-000555). The
  two schedules name the same things differently (13D `issuerCIK`, `reportingPersonInfo`,
  `aggregateAmountOwned`, `percentOfClass`, `dateOfEvent`; 13G `issuerCik`,
  `coverPageHeaderReportingPersonDetails`,
  `reportingPersonBeneficiallyOwnedAggregateNumberOfShares`, `classPercent`,
  `eventDateRequiresFilingThisStatement`). Two files are a thin sample, so there is **one shape
  guard per schedule**: nothing of a schedule is written until one statement of it has an issuer,
  a named reporting person and an amount or percent; 20 without end the run `failed` with the
  resume point unmoved; `stats.sample_tags_13d` / `_13g` list the element names met, `stats.with_*`
  count the filled fields. **A parser fix = bump `PARSER_VERSION`** (older rows are rewritten in
  place and the walk restarts).
- **Where it runs:** daily, in a matrix group of its own, `holders`, in `ingest.yml` (both matrix
  lists), so it does not share a 55-minute job with `sec_form4_index` and `sec_form144`.
  `scripts/freshness-check.mjs` lists it by run only; add the data date once the catch-up has
  reached today.
- **Test fake:** `scripts/fake-edgar-13.mjs` through `SEC_EDGAR_BASE` (tests only;
  `FAKE_13=noshape-g|noshape`, `FAKE_FAIL_500=1`, `FAKE_FAIL_ONCE=<accession>`, `FAKE_SLOW_MS`).
  Checked end to end on copies of the local database: first run, second run, rewrite of
  older-version rows, one schedule's shape unknown (failed, the other schedule's rows kept),
  source down, a failed submission recovered from the retry list, budget stop and resume.
- **First live run (ingest run 44566941172, 2026-11-19 16:51 UTC): both layouts are proven.**
  `partial` on its 40-minute budget as designed: 3,482 statements stored through index day
  2025-11-10 (660 13D-family, 2,822 13G-family; 2,442 amendments; 2,178 issuers; 473 rows for
  tracked companies). Every row carries issuer CIK, CUSIP, class, event date, filer CIK and a
  reporting person; 6 have no amount and 15 no percent; 1,708 name several reporting persons;
  728 state less than 5% (a holder reporting it fell under the threshold). 7 submissions went on
  the retry list (SEC 502/504), 1 answered 404. About 3,500 statements a run, so about ten runs
  to reach today.
- **For stage 2 (showing them):** a "Holders of more than 5%" section on stock and company pages
  from the newest statement per filer and issuer; say that a statement is the filer's own figure
  on its event date and can be out of date; an amendment does not say which statement it
  replaces (match by `filer_cik` + `issuer_cik`, newest `filed_at`); never add reporting persons'
  amounts together; a 13D's purpose text shown as filed, cut, with the SEC link; nothing derived
  from it. `percent_of_class` above 100 is stored as NULL (not a percentage).

### Names for the industry codes on contract awards (2026-11-19, scheduled parity run) — queue item 8, NAICS titles

- **What.** The "NAICS" column of the awards table on `/contracts/` and of the contracts table on
  company pages is now "Industry code (NAICS)": the code as USAspending reports it, with the
  code's official title under it (`td[data-naics]`, `span[data-naics-title]`). New section on
  `/contracts/`, `#naics` (`section[data-naics-codes]`): award value and awards per code, the 25
  largest (`NAICS_ROWS`), sortable, with a sentence saying how many awards carry a code and how
  many codes there are. `federal-contracts.csv` gained `naics_title` and `naics_edition`, right
  after `naics`. No migration, no ingest change, no new file in the deploy.
- **The titles are a fixed table, `web/src/lib/naics-titles.json`** (68 KB, build time only: no
  on-demand route imports it): every six-digit code of the 2022 edition (1,012), plus the 2017,
  2012 and 2007 titles of codes no newer edition has (139, 28, 186). Awards carry retired codes:
  on production 17 such codes on 675 of the 5,947 awards in the window (336111 "Automobile
  Manufacturing" alone is on 910 stored awards), so a 2022-only table would have left one award in
  nine without a title. A retired code's title is followed by its edition, "Software Publishers
  (2017 edition)". All 434 codes stored on production have a title; a code in no edition is shown
  alone. The table was put together from the title lists of four public npm data packages
  (`naicsjs` for 2022, `naics` for 2017, `naics-2012`, `naics-2007`; read as data, not installed);
  the 2022 list has the official count of 1,012 and was compared with a second 2022 list (nine
  differences, each settled for the official 2022 wording). census.gov is not reachable from the
  cloud sandbox, so the table was NOT compared with the Census Bureau's own file. **When the 2027
  edition is in use on awards, add a "2027" block and move 2022-only codes down; `NAICS_EDITIONS`
  and `NAICS_CURRENT` in `naics.ts` and the edition list in `verify-contracts.mjs` change with it.**
- **Rules** (`web/src/lib/naics.ts`, pure; tests `scripts/naics.test.ts`): `naicsTitle`,
  `naicsLabel`, `naicsRows`, `naicsStats`, `naicsLog`. Only a six-digit code gets a title. The
  code is the contracting office's code for the work bought, not the recipient's industry and not
  the SEC's SIC code on company pages; the page, methodology `#contract-naics` and the guide say
  so. Nothing is worked out from a code beyond the per-code sums (no flag, ranking of companies
  or link to the `/industries/` pages, which are SIC divisions, a different scheme).
- **Build log** prints `[web] contract industry codes: N awards in the window; with a NAICS code
  C, with a title T; K codes, J with a title, R from an older edition (A awards); awards/value:
  <top five>` for comparison with SQL.
- **Verifier.** `verify-contracts` reads the titles file from disk with its own edition order
  and compares: `naics_title` and `naics_edition` on every CSV row, the code and title in every
  awards-table row and sampled company-page rows, the table of codes recounted from the CSV, its
  sentence, the column header, the "describes the purchase, not the company" wording. The seed
  gained an award with a code in no edition (999999) and one with no code.
- Guides: `federal-contracts-usaspending` has a new section `#naics`, one FAQ, one source, two
  labels and covers `naics.ts`; `how-to-cite-and-reuse` names the new CSV columns;
  `what-is-form-4` re-read, unchanged.
- Not done: a page per code or a filter by code; the product or service code (not stored);
  storing USAspending's own NAICS description (the search answer sometimes carries one; the
  fixed table gives every stored award a title at once and the same wording for the same code).

### World stock markets page (2026-11-19) — Peter's brief, on branch `feat/world-stock-markets`, NOT merged or deployed

- **Page:** `/markets/largest-stock-exchanges/` (`web/src/pages/markets/largest-stock-exchanges.astro`). Peter
  chose a new Markets section with no header link yet; `/markets/` is a static redirect to the page until
  a second markets page exists and it becomes a hub. Linked from the footer ("World markets"), the search
  index, the `pages` sitemap, `llms.txt` (`## Markets`), `/downloads/` and a fourth card on `/rates/`.
- **Data:** `web/src/lib/worldmarkets.ts`, typed in from one World Federation of Exchanges table (USD
  millions, as published; source URL, as-of month and retrieval date beside the figures). Not in the
  database. Totals, the multiple and the gap are derived. Monthly update = replace the figures and `WFE`.
- **Charts:** `rankBarsSvg` in `lib/viz.ts` now takes `RankRow` (optional `flag`, `short`, `cls`,
  `segments`); old callers are unchanged. Flags are vendored SVGs in `web/src/assets/flags/` (flag-icons
  7.6.0, MIT; `es.svg` is a hand-drawn civil flag because the flag-icons file is 81 KB), inlined per build
  with prefixed ids. New tokens `--chart-2-soft` / `--chart-2-soft-on` (both themes) and classes `.v-c1`,
  `.v-c2`, `.v-c2s`, `.v-flag-edge`. `Viz.astro` has a `mid` prop: swap to the narrow build at ≤1023px.
- **CSV:** `world-stock-markets.csv`, a new "markets" group in `lib/downloads.ts` (37 rows: 18 + 2 + 17).
- **Not done:** no `/embed/` pages (embeds exist only for member and stock charts, not standalone ones);
  the Open Graph image is the site default; no guide page; `verify-live` not run (nothing is deployed).
- Verified locally only: `astro check` 0 errors; build passes (its `Astro.request.headers` warnings are on
  every page on `main` too); every figure, table row and CSV row checked against the brief by script;
  both charts viewed at 390, 820 and 1280px in light and dark.
- **Update 2026-11-20:** merged and deployed as PR #50 (`c39c3d2`) at 23:17 UTC on 2026-11-19. It changed
  `downloads.ts` and `downloads/index.astro` without accepting guide `how-to-cite-and-reuse`, so
  `verify-guides` was red on main; the saved-screens change below re-read the guide, added the markets file
  to its list and accepted it.

### Saved screens on the Congress trade screener (2026-11-20, scheduled parity run) — queue item 6, small item (s1)

- **What.** `/congress-trades/` has "Save this screen" under "Download these rows": it keeps the view on
  screen (filters, sort order, rows per page; never the page number, never rows) under a name the visitor
  types, and lists it under "Saved screens" as a link with a Remove button. Opening one is a click on its
  address, the same hash a shared link carries. Hidden without JavaScript, and hidden when the browser
  refuses storage.
- **Where it is kept: one localStorage key, `stm.screens.congress`** (`SAVED_KEY`), a JSON list of
  `{ n, h }`. Nothing is sent to the site, no account is involved, no API or database change. The key is
  removed again when the last screen is removed.
- **The privacy page changed first, in the same pull request** (`BASE_UPDATED` 2026-11-20): "What is stored
  in your browser" now names two things the visitor chooses (the theme, and saved screens with the key and
  the limit, both printed from `lib/savedscreens.ts`), and "Your choices" says clearing site data removes
  saved screens. **The site's localStorage keys are now `theme` and `stm.screens.congress`; a third key
  needs the privacy page changed first.** `verify-screener` fails if any other key appears.
- **Rules** (`web/src/lib/savedscreens.ts`, pure; tests `scripts/savedscreens.test.ts`): at most
  `MAX_SAVED` (20) screens, names up to `NAME_MAX` (60) characters; newest first; a name already in use
  (whatever its capitals) is replaced; a save past the limit is refused with the reason, never swapped for
  an old one; the view the page opens on cannot be saved. **Whatever is read back from storage is
  untrusted:** a name is cleaned (control and direction characters out) and only ever written as a text
  node; an address is taken apart and written again by the screener's own `parseHash` and `toHash`
  (`cleanHash`), so it can hold only the screener's keys and values, never another address. A bad entry is
  dropped without costing the good ones. The list is read again from storage just before a save, and a
  `storage` event refreshes it, so two tabs do not lose each other's screens.
- A saved screen is a set of filters, not a copy of rows: the windows count back from the build day, so it
  shows what matches now. The page (`#saved`), the methodology and the guide say so.
- **A new screener hash key needs nothing here**: saved screens go through `parseHash`/`toHash`. A key
  that is REMOVED or renamed later silently drops out of old saved screens (the rest of the view is kept).
- **Verifier.** `verify-screener` (370 checks on the seed, up from 334): what is stored after a save (name
  as typed, address without the page number, two fields only), that saving sends no request, markup in a
  name shown as text, newest first, opening a saved screen against the CSV oracle, the mark on the screen
  that is open, a fresh load, replace, no name, Escape, Remove, nothing stored after the last removal,
  junk and hostile entries in storage, unreadable storage, the limit, a 60-character name at 390 px,
  storage refused by the browser, and the wording on the privacy page and the screener.
- Guide `how-to-read-a-congressional-trade-report`: a paragraph in `#screener`, a clause in one FAQ, two
  labels, covers `savedscreens.ts`; `ctx.savedScreensMax` is the live value for "20". Methodology
  `#congress-screener` gained two sentences.
- Not done: no sync between devices or with an account (on purpose: it would make a saved screen personal
  data on the server); no export or import of the list (the page address does that for one view); no
  renaming in place (save again under the new name and remove the old one); the insider screener does not
  exist yet and will need its own key.
- **Shipped as PR #51 (`80b7de2`).** Its push deploy (44646708633) was cancelled mid-upload by the closing
  deploy of a manual ingest run, which is by design (`deploy-web` concurrency; that deploy builds `main`).
  That second deploy uploaded version 6edc3505 and then ended red: one second after the upload,
  `wrangler deployments status` still named the previous deployment (7cdf76ee). A deploy started by hand
  (44649109422) was green: version d5bb59cf serves 100% of traffic. **`deploy.yml` now asks for the active
  deployment up to five times, 10 seconds apart**, before failing "Verify the deployed version"; a version
  that never becomes active still fails.

### World stock markets page: China added to the comparison (2026-11-19, evening) — Peter: "Show the U.S., EU, and China"

- The first version (PR #50, `c39c3d2`) was merged and deployed the same day; Peter wants finished work on
  this site merged, deployed and checked live without being asked, even when a brief says "do not deploy".
- The second chart is now three bars: United States, China, European Union (largest first; colour follows
  the market). **China = Shanghai + Shenzhen**, the same figures as the ranking above it (`CHINA_EXCHANGES`
  in `lib/worldmarkets.ts` reuses those objects). The Beijing Stock Exchange is not in the WFE table. Hong
  Kong is not included and the page says so, with the figure it would give. Peter: never take China from a
  different source than the top chart.
- New token `--chart-3` (light `#A8590B`, dark `#C46F22`; validated as a set of three with `--chart-1`
  and `--chart-2`) and class `.v-c3`. Tiles are now four (the U.S. multiple of China joined).
- Chart id is `united-states-eu-china` (was `united-states-vs-european-union`); the h2 anchor `#us-vs-eu`
  is unchanged. CSV section `united_states_vs_european_union` is now `united_states_eu_china` (3 rows).
- Guide `how-to-cite-and-reuse` re-read and accepted (it covers `downloads.ts`; its wording still holds).

### World stock markets page moved to October 2026, with the UK and a Commonwealth bar (2026-11-19, night) — Peter

- Peter asked for the UK on the top chart, a Commonwealth group on the comparison chart, and newer figures.
- **Month:** WFE's December 2026 issue (October column) replaced the November issue. The 81 October rows
  were checked against the table's three regional totals (exact match). **B3 (Brazil) has no October row**,
  so it has no bar; the page says so (`NOT_IN_TABLE`). An exchange missing from a month is taken off, not zeroed.
- **UK (Peter's choice: LSE's own figures):** the London Stock Exchange is not in the WFE table. Its bar is
  "Market Value (£m), UK" from the LSE Main Market factsheet for October 2026 (£3,092,744.89m, 741 companies),
  times the Bank of England spot rate for 30 October 2026 ($1.3396 per £1), about $4.14T, 10th. AIM is not
  added (the factsheet does not split its value by country). Everything is in `LSE` in `lib/worldmarkets.ts`;
  the bar is labelled "(LSE data)" and the caveats say it is a different publisher. The factsheet page is
  script-rendered and the files are .xlsx: read them in Peter's Chrome from
  londonstockexchange.com/en/reports/primary-markets (only the latest month is linked).
- **Commonwealth:** 21 exchanges in member countries with an October figure (`COMMONWEALTH_EXCHANGES`),
  London included, India once. Cyprus and Malta are also in the EU sum; the page says so. Nairobi and
  Dar es Salaam had September rows and have none for October.
- Chart 2 is four bars, largest first: United States, Commonwealth, China, European Union. The Commonwealth
  bar has no flag. Tokens `--chart-4` (light `#A63D7C`, dark `#D0609C`), class `.v-c4`. Chart id
  `united-states-and-blocs`; CSV sections `blocs_compared` and `commonwealth_exchanges_summed`; the CSV
  `source` column is now per row. The answer block no longer claims the U.S. exceeds the rest of the list
  combined (in October the margin is about 0.3%).
- Monthly update: next WFE issue + the same month's LSE factsheet and month-end rate. Check the row sums
  against WFE's regional totals, and re-check which exchanges are missing that month.


## SESSION STATE 2026-11-19 — advertising switched on
- **AdSense approved** (site "Ready", ads.txt "Authorized", 2026-11-17). `AD_SLOTS_ON = true` in `web/src/lib/ads.ts`.
- **Five ad units**, created in AdSense under pub-9671575911691889, ids in `AD_UNITS` (`lib/ads.ts`): `stm_top`
  2036885133, `stm_mid` 8143128488, `stm_low` 5848137635, `stm_article` 9665587007, `stm_multiplex` 9125037663.
  One unit per position so AdSense reports earnings by position.
- **Where they sit:** `BaseLayout` puts `top` (leaderboard, fixed 100px phone / 90px from 768px) above the page
  content and `multiplex` below it on every page that carries the ad script. Page templates add `mid`
  (`<AdSlot />`) and, on profile pages and two rates pages, `low`. Guides and articles get `article`. Never
  inside a table. Space is reserved in `global.css`; an unfilled unit is hidden with its label.
- **No ads on:** noindex pages, `ads={false}` pages (privacy, terms, contact, 404, watchlists), embeds. A template's
  `<AdSlot />` is hidden by `body:not([data-ads])` when the layout left the script off.
- **On-demand pages** (`OdPageView`) now carry ads when they have rows (`ads={hasRows}`).
- **Consent:** `Analytics.astro` grants `ad_storage`, `ad_user_data`, `ad_personalization` outside the EEA, UK and
  Switzerland unless the browser sends Global Privacy Control; inside those countries they stay denied until the
  visitor agrees in Google's consent message ("spotthemoney.com consent", AdSense > Privacy & messaging, published
  2026-11-19, with a "Do not consent" button in every country, logo off). No US state message was created.
- **Auto ads** are a setting in AdSense (Ads > By site > spotthemoney.com), not code. See the project state doc for
  which formats are on.
- `/privacy/` (dated 2026-11-20) and `/about/` say advertising is on. Change them with any change to the above.

### Coverage report: the two filing types that are stored and not shown (2026-11-20, scheduled parity run) — queue item (s2)

- **What.** `/data/coverage.json` has a new top-level key, `storedNotShown`, with `form144` (table
  `form144_notices`) and `schedule13` (table `schedule13_filings`): rows, amendments, distinct issuers,
  rows about tracked companies, first and newest filing date, rows per month filed, rows per kind
  (`144`, `144/A`; `13D`, `13G`). Counts and dates only: no names, amounts or accession numbers. The
  methodology's coverage list (`/methodology/#coverage`) gained two lines, `#coverage-form144` and
  `#coverage-schedule13` (`li[data-stored]`, with `data-rows`, `data-last`, `data-catching-up`). Each says
  the filings are stored and not shown on any page yet, and, while the newest filing on file is more than
  10 days before the build (`CAUGHT_UP_DAYS`), that the load is still working forward to today. A line is
  left out when its table is empty or cannot be read. No new file in the deploy, no migration, no job change.
- **Why.** The two catch-ups (from 2025-10-01, about 3,400 filings a run) could only be followed by SQL.
  Now the coverage file and the build log show how far each has got. **A session without SQL reads
  `storedNotShown.<key>.lastFiled` in the live coverage file to decide whether stage 2 can start.**
- **Code.** `web/src/lib/coverage-stored.ts` (pure: types, `catchingUp`, `form144Sentence`,
  `schedule13Sentence`, `storedProblems`, `storedLog`; tests `scripts/coverage-stored.test.ts`);
  `web/src/lib/coverage.ts` reads each table in its own step, so a missing table leaves the other's
  counts in place, and refuses counts that do not add up; `datafiles.ts` (`top` list and description of
  the coverage file); `methodology.astro`.
- **Build log** prints `[web] stored, not shown: Form 144 N rows (144 n, 144/A n; A amendments, I issuers,
  T for tracked companies), filed D to D, M months, catching up|current; Schedule 13 N rows (13D n, 13G n;
  ...)` for comparison with SQL.
- **Verifier.** `verify-developers` (it already checks the coverage file's top-level layout against the
  developers page) now also checks that months and kinds add up to rows, that the coverage file carries no
  name, payload, accession or SEC-number field for these two, and that each methodology line states the
  file's rows, issuers, amendments and filing dates, says "not shown on any page yet", and carries the
  catching-up sentence exactly when the newest filing is more than 10 days old. The seed holds four
  notices (current) and three statements (40 days old, so catching up).
- **When stage 2 of either source ships** (the filings get a page): reword that source's sentence in
  `coverage-stored.ts` ("not shown on any page yet" becomes false), decide whether the key stays under
  `storedNotShown` (renaming it is a change to a working file's layout: update `top` in `datafiles.ts`),
  and update the verifier's wording check.
- Guides `house-and-senate-disclosure-differences` and `what-disclosure-data-cannot-tell-you` (they cover
  `coverage.ts`) and `how-to-cite-and-reuse` (`datafiles.ts`) were re-read and accepted without a wording
  change: they speak of trades and of the public files, and neither filing type is a trade or is shown.
- The Schedule 13 line says "ownership statements", not "holders of more than 5%": a statement can report
  a holding that has fallen below 5%.
- Earliest Schedule 13 filing date on file is 2025-09-03, before the walk's start of 2025-10-01: the
  date is the submission's own filing date, and a few submissions first appear in a later daily index.

### Form 144 notices, stage 2: "Planned sales" on stock and company pages, behind a date test (2026-11-20, scheduled parity run) — queue item (g2d)

- **What.** Stock pages and company pages of the tracked set get a section "Planned sales: Form 144
  notices" (`web/src/components/PlannedSales.astro`, `section[data-planned-sales]`, anchor
  `#planned-sales`, jump link): a summary sentence (notices and sellers in the last 12 months,
  amendments, how many state a 10b5-1 plan date), one fixed caveat (`NOTICE_CAVEAT`), a link to the
  CSV, and a sortable table of the 25 newest notices (`NOTICE_ROWS`) filed in the last 365 days
  (`NOTICE_WINDOW_DAYS`, back from the build day): filed, seller and relationship as filed, class,
  shares to be sold, stated market value, approximate sale date, plan adoption date, link to the
  notice at the SEC. New download `planned-sales-form144.csv` (kind `notices`, group insiders: every
  notice on record about a company with a page, not only the last 12 months). Methodology
  `#form-144`; guide `what-is-form-4` section `#form-144`, one FAQ, two sources; a clause in
  `how-to-cite-and-reuse`. No migration, no data job change.
- **Shown only when the load is current, and that is one test.** `caughtUp(lastFiled, builtAt)` in
  `web/src/lib/coverage-stored.ts` (newest `filed_at` in the whole table at most `CAUGHT_UP_DAYS` = 10
  days before the build). `loadForm144` (`web/src/lib/form144-build.ts`, called from `flagship.ts` in
  its own try/catch) reads the notices only when it is true; otherwise `model.form144.shown` is false
  and `byCik` is empty, so the sections, the jump links, the CSV file (a file with no rows is not
  built), the methodology paragraph, the guide section and FAQ (`ctx.form144Shown`) all stay out, and
  the methodology's coverage line keeps "stored and not shown on any page yet". When the catch-up
  reaches today everything appears in the same build and the coverage line changes to "Notices about
  companies this site tracks (N notices) are shown on the stock and company pages". **It also
  means the sections disappear again if the daily `sec_form144` job brings nothing new for more
  than 10 days** (stated in the methodology); read the freshness table if that happens.
  On production at the time of the merge the load was at mid-June 2026, so nothing is visible yet.
- **Rules** (`web/src/lib/form144.ts`, pure; tests `scripts/form144.test.ts`): a notice is a plan,
  never added to any buy or sell total, chart, feed, cluster or trade map (nothing but the component
  and the CSV reads `model.form144`). No shares or dollars are added across notices: a 144/A repeats
  the notice it corrects and the form does not say which, so the summary counts notices and sellers
  only (one seller = one filer SEC number, or one name when there is none). A figure of zero or less
  is a blank (`stated`). Text is cleaned (`cleanText`: control and direction characters out, white
  space collapsed) and printed as text. Relationships are the filer's words, repeats dropped. A
  seller's name links to an insider page only when the submission's filer number is the SEC number of
  exactly one person with a static page (`sellerPath`). The broker is in the CSV, not in the table.
- **Build log** prints `[web] planned sales (Form 144): not shown (newest filing on file D; ...)` or
  `... shown; N notices for C companies on the site (A amendments), newest D; W filed in the last 365
  days for K companies; M companies with more than 25; largest stated value V` for comparison with SQL.
- **Verifier:** `node scripts/verify-form144.mjs <base-url> [--sample N]` (no browser; the
  twenty-first). It reads the state from `/data/coverage.json` with its own copy of the 10-day rule.
  Not shown: no file in the catalogue or on disk, no section on sampled pages, no `#form-144` in the
  methodology or the guide. Shown: the CSV is the oracle; for sampled companies (busiest, quietest,
  a spread) the section's counts, row order and every cell on the company page and on its ticker's
  stock page; a company with no notice in the window has no section; wording. `verify-developers`
  accepts either wording of the coverage line according to the same state. To exercise the hidden
  state locally: copy the database, `update form144_notices set filed_at = filed_at - 30`, build.
- **Seed:** 36 more notices: NVIDIA (a seller with a page, an amendment, a plan date, a zero value,
  markup in a name, one older than the window), Palantir (30, so the 25-row cap shows), Lockheed (one
  old notice: in the file, no section), Microsoft (a notice with almost nothing filled in).
- `flagship-core.ts` `Flagship` gained `form144`; `server/od.ts` sets it empty (one line; the
  on-demand pages show no notices).
- `storedNotShown.form144` in the coverage file keeps its key (renaming it would change a working
  file's layout); its description on the developers page says notices are shown once current.
- Not done: no section on insider pages (join `filer_cik` to `people.cik`: about 95% of tracked
  notices match a person); nothing on the on-demand pages (needs the `od_*` functions); no
  per-company file; the past-3-months sales lines are in the CSV as sums only; no search or sitemap
  entry (no new page).

### Schedules 13D and 13G, stage 2: "Large holders" on stock and company pages, behind the same date test (2026-11-20, scheduled parity run) — queue item (g2f)

- **What.** Stock pages and company pages of the tracked set get a section "Large holders: Schedules
  13D and 13G" (`web/src/components/LargeHolders.astro`, `section[data-large-holders]`, anchor
  `#large-holders`, jump link), placed after "Planned sales": a summary sentence (holders with a
  statement on record; how many report 5% or more, less than 5%, no percentage), one fixed caveat
  (`HOLDER_CAVEAT`), a link to the CSV, and a sortable table of at most 25 holders (`HOLDER_ROWS`;
  the busiest company on production has 14): holder as filed ("with 3 other reporting persons"),
  percent of class (marked "below 5%" when under the filing threshold), shares stated, class, event
  date, filed, link to the statement at the SEC. New download `large-holders-13d-13g.csv` (kind
  `holders`, group insiders: EVERY statement on record about a company with a page, with
  `newest_for_holder` and, for a 13D, `purpose_as_filed`). Methodology `#schedule-13`; guide
  `ten-percent-owners-and-joint-filings` section `#large-holders` and one FAQ; a sentence in
  `what-is-form-4` and a clause in `how-to-cite-and-reuse`. No migration, no data job change.
- **Shown only when the load is current: the Form 144 pattern.** `loadSchedule13`
  (`web/src/lib/schedule13-build.ts`, called from `flagship.ts` in its own try/catch) applies
  `caughtUp` (`coverage-stored.ts`) to the newest `filed_at` in `schedule13_filings`. False:
  `model.schedule13.shown` is false and `byCik` is empty, so the sections, jump links, CSV file,
  methodology paragraph, guide section, FAQ and the guide's on-screen label (`ctx.schedule13Shown`)
  all stay out and the methodology's coverage line keeps "stored and not shown on any page yet".
  True: everything appears in that build and the coverage line says the tracked statements are
  shown. The reason is stronger here than for Form 144: with part of the record on file a holder's
  "newest statement" would not be its newest. **The sections disappear again if `sec_schedule13`
  brings nothing new for more than 10 days.** On production at the merge the load was at
  mid-August 2026, so nothing is visible yet.
- **Rules** (`web/src/lib/schedule13.ts`, pure; tests `scripts/schedule13.test.ts`):
  - One row per holder: its NEWEST statement about the company (`holdersOf`). A holder is the
    submission's filer SEC number (`holderKey`; a name, whatever its capitals, when there is no
    number). An amendment does not say what it replaces, so nothing else links statements. Newest =
    filing date, then accession. **Known limit, stated in the methodology:** a filer with
    statements about two classes of one company's shares shows only its newest (the CUSIP is empty
    on two statements in three, so the class cannot be part of the key).
  - A newest statement under 5% (`belowThreshold`; about a third of holders on production, many
    reporting zero) stays listed and is marked. Dropping it would leave the older, larger figure
    standing.
  - `shares` and `percent` are the stored maxima over the reporting persons (stage 1). Nothing is
    added up, across persons or across holders: the summary counts holders only.
  - Order: largest stated percent first, no percent last; then shares, name, accession.
  - No window: every statement on record counts (the record starts with the October 2025 index,
    `RECORD_START_LABEL`). The page says a holder whose last statement is older is not listed and
    that the list is not a full list of shareholders. **If the load's start date is moved back,
    change `RECORD_START_LABEL`.** When the record is a few years old a window will be needed.
  - A holder's name links to a page only when the filer number belongs to exactly one person or
    company with a static page (`holderPath`): an insider who also files a 13G, or one tracked
    company holding another.
  - The 13D purpose text is NOT printed on pages (amendments mostly say "Item 4 is amended as
    follows"); it is in the CSV, cut at `PURPOSE_MAX` (1,000). Nothing is derived from it, and no
    wording calls a holder an activist or a statement a purchase or sale (the verifier checks).
- **Build log** prints `[web] large holders (Schedules 13D and 13G): not shown (newest filing on
  file D; ...)` or `... shown; N statements for C companies on the site (A amendments), newest D;
  H holders by newest statement, B of them under 5%, K on Schedule 13D; most holders for one
  company M; X companies with more than 25; largest stated holding S shares` for comparison with SQL.
- **Verifier:** `node scripts/verify-schedule13.mjs <base-url> [--sample N]` (no browser; the
  twenty-second). It reads the state from `/data/coverage.json` with its own copy of the 10-day
  rule. Not shown: no file in the catalogue or on disk, no section on sampled pages, no
  `#schedule-13` in the methodology, no `#large-holders` in the guide. Shown: the CSV (all
  statements) is the oracle; the script works out each holder's newest statement itself, checks the
  file's `newest_for_holder` column against that, and for sampled companies (busiest, quietest, one
  with a holder under 5%, one with several statements by a holder, one over the cap) compares the
  section's counts, row order and every cell on the company page and its ticker's stock page.
  `verify-developers` accepts either wording of the coverage line for both sources by the same
  state. Hidden state locally: copy the database, `update schedule13_filings set filed_at =
  filed_at - 30`, build.
- **Seed:** 40 more statements: NVIDIA (seven holders: three statements by one filer, an exit to
  zero, a group on 13D with a purpose, Microsoft as a holder, an insider as a holder, a name with
  markup and no filer number or percent, two statements on one day, fractional shares), Palantir
  (28 holders, so the cap shows), Lockheed (one holder under 5%). The seed's Schedule 13 rows now
  read as current.
- `flagship-core.ts` `Flagship` gained `schedule13`; `server/od.ts` sets it empty (one line).
  `downloads/index.astro` lists column dictionaries for the `notices` and `holders` kinds.
  `storedNotShown.schedule13` keeps its key in the coverage file.
- Not done: nothing on insider pages or on the on-demand pages; no view from the holder's side
  ("what this fund reports holding"); no history of a holder's statements on the page (the CSV has
  it); the 13D purpose on pages; a per-company file.
- **Found on the first production build of this change, fixed the same hour (follow-up PR):** the
  coverage report read each stored table's totals, months and kinds as three queries. While a data
  job was loading the table the three disagreed, the sums check threw ("the months add up to 33485,
  not 33480"), and that source dropped out of `/data/coverage.json` and the methodology for that
  build. `coverage.ts` now reads each table in ONE statement (one snapshot). **Any count that is
  checked against another count of the same table must come from one statement.**

### Large holders are live; what was put in place the day they switched on (2026-11-20, scheduled parity run) — queue item (h1)

- **Switched on by the build of 16:28 UTC on 2026-11-20** (closing deploy of ingest run 44770857001,
  version 5e5afae1). `sec_schedule13` run 1114 ended `success` through index day 2026-11-19: the
  catch-up from 2025-10-01 is over (40,363 statements, 6,305 issuers). Build log and SQL agree on
  all ten figures: 6,491 statements for 930 companies on the site (4,195 amendments), newest
  2026-11-19; 4,238 holders by newest statement, 1,704 under 5%, 280 on Schedule 13D; most for one
  company 14; none over the 25-row cap; largest stated holding 6,418,547,515 shares. The coverage
  line reads `current`. One file more in the deploy (`large-holders-13d-13g.csv`): 38,270 read.
  Form 144 was at 2026-08-17 that day and is still hidden.
- **Freshness.** `scripts/freshness-check.mjs`: `sec_schedule13` now has `dataDays: 6` on
  `max(filed_at)`. The sections hide themselves at 10 days (`CAUGHT_UP_DAYS`), so a stalled job
  turns the daily ingest red (STALE) four days before that. **Do the same for `sec_form144` on the
  day its sections switch on** (its entry still has no data date).
- **`deploy.yml` has a new step, "Check planned sales and large holders against their files
  (warning only)"**, after the build check: `verify-form144` and `verify-schedule13` against the
  build served on the runner (`--sample 12`). It is the only check of these sections on production
  data (scripts cannot read the public site reliably). It never fails a deploy: a mismatch prints
  the verifier's output and an Actions warning `verify-<name>`. **After a deploy, read that step's
  two lines** (`verify-schedule13: statements are shown; N checks pass ...`).
- **CUSIP fault found, half fixed.** `issuer_cusip` is filled on every statement filed up to
  February 2026, on 613 of 3,375 in March and on none since: statements filed from March 2026 name
  the element `issuerCusipNumber`, and the parser read only `issuerCusip` (the names came from two
  filings of late 2025). `parseSchedule13Xml` now reads either (test in
  `sec_schedule13.test.ts`). **`PARSER_VERSION` was NOT raised**: a bump restarts the walk from
  2025-10-01 and re-reads all 40,000 statements (about five 40-minute runs), and the new name is
  known only from `stats.sample_tags_*`, not from a filing seen whole. Plan: read `with_cusip` in
  the stats of the next daily run that stores new statements; if it equals or is close to
  `stored`, raise `PARSER_VERSION` to 2 in its own pull request and dispatch runs until the walk
  is back at today (the sections stay on meanwhile: the newest filing date does not move back).
  Until then about 26,700 statements have an empty `cusip` in the CSV. Nothing on a page uses it.
  Once CUSIPs are complete, the share class can become part of the holder match (the known limit
  in the methodology: a filer with statements about two classes shows its newest only).
- **The new deploy step found something on its first run (deploy 44775263090): 26 findings on
  `/stocks/sats/` and `/stocks/pru/`.** The pages were right; the verifier was not. It took "the
  stock page of a company's main ticker" to be that company's page, but in the data several
  companies can carry one `primary_ticker` (see the next bullet), and a stock page shows the
  company that owns the security. Fixed the same hour: both sections now carry
  `data-cik="<10 digits>"` (`LargeHolders.astro`, `PlannedSales.astro`), and
  `verify-schedule13` / `verify-form144` compare a stock page's section with the file's rows for
  the company the section names. A stock page with no section whose ticker is the main ticker of
  several companies is left out. Each verifier's last line counts both cases. The seed has such a
  company (SEED SPONSOR CREDIT FUND, main ticker NVDA, no security); the old verifier fails on it.
- **DATA FAULT, pre-existing, NOT fixed: a security is matched by ticker alone, so one company's
  Form 4 rows can sit on another company's stock page.** On production 13 tickers are the
  `primary_ticker` of two or three companies with a page (29 companies; 16 of them own no
  security). Mostly a fund or spin-off whose insider filings name the sponsor's symbol (PGIM
  funds on PRU, Blackstone and Franklin funds on BX and BEN, a KKR fund on GE, Augusta SpinCo on
  BDX, Arbutus on ROIV, Strive on SATS, Supernus, Inc. beside Supernus Pharmaceuticals). **Two are
  the wrong way round: the KKR security belongs to "KKR Real Estate Select Trust Inc." (not KKR &
  Co. Inc.) and the IVZ security to "Invesco Real Estate Income Trust Inc." (not Invesco Ltd.)**, so
  `/stocks/kkr/` and `/stocks/ivz/` name the wrong company in their header, industry line, large
  holders and (when shown) planned sales, and mix both companies' insider rows. Query to list
  them: companies with a slug whose `upper(primary_ticker)` is shared, against
  `site_securities.company_id`. The fix belongs to the Form 4 write path (`storeForm4Filing` in
  `sec_form4.ts`, the market-wide thread's file): a security should belong to an issuer CIK, and
  the owner of a symbol should come from the SEC's own ticker list (`company_tickers.json`), not
  from whichever filing named it first. Not started; recorded in the project state doc.

### Planned sales are live; a stated value that cannot be right is held back (2026-11-20, scheduled parity run) — queue item (h1) for Form 144

- **Switched on by the build of 18:27 UTC on 2026-11-20** (closing deploy of the scheduled ingest run
  44786385013, version 9a6514ac). `sec_form144` run 1132 ended `partial` on its budget through index
  day 2026-11-16, newest notice 2026-11-17: within the 10 days, so the "Planned sales" sections, the
  CSV file, the methodology paragraph and the guide section all appeared in that build. Build log and
  SQL agree on all eight figures: 14,261 notices for 801 companies on the site (114 amendments),
  newest 2026-11-17; 12,654 filed in the last 365 days for 792 companies; 147 companies with more
  than 25. The deploy step printed `verify-form144: notices are shown; 3734 checks pass on 31 pages`.
  Wrangler read 38,279 files (one more file: `planned-sales-form144.csv`).
- **Found on that build: two notices state a market value that is a typing mistake, and the pages
  printed it.** Synchrony Financial, accession 0001974078-26-000283: 4,000 shares, $25,240,000,000
  (it should be about $252,400). Gartner, 0001398344-26-013885: 860 shares, $11,724,238,884. The
  check before stage 2 was made when the load had reached June and the largest value was a real
  $3.6B. Nothing was added up from them (the summary counts notices and sellers), but the cells and
  the sort order showed them.
- **Rule** (`valueOutOfRange`, `shownValue`, `heldNote`, `VALUE_MAX_PER_SHARE` = 1,000,000 in
  `web/src/lib/form144.ts`; tests in `scripts/form144.test.ts`): a stated market value of more than
  $1,000,000 a share is not shown on a page. The cell reads "not shown" (a link to methodology
  `#form-144`, `td[data-ps-value-held]`, empty sort value), and a sentence under the table
  (`p[data-ps-held-note][data-held]`) says how many values are held back and why. The CSV keeps
  `stated_market_value` as filed and has a new column after it, `stated_value_out_of_range`
  (true or false on every row). The database is unchanged.
- **Why only that one test.** Tried on production first: a comparison with the median of the
  company's other notices flags real rows (Netflix and Booking around their share splits, warrants,
  preferred and depositary shares); an implied company value above $6 trillion (the market-cap
  rule's ceiling) caught the same two rows and no others, and would lean on the form's
  "shares outstanding" box, which is itself mistyped (Expedia: 1,775). One notice that is probably
  wrong stays as filed: Motorola Solutions, 0001950047-26-007837, 1,757 shares for $36.0M
  ($20,513 a share). Values that look too LOW (about 25 rows, for example $30 for 3,000 shares) are
  left as filed: they overstate nothing.
- **Build log** line now ends `largest stated value V; N stated values not shown (over 1000000
  dollars a share)`; V leaves the held-back values out.
- **Verifier.** `verify-form144` has its own copy of the rule: the CSV column against it on every
  row; every company with an out-of-range value in its table is read whatever the sample; the cell
  says "not shown" with the link, the figure appears nowhere in the row, the note under the table
  states the count; the methodology states the rule. The seed has two such notices (NVIDIA,
  Palantir) and one at $760,000 a share that stays shown.
- **Freshness.** `scripts/freshness-check.mjs`: `sec_form144` now has `dataDays: 6` on
  `max(filed_at)`, as `sec_schedule13` has. The sections hide at 10 days, so a stalled job turns the
  daily ingest red four days before that.
- Guide `what-is-form-4` (`#form-144`: one sentence; the limit comes from
  `ctx.form144ValueMaxPerShare`) and methodology `#form-144` say what is held back and where the
  filed figure is. `how-to-cite-and-reuse` re-read, unchanged.
- **CUSIP (h1a): no proof yet.** No Schedule 13 statement has been stored since the reader learnt
  the second element name (run 1125 at 17:46 UTC found nothing new), so `with_cusip` could not be
  read. `PARSER_VERSION` stays at 1.
- Not done: nothing changes a notice's figures in the database; no check of the share count, the
  shares outstanding or the past-3-months proceeds; notices on insider pages (h2).

### Which company a ticker belongs to (2026-11-22, scheduled parity run) — queue item (h0), part (a)

- **Fault (found 2026-11-20).** A security is found by ticker alone (`unique (ticker, type)`), and
  the tracked Form 4 write path (`storeForm4Filing` in `sec_form4.ts`) does two things on every
  filing it stores: `on conflict (ticker, type) do update set company_id`, and
  `primary_ticker = excluded.primary_ticker`. A filing with no usable trading symbol ("NONE",
  "N/A") falls back to the ticker the filing was fetched for, and `sec_form4_index` passes a
  tracked company's `primary_ticker` back in. So a fund or spin-off was given its sponsor's ticker,
  its insiders' rows were stored on the sponsor's security, and the security itself went to the
  company of the last filing stored. On production: 13 tickers were the main ticker of two or
  three companies with a page; the KKR security belonged to "KKR Real Estate Select Trust Inc."
  and IVZ to "Invesco Real Estate Income Trust Inc."; 392 Form 4 rows on 14 issuer and ticker
  pairs sat on a ticker another company owns (SQL, 2026-11-22).
- **The write path was NOT changed** (it belongs to the market-wide thread, stage 3c). Everything
  here repairs after it, so it must keep running until that path stops doing the two things above.
- **Migration 0031.** `sec_tickers(ticker, cik, title, rank, origin, checked_at)`: the SEC's list
  of which filer each ticker belongs to. `ticker_owner_changes`: every change the repair makes,
  with the old value (the way back by hand; closed to the API roles and to `site_build`).
  `repair_ticker_owners()` returns jsonb counts and does two things, for what the static site
  shows only: (1) an ACTIVE equity security whose ticker the SEC lists under another TRACKED
  company is pointed at that company; (2) a tracked company loses a `primary_ticker` that is
  another company's active security, unless the SEC lists the ticker under this very company.
  Each step refuses to change more than 40 rows at once (`skipped` in the answer). It changes no
  filing and no transaction. The migration seeds KKR and IVZ (`origin = 'seed'`) and calls the
  function, so the first build after it is right. Next free migration number: 0032.
- **Source `sec_company_tickers`** (`ingest/src/sources/sec_company_tickers.ts`; tests beside it):
  one request for `www.sec.gov/files/company_tickers.json` (the shape the daily `sec_form4` job
  has always read), fewer than 5,000 usable rows = `failed` with the stored list untouched, the
  list replaced in one transaction, then the repair. A refused repair step ends the run `failed`
  with the list stored. Daily, first in the `company-facts` group of `ingest.yml` (both matrix
  lists); in `scripts/freshness-check.mjs` by run. Fake: `scripts/fake-sec-tickers.mjs` through
  `SEC_EDGAR_BASE` (tests only; modes ok, short, noshape, down; `SEC_TICKERS_MIN_ROWS`).
- **The runner calls `repair_ticker_owners()` after EVERY run** (`ingest/src/index.ts`, after the
  publish step; never fails the run; prints a line only when it changed something). That is what
  undoes a re-point made by `sec_form4` or `sec_form4_index` minutes earlier. **If the job log of
  a daily run shows "✓ ticker owners: N securities moved ..." every day for the same tickers, that
  is the write path flapping, not a fault of the repair.**
- **Build rule** (`web/src/lib/issuer.ts`, pure; tests `scripts/issuer.test.ts`; wired in
  `flagship.ts`): a Form 4 row whose filing's company (`filings.filer_company_id`, the issuer) is
  not the company that owns the row's security comes off that security at build time
  (`security_id` treated as null). It stays on the filer's page and is listed on the ISSUER's
  company page, shown as "stock (no ticker)". It is in no ticker's totals, table, CSV, trade map
  or feed item for that ticker. Congressional rows are never touched. The database rows are
  unchanged. `server/od.ts` and `market-model.ts` (the on-demand pages) do not apply the rule.
- **Build log** prints `[web] ticker owners: N Form 4 rows in F filings name an issuer other than
  the company that owns the ticker; ticker (owner) rows from issuers: PRU (PRUDENTIAL FINANCIAL
  INC) 4 from 2, ...; no ticker is the main ticker of more than one company`. SQL for the same:
  `transactions t join site_filings f join site_securities s` where `f.source = 'sec_form4'`,
  `f.filed_at >= '2025-10-01'`, the publishing bar, and `f.filer_company_id <> s.company_id`.
- **Verifier.** `verify-industries` (it reads `companies.csv`): no ticker is the main ticker of
  two companies, no security is listed under two, no company's main ticker is another company's
  security, and sampled stock pages (KKR, IVZ and the seed's SWAP always) name in their "Company"
  line the company that owns the ticker in `companies.csv`. On production before this change the
  first check would have failed for 13 tickers.
- **Seed:** SEC list rows for the seed's companies; SWAP (security with a trust, listed under the
  parent, both carrying the ticker); the SEED SPONSOR CREDIT FUND now has an insider with a row
  stored on NVDA. The seed ends with `select repair_ticker_owners();`, so that fund no longer
  shares NVIDIA's main ticker (the shared-ticker branch of `verify-form144` and
  `verify-schedule13` is no longer exercised locally; it stays as a guard).
- Methodology `#ticker-owners`; guide `what-is-form-4` gained a paragraph and covers `issuer.ts`.
- **Not done (part b and beyond):** the write path itself (stage 3c: a filing whose issuer is not
  the security's company should not attach to it, and a missing symbol should not fall back to
  the fetched ticker); inactive (market-only) securities and untracked companies, which the
  on-demand pages read; giving a fund's rows a label better than "stock (no ticker)"; setting a
  cleared company's main ticker to the one the SEC lists for it (Strive is ASST, Arbutus ABUS).
- **Unattended-run note:** the database tool asked for a person's confirmation on a rolled-back
  dry run of this migration (it holds DDL) and nobody was there, so the tool was not used again
  in that run. The migration was tested on the local copy and shipped through `deploy.yml`.
  Production figures in the change note come from read-only queries made before that point and
  from the build log.

### Ticker owners, same day: the first live list, and an earlier registrant's rows (2026-11-22)

- **First live run of `sec_company_tickers`** (ingest run 45023651684): 10,399 tickers for 7,992
  filers; 1,029 of 1,228 active equities are on the list. The repair moved 8 securities to the
  company the SEC lists (BABA, GOOG, GOOGN, IP, SATS, SONY, STRC, SUPN) and cleared 2 main
  tickers (SATS, SUPN). Six of the eight were securities with no company or a stale one. Two were
  tickers that moved between SEC registrants, and they are two different cases:
  - **SATS changed hands.** The SEC lists it under Strive, Inc. (its filings stated ASST before);
    EchoStar's securities include an ECHO. EchoStar's rows that state SATS are not Strive's.
  - **SUPN moved to a new registrant of the same stock.** The SEC lists it under filer 1625297
    ("Supernus, Inc.", earlier filings state INDV); the 345 rows of the earlier registrant,
    SUPERNUS PHARMACEUTICALS, INC., state SUPN and came off `/stocks/supn/` under the first rule.
- **Rule as it stands** (`foreignIssuerRows` in `web/src/lib/issuer.ts`): a Form 4 row whose
  filing's company is not the ticker's company comes off the ticker, EXCEPT when the filing
  itself states that ticker as its issuer's trading symbol (`filings.payload.issuer.ticker`,
  read as `issuer_symbol`; `statedSymbols`, `statesTicker`) AND the issuer has no ticker of its
  own in the SEC's list (`sec_tickers`, read at build time in its own try/catch). Such a row is
  an earlier registrant's and stays on the stock page (it is not put on the issuer's company
  page as well: company pages list rows through the security). An issuer that IS listed under
  another ticker loses the rows (the symbol changed hands). With no list on file nothing is
  kept. A filing with no symbol on record is left alone.
- **Build log** now reads `[web] ticker owners: N Form 4 rows in F filings are off the ticker
  they were stored under (the issuer is another company); ticker (owner) rows from issuers: ...;
  of them C state the ticker but their issuer has a ticker of its own: ...; K rows of an earlier
  registrant stay on the ticker their filing states: ...; no ticker is the main ticker of more
  than one company`. **Read the "stay" list after a deploy: a fund or trust appearing there
  (KKR, IVZ, PRU ...) means a filer typed its sponsor's symbol, and the rule needs a look.**
- **Known gaps.** A company that lost a main ticker keeps none, although the SEC may list
  another for it (EchoStar is ECHO, Strive was ASST, Arbutus ABUS): setting it, and activating
  that security, changes which stock pages exist and belongs with the write-path work. A
  company's own rows stored under its old symbol stay on its current ticker (same company).
  The on-demand pages apply none of this.

### SEC company financials, stage 1: stored, not shown (2026-11-22, interactive session) — PR #67

Peter asked what the site lacks to be "akin to a Bloomberg terminal" and agreed that fundamentals from
SEC filings go first. The plan, the rules and the later stages are in the Project doc
`claude/parity-queue-additions.md` (item A1). No page, file or feed reads the new tables yet.

- **Migration 0032**: `company_financials` (cik 10 digits, concept, tag as filed with its taxonomy,
  unit, period_start NULL for a balance-sheet date, period_end, value, form, fy, fp, filed, accession)
  and `company_financials_checked` (cik, checked_at, status ok / not_found / no_facts, rows,
  newest_filed). Row-level security on, no policy, no API grants; `site_build` may read. Next free
  migration number: 0033.
- **Source `sec_company_financials`** (`ingest/src/sources/sec_company_financials.ts`; reader
  `ingest/src/lib/companyfacts.ts`; concepts, tag order, forms and floor in
  `shared/src/fundamentals.ts`): one request per TRACKED company to
  `data.sec.gov/api/xbrl/companyfacts/CIK<10 digits>.json`. Eleven concepts (revenue, net_income,
  eps_diluted, operating_cash_flow, capex, assets, liabilities, liabilities_and_equity, equity, cash,
  long_term_debt), forms 10-K, 10-Q, 20-F, 40-F and amendments, periods ending 2023-01-01 or later.
  For each concept, unit and period the first tag of the list with a fact wins, and among its facts
  the newest filing. **`fy` and `fp` in the SEC's answer describe the filing, not the period**: a
  period is its start and end dates. A company's rows are replaced in one transaction each time it
  is read. Never-asked companies first, then at most 150 a run last read over 7 days ago. 40-minute
  budget (`partial`), 5 failures in a row (`failed`), shape guard (nothing written or marked until one
  answer has the layout). Its own matrix group `financials` in `ingest.yml`; listed in
  `scripts/freshness-check.mjs` by run. Test fake: `scripts/fake-sec-companyfacts.mjs` through
  `SEC_DATA_BASE` (tests only).
- **The layout was measured before the build** in Peter's Chrome (a script run in a tab on
  data.sec.gov over 72 tracked companies): data.sec.gov is not reachable from the cloud sandbox.
- **First live run (ingest run 45040035039, 15:45 UTC): the shape is proven.** `success` in 5.5
  minutes: 998 asked, 938 with figures, 18 with none, 20 unknown to the SEC (404), 22 answers without
  a us-gaap or ifrs-full block, 0 failures; 154,644 rows, 46.5 MB (database 1,104 MB). Companies with
  a figure for a period ending since 2025-10-01: revenue 876, net income 914, diluted EPS 869,
  operating cash flow 913, assets 914, equity 908, cash 907, liabilities and equity 912, total
  liabilities 725, capital expenditure 778, long-term debt 709. Units: USD 928 companies, then JPY 8,
  CNY 7, EUR 4, TWD 2, RUB 1. Apple's three newest revenue rows equal the figures read from the SEC
  in the browser (fiscal 2026 $478,834M, accession 0000320193-26-000026).
- **Known, small:** the 22 answers with no financial taxonomy (funds and trusts, by the look of it)
  are counted `odd_answers`, not marked, and so are asked again every run; they should be stored as
  `no_facts` once the shape is proven. The run reports `remaining` 22 until then.
- **For stage 2 (showing them):** a "Financials, as filed" section inline on stock and company pages
  (no new page per company); quarters and fiscal years are told apart by the length of the period; a
  fourth quarter and a cash-flow quarter exist only as differences of filed figures; show the unit;
  check for typing mistakes in filings before anything is shown.

### Financials, as filed: shown on stock and company pages (2026-11-22, scheduled parity run) — queue item A1, stage 2

- **What.** Stock pages and company pages of the tracked set have a section "Financials, as filed"
  (`web/src/components/Financials.astro`, `section[data-financials]`, anchor `#financials`, jump
  link), placed after "Large holders": a summary sentence (currency, how many fiscal years and
  quarters, newest report), one fixed caveat (`FIN_CAVEAT`), a link to the CSV, and two tables,
  "Fiscal years" (the 3 newest, `YEARS_SHOWN`) and "Quarters" (the 4 newest, `QUARTERS_SHOWN`).
  Lines: revenue, net income, diluted earnings per share, cash and equivalents, total assets, total
  liabilities, shareholders' equity; the fiscal-year table adds cash from operations and capital
  expenditure. The last line of each table links the reports a column's figures came from. New
  download `company-financials.csv` (kind `financials`: one row per company and period, EVERY
  fiscal year and quarter on file, columns `not_shown`, `on_page`, `reports`). Methodology
  `#financials`; guide `what-is-form-4` section `#financials`, one FAQ, one source; a clause in
  `how-to-cite-and-reuse`. No migration. One file more in the deploy.
- **Rules** (`web/src/lib/financials.ts`, pure; tests `scripts/financials.test.ts`; loader and
  per-company memo in `financials-build.ts`, called from `flagship.ts` in its own try/catch, so a
  missing table leaves the section, file, methodology paragraph and guide section out):
  - A period is told by its length: 80 to 100 days a quarter, 350 to 380 days a fiscal year
    (measured on production: quarters 82 to 97, years 363 to 370). Half-year and nine-month rows
    (a 10-Q's year-to-date columns) are never read by the build.
  - **Nothing is worked out from two filed figures.** A fourth fiscal quarter is not filed on its
    own, so it has no column; cash from operations and capital expenditure are in the fiscal-year
    table only (a 10-Q gives them year to date). The caveat says both.
  - The company's currency is the unit of its newest filed figure that is not per share
    (`companyUnit`); rows in a second currency are left out (13 companies on production filed
    revenue in two). Amounts are printed in that currency, never converted (`finMoney`:
    "$478.83B", "CNY 12.30B", a real minus sign).
  - Two periods of a kind ending close together (under 300 days for years, 60 for quarters): the
    later is kept.
  - **Three checks hold a figure back ("not shown", linked to the methodology; the CSV keeps the
    figure and names the check in `not_shown`):** `implied_shares` (net income ÷ EPS under
    `MIN_IMPLIED_SHARES` = 100,000, or |EPS| above that when there is no net income: Halliburton's
    2023 quarters are stored as 790,000 a share, QVC as millions); `balance` (total assets differ
    from "liabilities and equity" on the same date by more than 0.5%: 19 dates on production, for
    example General Dynamics' quarter ends carry the year-end assets); `cash_over_assets`.
    `liabilities_and_equity` is read for the check and is in the CSV, not on pages.
  - A figure filed under another tag than the same line in the table's newest column carries a
    small "a" and a note (`markTagChanges`).
  - **Long-term debt is stored and NOT shown** (not read by the build, not in the CSV): the stored
    tag is not always the total (Domino's 10-K: $14.6M under `LongTermDebt` against $4.9B under
    `LongTermDebtNoncurrent` in its 10-Qs; Synopsys, Gallagher the same way). A comparison with a
    company's own median was tried on production and rejected as a general rule: it flags real
    things (new companies, a quarter near zero).
  - No ratio that needs a price, no score, ranking or forecast; the verifier fails advice wording.
- **Build log** prints `[web] financials (SEC XBRL): N rows read for C companies, newest filing D;
  W companies with a table (U not in dollars); Y fiscal years and Q quarters on file; on pages: H
  figures not shown (balance n, cash_over_assets n, implied_shares n), T filed under a changed
  tag; O rows in a second currency left out`. SQL for the first number: rows of
  `company_financials` whose concept is not `long_term_debt` and whose period is a date, 80 to 100
  or 350 to 380 days, for CIKs of `site_companies`.
- **Verifier:** `node scripts/verify-financials.mjs <base-url> [--sample N]` (no browser; the
  twenty-third). Oracle: the CSV. Its own copy of the period lengths, the three checks, the column
  counts and the printing of an amount; every company with a held figure on its page is read
  whatever the sample. `deploy.yml`'s warning-only step now runs it on the production build too:
  **read its line in the deploy log** (`verify-financials: N checks pass ...`).
- **Ingest fix in the same change** (`sec_company_financials.ts`, `lib/companyfacts.ts`): figures
  already in the table count as proof of the layout, and an answer that has a `facts` object with
  no us-gaap or ifrs-full block, for a company with nothing on file, is stored as `no_facts`
  (`stats.no_taxonomy`). Before this, a daily run whose queue held only those 22 companies would
  have ended `failed` ("none of the answers had the companyfacts layout"). A company that HAS
  figures is never emptied by such an answer.
- `flagship-core.ts` `Flagship` gained `financials`; `server/od.ts` sets it empty (one line).
- The seed holds figures for six companies: NVIDIA (four years, five quarters, a changed tag, a
  dash, a loss, an EPS scale mistake), Microsoft (reports in CNY there, with dollar rows left out),
  Palantir (assets that do not balance, cash above assets), Lockheed (dates only: no section),
  Apple (one quarter), the SWAP trust.
- Not done: nothing on the on-demand pages or insider pages; no fundamentals screener (A1 stage
  3); no ratios; no chart; long-term debt; a fourth quarter or cash-flow quarter by difference.
- **First production build (PR #69, deploy 45044960062, 16:39 UTC on 2026-11-22): build log equal
  to SQL.** `112788 rows read for 938 companies, newest filing 2026-11-20; 938 companies with a
  table (22 not in dollars); 2911 fiscal years and 10402 quarters on file; on pages: 21 figures not
  shown (balance 5, cash_over_assets 2, implied_shares 14), 225 filed under a changed tag; 325 rows
  in a second currency left out`. Wrangler read 38,284 files (one more). The deploy step's
  `verify-financials` printed 24 failures of 98,663 checks, all one fault of the verifier itself
  (it read two dashes side by side as a "long-term debt line"); fixed in the follow-up.
- **Follow-up the same hour, after reading the production figures:** (1) the earnings-per-share
  check is not always a mistake: a few very small companies (after reverse splits) really have
  fewer than 100,000 shares, so the note, the methodology, the guide and the CSV dictionary say
  "usually a mistake ... now and then real"; such a figure is still held back and is in the CSV.
  (2) With no net income filed for the period, EPS beyond `MAX_EPS_WITHOUT_INCOME` (10,000) either
  way is held back (HMH Holding: 30,560 a share with no net income row; the old limit there was
  100,000). **Lesson kept from Form 144: read the outlier query again on the first production
  build of a section, not only before building it.**

### Notices and ownership statements from the filer's side (2026-11-22, interactive session) — queue items (h2) and (h3)

- **What.** Two sections that show the filings already on company pages from the other side.
  - **Insider pages:** "Planned sales: Form 144 notices this filer submitted"
    (`web/src/components/FiledNotices.astro`, `section[data-filed-notices]`, `#filed-notices`):
    the notices submitted under the person's SEC number in the last 365 days about companies with
    a page here, newest first, 25 rows: filed, company (linked), class, shares, stated market
    value (the over-$1,000,000-a-share rule applies), sale date, plan date, the notice. The seller
    a notice names is printed in small type only when it is not the person (a trust, a family
    entity).
  - **Insider and company pages:** "Large holdings this filer reports: Schedules 13D and 13G"
    (`ReportedHoldings.astro`, `section[data-reported-holdings]`, `#reported-holdings`): the
    filer's newest statement about each OTHER company with a page here, largest stated percent
    first, 25 rows. On company pages it sits before "Financials" (NVIDIA about CoreWeave).
  - Jump links on both page types. No new file, no migration, no data job change, no CSV change.
- **Rules.** Nothing new is read from the database: the sections index what the company-side
  sections hold (`model.form144.byCik`, `model.schedule13.byCik`) by the submission's filer
  number (`noticesFiledBy` in `form144-build.ts`, `statementsFiledBy` in `schedule13-build.ts`,
  memoised), so they exist only while those loads are current (the 10-day test) and only for
  companies this site tracks. About 8% of the notices people here file, and three quarters of
  their Schedule 13 statements, are about companies outside the tracked set and are NOT listed:
  the sections, the methodology and the guides say "companies this site tracks", and the holdings
  caveat says it is not a list of everything the filer owns. `holdingsOf` (in `schedule13.ts`)
  groups by issuer; a statement a company files about itself is left out. Counts only in the
  summaries (`filerSentence`, `holdingsSentence`); nothing is added up.
- **Build log** prints two more lines: `[web] planned sales by filer: N notices in the last 365
  days on P insider pages; most on one page M; K pages with more than 25` and `[web] large
  holdings by filer: N filer and company pairs on P insider pages and C company pages; most on
  one page M`. SQL: `form144_notices n join site_people p on lpad(p.cik,10,'0') = n.filer_cik`
  (people with a slug), issuers among `site_companies` with a slug, `filed_at >= current_date -
  365`; and the same join for `schedule13_filings`, distinct `(filer_cik, issuer_cik)`, plus
  filers that are companies with a slug.
- **Verifier:** `node scripts/verify-filers.mjs <base-url> [--sample N]` (no browser; the
  twenty-fourth). Oracles: the two existing CSV files, grouped by `seller_sec_number` and
  `holder_sec_number` with the script's own copy of the window, the cap and the order. It finds a
  filer's page through the link the company page gives its seller or holder. `deploy.yml`'s
  warning-only step runs it on the production build: read its line (`verify-filers: N checks
  pass; planned sales on ... insider pages ...`). An empty `data-v` is written with no value by
  the page compiler: read it as "" in a verifier.
- Guides `what-is-form-4` (`#form-144`) and `ten-percent-owners-and-joint-filings`
  (`#large-holders`) each gained a paragraph; methodology `#form-144` and `#schedule-13` each two
  sentences.
- Not done: notices and statements about companies outside the tracked set; the same sections on
  the on-demand pages; a page for a holder that is neither an insider nor a tracked company
  (most 13G filers are funds with no page here).

### Company financials screener (2026-11-22, scheduled parity run) — queue item A1, stage 3

- **What.** New page `/company-financials/` (`web/src/pages/company-financials.astro`): one row per
  tracked company with a fiscal year or a quarter on file, showing its NEWEST fiscal year (the
  view the page opens on) or its NEWEST quarter filed on its own: revenue, net income, diluted
  earnings per share, total assets, shareholders' equity, the last day of the period, the industry
  division and a link to the newest report used (its form; the filing date is in the link's title and in the download). A search box (company or ticker) and seven
  filters: period, industry division, reporting currency, revenue at least, revenue at most, net
  income above or below zero, total assets at least. Seven sortable columns, pages of 25, 50 or
  100 (opens on 50, by revenue, largest first), a count line, Reset, "Download these rows (CSV)".
  The view is in the URL hash (`#division=manufacturing&rmin=1000000000&ni=pos`); a hash without
  one of the screener's keys is a jump link. In the `pages` sitemap, the search index, `llms.txt`
  and the data catalogue. Links in: `/industries/` and every division page
  (`p[data-finscreen-link][data-n]`, the number is what the screener opens on), `/companies/`, and
  one sentence in the "Financials, as filed" section of every stock and company page. Two new
  files in the deploy. No migration, no data job change, nothing stored in the browser (so the
  privacy page is unchanged): saved screens were left out on purpose.
- **How it is built.** `siteFinScreen(model)` in `web/src/lib/finscreen-build.ts` (memoised) takes
  `financialsOf` for every company with a page, keeps `years[0]` and `quarters[0]`, packs them
  (`packFinScreen`) and reads them back through the packed form, so the page prints exactly what
  `/data/financials-screener.json` holds (`pages/data/financials-screener.json.ts`). The page
  prints the first 50 rows itself; `web/src/scripts/finscreen.ts` loads the file and filters,
  sorts and pages in the browser with the same functions.
- **Rules** (`web/src/lib/finscreen.ts`, pure; tests `scripts/finscreen.test.ts`):
  - Every figure is the filed one, by the rules of `lib/financials.ts`. No ratio, score, rating
    or ranking by quality; a column sorts by the figure it holds. The verifier fails verdict wording.
  - A figure the company page holds back is held back here: `null` in the data file with a bit
    in the period's mask, "not shown" in the cell (linked to methodology `#financials`), passes no
    filter on its column, sorts last. The site-wide CSV still has the filed figure.
  - **Currencies are never compared.** `usd(row, concept)` is the one reader for the revenue and
    total-assets filters and for sorting by an amount: a company that reports in another currency
    passes neither dollar filter and sorts after the dollar figures (with empty cells), in both
    directions. The net-income filter goes by sign and covers every currency; zero is neither.
  - A view holds only companies that have that period (`rowsFor`), so the totals differ between
    "Newest fiscal year" and "Newest quarter". Periods in one view end on different days (fiscal
    years differ); each row states its own, and the page says so.
  - Steps: `REV_MIN_STEPS` $100M, $1B, $10B, $100B; `REV_MAX_STEPS` $100M, $1B, $10B;
    `ASSET_MIN_STEPS` $1B, $10B, $100B. Empty values go last; ties fall back to name, then CIK.
- **A new hash key goes in three places:** `finscreen.ts` (`FS_KEYS`, `parseFinHash`,
  `toFinHash`), `FIN_KEYS` in `scripts/verify-links.mjs`, and `KEYS` plus the `offered` object in
  `scripts/verify-finscreen.mjs`. A change to the data file's top-level keys also needs the `top`
  list in `datafiles.ts`.
- **Build log** prints `[web] financials screener: C companies, Y with a fiscal year, Q with a
  quarter; U not in dollars; fiscal year: revenue in dollars R, at least 100000000 n, ..., at most
  100000000 n; net income above zero P, below zero N; total assets at least 100000000000 A;
  figures not shown H (fiscal year), H (quarter); newest fiscal year ends D to D; by division: ...`
  for comparison with SQL.
- **Verifier:** `node scripts/verify-finscreen.mjs <base-url> [--no-browser]` (the twenty-fifth).
  Oracle: `company-financials.csv` (newest `fiscal_year` and `quarter` row per company, `not_shown`
  for the held figures, the first entry of `reports`) and `companies.csv` (division), with its own
  copies of the filter, sort and printing rules. Without a browser: the data file figure by
  figure, the rows printed without JavaScript cell for cell, the counts beside the links from the
  industry pages, sitemap, `llms.txt`, search, catalogue, wording. With Playwright: every option of
  every filter in both periods, nine combined views paged through company by company, sorting by
  clicks, the address and a reload, Reset, a jump link, junk values, search, the empty state, the
  download, nothing written to browser storage, no request while filtering, no JavaScript, 390 px.
  `deploy.yml`'s warning-only step runs it on the production build (it finds no browser there and
  says so): **read its line after a deploy** (`verify-finscreen: N checks pass: ...`).
  `verify-a11y` includes the page.
- Guide `what-is-form-4`: a paragraph in `#financials`, one FAQ, two labels, covers
  `finscreen.ts` and the page. `how-to-cite-and-reuse` re-read (it covers `datafiles.ts`),
  unchanged. Methodology `#financials-screener`.
- The seed has five companies with financials, so paging is covered by the unit tests only; the
  verifier pages through whatever a build holds (about 920 companies on production).
- Not done: saved screens (needs the privacy page first and its own localStorage key); ratios of
  filed figures (A1-b); long-term debt (A1-a); a filter by SIC code or by fiscal-year end; cash,
  liabilities and cash flow as columns; market-only companies; a link from the Congress screener.

### One page per company, stage 1 (2026-11-22, interactive session) — Peter: "combine the two pages"

- **Rule.** A company with a ticker has ONE page, at its main ticker's address (`/stocks/<ticker>/`).
  `/companies/<slug>/` answers 301 to it. A company with no ticker page keeps `/companies/<slug>/`.
- **Code.** `web/src/lib/onepage.ts` (pure; tests `scripts/onepage.test.ts`): `assignCompanyPages(model)`
  sets `company.stockPath` (called in `flagship.ts`); `companyPath(c)` returns it first, so every link
  to a company goes to the right page with no change at the call site. Home ticker = the company's
  main ticker when that security is the company's; otherwise its own security with a page (equity,
  then ADR, then most rows). `stocks/[ticker].astro` has `home` (this ticker page IS the company's
  page): then it also shows contract and lobbying facts and tables (`WashingtonRecords.astro`, shared
  with the company page), "Large holdings this filer reports", "Other insider rows for <company>"
  (Form 4 rows of the company not in this ticker), Organization JSON-LD. `companies/[slug].astro`
  builds only companies without `stockPath`.
- **Redirect.** Build writes `/data/company-redirects.json` (slug to stock path). The Worker route
  `companies/[...rest].astro` reads it through `ASSETS` (`companyMovedTo` in `server/odsource.ts`)
  before the on-demand lookup. Not `_redirects`. The companies sitemap lists company-only pages.
- **A section for a company goes in a component used by BOTH page files**, never in one of them.
- **Build log:** `[web] one page per company: N companies, T on a ticker page, K keep a company
  page; P ticker pages, Q with no company`.
- Verifiers `financials`, `form144`, `schedule13`, `industries` accept either address for a company.
  Guide `what-is-form-4` and methodology `#one-page` say it.
- **Not done (stage 2):** a company's other share classes still have their own ticker pages
  (GOOG beside GOOGL, 8 companies): fold them into the main ticker page and redirect; the same merge
  for on-demand (market) companies; `/embed/stocks/`; one list in place of `/stocks/` and
  `/companies/`. Watchlist company follows still store the slug and link `/companies/<slug>/`
  (works through the redirect). `verify-accounts-db` fails 1 of 42 on main (seed date drift).


### Seven new sources, the page shape and the menus (2026-11-22 to 23, interactive session) — PRs #73, #74, #76, #77, #80

Peter: build all seven and show them, redesign pages and navigation, lose track of nothing. **The
tracker is the Project doc `claude/page-map.md`: every dataset has a cell for every page type. Update
it in the pull request that changes a cell.**

- **Ingest (#73, migrations 0033 to 0039; next free 0040).** `senate_lda_contributions` (LD-203,
  filing year 2025 on, keyless), `sec_company_events` (8-K item codes, tracked companies),
  `congress_votes` (House Clerk and Senate XML, 119th Congress on), `fec_independent_expenditures`
  (Schedule E, current cycle; 140 requests a run because it shares the FEC key's hourly limit with
  `fec_schedule_a` in the `donations` group), `usaspending_assistance` (grants, loans, direct
  payments), `sec_13f_holdings` (bulk, workflow `form13f-bulk.yml`, monthly on the 20th; keeps the two
  newest quarters, #74), `sec_exec_pay` (XBRL frames, weekly gate). Groups in `ingest.yml`:
  `company-events`, `votes`, `lobbyist-contributions`, `assistance`. All seven first live runs proved
  their request shapes.
- **Found on the first live runs.** The House Clerk answers a missing roll call with a web page, not
  a 404: the walk stopped after 2025 (#77 treats that as the end of a year once the layout is
  proven). One quarter of 13F holdings in tracked companies is about 900,000 rows (210 MB). Executive
  pay from frames covers 394 of the companies with a page (a company that tags the table with a
  dimension is not in frames).
- **Page shape (#76).** `web/src/lib/nav.ts` is the one list behind the header's five menus and the
  footer. Entity pages: `Glance.astro` tiles, `GroupBar.astro`, `PageGroup.astro` with groups Trading,
  Ownership, Company, Washington, About this record. A section goes inside its group; a group and a
  tile exist only when there is something to show. `verify-links` has a GROUPS check.
- **Sections and hubs (#80).** Ticker and company pages: `InstHolders`, `ExecutivePay`,
  `CompanyEvents`; company-level `Assistance` and `LobbyContribFiler` sit inside
  `WashingtonRecords.astro`, so they are on the ticker page under `home` and on the remaining company
  pages. Member pages: `MemberVotes`, `OutsideSpending`, `LobbyContrib`. Hubs (one page each, no page
  per entity): `/company-events/`, `/executive-pay/`, `/institutional-holders/`, `/planned-sales/`,
  `/large-holders/`, `/congress-votes/` (positions load from `/data/votes/<chamber>-<yyyy>-<mm>.json`),
  `/outside-spending/`, `/grants/`, `/lobbyist-contributions/`. Verifiers: `verify-events`,
  `-execpay`, `-inst`, `-votes`, `-outside`, `-assistance`, `-lobbycontrib` (all in `deploy.yml`'s
  warning-only step: read their lines after a deploy).
- **Three datasets wait for a whole first load before anything shows** (their loaders check
  `ingest_runs`): votes need a `success` run and both chambers' newest roll call within 60 days
  (`VOTES_FRESH_DAYS`); outside spending and lobbyist contributions need a run whose stats say
  `catch_up_complete`. Until then their hubs are noindex pages and the member sections are absent.
  Votes went live on 2026-11-23; the other two were still loading (11,800 expenditures; 14,046 of
  about 55,000 filings). The seed inserts such runs so the local site shows all three.
- **Rules worth knowing.** Kinds of assistance are never added together (a loan figure is face value).
  13F sums can count shares twice: no percentage of a company is ever printed. Independent
  expenditures: a notice counts only when dated after that committee's newest regular-report row.
  LD-203 items reach a member's page only by the exact honoree rule (`memberForItem`); the payee rule
  was not built because `committees` has no member link. Executive pay never names a person.
- **Merging several page branches at once:** a both-sides-kept merge duplicates any line two
  branches changed (model literals, `kinds`, the guide's list of files, verifier key lists). Typecheck,
  `node --check` every verifier, and scan for near-duplicate adjacent lines before the gate.
- **TradingView (#75).** Every full chart uses `CHART_SETUP` in `web/src/scripts/tradingview.ts`:
  daily candles, one year, volume, the built-in moving average ribbon (20, 50, 100, 200 day simple
  averages) and a 14 day RSI. The free embed takes study ids, not study settings.
- Not done (in the page map and the parity queue): the `/washington/` hub rebuild, the home page's
  "this week in filings" tiles, donations on member pages, executive pay columns in the financials
  screener, the new sections on the on-demand pages.

### One page per company, stage 2a: share classes on the company's page (2026-11-23, interactive session)

- **Rule.** A company's other tickers (GOOG beside GOOGL, BRK.A, a preferred share) have no page.
  Their rows are on the company's page, which names them ("Share classes on this page",
  `div[data-share-classes]`), and `/stocks/<other>/` answers 301 to it. On production 8 companies,
  12 tickers.
- **Which ticker is the page:** the first of the company's tickers in the SEC's list
  (`sec_tickers` by rank, read into `company.secTickers` in `flagship.ts`) that is a security the
  company owns here; with none, the old rule (main ticker, then own security). This moved three
  pages: Alibaba to BABA (was BABAF), International Paper to IP (was INPAP), Sony to SONY (was SNEJF).
- **Code** (`web/src/lib/onepage.ts`): `assignCompanyPages` sets `security.pagePath` on every
  security of a folded ticker and `security.classTickers` on the home one; `securityPath(s)`
  returns `pagePath` first, so every link to a class goes to the page. `pageTxns(model, s)` is the
  one list of rows a ticker page shows (stock page, stocks index, VizStock's who-is-trading, the
  sitemap); `pageTicker(s)` keys the per-ticker CSV, so a class has no file and its rows are in the
  main ticker's file. `mainTicker(c)` (`flagship-core.ts`) is the ticker of the company's page: use
  it, not `primaryTicker`, wherever a company's ticker is printed or written to a file.
- **Redirect:** `/data/stock-redirects.json` (class to page), read by `stocks/[...rest].astro`
  through `stockMovedTo` before the on-demand lookup.
- **Not folded on purpose:** the trade map, the screener and the watch cards stay per ticker (a
  GOOG tile links to `/stocks/goog/`, which redirects). The stock page prints one screener link per
  class. The page's charts of holdings and prices (`vizdata.ts`) read the main class only.
- The 3 and 12 month table adds share counts across classes and says so.
- `verify-downloads` checks every entry of the redirect file (no page, no file, named on the home
  page, rows in the home file); `verify-developers` accepts class rows in a ticker file. Seed:
  `SWAP.B`, a second class of the SWAP parent.
- **Not done:** the same for on-demand (market) companies; `/embed/stocks/`; one list in place of
  `/stocks/` and `/companies/`.

### One page per company, stage 2b: companies outside the tracked set (2026-11-23, interactive session)

- **Rule.** An on-demand (market) company whose securities all carry one ticker has no page:
  `/companies/<slug>/` answers 301 to `/stocks/<ticker>/` (`soleTicker(doc)` in
  `server/odsource.ts`, applied in `companies/[...rest].astro` after the document is fetched; no
  database change, because `od_company` reads a company's rows through its securities, so the
  ticker's page lists the same rows). On production 4,457 of 4,615 such companies. The 158 with
  several tickers keep a company page and their ticker pages: folding those needs `od_stock` to
  return every class, a migration that was left for the market-wide thread.
- The `market-companies` sitemap lists only companies with several tickers (`market.ts`).
- `OdPageView`: on a ticker page whose company's main ticker is that ticker, the company name is
  not a link (its address would come straight back).
- `verify-od` (manual rig, `scripts/od-dev.mjs`): checks the redirect for one-ticker companies,
  and accepts a tracked company with no static page when the redirect file names its ticker page.
  Its canonical, sitemap and home-feed checks need `PUBLIC_SITE_URL` and a build made after the
  market fixture is loaded.
- **Left as they are:** `/embed/stocks/` and `/embed/congress/` (charts for other sites to frame,
  noindex, canonical to the full page: not duplicate pages). Still open: one list in place of
  `/stocks/` and `/companies/`.


### One page per company, stage 2c: one list (2026-11-23, interactive session)

- **Rule.** `/stocks/` is the one list of stocks and companies. `/companies/` (the list) answers 301
  to it (`companies/[...rest].astro`, empty `rest`); `pages/companies/index.astro` is gone, and the
  address is out of the sitemap, `llms.txt`, the menus (`nav.ts`: "Stocks and companies") and every
  breadcrumb.
- **The list** (`pages/stocks/index.astro`): one row per ticker PAGE (folded share classes have no
  row), with 12-month insider and congressional rows, value at reported prices and, when the ticker
  page is the company's page, contract awards (180 days) and lobbying (year to date); sortable
  (`table[data-stock-list]`). Below it, "Companies with no ticker here" (`section[data-company-only]`):
  the companies that keep a `/companies/<slug>/` page. The links to `/industries/` and the financials
  screener that the old company list carried are here now (`verify-industries` checks the first).
- `verify-a11y` reads `/stocks/` and takes its sample company page from the list's second table.
- **Still open:** market companies with several tickers (158) keep a company page and their ticker
  pages (needs `od_stock` to return every class).

### Washington hub, week in filings, campaign committees, small joins (2026-11-23, interactive session) — PRs #85 to #87

- **`/washington/`** is a hub: one tile per dataset SHOWN in the build (`article[data-wtile]`; order lobbying, lobbyist
  contributions, contracts, grants, donations, outside spending, votes), each with the figures its own hub prints, the
  newest date and three newest items. **Home page:** `section[data-week]` "This week in filings", counts for the 7 days up
  to the build day (8-K reports, roll calls, outside spending, 13D/13G statements, Form 144 notices, LD-203 reports posted,
  grants started); a hidden dataset has no tile; the row needs 3 tiles. Rules in `web/src/lib/washhub.ts`
  (+`washhub-build.ts`); the large-holder count is every statement filed, not each holder's newest. Verifier
  `verify-hubs`. Methodology `#week-in-filings`.
- **Migration 0040**: `committees.candidate_fec_id`, `committees.person_id`. `fec_committees` fills them for members'
  principal committees through the roster's FEC candidate ids and the Bioguide ID (never by name; `coalesce`, so a failed
  roster fetch keeps stored links). Next free migration number: 0041.
- **Member pages:** "Campaign committee" (`CampaignCommittee.astro`, `section[data-campaign]`, in the Washington group):
  itemized receipts held for the member's linked committee (90 days and the record since 2025-10-01), largest donor
  employers and states, FEC link. Never "raised" or a total: the site holds what it loaded, and for a large committee that
  is a sample. `web/src/lib/campaign.ts`, `campaign-build.ts`, download `campaign-committees.csv`, verifier
  `verify-campaign`, methodology `#campaign-committee`. `/donations/` links a linked committee to its member.
- **LD-203 payee rule is on:** an item matches a member by the honoree (as before) or by a payee that is the exact
  normalised name of the member's linked committee (a name two members' committees share matches nobody).
- **Financials screener:** columns "CEO pay, as reported" and "Pay year", filter hash key `pay=1` (oracle
  `executive-pay.csv`). **Insider pages:** `p[data-insider-events]` links to the company's 8-K section. **Committee
  pages:** `section[data-committee-lobbycontrib]`, members named in LD-203 items (counts only).
- **Merging parallel branches:** the union merge left two `for` lines in `deploy.yml`'s warning-only step (lines that
  differ by one word are not caught by a duplicate-line scan) and deploy 45105043117 failed before uploading. After a
  union merge, run the changed workflow step's shell through `bash -n`.
- Not done: the seven datasets on the on-demand pages of untracked companies (waits for the one-page-per-company work on
  those pages).

### Long-term debt in "Financials, as filed": one heading or no line (2026-11-23, scheduled parity run) — queue item A1-a

- **What.** The Financials section of stock and company pages can have a last line for long-term debt, in both tables,
  and `company-financials.csv` gained `long_term_debt` and `long_term_debt_heading` (the XBRL tag without its prefix).
  No migration, no data job change (the figures were stored since stage 1), no new file.
- **Rule** (`web/src/lib/financials.ts`: `DEBT_CONCEPT`, `DEBT_LABEL`, `debtLabel`, `debtShown`, `applyDebtRule`,
  `NO_LINE_REASON`, `DEBT_NOTE`; tests in `scripts/financials.test.ts`): the four stored headings measure different things
  (LongTermDebt = all of it; LongTermDebtNoncurrent = not counting the part due within a year;
  LongTermDebtAndCapitalLeaseObligations = with lease obligations; ifrs Borrowings). A company has a debt line **only when
  every fiscal year and quarter on file (the rows of the CSV, in its own currency) gives the figure under ONE heading**,
  and the line is named after that heading (`data-debt="<tag>"` on the section). More than one heading: no line, a
  sentence under the tables (`p[data-fin-debt-note]`, `data-debt="several"`), every debt cell marked
  `several_headings` (in the CSV's `not_shown`; NOT counted as a doubted figure by `heldCount` or the page note, and its
  report is not listed as a source). No debt figure on file: no line, no sentence. A debt figure above total liabilities
  on the same date reads "not shown" (`debt_over_liabilities`; none on production today).
- **Why so strict (production, SQL, 2026-11-23):** 746 of 938 companies have a debt figure; 529 under one heading
  (LongTermDebt 323, Noncurrent 113, with leases 81, Borrowings 12), 217 under several. Of 137 companies with both
  LongTermDebt and LongTermDebtNoncurrent on file, 18 state a "total" below 90% of the "part due after a year" (11 below
  half; Domino's is one), so the headings are not always used as defined and two headings cannot share a row. The same
  misuse by a one-heading company cannot be detected; the methodology (`#long-term-debt`) says so. Debt above total
  ASSETS is real for some companies and is not a check.
- **Not in the financials screener, on purpose:** a column would sort and compare unlike measures. If wanted later, it
  needs a heading filter beside it.
- **Build log** line `[web] financials (SEC XBRL): ...` now ends `long-term debt: F figures in the periods on file, A
  companies with a line (<heading> n, ...), B with several headings and no line, C with none on file`, and its
  "rows read" now includes the debt rows (SQL: drop the `concept <> 'long_term_debt'` condition).
- **Verifier.** `verify-financials` has its own copy of the rule and the line names: headings recounted per company from
  the CSV, `not_shown` against it, the line present and named only for one heading, the sentence only for several, no
  mention of debt for a company with none; it always reads one company of each case. Its last line counts the three.
- The seed: NVIDIA one heading (one figure above liabilities), Palantir two headings, Microsoft IFRS borrowings in CNY
  with a dollar row left out, the SWAP trust debt with leases, Apple none. **`scripts/seed-local.sql` cannot be run twice
  on one database (`inst_holdings` is not truncated): drop and recreate the local database to re-seed.**
- The taxonomy's own definitions were not read from the source in this run (written from knowledge of the element
  names); the labels stay close to the element names for that reason.
- Guides `what-is-form-4` (a paragraph in `#financials`) and `how-to-cite-and-reuse` re-read and accepted.
- Not done: ratios of filed figures (A1-b); debt on the on-demand pages; a per-table rule that would show the 147
  companies whose annual reports use one heading and quarterly reports another (possible with a label per table, but it
  needs a way to catch the Domino's case first).

### Two ratios of filed figures in "Financials, as filed" (2026-11-23, scheduled parity run) — queue item A1-b, stage 1 (company pages and the CSV; not the screener)

- **What.** At the foot of each table of the Financials section (stock and company pages), under a heading row "Worked
  out by this site from the lines above" (`tr[data-fin-calc]`), up to two lines (`tr[data-fin-ratio]`): **Net margin**
  (net income ÷ revenue, a percentage with one decimal) and **Liabilities to equity** (total liabilities ÷ shareholders'
  equity, two decimals). A sentence under the tables (`p[data-fin-ratio-note]`) says they are this site's arithmetic, not
  filed figures. `company-financials.csv` gained `net_margin_pct` and `liabilities_to_equity` (after
  `liabilities_and_equity`). Methodology `#financial-ratios`; guide `what-is-form-4` (a paragraph in `#financials`, one
  FAQ, one label). No migration, no data job change, no new file.
- **Rules** (`RATIOS`, `ratioOf`, `ratioText`, `shownRatios`, `ratioNote` in `web/src/lib/financials.ts`; tests in
  `scripts/financials.test.ts`): a ratio is of the two figures PRINTED in the same column. Worked out only when both are
  on file and not held back and the figure divided by is above zero. Otherwise the cell is a dash (`data-status="none"`)
  or "n/a" (`base`: revenue zero or below, equity zero or negative). A line exists in a table only when some column has a
  value or an "n/a". Beyond the cap (1,000% either way; 100) the cell says "over 1,000%", "under −1,000%", "over 100";
  the CSV keeps the number. **Not required: that both figures come from one report.** Tried on production first: equity
  is restated in three annual reports and total liabilities in two, so 46% of liabilities and equity pairs (and 12% of
  income and revenue pairs) come from different reports; the rule "the two lines above" is what a reader can check.
  A ratio is in no total, filter, sort order or ranking.
- **Why caps and "n/a" (production, SQL, 2026-11-23, dollar reporters):** of 12,578 income and revenue pairs 76 have
  revenue of zero or below and 204 a margin beyond 1,000% (the extremes are −2,022,233% and +32,748%); of 9,978
  liabilities and equity pairs 650 have equity of zero or below and 35 a figure above 100 (the largest 471,320).
- **Build log** line `[web] financials (SEC XBRL): ...` now ends `ratios in the periods on file: net margin worked out for
  N periods of C companies (K beyond 1000%), n/a for M; liabilities to equity worked out for ...`. `verify-financials`
  prints the same four numbers per ratio from the CSV with its own arithmetic: **after a deploy the two lines must agree.**
- **Verifier.** `verify-financials`: the two CSV columns on every row against its own arithmetic; on pages the lines, their
  order (figures, heading row, ratio lines, Report), each cell's status, number and printed text, the sentence and its
  `data-ratios`; it always reads a page with an "n/a", one beyond a cap, one with no line and one with a negative margin
  per ratio. The seed's SWAP trust has a quarter with no revenue and negative equity and one beyond both caps.
- **Not done (A1-b stage 2): ratio columns in the financials screener.** A sortable ratio column is closer to a ranking
  than a sortable filed figure, and amounts in different currencies are no obstacle for a ratio, so it needs its own
  decision and wording (and three places for any new hash key). Also not done: the ratios on the on-demand pages; other
  ratios (anything with cash flow, debt or a price).

### The two ratios in the financials screener, as a second set of columns (2026-11-23, scheduled parity run) — queue item A1-b, stage 2

- **What.** `/company-financials/` has a control "Columns" with two sets: "Filed figures" (the view the page opens on,
  unchanged: filed amounts only) and "Two worked-out ratios", which shows Revenue, Net income, **Net margin**, **Total
  liabilities**, Shareholders' equity, **Liabilities to equity**. Each ratio stands right after the two amounts it is
  worked out from, its column title names them ("net income ÷ revenue"), and a sentence over the table
  (`p[data-fs="rationote"]`, `RATIO_VIEW_NOTE`) says the two are this site's arithmetic and that a sort by one is no
  verdict. Hash key `cols=ratios`. The download of the rows gained `liabilities`, `net_margin_pct`,
  `liabilities_to_equity` (the names `company-financials.csv` uses). No migration, no data job change, no new file,
  nothing stored in the browser.
- **Decisions.** (1) A second set of columns, not three more columns in one table: the opening view stays "every amount
  as filed", the ratios are a choice the reader makes, and each set is narrower than one 14-column table. (2) **A ratio
  column can be sorted**; the page (`#ratios`), the sentence over the table, methodology `#financials-screener` and the
  guide say the order is by that one worked-out number and is no verdict. (3) **No filter on a ratio** ("margin above
  X" is screening by quality). (4) A ratio needs no currency, so sorting by one takes in every reporting currency;
  "n/a" and empty cells go last in both directions; a value beyond the cap prints in words and sorts by its number.
  (5) Total liabilities is an amount: its sort reads dollar reporters only, like the others.
- **Rules** (`web/src/lib/finscreen.ts`; tests `scripts/finscreen.test.ts`): `FS_COLUMNS` is the one list of columns
  with the sets each belongs to (`columnsOf`, `sortKeysOf`); `fsRatio` / `fsRatioText` call `ratioValue` in
  `lib/financials.ts`, the arithmetic `ratioOf` uses on company pages, so the two cannot differ. "n/a" = the amount
  divided by is zero or negative; empty = an amount missing or not shown. `FsView.cols`; `withCols` drops a sort the new
  set cannot show; `parseFinHash` ignores such a sort. The Columns control is NOT a filter: Reset leaves it.
- **Data file.** A packed period has a 12th entry, total liabilities, after the mask (mask bit 5 when held back);
  `FS_STORED` is the six stored figures, `FS_CONCEPTS` the five of the opening view. The ratios are worked out in the
  browser and are not in the file. A file without the 12th entry still unpacks.
- **Page.** The thead holds every column with `data-cols`; the ratio-set ones are `hidden` as served and the script
  switches them. The rows printed without JavaScript are the filed-figure set, as before.
- **`ratioNote` on company pages** (lib/financials.ts) now ends "used in no total or filter on this site" (it said "or
  sort order"); methodology `#financial-ratios` says the screener can list companies in order of a ratio.
- **Build log** line `[web] financials screener: ...` gained `ratio columns, fiscal year: total liabilities on file L;
  net margin worked out for N (K beyond 1000%), n/a for M; liabilities to equity worked out for N (K beyond 100), n/a
  for M; quarter: ...`. `verify-finscreen` prints `ratios of the newest periods: N worked out (K beyond a limit), M n/a`
  (both periods and both ratios added together) from the CSV with its own arithmetic: **the sums must agree.**
- **Verifier.** `verify-finscreen` (388 checks on the seed, was 276): total liabilities in the data file against the
  CSV; both ratios from the CSV's filed figures with its own arithmetic against the CSV's own ratio columns, every cell
  on screen in both periods, each cell's status, the order of a sort by each ratio in both directions, five more
  combined views, the address, a sort the set cannot show, Reset, the download; that the page as served shows no ratio.
  `cols` is in its `KEYS` and in `FIN_KEYS` of `verify-links`. The seed's Apple quarter has made-up liabilities and
  negative equity, so the newest-quarter view has an "n/a".
- Not done: a filter on a ratio (on purpose); ratios on the on-demand pages; the ratio set without JavaScript; a
  saved choice of columns (the address carries it); cash and long-term debt as columns.

### One page per company, stage 2d: companies outside the tracked set with several tickers (2026-11-23, interactive session)

- **Rule.** Outside the tracked set too, a company has one page: its home ticker's. Filings can name
  one company under several tickers (a symbol that changed, a second class, a unit or warrant, a
  typing mistake). The other tickers and `/companies/<slug>/` answer 301 to the home ticker's page,
  which lists the rows of every security of the company and says so ("Tickers on this page",
  `div[data-od-tickers]`, and a note `p[data-od-tickers-note]`).
- **Migration 0041** (no table change; next free number 0042). `od_home_ticker(company)`: the first
  of the company's tickers in the SEC's list (`sec_tickers` by rank) that is one of its securities,
  then its main ticker, then an equity, then the oldest security; null for a tracked company and
  never a ticker with a static page. `od_stock_page(ticker)`: the ticker whose page shows a ticker;
  a ticker stays its own page when its company's home ticker shows another company (no loops).
  `od_stock` returns `movedTo` and `home` and folds the company's other securities into the home
  ticker's answer; `siblings` now come in a fixed order, the page's own ticker first. `od_company`
  returns `homeTicker`. Both keep 0023's first line and their settings. The helpers are closed to
  the API roles and granted to `site_build` (the market sitemaps call them).
- **Worker.** `companyTicker(doc)` and `stockTicker(doc)` in `server/odsource.ts`; the redirects are
  in `companies/[...rest].astro` and `stocks/[...rest].astro` (not under the parity switch).
  `OdPageView`: `page.home` decides whether the company name is a link.
- **Sitemaps** (`market.ts`): a ticker is listed under the ticker whose page shows it; a company is
  listed only when it has no home ticker.
- **Verifier:** `node scripts/verify-od-fold.mjs <local-db>` (35 checks, a made-up set of companies
  in a transaction it rolls back; `--keep` leaves them for `scripts/od-dev.mjs`). `verify-od`
  follows the new rule.
- **Production before the change (SQL, 2026-11-23):** 4,784 tickers outside the tracked set, 161 of
  them move to another ticker's page (157 pages gain rows); 4,612 companies redirect; 3 keep a
  company page (their home ticker's page shows another company).

### Financials screener: "Ended in the last 18 months" (2026-11-23, scheduled parity run) — small screener follow-up after A1-b

- **What.** `/company-financials/` has one more filter, "Period end": "Any period end" (the view the page
  opens on) or "Ended in the last 18 months". Hash key `recent=1`. A paragraph on the page (`p#recent`)
  says why and states how many fiscal years and quarters pass. No migration, no data job change, no new
  file, the data file's layout is unchanged, nothing stored in the browser.
- **Why.** A company stays in the table with the last period it reported. On production (SQL,
  2026-11-23) 21 of 918 newest fiscal years ended more than 548 days ago and 11 of 893 newest quarters:
  companies taken over or no longer filing. They are still listed by default, each with its date.
- **Rule** (`RECENT_DAYS` = 548, `recentCutoff`, `isRecent`, `RECENT_OPTION` in
  `web/src/lib/finscreen.ts`; test in `scripts/finscreen.test.ts`): a period is recent when its last day
  is at most 548 days before the day the data file was built and not after it. `unpackFinScreen` sets
  `FsPeriod.recent` from the file's `built`; the flag is NOT stored in the file. `finMatches` reads the
  flag, so rows that never went through `unpackFinScreen` pass no `recent` filter. 18 months, not 12: a
  fiscal year stays the newest for up to about 15 months after it ends. One window for both periods.
  The filter goes by the date alone; the page says it "says nothing about a company".
- **Build log** line `[web] financials screener: ...` gained `ended in the last 548 days: N of M fiscal
  years, K of L quarters`, and the last line of `verify-finscreen` prints the same four numbers from the
  CSV with its own date arithmetic: **the two must agree after a deploy.** SQL for it: per company, the
  newest `period_end` of rows 350 to 380 (or 80 to 100) days long, `>= <build day> - 548`.
- **Verifier.** `verify-finscreen` (440 checks on the seed, was 388): the control's options, the counts
  the page states, the filter as an option in both periods, four more combined views, the address,
  Reset, a junk value, the download and its name, and that the data file holds no `recent` key.
  `recent` is in `FS_KEYS`, in `FIN_KEYS` of `verify-links` and in `KEYS` and `offered` of
  `verify-finscreen` (the three places a new hash key goes).
- The seed's AMD has figures now: a fiscal year that ended in 2023 and a quarter that ended in March
  2024, nothing newer. **The seed's other financial dates are fixed calendar dates; from mid-2027 they
  too fall outside the 18 months, which only changes the seed's counts.**
- Guide `what-is-form-4` (one sentence in `#financials`, one label) re-read and accepted; methodology
  `#financials-screener` gained a sentence.
- Not done: a link from a company page's Financials section into the screener at its division; cash as
  an optional column; saved screens (privacy page first, key `stm.screens.financials`).

### Financials section: a link to the screener at the company's industry division (2026-11-23, scheduled parity run) — small screener follow-up

- **What.** The "Financials, as filed" section of stock and company pages has one more line under its
  caveat (`p[data-fin-division-link]`, with `data-division` and `data-n`): "Open the N companies in
  <division> with a fiscal year on file in the screener", followed by ", <company> among them" when the
  company itself has a fiscal year in the screener, and a sentence saying the division comes from the
  SEC's industry code and is a label only. The link is `/company-financials/#division=<slug>`. No
  migration, no data job change, no new file, no hash key, nothing stored in the browser.
- **Rule** (`divisionLinkOf`, `divisionLinkLog` in `web/src/lib/finscreen.ts`; test in
  `scripts/finscreen.test.ts`; wired by `finDivisionLink(model, cik)` in `finscreen-build.ts`, which reads
  the memoised `siteFinScreen`): a link exists when the company is in the screener, has a SIC division and
  that division has at least one company with a fiscal year on file. N is `finScreenCounts().division`,
  the number the industry pages print and the screener opens on. A company with quarters only still gets
  the link (without "among them"). No division: no line.
- **Kept inside `Financials.astro`** (used by both entity page files); neither page file changed. The
  on-demand pages pass no financials, so they show nothing.
- **Build log** prints `[web] financials division links: L of C companies in the screener link to their
  division's view, Z have no division; by division: Manufacturing n, ...`. `verify-finscreen` prints the
  same numbers from `company-financials.csv` and `companies.csv` in its last line (`division links: L of
  C ... (Manufacturing n, ...), K links read on P company pages`): **the two must agree after a deploy.**
  SQL: companies of `site_companies` (with a slug) that have a `company_financials` row 80 to 100 or 350
  to 380 days long, joined to `company_sic`, grouped by the division of the code's first two digits.
- **Verifier.** `verify-finscreen` reads the Financials section on every company with no division, the
  first company of each division, up to three with quarters only and a spread of about 30 others
  (`--all-companies` reads every one): one link or none, its address, `data-n` and the stated number
  against the oracle's count for the division, "among them" against whether the company has a fiscal
  year, and the "label only" wording. No browser needed, so the deploy's warning-only step runs it.
- Guide `what-is-form-4` (one sentence in `#financials`) re-read and accepted; methodology
  `#financials-screener` gained a sentence.
- Not done: cash as an optional screener column; saved screens (privacy page first, key
  `stm.screens.financials`); a link to the company's own row in the screener (the search box has no
  exact-company key).

### Daily Form 4 pass: a 404 is not an outage (2026-11-24, scheduled parity run) — PR #95, ingest only

- **Fault.** The scheduled ingest of 2026-11-23 (run 45268191378, started 21:43 UTC, U.S. afternoon)
  ended red: `sec_form4` and its retry both stopped as "SEC EDGAR is not answering" after 210 of
  1,235 tickers. The five failures in a row were HTTP 404 on `index.json` of five Form 4s one filer
  had just submitted: the EDGAR listing names a filing a few minutes before its folder is served.
- **Rule** (`isNotFound` in `ingest/src/sources/sec_form4.ts`; test beside it): in the daily and
  history loops a filing whose request answers 404 is counted in `stats.filings_not_yet_served`
  (sample in `filings_not_yet_served_sample`, one log line), is NOT quarantined (40 of them would
  trip the 50-row breaker) and does NOT count toward the outage stop. Nothing is stored, so the
  next run asks again. 5xx, 403, 429 and network failures count as before. A filing that stays
  404 for days is asked once a day and shows in the sample: look if the same accession repeats.
- The tracked companies' filings of that afternoon were not lost: `sec_form4_index` stores them
  from the next daily index.

### Financials screener: a third set of columns, "Balance-sheet figures", with cash (2026-11-24, scheduled parity run) — small screener follow-up

- **What.** The "Columns" control on `/company-financials/` has a third choice, "Balance-sheet
  figures" (hash `cols=balance`): Cash and equivalents, Total assets, Total liabilities,
  Shareholders' equity, each as filed, as of the last day of the period. Nothing is worked out in
  that view. Cash can be sorted (key `cash`, that set only). The download of the rows gained a
  `cash` column (after `eps_diluted`). A paragraph on the page (`p#balance`) says what the cash
  heading takes in and how many fiscal years and quarters have a cash figure. No migration, no
  data job change, no new file, no new hash key (a new VALUE of `cols`), nothing stored in the browser.
- **Decisions.** A third set, not a fifth column in the opening view (already the widest) and not
  an on/off column (one control stays one control). Cash is "cash and equivalents" by the stored
  heading (`shared/src/fundamentals.ts`: CashAndCashEquivalentsAtCarryingValue, else the heading
  that also takes in restricted cash, else the IFRS one), never with short-term investments; the
  page says a bank's cash is not like a manufacturer's and calls the column "not a measure of
  anything". No cash ratio, no filter on cash. Choosing the set keeps the current order when the
  set can show it, else the opening order by revenue (which the set does not show; the page says so).
- **Rules** (`web/src/lib/finscreen.ts`; tests `scripts/finscreen.test.ts`): `FsCols` is
  `figures | ratios | balance`; `asCols` reads a stored or typed value (anything else is the
  opening set) and is the ONE place a set name is recognised (`colsOf`, `parseFinHash`, the
  browser script). `FS_COLUMNS` lists every column once, in table order, with its sets.
  `FS_EXTRA` is total liabilities, then cash.
- **Data file.** A packed period has 13 entries: cash follows total liabilities (mask bit 6 when
  held back by `cash_over_assets`). A file with 12 entries still unpacks. Top-level layout unchanged.
- **Build log** line `[web] financials screener: ...` gained `balance-sheet columns: cash on file N
  of M fiscal years, K of L quarters`; the last line of `verify-finscreen` prints the same four
  numbers from the CSV: **the two must agree after a deploy.**
- **Verifier.** `verify-finscreen`: cash in the data file against `company-financials.csv`, the
  three sets in the Columns control and each column's `data-cols`, the balance view cell for cell
  in both periods, sorting by cash and total liabilities by clicks, addresses that name a sort the
  set cannot show, four more combined views, 390 px, the page's paragraph and its counts.
  **A new set of columns goes in `COLS`, `COLS_OPTION` and `FS_COLUMNS`, and in `SETS`, `SORTS`
  and `SET_NAMES` of `verify-finscreen.mjs`.**
- Guide `what-is-form-4` (three sentences in `#financials`, one label) re-read and accepted;
  `how-to-cite-and-reuse` re-read (it covers `datafiles.ts`), unchanged. Methodology
  `#financials-screener` gained a sentence.
- Not done: saved screens (privacy page first, key `stm.screens.financials`); cash flow or debt as
  screener columns (cash flow is a fiscal-year figure only; debt needs a heading filter).

### Large holders: a row per class of shares when a holder reports on two (2026-11-24, scheduled parity run) — queue item (n1)

- **What.** A holder that files Schedule 13D or 13G statements about two classes of one company's
  shares (Alphabet Class A and Class C, Fox, News Corp, Under Armour, Liberty series) now has a row
  per class in "Large holders" on stock and company pages, on the `/large-holders/` hub, in the
  filer's own "Large holdings this filer reports" section, and in the CSV's `newest_for_holder`
  column. Before, the class was not part of the match and such a holder showed its newest statement
  only (the known limit in the methodology). No migration, no data job change, no new file.
- **Rule** (`classKey`, `rowsByClass` in `web/src/lib/schedule13.ts`; tests
  `scripts/schedule13-class.test.ts`): a class is told by the statement's CUSIP number (white space
  out, capitals, the nine characters inside a U.S. ISIN, all zeros = none). **Two numbers are two
  classes only when the holder's statements under them overlap in time**: filed under both on one
  day, or back under the first after the second. When every statement under one number was filed
  before every statement under another, the number is read as CHANGED (reverse split, a company
  that moved, a corrected typing mistake) and only the newest statement is a row; the replaced
  number's statements are counted with that row. A holder with any statement that gives no number
  is never split. `holdersOf` and `holdingsOf` both go through `rowsByClass`.
- **Why not simply "CUSIP joins the key"** (production, SQL, 2026-11-24; every tracked statement
  now has a CUSIP): of 4,238 filer and company pairs 54 carry two or three numbers. 26 overlap and
  are classes (27 more rows on 15 companies). 28 follow one another: Strive (862945102 then
  862945300, seven holders), Bakkt, Bluejay, Banzai, Xilio, Wave Life Sciences, Indivior, Finance
  of America, a typo at Aurora, Berkshire's "0000000000". Splitting those would have put each
  holder's old figure beside its new one.
- **Known limits, stated in methodology `#schedule-13`:** a second class a holder reported on once
  and never again, before all its other statements, is read as a replaced number and not shown
  (First Citizens Class B, one holder); a mistyped number used between two right ones makes a
  second row (Solstice, one holder); a holder that files an exit under an old number and a new
  statement under the new number on one day has two rows, one of them 0% (BlackRock at ONEOK and
  Wave: before this change one of the two was shown, picked by accession number).
- **Counting.** `Holder.holder` is the holder key; `HolderSummary` has `holders` (different
  holders), `rows` and `multiClass`; `atOrAbove + below + noPercent = rows`. The summary sentence
  is unchanged when rows equal holders and otherwise says "N of them about more than one class of
  shares, so the table has R rows". `data-holders` on the section is different holders; the table
  has `rows` rows. Hub: a packed row has a 13th entry, the holder key (absent in an older file:
  the name is used); `LhResult.holders` counts holder and company pairs and the count line reads
  "H holders of C companies, in R rows (...)" when they differ.
- **Left as they are, on purpose (the redesign thread, branch `redesign/v2`, is rewriting these
  files): the "Large holders" tile on stock and company pages and `data-companies` on the filer's
  section count ROWS** (`holdersOf(...).length`, `holdings.length`). On 15 companies the tile is one
  or two above the number of different holders. When those page files are next touched: use
  `holderSummary(...).holders` for the tile.
- **Build log.** `[web] large holders (Schedules 13D and 13G): shown; N statements ...; H holders,
  R rows by newest statement and class (M holders with more than one class, on C companies), B rows
  under 5%, ...`; `[web] large holdings by filer: P filer and company pairs (R rows by class) ...`;
  `[web] large holders hub: H holders in R rows on C companies; ...`. SQL for H, R, M, C is in the
  change note (per issuer and filer: min and max `filed_at` per CUSIP key; a key is dropped when
  another key's min is after its max).
- **Verifiers.** `verify-schedule13` has its own copy of the rule: `newest_for_holder` on every
  row of the file, the section's holders, rows, sentence and caveat, every company with a
  two-class holder (up to 20) whatever the sample, the hub's count line; its last line now reads
  `... H holders in R rows by newest statement and class, M holders with more than one class on C
  companies, K with a number that changed`: **compare it with the build log after a deploy.**
  `verify-filers` has its own copy for the filer's side. `verify-accounts-db` takes its 30-day
  cut-off from the database (its clock-based one was a day off for some hours each day when the
  database is not on UTC: the "1 of 42" failure noted since 2026-11-22).
- **Seed.** Lockheed Martin has the cases: back and forth between two numbers, both on one day
  (one 0%), a number that changed, one number typed as an ISIN, and Microsoft about both classes.
- Guide `ten-percent-owners-and-joint-filings` (`#large-holders`: a fourth point, "One holder can
  have two rows"), methodology `#schedule-13`, the hub's "What this table shows", the CSV column
  dictionary and the data catalogue's description say it.
- Not done: the class in the tile counts (above); a check of a CUSIP's check digit (would catch
  typos, not built); the same rule for market-only companies (no page shows their statements).

### Executive pay from each company's own proxy statement, stage 1: stored, not shown (2026-11-24, scheduled parity run) — queue item (m2), A2 item 7

- **Why.** `exec_pay` (frames, `sec_exec_pay`) held a figure for 394 of the 998 companies with a
  page and a principal executive's pay for 256 (SQL, 2026-11-24; 872 of the 998 file annual
  reports). The frames API serves only facts with no dimension, and many companies tag the
  principal executive's pay with the person it belongs to (`ecd:IndividualAxis`). The companyfacts
  answers `sec_company_financials` fetches come from the same store and are not kept, so they
  cannot help. The company's own filing has every figure.
- **Migration 0042**: `exec_pay_proxy` (cik, measure, fiscal_year_end, `seq`, tag, period_start,
  value, `persons`, `dimensioned`, accession, filed) and `exec_pay_proxy_checked` (cik, checked_at,
  status ok / no_proxy / no_instance / no_facts / not_found, accession, filed, rows). Row-level
  security on, no policy, no API grants; `site_build` may read. `exec_pay` is unchanged and nothing
  on the site reads the new tables. Next free migration number: 0043.
- **Source `sec_proxy_pay`** (`ingest/src/sources/sec_proxy_pay.ts`; readers in
  `ingest/src/lib/proxypay.ts`, tests beside it): per TRACKED company, the submissions file
  (`filings.recent`, the layout `sec_company_events` already reads) gives the newest DEF 14A
  filings since 2023-01-01; the filing folder's `index.json` gives the file named `*_htm.xml`
  (EDGAR's "extracted XBRL instance document"; the naming was read from two real filing index
  pages on 2026-11-24); that file gives the four `ecd` tags of `shared/src/execpay.ts`. Up to
  three proxy statements are tried, newest first (a special-meeting proxy has no pay table). A
  company whose newest proxy is the one already read costs one request.
- **Reading rules.** A fact is kept when its context is this company's, covers 300 to 380 days and
  has no dimension, or only `IndividualAxis` and/or `ExecutiveCategoryAxis` with the member that
  fits the tag. Facts under any other axis (the adjustment tables) are skipped; the axis names met
  are in `stats.other_axes`. Per measure and fiscal year: a figure with no person is one row
  (`seq` 0, `persons` = how many people the tag was also filed for); a principal executive's
  figure filed only per person is one row per person, largest first (`dimensioned` true); an
  average filed only per person is skipped (`skipped_neo_per_person`). **The person is never
  stored or logged** (no member name, no `PeoName`; a unit test checks).
- **Writing.** Per company in one transaction: the stored rows of every fiscal year the filing
  states are replaced; years only an older filing stated are kept.
- **Guards.** 40-minute budget (`partial`, `remaining`); five failed requests in a row = `failed`;
  a 404 for a folder or instance is not an outage. **Shape guard:** nothing is written and no
  company is marked until one instance has yielded a figure (this run, or rows already in the
  table); 25 companies with a proxy statement and no figure, none with, end the run `failed`.
  `SEC_PROXY_LIMIT` reads only the first N of the queue.
- **Where it runs:** daily, its own matrix group `proxy-pay` in `ingest.yml` (both lists); never
  asked first, then at most 150 a run of those asked more than 30 days ago. In
  `scripts/freshness-check.mjs` by run. Test fake: `scripts/fake-sec-proxy.mjs` through
  `SEC_DATA_BASE` and `SEC_EDGAR_BASE` (tests only; modes ok, newer, noshape, down; `FAKE_SLOW_MS`).
- **The instance's inner layout (contexts, facts as elements) was written from knowledge of XBRL,
  not from a file seen whole** (sec.gov is not reachable from the cloud sandbox, and the fetch
  route strips markup). The first run on a GitHub runner is the proof: see the note below.
- **First live run (ingest run 45356470210, 08:29 UTC on 2026-11-24): the layout is proven.**
  `partial` in 36.3 minutes only because 2 requests failed (those 2 companies wait for the next
  run): 998 asked, 816 with figures, 101 with no DEF 14A, 53 with no instance, 26 with no pay
  table; 17,193 rows; `peo_total` on file for 816 companies against 256 in `exec_pay` (563 of them
  new), 332 companies file it per person, 305 have a year with several people. **Where both
  sources have a figure, 4,880 of 4,888 are equal.** To look at before stage 2: the 8 that
  differ; 389 `peo_total` rows of 0 or 1 dollar; one company-year with 8 people; `conflicts` 85
  (two values for one figure in one file, first kept); `folders_not_found` 120 (a proxy's folder
  or instance answered 404 and the next older proxy was tried).
- **For stage 2 (showing them), not started:** the web loader (`web/src/lib/execpay-build.ts`) reads
  `exec_pay` only. Decide there: a proxy figure with `seq` 0 and `persons` at most 1 can fill a
  year frames lack; a year with several people needs wording of its own (two figures, never a
  name, never added together); compare the two sources where both have a figure before trusting
  either (`select ... from exec_pay e join exec_pay_proxy p using (cik, measure, fiscal_year_end)
  where p.seq = 0 and e.value <> p.value`). The methodology and `ExecutivePay.astro` say
  "frames": change the wording with the loader, after the redesign branch has merged.
- **13F trim (the other half of the queue item): no code needed.** `inst_holdings` holds four
  quarters (3.7 million rows, 917 MB) because the first load ran with `keep_periods` 4. The source
  already deletes everything older than the newest two periods at the end of every run, also when
  every data set is already loaded, and the monthly `form13f-bulk` run of the 20th uses the default
  of 2. So the table trims itself on 2026-12-20. A delete does not shrink the file on disk; the
  space is reused. Not done by hand: an unattended delete of 1.8 million rows is not this run's call.

### Large holders: a mistyped CUSIP number is read as the right one (2026-11-24, scheduled parity run) — queue item (m3)

- **What.** Before the overlap test of `rowsByClass`, a number that cannot be a CUSIP number
  (not nine characters, or its ninth character is not the check digit of the first eight) joins
  the ONE valid number of the same holder and company that is nearest to it, when that is at
  most `TYPO_MAX_DISTANCE` (2) characters away and no other valid number is as near. Its
  statements count with that number, and it can be that number's newest statement. So a slip of
  the keyboard between two statements under the right number no longer makes a second row. No
  migration, no data job change, no new file, no page layout change.
- **Production check first (SQL, 2026-11-24):** 1,021 different numbers on 6,482 statements about
  tracked companies; 8 fail the check (4 of them are 10 characters; one is the word
  "MULTIPLES", used by two funds' holders), on 14 statements. **Only one of the 8 sits beside
  another number of the same holder: Aurora Innovation, Baillie Gifford, 051774907 then
  051774107**, and the overlap test already read that pair as a number that changed, so **no
  row on production changes today**. The Solstice case named in the methodology (BlackRock's
  "SBW2K5V75" between two statements under 83443Q103) is NOT caught: that string passes the
  check digit by chance, as one wrong number in ten does. The rule is a guard for the next slip.
- **Code** (`web/src/lib/schedule13.ts`; tests `scripts/schedule13-typo.test.ts`): `cusipValid`,
  `keyDistance` (differing characters at equal length; 1 when one is the other with one character
  added), `classRows` (rows, plus `changed` and `mistyped` counts), `rowsByClass` (its rows),
  `classNotes` (for the build log). Two numbers that both fail the check are never joined; two
  valid numbers are never joined, however near (Alphabet's two classes are 2 characters apart);
  a tie between two valid numbers is left alone; a holder with a statement that gives no number
  is still never split.
- **Build log** line `[web] large holders (Schedules 13D and 13G): ...` now ends `; N holders with
  a number that changed, M with a mistyped number read as the right one`, and the deploy step's
  `verify-schedule13` line has the same two counts from the CSV with its own copy of the rule
  (`verify-filers` has its own copy for the filer's side). **The two lines must agree after a
  deploy.** Expected on production: 27 and 1 (28 and no second count before).
- **Methodology:** the sentence "it cannot tell a mistyped number from a new one" now says what
  is and is not caught. **Fault found and fixed on the way: the methodology printed the
  "Planned sales" and "Large holders" paragraphs twice** (two `<p>` with one id each; the
  second copies were older versions left by a merge). The older copies are removed, and
  `verify-schedule13` fails if `id="schedule-13"` appears more than once. Branch `redesign/v2`
  already has one copy of each; it will meet this change in its next rebase.
- Guide `ten-percent-owners-and-joint-filings` (`#large-holders`, the point "One holder can
  have two rows"): three sentences, the limit through `ctx.cusipTypoMax`; re-read and accepted.
- The seed's Lockheed Martin has a holder with 539830019 (fails the check) between two
  statements under 539830109: one row.
- Not done: a second look at numbers that pass the check but belong to another company (would
  need a CUSIP reference list, which is licensed data); the same rule for Form 144 (it stores no
  CUSIP).

## SESSION STATE 2026-11-24: presentation redesign (interactive session) — PRs #97 and #102

Peter's brief: make the dense pages easy to use. Presentation only: no URL, title, heading text,
query or structured-data change, and nothing a visitor could see may become unavailable. The full
record is in the repo: `design/system.md` (tokens and patterns), `design/decisions.md` (every choice
made on Peter's behalf, with how to reverse it), `design/page-type-audit.md` (23 page types, faults
measured before, principles applied), `design/home/` (the two homepage directions and the scoring).

- **Stage 1 (#97)** changed type, colour and spacing only. Peter's reaction: "basically the same";
  the point was to reorganise, shorten the long lists and rework the charts. **Lesson: the local
  seed is too small to show a long page. Judge layout on production-sized data** (QA build, or the
  high-volume seed) before calling a layout change done.
- **Stage 2 (#102), "summary first"** (`design/system.md` section 8):
  - Tokens in `global.css`: white ground, no cards, one accent (blue), `--pos`/`--neg` only for
    bought/sold and up/down, spacing `--s-1..8`, four type sizes, two weights, Inter self-hosted.
    Old token names are aliases. Page-family styles: `rd-entity.css`, `rd-stock.css`,
    `rd-people.css`, `rd-hubs.css`, `rd-home.css`, `rd-landing.css`, `rd-prose.css`, `rd-kit.css`,
    `rd-final.css`.
  - Entity pages: identity, facts, answer (two-line clamp), glance tiles with sparklines
    (`lib/glancespark.ts`), a row of compact charts (`Viz` prop `compact`), then **group tabs**
    (`GroupBar.astro`, `PageGroup.astro`): one group shown at a time, "All" shows everything, the
    choice is remembered for the visit. Every group is in the HTML, so search engines, find-in-page
    after "All", row anchors and the verifiers still see every row.
  - **Preview tables** (`.tablewrap[data-preview]`, `scripts/tablecap.ts`): 5 rows, a "Show all N
    rows" button, then a 20-row scroll box with a sticky head. Rows are never removed from the page.
  - **A link to something hidden opens it** (`scripts/reveal.ts`): a hash that targets a row, a
    section in another tab or a closed reference block switches the tab, opens the block and shows
    the row. Anything new that hides content must be taught to `reveal.ts`.
  - `Panel.astro` and the `.panels` 12-column grid for hubs and the home page; `HubFigures.astro`
    figure strips; reference text ("What this table shows", method notes) in closed
    `details.ref[data-remember]` blocks with the heading inside the summary.
  - Home page: route tiles with 12-week sparklines (`HomeTop.astro`, `lib/hometop*.ts`), notable
    trades, the trade map, then panels. A cluster row reads "▲ 6 Bought" (insiders in the cluster)
    and "7 traded" (`tradedLabel`, `withTraded` in `lib/notable.ts`: everyone at the company with an
    open-market purchase or sale between the cluster's first and last trade date).
  - Header 48px with a row-density button (`#densityBtn`); footer shortened.
  - **Top ad:** `BaseLayout` renders the page and inserts the top ad slot after the title block
    (`lib/adplace.ts`, tests `scripts/adplace.test.ts`). A CSS reorder was tried first and caused
    layout shift. Reserved heights are unchanged.
- **Browser storage:** one session-storage key, `stm.ui` (row density, open blocks, expanded tables,
  chosen tab), gone when the tab closes; named on the privacy page. localStorage keys are still
  only `theme` and `stm.screens.congress`. `verify-screener` and `verify-finscreen` allow `stm.ui`.
- **Checks.** `scripts/verify-redesign.mjs <before-dir> <after-dir> [--browser <chrome>]` compares
  two builds page by page: same URLs, titles, headings, JSON-LD, table rows and data blocks; no
  sideways scroll at 390px. Run it against a build of the commit before a layout change. The usual
  gate was green on the seed (astro check 0, 424 unit tests, every verifier, a11y light and dark).
- **After a merge from main, grep the tree for conflict markers before committing**
  (`grep -rIl -E "^(<<<<<<<|>>>>>>>) "`): one commit in this work carried markers in
  `reviewed.json` and a page file.
- **Not done:** on-demand pages (`OdPageView`) have the new structure but no group tabs and were not
  checked in a browser; pages with very little data are mostly their two ad blocks; `flowEntity` in
  `BaseLayout` is now never true (dead code); "N traded" counts sales under a 10b5-1 plan; real
  phones and Safari were not tested (Chromium only).
- **Home charts row (same day, Peter):** "Congress vs. insiders" and the small "Trade heatmap" were taken
  off the home page (both are views of the trade map above them). The row is three charts: buy/sell
  pressure, activity calendar, weekly flow; one column under 720px, three across from 720px. `/congress/`
  and `/insiders/` keep both under "More views". Also fixed: the trade map's summary line made the home
  page scroll sideways by a few pixels between 640 and 799px.
- **AdSense (same day, Peter's yes):** in-page Auto ads (Banner ads) switched off for spotthemoney.com;
  they were filling the new columns and cards. The four labelled slots and the overlay formats stay.

### Exercise sales left out by default; a price check for thinly traded stocks (2026-11-24, interactive session)

Peter asked why insider selling dwarfs buying on the home charts (buying 7.4% of open-market dollars over
30 days) and whether a kind of sale could be hidden by default with a switch to show it. 10b5-1 plan
trades were already out. Production check (tracked companies, last 30 days, open-market, outside plans):
416 of 1,151 sale rows, $1.2B of $4.7B, were sales of shares from options exercised the same day. Taking
them out moves the buying share from about 7.7% to about 10%; most of the remaining tilt is real (pay in
stock, fund exits), and the guide `insider-buying-vs-insider-selling` says so.

- **Exercise sale** (`web/src/lib/exercise.ts`, tests `scripts/exercise.test.ts`): a Form 4 code S row
  whose own filing has a code M or X row on the same trade date. Marked on `Txn.exerciseSale` by
  `markExerciseSales` in `flagship.ts` and `market-model.ts` (not on the on-demand pages, which have no
  charts of this kind). The whole row is marked even when more shares were sold than exercised. Code C
  (conversion) does not count.
- **Where it applies:** `isSignal` (`vizdata.ts`) leaves exercise sales out, so the buy/sell pressure,
  activity calendar, weekly flow, tape and headline tiles drop them; the trade map has a switch "Option
  exercise sales: No exercise sales / With exercise sales" (`data-seg="ex"`, hash key `ex=include`,
  default exclude), and `trade-cross.json` follows the default. Every table, CSV, feed, the notable feed
  and the home leaderboards are unchanged (they list or rank what was filed).
- **Packed heatmap rows:** field 8 is now flags (1 = 10b5-1 plan, 2 = exercise sale); `unpack` and the
  verifier's own unpacker read the bits. A row with both is 3.
- **Price check for thinly traded stocks** (`priceUnusable` in `shared/src/tradevalue.ts`, tests
  `scripts/weakref.test.ts`): the fifty-times-the-median rule failed when a stock has only a few trades,
  because the bad rows were the median (SPPL: three sales with the row total in the price box, one of
  them "$51B"; it reached the home feed's large sales and leaderboards through the market slice). Now,
  for a stock with fewer than 5 open-market rows (`WEAK_REF_ROWS`), a stock row stating more than
  $100,000 a share, or a price that times shares outstanding exceeds $500B, gets no dollar value (listed
  as filed). **Follow-up the same hour:** the first deploy's build log showed the company-value test also
  hit real low prices of foreign issuers whose shares outstanding are in ordinary shares (Akari grants at
  $3 to $13, two RITE exercises) and a Wells Fargo code J row at $1,000; it now applies only above $100 a
  share and to codes P, S, D, F (`IMPLIED_TEST_MIN_PRICE`, `IMPLIED_TEST_CODES`). Production before the
  follow-up: 12 P/S rows by the first check, 63 rows of any code in the build log; all remaining catches are
  mistakes (Mizuho in yen, Infosys and Wipro in rupees, totals in the box). First check: 12 rows, all mistakes (SPPL, REEMF, MYNZ, SCTH, REBN, and INFY and
  WIT rows in rupees). `refStatsMap` (txnbuild) gives the row count; the static build reads
  `company_size.shares_outstanding`; the on-demand pages count rows on the page and apply only the
  per-share ceiling (no migration). LONA, also reported, was already caught by the old rule.
- **Build log:** `[web] prices not used (tracked|market): N Form 4 stock rows ...: SPPL 3, ...` and
  `[web] exercise sales (tracked|market): N of M open-market sale rows ... $X of $Y`. SQL for the
  exercise line: code S, side sell, not 10b5-1, filing has an M or X row on the same `txn_date`.
- Methodology: `#price-check` (in the values paragraph) and `#exercise-sales` (flags list). Guides
  re-read and accepted: the eight that cover the changed files; three gained wording, `how-to-use-the-trade-map`
  a filter row and two labels.
- Seed: NVDA filing `0001045810-26-000104` is an exercise and sale (an M row is added on the same date).

### Show more by default (2026-11-24, Peter)
- The 3 and 12 month table on stock pages (static and on-demand) is `data-nocap`: all 11 rows show, no
  "Show all" button.
- The home notable feed previews 12 rows at every width (`PREVIEW_ROWS` and `PREVIEW_ROWS_PHONE` in
  `lib/notable.ts`, one `nth-child(n+13)` rule in `rd-home.css`; the phone rule is gone). Guide
  `how-to-use-the-trade-map` says twelve.

### Military parts orders from nsnexplorer.com (2026-11-24) — Peter: "integrate in a nicely designed manner", "a live connection"

- **What.** Company and stock pages (Washington group, after grants) carry "Military parts orders
  (Defense Logistics Agency, last 12 months)" (`web/src/components/MilitaryOrders.astro`,
  `section[data-dla]`, anchor `#parts-orders`): three headline figures, order value by month,
  "Parts ordered most" (25, previewed at 5) and "Latest orders" (25), the supplier codes counted
  and how each matched, links to nsnexplorer.com (dashed NSN, CAGE) and to each DIBBS record.
  Methodology `#parts-orders`; a section and a FAQ in guide `federal-contracts-usaspending`
  (shown only when orders were read: `ctx.dlaShown`).
- **Live read, no copy.** The build reads nsnexplorer's Supabase project (`slprnvtdgzmpeqsmemgq`)
  through `NSN_DATABASE_URL` (GitHub secret; Session pooler, port 5432, SSL required), login `stm_reader`:
  NOINHERIT, read-only by default, 120 s statement timeout, select on `pub.contract_actions`,
  `pub.suppliers`, `pub.nsns` only. Never grant it `ops` or the account tables. `deploy.yml`
  declares the secret and every caller (ingest, Congress PTR, publish, backfill) passes it;
  `qa.yml` reads it too; `check-build-secrets.mjs` checks its password is not in the output.
  Without the secret, or if the read fails, the section, methodology paragraph and guide section
  are left out and the build goes on (`lib/dla-build.ts`, own try/catch in `flagship.ts`).
- **Window.** nsnexplorer's daily DIBBS record really starts in **July 2026** (60k–100k records a
  month since; a few dozen stray older records before). The window is 365 days back or the first
  month holding 20% of the busiest month's records (`coverageStart`, `windowStart`), whichever is
  later; headings say "since July 2026" until a full year exists (`windowLabel`), then "last 12 months".
- **Rules** (`web/src/lib/dla.ts`, pure; tests `scripts/dla.test.ts`): rows are DIBBS records
  (`raw ? 'cage'`) in the window, never after today, obligation > 0. **An order is a record with
  a delivery order number, or one whose PIID's ninth character is not D, G or A**: base contracts
  and agreements are posted with their ceiling (one respirator-cartridge contract reads $60B).
  Supplier → company: (1) same name under `orgKey` (normalizeOrgName, " DIV "/" DBA " cut,
  "/DE/" suffixes dropped), unique; (2) prefix of a company name of 2+ words and 8+ characters,
  longest wins; (3) `SUBSIDIARIES` (hand-checked: Sikorsky→LMT, Collins/Hamilton Sundstrand/
  Raytheon/Pratt & Whitney→RTX, Bell→TXT, Aviall→BA, Electric Boat/Bath/Gulfstream→GD, Newport
  News/Ingalls→HII, Oshkosh Defense→OSK, AAR units→AIR, L3→LHX, GE Aviation→GE, Medline
  Industries→MDLN; LORD exact→PH). `NOT_THE_COMPANY` blocks a same-name false match (VIKING).
  **Add to either list only after checking the supplier list by hand.** Matched against
  companies with a static page only (the on-demand pages show nothing).
- **Coverage measured 2026-11-24** (12 months, tracked companies): $1.89B of $17.57B of orders
  matched to 47 companies (RTX $484M, BA $294M, NOC $216M, LMT $186M, PSX $165M, PH $128M ...).
  The rest are mostly small suppliers with no listed parent, or CAGE codes with no name (6HW96
  alone $793M). The page says the figures are a floor.
- **Build log:** `[web] military parts orders (DLA via nsnexplorer): N supplier codes with orders
  in 365 days, M matched to C companies; O orders, $V M; newest order D; top (orders/value): ...`.
- **Verifier:** `node scripts/verify-dla.mjs <base> [--db <nsn url>] [--require]` (reads stock and
  company sitemaps; recounts each panel from the database by its CAGE codes with its own SQL).
  Local stand-in: `scripts/seed-nsn-local.sql` into a database `nsn` (reseed does it).
- **Rebuild trigger.** nsnexplorer's `ingest-daily.yml` gained a job `notify-spotthemoney` (after
  the DIBBS load) that dispatches spotthemoney's `deploy.yml` with secret `STM_DISPATCH_TOKEN`
  (fine-grained token `nsnexplorer-dispatch-spotthemoney` on pfouge/spotthemoney, Actions read and
  write, **expires 2027-11-24**: renew it before then). Without the secret it only warns.

### Tiles count holders and companies, not table rows; the methodology's two repeated paragraphs removed again (2026-11-25, scheduled parity run) — queue item (r2)

- **What.** The "Large holders" tile on stock and company pages now reads the number of different
  holders (`holderCount` in `web/src/lib/schedule13.ts`), and the "Large holdings reported" tile on
  stock, company and insider pages the number of different companies (`holdingCompanies`). Both
  counted table rows, so a holder that reports on two classes of shares was counted twice in the
  tile while the sentence above the table counted it once. `ReportedHoldings.astro`:
  `data-companies` is now companies and a new `data-rows` is the rows; `LargeHolders.astro` gained
  `data-rows`. No migration, no data job change, no new file.
- **Verifiers.** `verify-schedule13` reads the "Large holders" tile on every page it checks and
  compares it with the holders it counts from the CSV; `verify-filers` does the same for "Large
  holdings reported" and companies. Their last lines end `N "Large holders" tiles read, M of them on
  a page with more rows than holders` and `N tiles read, M of them on a page with more rows than
  companies`: **after a deploy, read both lines; a failure names the page.**
- **Found on the way: the methodology printed the "Planned sales" and "Large holders" paragraphs
  twice again.** PR #101 removed the older copies; the redesign's second pass (#102) brought them
  back without their ids, so the id count in `verify-schedule13` did not see them. Removed again.
  `verify-schedule13` and `verify-form144` now count the paragraph's heading as well as its id.
  **After a merge of a long-lived branch, run
  `grep -o '<p[^>]*><strong>[^<]*</strong>' web/src/pages/methodology.astro | sed 's/<p[^>]*>//' | sort | uniq -d`
  (it should print nothing).**
- Guide `ten-percent-owners-and-joint-filings` (one sentence in the point "One holder can have two
  rows") and methodology `#schedule-13` (one clause) say the tile counts holders. `what-is-form-4`
  re-read, unchanged.
- **(r1) needed no change:** the 11 `verify-campaign` findings on member pages are gone since the
  redesign (deploy of 2026-11-25: `verify-campaign: 5070 checks pass, 0 failures`).
- Run notes: never start a second `gate.sh` while one runs (it happened again: the first one's
  last steps wrote a false `rc=1 v-a11y` and an early `GATE DONE` into the new summary). The first
  `reseed.sh` of a fresh workspace must run AFTER `npm ci` (the migration script needs the
  `postgres` package).

### Executive pay: figures from proxy statements are shown; a year with several people keeps every figure apart (2026-11-26, scheduled parity run) — queue item (m2b)

- **What.** "Executive pay, as filed" (stock and company pages), `/executive-pay/`, the pay column of
  the financials screener and `executive-pay.csv` now read two tables: `exec_pay` (XBRL frames) and
  `exec_pay_proxy` (each company's own proxy statement, stored since PR #99). No migration, no data
  job change, no new file. Production before the change: 394 companies with figures; expected
  after: 821 of about 1,000 (SQL, 2026-11-26).
- **Rules** (`mergePay`, `proxyFigure` in `web/src/lib/execpay.ts`; tests
  `scripts/execpay-merge.test.ts`; the loader `loadPay` in `execpay-build.ts` reads the proxy table
  in its own try/catch, so a database without it still shows the frames figures):
  - Per measure and fiscal year: the frames figure when there is one; otherwise the proxy
    statement's. Checked on production first: where both have a figure 4,880 of 4,888 are equal,
    and the 8 that differ are one company's figures rounded to thousands in the proxy file, so
    frames wins.
  - A proxy row filed without a person is the figure. Rows filed per person (`dimensioned`): **a
    zero among them is an empty line of the table** (a proxy statement repeats every person's line
    in every year and fills the years a person did not hold the post with zero: 740 such lines on
    production) and is left out; one figure left is the year's figure; all zero is a figure of zero.
  - **Two or more left: the year has several principal executive figures** (the post changed
    hands: 403 company years of 302 companies on production, 96 of them the newest year). They go
    in `PayYear.each[measure]`, largest first, and `values` has NO entry for that measure, so the
    glance tile, the list's sort and size filter and the financials screener's pay column never
    read one of them as "the" figure. Never added together, never named (the table stores no
    person). **The two lines of a year are each ordered by size on their own** (`seq` is per
    measure, not per person), and every note says so.
  - Marks ("a": $1 billion or more, or a total under $1,000) apply to figures inside such a cell.
    Nothing is held back, as before. Known on production: StandardAero's proxy figures are a
    thousand times too large (filed in thousands) and show marked; Tesla's and NuScale's large
    figures were already shown from frames.
- **Pages.** `ExecutivePay.astro`: a several-figure cell is `td.pay-each[data-each="a;b"]` with one
  `span.pay-one[data-one]` per figure, the mark "b" (`data-pay-each-mark`) and one note
  (`p[data-pay-each-note][data-cells]`, `PAY_EACH_NOTE`). `/executive-pay/`: such a row shows a
  count ("2 figures", `td[data-each]`, linked to the company page's section), a sentence over the
  table (`p[data-pay-each-count]`) and a paragraph in "What this table shows". The data file's rows
  have two optional entries at the end (how many figures for the total and for actually paid); the
  top-level layout is unchanged. `PAY_CAVEAT` and `payCoverageSentence` no longer say a company
  with two principal executives can be missing.
- **CSV.** `executive-pay.csv` gained four columns at the end: `peo_figures` (0, 1 or more),
  `peo_total_each`, `peo_actually_paid_each` (semicolon-separated, largest first, only when more
  than one; the single-figure column is then empty) and `read_from` (frames, proxy, both). The
  list's own download gains `peo_figures` only.
- **Build log** line `[web] executive pay (Pay Versus Performance): F frames rows and P
  proxy-statement rows read; C measure and year cells for N companies ...; sources: a figures from
  frames, b from proxy statements, c companies only from proxy statements; several principal
  executive figures: d cells in e company years of f companies, g of them in the newest year; h
  zero lines left out`. Expected on production (SQL, 2026-11-26): 4,950 and 17,215 rows; 15,648
  cells for 821 companies; 4,950 / 9,897 / 427; 801 cells in 403 years of 302 companies, 96 newest;
  740 zero lines. The last line of `verify-execpay` (in the deploy's warning-only step) prints
  companies, proxy-only companies and the several-figure counts from the CSV: **the two must
  agree after a deploy.**
- **Verifier.** `verify-execpay`: the four new columns against its own rules; every several-figure
  cell on sampled pages (figures, order, marks, never the sum), the note and its count; the list's
  count cells, sentence and data file; the methodology's wording. It always reads up to six
  companies with such a year. The seed has the cases (Microsoft, Lockheed, NVIDIA, Palantir).
- Methodology `#executive-pay` (two sources; `#executive-pay-several`), guide
  `executive-pay-pay-versus-performance` (a paragraph in `#site`, `#limits` rewritten, one FAQ; the
  coverage share comes from `ctx.payCoverage`). `how-to-cite-and-reuse` re-read, unchanged.
- **The Write tool again turned `—`-style escapes in a new test file into the real
  characters**; fixed with a script that builds the backslash with `chr(92)`.
- Not done: the list does not print the figures of a several-figure year (a count and a link);
  no way to tell which person a figure belongs to (would need the reader to store an order key
  per person, never a name); nothing on the on-demand pages; a held-back rule for figures that
  are plainly in the wrong scale.
- **First production build (deploy 45731070298): the build log equals the SQL prediction on
  every number** (4,950 and 17,215 rows; 15,648 cells for 821 companies; 9,897 from proxy
  statements; 427 proxy-only companies; 801 cells in 403 years of 302 companies, 96 newest; 740
  zero lines). `verify-execpay` reported 32 findings of 39,113, all one fault of the verifier:
  a `peo_actually_paid_each` list whose first figure is negative starts with "-", so the CSV
  writer's formula guard puts an apostrophe before it (16 rows on production), and the verifier
  read that as not a number. The pages were right. Follow-up: the verifier undoes the guard
  and checks it against the sign of the first figure, the column note says so, and the seed has
  such a list (Microsoft, year ending June 30, 2025). **A seed case should put the awkward value
  FIRST in a list as well as later.**

### Lobbyist contribution files cut into parts; three freshness data dates (2026-11-27, scheduled parity run) — queue item (m1), LD-203 half

- **Fault.** The LD-203 catch-up finished on 2026-11-26 (`senate_lda_contributions` `catch_up_complete`), and
  `lobbyist-contributions-2025-mid-year.csv` grew to 26.9 MiB. Cloudflare refuses any asset over 25 MiB, so the
  closing deploys of that day's ingest and Congress runs failed at upload (the site stayed on the 18:40 UTC build).
- **Rule** (`writeCsvFiles` in `web/src/lib/lobbygifts-build.ts`): a year that fits in `CSV_MAX_BYTES` (15 MiB) is one
  file; otherwise one file per half-year; a half-year past the limit now rolls into `...-part-1.csv`, `-part-2.csv`
  (filing order; a filing can straddle two parts). `CsvFile.part` carries the number; the downloads title says "part N".
  `STM_LOBBY_CSV_MAX_BYTES` lowers the limit for tests only (1500 on the seed gives five parts).
- **Verifiers.** `verify-lobbycontrib` and `verify-hubs` matched only `lobbyist-contributions-<year>.csv`, so a split year
  read as "dataset empty". Both now take every lobbyist-contributions file the downloads page lists;
  `verify-lobbycontrib` also checks each is under 25 MiB.
- **Freshness.** `scripts/freshness-check.mjs` has data dates for LD-203 (`max(posted_at)`, 21 days), 8-K events
  (`max(filed)`, 6 days) and roll-call votes (`max(voted_at)`, 45 days). Outside spending and assistance are still by run.
- Guide `how-to-cite-and-reuse` names the split (re-read, accepted); `lobbying-disclosure-reports` re-read, unchanged.

### Outside spending shown in full; three fixes from its first full build; assistance budget (2026-11-28, scheduled parity run) — queue item (m1), outside-spending half

- `fec_independent_expenditures` reported `catch_up_complete` at 19:31 UTC on 2026-11-27 (79,391 rows). Its first full build
  (deploy job 140704692999) printed 58 `verify-outside` and 90 `verify-lobbycontrib` findings; read, they were three things:
  - **A candidate's label came from whichever row came first**, so the page and the verifier (different row orders) printed
    different spellings ("OSSOFF, T. JONATHAN" / "OSSOFF, JON"). Now `mostCommon` in `web/src/lib/outsidespending.ts`: the
    name, office, state, district and party most counted rows give, ties alphabetical.
  - **Totals were float sums**, so the order rows were added in moved a total by a dollar. Now `addCents` (whole cents).
  - **Typing mistakes:** 16 notices for one candidate state $500 million to $9 billion each (largest real one on record
    $28.3M) and put that candidate at the top with "$18,000,000,500". `OUTSIDE_AMOUNT_MAX` ($100M): such a row is listed as
    filed and enters no total; CSV column `amount_out_of_range` added at the END; build log counts them; methodology
    `#outside-spending` and guide `campaign-donations-fec-data` (`ctx.outsideAmountMax`) say so.
  - `verify-lobbycontrib` lacked the page's first-name-plus-last-name rule ("Katherine Clark" for "Katherine M. Clark") and
    flagged "two people in one field" rows the payee rule matched. Both fixed in the verifier; the page rule is unchanged.
- `deploy.yml` warning step now prints every failed check (grep for ✗, up to 150) instead of the last 60 lines, which hid 88.
- Freshness: `fec_independent_expenditures` has `dataDays: 30` on `max(spent_at)`. Watch it at the cycle change in January.
- `usaspending_assistance`: the tracked-companies pass now runs in FULL sweeps only (`ASSISTANCE_RECENT_COMPANIES=1` puts it
  back). Production: 6 of ~400 companies with awards over 400 days, none in five daily passes, yet it used the whole
  30-minute budget daily (~1,150 requests), ended `partial` every day and never reached the last ~110 companies by name.
  Stats `company_pass`. No web wording changed (the methodology already says the companies are matched, not how often).

### Saved screens on the company financials screener (2026-11-29, scheduled parity run) — queue item (n3)

- `/company-financials/` has "Save this screen" under "Download these rows", as the Congress screener does: a name
  and the view's address (filters, columns, sort order, rows per page; never the page number) under **its own
  localStorage key `stm.screens.financials`** (`FIN_SAVED_KEY`), at most 20. No migration, no API, nothing sent.
- **The site's localStorage keys are now `theme`, `stm.screens.congress`, `stm.screens.financials`.** The privacy page
  names both keys (`BASE_UPDATED` 2026-11-28, pinned in `scripts/unsubscribe.test.ts`). A third screener's key needs
  the privacy sentence widened first.
- Code: `savedRules(addr)` in `web/src/lib/savedscreens.ts` is now generic over a screener's `isView`/`parse`/`write`;
  the Congress exports are unchanged wrappers; `web/src/lib/finsaved.ts` binds it to `parseFinHash`/`toFinHash`.
  Stored text goes through the screener's own reader, so a Congress address, an unknown value or a sort the column
  set cannot show is dropped. Browser code in `web/src/scripts/finscreen.ts` (`initSaved`, `renderSaved`).
- Page `#saved`, methodology `#financials-screener` and guide `what-is-form-4` (covers `finsaved.ts`, label
  "Save this screen") say it. `verify-finscreen` checks storage contents, no request on save, markup as text,
  order, opening, replace, remove, junk entries, the limit, storage refused and the privacy wording.

### Google recovery fixes (2026-11-29, interactive session) — branch `google-recovery-2026-12`

Google cut impressions from about 760 a day to about 9 on 2026-10-25; the hubs are "Crawled, currently not indexed"
and Google chose http://www copies of some pages. Peter's decision: keep every page indexable, re-check on
2027-01-31, noindex thin pages then if impressions are still under about 200 a day. Peter is adding a Cloudflare
rule that 301s www and http to `https://spotthemoney.com` (prerendered pages never reach the middleware).
- **Hub links:** already complete; nothing added. All three hubs are in the header menus and footer headings
  (`lib/nav.ts`), and every insider, member and stock profile, prerendered and on-demand, breadcrumbs to its hub.
- **`verify-live.mjs` section 5:** against the apex or www only, `https://www.` and `http://` copies of five paths
  (one with a query) must 301 to the same path and query on the apex. Logic in `scripts/lib/canonical-redirect.mjs`,
  tested in `scripts/canonical-redirect.test.ts`. `live-check.yml` fails until the Cloudflare rule is live.
- **`dataCatalogLd`:** each entry is a reference by `@id` (`<path>#dataset`, as `datasetLd`) with name, url, a
  one-line `description`, a short `creator` and `license` (Google does not follow the @id to the other page). The
  home page's JSON-LD lives in `web/src/lib/home-catalog.ts`; `scripts/home-jsonld.test.ts` checks every Dataset
  node in it. Not done: `datasetLd`'s `isBasedOn` source entries are still bare `Dataset` nodes (name and url only)
  on every hub page.
- **Merged as PR #117 and live (deploy #168).** Peter's Cloudflare rule "Canonical host: www and http to https
  apex" (Rules > Redirect Rules; expression `(http.host eq "www.spotthemoney.com") or (not ssl)`, dynamic
  `concat("https://spotthemoney.com", http.request.uri.path)`, 301, query string kept) is on; `verify-live`
  checked 10 redirects. Rich Results Test on the home page: 9 valid Dataset items.

### Market company pages listed in the sitemap no longer redirect away (2026-11-29, interactive session)

- **Fault.** `market-companies.xml` listed `/companies/alliancebernstein-holding-l-p/`, `/companies/figma-inc/`
  and `/companies/ltc-properties-inc/` (the three companies migration 0041 meant to keep a company page: their
  one ticker has a static page for something else). The Worker redirected all three to that ticker page anyway:
  `companyTicker` fell back to "the one ticker all securities carry" when `od_company` answered `homeTicker`
  null. `/stocks/ltc/` is Litecoin, not LTC Properties; `/stocks/fig/` and `/stocks/ab/` are Congress records of
  the ticker with no company, so the companies' insider rows were on no page. `verify-live` failed on all three.
- **Rule** (`web/src/lib/odticker.ts`, pure; `lib/server/odsource.ts` re-exports it): the database decides.
  `homeTicker` null means the company keeps `/companies/<slug>/`; only an answer with no `homeTicker` key (from
  before 0041) falls back to the sole ticker. Tests in `scripts/onepage.test.ts` (the old test of `soleTicker`
  had always returned early: the module needs the Worker runtime).
- **Verifiers.** `verify-od-fold` has a fixture company whose only security is `PLTR` of type other (36 checks).
  `verify-od` checks that a company with no home ticker answers 200, and its list of market tickers now leaves out
  tickers with an active security, as `lib/market.ts` does (NVDA and PLTR were counted). On the local rig its 10
  remaining failures are the known parity differences on tracked NVIDIA rows (the on-demand pages do not apply the
  ticker-owner rule of `lib/issuer.ts`).

### Measurement: GA4 key events, content groups, internal traffic, no bot hits (2026-11-29, interactive session) — branch `measurement-2026-12`

Peter, 2026-11-29: measurement before any new product work. Every new dataset has an 8-week gate (its pages must
draw human visits within 8 weeks or its thin pages are noindexed); GA4 content groups are how it is read.
- **Events, one helper.** `web/src/lib/track.ts` (pure) is the only place a GA4 event is sent; `web/src/scripts/track.ts`
  (loaded by BaseLayout) wires it: a capture-phase click listener sends `csv_download` (file: the path of a .csv on
  this site, or the name of a file a screener builds in the browser) and `filing_outbound` (source: sec, house,
  senate, lda, fec, usaspending, by host); the Share menu sends `share` (method: copy_link, copy_citation,
  copy_text, embed, image, native, tiktok, or the network; page_type). `signalClick`, `weeklySignupStart`,
  `weeklySignupDone` are exported for features not built yet. **Never call gtag("event") anywhere else**
  (`scripts/track.test.ts` fails on it). The helper does nothing without gtag or with navigator.webdriver true.
- **Privacy page changed first** (BASE_UPDATED 2026-11-29): it had promised GA records no shares or downloads; it
  now says what is counted (button and kind of page, file name, agency) and that the link, recipient and text never
  are, and names the `stm_internal` cookie. Enhanced measurement's outbound clicks and file downloads stay OFF.
- **content_group** from `web/src/lib/pagetype.ts` (address to home, insider, member, stock, company, lobbying,
  contracts, donations, rates, guide, hub, market-insider, market-stock, other); OdPageView passes `onDemand`.
  BaseLayout writes `<html data-page-type>` and the GA config's `content_group`. **A new page file must be added to
  `scripts/pagetype.test.ts`** (the test fails otherwise).
- **Internal traffic.** `/internal/` (noindex, no ads, linked from nowhere, in no sitemap) sets or clears
  `stm_internal=1` (400 days; `lib/internal.ts`). While set, the snippet sends `gtag("set", { traffic_type:
  "internal" })` and puts it in the config. GA4 admin: a data filter on traffic_type=internal.
- **Bots.** With navigator.webdriver true the snippet queues the consent defaults (AdSense reads them) and nothing
  else: no gtag, no gtag.js (now injected by the snippet). Every Playwright verifier therefore loads no GA at all.
  `scripts/analytics.test.ts` runs the snippet as written in node:vm.
- Checked on the local build in headless Chrome with the automation flag off: every event and parameter in
  dataLayer, content_group per page, traffic_type while the cookie is set. The workspace cannot reach Google, so
  hits at /g/collect and DebugView are to be read on the live site after deploy.

### Dataset structured-data errors (2026-11-29, interactive session) — branch `dataset-errors-2026-12`

Search Console > Datasets still showed 38 invalid items in two issues after the home page's catalog was fixed.
Peter runs "Validate fix" on both once this is live; recovery check date stays 2027-01-31.
- **Source entries are CreativeWork** (`datasetLd` in `web/src/lib/seo.ts`). `isBasedOn` entries were typed
  `Dataset` with name and url only, so Google counted "SEC EDGAR Form 4 filings" and the like as datasets of
  their own and flagged each for description, creator and license (issue: Missing field "description"). Now
  `{"@type": "CreativeWork", name, url}` (schema.org's range for isBasedOn is CreativeWork, Product or URL;
  Google's Dataset page names isBasedOn without a form). Every caller (stock, on-demand, hub, committee,
  industry, lobbying-issue, rates and screener pages) goes through this one helper; no page builds its own.
- **/downloads/ descriptions of 50 characters or more** (issue: Invalid string length in field "description";
  17 of 56). A file's `about` is its Dataset description there. The short ones were the period files:
  `insiderTradesAbout(label)` and `outsideSpendingAbout(label)` in `web/src/lib/downloads.ts` now say source,
  row and period in full ("One row per transaction an officer, director or 10% owner reported on SEC Form 4,
  disclosed in 2026 Q4."); `periodWords` also fixes "disclosed in before 2025 Q1". The same text shows on the page.
- **/downloads/ JSON-LD** moved to `web/src/lib/downloads-ld.ts` (`downloadsLd`, pure). Each Dataset node gained
  `url` (the page section listing the file, `/downloads/#<group>`); otherwise unchanged.
- **Test** `scripts/dataset-jsonld.test.ts`: every Dataset node on the home page, /downloads/, a stock page and
  /insiders/ needs name, description of 50 to 5,000 characters, url, creator and license, and isBasedOn entries
  must be CreativeWork. Part 1 uses the builders; part 2 reads the built pages in `web/dist/client` and runs only
  when that build is newer than the JSON-LD code (so: build, then run the test again). Checked to fail on the old
  code.
- To do after deploy: Rich Results Test on /stocks/hgty/ and /downloads/, then Search Console > Enhancements >
  Datasets > "Validate fix" on both issues.

### EDGAR index fallback: the three daily-index sources no longer freeze silently (2026-12-12, interactive session) — branch `fix/edgar-full-index-fallback`

- **Fault.** The SEC published no daily index files after 2026-12-04 (`daily-index/2026/QTR4/index.json`
  listed master.20261201–1204 only; later day files answer 403, the SEC's answer for a missing file). The
  walk of `sec_form4_index`, `sec_form144` and `sec_schedule13` read only the days `index.json` named, so
  every run re-read 12-03 and 12-04, found nothing new and ended "success" (ingest_runs 1600–1750). The
  quarterly full index (`full-index/YYYY/QTRn/master.idx`) was complete throughout. The freshness check's
  6-calendar-day allowance only tripped on 12-11, and the ingest run was already red for
  `usaspending_assistance`, so nothing new showed.
- **One module for all three:** `ingest/src/lib/edgar-days.ts`. Every weekday from the resume point to today
  (Eastern date) is planned, not only listed days. Per day: daily file if listed and readable; else the full
  index (fetched at most once per run and quarter, streamed line by line, only kept forms held; strings are
  copied out of the stream chunks because V8 slices keep their parent alive); else holiday
  (`scripts/lib/sec-calendar.mjs`: federal holidays by rule + `EXTRA_CLOSURES`); else `pending` for 3 business
  days (nothing stored, run not failed), then `error` (run `failed`, message names the days and says to add an
  EDGAR closure to `EXTRA_CLOSURES` if that is what it was). Today is always pending. The resume point
  (`Through`) moves only over complete days. Days taken from the full index are re-read for 5 business days
  (`stats.full_days` of recent runs → `recentFullDays`), so late lines are stored once.
- **Form 4 only:** after the grace, every tracked company's submissions JSON
  (`data.sec.gov/submissions/CIK##########.json`, `filings.recent`) is read once per 20 hours for the error
  days (`form4FromSubmissions`); market-only filings wait for an index. A **cross-check** compares days read
  from a daily file with the full index whenever the run fetched it anyway, storing what the daily file lacked.
  Stats: `index_used`, `day_sources`, `full_days`, `pending_days`, `error_days`, `holiday_days`, `per_day`
  (listed / had / inserted / quarantined / full_4 / full_4a / full_listed / crosscheck_added), `recheck_added`,
  `crosscheck_added`, `backup_*`, `index_fetch`. `SEC_INDEX_FULL_FROM=YYYY-MM-DD` forces full-index reads from
  that day (manual completeness checks). Still form type exactly `4` (4/A lines are counted, not stored).
- **Monitoring:** `freshness-check.mjs` judges the three sources by business days (`dataBusinessDays: 2`,
  newest market-scope Form 4 / newest 144 / newest 13D-G filing date). New `--issues` (ingest.yml's freshness
  job, `issues: write`): one GitHub issue per STALE/FAILING source, "Data source stale: <label> [<code>]",
  updated each run, closed when OK (`scripts/lib/source-alerts.mjs`). The IIF `get_data_health` tool lives in
  the IIF project and is not changed here; it lists failed runs, which the error state now produces.
- **Tests (fakes only):** `npx tsx --test ingest/src/lib/edgar-days.test.ts` (15, incl. a 60 MB index: max
  ~216k characters held, 18 MB kept), `scripts/freshness.test.ts` (5), the three sources' own tests, and
  `DATABASE_URL=<local throwaway> node scripts/verify-edgar-fallback.mjs` (Postgres + `fake-edgar-index.mjs`:
  full fallback, cross-check, recheck once, pending, error + submissions backup, holiday).

### Three write faults that lost filings, and USAspending bodies cut short (2026-12-12, interactive session)

- **Form 4 dates with a time-zone suffix.** Filer agent 0001477932 writes `<value>2026-12-02-05:00</value>`
  (allowed by XML Schema). postgres.js serialises a date parameter with `new Date(x).toISOString()`, which
  throws "Invalid time value", so the whole filing was quarantined (52 since 2026-11-16, 2 in September).
  `isoDateOnly` in `sec_form4.ts` keeps the leading YYYY-MM-DD when it is a real calendar date, else null.
- **Two insiders with one name** (tracked path): the insert used the name slug alone and failed on the unique
  slug ("person upsert failed (likely slug collision)", 3 filings). A new person whose slug another CIK holds
  now gets `-<cik>` appended, as the market path already did. A person on file keeps its slug.
- **Re-reading lost filings:** `form4-index.yml` has a `full_from` input (passed on when it chains), which
  sets `SEC_INDEX_FULL_FROM`: every weekday from that date is read again from the quarterly full index and
  stored filings are skipped. Run with `full_from=2026-10-01` after any write fix of this kind.
- **`usaspending_assistance` failed every run from 2026-12-06 ("terminated").** USAspending answered HTTP 200
  and then cut the body (seen in a browser: a 650 KB direct-payment page stopped at 325,960 bytes; the same
  request again was whole). `fetchJson` (`lib/http.ts`) now reads the body inside the retry: a body cut
  mid-stream or a JSON body that does not parse is asked again (3 times), then `BodyCutError`. The job's
  `searchPage` then asks for the same rows as 4 pages of 25; a sub-page still cut is skipped and counted
  (`bodies_cut_split`, `subpages_skipped`). Five failures in a row still fail the run.
  Tests: `ingest/src/lib/http-body.test.ts`; fake `FAKE_CUT_CODE` in `scripts/fake-usaspending.mjs`.

### Employer gifts to Congress, stage 1: FEC employer totals stored, not shown (2026-12-13, interactive session) — PR #126

Plan and Peter's decisions: Project doc `claude/employer-gifts-plan.md` (top 20 from companies with a page;
automatic SEC-name match plus a checked alias list; FEC election cycle; principal + JFC + leadership PAC;
hub page `/employer-gifts/`, sections on company and member pages).
- **Migration 0043**: `member_committees` (principal seeded from `committees.person_id`; leadership via FEC
  sponsor candidate ids; JFCs from each principal committee's `jfc_committee`; `members_in_jfc` > 1 is never
  credited), `employer_gift_totals` (employer string as the FEC returns it), `employer_gift_checked`. RLS on,
  no API grants, `site_build` reads. Next free migration number: 0044.
- **Sources** `fec_member_committees`, `fec_employer_totals` (`/schedules/schedule_a/by_employer/`, current
  cycle, 100 a page, `FEC_EMPLOYER_MAX_PAGES` 40 then status `capped`, 35-minute budget, shape guard, one-time
  `employer=GOOGLE` probe in `stats.employer_filter_probe`). Key `FEC_API_KEY_EMPLOYER`, else `FEC_API_KEY`.
  Own matrix group `employer-gifts`. Fake `scripts/fake-fec-byemployer.mjs`; verifier
  `scripts/verify-employer-gifts.mjs <local-db>` (44 checks).
- **Unproven until the first live run** (api.open.fec.gov unreachable from the sandboxes): the by_employer
  shape; whether `/committees/` results carry `sponsor_candidate_ids` (warning `leadership_shape_warning` if
  not); whether the employer filter is exact. Read `stats.capped`, `employer_filter_probe`,
  `leadership_links` and JFC counts after the first run.
- Next: stage 2 (name join, checked alias list, targeted pass for capped committees, resume a capped or
  budget-stopped committee from its last page), then the hub page and sections.

### Employer gifts: JFC links from the JFC side, and a catch-up chain (2026-12-13)

- **Proven live today:** `GET /v1/committee/{id}/` does not carry `jfc_committee` (294 principal committees asked,
  key seen 0 times), so the 0043 JFC pass found nothing. `GET /v1/committee/{id}/history/{cycle}/` returns
  `results[0].jfc_committee` (key always present, `[]` on a member's own committee); on a JFC's own record it lists the
  participants (`joint_committee_id`, `joint_committee_name`), e.g. C00915942 COOPER OSSOFF VICTORY FUND lists
  C00718866 (Ossoff), C00913566, C00165688, C00041269. `/committees/?designation=J&cycle=2026&per_page=100` lists the
  JFCs (count 1347 for 2026; list results carry no `jfc_committee`). Leadership links already worked (500 links).
- **Migration 0044** (`jfc_participants`, `jfc_checked`): participants per JFC, participant committee and cycle, and when
  each JFC was last read (`ok`, `not_found` for a 404, `no_record` for an empty answer). Closed to anon and
  authenticated, `site_build` may read. It deletes any `member_committees` rows with role `jfc`. Next free migration
  number: 0045.
- **`fec_member_committees` JFC pass, rewritten:** A. list every JFC (about 14 pages); B. read the history of each JFC
  never read for the cycle, then those read more than `FEC_MEMBER_JFC_DAYS` (30) days ago, oldest first, and replace its
  participants; C. in SQL, every run even when the budget ran out, rebuild the role `jfc` rows as the distinct
  (JFC, person) where a participant is a stored `principal` or `leadership` committee, and set `members_in_jfc` to the
  number of distinct members per JFC. Principal and leadership rows are never touched. The member-side
  `/committee/{id}/` fetch and `jfcIds` are gone. Links still go through FEC ids only, never names.
- **Guards:** 20 history answers in a row with results but no `jfc_committee` key, none having had it, end the run
  failed and write nothing for them (`FEC_MEMBER_NOKEY_LIMIT` is a test knob). A list answer with results but no
  `committee_id` stops the listing (`jfc_list_shape_warning`). Pacing stays 3.7 s a request; 5 failures in a row fail
  the run; the time budget and 429 give status partial.
- **Reading the stats** (`ingest_runs.stats` of `fec_member_committees`): `jfc_listed` JFCs the FEC lists;
  `jfc_checked_this_run` read in this run; `jfc_remaining` still to read (above 0 means partial); `jfc_with_member`
  JFCs with at least one member link; `jfc_shared_by_members` of those, the ones with `members_in_jfc` above 1;
  `jfc_not_found` 404s and `jfc_no_record` empty answers; `jfc_odd_answers` answers without the key;
  `table_jfc_rows` role `jfc` rows now stored.
- **What `fec_employer_totals` pulls:** every distinct committee in `member_committees`, whatever the role, so all JFC
  committees are pulled, those with one member and those with several. Stage 2 credits `members_in_jfc = 1` to the
  member and shows the rest as a separate line.
- **Catch-up workflow `employer-gifts-catchup.yml`:** dispatch with `remaining` (default 12). Runs migrations, then
  `npm run ingest -- fec_member_committees fec_employer_totals`, and restarts itself while either source prints
  `(partial)`. Concurrency group `ingest`, the same as `ingest.yml`, so the two never run together (the FEC key is
  shared); GitHub keeps one waiting run per group, so start it again by hand if the daily batch displaced it. A failed
  source ends the chain. It never calls deploy. About 1,350 JFC reads at 3.7 s is 1.4 hours, so expect 3 to 4 runs for
  the JFCs before the employer pulls get their share.
- **Verified locally:** `scripts/fake-fec-byemployer.mjs` answers the JFC list and history routes (shared JFC, solo JFC,
  JFC with no member, a 404, an empty answer, a JFC joined through a leadership PAC, and a `nokey` mode);
  `scripts/verify-employer-gifts.mjs` has 62 checks (JFC links end to end, budget-out still derives links, no-key
  failure, employer totals pull JFC committees).

### Employer gifts: time budgets that fit one ingest slot (2026-12-13)

- The first manual ingest of both sources timed out at 55 minutes: 20 + 35 minutes of budget plus setup do not fit one matrix slot. The retry then ran the totals again.
- Defaults are now `FEC_MEMBER_JFC_MAX_MINUTES` 18 and `FEC_EMPLOYER_MAX_MINUTES` 28, so the daily `employer-gifts` slot ends inside its 55 minutes. The catch-up workflow still sets 25 and 30 in its own 65-minute job.

### Employer gifts page, stages 2 to 4 (2026-12-13)

The hub `/employer-gifts/`, its data file, a CSV, and sections on company and member pages. Reads the stage 1
tables (`member_committees`, `employer_gift_totals`, `employer_gift_checked`) at build time.
- **Credit rule, one place:** `web/src/lib/employergifts.ts` exports `CREDIT_ROLES` (principal, leadership) and
  `CREDIT_SINGLE_MEMBER_JFC` (false). Set it true and a `jfc` row with `members_in_jfc = 1` is credited; a JFC
  with more than one member is never credited. Flipping the constant is the only change: the methodology
  paragraph, the guide section and the member-page wording follow it (`creditWording`). `scripts/verify-employer-page.mjs`
  keeps its own copy of the rule at its top; change both.
  Why false: a JFC's money reaches a member's campaign as 15J memo entries that the FEC's employer totals for the
  campaign already include (checked on JON OSSOFF FOR SENATE, 2026: five GOOGLE spellings = 330 contributions =
  330 itemized rows incl. 15J memos), so crediting JFC totals too would count gifts twice. JFC totals stay stored.
- **Rules:** `employerKey` (shared name rule, "&" to AND, "/" and "-" to space, trailing PBC/LP/LLP/PC/NA/USA/AND
  dropped); non-employer values in `employer-nonemployer.json` (keys and prefixes, in no ranking, total stated
  in the methodology numbers and build log); company match only through `employer-aliases.json` (key to
  ticker, resolved through the page helpers; an alias with no page is dropped and listed in the build log) or a
  key equal to exactly one page company's name key; `employer-blocked.json` vetoes keys. Sums are whole cents.
  Groups sharing a matched company merge. Two pools, `site` (default) and `all`, hash `#pool=&co=&cycle=`.
- **Gate:** shown only when every credited-role committee has an `employer_gift_checked` row for the newest cycle
  with status complete, capped or empty. Otherwise the hub is noindex, says "N of M committees read", and the
  sitemap, search, llms.txt, catalogue CSV list, CSV and every section leave it out. Build log line starts
  `[web] employer gifts: shown|not shown; cycle ...`.
- **Load order matters:** the load runs after `assignCompanyPages` in `flagship.ts`, because a matched company's
  page is its ticker page (`stockPath`); before that it is a `/companies/<slug>/` address that does not exist.
- **Files:** `lib/employergifts.ts` (rules), `employergifts-build.ts` (load), `employergifts-view.ts` (shared
  with the browser), `pages/employer-gifts.astro`, `pages/data/employer-gifts.json.ts`,
  `scripts/employergifts.ts` (browser), `components/EmployerGiftsCompany|Member.astro`, CSV
  `employer-gifts-<cycle>.csv` in `downloads.ts` (500 groups of the all pool), guide section
  `campaign-donations-fec-data#employer-gifts`, methodology `#employer-gifts`.
- **Verifier:** `scripts/verify-employer-page.mjs <base-url>` (CSV is the oracle; with `DATABASE_URL` it also
  recounts from the tables); in the warning-only step of `deploy.yml`. Hidden state is tested by building once
  with one committee set to `partial`. Seed: `scripts/seed-local.sql` (8 committees, 10 groups, 6 matched).
- Not done: a `/washington/` hub tile and "At a glance" tiles (not trivial in washhub.ts / the glance builders).

### Employer gifts: the page stays up through a stopped re-read (2026-12-13)

- Migration 0045 adds `employer_gift_checked.last_full_at`. Every read that ends complete, capped or empty sets it. A read stopped on the time budget ("partial") keeps the earlier date. Next free migration number: 0046.
- `gateFor` (web/src/lib/employergifts.ts) counts a committee as read when its last status is complete, capped or empty, or when it has a `last_full_at`. Before this, the weekly re-read of one large committee stopping halfway would have hidden /employer-gifts/ until the next run.
- A partial re-read leaves the committee's figures whole: rows are upserted page by page, and only a full read deletes employers it no longer saw.
- Checked in a browser on the seed build: the pool and cycle switches, `#co=` from the hash and from a bar click, the member panel, no sideways scroll at 390 px.

### Employer gifts are live; CSV holds every matched group; party as a word (2026-12-14)

- The page switched on with the build of 13:21 UTC on 2026-12-14: 1,088 of 1,088 credited committees read (8 capped),
  140,814 employer groups, 606 matched to a company here, top five ANTHROPIC $4.08M, Blackstone $2.94M, BGR GROUP
  $1.78M, Alphabet $1.52M, ARNOLD VENTURES $1.52M. One alias dropped (AMERICAN AIRLINES>AAL: no page).
- `employer-gifts-<cycle>.csv` now holds the 500 largest groups of all employers AND every matched group beyond them
  (`csv` in `finishCycle`), so the default pool can be recounted from the file. A file past 15 MB drops unmatched
  groups first. Page, methodology, guide and catalogue say so.
- The roster writes party as a word on production ("Democrat"); the seed wrote "D", so the verifier's "D"/"R" test
  passed locally and failed 100 checks on production. `verify-employer-page` buckets as `partyName` does, and the seed
  now has one member stored as "Democrat".

### Portraits on member and insider pages (2026-12-25)

- **What.** `/congress/<member>/` and `/insiders/<person>/` have a portrait cutout beside the name, or an initials badge of
  the same size; the two member tables on `/congress/` have a 28px version. `Portrait.astro`, `PortraitCredit.astro`,
  `web/src/lib/portraits.ts` (tests `scripts/portraits.test.ts`), styles in `rd-people.css` section 9.
- **Pipeline:** `scripts/portraits/` (its README has the rules), run by the manual workflow `portraits.yml`, which opens a pull
  request with the pictures and a contact sheet. **A person looks at every run before it is merged.** The manifest
  `web/src/data/portraits.json` started empty, so every page shows initials until the first run is merged.
- **Rules.** Lookup by Bioguide ID or the filer's own SEC number, never by name. Members: public-domain photos only.
  Insiders: `insiders.json` lists 51; the photo comes from the one Wikidata person of that name tied to a company with a
  listed SEC number, licensed public domain, CC0, CC BY or CC BY-SA. Companies, funds and trusts never have one
  (`isEntityName` also blocks it on the site). Pictures are served from `/portraits/`, never from Wikimedia.
- `portraits.ts` holds the whole manifest: build time only, never in an on-demand route. The on-demand insider pages
  have no portrait or badge.
- The About page's portrait paragraph follows the manifest (empty: it says there are no photographs).
- On 2026-12-25, 20 of 621
  current and recent members were not in unitedstates/images and depend on the Wikidata route.
- Tested with a drawn figure and a stand-in for the model. Commons, Wikidata and the model were not reachable from the
  sandbox: **the first workflow run is the proof of those three.**
- **Version 2 of the crop, same day:** the first run proved the photo source and the model, and refused 10 of the first 14
  members as "framed too tightly". Official portraits are cut at both shoulders with the face often off centre; the rule
  now allows that (`OFF_CENTER`, `EYE_Y_LOW` in `rules.py`). Run 1 is superseded: do not merge its pictures.
- `astro check` tool versions that work: `typescript@5.9.3 @astrojs/astro2tsx@0.1.5` beside `@astrojs/check` (0.1.6 has no
  Linux binary, and newer TypeScript crashes it).

### Lucy McBath's split record; portraits for large heads (2026-12-26)

- House report 20035402 (filed 2026-12-22: 3,013 trades, 2019 to 2026, 2,616 of them her spouse's; equal to press counts) is
  signed "McBath, Lucia Kay Ms", GA07. The dataset has "Lucy", GA-6, so neither the name nor the seat rule matched and the
  House job made a second person with no party. `FILED_GIVEN_NAMES` in `congress_roster.ts` maps such legal names by
  Bioguide ID (hand-checked); the roster job then folds the duplicate into the member. **A later report under the same name
  makes a duplicate again until the next roster run.** `web/public/_redirects` sends the mistaken address to her page.
- Portraits: the eye line may go to 0.60 with the chin inside the frame, and a source may be enlarged 2.3 times, so most of
  the 127 people refused in run 2 fit. `PIPELINE_VERSION` stays 2 on purpose: approved portraits are kept as they are.
- **Heads still too large are shown smaller** (`SHRUNK_HEAD` in `rules.py`, `round_shoulders` in `build.py`): the square is
  then wider than the photo, and each side where the photo cut the body gets a rounded shoulder.

### Company logos (2026-12-26)

- **What.** `/stocks/<ticker>/` has the company's logo in a 56px white box beside the ticker, or a badge with the ticker; the
  trade tables on `/congress/`, member, committee and `/insiders/` pages, the `/stocks/` list and the header search have a
  28px one. `CompanyLogo.astro`, `web/src/lib/logos.ts` (build only) and `logos-view.ts` (safe anywhere), styles in
  `rd-stock.css` section 9, tests `scripts/logos.test.ts`.
- **Pipeline:** `scripts/logos/` (its README has the rules), run by the manual workflow `logos.yml`, which opens a pull request
  with a contact sheet. **Someone looks at every run before it is merged.** Lookup by SEC number; a ticker is used only for a
  share with no company row, never for an option or a fund.
- **No public file per logo, on purpose.** The deploy of `b4f6802` has about 20,500 files (19,238 built routes plus 1,283 in
  `web/public`), over the 20,000 that Cloudflare documents for the free plan; it was accepted, and why is not known. The older
  "headroom" notes undercount: wrangler's "Read N files" counts folders too. So the header logo is a data address in the page
  and the small ones are cells of shared sheets (100 a sheet). Do not add a file per company or per person without solving this.
- On-demand stock pages show the badge: the manifest must not enter the Worker (a test guards it).
- Badge letters are drawn by CSS (`data-mark`), so the page text does not read "LMTLMT".

### Audit fixes (2026-12-27, interactive session): Peter's 20-item list

- **One cluster rule.** `monthClusterBuys` (`lib/notable-build.ts`) feeds the home page, `/insiders/` and
  `VizInsiders`; the Insiders page no longer has its own rule. Every company, 30 days, with the 7-day count beside it.
- **Company-plan purchases are not cluster buyers.** `shared/src/planpurchase.ts` (`isPlanPurchase`) reads the filing's
  footnotes (ESPP, dividend reinvestment, 401(k)); used by `notable.ts` (`NRow.plan`, `isChosenBuy`) and `x_daily`.
  Footnotes are per filing; bulk-loaded filings have none. Build log: `[web] cluster buys: ...` and `[web] plan
  purchases (market): ...`.
- **Form 4 codes F and D are no longer "sell".** `buildTxn` gives them side `other`; `sideLabel` says "Withheld for tax" /
  "Returned to company". The database still stores `sell`. CSV `side` changed, so `CATALOG_VERSION` is 2 (stated on
  `/developers/`). Summary sentences give open-market buys and sales separately (`worth()`), equal to the 12-month table.
- **ADS and ordinary shares** (`lib/adsratio.ts`): the "Prices insiders traded at" chart multiplies ordinary-share prices
  by the ratio stated in the footnotes when the prices fall in two clear groups. Tables stay as filed.
- **Reporting delay is a median** everywhere (`medianOf`, now in `flagship-core.ts`). `dominantMember` (`profile.ts`) adds a
  note on `/congress/` when one member has over half of the month's trades. `Answer` has `dates` (House and Senate apart;
  `chamberDates`).
- **Feed rows are sentences** (`sentence()` in `notable.ts`, used by the build and the browser). The row grid lives in
  `rd-home.css` only.
- **Header:** the menu folds under 1200px (was 1024); from 1200 to 1339px the search is an icon. "Watchlist" is written beside its icon; "Sign in" and "Sign up free"
  hide when `html.signed-in` is set (head script, from the `stm_signed_in` cookie). Follow while signed out opens a short
  dialog first (`explainFollow`). `/auth/` is disallowed in robots.txt; `verify-links` does not fetch it.
- **WorkOS** production sign-in heading is "Sign in or create a free account" (with 35 localised versions; other languages
  use the English default).
- **Google's consent message** is sized by CSS at the end of `global.css` (a corner card, no overlay). The class names are
  from knowledge of Google's markup: checked against a stand-in only, because Google's hosts are not reachable from the
  sandbox and Peter's Chrome blocks ads. **Look at it from an EEA address, or with `?fc=alwaysshow&fctype=gdpr`.**

### Header reorganised (2026-12-27, interactive session): Peter's brief

- **`components/SiteHeader.astro`** is the whole header (it was inline in `BaseLayout`); `HeaderPrefs.astro` holds the
  Dark mode and Compact rows switches, used in Settings (signed out) and Account (signed in).
- **`lib/nav.ts` has two lists:** `NAV` and `FOOT_ABOUT` are the footer only and did not change; `HEADER` is the header
  (Congress, Insiders, Stocks, More). A new page needs a line in both, and a prefix in `RULES` so its section is bold.
  `groupFor` is now `headerKeyFor`.
- **One menu pattern:** `.navm > [data-menu-btn] + .navm-panel`, run by `initMenus` in `scripts/ui.ts` (one open at a
  time; Escape, outside click, focus leaving). Congress, Insiders and Stocks are a link plus an arrow button; under 960px
  the link is hidden and the button carries the label. The old `details.navm` markup is gone.
- **Switches:** every `[data-theme-toggle]` (`ui.ts`) and `[data-density-toggle]` (`uistate.ts`); storage is unchanged
  (`theme`, `stm.ui`). The ids `themeBtn` and `densityBtn` are gone.
- **Signed in or out** is CSS on `html.signed-in` (`.if-in`, `.if-out`). The new-trades count is on every
  `#siteHeader .acct-badge` (the row and the phone menu).
- **Widths:** menus fold under 960px; search is an icon under 840px and from 960 to 1119px; phone row under 640px.
- **The Newest tape is on the home page only.** On-demand pages still pass `tape={false}`.
- **Verifier:** `node scripts/verify-header.mjs <base-url> [--shots <dir>]` (13 widths, light and dark, signed in and
  out, every menu link). Run it after any header change.

## SESSION STATE 2027-01-01: swing trader work (Peter's 22-item brief)

Peter's brief: turn the site into a tool for swing traders, in three phases, built without stopping; everything that
needs him is kept for the end. The fuller record, the list of what waits for Peter and the run books are in the
Project doc `claude/swing-trader-state.md`. Standing rules from the brief: never delete or change raw filings (add
labels); a missing value is a dash; no advice, ratings or predictions; the morning email, alerts and the strategy
tester stay OFF until Peter has reviewed them; Claude does not pick a price or email provider and does not pay.

### The one classification of insider trades (PR #146, live 2027-01-01)
- **`shared/src/tradeclass.ts`** (`classifyTrades`, `isRealBuy`, `isCountedSale`, `exclusionLabel`; tests
  `scripts/tradeclass.test.ts`) is the ONE place that decides what a Form 4 purchase or sale is. A real buy is a code P
  stock row that is not: an option exercise (same person and day has a code M or X row and the price or share count
  matches, split exercises added up; or its own footnote says so, "cashless exercise" included), an employee plan
  purchase, a dividend reinvestment, a company plan purchase, a 10b5-1 plan trade, or a repeat of a trade in another
  filing. A sale tied to a same-day exercise is an "Option exercise sale". Unclear cases carry `review`.
- `labelTrades` (`web/src/lib/txnbuild.ts`) applies it in the static build (`flagship.ts`), the market slice
  (`market-model.ts`) and the Worker (`server/od.ts`): `Txn.cls`, and for excluded rows `side = "other"` with
  `filedSide` keeping what the form said. **Every count of insider "buys" must use `isRealBuy(t) && t.side === "buy"`,
  every default count of "sales" `isCountedSale(t) && t.side === "sell"`.** Tables keep every row and show the reason
  (flag links to methodology `#real-buys`). The database rows are never changed; the label is worked out at build time.
- The build log prints `[web, tracked|market] trade classes v1: ...` and one `[web] review ...` line per row flagged
  for a person's look (up to 150 each). Ingest uses the same classifier (`ingest/src/lib/form4class.ts`: X thread,
  digests).
- Footnotes are tied to rows: the Form 4 parser stores `payload.footnoteIds` and `transactions[].noteIds`,
  `exercisePrice`, `underlyingShares`. Source `sec_form4_notes` re-reads stored filings to add them (dispatch
  `ingest.yml` with `source=sec_form4_notes` until `stats.remaining` is 0). Filings without ids fall back to the
  filing's flat notes.
- Known test case: BORR, December 2026 (three officers exercised options at about $1.66 and sold the same day; only
  Troim bought on the market). It must never be a cluster buy.
- Trade map: packed row flags are 1 plan, 2 exercise sale, 4 exercise buy, 8 company plan; switches `ex` and `cp`;
  the note under the map comes from `web/src/lib/mapnote.ts`. CSV files keep `side` as filed and add `counted_as`
  and `not_counted_reason` at the end.
- Cluster buys under `CLUSTER_MIN_TOTAL` ($100,000 of real buys) are hidden until "Show small clusters"; the default
  order is "Strongest" (`STRENGTH` in `web/src/lib/setups.ts`: dollars, buyers, roles, stake increase, equal weight,
  capped). Cluster constants live in `shared/src/clusterrule.ts`.
- **Setups** (`web/src/lib/setups.ts`, `Setups.astro`, `/setups/`, `/data/setups.json`): cluster buys, large single
  buys (`LARGE_BUY_MIN` $500,000 in 30 days) and stocks bought by insiders and Congress; each stock once. The home page
  order is: one sentence, search, Setups, trade map, the rest. The lobbying, donations, contracts, votes and rates
  boxes are off the home page (pages and menu links kept).
- Follow button on every stock, company and insider page, on-demand pages included (migration 0046).
- Date rollover faults fixed the same day: `lobbyingYear` (`web/src/lib/lobbyissues.ts`: the current year only once
  it has 5% of last year's filings) and the EDGAR closure of 2026-12-24 in `scripts/lib/sec-calendar.mjs`.

### Second batch (branch `swing/phase2`; see the Project doc for what is merged)
- **Stock screener** `/screener/` (`web/src/lib/stockscreen.ts`, data `/data/stock-screener.json`, verifier
  `verify-stockscreen`): one row per stock, windows 30/60/90 days by the date a trade became public, "Insiders and
  Congress both bought". Price filters exist in code and are hidden while `SS_PRICES` is false.
- **Accounts** (migration 0049): saved screens (`saved_screens`) and the private trade journal (`journal_entries`,
  `/journal/`), both reached only through account-checked functions; switches `JOURNAL_LIVE`, `SAVED_SCREENS_LIVE`
  in `web/src/lib/account.ts`. Verifiers `verify-journal-db`, `verify-accounts-e2e`, `verify-signed-pages`.
- **Morning email** (migration 0048; jobs `alerts_morning`, `alerts_send`; `ingest/src/lib/mailer.ts` has NO provider)
  and saved-screen alerts: built, OFF (`ALERTS_LIVE` false, `app_settings.alerts_enabled` false, test-only sending).
- **Prices** (migration 0047: `daily_prices`, `price_actions`, `security_facts`, `earnings_dates`; rules
  `shared/src/prices.ts`; job `prices_daily`; `PRICES_LIVE` false in `web/src/lib/prices.ts`): no provider chosen, no
  data. `entryDay()` is THE rule for every return: the open of the first market session after a filing became public.
  Price facts, the price chart with trade markers (`web/src/lib/pricechart.ts`) and the screener's price filters
  appear only when the switch is on. The old `security_prices` table must stay unread.
- **Strategy tester** (`shared/src/backtest.ts`, `web/src/lib/tester*.ts`, `/strategy-tester/` built only when
  `TESTER_LIVE`): OFF. Needs prices and the older filings.
- **Older filings** (migration 0050: `filings.scope = 'history'`, never published, every reader blind to it; bulk
  loader mode `BULK_SCOPE=history`; workflow `form4-bulk.yml` inputs scope/from/to). History filings create no
  securities.
- **Several loads a day:** source `sec_form4_current` (EDGAR latest-filings feed; stores `payload.acceptedAt`),
  workflow `intraday.yml` (five weekday times, deploys only when a filing was stored, opens an issue on failure);
  the House index is checked twice a day. `LastUpdated.astro` prints when each source was last loaded (New York time).
- Next free migration number: 0051.

### First live runs of the second batch (2027-01-01, same session)
- **#146 and #147 are merged and deployed.** Live: `/screener/` (1,618 stocks at 30 days; 15 where insiders and Congress
  both bought), `/journal/`, the "last loaded" line, the Journal button on stock pages. `/strategy-tester/` is a 404 and
  no email is sent, as intended.
- **`sec_form4_current` is proven** (intraday run 53168795644): 10 pages of the feed, 241 filings stored (35 tracked),
  every one with an accepted time, none quarantined, 5.2 minutes. The feed layout needed no change.
- **History load (`form4-bulk.yml`, scope history).** 2025 Q3 trial: 32,096 filings, 74,240 rows, footnote ids on
  116,131 rows, 258 of 455 amendments matched, none quarantined. 2020 Q4: 38,351 filings. 2021 Q1 failed: 301 rows of
  the SEC's set have an empty ISSUERNAME and tripped the 300-row limit; with that fixed, the same 386 filings failed on
  an empty RPTOWNERNAME (checked in the SEC's 2021 Q1 file: 386 Form 4 filings have both names empty, and the filings
  themselves state both). Fix (#148, #152): `fillMissingNames` takes a name only from a place that states it for the
  same SEC number: another filing of the quarter, `companies` / `people`, `sec_tickers`, then the SEC's submissions
  record of that filer (`SEC_BULK_NAME_LOOKUPS`, default 600 a run, history mode only). A filing still without a name
  is counted (`filings_without_a_name`, with a sample) and left out, not quarantined.
  **Resume the chain with from=<quarter>, to=2025q2** and read `issuer_names_filled`, `owner_names_filled`,
  `name_lookups`, `name_lookups_failed` and `filings_without_a_name` on each run.
- **Treasury rate jobs at the new year (#153).** home.treasury.gov answers 404 for a year's CSV until that year's first
  rate is published, so `treasury_yield_curve` and `treasury_real_yield_curve` failed on 2027-01-01. Through 10 January
  they read last year and this year (`defaultTreasuryYears`), and a 404 for the new year is "nothing published yet".
- **Three "Data source stale" issues (#149 to #151) were opened at 17:25 UTC** by the freshness job of a manual run that
  started before the scheduled run had used the 2026-12-24 closure fix. They close themselves at the next freshness check.
- **`sec_form4_notes`:** run 1 read 8,920 filings (7,818 updated, 1,102 whose stored rows did not line up with the
  file and were left alone); about 54,800 remained. Re-dispatch `ingest.yml` with `source=sec_form4_notes` until
  `stats.remaining` is 0.
- A manual `ingest.yml` or `intraday` run can show "cancelled" when a newer deploy replaced its closing deploy
  (`deploy-web` concurrency): the newer deploy builds main, so nothing is lost.
- Copy that said filings arrive "the day after" or are read "once a day" now says several times each trading day
  (home, `/insiders/`, methodology, feeds, developers, two guides).

### New-year faults found on 2027-01-01 (same session)
Each was a rule that took "the current year" or "the current cycle" from the clock. **When a year or a cycle turns,
the new one is empty for weeks: never let the newest year or cycle on file decide what a page shows, and never let a
job stop reading the one that just ended.**
- **Lobbying daily pass** (`senate_lda.ts`): asked for `filing_year` = this year only. A report carries the year it is
  about, and fourth-quarter reports are due on 20 January, so the 2026 Q4 reports would have been skipped. It now
  reads last year, then this year (`dailyFilingYears`; stats `filing_years`, `per_year`). `LDA_FILING_YEAR` still
  pins one year (tests).
- **FEC cycle** (`ingest/src/lib/fecemployer.ts` `readingCycle`): in an odd year the jobs keep reading the cycle that
  just ended through 31 March (year-end reports are due 31 January), then move to the new one. Used by
  `fec_committees`, `fec_member_committees`, `fec_employer_totals`. `fec_independent_expenditures` takes turns in
  those months (`ieCycle`: ended cycle on odd days of the month, new cycle on even days).
- **Employer gifts.** The page had been hidden since 2026-12-31: two new principal committees had a first read that
  stopped halfway, a stopped read went to the BACK of the queue, and on 1 January the job moved to the 2028 cycle, so
  they would never have been read for 2026. Now: a never-read committee goes first, then a first read that stopped,
  then a stopped re-read, then the weekly re-reads; when the main cycle is the new one, committees never read in full
  for the cycle before are topped up first (only if that cycle was ever loaded; stats `top_up`). Web:
  `chooseCycle` (`web/src/lib/employergifts.ts`) shows the newest FULLY READ cycle with at least 5% of the money of the
  one before; the gate of that cycle decides, not the newest cycle on file. Build log line
  `[web] employer gifts cycles: shown ...; fully read ...; still being read ...`.
  `scripts/verify-employer-gifts.mjs` has scenario 9 (turn of a cycle).
- **Lobbyist contributions.** One report filed for 2027 with no items made 2027 "the newest year" and emptied the three
  tables. `shownYear` (`web/src/lib/lobbygifts.ts`): the newest year whose items are at least 5% of the year before;
  `verify-lobbycontrib` has its own copy of the rule.
- **Outside spending.** Rows had no cycle, every total summed the whole table and the label came from the newest
  spending date. Migration **0051** adds `independent_expenditures.cycle` (rows loaded before 2027-01-01 are 2026);
  the job stores the cycle it asked for; `chooseOutsideCycle` picks the newest cycle with at least 5% of the counted
  dollars of the one before, and pages, member sections and CSV files hold that cycle's rows only (build log
  `[web] outside spending cycles: shown ...; on file and not shown: ...`). Next free migration number: 0052.
- **House PTR job:** a failed fetch of the new year's index in the first 15 days of January is recorded
  (`index_missing_<year>`) and is not a failure (`new_year_index_may_be_missing`; `ingest/py/test_new_year_index.py`).
- **Methodology:** the House coverage line uses last year until a report filed this year is on file.

### Older filings are loaded; the build reads filings through two partial indexes (2027-01-01, evening)

- **History load finished** (`form4-bulk.yml`, scope history, 2020 Q4 to 2025 Q3): about 930,000 filings and 2.1
  million rows, `filings.scope = 'history'`, never published. Every run after the name fix: no filing left without a
  name. Gaps: amendments whose original is not on file (`stats.amendments_unmatched`, about 2,300); filings about a
  company with no ticker here have no security (about 167,000 filings), so the tester cannot price them until a
  price provider gives a symbol history. Database size went from 2.9 GB to about 4.6 GB (8 GB is included in the plan).
- **The build slowed down**, from 14 minutes to over 20 while loaders were writing. Cause: `filings` grew from 0.3 GB
  to 1.4 GB (the stored payload is about 1 KB a row) and the database has 1 GB of memory. No page reads a history
  row, but every build query through `od_vis()` or the `site_filings` view had no index to use and read the whole
  table (about 25 queries a build).
- **Migration 0052**: `filings_live_idx` (rows with `scope <> 'history'`) and `filings_site_idx` (the rows of the
  `site_filings` view), each on `(id)` with the columns the build's joins and filters read. **A partial index is used
  only when the planner can prove the query implies its predicate.** `od_vis` is inlined and states
  `f_scope <> 'history'`; `scope = 'market'` implies it; the view's WHERE clause does not, which is why
  `filings_site_idx` repeats that clause word for word. **If the view's WHERE clause changes, change the index in the
  same migration. A new build query on `filings` must state one of the two predicates, or it reads 1.4 GB.**
- **Migration 0053** (same evening): `filings_person_source_scope_idx` on `(filer_person_id, source, scope)` replaces
  `filings_filer_person_idx`, and `filings_site_person_idx` holds `filer_person_id` for the rows that are not a market
  or history Form 4 (the second question of `od_person_visible`, in its own wording). Before it, the market insiders
  sitemap query called `od_person_visible` for every joined row, each call fetching the person's filing rows, and hit
  the 2-minute statement limit: **the 19:35 UTC deploy went out with no market sitemap files** (the pages worked).
  `market.ts` now groups by person first (3.4 seconds on production), reads once per build, tries a failed read a
  second time, and prints a GitHub Actions warning "market sitemaps left out" if both fail. **After a deploy, check
  that the log has no such warning and that `/sitemap-index.xml` lists the `market-*` files.** Next free migration
  number: 0054.
- `headlinePeriods` (`web/src/lib/lobbygifts.ts`): the two figures at the top of `/lobbyist-contributions/` and the
  Washington tile use the newest periods that have an item. On 2027-01-01 the page led with "Mid year 2027: 0 items
  worth $0" (one empty report for the new period).
- `coverage.ts` counts history filings from the `(source, scope)` index and history transactions as "rows whose
  filing is not in `filings_live_idx`", so the count never reads a history row.
- `deploy.yml` has a 45-minute limit (was 25). After a bulk load, run `analyze` on `filings`, `transactions` and
  `people` (the planner's row counts were stale for hours).
- Still slow and not new: three `inst_holdings` queries (about 70 seconds a build together) and the market stock
  sitemap query with `od_stock_page` (about 25 seconds).
- `form4-notes.yml` re-reads stored Form 4 filings for the footnote ids (about 8,700 a run; it restarts itself).

### Ready for the 120th Congress, which begins 2027-01-03 (2027-01-01, night)

Found while reading why `congress_votes` had ended `partial` every day since late December.

- **House roll calls would have stopped loading.** The House Clerk now answers a roll call that does not exist with
  HTTP 500 (checked in a browser on 2027-01-01: `/evs/2025/roll363.xml`, `/evs/2026/roll384.xml` and
  `/evs/2027/roll001.xml` answer 500 while `roll383` is served). It used to answer 404, then a web page. The job
  probes past the newest roll of every year from 2025 on, so the 500s after the last roll of 2025 counted as five
  failures in a row and ended the House pass before it reached 2026 or 2027. Now, once the Clerk has served a roll in
  the run, a 500 for a roll past the newest one is "no such roll" (`stats.house_probe_500`). A Clerk that serves
  nothing still ends the run `failed`.
- **The Senate menu of a session that has not begun is another session's menu.** `vote_menu_120_1.xml` answered
  with the 340 votes of 119-2. The job now reads `<congress>` and `<session>` in the menu (`senateMenuSession`,
  `ingest/src/lib/votes.ts`) and skips a menu that is not the one it asked for (`stats.senate_menu_other_session`).
- **Members who leave were never marked as having left.** `congress_roster` visits the members in the current
  file only, so a member who dropped out of it kept an open role: five people on 2027-01-01, and it would have been
  everyone who left with the 119th Congress. `closeEndedRoles` now closes the role at the end of the member's last
  term in that chamber (from the historical file, by Bioguide ID), and closes the old chamber's role of a member
  who moved to the other chamber. Guards: fewer than `ROSTER_MIN_MEMBERS` (500) in the current file, or more than
  `DEPARTED_MAX` (200) departures in one run, closes nobody. Stats `departed_found`, `departed_closed`,
  `departed_unresolved` (not in the historical file yet: tried again next run), `moved_chamber_closed`.
- **Committee seats of a departed member are left out of the build** (`flagship.ts`, the seats query): the stored
  seats are replaced only when the source's file has at least 500 seats, and at the start of a Congress it is empty
  for weeks.
- Fakes: `scripts/fake-congress-votes.mjs` has `FAKE_HOUSE_MISSING=500`, `FAKE_HOUSE_2027`, `FAKE_SENATE_STALE`,
  `FAKE_SENATE_120`. The roster pass was run against the real roster files (reachable from the cloud sandbox at
  `raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/`) and a changed copy of them.
- **To watch in January 2027:** the first House and Senate roll calls of the 120th Congress on `/congress-votes/`
  (the page hides itself if the newest roll call is over 60 days old); `departed_closed` on the first roster run
  after the dataset's maintainers move the departed members to the historical file; the committee file coming back.

### Deploys wait in line; a running deploy is never cancelled (2027-01-01, night)

- **Fault.** `deploy.yml` had `cancel-in-progress: true`. The build takes about 13 minutes, and five workflows end
  in a deploy (push, `ingest`, the Congress PTR job twice a day, `intraday` five times a day, `publish`). On
  2027-01-01 three deploys in a row were cancelled by the next one (20:37, 20:43 and 20:55 UTC) and nothing went
  out for over half an hour; on a day with more loads it could be hours.
- **Now** `cancel-in-progress: false`: the running deploy finishes; one deploy waits; a newer one takes the waiting
  one's place. Every deploy checks out `main` and reads the database when it STARTS, so the one that waited carries
  the newest code and data. **This supersedes every older note that says a newer deploy cancels the running one.**
  A run whose deploy was replaced while waiting still shows "cancelled": that is not a failure.
- Cost: a code push can wait up to one build (about 13 minutes) before its own build starts.
- **A member who moved to the other chamber** (2027-01-01, found on the live site right after #160 closed Kevin
  Hern's House role: his page said "Left office" although he is a senator). Every page reads the FIRST congress
  role of a person, and roles load in id order, so the older House role won. `orderRoles`
  (`web/src/lib/flagship-core.ts`, tests `scripts/roles.test.ts`) is applied once in `flagship.ts`: the seat still
  open today first, then the later end date, then the later start. **Keep reading the role with
  `roles.find((r) => r.kind === "congress")`; never sort roles in a page.** The member page states the ended seat
  ("Earlier seat", `div[data-earlier-seat]`); the committee seats query keeps a seat only when the member's open
  role is in the committee's chamber (or the committee is joint). All of such a member's trades count under the
  chamber held today in the chamber filters (methodology `#committees`). Several House members become senators on
  2027-01-03. Build log: `[web] congress roles: N of the members with more than one role ...`.
- The EDGAR index walk at the turn of a year is pinned by a test (`edgar-days.test.ts`, "turn of the year"): no
  listing and no full index for the new quarter is "pending", never a failure.

### Footnote re-read: rows stored in another order than the filing's (2027-01-01, night)

- **Fault.** `sec_form4_notes` paired a stored filing's rows with the XML's rows by POSITION. Filings loaded from the
  SEC's quarterly data sets (2025 Q4 to 2026 Q3) store rows in the data set's order, which is often not the XML's,
  so 11,205 of them (about one in four) were marked `notesMismatch` and got no footnote links. Those filings have
  no flat footnote list either, so a plan purchase or an exercise in them could not be told from a real buy.
- **Matcher 2** (`pairRows`, `NOTES_MATCHER` in `ingest/src/sources/sec_form4_notes.ts`; tests beside it): a stored
  row is paired with the XML row of the same kind, code and share count, chosen by date, price, holding and
  ownership when several fit. The stored order is kept (the web build reads the n-th payload row as the n-th
  stored row). Two XML rows that fit equally well with DIFFERENT footnote fields are never guessed: mismatch.
  Position alone is trusted only when no pair states a field that differs.
- **Queue.** Every payload matcher 2 has read carries `notesMatcher: 2`. The queue takes back filings an older
  matcher marked as a mismatch, and the ones it matched that hold two rows of one kind, code and share count with
  different footnotes (1,320 on production: matcher 1 may have swapped those notes). **A later change to the
  pairing rule must raise `NOTES_MATCHER`.**
- **Matcher 3, the same night.** Matcher 2 still marked one re-read in four: the data sets also ROUND share
  counts, prices and holdings to two decimals (checked in a browser: accession 0001628280-26-046416 states 3.5934
  shares and 8560.132 held; stored 3.59 and 8560.13). 579 of the first 601 such mismatches held a fractional
  figure, and they are mostly the reinvested-dividend and plan purchases the footnotes are wanted for. Numbers
  within a cent (`ROUNDING`) are now the same figure; the stored figures stay as stored.
- Run with the `form4-notes` workflow until `stats.remaining` is 0.
