// MCP tools for plans (F31): list the plans you can use, create one, put people on one.
import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { plan } from "@/lib/db/schema";
import { assertCan } from "@/lib/permissions";
import { planSchema } from "@/lib/validation/plans";
import { enrolPeople, liveEnrolment, switchPlan } from "../../plans/enrolment";
import { createPlan, loadPlan, stepsOf, usablePlans } from "../../plans/plans";
import { describeError, pageUrl, type McpCaller } from "../context";
import { findByClientRef, stampClientRef } from "../idempotency";
import type { applyPlanInput, createPlanInput } from "../schemas";

export async function listPlansTool(db: Db, caller: McpCaller) {
  const usable = await usablePlans(db, caller.actor);
  const plans = await Promise.all(
    usable.map(async (u) => {
      const [p] = await db.select().from(plan).where(eq(plan.id, u.id));
      const steps = await stepsOf(db, p.id, p.currentVersion);
      return {
        id: p.id,
        name: p.name,
        plan_type: p.planType,
        type: p.type,
        skip_weekends: p.skipWeekends,
        steps: steps.map((s) => ({
          order: s.stepOrder,
          channels: s.channels,
          wait_days: s.waitDays,
          template_purpose: s.templatePurpose,
          custom_purpose: s.customPurpose,
        })),
      };
    }),
  );
  return { plans };
}

export async function createPlanTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof createPlanInput>,
) {
  const already = await findByClientRef(db, "plan", caller.actor.id, input.client_ref);
  if (already) return { plan_id: already, duplicate: true };
  const type = input.type ?? "Personal";
  assertCan(caller.actor, "plan.create", { type });
  const data = planSchema.parse({
    name: input.name,
    planType: input.plan_type,
    personaId: input.persona_id ?? null,
    type,
    skipWeekends: input.skip_weekends ?? true,
    steps: input.steps.map((s) => ({
      channels: s.channels.map((c) => ({
        channel: c.channel,
        when: c.when ?? "always",
        label: c.label,
      })),
      waitDays: s.wait_days,
      templatePurpose: s.template_purpose ?? null,
      templateId: s.template_id ?? null,
      script: s.script ?? null,
      customPurpose: s.custom_purpose ?? null,
    })),
  });
  const { plan: row, warnings } = await createPlan(db, caller.actor, data);
  const planId = await stampClientRef(db, "plan", row.id, caller.actor.id, input.client_ref);
  return {
    plan_id: planId,
    created: true,
    warnings: warnings.map((w) => w.message),
    link: pageUrl(`/plans/${planId}`),
  };
}

export async function applyPlanTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof applyPlanInput>,
  now = new Date(),
) {
  const pl = await loadPlan(db, input.plan_id);
  assertCan(caller.actor, "plan.use", pl);
  const fresh: string[] = [];
  const enrolled: string[] = [];
  const switched: string[] = [];
  const skipped: { person_id?: string; name?: string; reason: string }[] = [];
  for (const personId of [...new Set(input.person_ids)]) {
    const live = await liveEnrolment(db, personId);
    if (!live) {
      fresh.push(personId);
      continue;
    }
    if (live.planId === input.plan_id) {
      skipped.push({ person_id: personId, reason: "already on this plan" });
      continue;
    }
    try {
      await switchPlan(db, caller.actor, personId, input.plan_id, now);
      switched.push(personId);
    } catch (e) {
      skipped.push({ person_id: personId, reason: describeError(e).message });
    }
  }
  if (fresh.length) {
    const r = await enrolPeople(db, caller.actor, fresh, input.plan_id, now);
    enrolled.push(...r.enrolled);
    skipped.push(...r.skipped.map((s) => ({ name: s.name, reason: s.reason })));
  }
  return {
    plan_id: pl.id,
    plan: pl.name,
    enrolled_names: enrolled,
    switched_person_ids: switched,
    skipped,
  };
}
