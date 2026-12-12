// Settings → Content (F32, PRD §8.9): the privacy policy and booking links, the end screen's
// option lists, and the default form and mode. One row; everyone reads, Admins change it.
import { eq } from "drizzle-orm";
import { currentAuditOrigin, writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import { DEFAULT_FORM, formConfigOf } from "@/lib/content-form";
import { contentSettings, user } from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import { contentSettingsSchema, type ContentSettingsInput } from "@/lib/validation/content";
import { assertManage, ContentError } from "./errors";

const FIELDS = [
  "privacyPolicyUrl",
  "bookingUrl",
  "toolOptions",
  "featureOptions",
  "otherToolOptions",
  "defaultFormConfig",
  "defaultMode",
] as const;

export async function getContentSettings(db: DbOrTx, actor: Actor) {
  assertCan(actor, "content.view");
  const [row] = await db
    .select({ s: contentSettings, editor: user.name })
    .from(contentSettings)
    .leftJoin(user, eq(user.id, contentSettings.updatedBy))
    .where(eq(contentSettings.id, 1));
  if (!row) throw new Error("Content settings are missing. Run npm run db:migrate.");
  const { s, editor } = row;
  return {
    ...s,
    // Saved before v2.22.2 without the mobile field: it reads as optional (D-074).
    defaultFormConfig: formConfigOf(s.defaultFormConfig) ?? DEFAULT_FORM,
    updatedByLabel: editor ? (s.updatedVia === "mcp" ? `${editor} via Claude` : editor) : null,
  };
}

/**
 * Saves the fields given (the rest stay as they are). With `expectedUpdatedAt` (D-076), nothing
 * is saved when the settings changed since then: a conflict carrying the current settings.
 */
export async function updateContentSettings(
  db: Db,
  actor: Actor,
  input: Partial<ContentSettingsInput>,
  expectedUpdatedAt?: Date | null,
) {
  assertManage(actor);
  const current = await getContentSettings(db, actor);
  if (expectedUpdatedAt && current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
    throw new ContentError(
      `Settings → Content was changed (${current.updatedAt.toISOString()} by ${current.updatedByLabel ?? "someone"}) since you read it. Nothing was saved.`,
      { conflict: true, current },
    );
  }
  const pick = (r: Record<string, unknown>) =>
    Object.fromEntries(FIELDS.map((k) => [k, r[k]])) as ContentSettingsInput;
  const data = contentSettingsSchema.parse({ ...pick(current), ...input });
  const before = pick(current);
  if (JSON.stringify(before) === JSON.stringify(pick(data))) return current;
  await db.transaction(async (tx) => {
    await tx
      .update(contentSettings)
      .set({
        ...data,
        updatedBy: actor.id,
        updatedVia: currentAuditOrigin().source,
        updatedAt: new Date(),
      })
      .where(eq(contentSettings.id, 1));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Content settings",
      recordId: "1",
      recordName: "Settings → Content",
      action: "Updated",
      before,
      after: data,
    });
  });
  return getContentSettings(db, actor);
}
