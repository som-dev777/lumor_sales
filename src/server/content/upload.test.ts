// Uploads in pieces (F32, D-069): DEMO-000 end to end, pieces in any order, the limits, PDF and
// PPTX decks, a broken package's errors, and the audit.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demo000BrokenFiles, demo000Files, samplePdf } from "../../../scripts/content-fixture";
import { auditLog, contentUpload } from "@/lib/db/schema";
import { createTestDb, insertTestUser } from "@/lib/db/test-db";
import { PermissionError, type Actor } from "@/lib/permissions";
import { folderStore, setFileStore, type FileStore } from "@/lib/storage";
import { CHUNK_BYTES, MAX_UPLOAD_BYTES } from "@/lib/validation/content";
import { createAsset, getAsset, retireAsset, updateAsset } from "./assets";
import { ContentError } from "./errors";
import { finishUpload, putChunk, startUpload, uploadWhole, UPLOAD_TTL_MS } from "./upload";

let t: Awaited<ReturnType<typeof createTestDb>>;
let dir: string;
let store: FileStore;
let admin: Actor;
let rep: Actor;
beforeEach(async () => {
  t = await createTestDb();
  dir = mkdtempSync(join(tmpdir(), "lumor-blobs-"));
  store = folderStore(dir);
  setFileStore(store);
  admin = {
    id: (await insertTestUser(t.db, { name: "Somnath", role: "Admin" })).id,
    role: "Admin",
    active: true,
  };
  rep = { id: (await insertTestUser(t.db, { name: "Asha" })).id, role: "User", active: true };
});
afterEach(() => {
  setFileStore(null);
  rmSync(dir, { recursive: true, force: true });
  t.cleanup();
});

const demo000 = () =>
  createAsset(t.db, admin, {
    type: "demo",
    code: "DEMO-000",
    title: "Test demo",
    scope: "standard",
  });

