// Content Library assets (F32, D-069): list, read, counts, create, change, retire. The app's
// Server Actions and Claude's tools both call these; every change is checked (Admins only) and
// audited in the same transaction.
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { currentAuditOrigin, writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { ContentScope, ContentStatus, ContentType } from "@/lib/db/enums";
import { company, contentAsset, contentAssetVersion, user } from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import {
  assetCreateSchema,
  assetPatchSchema,
  type AssetCreateInput,
  type AssetPatchInput,
} from "@/lib/validation/content";
import { allocateCode } from "./codes";
import { assertManage, ContentError } from "./errors";
import { outlineOf, type Manifest } from "./manifest";
import { youtubeCounts } from "./youtube";

type AssetRow = typeof contentAsset.$inferSelect;
type VersionRow = typeof contentAssetVersion.$inferSelect;

const base = alias(contentAsset, "base_asset");
const editor = alias(user, "editor");

/** One asset as the app and Claude show it. */
export type AssetView = AssetRow & {
  companyName: string | null;
  /** The company's client logo (Blobs key), for client assets. */
  companyLogoPath: string | null;
  baseAssetCode: string | null;
  updatedByName: string | null;
  /** "Name" or "Name via Claude". */
  updatedByLabel: string | null;
  thumbnailPath: string | null;
  stepCount: number | null;
  pageCount: number | null;
};

const byLabel = (name: string | null, via: string) =>
  name ? (via === "mcp" ? `${name} via Claude` : name) : null;

async function selectAssets(db: DbOrTx, where: ReturnType<typeof and> | undefined) {
  const rows = await db
    .select({
      a: contentAsset,
      companyName: company.name,
      companyLogoPath: company.logoPath,
      baseAssetCode: base.code,
      updatedByName: editor.name,
      thumbnailPath: contentAssetVersion.thumbnailPath,
      stepCount: contentAssetVersion.stepCount,
      pageCount: contentAssetVersion.pageCount,
    })
    .from(contentAsset)
    .leftJoin(company, eq(company.id, contentAsset.companyId))
    .leftJoin(base, eq(base.id, contentAsset.baseAssetId))
    .leftJoin(editor, eq(editor.id, contentAsset.updatedBy))
    .leftJoin(
      contentAssetVersion,
      and(
        eq(contentAssetVersion.assetId, contentAsset.id),
        eq(contentAssetVersion.version, contentAsset.currentVersion),
      ),
    )
    .where(where)
    .orderBy(asc(contentAsset.code));
  return rows.map((r): AssetView => ({
    ...r.a,
    companyName: r.companyName,
    companyLogoPath: r.companyLogoPath,
    baseAssetCode: r.baseAssetCode,
    updatedByName: r.updatedByName,
    updatedByLabel: byLabel(r.updatedByName, r.a.updatedVia),
    thumbnailPath: r.thumbnailPath,
    stepCount: r.stepCount,
    pageCount: r.pageCount,
  }));
}

export type AssetFilters = {
  type?: ContentType;
  scope?: ContentScope;
  companyId?: string;
  /** "active" (default: draft and ready), one status, or "all". */
  status?: ContentStatus | "active" | "all";
  tag?: string;
  q?: string;
};

export async function listAssets(
  db: DbOrTx,
  actor: Actor,
  f: AssetFilters = {},
): Promise<AssetView[]> {
  assertCan(actor, "content.view");
  const conds = [];
  if (f.type) conds.push(eq(contentAsset.type, f.type));
  if (f.scope) conds.push(eq(contentAsset.scope, f.scope));
  if (f.companyId) conds.push(eq(contentAsset.companyId, f.companyId));
  const status = f.status ?? "active";
  if (status === "active") conds.push(ne(contentAsset.status, "retired"));
  else if (status !== "all") conds.push(eq(contentAsset.status, status));
  let rows = await selectAssets(db, conds.length ? and(...conds) : undefined);
  const tag = f.tag?.trim().toLowerCase();
  if (tag) rows = rows.filter((r) => r.tags.includes(tag));
  const q = f.q?.trim().toLowerCase();
  if (q) {
    rows = rows.filter((r) =>
      [r.code, r.title, r.description ?? "", r.companyName ?? "", ...r.tags].some((s) =>
        s.toLowerCase().includes(q),
      ),
    );
  }
  return rows;
}

/** An asset by its ID (DEMO-001) or its internal id; null when there's none. */
export async function findAsset(db: DbOrTx, ref: string): Promise<AssetView | null> {
  const code = ref.trim().toUpperCase();
  const [row] = await selectAssets(
    db,
    /^[0-9a-f-]{36}$/i.test(ref) ? eq(contentAsset.id, ref) : eq(contentAsset.code, code),
  );
  return row ?? null;
}

export async function versionsOf(db: DbOrTx, assetId: string) {
  const rows = await db
    .select({ v: contentAssetVersion, uploadedBy: user.name })
    .from(contentAssetVersion)
    .leftJoin(user, eq(user.id, contentAssetVersion.createdBy))
    .where(eq(contentAssetVersion.assetId, assetId))
    .orderBy(desc(contentAssetVersion.version));
  return rows.map((r) => ({ ...r.v, uploadedBy: r.uploadedBy }));
}

/** An asset with its versions and the current version's chapters and steps. */
export async function getAsset(db: DbOrTx, actor: Actor, ref: string) {
  assertCan(actor, "content.view");
  const asset = await findAsset(db, ref);
  if (!asset) return null;
  const versions = await versionsOf(db, asset.id);
  const current = versions.find((v) => v.version === asset.currentVersion) ?? null;
  return {
    asset,
    versions,
    current,
    outline: outlineOf((current?.manifest as Manifest | null) ?? null),
  };
}

/** Counts per type and scope (retired assets apart), and the YouTube register (D-076). */
export async function librarySummary(db: DbOrTx, actor: Actor) {
  assertCan(actor, "content.view");
  const [rows, yt] = await Promise.all([
    db
      .select({ type: contentAsset.type, scope: contentAsset.scope, status: contentAsset.status })
      .from(contentAsset),
    youtubeCounts(db),
  ]);
  const live = rows.filter((r) => r.status !== "retired");
  const count = (type: ContentType, scope?: ContentScope) =>
    live.filter((r) => r.type === type && (!scope || r.scope === scope)).length;
  const split = (type: ContentType) => ({
    total: count(type),
    standard: count(type, "standard"),
    client: count(type, "client"),
  });
  return {
    tutorials: split("tutorial"),
    demos: split("demo"),
    decks: split("deck"),
    youtubeVideos: yt.videos,
    youtubePublished: yt.published,
    playlists: yt.playlists,
    playlistsLive: yt.live,
    drafts: live.filter((r) => r.status === "draft").length,
    retired: rows.length - live.length,
  };
}

/** Every distinct tag, for the filter. */
export async function allTags(db: DbOrTx): Promise<string[]> {
  const rows = await db.select({ tags: contentAsset.tags }).from(contentAsset);
  return [...new Set(rows.flatMap((r) => r.tags))].sort();
}

/** The fields an audit entry shows for an asset. */
function auditFields(a: AssetRow) {
  return {
    code: a.code,
    type: a.type,
    scope: a.scope,
    companyId: a.companyId,
    baseAssetId: a.baseAssetId,
    title: a.title,
    description: a.description,
    status: a.status,
    tags: a.tags,
    ...(a.type !== "deck" && { defaultMode: a.defaultMode }),
    defaultFormConfig: a.defaultFormConfig,
    estimatedMinutes: a.estimatedMinutes,
    notes: a.notes,
    ...(a.type === "deck" && { deckDownload: a.deckDownload }),
  };
}

/** Checks the company and base asset an asset points to; returns the base asset's id. */
async function checkLinks(
  tx: DbOrTx,
  type: ContentType,
  scope: ContentScope,
  companyId: string | null,
  baseAssetCode: string | null,
  selfId?: string,
): Promise<string | null> {
  if (scope === "client") {
    if (!companyId) throw new ContentError("Choose the company this is made for.");
    const [c] = await tx.select({ id: company.id }).from(company).where(eq(company.id, companyId));
    if (!c) throw new ContentError("That company doesn't exist.");
  }
  if (!baseAssetCode) return null;
  const [b] = await tx
    .select()
    .from(contentAsset)
    .where(eq(contentAsset.code, baseAssetCode.toUpperCase()));
  if (!b) throw new ContentError(`Based on: ${baseAssetCode} doesn't exist.`);
  if (b.id === selfId) throw new ContentError("An asset can't be based on itself.");
  if (b.type !== type) throw new ContentError(`Based on: ${b.code} is a ${b.type}, not a ${type}.`);
  if (b.scope !== "standard") {
    throw new ContentError(`Based on: ${b.code} is made for a client; pick a standard asset.`);
  }
  return b.id;
}

export async function createAsset(db: Db, actor: Actor, input: AssetCreateInput) {
  assertManage(actor);
  const d = assetCreateSchema.parse(input);
  const via = currentAuditOrigin().source;
  const row = await db.transaction(async (tx) => {
    const baseAssetId = await checkLinks(tx, d.type, d.scope, d.companyId, d.baseAssetCode);
    const code = await allocateCode(tx, d.type, d.code);
    const isDeck = d.type === "deck";
    const [row] = await tx
      .insert(contentAsset)
      .values({
        code,
        type: d.type,
        scope: d.scope,
        companyId: d.scope === "client" ? d.companyId : null,
        baseAssetId,
        title: d.title,
        description: d.description,
        status: d.status,
        tags: d.tags,
        defaultMode: isDeck ? null : d.defaultMode,
        defaultFormConfig: d.defaultFormConfig,
        estimatedMinutes: d.estimatedMinutes,
        notes: d.notes,
        deckDownload: d.deckDownload,
        createdBy: actor.id,
        updatedBy: actor.id,
        updatedVia: via,
      })
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Content asset",
      recordId: row.id,
      recordName: `${row.code} ${row.title}`,
      action: "Created",
      after: auditFields(row),
    });
    return row;
  });
  return (await findAsset(db, row.id))!;
}

