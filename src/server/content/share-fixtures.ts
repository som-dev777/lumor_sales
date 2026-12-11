// Test helpers for share links and tracking (F32 phase 3). Tests only.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "fflate";
import { demo000Files, samplePdf } from "../../../scripts/content-fixture";
import { company, person } from "@/lib/db/schema";
import type { Db } from "@/lib/db/client";
import type { Actor } from "@/lib/permissions";
import { folderStore, setFileStore } from "@/lib/storage";
import { createAsset, findAsset, updateAsset } from "./assets";
import { recordBatch, type BatchContext } from "./tracking";
import { uploadWhole } from "./upload";

export function useFolderStore() {
  const dir = mkdtempSync(join(tmpdir(), "lumor-share-"));
  setFileStore(folderStore(dir));
  return () => {
    setFileStore(null);
    rmSync(dir, { recursive: true, force: true });
  };
}

/** DEMO-000 (5 steps, Ready) and DECK-001 (a PDF), made by an Admin. */
export async function readyAssets(db: Db, admin: Actor) {
  await createAsset(db, admin, {
    type: "demo",
    code: "DEMO-000",
    title: "Test demo",
    scope: "standard",
  });
  await uploadWhole(db, admin, {
    asset: "DEMO-000",
    kind: "package",
    fileName: "DEMO-000_v1.zip",
    changeNote: "First version",
    bytes: zipSync(demo000Files()),
  });
  await createAsset(db, admin, {
    type: "deck",
    code: "DECK-001",
    title: "Lumor deck",
    scope: "standard",
  });
  await uploadWhole(db, admin, {
    asset: "DECK-001",
    kind: "pdf",
    fileName: "deck.pdf",
    changeNote: "First version",
    bytes: samplePdf(),
  });
  const demo = (await findAsset(db, "DEMO-000"))!;
  const deck = (await findAsset(db, "DECK-001"))!;
  // Uploads make drafts ready; make sure (the rule is "Ready only").
  if (demo.status !== "ready") await updateAsset(db, admin, "DEMO-000", { status: "ready" });
  if (deck.status !== "ready") await updateAsset(db, admin, "DECK-001", { status: "ready" });
  return { demo: (await findAsset(db, "DEMO-000"))!, deck: (await findAsset(db, "DECK-001"))! };
}

export async function somePeople(db: Db, ownerId: string) {
  const [acme] = await db.insert(company).values({ name: "Acme", ownerId }).returning();
  const [priya] = await db
    .insert(person)
    .values({ fullName: "Priya Raman", email: "priya@acme.com", companyId: acme.id, ownerId })
    .returning();
  const [ravi] = await db
    .insert(person)
    .values({ fullName: "Ravi Kumar", email: "ravi@acme.com", companyId: acme.id, ownerId })
    .returning();
  return { acme, priya, ravi };
}

export const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
let addressSeq = 0;

/** Sends tracking batches for one link as a signed-out Chrome (each from a new address). */
export function sendTo(db: Db, token: string) {
  return (
    viewer: string,
    events: { type: string; data?: Record<string, unknown> }[],
    over: Partial<BatchContext> = {},
  ) =>
    recordBatch(
      db,
      { token, viewer, events },
      {
        userAgent: CHROME_UA,
        address: `10.9.${Math.floor(++addressSeq / 250)}.${addressSeq % 250}`,
        signedIn: false,
        referrer: null,
        ...over,
      },
    );
}
