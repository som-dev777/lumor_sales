import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import {
  AUDIT_SOURCES,
  CONTENT_DEVICES,
  CONTENT_EVENT_TYPES,
  CONTENT_MODES,
  CONTENT_SCOPES,
  CONTENT_STATUSES,
  CONTENT_TYPES,
  CONTENT_UPLOAD_KINDS,
  CONTENT_UPLOAD_STATUSES,
  DECK_DOWNLOADS,
  DEMO_LEAD_STATUSES,
  CONTENT_MILESTONES,
  END_NEXT_STEPS,
  UPDATE_REQUEST_STATUSES,
  YT_PLAYLIST_STATUSES,
  YT_VIDEO_STATUSES,
} from "../enums";
import type { FormConfig } from "@/lib/content-form";
import {
  baseColumns,
  flag,
  jsonList,
  newId,
  nowMs,
  oneOf,
  oneOfOrNull,
  timestamp,
} from "./_shared";
import { user } from "./auth";
import { company } from "./company";
import { person } from "./person";

// Content Library (F32, D-069): tutorials, demos and decks, their uploaded versions, the ID
// counters, uploads in progress and the settings. Files themselves live in Netlify Blobs.

/** Name, email, company and mobile on a link's form: each off, optional or required. Stored
 * settings from before v2.22.2 have no mobile; read them through formConfigOf (D-074). */
export type { FormConfig };

/** Who last changed a record and from where ("Name via Claude" when mcp). */
function changedBy() {
  return {
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "restrict" }),
    updatedVia: text("updated_via", { enum: AUDIT_SOURCES }).notNull().default("app"),
  };
}

