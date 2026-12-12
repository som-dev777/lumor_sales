// The YouTube register (F32 phase 5, PRD §8.7, D-076): playlists (PL-001) and videos (VID-001),
// typed in by an Admin or by Claude; nothing is read from YouTube. The app's Server Actions and
// Claude's tools both call these; every change is Admin-checked and audited in one transaction.
import { and, asc, eq, inArray, like } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { currentAuditOrigin, writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { YtVideoStatus } from "@/lib/db/enums";
import { auditLog, contentAsset, user, ytPlaylist, ytPlaylistItem, ytVideo } from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import {
  playlistPatchSchema,
  playlistSchema,
  videoPatchSchema,
  videoSchema,
  youtubeIdOf,
  type PlaylistInput,
  type PlaylistPatch,
  type VideoInput,
  type VideoPatch,
} from "@/lib/validation/youtube";
import { allocateRegistryCode } from "./codes";
import { assertManage, ContentError } from "./errors";

type PlaylistRow = typeof ytPlaylist.$inferSelect;
type VideoRow = typeof ytVideo.$inferSelect;

export const PLAYLIST_ENTITY = "YouTube playlist";
export const VIDEO_ENTITY = "YouTube video";

const editor = alias(user, "yt_editor");
const byLabel = (name: string | null, via: string) =>
  name ? (via === "mcp" ? `${name} via Claude` : name) : null;

export type PlaylistView = PlaylistRow & {
  updatedByLabel: string | null;
  /** Its videos' IDs, in order. */
  videoCodes: string[];
};

export type VideoView = VideoRow & {
  updatedByLabel: string | null;
  sourceAssetCode: string | null;
  sourceAssetTitle: string | null;
  playlists: { code: string; title: string; position: number }[];
};

async function itemsOf(db: DbOrTx, playlistIds?: string[]) {
  const rows = await db
    .select({
      playlistId: ytPlaylistItem.playlistId,
      playlistCode: ytPlaylist.code,
      playlistTitle: ytPlaylist.title,
      playlistSort: ytPlaylist.sortOrder,
      videoId: ytPlaylistItem.videoId,
      videoCode: ytVideo.code,
      position: ytPlaylistItem.position,
    })
    .from(ytPlaylistItem)
    .innerJoin(ytPlaylist, eq(ytPlaylist.id, ytPlaylistItem.playlistId))
    .innerJoin(ytVideo, eq(ytVideo.id, ytPlaylistItem.videoId))
    .where(playlistIds ? inArray(ytPlaylistItem.playlistId, playlistIds) : undefined)
    .orderBy(asc(ytPlaylistItem.position));
  return rows;
}

async function selectPlaylists(db: DbOrTx, where?: ReturnType<typeof eq>) {
  const rows = await db
    .select({ p: ytPlaylist, editorName: editor.name })
    .from(ytPlaylist)
    .leftJoin(editor, eq(editor.id, ytPlaylist.updatedBy))
    .where(where)
    .orderBy(asc(ytPlaylist.sortOrder), asc(ytPlaylist.code));
  const items = rows.length ? await itemsOf(db, where ? rows.map((r) => r.p.id) : undefined) : [];
  return rows.map((r): PlaylistView => ({
    ...r.p,
    updatedByLabel: byLabel(r.editorName, r.p.updatedVia),
    videoCodes: items.filter((i) => i.playlistId === r.p.id).map((i) => i.videoCode),
  }));
}

async function selectVideos(db: DbOrTx, where?: ReturnType<typeof eq>) {
  const rows = await db
    .select({
      v: ytVideo,
      editorName: editor.name,
      sourceAssetCode: contentAsset.code,
      sourceAssetTitle: contentAsset.title,
    })
    .from(ytVideo)
    .leftJoin(editor, eq(editor.id, ytVideo.updatedBy))
    .leftJoin(contentAsset, eq(contentAsset.id, ytVideo.sourceAssetId))
    .where(where)
    .orderBy(asc(ytVideo.code));
  const items = rows.length ? await itemsOf(db) : [];
  return rows.map((r): VideoView => ({
    ...r.v,
    updatedByLabel: byLabel(r.editorName, r.v.updatedVia),
    sourceAssetCode: r.sourceAssetCode,
    sourceAssetTitle: r.sourceAssetTitle,
    playlists: items
      .filter((i) => i.videoId === r.v.id)
      .sort(
        (a, b) => a.playlistSort - b.playlistSort || a.playlistCode.localeCompare(b.playlistCode),
      )
      .map((i) => ({ code: i.playlistCode, title: i.playlistTitle, position: i.position + 1 })),
  }));
}

const isUuid = (ref: string) => /^[0-9a-f-]{36}$/i.test(ref);

export async function findPlaylist(db: DbOrTx, ref: string): Promise<PlaylistView | null> {
  const [row] = await selectPlaylists(
    db,
    isUuid(ref) ? eq(ytPlaylist.id, ref) : eq(ytPlaylist.code, ref.trim().toUpperCase()),
  );
  return row ?? null;
}

export async function findVideo(db: DbOrTx, ref: string): Promise<VideoView | null> {
  const [row] = await selectVideos(
    db,
    isUuid(ref) ? eq(ytVideo.id, ref) : eq(ytVideo.code, ref.trim().toUpperCase()),
  );
  return row ?? null;
}

export type YoutubeFilters = { q?: string; status?: YtVideoStatus };

/** Every playlist (in order) and every video (by ID), for the YouTube tab and Claude. */
export async function listYoutube(db: DbOrTx, actor: Actor, f: YoutubeFilters = {}) {
  assertCan(actor, "content.view");
  const [playlists, allVideos] = await Promise.all([selectPlaylists(db), selectVideos(db)]);
  const q = f.q?.trim().toLowerCase();
  const videos = allVideos.filter(
    (v) =>
      (!f.status || v.status === f.status) &&
      (!q ||
        [v.code, v.title, v.description ?? "", v.youtubeId ?? "", v.sourceAssetCode ?? ""].some(
          (s) => s.toLowerCase().includes(q),
        )),
  );
  return { playlists, videos, totalVideos: allVideos.length };
}

/** A playlist with its videos in order. */
export async function getPlaylist(db: DbOrTx, actor: Actor, ref: string) {
  assertCan(actor, "content.view");
  const playlist = await findPlaylist(db, ref);
  if (!playlist) return null;
  const all = await selectVideos(db);
  const byCode = new Map(all.map((v) => [v.code, v]));
  return {
    playlist,
    videos: playlist.videoCodes.map((c) => byCode.get(c)!).filter(Boolean),
    /** Videos not in it yet, for "Add video". */
    others: all.filter((v) => !playlist.videoCodes.includes(v.code)),
  };
}

/** Counts for the Library summary: all of any status, and how many are published / live. */
export async function youtubeCounts(db: DbOrTx) {
  const [videos, playlists] = await Promise.all([
    db.select({ status: ytVideo.status }).from(ytVideo),
    db.select({ status: ytPlaylist.status }).from(ytPlaylist),
  ]);
  return {
    videos: videos.length,
    published: videos.filter((v) => v.status === "published").length,
    playlists: playlists.length,
    live: playlists.filter((p) => p.status === "live").length,
  };
}

/** In use now, or ever created (a deleted entry's ID is in the audit log): never handed out again. */
function takenIn(tx: DbOrTx, kind: "playlist" | "video") {
  return async (code: string) => {
    const table = kind === "playlist" ? ytPlaylist : ytVideo;
    const [row] = await tx.select({ id: table.id }).from(table).where(eq(table.code, code));
    if (row) return true;
    const [old] = await tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityType, kind === "playlist" ? PLAYLIST_ENTITY : VIDEO_ENTITY),
          like(auditLog.recordName, `${code} %`),
        ),
      )
      .limit(1);
    return Boolean(old);
  };
}

