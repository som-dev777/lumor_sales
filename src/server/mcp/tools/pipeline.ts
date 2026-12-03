// MCP tools that move the pipeline (D-068): the plan's Done with a follow-up, put someone on a
// step, change a plan's step, drafts, and a day's outreach target. Each goes through the same
// server functions, permission checks and audit as the app.
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { assertCan } from "@/lib/permissions";
import { todayIst } from "@/lib/time";
import { planSchema } from "@/lib/validation/plans";
import { deleteDeskDraft, listDeskDrafts } from "../../ai/desk";
import { setOutreachTarget } from "../../outreach-target";
import {
  GuardrailWarning,
  liveEnrolment,
  planState,
  resolveStep,
  setPlanStep,
} from "../../plans/enrolment";
import { loadPlan, stepsOf, updatePlan } from "../../plans/plans";
import { cadenceRefusal, McpUserError, pageUrl, type McpCaller } from "../context";
import type {
  completePlanStepInput,
  deleteDraftInput,
  listDraftsInput,
  setOutreachTargetInput,
  setPlanStepInput,
  updatePlanInput,
} from "../schemas";

/** The person's plan after a change, as Claude sees it in get_person. */
async function planNow(db: Db, personId: string, now: Date) {
  const s = await planState(db, personId, todayIst(now));
  if (!s) return null;
  return {
    name: s.plan.name,
    status: s.enrolment.status,
    step: s.enrolment.currentStep,
    steps: s.steps.length,
    step_channel: s.step ? (s.taskName ?? s.channel) : null,
    next_due: s.enrolment.nextDueDate,
    waiting_for_acceptance: s.enrolment.waitingForAcceptance,
    check_in: s.enrolment.checkInNote,
  };
}

export async function completePlanStepTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof completePlanStepInput>,
  now = new Date(),
) {
  const live = await liveEnrolment(db, input.person_id);
  if (!live) throw new McpUserError("This person isn't on a plan. Use apply_plan first.");
  if (input.expected_step !== undefined && live.currentStep !== input.expected_step) {
    throw new McpUserError(
      `They're on step ${live.currentStep} now, not ${input.expected_step}: nothing was changed. Read get_person again.`,
      { current_step: live.currentStep },
    );
  }
  const before = await planState(db, input.person_id, todayIst(now));
  const kind =
    before?.channel === "LinkedIn connection request"
      ? ("request" as const)
      : before?.channel === "Call"
        ? ("call" as const)
        : ("message" as const);
  let r: Awaited<ReturnType<typeof resolveStep>>;
  try {
    r = await resolveStep(
      db,
      caller.actor,
      input.person_id,
      {
        outcome: input.outcome,
        followUpDate: input.follow_up_date ?? null,
        waitingForAcceptance: input.waiting_for_acceptance,
        text: input.text ?? null,
        callOutcome: input.call_outcome,
        note: input.note ?? null,
        override: input.override,
      },
      now,
    );
  } catch (e) {
    if (e instanceof GuardrailWarning) {
      throw await cadenceRefusal(db, input.person_id, e, kind, now);
    }
    throw e;
  }
  return {
    person_id: input.person_id,
    done: r.action,
    plan: await planNow(db, input.person_id, now),
    link: pageUrl(`/people/${input.person_id}`),
  };
}

export async function setPlanStepTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof setPlanStepInput>,
  now = new Date(),
) {
  if (!(await liveEnrolment(db, input.person_id)))
    throw new McpUserError("This person isn't on a plan. Use apply_plan first.");
  await setPlanStep(
    db,
    caller.actor,
    input.person_id,
    {
      step: input.step,
      dueDate: input.due_date ?? null,
      waitingForAcceptance: input.waiting_for_acceptance,
      note: input.note ?? null,
    },
    now,
  );
  return {
    person_id: input.person_id,
    plan: await planNow(db, input.person_id, now),
    link: pageUrl(`/people/${input.person_id}`),
  };
}

