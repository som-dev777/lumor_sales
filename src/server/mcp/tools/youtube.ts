// MCP tools for Content Library phase 5 (F32, D-076): update requests, the YouTube register and
// the two-way sync with Claude's registry files (list_content_changes). Same server functions as
// the app, with the same checks and audit ("via Claude").
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import {
  auditLog,
  contentAsset,
  contentAssetVersion,
  contentSettings,
  user,
} from "@/lib/db/schema";
import { assertCan } from "@/lib/permissions";
import { formatDuration } from "@/lib/validation/youtube";
import { findAsset } from "../../content/assets";
import { ContentError } from "../../content/errors";
import {
  createUpdateRequest,
  listUpdateRequests,
  requestsNamedIn,
  resolveUpdateRequest,
  REQUEST_ENTITY,
  type RequestView,
} from "../../content/requests";
import {
  createPlaylist,
  createVideo,
  deleteYoutubeItem,
  findPlaylist,
  findVideo,
  listYoutube,
  PLAYLIST_ENTITY,
  setPlaylistItems,
  updatePlaylist,
  updateVideo,
  VIDEO_ENTITY,
  type PlaylistView,
  type VideoView,
} from "../../content/youtube";
import { McpUserError, pageUrl, type McpCaller } from "../context";
import type * as S from "../schemas";
import { assetRecord } from "./content";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const expected = (v: string | undefined) => (v ? new Date(v) : null);

/** A refused write because the record changed: conflict: true with the current record. */
async function guard<T>(work: () => Promise<T>, current: (c: unknown) => unknown): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof ContentError && e.details.conflict) {
      throw new McpUserError(e.message, { conflict: true, current: current(e.details.current) });
    }
    throw e;
  }
}

// ---------- Update requests ----------

export function requestRecord(r: RequestView) {
  return {
    request_id: r.code,
    asset_id: r.assetCode,
    asset_title: r.assetTitle,
    notes: r.notes,
    status: r.status,
    screenshots: r.attachments.map((a) => ({
      file_name: a.name,
      size_bytes: a.size,
      content_type: a.type,
      link: pageUrl(`/api/content/files/${a.path.replace(/^content\//, "")}`),
    })),
    requested_by: r.requestedByName,
    requested_at: r.createdAt.toISOString(),
    resolved_version: r.resolvedVersion,
    resolution_note: r.resolutionNote,
    resolved_by: r.resolvedByName,
    resolved_at: iso(r.resolvedAt),
    updated_at: r.updatedAt.toISOString(),
    updated_by: r.updatedByLabel,
    link: pageUrl(`/library/${r.assetCode}?tab=requests`),
  };
}

export async function createUpdateRequestTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.createUpdateRequestInput>,
) {
  const files = (input.screenshots ?? []).map((f) => {
    const data = f.data_base64.replace(/\s+/g, "");
    if (!BASE64.test(data))
      throw new McpUserError(`${f.file_name}: data_base64 isn't valid base64.`);
    return { name: f.file_name, bytes: new Uint8Array(Buffer.from(data, "base64")) };
  });
  const r = await createUpdateRequest(db, caller.actor, {
    asset: input.asset_id,
    notes: input.notes,
    files,
  });
  return { ...requestRecord(r), created: true };
}

export async function listUpdateRequestsTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.listUpdateRequestsInput>,
) {
  let assetId: string | undefined;
  if (input.asset_id) {
    const a = await findAsset(db, input.asset_id);
    if (!a) throw new McpUserError(`${input.asset_id} isn't in the Content Library.`);
    assetId = a.id;
  }
  const rows = await listUpdateRequests(db, caller.actor, {
    assetId,
    status: input.status ?? "open_any",
    since: input.since ? new Date(input.since) : undefined,
    limit: input.limit ?? 50,
  });
  return {
    update_requests: rows.map(requestRecord),
    note: "To answer one: upload a new version whose change_note names the UR- ID, then resolve_update_request.",
  };
}

export async function resolveUpdateRequestTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.resolveUpdateRequestInput>,
) {
  const r = await guard(
    () =>
      resolveUpdateRequest(
        db,
        caller.actor,
        input.request_id,
        {
          status: input.status ?? "done",
          version: input.version ?? null,
          note: input.note ?? null,
        },
        expected(input.expected_updated_at),
      ),
    (c) => requestRecord(c as RequestView),
  );
  return requestRecord(r);
}

// ---------- YouTube ----------

export function playlistRecord(p: PlaylistView) {
  return {
    playlist_id: p.code,
    title: p.title,
    url: p.url,
    description: p.description,
    status: p.status,
    position: p.sortOrder + 1,
    video_ids: p.videoCodes,
    updated_at: p.updatedAt.toISOString(),
    updated_by: p.updatedByLabel,
    link: pageUrl(`/library/youtube/${p.code}`),
  };
}