function conflict(code: string, current: { updatedAt: Date; updatedByLabel: string | null }) {
  return new ContentError(
    `${code} was changed (${current.updatedAt.toISOString()} by ${current.updatedByLabel ?? "someone"}) since you read it. Nothing was saved.`,
    { conflict: true, current },
  );
}

const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

// ---------- Playlists ----------

const playlistAudit = (p: PlaylistRow, videoCodes: string[]) => ({
  code: p.code,
  title: p.title,
  url: p.url,
  description: p.description,
  status: p.status,
  position: p.sortOrder + 1,
  videos: videoCodes,
});

export async function createPlaylist(
  db: Db,
  actor: Actor,
  input: PlaylistInput & { code?: string | null; sortOrder?: number | null },
) {
  assertManage(actor);
  const d = playlistSchema.parse(input);
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const code = await allocateRegistryCode(
      tx,
      "PL",
      input.code,
      takenIn(tx, "playlist"),
      "playlist",
    );
    const all = await tx.select({ sortOrder: ytPlaylist.sortOrder }).from(ytPlaylist);
    const sortOrder =
      input.sortOrder ?? (all.length ? Math.max(...all.map((r) => r.sortOrder)) + 1 : 0);
    const [row] = await tx
      .insert(ytPlaylist)
      .values({ ...d, code, sortOrder, createdBy: actor.id, updatedBy: actor.id, updatedVia: via })
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: PLAYLIST_ENTITY,
      recordId: row.id,
      recordName: `${row.code} ${row.title}`,
      action: "Created",
      after: playlistAudit(row, []),
    });
    return row.id;
  });
  return (await findPlaylist(db, id))!;
}

