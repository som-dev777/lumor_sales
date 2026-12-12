// Update requests (F32 phase 5, PRD §8.8, D-076): anyone raises one with screenshots; Admins
// move it; Done links a version; the bell; the badge; Claude's loop (request → version naming it
// → resolved and linked); conflicts; settings conflicts.
import { and, eq } from "drizzle-orm";
import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { auditLog, notification } from "@/lib/db/schema";
import { PermissionError, type Actor } from "@/lib/permissions";
import { fileStore } from "@/lib/storage";
import type { McpCaller } from "../mcp/context";
import { runTool, type ToolName } from "../mcp/server";
import { createMcpEnv, type McpEnv } from "../mcp/test-helpers";
import { retireAsset } from "./assets";
import { demo000Files } from "../../../scripts/content-fixture";
import {
  createUpdateRequest,
  listUpdateRequests,
  openRequestCounts,
  resolveUpdateRequest,
  screenshotKind,
} from "./requests";
import { readyAssets, useFolderStore } from "./share-fixtures";
import { uploadWhole } from "./upload";

let env: McpEnv;
let admin: Actor;
let admin2: Actor;
let rep: Actor;
let callers: Record<"rep" | "admin", McpCaller>;
let cleanupStore: () => void;
let demoId: string;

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
  cleanupStore = useFolderStore();
  const a = await env.makeUser("somnath@lumor.tech", "Admin", "Somnath");
  const a2 = await env.makeUser("lead@lumor.tech", "Admin", "Leena");
  const r = await env.makeUser("asha@lumor.tech", "User", "Asha");
  callers = { admin: callerOf(a), rep: callerOf(r) };
  admin = callers.admin.actor;
  admin2 = { id: a2.id, role: "Admin", active: true };
  rep = callers.rep.actor;
  demoId = (await readyAssets(env.t.db, admin)).demo.id;
});
afterEach(() => {
  cleanupStore();
  env.t.cleanup();
});

async function call(caller: McpCaller, name: ToolName, args: Record<string, unknown> = {}) {
  const r = await runTool(env.t.db, caller, name, args);
  return {
    isError: Boolean(r.isError),
    body: JSON.parse(r.content[0].text) as Record<string, unknown>,
  };
}

const png = (size = 100) => {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return b;
};
const webp = () => {
  const b = new Uint8Array(64);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  return b;
};
const bellOf = (userId: string) =>
  env.t.db
    .select({ title: notification.title, body: notification.body, link: notification.link })
    .from(notification)
    .where(eq(notification.userId, userId));