export function videoRecord(v: VideoView) {
  return {
    video_id: v.code,
    title: v.title,
    url: v.url,
    youtube_id: v.youtubeId,
    status: v.status,
    publish_date: v.publishDate,
    duration_seconds: v.durationSeconds,
    duration: v.durationSeconds ? formatDuration(v.durationSeconds) : null,
    source_asset_id: v.sourceAssetCode,
    description: v.description,
    notes: v.notes,
    playlist_ids: v.playlists.map((p) => p.code),
    updated_at: v.updatedAt.toISOString(),
    updated_by: v.updatedByLabel,
    link: pageUrl(`/library/youtube/${v.code}`),
  };
}

export async function upsertYoutubePlaylistTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.upsertYoutubePlaylistInput>,
) {
  const existing = input.playlist_id ? await findPlaylist(db, input.playlist_id) : null;
  const patch = {
    ...(input.title !== undefined && { title: input.title }),
    ...(input.url !== undefined && { url: input.url }),
    ...(input.description !== undefined && { description: input.description }),
    ...(input.status !== undefined && { status: input.status }),
  };
  const sortOrder = input.position ? input.position - 1 : undefined;
  if (existing) {
    if (Object.keys(patch).length === 0 && sortOrder === undefined) {
      throw new McpUserError("Nothing to change: send at least one field.");
    }
    const p = await guard(
      () =>
        updatePlaylist(
          db,
          caller.actor,
          existing.code,
          { ...patch, sortOrder },
          expected(input.expected_updated_at),
        ),
      (c) => playlistRecord(c as PlaylistView),
    );
    return { ...playlistRecord(p), updated: true };
  }
  if (!input.title) throw new McpUserError("title is required to create a playlist.");
  const p = await createPlaylist(db, caller.actor, {
    code: input.playlist_id ?? null,
    title: input.title,
    url: input.url ?? null,
    description: input.description ?? null,
    status: input.status ?? "planned",
    sortOrder: sortOrder ?? null,
  });
  return { ...playlistRecord(p), created: true };
}

export async function upsertYoutubeVideoTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.upsertYoutubeVideoInput>,
) {
  const existing = input.video_id ? await findVideo(db, input.video_id) : null;
  const patch = {
    ...(input.title !== undefined && { title: input.title }),
    ...(input.url !== undefined && { url: input.url }),
    ...(input.status !== undefined && { status: input.status }),
    ...(input.publish_date !== undefined && { publishDate: input.publish_date }),
    ...(input.duration_seconds !== undefined && { durationSeconds: input.duration_seconds }),
    ...(input.source_asset_id !== undefined && { sourceAssetCode: input.source_asset_id }),
    ...(input.description !== undefined && { description: input.description }),
    ...(input.notes !== undefined && { notes: input.notes }),
  };
  if (existing) {
    if (Object.keys(patch).length === 0) {
      throw new McpUserError("Nothing to change: send at least one field.");
    }
    const v = await guard(
      () =>
        updateVideo(db, caller.actor, existing.code, patch, expected(input.expected_updated_at)),
      (c) => videoRecord(c as VideoView),
    );
    return { ...videoRecord(v), updated: true };
  }
  if (!input.title) throw new McpUserError("title is required to create a video.");
  const v = await createVideo(db, caller.actor, {
    code: input.video_id ?? null,
    title: input.title,
    url: input.url ?? null,
    status: input.status ?? "planned",
    publishDate: input.publish_date ?? null,
    durationSeconds: input.duration_seconds ?? null,
    sourceAssetCode: input.source_asset_id ?? null,
    description: input.description ?? null,
    notes: input.notes ?? null,
  });
  return { ...videoRecord(v), created: true };
}

export async function setPlaylistItemsTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.setPlaylistItemsInput>,
) {
  const p = await guard(
    () =>
      setPlaylistItems(
        db,
        caller.actor,
        input.playlist_id,
        input.video_ids,
        expected(input.expected_updated_at),
      ),
    (c) => playlistRecord(c as PlaylistView),
  );
  return playlistRecord(p);
}

export async function listYoutubeTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.listYoutubeInput>,
) {
  const y = await listYoutube(db, caller.actor, { status: input.status, q: input.query });
  return {
    playlists: y.playlists.map(playlistRecord),
    videos: y.videos.map(videoRecord),
    total_videos: y.totalVideos,
    link: pageUrl("/library?tab=youtube"),
  };
}

export async function deleteYoutubeItemTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.deleteYoutubeItemInput>,
) {
  const r = await deleteYoutubeItem(db, caller.actor, input.id);
  return {
    deleted: true,
    kind: r.kind,
    id: r.code,
    title: r.title,
    note:
      r.kind === "video"
        ? "Deleted and taken out of every playlist. Its ID is never reused."
        : "Deleted; its videos stay. Its ID is never reused.",
  };
}

