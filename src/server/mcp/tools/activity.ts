// MCP tools for the conversation (F31): log anything that happened, save Claude's draft options,
// mark a draft as sent. Logging goes through the conversation thread and the plan exactly as the
// app's buttons do: cadence rules, Do not contact, Nurture, stages, follow-ups, My tasks.
import { and, desc, eq, notInArray } from "drizzle-orm";
import type { z } from "zod";
import type { Db, DbOrTx } from "@/lib/db/client";
import { activity, deskEntry } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions";
import { todayIst, toIstDate } from "@/lib/time";
import { markDeskSent, saveDeskDraft } from "../../ai/desk";
import { addEntryTx } from "../../conversation";
import type { QuickLog } from "../../leads/quicklog";
import {
  checkCadence,
  currentStepAction,
  GuardrailWarning,
  logWithPlanTx,
  planState,
} from "../../plans/enrolment";
import { writeAudit } from "@/lib/audit";
import type { TouchKind } from "../../plans/guardrails";
import { cadenceRefusal, McpUserError, pageUrl, type McpCaller } from "../context";
import { findByClientRef, stampClientRef } from "../idempotency";
import type { logActivityInput, markDraftSentInput, saveDraftInput } from "../schemas";

type LogInput = z.infer<typeof logActivityInput>;

const TOUCH_OF: Partial<Record<LogInput["kind"], TouchKind>> = {
  request_sent: "request",
  sent: "message",
  call: "call",
};

/** The quick-log for the kinds that aren't thread messages. */
function quickLogFor(i: LogInput): QuickLog {
  switch (i.kind) {
    case "accepted":
      return { action: "accepted" };
    case "call":
      return { action: "callLogged", outcome: i.call_outcome ?? "Connected" };
    case "meeting_booked":
      if (!i.meeting_date) throw new McpUserError("meeting_date is required for meeting_booked.");
      return { action: "meetingBooked", meetingDate: i.meeting_date };
    case "meeting_held":
      return { action: "meetingHeld" };
    case "proposal_sent":
      return { action: "proposalSent" };
    case "converted":
      return { action: "markConverted" };
    case "lost":
      if (!i.lost_reason) throw new McpUserError("lost_reason is required for lost.");
      return { action: "markLost", lostReason: i.lost_reason };
    default:
      throw new McpUserError(`Unknown kind ${i.kind}.`);
  }
}

/** The quick-log a log_activity kind stands for, when it could be a plan step. */
function stepActionOf(i: LogInput): "requestSent" | "messageSent" | "callLogged" | null {
  if (i.kind === "request_sent") return "requestSent";
  if (i.kind === "call" || (i.kind === "sent" && i.channel === "Call")) return "callLogged";
  if (i.kind === "sent" && i.channel !== "In person") return "messageSent";
  return null;
}

/**
 * Logged as their plan step (D-068), like the app's "Yes, this is step N": the kind is the
 * current step of an active plan, it happened today, and Claude didn't say otherwise.
 */
async function isPlanStep(tx: DbOrTx, i: LogInput, history: boolean, now: Date) {
  if (i.as_plan_step === false || history) return false;
  const action = stepActionOf(i);
  if (!action) return false;
  return currentStepAction(await planState(tx, i.person_id, todayIst(now))) === action;
}

/** The touch a plan step just logged (logging as a step returns no row). */
async function latestTouch(tx: DbOrTx, personId: string) {
  const [row] = await tx
    .select()
    .from(activity)
    .where(
      and(
        eq(activity.personId, personId),
        notInArray(activity.type, ["Plan change", "Stage change"]),
      ),
    )
    .orderBy(desc(activity.createdAt))
    .limit(1);
  return row ?? null;
}

async function logOne(tx: DbOrTx, actor: Actor, i: LogInput, at: Date, now: Date) {
  const text = i.text?.trim() ?? "";
  const channel = i.channel ?? "LinkedIn";
  const history = toIstDate(at) < todayIst(now);
  const asStep = await isPlanStep(tx, i, history, now);
  const row = await logEntry(tx, actor, i, at, now, { text, channel, history, asStep });
  return { row: row ?? (asStep ? await latestTouch(tx, i.person_id) : null), asStep };
}

async function logEntry(
  tx: DbOrTx,
  actor: Actor,
  i: LogInput,
  at: Date,
  now: Date,
  {
    text,
    channel,
    history,
    asStep,
  }: {
    text: string;
    channel: NonNullable<LogInput["channel"]>;
    history: boolean;
    asStep: boolean;
  },
) {
  const entry = (from: "request" | "me" | "them" | "note") =>
    addEntryTx(
      tx,
      actor,
      i.person_id,
      {
        from,
        channel: from === "request" ? "LinkedIn" : channel,
        at,
        text,
        replyType: i.reply_type ?? null,
        followUpDate: i.follow_up_date ?? null,
      },
      { now, override: i.override, history, asStep },
    );
  switch (i.kind) {
    case "request_sent":
      return entry("request");
    case "sent":
      if (!text) throw new McpUserError("text is required: the message as sent.");
      if (channel === "Call") throw new McpUserError('Use kind "call" for calls.');
      return entry("me");
    case "reply":
      if (!text) throw new McpUserError("text is required: their reply, word for word.");
      return entry("them");
    case "note":
      if (!text) throw new McpUserError("text is required for a note.");
      return entry("note");
    default: {
      const done = await logWithPlanTx(tx, actor, i.person_id, quickLogFor(i), {
        note: text || null,
        now: at,
        override: i.override,
        history,
        asStep,
      });
      return done.activity;
    }
  }
}