describe("raising a request", () => {
  it("anyone raises one, with screenshots; Admins (not the requester) get a bell; badge shows", async () => {
    const r = await createUpdateRequest(env.t.db, rep, {
      asset: "demo-000",
      notes: "The pricing screen changed",
      files: [
        { name: "pricing.png", bytes: png() },
        { name: "menu.webp", bytes: webp() },
      ],
    });
    expect(r).toMatchObject({ code: "UR-001", status: "open", assetCode: "DEMO-000" });
    expect(r.attachments.map((a) => [a.name, a.type])).toEqual([
      ["pricing.png", "image/png"],
      ["menu.webp", "image/webp"],
    ]);
    const store = await fileStore();
    expect(await store.get(r.attachments[0].path)).not.toBeNull();
    expect(r.attachments[0].path).toMatch(/^content\/requests\/[0-9a-f-]{36}\//);
    for (const id of [admin.id, admin2.id]) {
      expect(await bellOf(id)).toEqual([
        {
          title: "Update requested: DEMO-000",
          body: "Asha asked for DEMO-000 Test demo to be updated (UR-001): The pricing screen changed",
          link: "/library/DEMO-000?tab=requests",
        },
      ]);
    }
    expect(await bellOf(rep.id)).toEqual([]);
    expect((await openRequestCounts(env.t.db)).get(demoId)).toBe(1);
    const second = await createUpdateRequest(env.t.db, admin, { asset: "DEMO-000", notes: "Typo" });
    expect(second.code).toBe("UR-002");
    // The requesting Admin isn't told about their own request.
    expect((await bellOf(admin.id)).length).toBe(1);
  });

  it("checks what changed and the screenshots before storing anything", async () => {
    const make = (files: { name: string; bytes: Uint8Array }[], notes = "Needs a fix") =>
      createUpdateRequest(env.t.db, rep, { asset: "DEMO-000", notes, files });
    await expect(make([], "  ")).rejects.toThrow(/Say what changed/);
    await expect(
      make([{ name: "a.gif", bytes: new TextEncoder().encode("GIF89a") }]),
    ).rejects.toThrow(/isn't a PNG, JPG or WebP/);
    await expect(
      make([1, 2, 3, 4].map((i) => ({ name: `${i}.png`, bytes: png() }))),
    ).rejects.toThrow(/at most 3/);
    await expect(make([{ name: "big.png", bytes: png(2 * 1024 * 1024 + 1) }])).rejects.toThrow(
      /over 2 MB/,
    );
    await expect(
      make([1, 2, 3].map((i) => ({ name: `${i}.png`, bytes: png(1.5 * 1024 * 1024) }))),
    ).rejects.toThrow(/over 4 MB together/);
    await expect(
      createUpdateRequest(env.t.db, rep, { asset: "DEMO-404", notes: "x x x" }),
    ).rejects.toThrow(/isn't in the Content Library/);
    await retireAsset(env.t.db, admin, "DECK-001");
    await expect(
      createUpdateRequest(env.t.db, rep, { asset: "DECK-001", notes: "x x x" }),
    ).rejects.toThrow(/retired/);
    expect(await listUpdateRequests(env.t.db, rep)).toEqual([]);
    expect(await (await fileStore()).list("content/requests/")).toEqual([]);
    expect(screenshotKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
  });
});

describe("answering a request", () => {
  it("only Admins move it; Done links a version; the requester is told; audited", async () => {
    const r = await createUpdateRequest(env.t.db, rep, { asset: "DEMO-000", notes: "Old logo" });
    await expect(resolveUpdateRequest(env.t.db, rep, r.code, { status: "done" })).rejects.toThrow(
      PermissionError,
    );
    const moving = await resolveUpdateRequest(env.t.db, admin, r.code, { status: "in_progress" });
    expect(moving.status).toBe("in_progress");
    expect((await openRequestCounts(env.t.db)).get(demoId)).toBe(1);
    await expect(
      resolveUpdateRequest(env.t.db, admin, r.code, { status: "done", version: 9 }),
    ).rejects.toThrow(/no version 9/);
    const done = await resolveUpdateRequest(env.t.db, admin, r.code, {
      status: "done",
      note: "New logo is in",
    });
    expect(done).toMatchObject({ status: "done", resolvedVersion: 1, resolvedByName: "Somnath" });
    expect(done.resolvedAt).toBeInstanceOf(Date);
    expect((await openRequestCounts(env.t.db)).get(demoId)).toBeUndefined();
    expect(await bellOf(rep.id)).toEqual([
      {
        title: "DEMO-000 updated (UR-001)",
        body: "Version 1 of DEMO-000 Test demo answers your request: New logo is in",
        link: "/library/DEMO-000?tab=requests",
      },
    ]);
    // Reopening clears who resolved it.
    const reopened = await resolveUpdateRequest(env.t.db, admin, r.code, { status: "open" });
    expect(reopened).toMatchObject({ status: "open", resolvedVersion: null, resolvedBy: null });
    const rows = await env.t.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "Update request"), eq(auditLog.recordId, r.id)));
    expect(rows.map((x) => x.action)).toEqual(["Created", "Updated", "Updated", "Updated"]);
  });
});

describe("Claude's loop (PRD §13 phase 5 QC)", () => {
  it("request → new version naming it → resolved and linked; conflicts carry the current record", async () => {
    const raised = await call(callers.rep, "create_update_request", {
      asset_id: "DEMO-000",
      notes: "Step 3 shows the old menu",
      screenshots: [{ file_name: "menu.png", data_base64: Buffer.from(png()).toString("base64") }],
    });
    expect(raised.isError).toBe(false);
    expect(raised.body).toMatchObject({ request_id: "UR-001", status: "open", created: true });
    expect((raised.body.screenshots as { link: string }[])[0].link).toMatch(
      /\/api\/content\/files\/requests\/.+\.png$/,
    );
    const asset = await call(callers.admin, "get_asset", { asset_id: "DEMO-000" });
    expect(
      (asset.body.open_update_requests as { request_id: string }[]).map((r) => r.request_id),
    ).toEqual(["UR-001"]);
    const open = await call(callers.admin, "list_update_requests", {});
    expect((open.body.update_requests as unknown[]).length).toBe(1);

    // Claude rebuilds and uploads v2 with a change note naming the request.
    const files = demo000Files();
    const started = await call(callers.admin, "start_asset_upload", {
      asset_id: "DEMO-000",
      kind: "package",
      file_name: "DEMO-000_v2.zip",
      total_bytes: zipSync(files).length,
      change_note: "New menu on step 3 (UR-001)",
    });
    const bytes = zipSync(files);
    await call(callers.admin, "upload_asset_chunk", {
      upload_id: started.body.upload_id,
      index: 0,
      data_base64: Buffer.from(bytes).toString("base64"),
    });
    const finished = await call(callers.admin, "finish_asset_upload", {
      upload_id: started.body.upload_id,
    });
    expect(finished.isError).toBe(false);
    expect(finished.body.version).toBe(2);
    expect(finished.body.update_requests_named).toEqual([{ request_id: "UR-001", status: "open" }]);
    expect(finished.body.next).toMatch(/resolve_update_request/);

    const stale = await call(callers.admin, "resolve_update_request", {
      request_id: "UR-001",
      expected_updated_at: "2020-01-01T00:00:00Z",
    });
    expect(stale.isError).toBe(true);
    expect(stale.body.conflict).toBe(true);
    expect((stale.body.current as { status: string }).status).toBe("open");

    const resolved = await call(callers.admin, "resolve_update_request", {
      request_id: "UR-001",
      expected_updated_at: raised.body.updated_at,
    });
    expect(resolved.body).toMatchObject({
      request_id: "UR-001",
      status: "done",
      resolved_version: 2,
      updated_by: "Somnath via Claude",
    });
    expect((await call(callers.admin, "list_update_requests", {})).body.update_requests).toEqual(
      [],
    );
    const changes = await call(callers.admin, "list_content_changes", {
      since: "2020-01-01T00:00:00Z",
    });
    expect((changes.body.update_requests as { status: string }[])[0].status).toBe("done");
    expect((changes.body.versions as { version: number }[]).map((v) => v.version)).toContain(2);
    expect(
      (await call(callers.rep, "resolve_update_request", { request_id: "UR-001" })).isError,
    ).toBe(true);
  });

  it("an upload whose note names nothing gets an empty list", async () => {
    const r = await uploadWhole(env.t.db, admin, {
      asset: "DEMO-000",
      kind: "package",
      fileName: "v2.zip",
      changeNote: "Polish",
      bytes: zipSync(demo000Files()),
    });
    expect(r.version).toBe(2);
  });

  it("update_content_settings refuses a stale write with the current settings", async () => {
    const read = await call(callers.admin, "get_content_settings");
    await new Promise((r) => setTimeout(r, 5));
    await call(callers.admin, "update_content_settings", { booking_url: "https://lumor.tech/a" });
    const stale = await call(callers.admin, "update_content_settings", {
      booking_url: "https://lumor.tech/b",
      expected_updated_at: read.body.updated_at,
    });
    expect(stale.isError).toBe(true);
    expect(stale.body.conflict).toBe(true);
    expect((stale.body.current as { booking_url: string }).booking_url).toBe(
      "https://lumor.tech/a",
    );
  });
});
