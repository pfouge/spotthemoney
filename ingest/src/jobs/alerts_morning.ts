// Job: the morning email (item 12). IT SENDS NOTHING: it writes rows into alert_outbox, and
// alerts_send sends them. Not in the daily batch; it runs only when named.
//
//   npm run ingest -- alerts_morning alerts_send
//
// WHEN. On a US trading day (New York date), before 09:30 New York time. MORNING_FORCE=1 runs it
// at any time (tests, a hand run).
// SWITCH. While app_settings 'alerts_enabled' is false it writes nothing and reports a skip.
// ALERTS_DRY_RUN=1 builds every email and writes nothing at all, switch on or off.
// ADDRESS. A commercial email carries the sender's postal address: without ALERTS_POSTAL_ADDRESS
// no real row is written.
// SETUPS come from the live site's /data/setups.json (SITE_URL), so the setup rules are not
// repeated here. A file that cannot be read means no setups section, never a failure. A setup
// keeps the key it was first given while its ticker stays listed (setup_events).
// SAVED SCREENS (item 15). An account with a screen alert on gets the new matches in the same one
// email, whether or not it has the morning email (without it: screens only, and its digest clock
// is not touched). Matches come from the live site's /data/stock-screener.json run through the
// screener's own rules, loaded from web/src/lib/stockscreen.ts when the job runs, so there is one
// copy of them. The loading is by URL because the ingest typecheck does not cover web/.
// FOLLOWED PAGES use the digest's rows and rules (alerts_digest.ts, lib/digest.ts).
// ONCE. Whatever is put in an email is written to alert_sent_items in the same transaction as the
// email, so a trade or a setup is never sent to an account twice; one morning email per day.
//
// The stats carry counts only: no address, no account id.

import { NO_LABEL, type IngestRunResult } from "@stm/shared";
import { getDb } from "../lib/db.js";
import { buildItems } from "../lib/digest.js";
import { loadForm4Labels } from "../lib/form4class.js";
import { fetchJson } from "../lib/http.js";
import { composeMorning, isNewSetup, morningGate, parseScreenerFile, parseSetupsFile, screenMatches, SETUP_RELIST_GAP_DAYS,
  type MorningSetup, type SavedScreen, type ScreenData, type ScreenRules, type SetupsFile } from "../lib/morning.js";
import { MAX_ROWS, rowsFor, SETTLE_MINUTES } from "./alerts_digest.js";

const SOURCE = "alerts_morning";

interface Pref { account_id: string; digest: string; unsub_token: string; last_digest_at: Date; email: string | null; morning_setups: boolean; morning_followed: boolean }
type Sql = ReturnType<typeof getDb>;
interface NewSetup { key: string; setup: MorningSetup }

/** Record what the file lists and return the setups that are still new. A dry run only reads. */
async function newSetups(sql: Sql, file: SetupsFile, now: Date, today: string, write: boolean): Promise<NewSetup[]> {
  const out: NewSetup[] = [];
  const seenSince = new Date(now.getTime() - SETUP_RELIST_GAP_DAYS * 86_400_000);
  for (const s of file.setups) {
    const [known] = await sql<{ id: number; setup_key: string; first_public: string }[]>`
      select id::int as id, setup_key, first_public::text as first_public from setup_events
       where ticker = ${s.ticker} and last_seen_at >= ${seenSince} order by last_seen_at desc limit 1`;
    let key = known?.setup_key ?? `${s.ticker}|${s.filed}`;
    let first = known?.first_public ?? s.filed;
    if (write && known) {
      await sql`update setup_events set last_seen_at = ${now}, reasons = ${s.reasons}, summary = ${sql.json(s as never)} where id = ${known.id}`;
    } else if (write) {
      const [row] = await sql<{ setup_key: string; first_public: string }[]>`
        insert into setup_events (setup_key, ticker, reasons, first_public, summary, created_at, last_seen_at)
        values (${key}, ${s.ticker}, ${s.reasons}, ${s.filed}, ${sql.json(s as never)}, ${now}, ${now})
        on conflict (setup_key) do update set last_seen_at = excluded.last_seen_at
        returning setup_key, first_public::text as first_public`;
      key = row!.setup_key; first = row!.first_public;
    }
    if (isNewSetup(first, today)) out.push({ key, setup: s });
  }
  return out;
}

/** The screener's own rules (web/src/lib/stockscreen.ts): see SAVED SCREENS above. */
export const screenerRules = async (): Promise<ScreenRules> =>
  (await import(new URL("../../../web/src/lib/stockscreen.ts", import.meta.url).href)) as ScreenRules;

