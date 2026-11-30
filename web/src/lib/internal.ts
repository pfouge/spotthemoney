// Internal traffic (2026-11-29). The people who run the site open /internal/ once on each of
// their devices; it sets a first-party cookie, and while the cookie is set every GA4 hit carries
// traffic_type=internal, which a GA4 data filter leaves out of the reports. Pure, so
// scripts/internal.test.ts can test it; the page and Analytics.astro use the same name.

export const INTERNAL_COOKIE = "stm_internal";
/** 400 days, the longest lifetime Chrome keeps a cookie. */
export const INTERNAL_MAX_AGE = 400 * 24 * 60 * 60;

/** Is the internal cookie set in this cookie string (document.cookie)? */
export function isInternal(cookie: string | null | undefined): boolean {
  return (cookie ?? "").split(";").some((c) => c.trim() === `${INTERNAL_COOKIE}=1`);
}

/** The string to assign to document.cookie to set (true) or clear (false) the cookie. */
export function internalCookie(on: boolean, secure: boolean): string {
  return `${INTERNAL_COOKIE}=${on ? "1" : ""}; Max-Age=${on ? INTERNAL_MAX_AGE : 0}; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
}