export const contentAsset = sqliteTable(
  "content_asset",
  {
    ...baseColumns(() => user.id),
    ...changedBy(),
    // The permanent ID: TUT-001, DEMO-001, DECK-001. Never reused.
    code: text("code").notNull().unique(),
    type: text("type", { enum: CONTENT_TYPES }).notNull(),
    scope: text("scope", { enum: CONTENT_SCOPES }).notNull().default("standard"),
    companyId: text("company_id").references(() => company.id, { onDelete: "restrict" }),
    baseAssetId: text("base_asset_id").references((): AnySQLiteColumn => contentAsset.id, {
      onDelete: "restrict",
    }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status", { enum: CONTENT_STATUSES }).notNull().default("draft"),
    tags: jsonList("tags"),
    // null until the first upload.
    currentVersion: integer("current_version"),
    // Tutorials and demos only.
    defaultMode: text("default_mode", { enum: CONTENT_MODES }),
    // null = the Settings → Content default.
    defaultFormConfig: text("default_form_config", { mode: "json" }).$type<FormConfig>(),
    estimatedMinutes: integer("estimated_minutes"),
    notes: text("notes"),
    // Decks only: the file viewers download.
    deckDownload: text("deck_download", { enum: DECK_DOWNLOADS }).notNull().default("pdf"),
  },
  (t) => [
    check("content_asset_type_check", oneOf("type", CONTENT_TYPES)),
    check("content_asset_scope_check", oneOf("scope", CONTENT_SCOPES)),
    check("content_asset_status_check", oneOf("status", CONTENT_STATUSES)),
    check("content_asset_mode_check", oneOfOrNull("default_mode", CONTENT_MODES)),
    check("content_asset_download_check", oneOf("deck_download", DECK_DOWNLOADS)),
    check("content_asset_via_check", oneOf("updated_via", AUDIT_SOURCES)),
    check(
      "content_asset_client_company_check",
      sql`${t.scope} = 'standard' OR ${t.companyId} IS NOT NULL`,
    ),
    index("content_asset_type_idx").on(t.type, t.status),
    index("content_asset_company_idx").on(t.companyId),
  ],
);

export const contentAssetVersion = sqliteTable(
  "content_asset_version",
  {
    ...baseColumns(() => user.id),
    assetId: text("asset_id")
      .notNull()
      .references(() => contentAsset.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    changeNote: text("change_note").notNull(),
    // Tutorials and demos: the package's manifest.json, its step count and its files.
    manifest: text("manifest", { mode: "json" }).$type<Record<string, unknown>>(),
    stepCount: integer("step_count"),
    files: jsonList("files"),
    thumbnailPath: text("thumbnail_path"),
    // Storage keys (under content/{code}/v{n}/).
    packagePath: text("package_path"),
    pdfPath: text("pdf_path"),
    pptxPath: text("pptx_path"),
    pageCount: integer("page_count"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    warnings: jsonList("warnings"),
  },
  (t) => [unique("content_asset_version_unique").on(t.assetId, t.version)],
);

// The last number used per ID prefix (TUT, DEMO, DECK; later PL, VID, UR), so a number is
// never handed out twice, even when Claude supplies IDs out of order.
export const contentCounter = sqliteTable("content_counter", {
  prefix: text("prefix").primaryKey(),
  last: integer("last").notNull().default(0),
});

// An upload in progress: the file arrives in pieces of at most 2 MB (stored in Blobs under
// uploads/{id}/), then finish puts it together and checks it.
export const contentUpload = sqliteTable(
  "content_upload",
  {
    ...baseColumns(() => user.id),
    assetId: text("asset_id")
      .notNull()
      .references(() => contentAsset.id, { onDelete: "restrict" }),
    kind: text("kind", { enum: CONTENT_UPLOAD_KINDS }).notNull(),
    fileName: text("file_name").notNull(),
    totalBytes: integer("total_bytes").notNull(),
    chunkCount: integer("chunk_count").notNull(),
    received: jsonList<number>("received"),
    changeNote: text("change_note"),
    status: text("status", { enum: CONTENT_UPLOAD_STATUSES }).notNull().default("open"),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [
    check("content_upload_kind_check", oneOf("kind", CONTENT_UPLOAD_KINDS)),
    check("content_upload_status_check", oneOf("status", CONTENT_UPLOAD_STATUSES)),
    index("content_upload_asset_idx").on(t.assetId),
  ],
);

// Settings → Content (one row, id = 1): privacy policy and booking links, the end screen's
// option lists, and the default form and mode for new links.
export const contentSettings = sqliteTable(
  "content_settings",
  {
    id: integer("id").primaryKey().default(1),
    ...(({ createdAt, updatedAt }) => ({ createdAt, updatedAt }))(baseColumns(() => user.id)),
    ...changedBy(),
    privacyPolicyUrl: text("privacy_policy_url"),
    bookingUrl: text("booking_url"),
    toolOptions: jsonList("tool_options"),
    featureOptions: jsonList("feature_options"),
    otherToolOptions: jsonList("other_tool_options"),
    defaultFormConfig: text("default_form_config", { mode: "json" })
      .$type<FormConfig>()
      .notNull()
      .default(sql`'{"name":"required","email":"required","company":"optional"}'`),
    defaultMode: text("default_mode", { enum: CONTENT_MODES }).notNull().default("guided"),
  },
  (t) => [
    check("content_settings_single_row", sql`${t.id} = 1`),
    check("content_settings_mode_check", oneOf("default_mode", CONTENT_MODES)),
  ],
);

// --- Phase 3 (D-072): share links, viewers, visits, events, form entries, Demo leads ------------

/** A moment column that defaults to now. */
const at = (name: string) =>
  timestamp(name)
    .notNull()
    .default(nowMs)
    .$defaultFn(() => new Date());

// One tracked link to one asset for a person, a company, or anyone (public).
export const contentShareLink = sqliteTable(
  "content_share_link",
  {
    ...baseColumns(() => user.id),
    // 10 characters from A–Z a–z 0–9. The link itself.
    token: text("token").notNull().unique(),
    assetId: text("asset_id")
      .notNull()
      .references(() => contentAsset.id, { onDelete: "restrict" }),
    personId: text("person_id").references(() => person.id, { onDelete: "restrict" }),
    companyId: text("company_id").references(() => company.id, { onDelete: "restrict" }),
    isPublic: flag("is_public").notNull().default(false),
    // null = always the newest version.
    pinnedVersion: integer("pinned_version"),
    // Tutorials and demos only.
    mode: text("mode", { enum: CONTENT_MODES }),
    formConfig: text("form_config", { mode: "json" }).$type<FormConfig>().notNull(),
    expiresAt: timestamp("expires_at"),
    isActive: flag("is_active").notNull().default(true),
    deactivatedAt: timestamp("deactivated_at"),
    // Internal; never shown on the public page.
    note: text("note"),
    createdVia: text("created_via", { enum: AUDIT_SOURCES }).notNull().default("app"),
  },
  (t) => [
    check("content_share_link_mode_check", oneOfOrNull("mode", CONTENT_MODES)),
    check("content_share_link_via_check", oneOf("created_via", AUDIT_SOURCES)),
    check(
      "content_share_link_target_check",
      sql`${t.isPublic} = 1 OR ${t.personId} IS NOT NULL OR ${t.companyId} IS NOT NULL`,
    ),
    index("content_share_link_asset_idx").on(t.assetId),
    index("content_share_link_person_idx").on(t.personId),
    index("content_share_link_company_idx").on(t.companyId),
  ],
);

// One browser (cookie + local storage); named once it fills in the form.
export const contentViewer = sqliteTable(
  "content_viewer",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    firstSeen: at("first_seen"),
    lastSeen: at("last_seen"),
    name: text("name"),
    email: text("email"),
    company: text("company"),
    personId: text("person_id").references(() => person.id, { onDelete: "restrict" }),
  },
  (t) => [index("content_viewer_person_idx").on(t.personId)],
);

// One visit of a viewer to a link (a new one after 30 minutes of nothing).
export const contentViewSession = sqliteTable(
  "content_view_session",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    linkId: text("link_id")
      .notNull()
      .references(() => contentShareLink.id, { onDelete: "restrict" }),
    viewerId: text("viewer_id")
      .notNull()
      .references(() => contentViewer.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    startedAt: at("started_at"),
    lastEventAt: at("last_event_at"),
    // The welcome screen was on screen for 2 seconds (PRD §7.1).
    opened: flag("opened").notNull().default(false),
    activeSeconds: integer("active_seconds").notNull().default(0),
    // Furthest step (demo) or page (deck) reached, from 1; and how many there are.
    maxStep: integer("max_step").notNull().default(0),
    stepCount: integer("step_count"),
    completed: flag("completed").notNull().default(false),
    mode: text("mode", { enum: CONTENT_MODES }),
    device: text("device", { enum: CONTENT_DEVICES }).notNull().default("desktop"),
    userAgent: text("user_agent"),
    referrer: text("referrer"),
    // Signed in to Sales Hub, or a preview: stored, never counted.
    isInternal: flag("is_internal").notNull().default(false),
    personId: text("person_id").references(() => person.id, { onDelete: "restrict" }),
  },
  (t) => [
    check("content_view_session_mode_check", oneOfOrNull("mode", CONTENT_MODES)),
    check("content_view_session_device_check", oneOf("device", CONTENT_DEVICES)),
    index("content_view_session_link_idx").on(t.linkId, t.lastEventAt),
    index("content_view_session_viewer_idx").on(t.viewerId, t.linkId),
  ],
);

// What happened in a visit (heartbeats only add to active time; they aren't stored).
export const contentViewEvent = sqliteTable(
  "content_view_event",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    sessionId: text("session_id")
      .notNull()
      .references(() => contentViewSession.id, { onDelete: "restrict" }),
    type: text("type", { enum: CONTENT_EVENT_TYPES }).notNull(),
    payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>(),
    at: at("at"),
  },
  (t) => [
    check("content_view_event_type_check", oneOf("type", CONTENT_EVENT_TYPES)),
    index("content_view_event_session_idx").on(t.sessionId, t.at),
  ],
);

// The welcome form as a viewer filled it in.
export const contentFormSubmission = sqliteTable(
  "content_form_submission",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    sessionId: text("session_id")
      .notNull()
      .references(() => contentViewSession.id, { onDelete: "restrict" }),
    linkId: text("link_id")
      .notNull()
      .references(() => contentShareLink.id, { onDelete: "restrict" }),
    viewerId: text("viewer_id")
      .notNull()
      .references(() => contentViewer.id, { onDelete: "restrict" }),
    name: text("name"),
    email: text("email"),
    company: text("company"),
    // E.164, e.g. +919876543210 (v2.22.2, D-074). Never used to match anyone.
    mobile: text("mobile"),
    // The person whose email matched, if any.
    personId: text("person_id").references(() => person.id, { onDelete: "restrict" }),
    at: at("at"),
  },
  (t) => [index("content_form_submission_link_idx").on(t.linkId)],
);

// End-screen answers (PRD §6.5); shown from phase 4.
export const contentEndResponse = sqliteTable(
  "content_end_response",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    sessionId: text("session_id")
      .notNull()
      .references(() => contentViewSession.id, { onDelete: "restrict" }),
    linkId: text("link_id")
      .notNull()
      .references(() => contentShareLink.id, { onDelete: "restrict" }),
    rating: integer("rating"),
    mainTool: text("main_tool"),
    mainToolOther: text("main_tool_other"),
    features: jsonList("features"),
    otherTools: jsonList("other_tools"),
    otherToolsText: text("other_tools_text"),
    nextStep: text("next_step", { enum: END_NEXT_STEPS }),
    at: at("at"),
  },
  (t) => [
    check(
      "content_end_response_rating_check",
      sql`${t.rating} IS NULL OR ${t.rating} BETWEEN 1 AND 5`,
    ),
    check("content_end_response_next_check", oneOfOrNull("next_step", END_NEXT_STEPS)),
    index("content_end_response_link_idx").on(t.linkId),
  ],
);