export async function updatePlaylist(
  db: Db,
  actor: Actor,
  ref: string,
  input: PlaylistPatch & { sortOrder?: number | null },
  expectedUpdatedAt?: Date | null,
) {
  assertManage(actor);
  const patch = playlistPatchSchema.parse(input);
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const current = await findPlaylist(tx, ref);
    if (!current) throw new ContentError(`${ref} isn't a playlist in the Content Library.`);
    if (expectedUpdatedAt && current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw conflict(current.code, current);
    }
    const next = {
      ...current,
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
      ...(input.sortOrder !== undefined &&
        input.sortOrder !== null && { sortOrder: input.sortOrder }),
    } as PlaylistRow;
    const before = playlistAudit(current, current.videoCodes);
    const after = playlistAudit(next, current.videoCodes);
    if (!changed(before, after)) return current.id;
    await tx
      .update(ytPlaylist)
      .set({
        title: next.title,
        url: next.url,
        description: next.description,
        status: next.status,
        sortOrder: next.sortOrder,
        updatedBy: actor.id,
        updatedVia: via,
        updatedAt: new Date(),
      })
      .where(eq(ytPlaylist.id, current.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: PLAYLIST_ENTITY,
      recordId: current.id,
      recordName: `${current.code} ${next.title}`,
      action: "Updated",
      before,
      after,
    });
    return current.id;
  });
  return (await findPlaylist(db, id))!;
}

/** A playlist's videos, in order, replacing the list it had (one transaction). */
export async function setPlaylistItems(
  db: Db,
  actor: Actor,
  ref: string,
  videoRefs: string[],
  expectedUpdatedAt?: Date | null,
) {
  assertManage(actor);
  const codes = videoRefs.map((c) => c.trim().toUpperCase());
  if (new Set(codes).size !== codes.length) {
    throw new ContentError("A video can be in a playlist only once.");
  }
  if (codes.length > 500) throw new ContentError("A playlist holds at most 500 videos here.");
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const current = await findPlaylist(tx, ref);
    if (!current) throw new ContentError(`${ref} isn't a playlist in the Content Library.`);
    if (expectedUpdatedAt && current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw conflict(current.code, current);
    }
    const videos = codes.length
      ? await tx
          .select({ id: ytVideo.id, code: ytVideo.code })
          .from(ytVideo)
          .where(inArray(ytVideo.code, codes))
      : [];
    const missing = codes.filter((c) => !videos.some((v) => v.code === c));
    if (missing.length) throw new ContentError(`No such video: ${missing.join(", ")}.`);
    if (!changed(current.videoCodes, codes)) return current.id;
    await tx.delete(ytPlaylistItem).where(eq(ytPlaylistItem.playlistId, current.id));
    if (codes.length) {
      await tx.insert(ytPlaylistItem).values(
        codes.map((c, position) => ({
          playlistId: current.id,
          videoId: videos.find((v) => v.code === c)!.id,
          position,
        })),
      );
    }
    // The playlist's time moves, so a sync (list_content_changes) sees the new order.
    await tx
      .update(ytPlaylist)
      .set({ updatedBy: actor.id, updatedVia: via, updatedAt: new Date() })
      .where(eq(ytPlaylist.id, current.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: PLAYLIST_ENTITY,
      recordId: current.id,
      recordName: `${current.code} ${current.title}`,
      action: "Updated",
      before: { videos: current.videoCodes },
      after: { videos: codes },
    });
    return current.id;
  });
  return (await findPlaylist(db, id))!;
}

