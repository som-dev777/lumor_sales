// Plan enrolment (F17): enrol people, do steps, follow acceptance, pause on replies, resume,
// switch, stop, withdraw, finish and Nurture. Each change checks permissions (the lead's owner
// or an Admin, plus a plan they can use), the cadence guardrails, and writes its activity and
// audit entry in one transaction.
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { CallOutcome } from "@/lib/db/enums";
import {
  activity,
  company,
  person,
  plan,
  planEnrolment,
  planStep,
  template,
  user,
} from "@/lib/db/schema";
import { assertCan, can, type Actor } from "@/lib/permissions";
import { addDaysIst, toIstDate, todayIst } from "@/lib/time";
import { placeholdersIn } from "@/lib/validation/library";
import { LeadError } from "../leads/companies";
import { loadPerson } from "../leads/people";
import {
  getPlaybookSettings,
  OUTREACH_ACTIONS,
  quickLogTx,
  type MessageChannel,
  type QuickLog,
} from "../leads/quicklog";
import { checkTouch, type Finding, type HistoryItem, type TouchKind } from "./guardrails";
import { loadPlan, PlanError, stepsOf, type StepRow } from "./plans";
import {
  dueAfter,
  endsByFrom,
  extendBy,
  fitWeeklyLimit,
  isSenior,
  nextBusinessDay,
  resolveChannel,
  taskNameOf,
  rollOffWeekend,
  daysBetween,
  laterOf,
  planFinished,
} from "./schedule";
import { placeInPlan, type PastTouch, type Placement } from "./placement";
import { followUpMovesPlan } from "./sync";

type EnrolmentRow = typeof planEnrolment.$inferSelect;
type PersonRow = typeof person.$inferSelect;

/** Warnings the rep must confirm ("Log anyway?") before the touch is logged. */
export class GuardrailWarning extends Error {
  constructor(public findings: Finding[]) {
    super(findings.map((f) => f.message).join(" "));
    this.name = "GuardrailWarning";
  }
}

// --- Reading ---------------------------------------------------------------------------------

export async function liveEnrolment(tx: DbOrTx, personId: string) {
  const [row] = await tx
    .select()
    .from(planEnrolment)
    .where(
      and(
        eq(planEnrolment.personId, personId),
        inArray(planEnrolment.status, ["Active", "Paused"]),
      ),
    );
  return row ?? null;
}

/** The person's outreach history, as the guardrails read it. */
export async function touchHistory(tx: DbOrTx, personId: string): Promise<HistoryItem[]> {
  const rows = await tx
    .select({
      type: activity.type,
      at: activity.occurredAt,
      requestNote: activity.requestNote,
      outcome: activity.callOutcome,
    })
    .from(activity)
    .where(eq(activity.personId, personId))
    .orderBy(asc(activity.occurredAt));
  const out: HistoryItem[] = [];
  for (const r of rows) {
    const date = toIstDate(r.at);
    if (r.type === "Request sent") out.push({ date, kind: "request", withNote: r.requestNote });
    else if (r.type === "Message sent" || r.type === "InMail sent")
      out.push({ date, kind: "message" });
    else if (r.type === "Call")
      out.push({ date, kind: "call", connected: r.outcome === "Connected" });
    else if (r.type === "Reply received") out.push({ date, kind: "reply" });
    else if (r.type === "Request accepted") out.push({ date, kind: "accepted" });
  }
  return out;
}

/** Dates of touches since the last reply (for the weekly limit when scheduling). */
function touchDates(history: HistoryItem[]): string[] {
  const lastReply = history.map((h) => h.kind).lastIndexOf("reply");
  return history
    .slice(lastReply + 1)
    .filter(
      (h) =>
        (h.kind === "request" && h.withNote) ||
        h.kind === "message" ||
        (h.kind === "call" && h.connected),
    )
    .map((h) => h.date);
}

type TemplateRow = typeof template.$inferSelect;

/**
 * The best template for a step and person, from a list (D-034): a fixed template, or the active
 * ones for the step's purpose ranked by persona and level, Official first.
 */
export function pickTemplate(
  step: StepRow,
  p: Pick<PersonRow, "personaId" | "level">,
  rows: TemplateRow[],
): TemplateRow | null {
  if (step.templateId) return rows.find((t) => t.id === step.templateId) ?? null;
  if (!step.templatePurpose) return null;
  const score = (t: TemplateRow) =>
    (p.personaId && t.personaId === p.personaId ? 4 : t.personaId ? -2 : 0) +
    (p.level && t.level === p.level ? 2 : t.level === "Any" ? 1 : 0) +
    (t.type === "Official" ? 1 : 0);
  return (
    rows
      .filter((t) => t.purpose === step.templatePurpose && t.status === "Active")
      .sort((a, b) => score(b) - score(a))[0] ?? null
  );
}

/** The best active template for a step and person (D-034): persona and level, Official first. */
export async function templateFor(
  tx: DbOrTx,
  step: StepRow,
  p: Pick<PersonRow, "personaId" | "level">,
) {
  if (step.templateId) {
    const [t] = await tx.select().from(template).where(eq(template.id, step.templateId));
    return t ?? null;
  }
  if (!step.templatePurpose) return null;
  const rows = await tx
    .select()
    .from(template)
    .where(and(eq(template.purpose, step.templatePurpose), eq(template.status, "Active")));
  return pickTemplate(step, p, rows);
}

/** Fills the placeholders we know from the person ({Name}, {First name}, {Company}…). */
export function fillPlaceholders(
  body: string,
  values: {
    fullName: string;
    title: string | null;
    company: string | null;
    repName: string | null;
  },
): string {
  const first = values.fullName.split(/\s+/)[0];
  const map: Record<string, string | null> = {
    name: first,
    "first name": first,
    "full name": values.fullName,
    company: values.company,
    title: values.title,
    "my name": values.repName,
  };
  return body.replace(
    /\{([^{}\n]{1,40})\}/g,
    (whole, key: string) => map[key.trim().toLowerCase()] ?? whole,
  );
}

export type PlanState = NonNullable<ReturnType<typeof stateFrom>>;

/** A plan's state from rows already loaded (no database reads), for one person or many. */
function stateFrom(
  e: EnrolmentRow,
  p: PersonRow,
  pl: typeof plan.$inferSelect,
  steps: StepRow[],
  templates: TemplateRow[],
  names: { owner: string | null; company: string | null },
  today: string,
) {
  const step = steps[e.currentStep - 1] ?? null;
  const channel = step ? resolveChannel(step.channels, p) : null;
  // A Custom task's own name, shown instead of "Manual task" (D-043).
  const taskName = step ? taskNameOf(step.channels, p) : null;
  // All steps done waits out the last step's follow-up before it counts as finished (D-060).
  const finished = planFinished(e, steps.length, today);
  let message: string | null = null;
  let templateId: string | null = null;
  if (
    step &&
    channel &&
    channel !== "Call" &&
    channel !== "Manual task" &&
    channel !== "LinkedIn connection request"
  ) {
    const t = pickTemplate(step, p, templates);
    templateId = t?.id ?? null;
    message = t
      ? fillPlaceholders(t.body, {
          fullName: p.fullName,
          title: p.title,
          company: names.company,
          repName: names.owner,
        })
      : (step.script ?? "");
  }
  return {
    enrolment: e,
    plan: pl,
    steps,
    step,
    channel,
    taskName,
    message,
    templateId,
    finished,
    allDone: !step,
    overdue:
      !finished &&
      e.status === "Active" &&
      !e.waitingForAcceptance &&
      e.nextDueDate !== null &&
      e.nextDueDate < today,
    dueToday:
      !finished && e.status === "Active" && !e.waitingForAcceptance && e.nextDueDate === today,
    withdrawDue:
      e.status === "Active" &&
      e.waitingForAcceptance &&
      e.nextDueDate !== null &&
      e.nextDueDate <= today,
  };
}

