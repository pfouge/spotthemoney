// The canonical-host check for verify-live (2026-11-29). Google had picked http:// and www copies of
// some pages over https://spotthemoney.com, so a Cloudflare redirect rule now sends both to the apex
// with a 301. The site is prerendered on Workers, so most pages never reach the middleware and the
// redirect cannot live in code; this check is how a deploy notices if the rule is lost.
//
// Pure functions, so scripts/canonical-redirect.test.ts can test them without a network.

export const APEX = "spotthemoney.com";

/** True when the verifier targets the production site (the apex or www). Localhost, 127.0.0.1,
 *  previews and any other host are not production, so the check is skipped there. */
export function isProductionTarget(base) {
  let u;
  try { u = new URL(base); } catch { return false; }
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  return host === APEX || host === `www.${APEX}`;
}

/** The two non-canonical spellings of a path and the URL each must redirect to. `path` is a
 *  root-relative path with any query string, e.g. "/stocks/?q=x". */
export function redirectProbes(path) {
  const p = path.startsWith("/") ? path : `/${path}`;
  const to = `https://${APEX}${p}`;
  return [
    { from: `https://www.${APEX}${p}`, to },
    { from: `http://${APEX}${p}`, to },
  ];
}

/** Does a response redirect `from` to exactly `to`? Status must be 301 and the Location header,
 *  read relative to `from`, must equal `to` with the same scheme, host, path and query.
 *  Returns null when it does, or the reason it does not. */
export function redirectProblem(from, to, status, location) {
  if (Number(status) !== 301) return `${from} answered ${status}${location ? ` (Location ${location})` : ""}, expected 301 to ${to}`;
  if (!location) return `${from} answered 301 with no Location, expected ${to}`;
  let got;
  try { got = new URL(location, from); } catch { return `${from} answered 301 with an unreadable Location: ${location}`; }
  const want = new URL(to);
  if (got.protocol !== want.protocol || got.host !== want.host || got.pathname !== want.pathname || got.search !== want.search) {
    return `${from} redirects to ${got.href}, expected ${want.href}`;
  }
  return null;
}
