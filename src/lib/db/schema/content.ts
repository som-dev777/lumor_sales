import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import {
  AUDIT_SOURCES,
  CONTENT_MODES,
  CONTENT_SCOPES,
  CONTENT_STATUSES,
  CONTENT_TYPES,
  CONTENT_UPLOAD_KINDS,
  CONTENT_UPLOAD_STATUSES,
  DECK_DOWNLOADS,
  type FormFieldState,
} from "../enums";
import { baseColumns, jsonList, oneOf, oneOfOrNull, timestamp } from "./_shared";
import { user } from "./auth";
import { company } from "./company";

// Content Library (F32, D-069): tutorials, demos and decks, their uploaded versions, the ID
// counters, uploads in progress and the settings. Files themselves live in Netlify Blobs.

/** Name, email and company on a link's form: each off, optional or required. */
export type FormConfig = { name: FormFieldState; email: FormFieldState; company: FormFieldState };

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
