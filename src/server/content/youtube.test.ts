// The YouTube register (F32 phase 5, D-076): IDs, YouTube IDs from links, playlists' order and
// items, inline status, delete (ID never back), conflicts, Admin only, audit, and Claude's tools.
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditLog } from "@/lib/db/schema";
import { PermissionError, type Actor } from "@/lib/permissions";
import { formatDuration, parseDuration, youtubeIdOf } from "@/lib/validation/youtube";
import type { McpCaller } from "../mcp/context";
import { runTool, type ToolName } from "../mcp/server";
import { createMcpEnv, type McpEnv } from "../mcp/test-helpers";
import { librarySummary } from "./assets";
import { ContentError } from "./errors";
import { readyAssets, useFolderStore } from "./share-fixtures";
import {
  createPlaylist,
  createVideo,
  deleteYoutubeItem,
  getPlaylist,
  listYoutube,
  orderPlaylists,
  setPlaylistItems,
  updatePlaylist,
  updateVideo,
} from "./youtube";

let env: McpEnv;
let admin: Actor;
let rep: Actor;
let callers: Record<"rep" | "admin", McpCaller>;
let cleanupStore: () => void;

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
  const r = await env.makeUser("asha@lumor.tech", "User", "Asha");
  callers = { admin: callerOf(a), rep: callerOf(r) };
  admin = callers.admin.actor;
  rep = callers.rep.actor;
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

const video = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  status: "planned" as const,
  ...extra,
});

describe("links and lengths", () => {
  it("reads the YouTube ID from every kind of video link", () => {
    for (const link of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "https://www.youtube.com/live/dQw4w9WgXcQ",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    ]) {
      expect(youtubeIdOf(link)).toBe("dQw4w9WgXcQ");
    }
    expect(youtubeIdOf("https://vimeo.com/123")).toBeNull();
    expect(youtubeIdOf("https://www.youtube.com/playlist?list=PL123")).toBeNull();
    expect(youtubeIdOf("not a link")).toBeNull();
  });

  it("reads and writes lengths", () => {
    expect(parseDuration("12:34")).toBe(754);
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration("90")).toBe(90);
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("12 minutes")).toBeNaN();
    expect(formatDuration(754)).toBe("12:34");
    expect(formatDuration(3723)).toBe("1:02:03");
  });
});

describe("IDs (PRD §3)", () => {
  it("count up, accept supplied ones, and never come back after a delete", async () => {
    const a = await createVideo(env.t.db, admin, video("Intro"));
    const b = await createVideo(env.t.db, admin, { ...video("Setup"), code: "vid-010" });
    const c = await createVideo(env.t.db, admin, video("Next"));
    // A supplied number below the counter that was never used is fine (Claude's registry order).
    const d = await createVideo(env.t.db, admin, { ...video("Earlier"), code: "VID-005" });
    expect([a.code, b.code, c.code, d.code]).toEqual(["VID-001", "VID-010", "VID-011", "VID-005"]);
    await expect(
      createVideo(env.t.db, admin, { ...video("Dup"), code: "VID-010" }),
    ).rejects.toThrow(/already taken/);
    await expect(
      createVideo(env.t.db, admin, { ...video("Wrong"), code: "PL-001" }),
    ).rejects.toThrow(/starts with VID-/);
    await deleteYoutubeItem(env.t.db, admin, "VID-011");
    await expect(
      createVideo(env.t.db, admin, { ...video("Again"), code: "VID-011" }),
    ).rejects.toThrow(/already taken/);
    expect((await createVideo(env.t.db, admin, video("After"))).code).toBe("VID-012");
    const p = await createPlaylist(env.t.db, admin, { title: "Getting started", status: "live" });
    expect(p.code).toBe("PL-001");
  });
});

