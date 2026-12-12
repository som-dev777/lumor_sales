// MCP tools for the Content Library (F32, D-069): the same server functions as the app's
// Library pages (src/server/content/), with the same checks and audit ("via Claude").
import { formConfigOf } from "@/lib/content-form";
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import type { AssetPatchInput } from "@/lib/validation/content";
import {
  createAsset,
  findAsset,
  getAsset,
  librarySummary,
  listAssets,
  retireAsset,
  updateAsset,
  type AssetView,
} from "../../content/assets";
import { ContentError } from "../../content/errors";
import { getContentSettings, updateContentSettings } from "../../content/settings";
import { finishUpload, putChunk, startUpload } from "../../content/upload";
import { listUpdateRequests } from "../../content/requests";
import { McpUserError, pageUrl, type McpCaller } from "../context";
import { namedRequests, requestRecord } from "./youtube";
import type * as S from "../schemas";

/** One asset as Claude sees it (snake_case, ISO dates, IDs not internal ids). */
export function assetRecord(a: AssetView) {
  return {
    asset_id: a.code,
    type: a.type,
    scope: a.scope,
    company_id: a.companyId,
    company: a.companyName,
    base_asset_id: a.baseAssetCode,
    title: a.title,
    description: a.description,
    status: a.status,
    tags: a.tags,
    current_version: a.currentVersion,
    default_mode: a.defaultMode,
    default_form_config: formConfigOf(a.defaultFormConfig),
    estimated_minutes: a.estimatedMinutes,
    notes: a.notes,
    deck_download: a.type === "deck" ? a.deckDownload : null,
    step_count: a.stepCount,
    page_count: a.pageCount,
    created_at: a.createdAt.toISOString(),
    updated_at: a.updatedAt.toISOString(),
    updated_by: a.updatedByLabel,
    link: pageUrl(`/library/${a.code}`),
  };
}

export async function getLibrarySummaryTool(db: Db, caller: McpCaller) {
  const s = await librarySummary(db, caller.actor);
  return {
    tutorials: s.tutorials.total,
    demos: s.demos,
    decks: s.decks,
    youtube_videos: s.youtubeVideos,
    youtube_published: s.youtubePublished,
    playlists: s.playlists,
    playlists_live: s.playlistsLive,
    drafts: s.drafts,
    retired: s.retired,
    note: "Retired assets aren't counted; YouTube counts every video and playlist (published / live apart). Link activity: get_link_stats, list_content_activity.",
    link: pageUrl("/library"),
  };
}

export async function listAssetsTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.listAssetsInput>,
) {
  const limit = input.limit ?? 25;
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  const all = await listAssets(db, caller.actor, {
    type: input.type,
    scope: input.scope,
    companyId: input.company_id,
    status: input.status,
    tag: input.tag,
    q: input.query,
  });
  const page = all.slice(offset, offset + limit);
  return {
    assets: page.map(assetRecord),
    total: all.length,
    next_cursor: offset + page.length < all.length ? String(offset + page.length) : null,
  };
}

export async function getAssetTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.getAssetInput>,
) {
  const got = await getAsset(db, caller.actor, input.asset_id);
  if (!got) throw new McpUserError(`${input.asset_id} isn't in the Content Library.`);
  return {
    ...assetRecord(got.asset),
    versions: got.versions.map((v) => ({
      version: v.version,
      change_note: v.changeNote,
      uploaded_by: v.uploadedBy,
      uploaded_at: v.createdAt.toISOString(),
      step_count: v.stepCount,
      page_count: v.pageCount,
      size_bytes: v.sizeBytes,
      has_pdf: Boolean(v.pdfPath),
      has_pptx: Boolean(v.pptxPath),
      warnings: v.warnings,
    })),
    chapters: got.outline,
    open_update_requests: (
      await listUpdateRequests(db, caller.actor, { assetId: got.asset.id, status: "open_any" })
    ).map(requestRecord),
  };
}

/** The app's field names for an asset change, from Claude's. */
function patchOf(i: z.infer<typeof S.upsertAssetInput>): AssetPatchInput {
  const out: AssetPatchInput = {};
  if (i.title !== undefined) out.title = i.title;
  if (i.description !== undefined) out.description = i.description;
  if (i.scope !== undefined) out.scope = i.scope;
  if (i.company_id !== undefined) out.companyId = i.company_id;
  if (i.base_asset_id !== undefined) out.baseAssetCode = i.base_asset_id;
  if (i.status !== undefined) out.status = i.status;
  if (i.tags !== undefined) out.tags = i.tags;
  if (i.default_mode !== undefined) out.defaultMode = i.default_mode;
  if (i.default_form_config !== undefined) out.defaultFormConfig = i.default_form_config;
  if (i.estimated_minutes !== undefined) out.estimatedMinutes = i.estimated_minutes;
  if (i.notes !== undefined) out.notes = i.notes;
  if (i.deck_download !== undefined) out.deckDownload = i.deck_download;
  return out;
}

