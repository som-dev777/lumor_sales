// Research and current tool on a person (F31, D-067): written by Claude through the MCP
// connector, shown on the person's page. Owner or Admin, audited with the previous research.
import { eq } from "drizzle-orm";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import type { Db } from "@/lib/db/client";
import { CURRENT_TOOLS, RESEARCH_CONFIDENCE } from "@/lib/db/enums";
import { person, type PersonResearch } from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import { loadPerson } from "./people";

const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters.`);
const url = z.string().trim().max(1000).url("That isn't a web address.");

/** The research JSON, checked before it is stored. */
export const researchSchema = z.object({
  tool: z
    .enum(CURRENT_TOOLS)
    .nullish()
    .transform((v) => v ?? null),
  confidence: z
    .enum(RESEARCH_CONFIDENCE)
    .nullish()
    .transform((v) => v ?? null),
  summary: text(4000)
    .nullish()
    .transform((v) => v || null),
  pain_points: z
    .array(
      z.object({ text: text(1000).min(1), source_url: url.nullish().transform((v) => v ?? null) }),
    )
    .max(20)
    .default([]),
  pillar: text(200)
    .nullish()
    .transform((v) => v || null),
  signals: z
    .array(z.object({ text: text(1000).min(1), url: url.nullish().transform((v) => v ?? null) }))
    .max(20)
    .default([]),
  opener: text(2000)
    .nullish()
    .transform((v) => v || null),
  researched_at: z.iso
    .datetime({ offset: true })
    .nullish()
    .transform((v) => v ?? null),
});

export type ResearchInput = z.input<typeof researchSchema>;

/**
 * Saves the person's research and/or current tool. `research` replaces the previous research
 * (kept in the audit log); the current tool defaults to the research's tool when not given.
 */
export async function savePersonResearch(
  db: Db,
  actor: Actor,
  personId: string,
  input: { research?: ResearchInput | null; currentTool?: (typeof CURRENT_TOOLS)[number] | null },
  now = new Date(),
) {
  const research: PersonResearch | null | undefined =
    input.research === undefined
      ? undefined
      : input.research === null
        ? null
        : (() => {
            const r = researchSchema.parse(input.research);
            return { ...r, researched_at: r.researched_at ?? now.toISOString() };
          })();
  const currentTool =
    input.currentTool !== undefined ? input.currentTool : (research?.tool ?? undefined);
  return db.transaction(async (tx) => {
    const before = await loadPerson(tx, personId);
    assertCan(actor, "lead.edit", before);
    const set: Partial<typeof person.$inferInsert> = {};
    if (research !== undefined) set.research = research;
    if (currentTool !== undefined) set.currentTool = currentTool;
    if (Object.keys(set).length === 0) return before;
    const [after] = await tx.update(person).set(set).where(eq(person.id, personId)).returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: personId,
      recordName: after.fullName,
      action: "Updated",
      before: { research: before.research, currentTool: before.currentTool },
      after: { research: after.research, currentTool: after.currentTool },
    });
    return after;
  });
}

/** Remembers the id a person had in the Outreach Desk artifact (one-time import). Audited. */
export async function linkExternalRef(db: Db, actor: Actor, personId: string, externalRef: string) {
  return db.transaction(async (tx) => {
    const before = await loadPerson(tx, personId);
    assertCan(actor, "lead.edit", before);
    if (before.externalRef === externalRef) return before;
    const [after] = await tx
      .update(person)
      .set({ externalRef })
      .where(eq(person.id, personId))
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: personId,
      recordName: after.fullName,
      action: "Updated",
      before: { externalRef: before.externalRef },
      after: { externalRef: after.externalRef },
    });
    return after;
  });
}