describe("playlists and videos", () => {
  it("a video in several playlists, in its own order in each; reorder; inline status", async () => {
    const [v1, v2, v3] = [
      await createVideo(env.t.db, admin, video("One", { url: "https://youtu.be/aaaaaaaaaaa" })),
      await createVideo(env.t.db, admin, video("Two")),
      await createVideo(env.t.db, admin, video("Three")),
    ];
    expect(v1.youtubeId).toBe("aaaaaaaaaaa");
    const p1 = await createPlaylist(env.t.db, admin, { title: "Basics", status: "planned" });
    const p2 = await createPlaylist(env.t.db, admin, { title: "Advanced", status: "planned" });
    await setPlaylistItems(env.t.db, admin, p1.code, [v3.code, v1.code]);
    await setPlaylistItems(env.t.db, admin, p2.code, [v1.code, v2.code]);
    const got = await getPlaylist(env.t.db, admin, p1.code);
    expect(got!.videos.map((v) => v.code)).toEqual(["VID-003", "VID-001"]);
    expect(got!.others.map((v) => v.code)).toEqual(["VID-002"]);
    const list = await listYoutube(env.t.db, rep);
    expect(list.videos.find((v) => v.code === "VID-001")!.playlists.map((p) => p.code)).toEqual([
      "PL-001",
      "PL-002",
    ]);
    await expect(
      setPlaylistItems(env.t.db, admin, p1.code, ["VID-001", "VID-001"]),
    ).rejects.toThrow(/only once/);
    await expect(setPlaylistItems(env.t.db, admin, p1.code, ["VID-099"])).rejects.toThrow(
      /No such video: VID-099/,
    );
    await orderPlaylists(env.t.db, admin, ["PL-002", "PL-001"]);
    expect((await listYoutube(env.t.db, rep)).playlists.map((p) => p.code)).toEqual([
      "PL-002",
      "PL-001",
    ]);
    await expect(orderPlaylists(env.t.db, admin, ["PL-001"])).rejects.toThrow(/changed/);
    const published = await updateVideo(env.t.db, admin, "VID-002", { status: "published" });
    expect(published.status).toBe("published");
    await updatePlaylist(env.t.db, admin, "PL-001", { status: "live" });
    const s = await librarySummary(env.t.db, rep);
    expect([s.youtubeVideos, s.youtubePublished, s.playlists, s.playlistsLive]).toEqual([
      3, 1, 2, 1,
    ]);
    // Deleting a video takes it out of its playlists; deleting a playlist keeps its videos.
    await deleteYoutubeItem(env.t.db, admin, "VID-001");
    expect((await getPlaylist(env.t.db, admin, "PL-002"))!.playlist.videoCodes).toEqual([
      "VID-002",
    ]);
    await deleteYoutubeItem(env.t.db, admin, "PL-002");
    expect((await listYoutube(env.t.db, rep)).videos.map((v) => v.code)).toEqual([
      "VID-002",
      "VID-003",
    ]);
  });

  it("checks links, dates and the source asset", async () => {
    await expect(
      createVideo(env.t.db, admin, video("Bad", { url: "https://vimeo.com/1" })),
    ).rejects.toThrow(/YouTube video link/);
    await expect(
      createVideo(env.t.db, admin, video("Bad", { publishDate: "31/12/2026" })),
    ).rejects.toThrow(/2026-12-31/);
    await expect(
      createVideo(env.t.db, admin, video("Bad", { sourceAssetCode: "TUT-404" })),
    ).rejects.toThrow(/TUT-404 isn't in the Content Library/);
    await expect(
      createPlaylist(env.t.db, admin, {
        title: "Bad",
        status: "planned",
        url: "https://example.com/list",
      }),
    ).rejects.toThrow(/YouTube link/);
    await readyAssets(env.t.db, admin);
    const v = await createVideo(
      env.t.db,
      admin,
      video("From the demo", { sourceAssetCode: "demo-000" }),
    );
    expect(v.sourceAssetCode).toBe("DEMO-000");
  });

  it("only Admins change it; everyone reads it; every change is audited", async () => {
    await expect(createVideo(env.t.db, rep, video("Nope"))).rejects.toThrow(PermissionError);
    const v = await createVideo(env.t.db, admin, video("Yes"));
    await expect(updateVideo(env.t.db, rep, v.code, { status: "published" })).rejects.toThrow(
      PermissionError,
    );
    await expect(deleteYoutubeItem(env.t.db, rep, v.code)).rejects.toThrow(PermissionError);
    expect((await listYoutube(env.t.db, rep)).videos).toHaveLength(1);
    await updateVideo(env.t.db, admin, v.code, { status: "scripted" });
    // Saving the same thing again records nothing.
    await updateVideo(env.t.db, admin, v.code, { status: "scripted" });
    await deleteYoutubeItem(env.t.db, admin, v.code);
    const rows = await env.t.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "YouTube video"), eq(auditLog.recordId, v.id)));
    expect(rows.map((r) => r.action)).toEqual(["Created", "Updated", "Deleted"]);
  });

  it("refuses a save when the record changed since it was read", async () => {
    const v = await createVideo(env.t.db, admin, video("Race"));
    const readAt = v.updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await updateVideo(env.t.db, admin, v.code, { title: "Race (edited in the app)" });
    const err = await updateVideo(
      env.t.db,
      admin,
      v.code,
      { title: "Race (Claude)" },
      readAt,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).details.conflict).toBe(true);
    const p = await createPlaylist(env.t.db, admin, { title: "List", status: "planned" });
    await new Promise((r) => setTimeout(r, 5));
    await setPlaylistItems(env.t.db, admin, p.code, [v.code]);
    await expect(setPlaylistItems(env.t.db, admin, p.code, [], p.updatedAt)).rejects.toThrow(
      /since you read it/,
    );
  });
});

