// The Content Library through Claude (F32, D-069): every tool works, refuses a User where it
// changes something, and turns a conflict into conflict: true with the current record. Uploads
// go through the same pieces as the app (DEMO-000 and a sample PDF).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demo000BrokenFiles, demo000Files, samplePdf } from "../../../scripts/content-fixture";
import { auditLog, company } from "@/lib/db/schema";
import { folderStore, setFileStore } from "@/lib/storage";
import { CHUNK_BYTES } from "@/lib/validation/content";
import type { McpCaller } from "./context";
import { runTool, type ToolName } from "./server";
import { createMcpEnv, type McpEnv } from "./test-helpers";

let env: McpEnv;
let dir: string;
let rep: McpCaller;
let admin: McpCaller;

const callerOf = (u: { id: string; role: "Admin" | "User"; name: string; email: string }) =>
  ({
    actor: { id: u.id, role: u.role, active: true },
    name: u.name,
    email: u.email,
    clientId: "test-client",
    clientName: "Claude",
  }) satisfies McpCaller;

beforeEach(async () => {
  env = await createMcpEnv();
  dir = mkdtempSync(join(tmpdir(), "lumor-blobs-"));
  setFileStore(folderStore(dir));
  rep = callerOf(await env.makeUser("asha@lumor.tech", "User", "Asha"));
  admin = callerOf(await env.makeUser("somnath@lumor.tech", "Admin", "Somnath"));
});
afterEach(() => {
  setFileStore(null);
  rmSync(dir, { recursive: true, force: true });
  env.t.cleanup();
});

type Body = Record<string, unknown>;
async function call(caller: McpCaller, name: ToolName, args: Record<string, unknown> = {}) {
  const r = await runTool(env.t.db, caller, name, args);
  return { isError: Boolean(r.isError), body: JSON.parse(r.content[0].text) as Body };
}

/** Upload a whole file through the three tools, in pieces, last piece first. */
async function upload(
  caller: McpCaller,
  assetId: string,
  kind: string,
  fileName: string,
  bytes: Uint8Array,
  changeNote = "First version",
) {
  const s = await call(caller, "start_asset_upload", {
    asset_id: assetId,
    kind,
    file_name: fileName,
    total_bytes: bytes.length,
    change_note: changeNote,
  });
  if (s.isError) return s;
  const n = s.body.chunk_count as number;
  for (let i = n - 1; i >= 0; i--) {
    const piece = bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    const r = await call(caller, "upload_asset_chunk", {
      upload_id: s.body.upload_id,
      index: i,
      data_base64: Buffer.from(piece).toString("base64"),
    });
    expect(r.isError, JSON.stringify(r.body)).toBe(false);
  }
  return call(caller, "finish_asset_upload", { upload_id: s.body.upload_id });
}

