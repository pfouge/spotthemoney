// Job: send the pending rows of alert_outbox through the mailer MAIL_PROVIDER names (none by
// default, and then this reports a skip). Not in the daily batch.
//
// Four things stop a send: the database switch (alerts_enabled) is off; no mailer; no
// ALERTS_POSTAL_ADDRESS, or a row written without it; and, unless MAIL_TEST_ONLY is exactly
// "0", an address that is not in MAIL_TEST_RECIPIENTS (those rows are left as they are).
// A row is tried MAX_SEND_ATTEMPTS times, once per run, then marked failed.
//
// Nothing logged or stored in the stats names an address, a token or an account.

import type { IngestRunResult } from "@stm/shared";
import { getDb } from "../lib/db.js";
import { unsubscribeUrl } from "../lib/digest.js";
import { getMailer, isTestOnly, mayReceive, MAX_SEND_ATTEMPTS, MORNING_SEND_MAX_AGE_HOURS, scrubError, unsubscribeHeaders, type Mailer } from "../lib/mailer.js";

const SOURCE = "alerts_send";

export async function runAlertsSend(): Promise<IngestRunResult> {
  const sql = getDb();
  const now = process.env.ALERTS_NOW ? new Date(process.env.ALERTS_NOW) : new Date();
  if (Number.isNaN(now.getTime())) return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "failed", error: "ALERTS_NOW is not a date" };
  const site = (process.env.PUBLIC_SITE_URL || "https://spotthemoney.com").replace(/\/$/, "");
  const stats: Record<string, unknown> = { test_only: isTestOnly() };
  const done = (status: "success" | "failed", note: string): IngestRunResult => {
    if (status === "success") { stats.skipped = note; console.log(`↷ ${SOURCE}: ${note}`); }
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status, stats, ...(status === "failed" ? { error: note } : {}) };
  };

  let mailer: Mailer | null;
  try { mailer = getMailer(); } catch (err) { return done("failed", err instanceof Error ? err.message : String(err)); }
  if (!mailer) return done("success", "no email provider is configured (MAIL_PROVIDER is unset)");
  const [sw] = await sql<{ on: boolean }[]>`
    select coalesce((select value = 'true'::jsonb from app_settings where key = 'alerts_enabled'), false) as on`;
  if (sw?.on !== true) return done("success", "email alerts are switched off (app_settings alerts_enabled is false)");
  const postal = process.env.ALERTS_POSTAL_ADDRESS?.trim();
  if (!postal) return done("failed", "ALERTS_POSTAL_ADDRESS is not set: nothing was sent");

  const rows = await sql<{ id: string; kind: string; to_email: string; subject: string; body_text: string; body_html: string | null; created_at: Date; unsub_token: string }[]>`
    select o.id::text as id, o.kind, o.to_email, o.subject, o.body_text, o.body_html, o.created_at, p.unsub_token
      from alert_outbox o join alert_prefs p on p.account_id = o.account_id
     -- a morning row can be for saved screens alone (digest 'off'); every way out cancels pending rows
     where o.status = 'pending' and (p.digest <> 'off' or o.kind = 'digest_morning') order by o.id`;

  let sent = 0, held = 0, noAddress = 0, stale = 0, errors = 0, givenUp = 0;
  for (const r of rows) {
    if (!mayReceive(r.to_email)) { held++; continue; }
    if (r.kind === "digest_morning" && now.getTime() - new Date(r.created_at).getTime() > MORNING_SEND_MAX_AGE_HOURS * 3_600_000) {
      await sql`update alert_outbox set status = 'cancelled', error = 'too old to send' where id = ${r.id} and status = 'pending'`;
      stale++; continue;
    }
    if (!r.body_text.includes(postal)) { noAddress++; continue; }
    await sql.begin(async (tx) => {
      // Locked while it is sent, so two runs cannot both send it; a row cancelled meanwhile is gone.
      const [mine] = await tx`select id from alert_outbox where id = ${r.id} and status = 'pending' for update skip locked`;
      if (!mine) return;
      try {
        const res = await mailer.send({ to: r.to_email, subject: r.subject, text: r.body_text, html: r.body_html ?? "",
          headers: unsubscribeHeaders(unsubscribeUrl(site, r.unsub_token)) });
        await tx`update alert_outbox set status = 'sent', sent_at = ${now}, attempts = attempts + 1, provider_message_id = ${res.id}, error = null where id = ${r.id}`;
        sent++;
      } catch (err) {
        const [after] = await tx<{ status: string }[]>`
          update alert_outbox set attempts = attempts + 1, error = ${scrubError(err instanceof Error ? err.message : String(err))},
                 status = case when attempts + 1 >= ${MAX_SEND_ATTEMPTS} then 'failed' else 'pending' end
           where id = ${r.id} returning status`;
        errors++; if (after?.status === "failed") givenUp++;
      }
    });
  }

  Object.assign(stats, { pending: rows.length, sent, held_by_test_only: held, held_without_postal_address: noAddress,
    cancelled_as_stale: stale, send_errors: errors, marked_failed: givenUp });
  console.log(`${SOURCE}: ${rows.length} pending, ${sent} sent, ${held} held (test only), ${errors} error(s)`);
  const status = errors === 0 ? "success" : sent === 0 ? "failed" : "partial";
  return { source: SOURCE, rowsSeen: rows.length, rowsChanged: sent, status, stats, ...(status === "failed" ? { error: "no email could be sent" } : {}) };
}