export async function logActivityTool(
  db: Db,
  caller: McpCaller,
  input: LogInput,
  now = new Date(),
) {
  const already = await findByClientRef(db, "activity", caller.actor.id, input.client_ref);
  if (already) return { activity_id: already, duplicate: true };

  const at = input.occurred_at ? new Date(input.occurred_at) : now;
  if (at.getTime() > now.getTime() + 60_000)
    throw new McpUserError("occurred_at can't be in the future.");
  let row: typeof activity.$inferSelect | null;
  let asPlanStep = false;
  try {
    row = await db.transaction(async (tx) => {
      const { row: r, asStep: step } = await logOne(tx, caller.actor, input, at, now);
      asPlanStep = step;
      if (r && (input.subject || input.client_ref)) {
        await tx
          .update(activity)
          .set({
            ...(input.subject ? { subject: input.subject.trim() } : {}),
            ...(input.client_ref ? { clientRef: input.client_ref } : {}),
          })
          .where(eq(activity.id, r.id));
      }
      return r ?? null;
    });
  } catch (e) {
    const kind = TOUCH_OF[input.kind];
    if (e instanceof GuardrailWarning && kind) {
      throw await cadenceRefusal(db, input.person_id, e, kind, now);
    }
    // A concurrent retry with the same client_ref got there first.
    const again = await findByClientRef(db, "activity", caller.actor.id, input.client_ref);
    if (again) return { activity_id: again, duplicate: true };
    throw e;
  }
  return {
    activity_id: row?.id ?? null,
    type: row?.type ?? null,
    occurred_at: row?.occurredAt.toISOString() ?? at.toISOString(),
    overridden: Boolean(input.override),
    ...(asPlanStep ? { plan_step: await stepNow(db, input.person_id, now) } : {}),
    link: pageUrl(`/people/${input.person_id}`),
  };
}

/** Where their plan is after a touch logged as its step. */
async function stepNow(db: Db, personId: string, now: Date) {
  const s = await planState(db, personId, todayIst(now));
  return s
    ? {
        done: s.enrolment.currentStep - 1,
        now_on: s.enrolment.currentStep,
        steps: s.steps.length,
        next_due: s.enrolment.nextDueDate,
        waiting_for_acceptance: s.enrolment.waitingForAcceptance,
      }
    : null;
}

export async function saveDraftTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof saveDraftInput>,
) {
  const already = await findByClientRef(db, "deskEntry", caller.actor.id, input.client_ref);
  if (already) return { draft_id: already, duplicate: true };
  const row = await saveDeskDraft(db, caller.actor, input.person_id, {
    channel: input.channel,
    task: input.task,
    options: input.options.map((o) => ({ label: o.label, subject: o.subject ?? "", text: o.text })),
    tip: input.tip ?? null,
  });
  const draftId = await stampClientRef(db, "deskEntry", row.id, caller.actor.id, input.client_ref);
  return {
    draft_id: draftId,
    options: row.options?.length ?? 0,
    warning: row.warning,
    link: pageUrl(`/people/${input.person_id}`),
  };
}

export async function markDraftSentTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof markDraftSentInput>,
  now = new Date(),
) {
  const already = await findByClientRef(db, "activity", caller.actor.id, input.client_ref);
  if (already) return { activity_id: already, duplicate: true };
  const [draft] = await db.select().from(deskEntry).where(eq(deskEntry.id, input.draft_id));
  if (!draft || draft.personId !== input.person_id || draft.kind !== "draft") {
    throw new McpUserError("That draft doesn't exist for this person.");
  }
  const option = draft.options?.[input.option_index];
  if (!option) throw new McpUserError("That option doesn't exist.");
  const kind: TouchKind =
    draft.channel === "Call"
      ? "call"
      : draft.channel === "LinkedIn connection note"
        ? "request"
        : "message";
  let overridden: number[] = [];
  try {
    // Messages sent through Claude follow the cadence rules like log_activity (F31).
    overridden = await checkCadence(
      db,
      input.person_id,
      { kind, withNote: true, connected: true },
      now,
      Boolean(input.override),
    );
    await markDeskSent(
      db,
      caller.actor,
      input.person_id,
      {
        source: "desk",
        draftId: draft.id,
        optionIndex: input.option_index,
        text: input.text ?? option.text,
        subject: input.subject ?? (option.subject || null),
        override: input.override,
        replyBy: input.reply_by ?? null,
      },
      now,
    );
  } catch (e) {
    if (e instanceof GuardrailWarning)
      throw await cadenceRefusal(db, input.person_id, e, kind, now);
    throw e;
  }
  const [logged] = await db
    .select({ id: activity.id, type: activity.type })
    .from(activity)
    .where(and(eq(activity.fromDraftId, draft.id), eq(activity.optionIndex, input.option_index)))
    .orderBy(desc(activity.createdAt))
    .limit(1);
  const activityId = logged
    ? await stampClientRef(db, "activity", logged.id, caller.actor.id, input.client_ref)
    : null;
  if (logged && overridden.length) {
    await db.transaction((tx) =>
      writeAudit(tx, {
        userId: caller.actor.id,
        entityType: "Activity",
        recordId: logged.id,
        recordName: `${logged.type} (cadence override)`,
        action: "Created",
        after: { type: logged.type, guardrailOverride: overridden.join(", ") },
      }),
    );
  }
  return {
    activity_id: activityId,
    type: logged?.type ?? null,
    overridden: Boolean(input.override),
    link: pageUrl(`/people/${input.person_id}`),
  };
}
