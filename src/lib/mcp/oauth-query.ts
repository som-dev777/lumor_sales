// The OAuth sign-in hand-off between Better Auth's authorize step and the login page (F31).
// Browser-safe: no server imports.

/** Signed parameters the provider adds to the login and consent pages' address. */
const SIGNED_QUERY_PARAMS = ["sig", "exp", "ba_iat", "ba_pl"];

/** Was the login page opened by an OAuth authorize request (e.g. Claude connecting)? */
export function isOAuthLogin(query: URLSearchParams): boolean {
  return query.has("client_id") && query.has("response_type") && query.has("sig");
}

/** The authorize address to resume with after logging in (signed parameters removed). */
export function authorizeResumeUrl(query: URLSearchParams): string {
  const q = new URLSearchParams(query);
  for (const p of SIGNED_QUERY_PARAMS) q.delete(p);
  return `/api/auth/oauth2/authorize?${q.toString()}`;
}