/** Everything the person page and Today need about a person's plan. */
export async function planState(db: DbOrTx, personId: string, today: string) {
  const [p] = await db.select().from(person).where(eq(person.id, personId));
  if (!p) return null;
  return (await planStatesFor(db, [p], today)).get(personId) ?? null;
}

/**
 * The plan state of many people at once, in a fixed handful of reads however many there are
 * (My tasks, D-062): one read per kind of row instead of about seven per person, which on the
 * live database took minutes for a few hundred people.
 */
export async function planStatesFor(
  db: DbOrTx,
  people: PersonRow[],
  today: string,
): Promise<Map<string, PlanState>> {
  const out = new Map<string, PlanState>();
  const chunks = <T>(list: T[]) =>
    Array.from({ length: Math.ceil(list.length / 400) }, (_, i) =>
      list.slice(i * 400, i * 400 + 400),
    );
  const live: EnrolmentRow[] = [];
  for (const ids of chunks(people.map((p) => p.id))) {
    live.push(
      ...(await db
        .select()
        .from(planEnrolment)
        .where(
          and(
            inArray(planEnrolment.personId, ids),
            inArray(planEnrolment.status, ["Active", "Paused"]),
          ),
        )),
    );
  }
  if (live.length === 0) return out;
  const planIds = [...new Set(live.map((e) => e.planId))];
  const byPerson = new Map(people.map((p) => [p.id, p]));
  const ownerIds = [...new Set(live.map((e) => byPerson.get(e.personId)!.ownerId))];
  const companyIds = [
    ...new Set(
      live.map((e) => byPerson.get(e.personId)!.companyId).filter((c): c is string => c !== null),
    ),
  ];
  const [plans, allSteps, templates, owners] = await Promise.all([
    db.select().from(plan).where(inArray(plan.id, planIds)),
    db
      .select()
      .from(planStep)
      .where(inArray(planStep.planId, planIds))
      .orderBy(asc(planStep.stepOrder)),
    db.select().from(template),
    db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ownerIds)),
  ]);
  const companies: { id: string; name: string }[] = [];
  for (const ids of chunks(companyIds)) {
    companies.push(
      ...(await db
        .select({ id: company.id, name: company.name })
        .from(company)
        .where(inArray(company.id, ids))),
    );
  }
  const planById = new Map(plans.map((r) => [r.id, r]));
  const ownerName = new Map(owners.map((r) => [r.id, r.name]));
  const companyName = new Map(companies.map((r) => [r.id, r.name]));
  for (const e of live) {
    const p = byPerson.get(e.personId)!;
    const pl = planById.get(e.planId);
    if (!pl) continue;
    const steps = allSteps.filter((st) => st.planId === e.planId && st.version === e.version);
    out.set(
      p.id,
      stateFrom(
        e,
        p,
        pl,
        steps,
        templates,
        {
          owner: ownerName.get(p.ownerId) ?? null,
          company: p.companyId ? (companyName.get(p.companyId) ?? null) : null,
        },
        today,
      ),
    );
  }
  return out;
}

// --- Writing helpers -------------------------------------------------------------------------

async function updateEnrolment(
  tx: DbOrTx,
  actor: Actor,
  before: EnrolmentRow,
  values: Partial<typeof planEnrolment.$inferInsert>,
  personName: string,
  note?: string,
) {
  // A check-in reason lasts until the next change to the plan (D-068), unless it's set again.
  const [after] = await tx
    .update(planEnrolment)
    .set("checkInNote" in values ? values : { ...values, checkInNote: null })
    .where(eq(planEnrolment.id, before.id))
    .returning();
  const fields = (r: EnrolmentRow) => ({
    status: r.status,
    currentStep: r.currentStep,
    nextDueDate: r.nextDueDate,
    waitingForAcceptance: r.waitingForAcceptance,
    endsBy: r.endsBy,
    endReason: r.endReason,
    ...(r.checkInNote ? { checkInNote: r.checkInNote } : {}),
  });
  await writeAudit(tx, {
    userId: actor.id,
    entityType: "PlanEnrolment",
    recordId: before.id,
    recordName: personName,
    action: "Updated",
    before: fields(before),
    after: { ...fields(after), ...(note ? { note } : {}) },
  });
  await mirrorToPerson(tx, actor, before, after);
  return after;
}

/** The words for a plan's next date on the person ("Step 3 of 5: LinkedIn message"). */
export function planFollowUpLabel(
  e: Pick<EnrolmentRow, "currentStep" | "waitingForAcceptance">,
  steps: StepRow[],
  p: Pick<PersonRow, "phone" | "email">,
): string {
  if (e.waitingForAcceptance) return "Check acceptance";
  const step = steps[e.currentStep - 1];
  if (!step) return "Plan finished: choose Nurture or Lost";
  return `Step ${e.currentStep} of ${steps.length}: ${taskNameOf(step.channels, p) ?? resolveChannel(step.channels, p)}`;
}

/** A follow-up the plan wrote (so it's cleared when the plan ends). */
export function isPlanFollowUp(text: string | null): boolean {
  return (
    text !== null &&
    (/^Step \d+ of \d+: /.test(text) ||
      text === "Check acceptance" ||
      text === "Plan finished: choose Nurture or Lost")
  );
}

/**
 * One follow-up per person (D-061): an active plan's next date and step are written onto the
 * person, so My tasks, People, the person page and every follow-up box show the same date. When
 * the plan pauses or ends, the follow-up it wrote is cleared (one the rep wrote stays). Audited, in the caller's transaction.
 */
async function mirrorToPerson(
  tx: DbOrTx,
  actor: Actor,
  before: EnrolmentRow | null,
  after: EnrolmentRow,
) {
  const p = await loadPerson(tx, after.personId);
  let next: { nextAction: string | null; nextActionDate: string | null } | null = null;
  if (after.status === "Active" && after.nextDueDate) {
    const steps = await stepsOf(tx, after.planId, after.version);
    next = { nextAction: planFollowUpLabel(after, steps, p), nextActionDate: after.nextDueDate };
  } else if (
    after.status !== "Active" &&
    before?.status === "Active" &&
    isPlanFollowUp(p.nextAction)
  ) {
    // Paused, stopped or finished: the step it wrote isn't due any more.
    next = { nextAction: null, nextActionDate: null };
  }
  if (!next) return;
  if (next.nextAction === p.nextAction && next.nextActionDate === p.nextActionDate) return;
  await tx
    .update(person)
    .set({ ...next, nextActionSetAt: new Date(), followUpRemovedAt: null })
    .where(eq(person.id, p.id));
  await writeAudit(tx, {
    userId: actor.id,
    entityType: "Person",
    recordId: p.id,
    recordName: p.fullName,
    action: "Updated",
    before: { nextAction: p.nextAction, nextActionDate: p.nextActionDate },
    after: { ...next, reason: "set by their plan" },
  });
}

