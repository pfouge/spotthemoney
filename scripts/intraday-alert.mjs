// intraday.yml's alert: one GitHub issue while the intraday update fails, closed by the next
// success (GitHub emails the owner for each issue).   node scripts/intraday-alert.mjs ok|failed
import { syncSourceIssues, INTRADAY_ALERT, INTRADAY_CODE } from "./lib/source-alerts.mjs";

const failed = process.argv[2] !== "ok";
const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id, GITHUB_SERVER_URL: server } = process.env;
if (!token || !repo) { console.error("GITHUB_TOKEN or GITHUB_REPOSITORY not set"); process.exit(1); }
await syncSourceIssues({
  kind: INTRADAY_ALERT, token, repo,
  runUrl: id ? `${server ?? "https://github.com"}/${repo}/actions/runs/${id}` : null,
  rows: [{ source: "Intraday update", code: INTRADAY_CODE, state: failed ? "FAILING" : "OK", note: failed ? "the load or the redeploy did not succeed: see the run" : "" }],
});
