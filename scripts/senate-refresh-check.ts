// Weekly Senate reminder (2026-11-29).   npx tsx scripts/senate-refresh-check.ts [--dry-run]
//
// Senate trades are loaded by hand from a saved eFD export (SENATE-REFRESH.md). This reads the
// filing date of the newest published Senate report from the database and keeps one GitHub
// issue, "Senate refresh due": opened (or its text updated) while that date is more than
// SENATE_REFRESH_DAYS old, closed once it is fresh. The rule is web/src/lib/senate-freshness.ts,
// the same one behind the "Senate data as of" line on the site.
//
// Talks to the database (DATABASE_URL, one SELECT) and the GitHub API (GITHUB_TOKEN,
// GITHUB_REPOSITORY) and nothing else; sends no email. Run by .github/workflows/senate-refresh.yml.
//
//   --dry-run            print what it would do; reads the open issues, writes nothing
//   --newest=YYYY-MM-DD  use this date instead of reading the database (testing)
//   --today=YYYY-MM-DD   pretend today is this date (testing)
// Without GITHUB_TOKEN only --dry-run works, and it assumes no issue is open.
import postgres from "postgres";
import { appendFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freshness, SENATE_REFRESH_DAYS } from "../web/src/lib/senate-freshness";
import { ISSUE_TITLE, planIssue, describe, issueBody, closeComment } from "./lib/senate-refresh";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const dryRun = process.argv.includes("--dry-run");
const today = arg("today") ?? new Date().toISOString().slice(0, 10);
const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY ?? "pfouge/spotthemoney";
const docUrl = `https://github.com/${repo}/blob/main/SENATE-REFRESH.md`;
const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;

async function newestFromDb(): Promise<string | null> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL not set");
  const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, idle_timeout: 5 });
  try {
    // Published reports only: the same reports the site shows (site_filings, as lib/flagship.ts reads them).
    const [row] = await sql<{ newest: string | null }[]>`
      select max(filed_at)::date::text as newest from site_filings where source = 'senate_ptr' and is_published`;
    return row?.newest ?? null;
  } finally {
    await sql.end();
  }
}

async function gh(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "spotthemoney-senate-refresh" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

/** Number of the open issue titled ISSUE_TITLE (the oldest, if somehow there are several), or null. */
async function findOpenIssue(): Promise<number | null> {
  const found: number[] = [];
  for (let page = 1; page <= 10; page++) {
    const items: { number: number; title: string; pull_request?: unknown }[] = await gh("GET", `/issues?state=open&per_page=100&page=${page}`);
    for (const i of items) if (!i.pull_request && i.title.trim() === ISSUE_TITLE) found.push(i.number);
    if (items.length < 100) break;
  }
  return found.length ? Math.min(...found) : null;
}

const newest = arg("newest") ?? (await newestFromDb());
const fr = freshness(newest, today, SENATE_REFRESH_DAYS);

if (!token && !dryRun) { console.error("GITHUB_TOKEN not set (use --dry-run to check without it)"); process.exit(1); }
const openIssue = token ? await findOpenIssue() : null;
if (!token) console.log("No GITHUB_TOKEN: open issues not read, assuming none is open.");
const action = planIssue(fr, openIssue);

if (!dryRun) {
  if (action === "open") {
    const created = await gh("POST", "/issues", { title: ISSUE_TITLE, body: issueBody(fr, today, runUrl, docUrl) });
    console.log(`Opened ${created.html_url}`);
  } else if (action === "update") {
    await gh("PATCH", `/issues/${openIssue}`, { body: issueBody(fr, today, runUrl, docUrl) });
  } else if (action === "close") {
    await gh("POST", `/issues/${openIssue}/comments`, { body: closeComment(fr, today) });
    await gh("PATCH", `/issues/${openIssue}`, { state: "closed", state_reason: "completed" });
  }
}

const line = describe(fr, action, openIssue, dryRun);
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Senate refresh reminder\n\n${line}\n`);