/**
 * Brings every active plan and its person's follow-up into line once (D-061, run on deploy by
 * `npm run sync:followups`). A follow-up the rep set after the plan last changed wins (the plan
 * moves to it, if it isn't in the past); otherwise the plan's date is written onto the person.
 * Safe to run again: people already in line are left alone. Returns how many changed.
 */
export async function syncPlanFollowUps(db: Db, now = new Date()) {
  const today = todayIst(now);
  const live = await db.select().from(planEnrolment).where(eq(planEnrolment.status, "Active"));
  let changed = 0;
  for (const e of live) {
    await db.transaction(async (tx) => {
      const p = await loadPerson(tx, e.personId);
      if (!e.nextDueDate || p.nextActionDate === e.nextDueDate) return;
      const actor: Actor = { id: p.ownerId, role: "User", active: true };
      const repLater =
        p.nextActionDate !== null &&
        p.nextActionDate >= today &&
        p.nextActionSetAt !== null &&
        p.nextActionSetAt.getTime() > e.updatedAt.getTime() &&
        !isPlanFollowUp(p.nextAction);
      if (repLater) {
        await followUpMovesPlan(tx, actor, p.id, p.nextActionDate);
      } else {
        await mirrorToPerson(tx, actor, null, e);
      }
      changed++;
    });
  }
  return changed;
}

async function logPlanEvent(
  tx: DbOrTx,
  actor: Actor,
  p: PersonRow,
  enrolmentId: string,
  content: string,
  now: Date,
) {
  await tx.insert(activity).values({
    personId: p.id,
    companyId: p.companyId,
    userId: actor.id,
    createdBy: actor.id,
    occurredAt: now,
    type: "Plan change",
    channel: "LinkedIn",
    content,
    planEnrolmentId: enrolmentId,
  });
}

/**
 * When the next step is due: `waitDays` (the done step's follow-up, D-060) after `from`, never
 * before `floor`, within the weekly touch limit.
 */
async function scheduleNext(
  tx: DbOrTx,
  personId: string,
  from: string,
  waitDays: number,
  skipWeekends: boolean,
  floor?: string,
) {
  const settings = await getPlaybookSettings(tx);
  const history = await touchHistory(tx, personId);
  const due = dueAfter(from, waitDays, skipWeekends);
  return fitWeeklyLimit(
    floor ? rollOffWeekend(laterOf(due, floor), skipWeekends) : due,
    touchDates(history),
    settings.weeklyTouchLimit,
    skipWeekends,
  );
}

/**
 * What the person already had, for placing them on a plan (D-060). An Outreach plan reads their
 * whole history; a Meeting follow-up plan reads from their last meeting held, and a Trial or
 * Onboarding plan from their last stage change, so earlier outreach doesn't count as its steps.
 */
async function pastTouches(tx: DbOrTx, personId: string, planType: string): Promise<PastTouch[]> {
  const rows = await tx
    .select({ type: activity.type, channel: activity.channel, at: activity.occurredAt })
    .from(activity)
    .where(eq(activity.personId, personId))
    .orderBy(asc(activity.occurredAt), asc(activity.createdAt));
  const mark =
    planType === "Meeting follow-up"
      ? "Meeting held"
      : planType === "Trial" || planType === "Onboarding"
        ? "Stage change"
        : null;
  const from = mark ? rows.map((r) => r.type).lastIndexOf(mark) : -1;
  return rows
    .slice(from + 1)
    .map((r) => ({ type: r.type, channel: r.channel, date: toIstDate(r.at) }));
}

/** The plan's starting point from a placement: step, due date, acceptance and time limit. */
async function startingPoint(
  tx: DbOrTx,
  p: PersonRow,
  pl: { planType: string; skipWeekends: boolean },
  steps: StepRow[],
  place: Placement,
  today: string,
) {
  const settings = await getPlaybookSettings(tx);
  const currentStep = place.done + 1;
  if (place.done === 0) {
    // Nothing done yet: step 1 is due on the day they're put on the plan.
    return {
      currentStep,
      nextDueDate: await scheduleNext(tx, p.id, today, 0, pl.skipWeekends),
      waitingForAcceptance: false,
      requestSentDate: null,
      acceptedDate: null,
      endsBy: null,
    };
  }
  if (place.waitingForAcceptance) {
    const sent = place.requestSentDate ?? today;
    return {
      currentStep,
      nextDueDate: laterOf(addDaysIst(sent, settings.withdrawAfterDays), today),
      waitingForAcceptance: true,
      requestSentDate: place.requestSentDate,
      acceptedDate: null,
      endsBy: null,
    };
  }
  const from = place.acceptedDate ?? place.lastDoneDate ?? today;
  const wait = steps[place.done - 1].waitDays;
  return {
    currentStep,
    nextDueDate:
      currentStep > steps.length
        ? laterOf(addDaysIst(from, wait), today)
        : await scheduleNext(tx, p.id, from, wait, pl.skipWeekends, today),
    waitingForAcceptance: false,
    requestSentDate: place.requestSentDate,
    acceptedDate: place.acceptedDate,
    // The time limit counts from today: their history may be older than the plan (D-060).
    endsBy: pl.planType === "Outreach" ? endsByFrom(today, await limitDays(tx, p)) : null,
  };
}

/** "Starting at step 3 of 5: 2 steps were already done." for the plan's event line. */
function placedNote(done: number, stepCount: number) {
  if (done === 0) return "";
  if (done >= stepCount) return ` · all ${stepCount} steps were already done`;
  return ` · starting at step ${done + 1} of ${stepCount}: ${done} step${done === 1 ? " was" : "s were"} already done`;
}

async function limitDays(tx: DbOrTx, p: PersonRow) {
  const s = await getPlaybookSettings(tx);
  return isSenior(p.seniority) ? s.outreachMaxDaysSenior : s.outreachMaxDays;
}

// --- Enrolling --------------------------------------------------------------------------------

export type EnrolResult = { enrolled: string[]; skipped: { name: string; reason: string }[] };

/** Enrol one or many people in a plan. People who can't be enrolled are skipped, with why. */
export async function enrolPeople(
  db: Db,
  actor: Actor,
  personIds: string[],
  planId: string,
  now = new Date(),
): Promise<EnrolResult> {
  const result: EnrolResult = { enrolled: [], skipped: [] };
  const pl = await loadPlan(db, planId);
  assertCan(actor, "plan.use", pl);
  if (pl.status !== "Active") throw new PlanError("That plan was deleted.");
  const steps = await stepsOf(db, planId, pl.currentVersion);
  if (steps.length === 0) throw new PlanError("That plan has no steps.");
  const today = todayIst(now);

  for (const id of personIds) {
    await db.transaction(async (tx) => {
      const p = await loadPerson(tx, id);
      const skip = (reason: string) => result.skipped.push({ name: p.fullName, reason });
      if (!can(actor, "lead.edit", p)) return skip("not your lead");
      if (p.doNotContact) return skip("Do not contact");
      if (p.stage === "Lost") return skip("marked Lost");
      if (pl.planType === "Outreach" && p.nurtureUntil && p.nurtureUntil > today) {
        return skip(`in Nurture until ${p.nurtureUntil}`);
      }
      if (await liveEnrolment(tx, id)) return skip("already on a plan");
      // Someone already contacted starts after what was done (D-060).
      const place = placeInPlan(steps, await pastTouches(tx, id, pl.planType));
      const start = await startingPoint(tx, p, pl, steps, place, today);
      const [row] = await tx
        .insert(planEnrolment)
        .values({
          personId: id,
          planId,
          version: pl.currentVersion,
          status: "Active",
          ...start,
          startedAt: now,
          createdBy: actor.id,
        })
        .returning();
      if (p.nurtureUntil && p.nurtureUntil <= today) {
        await tx.update(person).set({ nurtureUntil: null }).where(eq(person.id, id));
      }
      // The plan's first date becomes their follow-up (D-061).
      await mirrorToPerson(tx, actor, null, row);
      await logPlanEvent(
        tx,
        actor,
        p,
        row.id,
        `Enrolled in ${pl.name} (version ${pl.currentVersion})${placedNote(place.done, steps.length)}`,
        now,
      );
      await writeAudit(tx, {
        userId: actor.id,
        entityType: "PlanEnrolment",
        recordId: row.id,
        recordName: p.fullName,
        action: "Created",
        after: {
          plan: pl.name,
          version: pl.currentVersion,
          status: "Active",
          currentStep: row.currentStep,
          nextDueDate: row.nextDueDate,
        },
      });
      result.enrolled.push(p.fullName);
    });
  }
  return result;
}