// ---------- Sync (PRD §9) ----------

/**
 * Everything in the Content Library changed since a time, for Claude's registry files: assets,
 * versions, playlists (with their order), videos, update requests, the settings and deleted
 * YouTube entries. Paged like list_changes (each list stops at `limit`; next_since resumes).
 */
export async function listContentChangesTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.listContentChangesInput>,
  now = new Date(),
) {
  assertCan(caller.actor, "content.view");
  const since = new Date(input.since);
  const limit = input.limit ?? 100;
  const [assetRows, versions, yt, requests, settings, deleted] = await Promise.all([
    db
      .select({ id: contentAsset.id, at: contentAsset.updatedAt })
      .from(contentAsset)
      .where(gt(contentAsset.updatedAt, since))
      .orderBy(asc(contentAsset.updatedAt))
      .limit(limit + 1),
    db
      .select({
        asset_id: contentAsset.code,
        version: contentAssetVersion.version,
        change_note: contentAssetVersion.changeNote,
        step_count: contentAssetVersion.stepCount,
        page_count: contentAssetVersion.pageCount,
        uploaded_by: user.name,
        at: contentAssetVersion.createdAt,
      })
      .from(contentAssetVersion)
      .innerJoin(contentAsset, eq(contentAsset.id, contentAssetVersion.assetId))
      .leftJoin(user, eq(user.id, contentAssetVersion.createdBy))
      .where(gt(contentAssetVersion.createdAt, since))
      .orderBy(asc(contentAssetVersion.createdAt))
      .limit(limit + 1),
    listYoutube(db, caller.actor),
    listUpdateRequests(db, caller.actor, { since, limit: 10_000 }),
    db
      .select({ at: contentSettings.updatedAt })
      .from(contentSettings)
      .where(and(eq(contentSettings.id, 1), gt(contentSettings.updatedAt, since))),
    db
      .select({
        kind: auditLog.entityType,
        name: auditLog.recordName,
        at: auditLog.occurredAt,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "Deleted"),
          inArray(auditLog.entityType, [PLAYLIST_ENTITY, VIDEO_ENTITY, REQUEST_ENTITY]),
          gt(auditLog.occurredAt, since),
        ),
      )
      .orderBy(asc(auditLog.occurredAt))
      .limit(limit + 1),
  ]);

  const cuts: Date[] = [];
  const page = <T>(rows: T[], at: (r: T) => Date) => {
    if (rows.length > limit) {
      const kept = rows.slice(0, limit);
      cuts.push(new Date(at(kept[kept.length - 1]).getTime() - 1));
      return kept;
    }
    return rows;
  };
  const byTime = <T extends { updatedAt: Date }>(rows: T[]) =>
    rows
      .filter((r) => r.updatedAt > since)
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());

  const a = page(assetRows, (r) => r.at);
  const v = page(versions, (r) => r.at);
  const p = page(byTime(yt.playlists), (r) => r.updatedAt);
  const vid = page(byTime(yt.videos), (r) => r.updatedAt);
  const ur = page(byTime(requests), (r) => r.updatedAt);
  const x = page(deleted, (r) => r.at);
  const assets = (await Promise.all(a.map((r) => findAsset(db, r.id)))).filter(
    (r): r is NonNullable<typeof r> => r !== null,
  );
  const truncated = cuts.length > 0;
  return {
    assets: assets.map(assetRecord),
    versions: v.map((r) => ({ ...r, at: r.at.toISOString() })),
    playlists: p.map(playlistRecord),
    videos: vid.map(videoRecord),
    update_requests: ur.map(requestRecord),
    settings_changed_at: settings[0] ? settings[0].at.toISOString() : null,
    deleted: x.map((r) => ({
      kind: r.kind === PLAYLIST_ENTITY ? "playlist" : r.kind === VIDEO_ENTITY ? "video" : "request",
      id: r.name.split(" ")[0],
      title: r.name.split(" ").slice(1).join(" "),
      at: r.at.toISOString(),
    })),
    more: truncated,
    next_since: (truncated
      ? new Date(Math.min(...cuts.map((t) => t.getTime())))
      : now
    ).toISOString(),
    note: "Tracking data (links, visits, answers, leads) isn't here: use list_changes / list_content_activity.",
  };
}

/** Requests one upload's change note names (for finish_asset_upload). */
export async function namedRequests(db: Db, code: string, version: number) {
  const asset = await findAsset(db, code);
  if (!asset) return [];
  const [row] = await db
    .select({ note: contentAssetVersion.changeNote })
    .from(contentAssetVersion)
    .where(
      and(eq(contentAssetVersion.assetId, asset.id), eq(contentAssetVersion.version, version)),
    );
  return requestsNamedIn(db, asset.id, row?.note ?? null);
}
