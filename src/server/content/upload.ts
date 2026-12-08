// Uploads to the Content Library in pieces (F32, D-069): start → pieces (2 MB at most, any
// order) → finish. Netlify functions take about 6 MB a request, so the app and Claude both send
// files this way. Finish puts the pieces together, checks the file (PRD §5, §12), stores it in
// Blobs and saves a new version, all audited. A file that fails its checks closes the upload with
// every error listed.
import { and, eq, lt, max, sql } from "drizzle-orm";
import { currentAuditOrigin, writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { ContentUploadKind } from "@/lib/db/enums";
import { contentAsset, contentAssetVersion, contentUpload } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions";
import { fileStore, type FileStore } from "@/lib/storage";
import { CHUNK_BYTES, MAX_UPLOAD_BYTES, UPLOAD_EXTENSION } from "@/lib/validation/content";
import { findAsset } from "./assets";
import { assertManage, ContentError } from "./errors";
import { checkManifest } from "./manifest";
import { isPdf, isPptx, pdfPageCount, unpackPackage } from "./package";

/** An upload stays open this long. */
export const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

const chunkKey = (uploadId: string, index: number) =>
  `uploads/${uploadId}/${String(index).padStart(4, "0")}`;

/** Where a version's files live: content/{code}/v{n}/… */
export const versionDir = (code: string, version: number) => `content/${code}/v${version}`;

async function clearChunks(store: FileStore, uploadId: string) {
  const keys = await store.list(`uploads/${uploadId}/`);
  await Promise.all(keys.map((k) => store.delete(k)));
}

/** Closes uploads past their 24 hours and removes their pieces (a few at a time). */
async function expireOld(db: DbOrTx, store: FileStore, now: Date) {
  const old = await db
    .select({ id: contentUpload.id })
    .from(contentUpload)
    .where(and(eq(contentUpload.status, "open"), lt(contentUpload.expiresAt, now)))
    .limit(20);
  for (const u of old) {
    await clearChunks(store, u.id);
    await db.update(contentUpload).set({ status: "failed" }).where(eq(contentUpload.id, u.id));
  }
}

export type StartUploadInput = {
  /** The asset's ID (DEMO-001) or internal id. */
  asset: string;
  kind: ContentUploadKind;
  fileName: string;
  totalBytes: number;
  changeNote?: string | null;
};

export async function startUpload(db: Db, actor: Actor, input: StartUploadInput, now = new Date()) {
  assertManage(actor);
  const store = await fileStore();
  await expireOld(db, store, now);
  const asset = await findAsset(db, input.asset);
  if (!asset) throw new ContentError(`${input.asset} doesn't exist in the Content Library.`);
  if (asset.status === "retired") {
    throw new ContentError(`${asset.code} is retired. Restore it (Edit details) before uploading.`);
  }
  const isDeck = asset.type === "deck";
  if (isDeck && input.kind === "package") {
    throw new ContentError("A deck takes a PDF (and optionally a PPTX), not a zip package.");
  }
  if (!isDeck && input.kind !== "package") {
    throw new ContentError(`A ${asset.type} takes a zip package (manifest.json and screens).`);
  }
  if (input.kind === "pptx" && !asset.currentVersion) {
    throw new ContentError("Upload the deck's PDF first; the PPTX is added to that version.");
  }
  const fileName = input.fileName
    .trim()
    .replace(/[\\/\r\n"]/g, "_")
    .slice(0, 200);
  if (!fileName.toLowerCase().endsWith(UPLOAD_EXTENSION[input.kind])) {
    throw new ContentError(`Choose a ${UPLOAD_EXTENSION[input.kind]} file.`);
  }
  if (!Number.isInteger(input.totalBytes) || input.totalBytes <= 0) {
    throw new ContentError("The file is empty.");
  }
  if (input.totalBytes > MAX_UPLOAD_BYTES) {
    throw new ContentError("The file is too big: 30 MB at most.");
  }
  const changeNote = input.changeNote?.trim() || null;
  if (input.kind !== "pptx" && !changeNote) {
    throw new ContentError("Add a change note: what's new in this version.");
  }
  if (changeNote && changeNote.length > 1000) {
    throw new ContentError("Keep the change note under 1,000 characters.");
  }
  const chunkCount = Math.ceil(input.totalBytes / CHUNK_BYTES);
  const [row] = await db
    .insert(contentUpload)
    .values({
      assetId: asset.id,
      kind: input.kind,
      fileName,
      totalBytes: input.totalBytes,
      chunkCount,
      changeNote,
      expiresAt: new Date(now.getTime() + UPLOAD_TTL_MS),
      createdBy: actor.id,
    })
    .returning();
  return {
    uploadId: row.id,
    assetCode: asset.code,
    chunkCount,
    chunkBytes: CHUNK_BYTES,
    expiresAt: row.expiresAt,
  };
}

async function openUpload(db: DbOrTx, uploadId: string, now: Date) {
  const [u] = /^[0-9a-f-]{36}$/i.test(uploadId)
    ? await db.select().from(contentUpload).where(eq(contentUpload.id, uploadId))
    : [];
  if (!u) throw new ContentError("That upload doesn't exist. Start a new one.");
  if (u.status !== "open") {
    throw new ContentError(`That upload is already ${u.status}. Start a new one.`);
  }
  if (u.expiresAt < now) throw new ContentError("That upload expired (24 hours). Start a new one.");
  return u;
}

/** One piece (index from 0). Pieces may come in any order; sending one again replaces it. */
export async function putChunk(
  db: Db,
  actor: Actor,
  uploadId: string,
  index: number,
  bytes: Uint8Array,
  now = new Date(),
) {
  assertManage(actor);
  const u = await openUpload(db, uploadId, now);
  if (!Number.isInteger(index) || index < 0 || index >= u.chunkCount) {
    throw new ContentError(
      `Piece ${index} is out of range: this upload has pieces 0 to ${u.chunkCount - 1}.`,
    );
  }
  if (bytes.length === 0) throw new ContentError("That piece is empty.");
  if (bytes.length > CHUNK_BYTES) throw new ContentError("A piece is 2 MB at most.");
  const store = await fileStore();
  await store.put(chunkKey(u.id, index), bytes);
  // Added in one statement, so pieces sent at the same time are all counted.
  await db.run(
    sql`UPDATE content_upload SET received = json_insert(received, '$[#]', ${index}) WHERE id = ${u.id} AND NOT EXISTS (SELECT 1 FROM json_each(content_upload.received) WHERE value = ${index})`,
  );
  const [after] = await db
    .select({ received: contentUpload.received })
    .from(contentUpload)
    .where(eq(contentUpload.id, u.id));
  return { uploadId: u.id, index, received: after.received.length, chunkCount: u.chunkCount };
}

export type FinishResult = {
  assetCode: string;
  version: number;
  kind: ContentUploadKind;
  stepCount: number | null;
  pageCount: number | null;
  warnings: string[];
  madeReady: boolean;
};

/** Closes a failed upload, removes its pieces and throws the error list. */
async function refuse(
  db: Db,
  store: FileStore,
  uploadId: string,
  errors: string[],
  warnings: string[] = [],
): Promise<never> {
  await clearChunks(store, uploadId);
  await db.update(contentUpload).set({ status: "failed" }).where(eq(contentUpload.id, uploadId));
  throw new ContentError(
    errors.length === 1
      ? `The file was refused: ${errors[0]}`
      : `The file was refused: ${errors.length} problems. Fix them and upload again.`,
    { errors, warnings },
  );
}

export async function finishUpload(
  db: Db,
  actor: Actor,
  uploadId: string,
  opts: { changeNote?: string | null } = {},
  now = new Date(),
): Promise<FinishResult> {
  assertManage(actor);
  const u = await openUpload(db, uploadId, now);
  const store = await fileStore();
  const keys = new Set(await store.list(`uploads/${u.id}/`));
  const missing = [...Array(u.chunkCount).keys()].filter((i) => !keys.has(chunkKey(u.id, i)));
  if (missing.length) {
    throw new ContentError(
      `Pieces missing: ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? "…" : ""}. Send them, then finish again.`,
    );
  }
  const parts = await Promise.all(
    [...Array(u.chunkCount).keys()].map((i) => store.get(chunkKey(u.id, i))),
  );
  const total = parts.reduce((n, p) => n + (p?.length ?? 0), 0);
  if (total !== u.totalBytes) {
    await refuse(db, store, u.id, [
      `The pieces add up to ${total} bytes, but the upload said ${u.totalBytes}.`,
    ]);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    bytes.set(p!, at);
    at += p!.length;
  }

  const asset = await findAsset(db, u.assetId);
  if (!asset) throw new ContentError("That asset no longer exists.");
  const changeNote = opts.changeNote?.trim() || u.changeNote;
  const via = currentAuditOrigin().source;

  // A PPTX joins the current version of a deck.
  if (u.kind === "pptx") {
    if (!isPptx(bytes)) {
      await refuse(db, store, u.id, ["This isn't a PowerPoint (.pptx) file."]);
    }
    const version = asset.currentVersion!;
    const key = `${versionDir(asset.code, version)}/deck.pptx`;
    await store.put(key, bytes);
    await db.transaction(async (tx) => {
      const [v] = await tx
        .select()
        .from(contentAssetVersion)
        .where(
          and(eq(contentAssetVersion.assetId, asset.id), eq(contentAssetVersion.version, version)),
        );
      await tx
        .update(contentAssetVersion)
        .set({ pptxPath: key, updatedAt: now })
        .where(eq(contentAssetVersion.id, v.id));
      await tx
        .update(contentAsset)
        .set({ updatedBy: actor.id, updatedVia: via, updatedAt: now })
        .where(eq(contentAsset.id, asset.id));
      await tx.update(contentUpload).set({ status: "finished" }).where(eq(contentUpload.id, u.id));
      await writeAudit(tx, {
        userId: actor.id,
        entityType: "Content version",
        recordId: v.id,
        recordName: `${asset.code} v${version}`,
        action: "Updated",
        before: { pptx: v.pptxPath ? "uploaded" : null },
        after: { pptx: `${u.fileName} (${bytes.length} bytes)` },
      });
    });
    await clearChunks(store, u.id);
    return {
      assetCode: asset.code,
      version,
      kind: "pptx",
      stepCount: null,
      pageCount: null,
      warnings: [],
      madeReady: false,
    };
  }

  const [{ last }] = await db
    .select({ last: max(contentAssetVersion.version) })
    .from(contentAssetVersion)
    .where(eq(contentAssetVersion.assetId, asset.id));
  const version = (last ?? 0) + 1;
  const dir = versionDir(asset.code, version);
  const values: Partial<typeof contentAssetVersion.$inferInsert> = {};
  let warnings: string[] = [];

  if (u.kind === "pdf") {
    if (!isPdf(bytes)) await refuse(db, store, u.id, ["This isn't a PDF file."]);
    values.pdfPath = `${dir}/deck.pdf`;
    values.pageCount = pdfPageCount(bytes);
    await store.put(values.pdfPath, bytes);
  } else {
    const pkg = unpackPackage(bytes);
    if (pkg.errors.length) await refuse(db, store, u.id, pkg.errors);
    const check = checkManifest(new TextDecoder().decode(pkg.files.get("manifest.json")!), {
      assetCode: asset.code,
      files: new Set(pkg.files.keys()),
      version,
    });
    if (check.errors.length) await refuse(db, store, u.id, check.errors, check.warnings);
    warnings = check.warnings;
    const m = check.manifest!;
    // Stored a few at a time, so a big package doesn't open hundreds of requests at once.
    const entries = [...pkg.files.entries()];
    for (let i = 0; i < entries.length; i += 8) {
      await Promise.all(
        entries.slice(i, i + 8).map(([path, data]) => store.put(`${dir}/package/${path}`, data)),
      );
    }
    values.packagePath = `${dir}/package.zip`;
    await store.put(values.packagePath, bytes);
    values.manifest = m as unknown as Record<string, unknown>;
    values.stepCount = m.steps.length;
    values.files = [...pkg.files.keys()].sort();
    const thumb = ["thumbnail.png", "thumbnail.jpg", "thumbnail.jpeg"].find((t) =>
      pkg.files.has(t),
    );
    values.thumbnailPath = thumb ? `${dir}/package/${thumb}` : null;
    if (!thumb) warnings.push("No thumbnail.png: the library shows a placeholder.");
  }

  const madeReady = asset.status === "draft";
  await db.transaction(async (tx) => {
    const [{ again }] = await tx
      .select({ again: max(contentAssetVersion.version) })
      .from(contentAssetVersion)
      .where(eq(contentAssetVersion.assetId, asset.id));
    if ((again ?? 0) !== version - 1) {
      throw new ContentError("Another upload of this asset finished first. Upload again.");
    }
    const [v] = await tx
      .insert(contentAssetVersion)
      .values({
        ...values,
        assetId: asset.id,
        version,
        changeNote: changeNote ?? `Version ${version}`,
        sizeBytes: bytes.length,
        warnings,
        createdBy: actor.id,
      })
      .returning();
    const minutes = (values.manifest as { estimated_minutes?: number } | undefined)
      ?.estimated_minutes;
    await tx
      .update(contentAsset)
      .set({
        currentVersion: version,
        ...(madeReady && { status: "ready" as const }),
        ...(asset.estimatedMinutes === null &&
          minutes !== undefined && { estimatedMinutes: Math.ceil(minutes) }),
        updatedBy: actor.id,
        updatedVia: via,
        updatedAt: now,
      })
      .where(eq(contentAsset.id, asset.id));
    await tx.update(contentUpload).set({ status: "finished" }).where(eq(contentUpload.id, u.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Content version",
      recordId: v.id,
      recordName: `${asset.code} v${version}`,
      action: "Created",
      after: {
        version,
        changeNote: v.changeNote,
        file: u.fileName,
        sizeBytes: bytes.length,
        stepCount: v.stepCount,
        pageCount: v.pageCount,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Content asset",
      recordId: asset.id,
      recordName: `${asset.code} ${asset.title}`,
      action: "Updated",
      before: { currentVersion: asset.currentVersion, status: asset.status },
      after: { currentVersion: version, status: madeReady ? "ready" : asset.status },
    });
  });
  await clearChunks(store, u.id);
  return {
    assetCode: asset.code,
    version,
    kind: u.kind,
    stepCount: values.stepCount ?? null,
    pageCount: values.pageCount ?? null,
    warnings,
    madeReady,
  };
}

/** Uploads a whole file at once (scripts and tests): start, every piece, finish. */
export async function uploadWhole(
  db: Db,
  actor: Actor,
  input: Omit<StartUploadInput, "totalBytes"> & { bytes: Uint8Array },
) {
  const started = await startUpload(db, actor, { ...input, totalBytes: input.bytes.length });
  for (let i = 0; i < started.chunkCount; i++) {
    await putChunk(
      db,
      actor,
      started.uploadId,
      i,
      input.bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES),
    );
  }
  return finishUpload(db, actor, started.uploadId);
}