describe("Claude's YouTube tools", () => {
  it("upsert, set items, list, conflict with the current record, delete", async () => {
    const pl = await call(callers.admin, "upsert_youtube_playlist", {
      playlist_id: "PL-003",
      title: "Lumor in 5 minutes",
      status: "live",
    });
    expect(pl.isError).toBe(false);
    expect(pl.body).toMatchObject({ playlist_id: "PL-003", created: true, position: 1 });
    expect(pl.body.updated_by).toBe("Somnath via Claude");
    const v = await call(callers.admin, "upsert_youtube_video", {
      video_id: "VID-007",
      title: "Your first study",
      url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
      status: "published",
      duration_seconds: 300,
      publish_date: "2026-12-10",
    });
    expect(v.body).toMatchObject({
      video_id: "VID-007",
      youtube_id: "bbbbbbbbbbb",
      duration: "5:00",
      created: true,
    });
    const items = await call(callers.admin, "set_playlist_items", {
      playlist_id: "PL-003",
      video_ids: ["VID-007"],
    });
    expect(items.body.video_ids).toEqual(["VID-007"]);
    const listed = await call(callers.rep, "list_youtube");
    expect((listed.body.videos as { playlist_ids: string[] }[])[0].playlist_ids).toEqual([
      "PL-003",
    ]);

    // A stale write: nothing saved; the current record comes back.
    const stale = v.body.updated_at as string;
    await new Promise((r) => setTimeout(r, 5));
    await updateVideo(env.t.db, admin, "VID-007", { status: "uploaded" });
    const conflict = await call(callers.admin, "upsert_youtube_video", {
      video_id: "VID-007",
      title: "Renamed by Claude",
      expected_updated_at: stale,
    });
    expect(conflict.isError).toBe(true);
    expect(conflict.body.conflict).toBe(true);
    expect((conflict.body.current as { status: string; title: string }).status).toBe("uploaded");
    expect((conflict.body.current as { title: string }).title).toBe("Your first study");

    expect((await call(callers.rep, "upsert_youtube_video", { title: "Rep" })).isError).toBe(true);
    const del = await call(callers.admin, "delete_youtube_item", { id: "VID-007" });
    expect(del.body).toMatchObject({ deleted: true, kind: "video", id: "VID-007" });
    expect((await call(callers.admin, "list_youtube")).body.videos).toEqual([]);
  });

  it("list_content_changes: YouTube, deletions, assets, versions and paging", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
      await readyAssets(env.t.db, admin);
      await createVideo(env.t.db, admin, video("Old"));
      const since = "2026-12-02T00:00:00Z";
      vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
      await createVideo(env.t.db, admin, video("New one"));
      await createVideo(env.t.db, admin, video("New two"));
      await createPlaylist(env.t.db, admin, { title: "Fresh", status: "planned" });
      await deleteYoutubeItem(env.t.db, admin, "VID-001");
      vi.setSystemTime(new Date("2026-12-03T11:00:00Z"));
      const all = await call(callers.rep, "list_content_changes", { since });
      expect(all.isError).toBe(false);
      expect((all.body.videos as { video_id: string }[]).map((v) => v.video_id)).toEqual([
        "VID-002",
        "VID-003",
      ]);
      expect((all.body.playlists as { playlist_id: string }[]).map((p) => p.playlist_id)).toEqual([
        "PL-001",
      ]);
      expect(all.body.deleted).toEqual([
        { kind: "video", id: "VID-001", title: "Old", at: "2026-12-03T10:00:00.000Z" },
      ]);
      expect(all.body.assets).toEqual([]);
      expect(all.body.more).toBe(false);
      // Older changes show with an earlier since; a small limit pages.
      const early = await call(callers.rep, "list_content_changes", {
        since: "2026-11-30T00:00:00Z",
        limit: 1,
      });
      expect(early.body.more).toBe(true);
      expect((early.body.assets as unknown[]).length).toBe(1);
      expect((early.body.versions as unknown[]).length).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
