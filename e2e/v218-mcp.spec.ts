// v2.18.0 exit check (F31, D-067): Claude connects to Sales Hub as claude.ai does it, on the
// built app. Not signed in → authorize → login ("Log in to connect Claude") → consent → Allow →
// the code goes back to Claude's address → tokens → the MCP tools (33 since v2.20.0, with the content tools) work as the user → Settings →
// Connected apps lists Claude → Revoke → the next call gets 401.
import { createHash, randomBytes } from "node:crypto";
import { type APIRequestContext, type Locator } from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";
import packageJson from "../package.json";

const ZOE = { name: "Zoe Connector", email: "zoe@lumor.tech", password: "rep-password-218" };
const BASE = "http://localhost:3100";
const RESOURCE = `${BASE}/api/mcp`;
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const shown = (locator: Locator) => locator.filter({ visible: true }).first();

let rpcId = 1;
async function rpc(request: APIRequestContext, token: string, method: string, params = {}) {
  const res = await request.post("/api/mcp", {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-protocol-version": "2025-06-18",
    },
    data: { jsonrpc: "2.0", id: rpcId++, method, params },
  });
  const text = await res.text();
  const data = text
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim());
  return { status: res.status(), json: JSON.parse(data.length ? data[data.length - 1] : text) };
}

async function tool(request: APIRequestContext, token: string, name: string, args = {}) {
  const { json } = await rpc(request, token, "tools/call", { name, arguments: args });
  return {
    isError: Boolean(json.result.isError),
    body: JSON.parse(json.result.content[0].text) as Record<string, unknown>,
  };
}

test("exit check: Claude connects, reads and writes as the user, and Revoke cuts it off", async ({
  browser,
  request,
}) => {
  // Zoe signs up (an @lumor.tech email), then signs out.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  await page.goto("/signup");
  await shown(page.getByLabel("Full name")).fill(ZOE.name);
  await shown(page.getByLabel("Work email")).fill(ZOE.email);
  await shown(page.getByLabel("Password", { exact: true })).fill(ZOE.password);
  await shown(page.getByLabel("Confirm password")).fill(ZOE.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
  await ctx.clearCookies();

  // Claude: no token yet → 401 pointing at the metadata; discovery; registration.
  const anon = await request.post("/api/mcp", {
    data: { jsonrpc: "2.0", id: 0, method: "tools/list" },
  });
  expect(anon.status()).toBe(401);
  expect(anon.headers()["www-authenticate"]).toContain(
    `resource_metadata="${BASE}/.well-known/oauth-protected-resource/api/mcp"`,
  );
  const meta = await (await request.get("/.well-known/oauth-protected-resource/api/mcp")).json();
  expect(meta.resource).toBe(RESOURCE);
  const as = await (await request.get("/.well-known/oauth-authorization-server/api/auth")).json();
  const reg = await request.post(as.registration_endpoint.replace(BASE, ""), {
    data: {
      client_name: "Claude",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  expect(reg.status()).toBe(201);
  const { client_id } = await reg.json();

  // The rep's browser: authorize → login → consent → Allow → back to Claude with a code.
  const verifier = randomBytes(32).toString("base64url");
  const q = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: CALLBACK,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "e2e",
    scope: "openid profile email offline_access",
    resource: RESOURCE,
  });
  let callback = "";
  await page.route("https://claude.ai/**", async (route) => {
    callback = route.request().url();
    await route.fulfill({ status: 200, body: "back in Claude" });
  });
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(page).toHaveURL(/\/login\?/);
  await expect(page.getByText("Log in to connect Claude to your Sales Hub.")).toBeVisible();
  await shown(page.getByLabel("Email")).fill(ZOE.email);
  await shown(page.getByLabel("Password")).fill(ZOE.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/oauth\/consent\?/);
  await expect(
    page.getByRole("heading", { name: "Allow Claude to read and update your Sales Hub data" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect.poll(() => callback).toContain(CALLBACK);
  const code = new URL(callback).searchParams.get("code");
  expect(code).toBeTruthy();

  const token = await request.post("/api/auth/oauth2/token", {
    form: {
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: CALLBACK,
      client_id,
      code_verifier: verifier,
      resource: RESOURCE,
    },
  });
  expect(token.status()).toBe(200);
  const { access_token } = await token.json();

  // The tools, as Zoe.
  // The server says its real version (v2.20.1: it said 2.18.0 on Netlify), so Claude sees a change.
  const init = await rpc(request, access_token, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "e2e", version: "1" },
  });
  expect(init.json.result.serverInfo.version).toBe(packageJson.version);
  const list = await rpc(request, access_token, "tools/list");
  expect(list.json.result.tools).toHaveLength(52);
  const names = (list.json.result.tools as { name: string }[]).map((t) => t.name);
  for (const name of [
    "get_library_summary",
    "list_assets",
    "get_asset",
    "upsert_asset",
    "retire_asset",
    "start_asset_upload",
    "upload_asset_chunk",
    "finish_asset_upload",
    "get_content_settings",
    "update_content_settings",
    "create_share_links",
    "list_share_links",
    "deactivate_share_link",
    "list_demo_leads",
    "promote_demo_lead",
    "link_demo_lead",
    "dismiss_demo_lead",
    "get_link_stats",
    "list_content_activity",
    "list_end_responses",
    "create_update_request",
    "list_update_requests",
    "resolve_update_request",
    "upsert_youtube_playlist",
    "upsert_youtube_video",
    "set_playlist_items",
    "list_youtube",
    "delete_youtube_item",
    "list_content_changes",
  ]) {
    expect(names).toContain(name);
  }
  const made = await tool(request, access_token, "create_person", {
    full_name: "Ira Mehta",
    company: "Connector Labs",
    linkedin_url: "https://www.linkedin.com/in/ira-mehta-v218",
    current_tool: "Typeform",
    client_ref: "e2e-1",
  });
  expect(made.isError).toBe(false);
  const personId = made.body.person_id as string;
  const logged = await tool(request, access_token, "log_activity", {
    person_id: personId,
    kind: "sent",
    channel: "LinkedIn",
    text: "Hi Ira, how do you run your surveys today?",
  });
  expect(logged.isError).toBe(false);
  const found = await tool(request, access_token, "search_people", { query: "ira" });
  expect((found.body.people as { id: string }[]).map((p) => p.id)).toEqual([personId]);
  const person = await tool(request, access_token, "get_person", { person_id: personId });
  expect(person.body.stage).toBe("Contacted");
  const changes = await tool(request, access_token, "list_changes", {
    since: new Date(Date.now() - 600_000).toISOString(),
  });
  expect((changes.body.people as { id: string }[]).map((p) => p.id)).toContain(personId);

  // What Claude did shows in the app, marked as Claude's in the history.
  await page.goto(`/people/${personId}`);
  await expect(shown(page.getByText("Hi Ira, how do you run your surveys today?"))).toBeVisible();
  await expect(shown(page.getByText("Typeform"))).toBeVisible();
  await expect(shown(page.getByText(/by Zoe Connector via Claude/))).toBeVisible();

  // Settings → Connected apps → Revoke → 401.
  await page.goto("/settings");
  await page.getByRole("link", { name: /Connected apps/ }).click();
  await expect(page.getByText("Claude", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("Access revoked.")).toBeVisible();
  expect((await rpc(request, access_token, "tools/list")).status).toBe(401);
});

test.afterAll(closeWindows);
