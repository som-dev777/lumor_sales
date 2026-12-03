// A rep's new-outreach target for a day (D-068): how many people, and which persona and account
// filter to work on. Set through Claude (MCP set_outreach_target); My tasks reads it for that day
// instead of the Playbook default. Own target; Admins anyone's. Audited.
import { and, eq } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import { accountFilter, outreachTarget, persona, user } from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import { todayIst } from "@/lib/time";
import { LeadError } from "./leads/companies";

export type OutreachTargetInput = {
  userId: string;
  day: string;
  target: number;
  personaId: string | null;
  accountFilterId: string | null;
};

export async function setOutreachTarget(
  db: Db,
  actor: Actor,
  input: OutreachTargetInput,
  now = new Date(),
) {
  assertCan(actor, "outreach.target", { ownerId: input.userId });
  if (input.day < todayIst(now)) throw new LeadError("Pick today or a later day.");
  if (!Number.isInteger(input.target) || input.target < 0 || input.target > 500)
    throw new LeadError("The target is a whole number from 0 to 500.");
  return db.transaction(async (tx) => {
    const [rep] = await tx
      .select({ id: user.id, name: user.name, active: user.active })
      .from(user)
      .where(eq(user.id, input.userId));
    if (!rep || !rep.active) throw new LeadError("That user doesn't exist or isn't active.");
    if (input.personaId) {
      const [pe] = await tx
        .select({ status: persona.status })
        .from(persona)
        .where(eq(persona.id, input.personaId));
      if (!pe || pe.status !== "Active") throw new LeadError("That persona isn't active.");
    }
    if (input.accountFilterId) {
      const [af] = await tx
        .select({ status: accountFilter.status })
        .from(accountFilter)
        .where(eq(accountFilter.id, input.accountFilterId));
      if (!af || af.status !== "Active") throw new LeadError("That account filter isn't active.");
    }
    const [before] = await tx
      .select()
      .from(outreachTarget)
      .where(and(eq(outreachTarget.userId, input.userId), eq(outreachTarget.day, input.day)));
    const values = {
      target: input.target,
      personaId: input.personaId,
      accountFilterId: input.accountFilterId,
    };
    const [row] = before
      ? await tx
          .update(outreachTarget)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(outreachTarget.id, before.id))
          .returning()
      : await tx
          .insert(outreachTarget)
          .values({ ...values, userId: input.userId, day: input.day, createdBy: actor.id })
          .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Outreach target",
      recordId: row.id,
      recordName: `${rep.name} · ${input.day}`,
      action: before ? "Updated" : "Created",
      ...(before
        ? {
            before: {
              target: before.target,
              personaId: before.personaId,
              accountFilterId: before.accountFilterId,
            },
          }
        : {}),
      after: values,
    });
    return row;
  });
}

/** The rep's target for a day, with the persona's and filter's names, or null. */
export async function outreachTargetFor(db: DbOrTx, userId: string, day: string) {
  const [row] = await db
    .select({
      target: outreachTarget.target,
      persona: persona.name,
      filterCode: accountFilter.code,
      filterName: accountFilter.name,
    })
    .from(outreachTarget)
    .leftJoin(persona, eq(persona.id, outreachTarget.personaId))
    .leftJoin(accountFilter, eq(accountFilter.id, outreachTarget.accountFilterId))
    .where(and(eq(outreachTarget.userId, userId), eq(outreachTarget.day, day)));
  return row ?? null;
}
