// Sending email, without naming a delivery company: the owner chooses one, and its adapter is
// then added to MAILERS under a code he sets in MAIL_PROVIDER. Only a `log` mailer for tests
// exists, which writes each message to a folder and works with a local database only.
//
// TEST ONLY BY DEFAULT: unless MAIL_TEST_ONLY is exactly "0", mail goes only to the addresses in
// MAIL_TEST_RECIPIENTS.

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface MailMessage { to: string; subject: string; text: string; html: string; headers: Record<string, string> }
export interface Mailer { code: string; send(msg: MailMessage): Promise<{ id: string }> }
type Env = Record<string, string | undefined>;

/** Tries before an outbox row is marked failed. */
export const MAX_SEND_ATTEMPTS = 3;
/** A morning email older than this is cancelled, not sent: it was for before that day's open. */
export const MORNING_SEND_MAX_AGE_HOURS = 12;

export function isLocalDatabase(url: string | undefined): boolean {
  try {
    const u = new URL(url ?? "");
    // a ?host= parameter overrides the host in the address
    return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) && !u.searchParams.has("host");
  } catch { return false; }
}

function logMailer(env: Env): Mailer {
  const dir = env.MAIL_LOG_DIR?.trim();
  if (!dir) throw new Error("MAIL_LOG_DIR is not set");
  if (!isLocalDatabase(env.DATABASE_URL)) throw new Error("the log mailer runs against a local database only");
  return {
    code: "log",
    async send(msg) {
      const id = `log-${randomUUID()}`;
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${id}.json`), JSON.stringify(msg, null, 2));
      return { id };
    },
  };
}

const MAILERS: Record<string, (env: Env) => Mailer> = { log: logMailer };

/** The mailer MAIL_PROVIDER names; null when it is unset. An unknown code is an error. */
export function getMailer(env: Env = process.env): Mailer | null {
  const code = env.MAIL_PROVIDER?.trim();
  if (!code) return null;
  const make = Object.hasOwn(MAILERS, code) ? MAILERS[code] : undefined;
  if (!make) throw new Error("MAIL_PROVIDER names no mailer this code has");
  return make(env);
}

export const isTestOnly = (env: Env = process.env): boolean => env.MAIL_TEST_ONLY !== "0";
export function mayReceive(to: string, env: Env = process.env): boolean {
  if (!isTestOnly(env)) return true;
  const allowed = (env.MAIL_TEST_RECIPIENTS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(to.trim().toLowerCase());
}

/** RFC 8058: the mail program may unsubscribe with one POST. */
export const unsubscribeHeaders = (url: string): Record<string, string> => ({
  "List-Unsubscribe": `<${url}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

/** An error text fit to store: no address, no unsubscribe token. */
export const scrubError = (s: string): string =>
  s.replace(/[^\s<>"']+@[^\s<>"']+/g, "[address]").replace(/[0-9a-f]{64}/gi, "[token]").slice(0, 300);
