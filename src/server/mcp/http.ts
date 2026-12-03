// The /api/mcp request handler (F31, D-067): verifies the OAuth access token (Better Auth),
// resolves the caller, and serves one stateless Streamable HTTP request.
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Auth } from "@/lib/auth";
import type { Db } from "@/lib/db/client";
import { mcpResource } from "@/lib/mcp/config";
import { resolveCaller } from "./context";
import { buildMcpServer } from "./server";

/** 401 with the protected-resource pointer, for a token whose user may no longer connect. */
function unauthorised(): Response {
  const base = new URL(mcpResource());
  const metadata = `${base.origin}/.well-known/oauth-protected-resource${base.pathname}`;
  return Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32001, message: "Access revoked or not allowed. Connect again." },
      id: null,
    },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${metadata}"`,
      },
    },
  );
}

export function mcpHttpHandler(auth: Auth, db: Db): (request: Request) => Promise<Response> {
  return requireMcpAuth(
    auth,
    async (request, claims) => {
      const caller = await resolveCaller(db, claims);
      if (!caller) return unauthorised();
      const handler = createMcpHandler(() => buildMcpServer(db, caller), {
        onerror: (e) => console.error("MCP transport error:", e.message),
      });
      return handler.fetch(request);
    },
    { resource: mcpResource() },
  );
}
