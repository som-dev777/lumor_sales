// Deleting a person (D-075): their content history stays, unlinked from them. Their share links
// are switched off; a link that was only for them keeps no target, so it is kept as an inactive
// "anyone" link (the database needs a person, a company or public). Runs inside the delete's
// transaction, which writes the audit entry.
import { eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db/client";
import {
  contentDemoLead,
  contentFormSubmission,
  contentMilestone,
  contentShareLink,
  contentViewer,
  contentViewSession,
} from "@/lib/db/schema";

export async function unlinkPersonContent(tx: DbOrTx, personId: string, now = new Date()) {
  const links = await tx
    .update(contentShareLink)
    .set({
      personId: null,
      isActive: false,
      deactivatedAt: sql`coalesce(${contentShareLink.deactivatedAt}, ${now.getTime()})`,
      isPublic: sql`${contentShareLink.isPublic} OR ${contentShareLink.companyId} IS NULL`,
    })
    .where(eq(contentShareLink.personId, personId))
    .returning({ id: contentShareLink.id });
  await tx
    .update(contentViewer)
    .set({ personId: null })
    .where(eq(contentViewer.personId, personId));
  await tx
    .update(contentViewSession)
    .set({ personId: null })
    .where(eq(contentViewSession.personId, personId));
  await tx
    .update(contentFormSubmission)
    .set({ personId: null })
    .where(eq(contentFormSubmission.personId, personId));
  await tx
    .update(contentMilestone)
    .set({ personId: null })
    .where(eq(contentMilestone.personId, personId));
  await tx
    .update(contentDemoLead)
    .set({ personId: null })
    .where(eq(contentDemoLead.personId, personId));
  await tx
    .update(contentDemoLead)
    .set({ possibleDuplicateId: null })
    .where(eq(contentDemoLead.possibleDuplicateId, personId));
  return { linksSwitchedOff: links.length };
}