export async function updatePlanTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof updatePlanInput>,
) {
  const pl = await loadPlan(db, input.plan_id);
  assertCan(caller.actor, "plan.edit", pl);
  const steps = await stepsOf(db, pl.id, pl.currentVersion);
  const at = input.step - 1;
  if (!steps[at]) throw new McpUserError(`This plan has ${steps.length} steps.`);
  const changes = Object.keys(input).filter(
    (k) => !["plan_id", "step", "move_enrolled"].includes(k),
  );
  if (changes.length === 0) throw new McpUserError("Nothing to change: send at least one field.");
  const data = planSchema.parse({
    name: pl.name,
    planType: pl.planType,
    personaId: pl.personaId,
    type: pl.type,
    skipWeekends: pl.skipWeekends,
    moveEnrolled: input.move_enrolled ?? true,
    steps: steps.map((s, i) => {
      const base = {
        channels: s.channels,
        templatePurpose: s.templatePurpose,
        templateId: s.templateId,
        script: s.script,
        waitDays: s.waitDays,
        customPurpose: s.customPurpose,
      };
      if (i !== at) return base;
      return {
        ...base,
        ...(input.channels
          ? {
              channels: input.channels.map((c) => ({
                channel: c.channel,
                when: c.when ?? "always",
                label: c.label,
              })),
            }
          : {}),
        ...(input.script !== undefined ? { script: input.script } : {}),
        ...(input.wait_days !== undefined ? { waitDays: input.wait_days } : {}),
        ...(input.template_purpose !== undefined
          ? { templatePurpose: input.template_purpose }
          : {}),
        ...(input.template_id !== undefined ? { templateId: input.template_id } : {}),
        ...(input.custom_purpose !== undefined ? { customPurpose: input.custom_purpose } : {}),
      };
    }),
  });
  const r = await updatePlan(db, caller.actor, pl.id, data);
  return {
    plan_id: pl.id,
    step: input.step,
    updated: changes,
    new_version: r.newVersion,
    version: r.plan.currentVersion,
    people_moved: r.moved,
    warnings: r.warnings.map((w) => w.message),
    link: pageUrl(`/plans/${pl.id}`),
  };
}

export async function listDraftsTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof listDraftsInput>,
) {
  const limit = input.limit ?? 10;
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  const r = await listDeskDrafts(db, caller.actor, input.person_id, { limit, offset });
  return {
    drafts: r.drafts.map(({ row, sent }) => ({
      draft_id: row.id,
      channel: row.channel,
      task: row.task,
      options: (row.options ?? []).map((o, i) => ({
        index: i,
        label: o.label,
        subject: o.subject || null,
        text: o.text,
      })),
      tip: row.tip,
      warning: row.warning,
      sent: sent.map((s) => ({ option_index: s.option, at: s.at.toISOString() })),
      created_at: row.createdAt.toISOString(),
    })),
    total: r.total,
    next_cursor: offset + r.drafts.length < r.total ? String(offset + r.drafts.length) : null,
  };
}

export async function deleteDraftTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof deleteDraftInput>,
) {
  await deleteDeskDraft(db, caller.actor, input.person_id, input.draft_id);
  return { draft_id: input.draft_id, deleted: true, link: pageUrl(`/people/${input.person_id}`) };
}

export async function setOutreachTargetTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof setOutreachTargetInput>,
  now = new Date(),
) {
  const day = input.date ?? todayIst(now);
  const row = await setOutreachTarget(
    db,
    caller.actor,
    {
      userId: input.user_id ?? caller.actor.id,
      day,
      target: input.target,
      personaId: input.persona_id ?? null,
      accountFilterId: input.account_filter_id ?? null,
    },
    now,
  );
  return {
    user_id: row.userId,
    date: row.day,
    target: row.target,
    persona_id: row.personaId,
    account_filter_id: row.accountFilterId,
    link: pageUrl("/"),
  };
}