describe("uploads", () => {
  it("DEMO-000 uploads: version 1, Ready, steps, thumbnail and files stored, audited", async () => {
    const a = await demo000();
    const r = await uploadWhole(t.db, admin, {
      asset: "DEMO-000",
      kind: "package",
      fileName: "DEMO-000_v1.zip",
      changeNote: "First version",
      bytes: zipSync(demo000Files()),
    });
    expect(r).toMatchObject({ assetCode: "DEMO-000", version: 1, stepCount: 5, madeReady: true });
    expect(r.warnings).toEqual([]);
    const got = await getAsset(t.db, admin, "DEMO-000");
    expect(got?.asset).toMatchObject({
      status: "ready",
      currentVersion: 1,
      stepCount: 5,
      estimatedMinutes: 2,
      thumbnailPath: "content/DEMO-000/v1/package/thumbnail.png",
    });
    expect(got?.outline.map((c) => c.steps.length)).toEqual([3, 2]);
    expect(got?.versions[0]).toMatchObject({
      version: 1,
      changeNote: "First version",
      uploadedBy: "Somnath",
    });
    expect(await store.get("content/DEMO-000/v1/package/screens/s01.html")).not.toBeNull();
    expect(await store.get("content/DEMO-000/v1/package.zip")).not.toBeNull();
    // The pieces are cleared once finished.
    expect(await store.list("uploads/")).toEqual([]);
    const audit = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "Content version"));
    expect(audit[0]).toMatchObject({ action: "Created", recordName: "DEMO-000 v1" });

    // A second upload is version 2; the status stays as it is.
    const v2 = await uploadWhole(t.db, admin, {
      asset: a.id,
      kind: "package",
      fileName: "DEMO-000_v2.zip",
      changeNote: "Fixes UR-001",
      bytes: zipSync(demo000Files()),
    });
    expect(v2).toMatchObject({ version: 2, madeReady: false });
    expect(v2.warnings).toEqual(["The manifest says version 1; Sales Hub saves it as version 2."]);
  });

  it("pieces arrive in any order, can be sent again, and are checked before finish", async () => {
    await demo000();
    // A file of 2½ pieces: zip with a big (stored) padding file.
    const files = demo000Files();
    files["screens/assets/pad.png"] = new Uint8Array(CHUNK_BYTES * 2 + 1000).fill(7);
    const bytes = zipSync(files, { level: 0 });
    const s = await startUpload(t.db, admin, {
      asset: "DEMO-000",
      kind: "package",
      fileName: "big.zip",
      totalBytes: bytes.length,
      changeNote: "Big",
    });
    expect(s.chunkCount).toBe(3);
    const piece = (i: number) => bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    await putChunk(t.db, admin, s.uploadId, 2, piece(2));
    await expect(finishUpload(t.db, admin, s.uploadId)).rejects.toThrow("Pieces missing: 0, 1.");
    await putChunk(t.db, admin, s.uploadId, 0, piece(0));
    await putChunk(t.db, admin, s.uploadId, 0, piece(0));
    const last = await putChunk(t.db, admin, s.uploadId, 1, piece(1));
    expect(last).toMatchObject({ received: 3, chunkCount: 3 });
    await expect(putChunk(t.db, admin, s.uploadId, 3, piece(0))).rejects.toThrow("out of range");
    await expect(
      putChunk(t.db, admin, s.uploadId, 0, new Uint8Array(CHUNK_BYTES + 1)),
    ).rejects.toThrow("A piece is 2 MB at most.");
    const r = await finishUpload(t.db, admin, s.uploadId);
    expect(r.version).toBe(1);
    await expect(putChunk(t.db, admin, s.uploadId, 0, piece(0))).rejects.toThrow(
      "already finished",
    );
  });

  it("start checks the asset, type, name, size and change note", async () => {
    await demo000();
    const deck = await createAsset(t.db, admin, { type: "deck", title: "Deck", scope: "standard" });
    const start = (o: Partial<Parameters<typeof startUpload>[2]>) =>
      startUpload(t.db, admin, {
        asset: "DEMO-000",
        kind: "package",
        fileName: "a.zip",
        totalBytes: 100,
        changeNote: "x",
        ...o,
      });
    await expect(start({ asset: "DEMO-404" })).rejects.toThrow("DEMO-404 doesn't exist");
    await expect(start({ kind: "pdf", fileName: "a.pdf" })).rejects.toThrow("takes a zip package");
    await expect(start({ asset: deck.code })).rejects.toThrow("A deck takes a PDF");
    await expect(start({ asset: deck.code, kind: "pptx", fileName: "a.pptx" })).rejects.toThrow(
      "Upload the deck's PDF first",
    );
    await expect(start({ fileName: "a.rar" })).rejects.toThrow("Choose a .zip file.");
    await expect(start({ totalBytes: MAX_UPLOAD_BYTES + 1 })).rejects.toThrow("30 MB at most");
    await expect(start({ totalBytes: 0 })).rejects.toThrow("The file is empty.");
    await expect(start({ changeNote: " " })).rejects.toThrow("Add a change note");
    await expect(
      startUpload(t.db, rep, {
        asset: "DEMO-000",
        kind: "package",
        fileName: "a.zip",
        totalBytes: 1,
      }),
    ).rejects.toThrow(PermissionError);
    await retireAsset(t.db, admin, "DEMO-000");
    await expect(start({})).rejects.toThrow("is retired");
  });

  it("a broken package is refused with every error, nothing saved, the upload closed", async () => {
    await demo000();
    const err = await uploadWhole(t.db, admin, {
      asset: "DEMO-000",
      kind: "package",
      fileName: "broken.zip",
      changeNote: "Broken",
      bytes: zipSync(demo000BrokenFiles()),
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).message).toBe(
      "The file was refused: 4 problems. Fix them and upload again.",
    );
    expect((err as ContentError).details.errors).toHaveLength(4);
    const got = await getAsset(t.db, admin, "DEMO-000");
    expect(got?.asset).toMatchObject({ status: "draft", currentVersion: null });
    expect(got?.versions).toEqual([]);
    expect((await t.db.select().from(contentUpload))[0].status).toBe("failed");
    expect(await store.list("uploads/")).toEqual([]);
    // A file that isn't a zip at all.
    await expect(
      uploadWhole(t.db, admin, {
        asset: "DEMO-000",
        kind: "package",
        fileName: "fake.zip",
        changeNote: "x",
        bytes: strToU8("not a zip"),
      }),
    ).rejects.toThrow("The file was refused: This isn't a zip file.");
  });

  it("a deck takes a PDF (new version, pages counted) and a PPTX (joins that version)", async () => {
    const deck = await createAsset(t.db, admin, { type: "deck", title: "Deck", scope: "standard" });
    const pdf = await uploadWhole(t.db, admin, {
      asset: deck.code,
      kind: "pdf",
      fileName: "sample-deck.pdf",
      changeNote: "First",
      bytes: samplePdf(2),
    });
    expect(pdf).toMatchObject({ version: 1, pageCount: 2, madeReady: true });
    await expect(
      uploadWhole(t.db, admin, {
        asset: deck.code,
        kind: "pdf",
        fileName: "fake.pdf",
        changeNote: "x",
        bytes: strToU8("hello"),
      }),
    ).rejects.toThrow("This isn't a PDF file.");
    const pptx = await uploadWhole(t.db, admin, {
      asset: deck.code,
      kind: "pptx",
      fileName: "deck.pptx",
      bytes: zipSync({ "ppt/presentation.xml": strToU8("<p/>") }),
    });
    expect(pptx).toMatchObject({ version: 1, kind: "pptx" });
    const got = await getAsset(t.db, admin, deck.code);
    expect(got?.current).toMatchObject({
      pdfPath: "content/DECK-001/v1/deck.pdf",
      pptxPath: "content/DECK-001/v1/deck.pptx",
      pageCount: 2,
    });
    // Now the PPTX can be the download.
    expect((await updateAsset(t.db, admin, deck.code, { deckDownload: "pptx" })).deckDownload).toBe(
      "pptx",
    );
  });

  it("an upload expires after 24 hours", async () => {
    await demo000();
    const now = new Date();
    const s = await startUpload(
      t.db,
      admin,
      { asset: "DEMO-000", kind: "package", fileName: "a.zip", totalBytes: 10, changeNote: "x" },
      now,
    );
    const later = new Date(now.getTime() + UPLOAD_TTL_MS + 1000);
    await expect(putChunk(t.db, admin, s.uploadId, 0, strToU8("x"), later)).rejects.toThrow(
      "expired",
    );
    await expect(finishUpload(t.db, admin, "not-an-id")).rejects.toThrow("doesn't exist");
  });
});