// --- Doing a step -----------------------------------------------------------------------------

export type StepInput = {
  /** The final message text, for message steps. */
  text?: string | null;
  outcome?: CallOutcome;
  callBackDate?: string;
  /** The rep confirmed "Log anyway?" on guardrail warnings. */
  override?: boolean;
};

const QUICKLOG_CHANNEL: Record<string, MessageChannel> = {
  "LinkedIn message": "LinkedIn",
  InMail: "InMail",
  Email: "Email",
  WhatsApp: "WhatsApp",
};

/** Throws on blocks; throws GuardrailWarning on warnings unless overridden. Returns overrides. */
async function guardTouch(
  tx: DbOrTx,
  p: PersonRow,
  touch: { kind: TouchKind; withNote?: boolean; connected?: boolean },
  today: string,
  override: boolean,
) {
  const settings = await getPlaybookSettings(tx);
  const findings = checkTouch(
    {
      today,
      touch,
      history: await touchHistory(tx, p.id),
      doNotContact: p.doNotContact,
      nurtureUntil: p.nurtureUntil,
    },
    settings,
  );
  const blocks = findings.filter((f) => f.level === "block");
  if (blocks.length) throw new LeadError(blocks.map((f) => f.message).join(" "));
  const warns = findings.filter((f) => f.level === "warn");
  if (warns.length && !override) throw new GuardrailWarning(warns);
  return warns.map((f) => f.rule);
}

/**
 * The cadence check on its own, for a touch logged by a path that doesn't run it (the MCP
 * connector's mark_draft_sent, F31). Throws LeadError on blocks and GuardrailWarning on warnings
 * unless overridden; returns the overridden rule numbers.
 */
export async function checkCadence(
  tx: DbOrTx,
  personId: string,
  touch: { kind: TouchKind; withNote?: boolean; connected?: boolean },
  now: Date,
  override: boolean,
) {
  const p = await loadPerson(tx, personId);
  return guardTouch(tx, p, touch, todayIst(now), override);
}

/** Does the person's current plan step (Today's Done, the Plan panel, or quick-log "Yes"). */
export async function completeStep(
  db: Db,
  actor: Actor,
  personId: string,
  input: StepInput,
  now = new Date(),
) {
  return db.transaction((tx) => completeStepTx(tx, actor, personId, input, now));
}

export async function completeStepTx(
  tx: DbOrTx,
  actor: Actor,
  personId: string,
  input: StepInput,
  now: Date,
) {
  const p = await loadPerson(tx, personId);
  assertCan(actor, "lead.edit", p);
  const e = await liveEnrolment(tx, personId);
  if (!e || e.status !== "Active")
    throw new PlanError("There's no active plan step for this person.");
  if (e.waitingForAcceptance)
    throw new PlanError("Waiting for them to accept the connection request first.");
  const pl = await loadPlan(tx, e.planId);
  const steps = await stepsOf(tx, e.planId, e.version);
  const step = steps[e.currentStep - 1];
  if (!step) throw new PlanError("All steps are done. Choose Nurture or Lost.");
  const today = todayIst(now);
  const channel = resolveChannel(step.channels, p);
  // The due date is kept with the step, for plan adherence in reports (F19).
  const link = {
    planEnrolmentId: e.id,
    planStepOrder: step.stepOrder,
    planDueDate: e.nextDueDate,
  };
  const settings = await getPlaybookSettings(tx);
  let overrides: number[] = [];
  let advance = true;
  let extra: Partial<typeof planEnrolment.$inferInsert> = {};
  let next: string | null = null;

  if (channel === "LinkedIn connection request") {
    // The note actually sent (an outreach sprint, F30) is kept with the request.
    const note = input.text?.trim() || null;
    const withNote = Boolean(note || step.script?.trim());
    overrides = await guardTouch(
      tx,
      p,
      { kind: "request", withNote },
      today,
      Boolean(input.override),
    );
    await quickLogTx(
      tx,
      actor,
      personId,
      { action: "requestSent", withNote },
      { now, note, activityExtra: link, planSetsDates: true },
    );
    extra = { waitingForAcceptance: true, requestSentDate: today };
    next = addDaysIst(today, settings.withdrawAfterDays); // the withdraw task's date
  } else if (channel === "Call") {
    const outcome = input.outcome;
    if (!outcome) throw new PlanError("Choose the call outcome.");
    overrides = await guardTouch(
      tx,
      p,
      { kind: "call", connected: outcome === "Connected" },
      today,
      Boolean(input.override),
    );
    await quickLogTx(
      tx,
      actor,
      personId,
      { action: "callLogged", outcome },
      { now, note: input.text, activityExtra: link },
    );
    if (outcome === "No answer" && e.callAttempts < 2) {
      advance = false;
      extra = { callAttempts: e.callAttempts + 1 };
      next = nextBusinessDay(today);
    } else if (outcome === "Call back later") {
      if (!input.callBackDate || input.callBackDate < today)
        throw new PlanError("Pick the date to call back.");
      advance = false;
      next = rollOffWeekend(input.callBackDate, pl.skipWeekends);
    } else if (outcome === "Wrong number") {
      if (p.phone) {
        await tx.update(person).set({ phone: null }).where(eq(person.id, personId));
        await writeAudit(tx, {
          userId: actor.id,
          entityType: "Person",
          recordId: personId,
          recordName: p.fullName,
          action: "Updated",
          before: { phone: p.phone },
          after: { phone: null, reason: "Wrong number" },
        });
      }
    } else if (outcome === "Not interested") {
      await updateEnrolment(
        tx,
        actor,
        e,
        { status: "Stopped", endedAt: now, endReason: "Not interested", nextDueDate: null },
        p.fullName,
      );
      await logPlanEvent(tx, actor, p, e.id, `${pl.name} stopped: not interested`, now);
      return { stopped: true as const, overrides };
    }
  } else if (channel === "Manual task") {
    await tx.insert(activity).values({
      personId,
      companyId: p.companyId,
      userId: actor.id,
      createdBy: actor.id,
      occurredAt: now,
      type: "Task done",
      channel: "LinkedIn",
      content:
        [taskNameOf(step.channels, p), step.script, input.text?.trim()]
          .filter(Boolean)
          .join(" — ") || "Task done",
      ...link,
    });
  } else {
    const text = input.text?.trim() ?? "";
    if (!text) throw new PlanError("Write the message you sent.");
    const missing = placeholdersIn(text);
    if (missing.length) throw new PlanError(`Fill in {${missing[0]}} first.`);
    overrides = await guardTouch(tx, p, { kind: "message" }, today, Boolean(input.override));
    const t = await templateFor(tx, step, p);
    await quickLogTx(
      tx,
      actor,
      personId,
      {
        action: "messageSent",
        channel: QUICKLOG_CHANNEL[channel] ?? "LinkedIn",
        templateId: t?.id ?? null,
      },
      { now, note: text, activityExtra: link },
    );
  }

  if (advance) {
    const nextStep = steps[e.currentStep]; // the step after this one
    extra = { ...extra, currentStep: e.currentStep + 1, callAttempts: 0 };
    // The step's own follow-up sets the next date (D-060); after the last step, the day the
    // plan counts as finished.
    if (channel !== "LinkedIn connection request") {
      next = nextStep
        ? await scheduleNext(tx, personId, today, step.waitDays, pl.skipWeekends)
        : addDaysIst(today, step.waitDays);
    }
    // ends_by starts at the first touch when the plan doesn't begin with a connection request.
    if (
      !e.endsBy &&
      pl.planType === "Outreach" &&
      channel !== "LinkedIn connection request" &&
      !e.requestSentDate
    ) {
      extra.endsBy = endsByFrom(today, await limitDays(tx, p));
    }
  }
  const after = await updateEnrolment(
    tx,
    actor,
    e,
    { ...extra, nextDueDate: next },
    p.fullName,
    overrides.length ? `logged despite guardrail ${overrides.join(", ")}` : undefined,
  );
  return { stopped: false as const, enrolment: after, overrides };
}