/** The playlists' order on the YouTube tab: every playlist's ID, first to last. */
export async function orderPlaylists(db: Db, actor: Actor, refs: string[]) {
  assertManage(actor);
  const codes = refs.map((c) => c.trim().toUpperCase());
  const via = currentAuditOrigin().source;
  await db.transaction(async (tx) => {
    const all = await tx.select().from(ytPlaylist);
    if (
      codes.length !== all.length ||
      new Set(codes).size !== codes.length ||
      all.some((p) => !codes.includes(p.code))
    ) {
      throw new ContentError(
        "The playlists changed while you were sorting them. Reload and try again.",
      );
    }
    for (const p of all) {
      const sortOrder = codes.indexOf(p.code);
      if (sortOrder === p.sortOrder) continue;
      await tx
        .update(ytPlaylist)
        .set({ sortOrder, updatedBy: actor.id, updatedVia: via, updatedAt: new Date() })
        .where(eq(ytPlaylist.id, p.id));
      await writeAudit(tx, {
        userId: actor.id,
        entityType: PLAYLIST_ENTITY,
        recordId: p.id,
        recordName: `${p.code} ${p.title}`,
        action: "Updated",
        before: { position: p.sortOrder + 1 },
        after: { position: sortOrder + 1 },
      });
    }
  });
}

// ---------- Videos ----------

const videoAudit = (v: VideoRow, sourceAssetCode: string | null) => ({
  code: v.code,
  title: v.title,
  url: v.url,
  youtubeId: v.youtubeId,
  status: v.status,
  publishDate: v.publishDate,
  durationSeconds: v.durationSeconds,
  sourceAsset: sourceAssetCode,
  description: v.description,
  notes: v.notes,
});

async function sourceAssetIdOf(tx: DbOrTx, code: string | null): Promise<string | null> {
  if (!code) return null;
  const [a] = await tx
    .select({ id: contentAsset.id })
    .from(contentAsset)
    .where(eq(contentAsset.code, code.toUpperCase()));
  if (!a) throw new ContentError(`Source asset: ${code} isn't in the Content Library.`);
  return a.id;
}

export async function createVideo(
  db: Db,
  actor: Actor,
  input: VideoInput & { code?: string | null },
) {
  assertManage(actor);
  const d = videoSchema.parse(input);
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const sourceAssetId = await sourceAssetIdOf(tx, d.sourceAssetCode);
    const code = await allocateRegistryCode(tx, "VID", input.code, takenIn(tx, "video"), "video");
    const { sourceAssetCode, ...fields } = d;
    const [row] = await tx
      .insert(ytVideo)
      .values({
        ...fields,
        code,
        youtubeId: youtubeIdOf(d.url),
        sourceAssetId,
        createdBy: actor.id,
        updatedBy: actor.id,
        updatedVia: via,
      })
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: VIDEO_ENTITY,
      recordId: row.id,
      recordName: `${row.code} ${row.title}`,
      action: "Created",
      after: videoAudit(row, sourceAssetCode),
    });
    return row.id;
  });
  return (await findVideo(db, id))!;
}