/**
 * Changes an asset's details (only the fields given). With `expectedUpdatedAt`, nothing is saved
 * when the asset changed since then: a conflict error carrying the current record.
 */
export async function updateAsset(
  db: Db,
  actor: Actor,
  ref: string,
  input: AssetPatchInput,
  expectedUpdatedAt?: Date | null,
) {
  assertManage(actor);
  const patch = assetPatchSchema.parse(input);
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const current = await findAsset(tx, ref);
    if (!current) throw new ContentError(`${ref} doesn't exist in the Content Library.`);
    if (expectedUpdatedAt && current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new ContentError(
        `${current.code} was changed (${current.updatedAt.toISOString()} by ${current.updatedByLabel ?? "someone"}) since you read it. Nothing was saved.`,
        { conflict: true, current },
      );
    }
    const scope = patch.scope ?? current.scope;
    const companyId =
      scope === "standard"
        ? null
        : patch.companyId !== undefined
          ? patch.companyId
          : current.companyId;
    const baseCode =
      patch.baseAssetCode !== undefined ? patch.baseAssetCode : current.baseAssetCode;
    const baseAssetId = await checkLinks(tx, current.type, scope, companyId, baseCode, current.id);

    const next = {
      ...(patch.title !== undefined && { title: patch.title }),
      ...(patch.description !== undefined && { description: patch.description }),
      scope,
      companyId,
      baseAssetId,
      ...(patch.status !== undefined && { status: patch.status }),
      ...(patch.tags !== undefined && { tags: patch.tags }),
      ...(patch.defaultMode !== undefined &&
        current.type !== "deck" && { defaultMode: patch.defaultMode }),
      ...(patch.defaultFormConfig !== undefined && {
        defaultFormConfig: patch.defaultFormConfig,
      }),
      ...(patch.estimatedMinutes !== undefined && { estimatedMinutes: patch.estimatedMinutes }),
      ...(patch.notes !== undefined && { notes: patch.notes }),
      ...(patch.deckDownload !== undefined && { deckDownload: patch.deckDownload }),
    };
    if (next.status === "ready" && current.status !== "ready" && !current.currentVersion) {
      throw new ContentError(`Upload a first version of ${current.code} before marking it Ready.`);
    }
    if (next.deckDownload === "pptx") {
      const [v] = await tx
        .select({ pptx: contentAssetVersion.pptxPath })
        .from(contentAssetVersion)
        .where(
          and(
            eq(contentAssetVersion.assetId, current.id),
            eq(contentAssetVersion.version, current.currentVersion ?? -1),
          ),
        );
      if (!v?.pptx) {
        throw new ContentError("Upload a PPTX first, then choose it as the download.");
      }
    }
    const before = auditFields(current);
    const after = auditFields({ ...current, ...next });
    if (JSON.stringify(before) === JSON.stringify(after)) return current.id;
    await tx
      .update(contentAsset)
      .set({ ...next, updatedBy: actor.id, updatedVia: via, updatedAt: new Date() })
      .where(eq(contentAsset.id, current.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Content asset",
      recordId: current.id,
      recordName: `${current.code} ${after.title}`,
      action: "Updated",
      before,
      after,
    });
    return current.id;
  });
  return (await findAsset(db, id))!;
}

/** Retire: hidden from sharing and the counts; existing links keep working (D-069). */
export async function retireAsset(db: Db, actor: Actor, ref: string) {
  return updateAsset(db, actor, ref, { status: "retired" });
}

/** Assets for the "Based on" picker: standard ones of a type. */
export async function baseCandidates(db: DbOrTx, type: ContentType) {
  return db
    .select({ code: contentAsset.code, title: contentAsset.title })
    .from(contentAsset)
    .where(
      and(
        eq(contentAsset.type, type),
        eq(contentAsset.scope, "standard"),
        inArray(contentAsset.status, ["draft", "ready"]),
      ),
    )
    .orderBy(asc(contentAsset.code));
}

export type { VersionRow };

/** Companies for the "Made for" picker, by name. */
export async function companyChoices(db: DbOrTx) {
  return db.select({ id: company.id, name: company.name }).from(company).orderBy(asc(company.name));
}