// --- Events from quick-log ---------------------------------------------------------------------

/** Accepted: the step after the connection request is due on acceptance + the request's follow-up. */
async function onAccepted(tx: DbOrTx, actor: Actor, p: PersonRow, today: string) {
  const e = await liveEnrolment(tx, p.id);
  if (!e || !e.waitingForAcceptance) return;
  const pl = await loadPlan(tx, e.planId);
  const steps = await stepsOf(tx, e.planId, e.version);
  const step = steps[e.currentStep - 1];
  const request = steps[e.currentStep - 2];
  await updateEnrolment(
    tx,
    actor,
    e,
    {
      waitingForAcceptance: false,
      acceptedDate: today,
      endsBy: pl.planType === "Outreach" ? endsByFrom(today, await limitDays(tx, p)) : e.endsBy,
      nextDueDate: step
        ? await scheduleNext(tx, p.id, today, request?.waitDays ?? 0, pl.skipWeekends)
        : null,
    },
    p.fullName,
  );
}

/** Any logged reply pauses the plan (PRD), and is linked to the step before it. */
async function onReply(tx: DbOrTx, actor: Actor, p: PersonRow, replyActivityId: string, now: Date) {
  const e = await liveEnrolment(tx, p.id);
  if (!e || e.status !== "Active") return;
  // A reply from before the plan started is history (F18: pasted conversations).
  if (e.startedAt && e.startedAt > now) return;
  await tx
    .update(activity)
    .set({ planEnrolmentId: e.id, planStepOrder: Math.max(1, e.currentStep - 1) })
    .where(eq(activity.id, replyActivityId));
  await updateEnrolment(
    tx,
    actor,
    e,
    { status: "Paused", pausedAt: now },
    p.fullName,
    "paused by a reply",
  );
  const pl = await loadPlan(tx, e.planId);
  await logPlanEvent(tx, actor, p, e.id, `${pl.name} paused: they replied`, now);
}

/**
 * After a reply (F17 + F18): the plan pauses from the reply's time, and if it's the latest
 * message in the conversation, the reply-by date and the nudge count reset.
 */
export async function afterReply(
  tx: DbOrTx,
  actor: Actor,
  p: PersonRow,
  reply: { id: string; occurredAt: Date },
) {
  const [later] = await tx
    .select({ id: activity.id })
    .from(activity)
    .where(
      and(
        eq(activity.personId, p.id),
        eq(activity.direction, "out"),
        gt(activity.occurredAt, reply.occurredAt),
      ),
    )
    .limit(1);
  if (!later && (p.awaitingReplyUntil || p.nudgeCount)) {
    await tx
      .update(person)
      .set({ awaitingReplyUntil: null, nudgeCount: 0 })
      .where(eq(person.id, p.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: p.id,
      recordName: p.fullName,
      action: "Updated",
      before: { awaitingReplyUntil: p.awaitingReplyUntil, nudgeCount: p.nudgeCount },
      after: { awaitingReplyUntil: null, nudgeCount: 0, reason: "they replied" },
    });
  }
  await onReply(tx, actor, p, reply.id, reply.occurredAt);
}

const ACTION_KIND: Partial<Record<QuickLog["action"], TouchKind>> = {
  requestSent: "request",
  messageSent: "message",
  callLogged: "call",
};

/**
 * Every quick-log goes through here (F15 + F17): outreach is checked by the guardrails, "Yes,
 * this is step N" does the plan step instead, and acceptances and replies update the plan.
 */
export async function logWithPlan(
  db: Db,
  actor: Actor,
  personId: string,
  log: QuickLog,
  opts: LogOptions = {},
) {
  return db.transaction((tx) => logWithPlanTx(tx, actor, personId, log, opts));
}

type LogOptions = {
  note?: string | null;
  now?: Date;
  asStep?: boolean;
  override?: boolean;
  /** Something that already happened on an earlier day (F18): no guardrail warnings. */
  history?: boolean;
};

/** logWithPlan inside an open transaction (the conversation thread uses it too, F18). */
export async function logWithPlanTx(
  tx: DbOrTx,
  actor: Actor,
  personId: string,
  log: QuickLog,
  opts: LogOptions = {},
) {
  const now = opts.now ?? new Date();
  if (opts.asStep) {
    const text = log.action === "messageSent" ? (opts.note ?? "") : opts.note;
    await completeStepTx(
      tx,
      actor,
      personId,
      {
        text: text || null,
        outcome: log.action === "callLogged" ? log.outcome : undefined,
        override: opts.override || opts.history,
      },
      now,
    );
    return { person: await loadPerson(tx, personId), activity: null };
  }
  const p = await loadPerson(tx, personId);
  assertCan(actor, "lead.edit", p);
  const kind = ACTION_KIND[log.action];
  let overrides: number[] = [];
  if (kind && OUTREACH_ACTIONS.includes(log.action) && !opts.history) {
    overrides = await guardTouch(
      tx,
      p,
      {
        kind,
        withNote: log.action === "requestSent" ? Boolean(log.withNote) : undefined,
        connected: log.action === "callLogged" ? log.outcome === "Connected" : undefined,
      },
      todayIst(now),
      Boolean(opts.override),
    );
  }
  const live = await liveEnrolment(tx, personId);
  const done = await quickLogTx(tx, actor, personId, log, {
    note: opts.note,
    now,
    planSetsDates: live?.status === "Active",
  });
  if (overrides.length) {
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Activity",
      recordId: done.activity.id,
      recordName: `${done.activity.type} to ${p.fullName}`,
      action: "Created",
      after: { type: done.activity.type, guardrailOverride: overrides.join(", ") },
    });
  }
  if (log.action === "accepted") await onAccepted(tx, actor, done.person, todayIst(now));
  if (log.action === "gotReply") await afterReply(tx, actor, done.person, done.activity);
  return done;
}

// --- Pause, resume, switch, stop, withdraw, finish, Nurture, snooze ---------------------------

