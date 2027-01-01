// One GitHub issue per data source that is STALE or FAILING (2026-12-12).
//
// Called by scripts/freshness-check.mjs --issues from ingest.yml's freshness job. A red run alone
// was not a usable alert: the daily ingest was already red for usaspending_assistance when the
// market-wide Form 4 feed froze, so the second problem added nothing anyone could see. An issue
// per source is its own notification, stays open while the problem lasts (its body is updated
// each run) and is closed with a comment when the source is OK again.
//
// Issues are matched by the source code in the title: "Data source stale: <label> [<code>]".

const PREFIX = "Data source stale:";
const BAD = new Set(["STALE", "FAILING"]);

export function issueTitle(row) {
  return `${PREFIX} ${row.source} [${row.code}]`;
}

export function codeFromTitle(title, prefix = PREFIX) {
  if (!title.startsWith(prefix)) return null;
  const m = /\[([a-z0-9_]+)\]\s*$/.exec(title);
  return m ? m[1] : null;
}

export function issueBody(row, checkedAt, runUrl) {
  return [
    `**${row.source}** (\`${row.code}\`) is **${row.state}**.`,
    "",
    `- Why: ${row.note || "—"}`,
    `- Newest record: ${row.newest}`,
    `- Last run (UTC): ${row.lastRun}`,
    `- Checked: ${checkedAt}${runUrl ? ` in ${runUrl}` : ""}`,
    "",
    "This issue is updated by every daily freshness check and closed automatically when the source is OK again.",
    "Diagnostic of record: `ingest_runs` for this source (stats.day_sources, stats.error_days for the EDGAR-index sources).",
  ].join("\n");
}

/** The default kind of alert. Another caller (intraday.yml) has its own title and text. */
export const STALE_ALERT = { prefix: PREFIX, title: issueTitle, body: issueBody };

export const INTRADAY_CODE = "sec_form4_current";
export const INTRADAY_ALERT = {
  prefix: "Intraday update failed",
  title: (row) => `Intraday update failed [${row.code}]`,
  body: (row, checkedAt, runUrl) => [
    `The intraday update of insider filings (\`${row.code}\`) failed.`,
    "",
    `- Why: ${row.note || "—"}`,
    `- Checked: ${checkedAt}${runUrl ? ` in ${runUrl}` : ""}`,
    "",
    "This issue is updated by each failed run and closed by the next successful one.",
    "Diagnostic of record: `ingest_runs` for this source (error, stats). The nightly index load still picks the filings up.",
  ].join("\n"),
};

/** What to do, given the rows of this check and the open alert issues: pure, tested. */
export function plan(rows, openIssues, prefix = PREFIX) {
  const byCode = new Map();
  for (const i of openIssues) {
    const code = codeFromTitle(i.title, prefix);
    if (code && !byCode.has(code)) byCode.set(code, i.number);
  }
  const open = [];
  const update = [];
  const close = [];
  for (const r of rows) {
    const n = byCode.get(r.code);
    if (BAD.has(r.state)) (n ? update : open).push(n ? { number: n, row: r } : { row: r });
    else if (n) close.push({ number: n, row: r });
  }
  return { open, update, close };
}

export async function syncSourceIssues({ rows, token, repo, runUrl, dryRun = false, log = console.log, kind = STALE_ALERT }) {
  const checkedAt = `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const gh = async (method, path, body) => {
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? null : res.json();
  };
  const openIssues = [];
  for (let page = 1; page <= 10; page++) {
    const items = await gh("GET", `/issues?state=open&per_page=100&page=${page}`);
    for (const i of items) if (!i.pull_request && i.title.startsWith(kind.prefix)) openIssues.push({ number: i.number, title: i.title });
    if (items.length < 100) break;
  }
  const p = plan(rows, openIssues, kind.prefix);
  for (const { row } of p.open) {
    log(`alert: open issue for ${row.code} (${row.state})`);
    if (!dryRun) await gh("POST", "/issues", { title: kind.title(row), body: kind.body(row, checkedAt, runUrl) });
  }
  for (const { number, row } of p.update) {
    log(`alert: update issue #${number} for ${row.code} (${row.state})`);
    if (!dryRun) await gh("PATCH", `/issues/${number}`, { body: kind.body(row, checkedAt, runUrl) });
  }
  for (const { number, row } of p.close) {
    log(`alert: close issue #${number}, ${row.code} is ${row.state}`);
    if (!dryRun) {
      await gh("POST", `/issues/${number}/comments`, { body: `${row.source} is ${row.state} again (checked ${checkedAt}${runUrl ? ` in ${runUrl}` : ""}).${row.newest ? ` Newest record: ${row.newest}.` : ""}` });
      await gh("PATCH", `/issues/${number}`, { state: "closed", state_reason: "completed" });
    }
  }
  return p;
}
