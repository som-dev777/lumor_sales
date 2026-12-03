// Which Better Auth web endpoints are reachable, and the checks before they run (F31, D-067).
// Only the OAuth endpoints Claude needs are open; password sign-in, sign-up and the rest stay
// reachable only through our Server Actions (with the login lockout).
import { isAllowedRedirectUri } from "@/lib/mcp/config";

const OPEN: Record<string, readonly string[]> = {
  "/api/auth/oauth2/authorize": ["GET"],
  "/api/auth/oauth2/token": ["POST"],
  "/api/auth/oauth2/register": ["POST"],
  "/api/auth/oauth2/revoke": ["POST"],
  "/api/auth/jwks": ["GET"],
  "/api/auth/.well-known/oauth-authorization-server": ["GET"],
  "/api/auth/.well-known/openid-configuration": ["GET"],
};

/** Grants a registered client may ask for (no client_credentials: Claude acts as a user). */
const GRANTS = new Set(["authorization_code", "refresh_token"]);

function oauthError(status: number, error: string, description: string): Response {
  return Response.json(
    { error, error_description: description },
    { status, headers: { "cache-control": "no-store" } },
  );
}

const notFound = () => new Response("Not found", { status: 404 });

/**
 * Checks a request to /api/auth/…. Returns a Response to send instead (refused), or null to
 * pass the request on to Better Auth.
 */
export async function oauthGate(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const methods = OPEN[path];
  if (!methods) return notFound();
  if (request.method === "OPTIONS") return null;
  if (!methods.includes(request.method)) {
    return new Response(null, { status: 405, headers: { allow: methods.join(", ") } });
  }

  if (path === "/api/auth/oauth2/authorize") {
    const redirectUri = url.searchParams.get("redirect_uri");
    if (!redirectUri || !isAllowedRedirectUri(redirectUri)) {
      return oauthError(400, "invalid_request", "This return address isn't allowed.");
    }
  }

  if (path === "/api/auth/oauth2/register") {
    let body: Record<string, unknown>;
    try {
      body = (await request.clone().json()) as Record<string, unknown>;
    } catch {
      return oauthError(400, "invalid_client_metadata", "The registration must be JSON.");
    }
    const uris = body.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      !uris.every((u) => typeof u === "string" && isAllowedRedirectUri(u))
    ) {
      return oauthError(
        400,
        "invalid_redirect_uri",
        "Only Claude's return address and localhost can be registered.",
      );
    }
    const grants = body.grant_types;
    if (grants !== undefined) {
      if (!Array.isArray(grants) || !grants.every((g) => typeof g === "string" && GRANTS.has(g))) {
        return oauthError(
          400,
          "invalid_client_metadata",
          "Only authorization_code and refresh_token are allowed.",
        );
      }
    }
  }
  return null;
}