async function loadLive(tx: DbOrTx, actor: Actor, personId: string) {
  const p = await loadPerson(tx, personId);
  assertCan(actor, "lead.edit", p);
  const e = await liveEnrolment(tx, personId);
  if (!e) throw new PlanError("This person isn't on a plan.");
  return { p, e, pl: await loadPlan(tx, e.planId) };
}

export async function pausePlan(db: Db, actor: Actor, personId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const { p, e, pl } = await loadLive(tx, actor, personId);
    if (e.status === "Paused") return e;
    const after = await updateEnrolment(
      tx,
      actor,
      e,
      { status: "Paused", pausedAt: now },
      p.fullName,
    );
    await logPlanEvent(tx, actor, p, e.id, `${pl.name} paused`, now);
    return after;
  });
}

/**
 * Pauses the person's plan inside an open transaction, if they're on an active one (a booked
 * meeting, D-043). Returns true when it paused.
 */
export async function pausePlanTx(
  tx: DbOrTx,
  actor: Actor,
  personId: string,
  why: string,
  now = new Date(),
) {
  const p = await loadPerson(tx, personId);
  assertCan(actor, "lead.edit", p);
  const e = await liveEnrolment(tx, personId);
  if (!e || e.status !== "Active") return false;
  const pl = await loadPlan(tx, e.planId);
  await updateEnrolment(tx, actor, e, { status: "Paused", pausedAt: now }, p.fullName, why);
  await logPlanEvent(tx, actor, p, e.id, `${pl.name} paused: ${why}`, now);
  return true;
}

/** Resume: the current step is due today (a weekday, within the guardrails); ends_by moves on. */
export async function resumePlan(db: Db, actor: Actor, personId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    await loadLive(tx, actor, personId);
    const after = await resumePlanTx(tx, actor, personId, null, now);
    return after ?? (await liveEnrolment(tx, personId))!;
  });
}

/**
 * Resumes a paused plan inside an open transaction (also a cancelled meeting, D-043). Returns
 * the enrolment, or null when there was no paused plan.
 */
export async function resumePlanTx(
  tx: DbOrTx,
  actor: Actor,
  personId: string,
  why: string | null,
  now = new Date(),
) {
  const p = await loadPerson(tx, personId);
  assertCan(actor, "lead.edit", p);
  const e = await liveEnrolment(tx, personId);
  if (!e || e.status !== "Paused") return null;
  if (p.doNotContact) throw new PlanError("This person is marked Do not contact.");
  const pl = await loadPlan(tx, e.planId);
  const today = todayIst(now);
  const paused = e.pausedAt ? daysBetween(toIstDate(e.pausedAt), today) : 0;
  const settings = await getPlaybookSettings(tx);
  const due = e.waitingForAcceptance
    ? e.nextDueDate
    : fitWeeklyLimit(
        rollOffWeekend(today, pl.skipWeekends),
        touchDates(await touchHistory(tx, personId)),
        settings.weeklyTouchLimit,
        pl.skipWeekends,
      );
  const after = await updateEnrolment(
    tx,
    actor,
    e,
    { status: "Active", pausedAt: null, nextDueDate: due, endsBy: extendBy(e.endsBy, paused) },
    p.fullName,
    why ?? undefined,
  );
  await logPlanEvent(tx, actor, p, e.id, `${pl.name} resumed${why ? `: ${why}` : ""}`, now);
  return after;
}

export async function stopPlanTx(
  tx: DbOrTx,
  actor: Actor,
  personId: string,
  reason: string,
  now: Date,
) {
  const e = await liveEnrolment(tx, personId);
  if (!e) return null;
  const p = await loadPerson(tx, personId);
  const pl = await loadPlan(tx, e.planId);
  const after = await updateEnrolment(
    tx,
    actor,
    e,
    { status: "Stopped", endedAt: now, endReason: reason, nextDueDate: null },
    p.fullName,
  );
  await logPlanEvent(tx, actor, p, e.id, `${pl.name} stopped: ${reason}`, now);
  return after;
}

export async function stopPlan(
  db: Db,
  actor: Actor,
  personId: string,
  reason: string,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    await loadLive(tx, actor, personId);
    return stopPlanTx(tx, actor, personId, reason.trim() || "Stopped by the rep", now);
  });
}

/** Switch: stop the current plan ("Switched") and enrol in another. */
export async function switchPlan(
  db: Db,
  actor: Actor,
  personId: string,
  planId: string,
  now = new Date(),
) {
  await db.transaction(async (tx) => {
    const { e } = await loadLive(tx, actor, personId);
    if (e.planId === planId) throw new PlanError("They're already on that plan.");
    await stopPlanTx(tx, actor, personId, "Switched", now);
  });
  const r = await enrolPeople(db, actor, [personId], planId, now);
  if (r.skipped.length) throw new PlanError(`Couldn't enrol: ${r.skipped[0].reason}.`);
  return r;
}

/** Withdraw an invite nobody accepted (day 14): the plan stops and Nurture starts. */
export async function withdrawInvite(db: Db, actor: Actor, personId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const { p, e } = await loadLive(tx, actor, personId);
    if (!e.waitingForAcceptance) throw new PlanError("There's no pending connection request.");
    await quickLogTx(
      tx,
      actor,
      personId,
      { action: "requestWithdrawn" },
      { now, activityExtra: { planEnrolmentId: e.id } },
    );
    await stopPlanTx(tx, actor, personId, "Not accepted", now);
    await startNurture(tx, actor, p, now);
  });
}

async function startNurture(tx: DbOrTx, actor: Actor, p: PersonRow, now: Date) {
  const settings = await getPlaybookSettings(tx);
  const until = addDaysIst(todayIst(now), settings.nurtureDays);
  await tx.update(person).set({ nurtureUntil: until }).where(eq(person.id, p.id));
  await writeAudit(tx, {
    userId: actor.id,
    entityType: "Person",
    recordId: p.id,
    recordName: p.fullName,
    action: "Updated",
    before: { nurtureUntil: p.nurtureUntil },
    after: { nurtureUntil: until },
  });
}

/** Finished (or out of time) with no reply: Nurture for 60 days, or Lost ("No response"). */
export async function finishPlan(
  db: Db,
  actor: Actor,
  personId: string,
  choice: "nurture" | "lost",
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const { p, e, pl } = await loadLive(tx, actor, personId);
    const steps = await stepsOf(tx, e.planId, e.version);
    const today = todayIst(now);
    const finished = e.currentStep > steps.length || (e.endsBy !== null && e.endsBy < today);
    if (!finished) throw new PlanError("The plan isn't finished yet.");
    const reason = e.currentStep > steps.length ? "Finished, no reply" : "Time limit reached";
    await updateEnrolment(
      tx,
      actor,
      e,
      { status: "Completed", endedAt: now, endReason: reason, nextDueDate: null },
      p.fullName,
    );
    await logPlanEvent(tx, actor, p, e.id, `${pl.name}: ${reason.toLowerCase()}`, now);
    if (choice === "nurture") await startNurture(tx, actor, p, now);
    else
      await quickLogTx(
        tx,
        actor,
        personId,
        { action: "markLost", lostReason: "No response" },
        { now },
      );
  });
}

/** Nurture check (D-033): when Nurture ends, the rep enrols them again or marks them Lost. */
export async function nurtureLost(db: Db, actor: Actor, personId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const p = await loadPerson(tx, personId);
    assertCan(actor, "lead.edit", p);
    await tx.update(person).set({ nurtureUntil: null }).where(eq(person.id, personId));
    await quickLogTx(
      tx,
      actor,
      personId,
      { action: "markLost", lostReason: "No response" },
      { now },
    );
  });
}