// A form entry whose email matched nobody (PRD §7.4). Never merged on a name.
export const contentDemoLead = sqliteTable(
  "content_demo_lead",
  {
    ...baseColumns(() => user.id),
    name: text("name"),
    email: text("email").notNull(),
    company: text("company"),
    // E.164 (v2.22.2, D-074); copied to the person's phone on Promote / Link when it's empty.
    mobile: text("mobile"),
    linkId: text("link_id")
      .notNull()
      .references(() => contentShareLink.id, { onDelete: "restrict" }),
    submissionId: text("submission_id").references(() => contentFormSubmission.id, {
      onDelete: "restrict",
    }),
    status: text("status", { enum: DEMO_LEAD_STATUSES }).notNull().default("new"),
    // The person it became (promoted) or was linked to.
    personId: text("person_id").references(() => person.id, { onDelete: "restrict" }),
    // Same name as this person, different email: shown, never merged.
    possibleDuplicateId: text("possible_duplicate_id").references(() => person.id, {
      onDelete: "restrict",
    }),
    resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "restrict" }),
    resolvedAt: timestamp("resolved_at"),
  },
  (t) => [
    check("content_demo_lead_status_check", oneOf("status", DEMO_LEAD_STATUSES)),
    index("content_demo_lead_status_idx").on(t.status, t.createdAt),
    index("content_demo_lead_email_idx").on(t.email, t.linkId),
  ],
);

