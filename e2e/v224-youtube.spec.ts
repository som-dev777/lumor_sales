// v2.24.0 exit check (F32 phase 5, D-076, PRD §13 Phase 5 QC): a playlist and videos made in the
// app and through Claude; drag-free reorder (Move up/down) and inline status; a conflicting save
// from Claude is refused with the current record; Update demo → a new version uploaded by Claude
// naming the request → resolved and linked on the asset page; list_content_changes sees it all,
// deletions included.
import { createHash, randomBytes } from "node:crypto";
import { zipSync } from "fflate";
import { type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";
import { demo000Files } from "../scripts/content-fixture";
import { DEFAULT_ADMIN_EMAILS } from "../src/lib/auth-rules";

const ADMIN = { email: DEFAULT_ADMIN_EMAILS[0], password: "e2e-admin-password" };
const BASE = "http://localhost:3100";
const RESOURCE = `${BASE}/api/mcp`;
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const CODE = "DEMO-924";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test.describe.configure({ mode: "serial" });

let admin: Page;
let token = "";
let playlistUrl = "";
let started = "";
const shown = (locator: Locator) => locator.filter({ visible: true }).first();

let rpcId = 1;
async function tool(request: APIRequestContext, name: string, args: Record<string, unknown> = {}) {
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
  return {
    isError: Boolean(json.result.isError),
    body: JSON.parse(json.result.content[0].text) as Record<string, unknown>,
  };
}

function packageFor(code: string) {
  const files = demo000Files();
  const manifest = new TextDecoder()
    .decode(files["manifest.json"])
    .replace('"DEMO-000"', `"${code}"`);
  return Buffer.from(zipSync({ ...files, "manifest.json": new TextEncoder().encode(manifest) }));
}

/** Claude uploads a package (one piece) with a change note. */
async function claudeUpload(request: APIRequestContext, note: string) {
  const bytes = packageFor(CODE);
  const start = await tool(request, "start_asset_upload", {
    asset_id: CODE,
    kind: "package",
    file_name: `${CODE}.zip`,
    total_bytes: bytes.length,
    change_note: note,
  });
  expect(start.isError).toBe(false);
  await tool(request, "upload_asset_chunk", {
    upload_id: start.body.upload_id,
    index: 0,
    data_base64: bytes.toString("base64"),
  });
  const done = await tool(request, "finish_asset_upload", { upload_id: start.body.upload_id });
  expect(done.isError).toBe(false);
  return done.body;
}

test.beforeAll(async ({ browser }) => {
  started = new Date(Date.now() - 1000).toISOString();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  admin = await context.newPage();
  await admin.goto("/login");
  await shown(admin.getByLabel("Email")).fill(ADMIN.email);
  await shown(admin.getByLabel("Password")).fill(ADMIN.password);
  await admin.getByRole("button", { name: "Log in" }).click();
  await expect(admin).toHaveURL("/");
});
test.afterAll(closeWindows);

test("setup: the Admin connects Claude", async ({ request }) => {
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
  await admin.route("https://claude.ai/**", async (route) => {
    callback = route.request().url();
    await route.fulfill({ status: 200, body: "back in Claude" });
  });
  await admin.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(admin).toHaveURL(/\/oauth\/consent\?/);
  await admin.getByRole("button", { name: "Allow" }).click();
  await expect.poll(() => callback).toContain(CALLBACK);
  const res = await request.post("/api/auth/oauth2/token", {
    form: {
      grant_type: "authorization_code",
      code: new URL(callback).searchParams.get("code")!,
      redirect_uri: CALLBACK,
      client_id,
      code_verifier: verifier,
      resource: RESOURCE,
    },
  });
  expect(res.status()).toBe(200);
  token = (await res.json()).access_token;
  expect(token).toBeTruthy();
});

test("YouTube in the app: a playlist, two videos, inline status, order, counts", async () => {
  await admin.goto("/library?tab=youtube");
  await expect(admin.getByRole("region", { name: "Playlists" })).toBeVisible();
  await admin.getByRole("button", { name: "New playlist" }).click();
  let dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Getting started with Lumor");
  await dialog.getByLabel("YouTube link").fill("https://www.youtube.com/playlist?list=PLe2e224");
  await dialog.getByRole("button", { name: "Create playlist" }).click();
  await expect(admin).toHaveURL(/\/library\/youtube\/PL-\d{3}$/);
  playlistUrl = new URL(admin.url()).pathname;
  await expect(admin.getByRole("heading", { name: "Getting started with Lumor" })).toBeVisible();

  for (const [title, link] of [
    ["Your first study", "https://youtu.be/aaaaaaaaaaa"],
    ["Reading the findings", "https://www.youtube.com/watch?v=bbbbbbbbbbb"],
  ]) {
    await admin.goto("/library?tab=youtube");
    await admin.getByRole("button", { name: "New video" }).click();
    dialog = admin.getByRole("dialog");
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByLabel("YouTube link").fill(link);
    await dialog.getByLabel("Length").fill("4:30");
    await dialog.getByRole("button", { name: "Create video" }).click();
    await expect(admin).toHaveURL(/\/library\/youtube\/VID-\d{3}$/);
    await expect(admin.getByRole("heading", { name: title })).toBeVisible();
  }
  // A wrong link is refused with a clear message.
  await admin.goto("/library?tab=youtube");
  await admin.getByRole("button", { name: "New video" }).click();
  dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Not YouTube");
  await dialog.getByLabel("YouTube link").fill("https://vimeo.com/1");
  await dialog.getByRole("button", { name: "Create video" }).click();
  await expect(dialog.getByText("Use a YouTube video link")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Inline status.
  const rows = admin.getByRole("table", { name: "Videos list" }).getByRole("row");
  const first = rows.filter({ hasText: "Your first study" });
  const firstCode = (await first.getByRole("link").first().innerText()).trim();
  await first.getByLabel(`Status of ${firstCode}`).selectOption("published");
  await expect(admin.getByText(`${firstCode}: published.`, { exact: true })).toBeVisible();
  await admin.reload();
  await expect(
    admin
      .getByRole("table", { name: "Videos list" })
      .getByRole("row")
      .filter({ hasText: "Your first study" })
      .getByLabel(`Status of ${firstCode}`),
  ).toHaveValue("published");
  await expect(admin.getByRole("region", { name: "Library counts" })).toContainText(
    "YouTube videos (1 published)",
  );

  // The playlist: add both, move the second up, save.
  await admin.goto(playlistUrl);
  for (const title of ["Your first study", "Reading the findings"]) {
    const pick = admin.getByLabel("Video to add");
    const value = await pick.locator("option", { hasText: title }).first().getAttribute("value");
    await pick.selectOption(value!);
    await admin.getByRole("button", { name: "Add video" }).click();
  }
  const list = admin.getByRole("list", { name: "Videos in order" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  const second = (await list.getByRole("listitem").nth(1).getByRole("link").innerText()).trim();
  const secondCode = second.split(" ")[0];
  await admin.getByRole("button", { name: `Move ${secondCode} up` }).click();
  await admin.getByRole("button", { name: "Save playlist" }).click();
  await expect(admin.getByText(/saved: 2 videos/).first()).toBeVisible();
  await admin.reload();
  await expect(
    admin.getByRole("list", { name: "Videos in order" }).getByRole("listitem").first(),
  ).toContainText("Reading the findings");
});

test("YouTube through Claude: upsert, items, and a conflicting save refused", async ({
  request,
}) => {
  const playlistCode = playlistUrl.split("/").pop()!;
  const made = await tool(request, "upsert_youtube_video", {
    video_id: "VID-924",
    title: "Sharing a study link",
    url: "https://www.youtube.com/shorts/ccccccccccc",
    status: "recorded",
    duration_seconds: 95,
  });
  expect(made.isError).toBe(false);
  expect(made.body).toMatchObject({
    video_id: "VID-924",
    youtube_id: "ccccccccccc",
    created: true,
  });
  const listed = await tool(request, "list_youtube");
  const pl = (
    listed.body.playlists as { playlist_id: string; video_ids: string[]; updated_at: string }[]
  ).find((p) => p.playlist_id === playlistCode)!;
  const set = await tool(request, "set_playlist_items", {
    playlist_id: playlistCode,
    video_ids: [...pl.video_ids, "VID-924"],
    expected_updated_at: pl.updated_at,
  });
  expect(set.isError).toBe(false);
  await admin.goto(playlistUrl);
  await expect(
    admin.getByRole("list", { name: "Videos in order" }).getByRole("listitem").nth(2),
  ).toContainText("Sharing a study link");

  // The app changes the video; Claude's write from its older copy is refused.
  const stale = made.body.updated_at as string;
  await admin.goto("/library/youtube/VID-924");
  await admin.getByRole("button", { name: "Edit" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Status").selectOption("uploaded");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("VID-924 saved.", { exact: true })).toBeVisible();
  const conflict = await tool(request, "upsert_youtube_video", {
    video_id: "VID-924",
    title: "Renamed by Claude",
    expected_updated_at: stale,
  });
  expect(conflict.isError).toBe(true);
  expect(conflict.body.conflict).toBe(true);
  expect(conflict.body.current).toMatchObject({
    video_id: "VID-924",
    status: "uploaded",
    title: "Sharing a study link",
  });
  await admin.reload();
  await expect(admin.getByRole("heading", { name: "Sharing a study link" })).toBeVisible();
});

test("Update demo → new version from Claude naming it → resolved and linked", async ({
  request,
}) => {
  const asset = await tool(request, "upsert_asset", {
    asset_id: CODE,
    type: "demo",
    title: "Update request demo",
  });
  expect(asset.isError).toBe(false);
  await claudeUpload(request, "First version");

  await admin.goto(`/library/${CODE}`);
  await admin.getByRole("button", { name: "Update demo" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("What changed?").fill("The pricing screen has a new layout");
  await dialog
    .getByLabel(/Screenshots/)
    .setInputFiles({ name: "pricing.png", mimeType: "image/png", buffer: PNG });
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(admin.getByText(/UR-\d{3} sent/).first()).toBeVisible();
  await expect(admin.getByText("Update requested", { exact: true })).toBeVisible();
  await admin.getByRole("link", { name: /Update requests/ }).click();
  const table = admin.getByRole("table", { name: "Update requests list" });
  await expect(table).toContainText("The pricing screen has a new layout");
  await expect(table.getByRole("img", { name: "Screenshot pricing.png" })).toBeVisible();

  const open = await tool(request, "list_update_requests", { asset_id: CODE });
  const req = (open.body.update_requests as { request_id: string; updated_at: string }[])[0];
  expect(req.request_id).toMatch(/^UR-\d{3}$/);
  const v2 = await claudeUpload(request, `New pricing layout (${req.request_id})`);
  expect(v2.version).toBe(2);
  expect(v2.update_requests_named).toEqual([{ request_id: req.request_id, status: "open" }]);
  const resolved = await tool(request, "resolve_update_request", {
    request_id: req.request_id,
    note: "Rebuilt the pricing steps",
    expected_updated_at: req.updated_at,
  });
  expect(resolved.body).toMatchObject({ status: "done", resolved_version: 2 });

  await admin.reload();
  const row = admin.getByRole("table", { name: "Update requests list" }).getByRole("row", {
    name: new RegExp(req.request_id),
  });
  await expect(row).toContainText("Done");
  await expect(row).toContainText("Version 2");
  await expect(row).toContainText("Rebuilt the pricing steps");
  await expect(admin.getByText("Update requested", { exact: true })).toHaveCount(0);
  await admin.getByRole("link", { name: /^Versions/ }).click();
  await expect(
    admin.getByRole("table", { name: "Versions" }).getByRole("link", { name: req.request_id }),
  ).toBeVisible();
});

test("list_content_changes: the playlist, the videos, the request, and a deletion", async ({
  request,
}) => {
  await admin.goto("/library/youtube/VID-924");
  await admin.getByRole("button", { name: "Delete" }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(admin).toHaveURL(/\/library\?tab=youtube$/);
  const changes = await tool(request, "list_content_changes", { since: started });
  expect(changes.isError).toBe(false);
  const ids = (k: string, f: string) =>
    (changes.body[k] as Record<string, unknown>[]).map((r) => r[f]);
  expect(ids("playlists", "playlist_id")).toContain(playlistUrl.split("/").pop());
  expect(ids("videos", "title")).toEqual(
    expect.arrayContaining(["Your first study", "Reading the findings"]),
  );
  expect(ids("assets", "asset_id")).toContain(CODE);
  expect(ids("update_requests", "status")).toContain("done");
  expect(changes.body.deleted).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: "video", id: "VID-924" })]),
  );
});