/**
 * Snooze a plan step to a date (tomorrow by default, D-043), still within the weekly touch
 * limit, so it may land a day or two later. Returns the enrolment with its new due date.
 */
export async function snoozeStep(
  db: Db,
  actor: Actor,
  personId: string,
  now = new Date(),
  until?: string,
) {
  return db.transaction(async (tx) => {
    const { p, e, pl } = await loadLive(tx, actor, personId);
    if (e.status !== "Active") throw new PlanError("The plan is paused.");
    const settings = await getPlaybookSettings(tx);
    const date = until ?? addDaysIst(todayIst(now), 1);
    const due = fitWeeklyLimit(
      rollOffWeekend(date, pl.skipWeekends),
      touchDates(await touchHistory(tx, personId)),
      settings.weeklyTouchLimit,
      pl.skipWeekends,
    );
    return updateEnrolment(tx, actor, e, { nextDueDate: due }, p.fullName, `snoozed to ${date}`);
  });
}

/**
 * Matches a live plan to the person's history again (D-060): the step after what's already
 * logged, and its due date. For people put on a plan before history was read.
 */
export async function placeFromHistory(db: Db, actor: Actor, personId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const { p, e, pl } = await loadLive(tx, actor, personId);
    const steps = await stepsOf(tx, e.planId, e.version);
    const today = todayIst(now);
    const place = placeInPlan(steps, await pastTouches(tx, personId, pl.planType));
    const start = await startingPoint(tx, p, pl, steps, place, today);
    const after = await updateEnrolment(
      tx,
      actor,
      e,
      {
        currentStep: start.currentStep,
        nextDueDate: start.nextDueDate,
        waitingForAcceptance: start.waitingForAcceptance,
        requestSentDate: start.requestSentDate ?? e.requestSentDate,
        acceptedDate: start.acceptedDate ?? e.acceptedDate,
        endsBy: e.endsBy ?? start.endsBy,
        callAttempts: 0,
      },
      p.fullName,
      "matched to their history",
    );
    await logPlanEvent(
      tx,
      actor,
      p,
      e.id,
      `${pl.name} matched to their history: step ${Math.min(start.currentStep, steps.length)} of ${steps.length}${start.currentStep > steps.length ? " done" : ""}`,
      now,
    );
    return { enrolment: after, stepCount: steps.length };
  });
}

/** Enrolments in a plan, newest first (for reports and the plan page). */
export async function enrolmentsFor(db: DbOrTx, planId: string) {
  return db
    .select()
    .from(planEnrolment)
    .where(eq(planEnrolment.planId, planId))
    .orderBy(desc(planEnrolment.startedAt));
}

// --- The plan's Done, Nurture and "they're on step N" for the MCP connector (D-068) -----------

/** The quick-log a person's current plan step stands for ("Is this step N?"), or null. */
export function currentStepAction(
  state: Pick<PlanState, "enrolment" | "finished" | "channel"> | null,
): "requestSent" | "messageSent" | "callLogged" | null {
  if (
    !state ||
    state.enrolment.status !== "Active" ||
    state.enrolment.waitingForAcceptance ||
    state.finished
  )
    return null;
  if (state.channel === "LinkedIn connection request") return "requestSent";
  if (state.channel === "Call") return "callLogged";
  if (["LinkedIn message", "InMail", "Email", "WhatsApp"].includes(state.channel ?? ""))
    return "messageSent";
  return null;
}

export type StepOutcome = "sent" | "skipped" | "waiting";

export type ResolveStepInput = {
  outcome?: StepOutcome;
  /** When the next step (or the check-in) is due; today or later. */
  followUpDate?: string | null;
  /** The request is out and they haven't accepted: no task until followUpDate (D-068). */
  waitingForAcceptance?: boolean;
  /** The message as sent (message steps), or a note on the task. */
  text?: string | null;
  callOutcome?: CallOutcome;
  /** Why it waits, shown on the check-in. */
  note?: string | null;
  override?: boolean;
};

/** Activity types that are each step channel's touch. */
const STEP_TOUCH: Record<string, string[]> = {
  "LinkedIn connection request": ["Request sent"],
  "LinkedIn message": ["Message sent"],
  InMail: ["InMail sent"],
  Email: ["Message sent"],
  WhatsApp: ["Message sent"],
  Call: ["Call"],
};

/**
 * The touch for this step already logged on its own (not as the step): the latest one of the
 * step's kind, after the plan's last logged step (or its start). Null when there isn't one.
 */
async function loggedTouchFor(tx: DbOrTx, e: EnrolmentRow, channel: string) {
  const types = STEP_TOUCH[channel];
  if (!types) return null;
  const rows = await tx
    .select()
    .from(activity)
    .where(eq(activity.personId, e.personId))
    .orderBy(desc(activity.occurredAt));
  const lastStep = rows.find(
    (r) => r.planEnrolmentId === e.id && r.planStepOrder !== null && r.type !== "Plan change",
  );
  const since = lastStep?.occurredAt ?? e.startedAt;
  return (
    rows.find(
      (r) =>
        r.planEnrolmentId === null &&
        types.includes(r.type) &&
        r.occurredAt.getTime() >= since.getTime() - 86_400_000 &&
        (!lastStep || r.occurredAt.getTime() > lastStep.occurredAt.getTime()),
    ) ?? null
  );
}

/**
 * The plan's Done, with the follow-up (MCP complete_plan_step, D-068):
 * - sent: the step was done. A touch already logged for it is linked to the step (nothing is
 *   logged twice); otherwise it's logged now, exactly as the app's Done.
 * - skipped: move past the step, nothing logged.
 * - waiting: stay on the step, not due until followUpDate, then a check-in.
 * waitingForAcceptance: the request is out; no task until followUpDate (default: the withdraw
 * date), then a check-in. All in one transaction, audited.
 */
