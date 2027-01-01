// How freshness-check.mjs judges one source (rule made explicit 2026-10-12).
//
// One bad day at an upstream API is not an emergency: lda.gov answered HTTP 503 on Oct 9 and 10
// and the whole ingest run went red although the data was one day old. So:
//
//   OK              last run succeeded (or was partial) and the newest record is within its allowance
//   WARN            the LAST run failed, but a successful run happened within the allowance
//                   (runDays × 24 h; 48 h for daily sources) — shown in the summary and as an
//                   Actions warning, does NOT fail the run
//   FAILING         no successful run within the allowance (a failure that persisted), or never ran
//   STALE           runs succeed but the newest record is older than the source's data allowance
//   NOT CONFIGURED  the job reports a skip (missing key or switched off) — listed, never fails
//
// Only FAILING and STALE fail the run.
// dataUnit (2026-12-12): "days" (calendar, the default) or "business days" (weekdays that are
// not federal holidays or EDGAR closures, scripts/lib/sec-calendar.mjs). The EDGAR-index sources
// use 2 business days: the market-wide Form 4 feed stood still for 8 calendar days in December
// 2026 while a 6-calendar-day allowance stayed quiet for most of them.
// runBusinessDays (2027-01): for a job that runs on trading days only (intraday.yml). The last
// successful run may be that many business days old, so a weekend or holiday is never stale.
export const INTRADAY_RUN_BUSINESS_DAYS = 1;
export function classify({ run, okAgeHours, runDays, hasNewest, dataAgeDays, dataDays, newestStr, dataUnit = "days", okBusinessDays, runBusinessDays }) {
  const byBusiness = runBusinessDays != null;
  const allowH = byBusiness ? null : runDays * 24;
  if (!run) return { state: "FAILING", why: "never ran" };
  if (run.skipped) return { state: "NOT CONFIGURED", why: run.skipped };
  const allowance = byBusiness ? `${runBusinessDays} business day(s)` : `${allowH} h`;
  if (okAgeHours == null || (byBusiness ? okBusinessDays > runBusinessDays : okAgeHours > allowH)) {
    const lastErr = run.status === "failed" && run.error ? ` — last error: ${run.error}` : "";
    return { state: "FAILING", why: `no successful run in ${okAgeHours == null ? "ever" : `${Math.round(okAgeHours)} h`} (allowance ${allowance})${lastErr}` };
  }
  if (run.status === "failed") {
    return { state: "WARN", why: `last run failed (${run.error ?? "no error text"}); last success ${Math.round(okAgeHours)} h ago — fails if none within ${allowance}` };
  }
  if (hasNewest && (dataAgeDays == null || dataAgeDays > dataDays)) {
    const age = dataAgeDays == null ? "" : `${dataAgeDays} ${dataUnit} old, `;
    return { state: "STALE", why: `newest record ${newestStr ?? "—"} (${age}allowance ${dataDays} ${dataUnit})` };
  }
  return { state: "OK", why: "" };
}
export const FAILS = new Set(["FAILING", "STALE"]);