/** Screens with their alert on, by account. Empty before migration 0049. */
async function alertingScreens(sql: Sql): Promise<Map<string, SavedScreen[]>> {
  const out = new Map<string, SavedScreen[]>();
  const [t] = await sql<{ ok: boolean }[]>`select to_regclass('public.saved_screens') is not null as ok`;
  if (!t?.ok) return out;
  for (const r of await sql<(SavedScreen & { account_id: string })[]>`
    select account_id, id::text as id, name, screen, alert_since as since from saved_screens where alert order by created_at, id`) {
    const had = out.get(r.account_id);
    if (had) had.push(r); else out.set(r.account_id, [r]);
  }
  return out;
}

export async function runAlertsMorning(): Promise<IngestRunResult> {
  const sql = getDb();
  const dryRun = process.env.ALERTS_DRY_RUN === "1";
  // ALERTS_NOW is for tests only: the run time, as an ISO timestamp.
  const now = process.env.ALERTS_NOW ? new Date(process.env.ALERTS_NOW) : new Date();
  if (Number.isNaN(now.getTime())) return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "failed", error: "ALERTS_NOW is not a date" };
  const postal = process.env.ALERTS_POSTAL_ADDRESS?.trim() || null;
  const site = (process.env.PUBLIC_SITE_URL || "https://spotthemoney.com").replace(/\/$/, "");
  const dataSite = (process.env.SITE_URL || "https://spotthemoney.com").replace(/\/$/, "");
  const stats: Record<string, unknown> = { dry_run: dryRun, postal_address_set: postal != null };
  const skip = (why: string): IngestRunResult => {
    stats.skipped = why;
    console.log(`↷ ${SOURCE}: ${why}`);
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "success", stats };
  };

  const gate = morningGate(now, process.env.MORNING_FORCE === "1");
  if (!gate.run) return skip(gate.reason!);
  const [sw] = await sql<{ on: boolean }[]>`
    select coalesce((select value = 'true'::jsonb from app_settings where key = 'alerts_enabled'), false) as on`;
  stats.switch_on = sw?.on === true;
  if (!stats.switch_on && !dryRun) return skip("email alerts are switched off (app_settings alerts_enabled is false)");
  if (!postal && !dryRun) {
    const error = "ALERTS_POSTAL_ADDRESS is not set: an email needs the sender's postal address, so nothing was written";
    return { source: SOURCE, rowsSeen: 0, rowsChanged: 0, status: "failed", error, stats };
  }

  let file: SetupsFile | null = null;
  try { file = parseSetupsFile(await fetchJson(`${dataSite}/data/setups.json`, { retries: 1 }), now); } catch { file = null; }
  stats.setups_file_read = file != null;
  if (!file) console.log(`${SOURCE}: the setups file could not be used; emails have no setups section`);
  const fresh = file ? await newSetups(sql, file, now, gate.day, !dryRun) : [];
  stats.setups_listed = file?.setups.length ?? 0;
  stats.setups_new = fresh.length;

  const screens = await alertingScreens(sql);
  let data: ScreenData | null = null, rules: ScreenRules | null = null;
  if (screens.size) {
    try { data = parseScreenerFile(await fetchJson(`${dataSite}/data/stock-screener.json`, { retries: 1 }), now); } catch { data = null; }
    if (data) rules = await screenerRules();
    else console.log(`${SOURCE}: the screener file could not be used; no saved-screen matches in this run`);
    stats.screener_file_read = data != null;
  }

  const prefs = await sql<Pref[]>`
    select p.account_id, p.digest, p.unsub_token, p.last_digest_at, p.morning_setups, p.morning_followed, nullif(btrim(a.email), '') as email
      from alert_prefs p join accounts a on a.id = p.account_id
     where p.digest = 'morning' or p.account_id = any(${[...screens.keys()]}::text[]) order by p.account_id`;
  const end = new Date(now.getTime() - SETTLE_MINUTES * 60_000);
  let written = 0, nothingNew = 0, noEmail = 0, already = 0, changed = 0, failed = 0, rowsSeen = 0, items = 0;
  let firstError: string | null = null;

  for (const p of prefs) {
    if (!p.email) { noEmail++; continue; }
    try {
      const [today] = await sql`
        select 1 from alert_outbox where account_id = ${p.account_id} and kind = 'digest_morning' and status <> 'cancelled'
           and (created_at at time zone 'America/New_York')::date = ${gate.day}::date limit 1`;
      if (today) { already++; continue; }
      const sent = new Set((await sql<{ item_key: string }[]>`select item_key from alert_sent_items where account_id = ${p.account_id}`).map((r) => r.item_key));
      // an account here for its screens alone gets no setups and no followed trades
      const morning = p.digest === "morning";
      const setups = morning && p.morning_setups ? fresh.filter((s) => !sent.has(`s:${s.key}`)) : [];
      const last = new Date(p.last_digest_at);
      let rows = morning && p.morning_followed && end > last ? await rowsFor(sql, p.account_id, last, end) : [];
      if (rows.length > MAX_ROWS) rows = rows.slice(0, MAX_ROWS);
      rows = rows.filter((r) => !sent.has(`t${r.txnId}`));
      rowsSeen += rows.length;
      const labels = await loadForm4Labels(sql, rows.filter((r) => r.source === "sec_form4").map((r) => r.filingId));
      for (const r of rows) if (r.source === "sec_form4") r.cls = labels.get(r.txnId) ?? NO_LABEL;
      const followed = buildItems(rows, site);
      const matched = data && rules ? screenMatches(rules, data, screens.get(p.account_id) ?? [], sent) : [];
      const email = setups.length + followed.length + matched.length > 0
        ? composeMorning({ screens: matched, morning, setups: setups.map((s) => s.setup), since: file?.since ?? gate.day, items: followed,
            stocksOnly: rows.every((r) => r.matchKind === "stock" || r.matchKind === "company"), site, unsubToken: p.unsub_token, postalAddress: postal })
        : null;
      if (dryRun) {
        if (email) { written++; items += email.itemCount; } else nothingNew++;
        continue;
      }
      const keys = [...setups.map((s) => `s:${s.key}`), ...rows.map((r) => `t${r.txnId}`), ...matched.flatMap((m) => m.keys)];
      const outcome = await sql.begin(async (tx) => {
        // The setting may have changed since it was read: lock it and look again.
        const [cur] = await tx<{ digest: string; last_digest_at: Date }[]>`
          select digest, last_digest_at from alert_prefs where account_id = ${p.account_id} for update`;
        if (!cur || cur.digest !== p.digest || (morning && new Date(cur.last_digest_at).getTime() !== last.getTime())) return "changed";
        if (matched.length) {
          // a screen turned off or removed since it was read: write nothing, the next run reads again
          const on = new Set((await tx<{ id: string }[]>`select id::text as id from saved_screens where account_id = ${p.account_id} and alert`).map((r) => r.id));
          if (matched.some((m) => !on.has(m.id))) return "changed";
        }
        let wrote = false;
        if (email) {
          // an account that opted in inside the settling time has no period yet; the row still needs one
          const start = morning && last < end ? last : new Date(end.getTime() - 60_000);
          const ins = await tx`
            insert into alert_outbox (account_id, kind, period_start, period_end, to_email, subject, body_text, body_html, item_count, created_at)
            values (${p.account_id}, 'digest_morning', ${start}, ${end}, ${p.email}, ${email.subject}, ${email.text}, ${email.html}, ${email.itemCount}, ${now})
            on conflict (account_id, kind, period_end) do nothing returning id`;
          if (ins.length === 0) return "nothing";
          wrote = true;
          for (const key of keys) await tx`insert into alert_sent_items (account_id, item_key, sent_at) values (${p.account_id}, ${key}, ${now}) on conflict do nothing`;
        }
        if (morning) await tx`update alert_prefs set last_digest_at = greatest(last_digest_at, ${end}), updated_at = now() where account_id = ${p.account_id}`;
        return wrote ? "written" : "nothing";
      });
      if (outcome === "changed") changed++;
      else if (outcome === "written") { written++; items += email!.itemCount; }
      else nothingNew++;
    } catch (err) {
      failed++;
      firstError ??= err instanceof Error ? err.message : String(err);
    }
  }

  Object.assign(stats, { accounts_opted_in: prefs.length, accounts_with_screen_alerts: screens.size, emails_written: written, nothing_new: nothingNew, no_email: noEmail,
    already_today: already, setting_changed_during_run: changed, items, accounts_failed: failed });
  if (firstError) stats.first_error = firstError.slice(0, 300);
  console.log(`${SOURCE}: ${prefs.length} account(s) with an email on, ${written} email(s) ${dryRun ? "built (dry run, nothing written)" : "written"}, ${nothingNew} with nothing new, ${failed} failed`);
  const done = dryRun ? 0 : written;
  if (failed > 0 && written + nothingNew === 0) return { source: SOURCE, rowsSeen, rowsChanged: done, status: "failed", error: `every account failed: ${firstError}`, stats };
  return { source: SOURCE, rowsSeen, rowsChanged: done, status: failed > 0 ? "partial" : "success", stats };
}