// Batches per key (hash of address + link, or address alone) per 10-minute window.
export const contentEventRate = sqliteTable(
  "content_event_rate",
  {
    key: text("key").notNull(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

// --- Phase 4 (D-075): what reached the CRM, and content follow-ups a rep marked done -----------

// One row per link, rule and subject (a person, a viewer, an answer or a lead). Inserting it is
// what writes the timeline entry and the bell alert, so each fires once.
export const contentMilestone = sqliteTable(
  "content_milestone",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    linkId: text("link_id")
      .notNull()
      .references(() => contentShareLink.id, { onDelete: "restrict" }),
    rule: text("rule", { enum: CONTENT_MILESTONES }).notNull(),
    subject: text("subject").notNull(),
    personId: text("person_id").references(() => person.id, { onDelete: "restrict" }),
    sessionId: text("session_id").references(() => contentViewSession.id, {
      onDelete: "restrict",
    }),
    // The timeline entry it wrote, if any (plain id: activities can be deleted with a person).
    activityId: text("activity_id"),
    at: at("at"),
  },
  (t) => [
    check("content_milestone_rule_check", oneOf("rule", CONTENT_MILESTONES)),
    uniqueIndex("content_milestone_once_idx").on(t.linkId, t.rule, t.subject),
    index("content_milestone_at_idx").on(t.at),
    index("content_milestone_person_idx").on(t.personId, t.at),
  ],
);

// A content follow-up a rep clicked Done on (key = rule:linkId), so it stays gone.
export const contentSuggestionDone = sqliteTable(
  "content_suggestion_done",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    key: text("key").notNull(),
    at: at("at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

// ---- Phase 5 (D-076): update requests and the YouTube register ----

/** A screenshot on an update request, stored in Blobs under content/requests/{code}/. */
export type RequestAttachment = { path: string; name: string; size: number; type: string };

// "This demo needs updating" (PRD §8.8): UR-001. Anyone raises one; Admins move it.
export const contentUpdateRequest = sqliteTable(
  "content_update_request",
  {
    ...baseColumns(() => user.id),
    ...changedBy(),
    code: text("code").notNull().unique(),
    assetId: text("asset_id")
      .notNull()
      .references(() => contentAsset.id, { onDelete: "restrict" }),
    notes: text("notes").notNull(),
    attachments: jsonList<RequestAttachment>("attachments"),
    status: text("status", { enum: UPDATE_REQUEST_STATUSES }).notNull().default("open"),
    // Done: the version that answers it.
    resolvedVersion: integer("resolved_version"),
    resolutionNote: text("resolution_note"),
    resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "restrict" }),
    resolvedAt: timestamp("resolved_at"),
  },
  (t) => [
    check("content_update_request_status_check", oneOf("status", UPDATE_REQUEST_STATUSES)),
    check("content_update_request_via_check", oneOf("updated_via", AUDIT_SOURCES)),
    index("content_update_request_asset_idx").on(t.assetId, t.status),
    index("content_update_request_updated_idx").on(t.updatedAt),
  ],
);

// YouTube playlists (PRD §8.7): PL-001, in their own order.
export const ytPlaylist = sqliteTable(
  "yt_playlist",
  {
    ...baseColumns(() => user.id),
    ...changedBy(),
    code: text("code").notNull().unique(),
    title: text("title").notNull(),
    url: text("url"),
    description: text("description"),
    status: text("status", { enum: YT_PLAYLIST_STATUSES }).notNull().default("planned"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    check("yt_playlist_status_check", oneOf("status", YT_PLAYLIST_STATUSES)),
    check("yt_playlist_via_check", oneOf("updated_via", AUDIT_SOURCES)),
    index("yt_playlist_order_idx").on(t.sortOrder),
  ],
);

// YouTube videos (PRD §8.7): VID-001. The YouTube ID is read from the link.
export const ytVideo = sqliteTable(
  "yt_video",
  {
    ...baseColumns(() => user.id),
    ...changedBy(),
    code: text("code").notNull().unique(),
    title: text("title").notNull(),
    url: text("url"),
    youtubeId: text("youtube_id"),
    status: text("status", { enum: YT_VIDEO_STATUSES }).notNull().default("planned"),
    // YYYY-MM-DD (India date).
    publishDate: text("publish_date"),
    durationSeconds: integer("duration_seconds"),
    sourceAssetId: text("source_asset_id").references(() => contentAsset.id, {
      onDelete: "restrict",
    }),
    description: text("description"),
    notes: text("notes"),
  },
  (t) => [
    check("yt_video_status_check", oneOf("status", YT_VIDEO_STATUSES)),
    check("yt_video_via_check", oneOf("updated_via", AUDIT_SOURCES)),
    index("yt_video_source_idx").on(t.sourceAssetId),
  ],
);

// A video's place in a playlist (a video may be in several).
export const ytPlaylistItem = sqliteTable(
  "yt_playlist_item",
  {
    playlistId: text("playlist_id")
      .notNull()
      .references(() => ytPlaylist.id, { onDelete: "cascade" }),
    videoId: text("video_id")
      .notNull()
      .references(() => ytVideo.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playlistId, t.videoId] }),
    index("yt_playlist_item_video_idx").on(t.videoId),
  ],
);
