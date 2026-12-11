import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLog, oauthConsent, user } from "@/lib/db/schema";
import { isAllowedRedirectUri } from "@/lib/mcp/config";
import { listConnectedApps, revokeConnectedApp } from "./grants";
import { BASE, createMcpEnv, type McpEnv } from "./test-helpers";

let env: McpEnv;
beforeEach(async () => {
  env = await createMcpEnv();
});
afterEach(() => env.t.cleanup());

describe("discovery (F31)", () => {
  it("serves protected-resource and authorization-server metadata", async () => {
    const pr = await env.auth.handler(
      new Request(`${BASE}/.well-known/oauth-protected-resource/api/mcp`),
    );
    expect(pr.status).toBe(200);
    const meta = (await pr.json()) as { resource: string; authorization_servers: string[] };
    expect(meta.resource).toBe(`${BASE}/api/mcp`);
    const as = await env.auth.handler(
      new Request(`${BASE}/.well-known/oauth-authorization-server/api/auth`),
    );
    const asMeta = (await as.json()) as Record<string, unknown>;
    expect(asMeta.registration_endpoint).toBe(`${BASE}/api/auth/oauth2/register`);
    expect(asMeta.code_challenge_methods_supported).toContain("S256");
    expect(asMeta.token_endpoint_auth_methods_supported).toContain("none");
  });
});

describe("unauthenticated calls", () => {
  it("get 401 with a resource_metadata pointer", async () => {
    const { res } = await env.rpc(null, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/api/mcp"`,
    );
  });

  it("a made-up token also gets 401", async () => {
    const { res } = await env.rpc("not-a-real-token", "tools/list");
    expect(res.status).toBe(401);
  });
});

describe("the /api/auth allowlist", () => {
  it("refuses everything but the OAuth endpoints (password sign-in stays in Server Actions)", async () => {
    for (const path of [
      "/api/auth/sign-in/email",
      "/api/auth/sign-up/email",
      "/api/auth/get-session",
    ]) {
      const res = await env.authRoute(new Request(`${BASE}${path}`, { method: "POST" }));
      expect(res.status, path).toBe(404);
    }
  });

  it("registers only Claude's return address and localhost", async () => {
    expect((await env.register()).status).toBe(201);
    expect((await env.register("http://localhost:6274/oauth/callback")).status).toBe(201);
    const bad = await env.register("https://evil.example/callback");
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid_redirect_uri");
    const creds = await env.register(undefined, { grant_types: ["client_credentials"] });
    expect(creds.status).toBe(400);
  });

  it("allowed return addresses", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:33418/callback")).toBe(true);
    expect(isAllowedRedirectUri("https://claude.ai.evil.example/api/mcp/auth_callback")).toBe(
      false,
    );
    expect(isAllowedRedirectUri("http://localhost.evil.example/cb")).toBe(false);
    expect(isAllowedRedirectUri("not a url")).toBe(false);
  });
});

describe("the OAuth flow, as claude.ai runs it", () => {
  it("an active @lumor.tech user connects; tools list; refresh tokens rotate", async () => {
    await env.makeUser("asha@lumor.tech");
    const c = await env.connect("asha@lumor.tech");
    expect(c.step).toBe("done");
    if (c.step !== "done") return;
    expect(c.consentUrl.pathname).toBe("/oauth/consent");

    const { res, json } = await env.rpc(c.accessToken, "tools/list");
    expect(res.status).toBe(200);
    const names = (json?.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "search_people",
        "get_person",
        "log_activity",
        "list_changes",
        "import_outreach_desk",
      ]),
    );
    expect(names).toHaveLength(40);

    // Refresh: a new refresh token; an unknown one is invalid_grant.
    expect(c.refreshToken).toBeTruthy();
    const r1 = await env.refresh(c.clientId, c.refreshToken!);
    const b1 = (await r1.json()) as { access_token?: string; refresh_token?: string };
    expect(b1.access_token).toBeTruthy();
    expect(b1.refresh_token).toBeTruthy();
    expect(b1.refresh_token).not.toBe(c.refreshToken);
    const bad = await env.refresh(c.clientId, "made-up-refresh-token");
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid_grant");
  });

  it("Deny sends Claude back with access_denied", async () => {
    await env.makeUser("asha@lumor.tech");
    const c = await env.connect("asha@lumor.tech", { accept: false });
    expect(c.step).toBe("consent");
    if (c.step === "consent") expect(c.location.searchParams.get("error")).toBe("access_denied");
  });

  it("the authorize step refuses another return address", async () => {
    await env.makeUser("asha@lumor.tech");
    const reg = (await (await env.register()).json()) as { client_id: string };
    const q = new URLSearchParams({
      response_type: "code",
      client_id: reg.client_id,
      redirect_uri: "https://evil.example/cb",
      code_challenge: "x".repeat(43),
      code_challenge_method: "S256",
    });
    const res = await env.authRoute(new Request(`${BASE}/api/auth/oauth2/authorize?${q}`));
    expect(res.status).toBe(400);
  });

  it("a user outside @lumor.tech, or deactivated, gets 401 on every call", async () => {
    await env.makeUser("guest@example.com");
    const c = await env.connect("guest@example.com");
    if (c.step !== "done") throw new Error("expected tokens");
    expect((await env.rpc(c.accessToken, "tools/list")).res.status).toBe(401);

    const asha = await env.makeUser("asha@lumor.tech");
    const a = await env.connect("asha@lumor.tech");
    if (a.step !== "done") throw new Error("expected tokens");
    await env.t.db.update(user).set({ active: false }).where(eq(user.id, asha.id));
    expect((await env.rpc(a.accessToken, "tools/list")).res.status).toBe(401);
  });

  it("Connected apps lists Claude; Revoke cuts access at once and is audited", async () => {
    const asha = await env.makeUser("asha@lumor.tech");
    const c = await env.connect("asha@lumor.tech");
    if (c.step !== "done") throw new Error("expected tokens");
    const actor = { id: asha.id, role: asha.role, active: true };
    const apps = await listConnectedApps(env.t.db, actor);
    expect(apps.map((a) => a.name)).toEqual(["Claude"]);

    await revokeConnectedApp(env.t.db, actor, c.clientId);
    expect(await env.t.db.select().from(oauthConsent)).toHaveLength(0);
    expect((await env.rpc(c.accessToken, "tools/list")).res.status).toBe(401);
    const rows = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "Connected app"));
    expect(rows.map((r) => r.action)).toEqual(["Deleted"]);
    // Someone else's app can't be revoked by this user (nothing of theirs to remove).
    await expect(revokeConnectedApp(env.t.db, actor, c.clientId)).rejects.toThrow();
  });
});