describe("Content Library tools", () => {
  it("upsert_asset creates with a supplied ID or the next free one; get_asset and list_assets read it", async () => {
    const zero = await call(admin, "upsert_asset", {
      asset_id: "DEMO-000",
      type: "demo",
      title: "Test demo",
      tags: ["QA"],
    });
    expect(zero.isError, JSON.stringify(zero.body)).toBe(false);
    expect(zero.body).toMatchObject({
      asset_id: "DEMO-000",
      created: true,
      status: "draft",
      tags: ["qa"],
      updated_by: "Somnath via Claude",
    });
    const next = await call(admin, "upsert_asset", { type: "demo", title: "Second" });
    expect(next.body.asset_id).toBe("DEMO-001");
    const deck = await call(admin, "upsert_asset", { type: "deck", title: "Pitch deck" });
    expect(deck.body.asset_id).toBe("DECK-001");

    const list = await call(rep, "list_assets", { type: "demo" });
    expect((list.body.assets as Body[]).map((a) => a.asset_id)).toEqual(["DEMO-000", "DEMO-001"]);
    const got = await call(rep, "get_asset", { asset_id: "demo-000" });
    expect(got.body).toMatchObject({ asset_id: "DEMO-000", versions: [], chapters: [] });
    expect((await call(rep, "get_asset", { asset_id: "DEMO-404" })).body.error).toBe(
      "DEMO-404 isn't in the Content Library.",
    );
    // A taken or wrong-type ID is refused with the reason.
    const wrong = await call(admin, "upsert_asset", {
      asset_id: "DECK-009",
      type: "demo",
      title: "Wrong prefix",
    });
    expect(wrong.body.error).toContain("A demo's ID starts with DEMO-");
  });

  it("updates by ID; a stale expected_updated_at returns conflict and the current record", async () => {
    const made = await call(admin, "upsert_asset", { type: "tutorial", title: "Quotas" });
    const readAt = made.body.updated_at as string;
    await new Promise((r) => setTimeout(r, 5));
    const ok = await call(admin, "upsert_asset", {
      asset_id: "TUT-001",
      estimated_minutes: 3,
      expected_updated_at: readAt,
    });
    expect(ok.body).toMatchObject({ updated: true, estimated_minutes: 3 });
    const stale = await call(admin, "upsert_asset", {
      asset_id: "TUT-001",
      title: "From an old copy",
      expected_updated_at: readAt,
    });
    expect(stale.isError).toBe(true);
    expect(stale.body).toMatchObject({
      conflict: true,
      current: { asset_id: "TUT-001", title: "Quotas", estimated_minutes: 3 },
    });
    expect(
      (
        await call(admin, "upsert_asset", {
          asset_id: "TUT-001",
          type: "demo",
          title: "Other type",
        })
      ).body.error,
    ).toBe("TUT-001 is a tutorial; the type can't change.");
    expect((await call(admin, "upsert_asset", { asset_id: "TUT-001" })).body.error).toBe(
      "Nothing to change: send at least one field.",
    );
  });

  it("a User can read but not change; the refusal says why", async () => {
    await call(admin, "upsert_asset", { type: "demo", title: "Demo" });
    for (const [name, args] of [
      ["upsert_asset", { type: "demo", title: "Mine" }],
      ["upsert_asset", { asset_id: "DEMO-001", title: "Mine" }],
      ["retire_asset", { asset_id: "DEMO-001" }],
      [
        "start_asset_upload",
        {
          asset_id: "DEMO-001",
          kind: "package",
          file_name: "a.zip",
          total_bytes: 9,
          change_note: "x",
        },
      ],
      ["update_content_settings", { default_mode: "autoplay" }],
    ] as const) {
      const r = await call(rep, name, args);
      expect(r.isError, name).toBe(true);
      expect(r.body.error, name).toBe("Only an Admin can change the Content Library.");
    }
    expect((await call(rep, "get_library_summary")).isError).toBe(false);
    expect((await call(rep, "get_content_settings")).isError).toBe(false);
  });

  it("DEMO-000 and a PDF deck upload in pieces; the summary counts them", async () => {
    await call(admin, "upsert_asset", { asset_id: "DEMO-000", type: "demo", title: "Test demo" });
    const done = await upload(
      admin,
      "DEMO-000",
      "package",
      "DEMO-000_v1.zip",
      zipSync(demo000Files()),
    );
    expect(done.isError, JSON.stringify(done.body)).toBe(false);
    expect(done.body).toMatchObject({
      asset_id: "DEMO-000",
      version: 1,
      step_count: 5,
      warnings: [],
      made_ready: true,
      status: "ready",
    });
    const got = await call(rep, "get_asset", { asset_id: "DEMO-000" });
    expect(got.body).toMatchObject({ current_version: 1, step_count: 5, estimated_minutes: 2 });
    expect((got.body.versions as Body[])[0]).toMatchObject({
      version: 1,
      change_note: "First version",
      uploaded_by: "Somnath",
    });
    expect((got.body.chapters as Body[]).map((c) => c.title)).toEqual([
      "Build a survey with AI",
      "See the findings",
    ]);

    const [acme] = await env.t.db
      .insert(company)
      .values({ name: "Acme", ownerId: admin.actor.id })
      .returning();
    await call(admin, "upsert_asset", {
      type: "deck",
      title: "Acme deck",
      scope: "client",
      company_id: acme.id,
    });
    const pdf = await upload(admin, "DECK-001", "pdf", "sample-deck.pdf", samplePdf(2));
    expect(pdf.body).toMatchObject({ version: 1, page_count: 2 });

    const summary = await call(rep, "get_library_summary");
    expect(summary.body).toMatchObject({
      tutorials: 0,
      demos: { total: 1, standard: 1, client: 0 },
      decks: { total: 1, standard: 0, client: 1 },
      drafts: 0,
      retired: 0,
    });
    const audit = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "Content version"));
    expect(audit.every((a) => a.source === "mcp")).toBe(true);
  });

  it("a broken package comes back with every error; bad base64 is refused", async () => {
    await call(admin, "upsert_asset", { asset_id: "DEMO-000", type: "demo", title: "Test demo" });
    const r = await upload(
      admin,
      "DEMO-000",
      "package",
      "broken.zip",
      zipSync(demo000BrokenFiles()),
    );
    expect(r.isError).toBe(true);
    expect(r.body.error).toBe("The file was refused: 4 problems. Fix them and upload again.");
    expect(r.body.errors).toEqual([
      "asset_id is DEMO-999, but this upload is for DEMO-000.",
      "Screen s04: screens/s04.html isn't in the zip.",
      'Step st02 (#2): chapter "c9" doesn\'t exist.',
      "Step st04 (#4): the hotspot (x 1300, y 700, 400×200) is outside the 1440×810 canvas.",
    ]);
    const s = await call(admin, "start_asset_upload", {
      asset_id: "DEMO-000",
      kind: "package",
      file_name: "a.zip",
      total_bytes: 10,
      change_note: "x",
    });
    const bad = await call(admin, "upload_asset_chunk", {
      upload_id: s.body.upload_id,
      index: 0,
      data_base64: "not base64!",
    });
    expect(bad.body.error).toBe("data_base64 isn't valid base64.");
  });

  it("retire_asset and the settings tools", async () => {
    await call(admin, "upsert_asset", { type: "demo", title: "Old demo" });
    const retired = await call(admin, "retire_asset", { asset_id: "DEMO-001" });
    expect(retired.body).toMatchObject({ status: "retired" });
    expect((await call(rep, "list_assets")).body.total).toBe(0);
    expect((await call(rep, "list_assets", { status: "retired" })).body.total).toBe(1);

    const s = await call(rep, "get_content_settings");
    expect(s.body).toMatchObject({
      tool_options: ["SurveyMonkey", "Typeform", "Google Forms", "Qualtrics"],
      default_form_config: { name: "required", email: "required", company: "optional" },
      default_mode: "guided",
      privacy_policy_url: null,
    });
    expect((s.body.feature_options as string[])[0]).toBe("Build a survey with AI");
    const changed = await call(admin, "update_content_settings", {
      privacy_policy_url: "https://lumor.tech/privacy",
      default_mode: "autoplay",
    });
    expect(changed.body).toMatchObject({
      privacy_policy_url: "https://lumor.tech/privacy",
      default_mode: "autoplay",
      updated_by: "Somnath via Claude",
    });
    const http = await call(admin, "update_content_settings", { booking_url: "http://x.com" });
    expect(http.body.error).toMatch(/^Invalid input/);
    expect((await call(admin, "update_content_settings", {})).body.error).toBe(
      "Nothing to change: send at least one field.",
    );
  });
});