export async function upsertAssetTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.upsertAssetInput>,
) {
  const existing = input.asset_id ? await findAsset(db, input.asset_id) : null;
  const patch = patchOf(input);
  if (existing) {
    if (input.type && input.type !== existing.type) {
      throw new McpUserError(`${existing.code} is a ${existing.type}; the type can't change.`);
    }
    if (Object.keys(patch).length === 0) {
      throw new McpUserError("Nothing to change: send at least one field.");
    }
    try {
      const after = await updateAsset(
        db,
        caller.actor,
        existing.code,
        patch,
        input.expected_updated_at ? new Date(input.expected_updated_at) : null,
      );
      return { ...assetRecord(after), updated: true };
    } catch (e) {
      if (e instanceof ContentError && e.details.conflict) {
        throw new McpUserError(e.message, {
          conflict: true,
          current: assetRecord(e.details.current as AssetView),
        });
      }
      throw e;
    }
  }
  if (!input.type) throw new McpUserError("type is required to create an asset.");
  if (!input.title) throw new McpUserError("title is required to create an asset.");
  if (input.status === "retired") {
    throw new McpUserError("A new asset starts as draft or ready, not retired.");
  }
  const made = await createAsset(db, caller.actor, {
    type: input.type,
    code: input.asset_id ?? null,
    title: input.title,
    description: patch.description,
    scope: input.scope ?? "standard",
    companyId: patch.companyId,
    baseAssetCode: patch.baseAssetCode,
    status: input.status === "ready" ? "ready" : "draft",
    tags: patch.tags ?? [],
    defaultMode: patch.defaultMode ?? null,
    defaultFormConfig: patch.defaultFormConfig ?? null,
    estimatedMinutes: patch.estimatedMinutes ?? null,
    notes: patch.notes,
    deckDownload: patch.deckDownload ?? "pdf",
  });
  return { ...assetRecord(made), created: true };
}

export async function retireAssetTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.retireAssetInput>,
) {
  const a = await findAsset(db, input.asset_id);
  if (!a) throw new McpUserError(`${input.asset_id} isn't in the Content Library.`);
  const after = await retireAsset(db, caller.actor, a.code);
  return {
    ...assetRecord(after),
    note: "Retired: hidden from sharing and the counts. Links already sent keep working.",
  };
}

export async function startAssetUploadTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.startAssetUploadInput>,
) {
  const s = await startUpload(db, caller.actor, {
    asset: input.asset_id,
    kind: input.kind,
    fileName: input.file_name,
    totalBytes: input.total_bytes,
    changeNote: input.change_note,
  });
  return {
    upload_id: s.uploadId,
    asset_id: s.assetCode,
    chunk_count: s.chunkCount,
    chunk_bytes: s.chunkBytes,
    expires_at: s.expiresAt.toISOString(),
    next: `Send pieces 0 to ${s.chunkCount - 1} with upload_asset_chunk (each ${s.chunkBytes} bytes of the file, base64; the last may be shorter), then finish_asset_upload.`,
  };
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export async function uploadAssetChunkTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.uploadAssetChunkInput>,
) {
  const data = input.data_base64.replace(/\s+/g, "");
  if (!BASE64.test(data)) throw new McpUserError("data_base64 isn't valid base64.");
  const r = await putChunk(
    db,
    caller.actor,
    input.upload_id,
    input.index,
    new Uint8Array(Buffer.from(data, "base64")),
  );
  return {
    upload_id: r.uploadId,
    index: r.index,
    received: r.received,
    chunk_count: r.chunkCount,
    complete: r.received === r.chunkCount,
  };
}

export async function finishAssetUploadTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.finishAssetUploadInput>,
) {
  const r = await finishUpload(db, caller.actor, input.upload_id, {
    changeNote: input.change_note,
  });
  const asset = (await findAsset(db, r.assetCode))!;
  const named = r.version ? await namedRequests(db, r.assetCode, r.version) : [];
  return {
    asset_id: r.assetCode,
    version: r.version,
    kind: r.kind,
    step_count: r.stepCount,
    page_count: r.pageCount,
    warnings: r.warnings,
    made_ready: r.madeReady,
    update_requests_named: named.map((n) => ({ request_id: n.code, status: n.status })),
    ...(named.some((n) => n.status === "open" || n.status === "in_progress") && {
      next: "Resolve the requests this version answers with resolve_update_request (status done).",
    }),
    status: asset.status,
    updated_at: asset.updatedAt.toISOString(),
    link: pageUrl(`/library/${r.assetCode}`),
  };
}

function settingsRecord(s: Awaited<ReturnType<typeof getContentSettings>>) {
  return {
    privacy_policy_url: s.privacyPolicyUrl,
    booking_url: s.bookingUrl,
    tool_options: s.toolOptions,
    feature_options: s.featureOptions,
    other_tool_options: s.otherToolOptions,
    default_form_config: s.defaultFormConfig,
    default_mode: s.defaultMode,
    updated_at: s.updatedAt.toISOString(),
    updated_by: s.updatedByLabel,
    link: pageUrl("/settings/content"),
  };
}

export async function getContentSettingsTool(db: Db, caller: McpCaller) {
  return settingsRecord(await getContentSettings(db, caller.actor));
}

export async function updateContentSettingsTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.updateContentSettingsInput>,
) {
  const patch = {
    ...(input.privacy_policy_url !== undefined && { privacyPolicyUrl: input.privacy_policy_url }),
    ...(input.booking_url !== undefined && { bookingUrl: input.booking_url }),
    ...(input.tool_options !== undefined && { toolOptions: input.tool_options }),
    ...(input.feature_options !== undefined && { featureOptions: input.feature_options }),
    ...(input.other_tool_options !== undefined && { otherToolOptions: input.other_tool_options }),
    ...(input.default_form_config !== undefined && {
      defaultFormConfig: input.default_form_config,
    }),
    ...(input.default_mode !== undefined && { defaultMode: input.default_mode }),
  };
  if (Object.keys(patch).length === 0) {
    throw new McpUserError("Nothing to change: send at least one field.");
  }
  try {
    return settingsRecord(
      await updateContentSettings(
        db,
        caller.actor,
        patch,
        input.expected_updated_at ? new Date(input.expected_updated_at) : null,
      ),
    );
  } catch (e) {
    if (e instanceof ContentError && e.details.conflict) {
      throw new McpUserError(e.message, {
        conflict: true,
        current: settingsRecord(
          e.details.current as Awaited<ReturnType<typeof getContentSettings>>,
        ),
      });
    }
    throw e;
  }
}
