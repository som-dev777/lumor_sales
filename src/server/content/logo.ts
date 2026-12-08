// The client logo for co-branded content (F32 phase 2, owner's decision 6, D-070): stored once on
// the company and used by all its client assets ("Lumor × logo" on the welcome screen). An Admin
// sets it from a client asset's page; the change is audited on the company.
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Db } from "@/lib/db/client";
import { company } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions";
import { fileStore } from "@/lib/storage";
import { findAsset } from "./assets";
import { assertManage, ContentError } from "./errors";

export const MAX_LOGO_BYTES = 1024 * 1024;

const starts = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

/** png, jpg or svg (by their first bytes, not the name), else null. */
export function logoKind(bytes: Uint8Array): "png" | "jpg" | "svg" | null {
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "jpg";
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).trimStart().toLowerCase();
  if ((head.startsWith("<svg") || head.startsWith("<?xml")) && head.includes("<svg")) return "svg";
  return null;
}

async function clientCompanyOf(db: Db, ref: string) {
  const asset = await findAsset(db, ref);
  if (!asset) throw new ContentError("That asset doesn't exist.");
  if (asset.scope !== "client" || !asset.companyId) {
    throw new ContentError("Only an asset made for a company has a client logo.");
  }
  const [co] = await db.select().from(company).where(eq(company.id, asset.companyId));
  if (!co) throw new ContentError("That company no longer exists.");
  return co;
}

/** Sets (bytes) or removes (null) the logo of the company a client asset is made for. */
export async function setCompanyLogo(
  db: Db,
  actor: Actor,
  assetRef: string,
  file: { name: string; bytes: Uint8Array } | null,
) {
  assertManage(actor);
  const co = await clientCompanyOf(db, assetRef);
  const store = await fileStore();
  let key: string | null = null;
  if (file) {
    if (file.bytes.length === 0) throw new ContentError("That file is empty.");
    if (file.bytes.length > MAX_LOGO_BYTES) {
      throw new ContentError("The logo is over 1 MB. Use a smaller PNG, JPG or SVG.");
    }
    const kind = logoKind(file.bytes);
    if (!kind) throw new ContentError("The logo must be a PNG, JPG or SVG file.");
    key = `logos/company/${co.id}/${randomBytes(6).toString("hex")}.${kind}`;
    await store.put(key, file.bytes);
  } else if (!co.logoPath) {
    return { companyName: co.name, logoPath: null };
  }
  await db.transaction(async (tx) => {
    await tx
      .update(company)
      .set({ logoPath: key, updatedAt: new Date() })
      .where(eq(company.id, co.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Company",
      recordId: co.id,
      recordName: co.name,
      action: "Updated",
      before: { clientLogo: co.logoPath ? "Set" : "None" },
      after: { clientLogo: key ? `Set (${file!.name.slice(0, 80)})` : "None" },
    });
  });
  if (co.logoPath) await store.delete(co.logoPath).catch(() => undefined);
  return { companyName: co.name, logoPath: key };
}
