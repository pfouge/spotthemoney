// What the weekly Senate reminder does with its one issue (2026-11-29). Pure; used by
// scripts/senate-refresh-check.ts and tested in scripts/senate-refresh.test.ts.
import type { Freshness } from "../../web/src/lib/senate-freshness";
import { SENATE_REFRESH_DAYS, CONGRESS_SIGNAL_MAX_DAYS } from "../../web/src/lib/senate-freshness";

export const ISSUE_TITLE = "Senate refresh due";

/** open: no issue yet and the data is due · update: refresh the open issue's text · close: data is fresh again · none: nothing to do. */
export type IssueAction = "open" | "update" | "close" | "none";

export function planIssue(fr: Freshness, openIssue: number | null): IssueAction {
  const due = fr.state !== "fresh";
  if (due) return openIssue == null ? "open" : "update";
  return openIssue == null ? "none" : "close";
}

/** One line for the log and the run summary. */
export function describe(fr: Freshness, action: IssueAction, openIssue: number | null, dryRun: boolean): string {
  const data = fr.state === "none"
    ? "No published Senate report is on file"
    : `Newest published Senate report filed ${fr.asOf} (${fr.ageDays} day${fr.ageDays === 1 ? "" : "s"} old, allowance ${SENATE_REFRESH_DAYS})`;
  const n = openIssue == null ? "" : ` #${openIssue}`;
  const verb = {
    open: dryRun ? `would open the issue "${ISSUE_TITLE}"` : `opened the issue "${ISSUE_TITLE}"`,
    update: dryRun ? `would update the open issue${n}` : `updated the open issue${n}`,
    close: dryRun ? `would close the issue${n}` : `closed the issue${n}`,
    none: "no issue open, nothing to do",
  }[action];
  return `${fr.state.toUpperCase()}: ${data} — ${verb}${dryRun ? " (dry run: no issue was touched)" : ""}.`;
}

export function issueBody(fr: Freshness, today: string, runUrl: string | null, docUrl = "https://github.com/pfouge/spotthemoney/blob/main/SENATE-REFRESH.md"): string {
  const state = fr.state === "none"
    ? "No Senate report is published on the site."
    : `The newest Senate report on the site was filed **${fr.asOf}**, ${fr.ageDays} days before ${today}.`;
  return [
    state,
    "",
    `Senate trades are refreshed weekly by hand. Follow **[SENATE-REFRESH.md](${docUrl})**: save a new eFD export as \`ingest/data/senate_ptr/export-YYYY-MM-DD.json\`, commit it, then run the **Ingest — Congressional PTR (Python)** workflow.`,
    "",
    `Why it matters: the homepage's Congress boost switches off once Congress data is more than ${CONGRESS_SIGNAL_MAX_DAYS} days old.`,
    "",
    `This issue is kept by the weekly **Senate refresh reminder** workflow: it updates this text while the data is more than ${SENATE_REFRESH_DAYS} days old and closes the issue once it is fresh. Last checked ${today}${runUrl ? ` ([run](${runUrl}))` : ""}.`,
  ].join("\n");
}

export const closeComment = (fr: Freshness, today: string): string =>
  `Senate data is fresh again: newest report filed ${fr.asOf} (${fr.ageDays} days before ${today}). Closed by the weekly Senate refresh reminder.`;
