// v2.19.0 exit check (F31, D-068): Claude moves the pipeline. A rep connects Claude; Claude adds
// a person and puts them on a plan, and My tasks shows step 1 (the connection request). Claude
// logs the request: My tasks no longer shows them (the plan waits for acceptance), and their page
// shows step 2 waiting. Claude sets today's outreach target: My tasks shows it. Claude puts
// someone in Nurture: their plan pauses.
import { createHash, randomBytes } from "node:crypto";
import { type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";

const YARA = { name: "Yara Pipeline", email: "yara@lumor.tech", password: "rep-password-219" };
const BASE = "http://localhost:3100";
const RESOURCE = `${BASE}/api/mcp`;
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const shown = (locator: Locator) => locator.filter({ visible: true }).first();

let rpcId = 1;
async function tool(request: APIRequestContext, token: string, name: string, args = {}) {
  const res = await request.post("/api/mcp", {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-protocol-version": "2025-06-18",
    },
    data: {
      jsonrpc: "2.0",
      id: rpcId++,
      method: "tools/call",
      params: { name, arguments: args },
    },
  });
  const text = await res.text();
  const data = text
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim());
  const json = JSON.parse(data.length ? data[data.length - 1] : text);
  const body = JSON.parse(json.result.content[0].text) as Record<string, unknown>;
  expect(json.result.isError ?? false, `${name}: ${JSON.stringify(body)}`).toBe(false);
  return body;
}

/** Signs Yara up, then connects Claude as claude.ai does; returns the access token. */
async function connect(page: Page, request: APIRequestContext) {
  await page.goto("/signup");
  await shown(page.getByLabel("Full name")).fill(YARA.name);
  await shown(page.getByLabel("Work email")).fill(YARA.email);
  await shown(page.getByLabel("Password", { exact: true })).fill(YARA.password);
  await shown(page.getByLabel("Confirm password")).fill(YARA.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  const reg = await request.post("/api/auth/oauth2/register", {
    data: {
      client_name: "Claude",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  const { client_id } = await reg.json();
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
  // Already signed in: straight to the consent page.
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(page).toHaveURL(/\/oauth\/consent\?/);
  await page.getByRole("button", { name: "Allow" }).click();
  await expect.poll(() => callback).toContain(CALLBACK);
  const token = await request.post("/api/auth/oauth2/token", {
    form: {
      grant_type: "authorization_code",
      code: new URL(callback).searchParams.get("code")!,
      redirect_uri: CALLBACK,
      client_id,
      code_verifier: verifier,
      resource: RESOURCE,
    },
  });
  expect(token.status()).toBe(200);
  return (await token.json()).access_token as string;
}

test("exit check: a request logged through Claude does the plan's step, and My tasks follows", async ({
  browser,
  request,
}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  const token = await connect(page, request);

  const person = await tool(request, token, "create_person", {
    full_name: "Omar Fielding",
    company: "Pipeline Labs",
    linkedin_url: "https://www.linkedin.com/in/omar-fielding-v219",
  });
  const plan = await tool(request, token, "create_plan", {
    name: "Yara's outreach",
    plan_type: "Outreach",
    skip_weekends: false,
    steps: [
      { channels: [{ channel: "LinkedIn connection request" }], wait_days: 2 },
      { channels: [{ channel: "LinkedIn message" }], wait_days: 4, script: "Hi" },
      { channels: [{ channel: "LinkedIn message" }], wait_days: 6, script: "Following up" },
    ],
  });
  await tool(request, token, "apply_plan", {
    plan_id: plan.plan_id,
    person_ids: [person.person_id],
  });

  // My tasks: step 1, the connection request, is due today.
  await page.goto("/");
  const stepDone = page.getByRole("button", { name: "Done: step for Omar Fielding" });
  await expect(shown(stepDone)).toBeVisible();

  // Claude logs the request: it's step 1, so the plan moves on and waits for acceptance.
  const logged = await tool(request, token, "log_activity", {
    person_id: person.person_id,
    kind: "request_sent",
    text: "Hi Omar, would love to connect.",
  });
  expect(logged.plan_step).toMatchObject({ now_on: 2, waiting_for_acceptance: true });
  await page.goto("/");
  await expect(stepDone).toHaveCount(0);
  // It's in what was logged today, with the plan's check for acceptance as the follow-up.
  await expect(shown(page.getByText("Follow-up: Check acceptance"))).toBeVisible();
  await page.goto(`/people/${person.person_id}`);
  await expect(shown(page.getByText(/Check acceptance|Waiting for them to accept/))).toBeVisible();

  // Today's target, set through Claude, shows on My tasks.
  await tool(request, token, "set_outreach_target", { target: 7 });
  await page.goto("/");
  await expect(shown(page.getByText(/of 7 new people today/))).toBeVisible();

  // Nurture: their plan pauses.
  const nurtured = await tool(request, token, "update_person", {
    person_id: person.person_id,
    nurture_until: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
  });
  expect(nurtured.plan_paused).toBe(true);
  await page.goto(`/people/${person.person_id}`);
  await expect(shown(page.getByText(/Paused/))).toBeVisible();
});

test.afterAll(closeWindows);