export async function resolveStep(
  db: Db,
  actor: Actor,
  personId: string,
  input: ResolveStepInput,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const { p, e, pl } = await loadLive(tx, actor, personId);
    if (e.status !== "Active")
      throw new PlanError(
        "Their plan is paused (a reply, a meeting or Nurture). Use set_plan_step to put them back on a step.",
      );
    const today = todayIst(now);
    const settings = await getPlaybookSettings(tx);
    const follow = input.followUpDate ?? null;
    if (follow !== null && follow < today)
      throw new PlanError("follow_up_date can't be in the past.");
    const note = input.note?.trim().slice(0, 200) || null;
    const outcome = input.outcome ?? "sent";
    const steps = await stepsOf(tx, e.planId, e.version);
    const waitNote = note ?? "Waiting for them to accept";

    // Already waiting for acceptance: move the check-in, or stop waiting (skipped).
    if (e.waitingForAcceptance) {
      if (outcome === "skipped") {
        const after = await updateEnrolment(
          tx,
          actor,
          e,
          {
            waitingForAcceptance: false,
            nextDueDate: follow ?? rollOffWeekend(today, pl.skipWeekends),
          },
          p.fullName,
          "stopped waiting for acceptance",
        );
        return { enrolment: after, action: "stopped waiting" as const, stepCount: steps.length };
      }
      const due = follow ?? addDaysIst(e.requestSentDate ?? today, settings.withdrawAfterDays);
      const after = await updateEnrolment(
        tx,
        actor,
        e,
        { nextDueDate: due, checkInNote: waitNote },
        p.fullName,
        `check in on ${due}`,
      );
      return { enrolment: after, action: "waiting" as const, stepCount: steps.length };
    }

    const step = steps[e.currentStep - 1];
    if (!step) throw new PlanError("All steps are done. Choose Nurture or Lost.");
    const channel = resolveChannel(step.channels, p);
    const nextStep = steps[e.currentStep];

    if (outcome === "waiting" && !input.waitingForAcceptance) {
      if (!follow) throw new PlanError("Send follow_up_date: when to check in.");
      const after = await updateEnrolment(
        tx,
        actor,
        e,
        { nextDueDate: follow, checkInNote: note ?? "Waiting" },
        p.fullName,
        `waiting, check in on ${follow}`,
      );
      return { enrolment: after, action: "waiting" as const, stepCount: steps.length };
    }

    if (outcome === "skipped") {
      const after = await updateEnrolment(
        tx,
        actor,
        e,
        {
          currentStep: e.currentStep + 1,
          callAttempts: 0,
          nextDueDate:
            follow ??
            (nextStep ? rollOffWeekend(today, pl.skipWeekends) : addDaysIst(today, step.waitDays)),
        },
        p.fullName,
        `step ${e.currentStep} skipped`,
      );
      await logPlanEvent(
        tx,
        actor,
        p,
        e.id,
        `${pl.name}: step ${e.currentStep} of ${steps.length} skipped${note ? ` (${note})` : ""}`,
        now,
      );
      return { enrolment: after, action: "skipped" as const, stepCount: steps.length };
    }

    // sent (or waiting for acceptance on a step that was done)
    const isRequest = channel === "LinkedIn connection request";
    const logged = await loggedTouchFor(tx, e, channel);
    let action: "logged" | "linked" | "done" = "done";
    if (logged) {
      await tx
        .update(activity)
        .set({ planEnrolmentId: e.id, planStepOrder: step.stepOrder, planDueDate: e.nextDueDate })
        .where(eq(activity.id, logged.id));
      const sentOn = toIstDate(logged.occurredAt);
      const extra: Partial<typeof planEnrolment.$inferInsert> = isRequest
        ? {
            waitingForAcceptance: true,
            requestSentDate: sentOn,
            nextDueDate: addDaysIst(sentOn, settings.withdrawAfterDays),
          }
        : {
            nextDueDate: nextStep
              ? await scheduleNext(tx, personId, sentOn, step.waitDays, pl.skipWeekends, today)
              : addDaysIst(sentOn, step.waitDays),
          };
      if (!e.endsBy && pl.planType === "Outreach" && !isRequest && !e.requestSentDate) {
        extra.endsBy = endsByFrom(sentOn, await limitDays(tx, p));
      }
      await updateEnrolment(
        tx,
        actor,
        e,
        { ...extra, currentStep: e.currentStep + 1, callAttempts: 0 },
        p.fullName,
        `step ${e.currentStep} done (already logged)`,
      );
      action = "linked";
    } else if (channel === "Manual task" || STEP_TOUCH[channel]) {
      await completeStepTx(
        tx,
        actor,
        personId,
        {
          text: input.text ?? null,
          outcome: channel === "Call" ? (input.callOutcome ?? "Connected") : undefined,
          override: input.override,
        },
        now,
      );
      action = channel === "Manual task" ? "done" : "logged";
    } else {
      // A Custom task: done, like the app's Done.
      await completeStepTx(tx, actor, personId, { text: input.text ?? null }, now);
    }

    // The follow-up and waiting for acceptance asked for.
    let after = (await liveEnrolment(tx, personId))!;
    const wait = Boolean(input.waitingForAcceptance);
    if (after.status === "Active" && (follow || (wait && !after.waitingForAcceptance))) {
      const waiting = wait || after.waitingForAcceptance;
      after = await updateEnrolment(
        tx,
        actor,
        after,
        {
          ...(wait && !after.waitingForAcceptance
            ? { waitingForAcceptance: true, requestSentDate: after.requestSentDate ?? today }
            : {}),
          nextDueDate:
            follow ?? addDaysIst(after.requestSentDate ?? today, settings.withdrawAfterDays),
          checkInNote: waiting ? waitNote : note,
        },
        p.fullName,
        waiting
          ? `waiting for acceptance, check in on ${follow ?? "the withdraw date"}`
          : `next on ${follow}`,
      );
    }
    return { enrolment: after, action, stepCount: steps.length };
  });
}

/**
 * Puts someone on step N of their plan by hand (MCP set_plan_step, D-068), when something
 * outside the plan moved things on. Resumes a paused plan. `step` past the last = all done.
 */
export async function setPlanStep(
  db: Db,
  actor: Actor,
  personId: string,
  input: {
    step: number;
    dueDate?: string | null;
    waitingForAcceptance?: boolean;
    note?: string | null;
  },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const { p, e, pl } = await loadLive(tx, actor, personId);
    if (p.doNotContact) throw new PlanError("This person is marked Do not contact.");
    const steps = await stepsOf(tx, e.planId, e.version);
    if (input.step < 1 || input.step > steps.length + 1)
      throw new PlanError(
        `Pick a step from 1 to ${steps.length} (${steps.length + 1} = all done).`,
      );
    const today = todayIst(now);
    const due = input.dueDate ?? rollOffWeekend(today, pl.skipWeekends);
    if (due < today) throw new PlanError("due_date can't be in the past.");
    const wait = Boolean(input.waitingForAcceptance);
    const note = input.note?.trim().slice(0, 200) || null;
    const after = await updateEnrolment(
      tx,
      actor,
      e,
      {
        status: "Active",
        pausedAt: null,
        currentStep: input.step,
        nextDueDate: due,
        callAttempts: 0,
        waitingForAcceptance: wait,
        ...(wait ? { requestSentDate: e.requestSentDate ?? today } : {}),
        checkInNote: wait ? (note ?? "Waiting for them to accept") : note,
      },
      p.fullName,
      `set to step ${input.step} by hand`,
    );
    await logPlanEvent(
      tx,
      actor,
      p,
      e.id,
      `${pl.name}: set to step ${Math.min(input.step, steps.length)} of ${steps.length}${input.step > steps.length ? " done" : ""}${note ? ` (${note})` : ""}`,
      now,
    );
    return { enrolment: after, stepCount: steps.length, planName: pl.name };
  });
}

/**
 * Nurture until a date, or end it (`until` null) (MCP update_person nurture_until, D-068). An
 * active plan pauses; touches are refused and My tasks shows nothing for them until the date,
 * then "Nurture ended". Audited, one transaction.
 */
export async function setNurture(
  db: Db,
  actor: Actor,
  personId: string,
  until: string | null,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const p = await loadPerson(tx, personId);
    assertCan(actor, "lead.edit", p);
    const today = todayIst(now);
    if (until !== null && until <= today) throw new PlanError("nurture_until must be after today.");
    if (until === p.nurtureUntil) return { paused: false };
    await tx.update(person).set({ nurtureUntil: until }).where(eq(person.id, personId));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: p.id,
      recordName: p.fullName,
      action: "Updated",
      before: { nurtureUntil: p.nurtureUntil },
      after: { nurtureUntil: until },
    });
    const paused = until
      ? await pausePlanTx(tx, actor, personId, `Nurture until ${until}`, now)
      : false;
    return { paused };
  });
}