export async function updateVideo(
  db: Db,
  actor: Actor,
  ref: string,
  input: VideoPatch,
  expectedUpdatedAt?: Date | null,
) {
  assertManage(actor);
  const patch = videoPatchSchema.parse(input);
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const current = await findVideo(tx, ref);
    if (!current) throw new ContentError(`${ref} isn't a video in the Content Library.`);
    if (expectedUpdatedAt && current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw conflict(current.code, current);
    }
    const { sourceAssetCode: patchSource, ...fields } = patch;
    const sourceCode = patchSource !== undefined ? patchSource : current.sourceAssetCode;
    const sourceAssetId =
      patchSource !== undefined ? await sourceAssetIdOf(tx, patchSource) : current.sourceAssetId;
    const next = {
      ...current,
      ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
      sourceAssetId,
    } as VideoRow;
    next.youtubeId = youtubeIdOf(next.url);
    const before = videoAudit(current, current.sourceAssetCode);
    const after = videoAudit(next, sourceCode);
    if (!changed(before, after)) return current.id;
    await tx
      .update(ytVideo)
      .set({
        title: next.title,
        url: next.url,
        youtubeId: next.youtubeId,
        status: next.status,
        publishDate: next.publishDate,
        durationSeconds: next.durationSeconds,
        sourceAssetId,
        description: next.description,
        notes: next.notes,
        updatedBy: actor.id,
        updatedVia: via,
        updatedAt: new Date(),
      })
      .where(eq(ytVideo.id, current.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: VIDEO_ENTITY,
      recordId: current.id,
      recordName: `${current.code} ${next.title}`,
      action: "Updated",
      before,
      after,
    });
    return current.id;
  });
  return (await findVideo(db, id))!;
}

/** Deletes a playlist (its videos stay) or a video (it leaves every playlist). The ID never comes back. */
export async function deleteYoutubeItem(db: Db, actor: Actor, ref: string) {
  assertManage(actor);
  const code = ref.trim().toUpperCase();
  return db.transaction(async (tx) => {
    if (code.startsWith("PL-")) {
      const p = await findPlaylist(tx, code);
      if (!p) throw new ContentError(`${ref} isn't a playlist in the Content Library.`);
      await tx.delete(ytPlaylistItem).where(eq(ytPlaylistItem.playlistId, p.id));
      await tx.delete(ytPlaylist).where(eq(ytPlaylist.id, p.id));
      await writeAudit(tx, {
        userId: actor.id,
        entityType: PLAYLIST_ENTITY,
        recordId: p.id,
        recordName: `${p.code} ${p.title}`,
        action: "Deleted",
        before: playlistAudit(p, p.videoCodes),
      });
      return { kind: "playlist" as const, code: p.code, title: p.title };
    }
    if (code.startsWith("VID-")) {
      const v = await findVideo(tx, code);
      if (!v) throw new ContentError(`${ref} isn't a video in the Content Library.`);
      const inLists = v.playlists.map((p) => p.code);
      await tx.delete(ytPlaylistItem).where(eq(ytPlaylistItem.videoId, v.id));
      if (inLists.length) {
        // Their order changed: the playlists' time moves so a sync sees it.
        await tx
          .update(ytPlaylist)
          .set({
            updatedAt: new Date(),
            updatedBy: actor.id,
            updatedVia: currentAuditOrigin().source,
          })
          .where(inArray(ytPlaylist.code, inLists));
      }
      await tx.delete(ytVideo).where(eq(ytVideo.id, v.id));
      await writeAudit(tx, {
        userId: actor.id,
        entityType: VIDEO_ENTITY,
        recordId: v.id,
        recordName: `${v.code} ${v.title}`,
        action: "Deleted",
        before: { ...videoAudit(v, v.sourceAssetCode), playlists: inLists },
      });
      return { kind: "video" as const, code: v.code, title: v.title };
    }
    throw new ContentError("Give a playlist ID (PL-001) or a video ID (VID-001).");
  });
}

/** Assets for the "Source asset" picker. */
export async function sourceAssetChoices(db: DbOrTx) {
  return db
    .select({ code: contentAsset.code, title: contentAsset.title })
    .from(contentAsset)
    .orderBy(asc(contentAsset.code));
}
