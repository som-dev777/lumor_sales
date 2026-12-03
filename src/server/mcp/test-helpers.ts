// Test helpers for the MCP connector (F31): a fresh database, the real OAuth flow (register →
// authorize with PKCE → consent → token), and MCP calls over HTTP. Tests only.
import { createHash, randomBytes } from "node:crypto";
import { createAuth, type Auth } from "@/lib/auth";
import { createTestDb } from "@/lib/db/test-db";
import type { Role } from "@/lib/db/enums";
import { mcpResource } from "@/lib/mcp/config";
import { createUserWithPassword } from "../users";
import { mcpHttpHandler } from "./http";
import { oauthGate } from "./oauth-gate";

export const BASE = "http://localhost:3000";
export const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
export const PASSWORD = "correct-horse-battery";

export type McpEnv = Awaited<ReturnType<typeof createMcpEnv>>;

export async function createMcpEnv() {
  const t = await createTestDb();
  const auth: Auth = createAuth(t.db, { nextJs: false });
  await auth.$context;
  const mcp = mcpHttpHandler(auth, t.db);

  /** The /api/auth route: the allowlist, then Better Auth. */
  async function authRoute(request: Request) {
    return (await oauthGate(request)) ?? auth.handler(request);
  }

  async function makeUser(email: string, role: Role = "User", name = "Asha Rep") {
    return createUserWithPassword(t.db, { name, email, role, password: PASSWORD, createdBy: null });
  }

  async function sessionCookie(email: string) {
    const res = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
      returnHeaders: true,
    });
    const setCookie = res.headers.get("set-cookie") ?? "";
    return setCookie
      .split(/,(?=\s*[^;,=\s]+=)/)
      .map((c) => c.split(";")[0].trim())
      .join("; ");
  }

  async function register(redirectUri = CLAUDE_CALLBACK, extra: Record<string, unknown> = {}) {
    return authRoute(
      new Request(`${BASE}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          ...extra,
        }),
      }),
    );
  }

  /**
   * The whole sign-in as Claude does it. Returns the tokens, or the step that stopped it.
   * `accept: false` = the user clicks Deny.
   */
  async function connect(email: string, { accept = true } = {}) {
    const reg = (await (await register()).json()) as { client_id: string };
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const cookie = await sessionCookie(email);
    const q = new URLSearchParams({
      response_type: "code",
      client_id: reg.client_id,
      redirect_uri: CLAUDE_CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "xyz",
      scope: "openid profile email offline_access",
      resource: mcpResource(),
    });
    const authorize = await authRoute(
      new Request(`${BASE}/api/auth/oauth2/authorize?${q}`, { headers: { cookie } }),
    );
    const consentUrl = new URL(authorize.headers.get("location") ?? "", BASE);
    if (!consentUrl.pathname.endsWith("/oauth/consent")) {
      return { step: "authorize" as const, status: authorize.status, location: consentUrl };
    }
    const consent = (await auth.api.oauth2Consent({
      body: { accept, oauth_query: consentUrl.search.slice(1) },
      headers: new Headers({ cookie }),
    })) as { url: string };
    const back = new URL(consent.url);
    const code = back.searchParams.get("code");
    if (!code) return { step: "consent" as const, location: back, clientId: reg.client_id };
    const token = await authRoute(
      new Request(`${BASE}/api/auth/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: CLAUDE_CALLBACK,
          client_id: reg.client_id,
          code_verifier: verifier,
          resource: mcpResource(),
        }),
      }),
    );
    const body = (await token.json()) as {
      access_token: string;
      refresh_token?: string;
      error?: string;
    };
    if (!body.access_token) throw new Error(`Token step failed: ${JSON.stringify(body)}`);
    return {
      step: "done" as const,
      clientId: reg.client_id,
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? null,
      consentUrl,
    };
  }

  async function refresh(clientId: string, refreshToken: string) {
    return authRoute(
      new Request(`${BASE}/api/auth/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: clientId,
          resource: mcpResource(),
        }),
      }),
    );
  }

  let nextId = 1;
  /** One JSON-RPC request to /api/mcp (2025-06-18 protocol, as claude.ai speaks it). */
  async function rpc(token: string | null, method: string, params: Record<string, unknown> = {}) {
    const res = await mcp(
      new Request(`${BASE}/api/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
      }),
    );
    const text = await res.text();
    let json: { result?: unknown; error?: unknown } | null = null;
    const data = text
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    try {
      json = JSON.parse(data.length ? data[data.length - 1] : text);
    } catch {
      json = null;
    }
    return { res, json, text };
  }

  /** Calls a tool; returns its parsed JSON result and whether it was an error. */
  async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
    const { json, res } = await rpc(token, "tools/call", { name, arguments: args });
    const result = json?.result as
      { content: { type: string; text: string }[]; isError?: boolean } | undefined;
    if (!result) throw new Error(`No result (${res.status}): ${JSON.stringify(json)}`);
    const text = result.content[0]?.text ?? "{}";
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = { error: text };
    }
    return { isError: Boolean(result.isError), body };
  }

  return {
    t,
    auth,
    mcp,
    authRoute,
    makeUser,
    sessionCookie,
    register,
    connect,
    refresh,
    rpc,
    callTool,
  };
}
