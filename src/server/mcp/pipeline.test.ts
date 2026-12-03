// The MCP pipeline tools (D-068): logging a plan's step through Claude moves the plan,
// complete_plan_step with follow-ups and check-ins, Nurture, set_plan_step, update_plan, drafts
// and the day's outreach target. My tasks is checked on later days with buildToday.
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activity, auditLog, deskEntry, planEnrolment } from "@/lib/db/schema";
import { addDaysIst, todayIst } from "@/lib/time";
import { buildToday } from "../today";
import type { McpCaller } from "./context";
import { runTool, type ToolName } from "./server";
import { createMcpEnv, type McpEnv } from "./test-helpers";

let env: McpEnv;
let rep: McpCaller;
let other: McpCaller;
let admin: McpCaller;

const callerOf = (u: { id: string; role: "Admin" | "User"; name: string; email: string }) =>
  ({
    actor: { id: u.id, role: u.role, active: true },
    name: u.name,
    email: u.email,
    clientId: "test-client",
    clientName: "Claude",
  }) satisfies McpCaller;

beforeEach(async () => {
  env = await createMcpEnv();
  rep = callerOf(await env.makeUser("asha@lumor.tech", "User", "Asha"));
  other = callerOf(await env.makeUser("ben@lumor.tech", "User", "Ben"));
  admin = callerOf(await env.makeUser("somnath@lumor.tech", "Admin", "Somnath"));
});
afterEach(() => env.t.cleanup());

type Body = Record<string, unknown>;
const rows = (v: unknown) => v as Body[];
const obj = (v: unknown) => v as Body;

async function call(caller: McpCaller, name: ToolName, args: Record<string, unknown> = {}) {
  const r = await runTool(env.t.db, caller, name, args);
  return { isError: Boolean(r.isError), body: JSON.parse(r.content[0].text) as Body };
}

const today = () => todayIst(new Date());
/** Noon in India on a day n days from today. */
const dayAt = (n: number) => new Date(`${addDaysIst(today(), n)}T06:30:00Z`);

const STEPS = [
  { channels: [{ channel: "LinkedIn connection request" }], wait_days: 2 },
  { channels: [{ channel: "LinkedIn message" }], wait_days: 4, script: "Hi {first name}" },
  { channels: [{ channel: "LinkedIn message" }], wait_days: 6, script: "Following up" },
];

let seq = 0;
async function personOnPlan(caller = rep) {
  seq++;
  const made = await call(caller, "create_person", {
    full_name: `Priya Sharma ${seq}`,
    company: `Acme ${seq}`,
    linkedin_url: `https://www.linkedin.com/in/priya-sharma-${seq}`,
  });
  expect(made.isError, JSON.stringify(made.body)).toBe(false);
  const plan = await call(caller, "create_plan", {
    name: `Plan ${seq}`,
    plan_type: "Outreach",
    steps: STEPS,
  });
  expect(plan.isError, JSON.stringify(plan.body)).toBe(false);
  const personId = made.body.person_id as string;
  const applied = await call(caller, "apply_plan", {
    plan_id: plan.body.plan_id,
    person_ids: [personId],
  });
  expect(applied.body.enrolled_names, JSON.stringify(applied.body)).toHaveLength(1);
  return { personId, planId: plan.body.plan_id as string };
}

async function planOf(personId: string) {
  return obj((await call(rep, "get_person", { person_id: personId })).body.plan);
}

/** The person's task on My tasks on a day (n days from today), or undefined. */
async function taskOn(n: number, personId: string, caller = rep) {
  const plan = await buildToday(env.t.db, caller.actor, dayAt(n));
  return plan.tasks.find((t) => t.personId === personId);
}

async function touches(personId: string, type: string) {
  return env.t.db
    .select()
    .from(activity)
    .where(and(eq(activity.personId, personId), eq(activity.type, type as "Request sent")));
}

describe("log_activity does the plan's step (the day-one backlog)", () => {
  it("a connection request logged through Claude is step 1: the plan waits for acceptance and nothing is late", async () => {
    const { personId } = await personOnPlan();
    expect((await planOf(personId)).step).toBe(1);
    const logged = await call(rep, "log_activity", {
      person_id: personId,
      kind: "request_sent",
      text: "Hi Priya, would love to connect.",
    });
    expect(logged.isError, JSON.stringify(logged.body)).toBe(false);
    expect(obj(logged.body.plan_step)).toMatchObject({ now_on: 2, waiting_for_acceptance: true });
    expect(logged.body.activity_id).toBeTruthy();
    expect(await touches(personId, "Request sent")).toHaveLength(1);
    // Nothing on My tasks for the next days: not step 1, not a backlog.
    for (const n of [1, 2, 5, 13]) expect(await taskOn(n, personId)).toBeUndefined();
    // On the withdraw date (14 days): the withdraw task.
    expect((await taskOn(14, personId))?.kind).toBe("withdraw");
  });

  it("as_plan_step: false logs a separate touch (step 1 stays)", async () => {
    const { personId } = await personOnPlan();
    const logged = await call(rep, "log_activity", {
      person_id: personId,
      kind: "request_sent",
      as_plan_step: false,
    });
    expect(logged.body.plan_step).toBeUndefined();
    expect((await planOf(personId)).step).toBe(1);
  });

  it("a message logged when the step is a request isn't a step", async () => {
    const { personId } = await personOnPlan();
    const logged = await call(rep, "log_activity", {
      person_id: personId,
      kind: "note",
      text: "Looked at their profile",
    });
    expect(logged.body.plan_step).toBeUndefined();
    expect((await planOf(personId)).step).toBe(1);
  });
});

describe("complete_plan_step", () => {
  it("links a request already logged (nothing twice) and waits for acceptance until follow_up_date, then a check-in, late only from then", async () => {
    const { personId } = await personOnPlan();
    await call(rep, "log_activity", {
      person_id: personId,
      kind: "request_sent",
      as_plan_step: false,
    });
    const checkIn = addDaysIst(today(), 4);
    const done = await call(rep, "complete_plan_step", {
      person_id: personId,
      expected_step: 1,
      waiting_for_acceptance: true,
      follow_up_date: checkIn,
    });
    expect(done.isError, JSON.stringify(done.body)).toBe(false);
    expect(done.body.done).toBe("linked");
    expect(obj(done.body.plan)).toMatchObject({
      step: 2,
      waiting_for_acceptance: true,
      next_due: checkIn,
      check_in: "Waiting for them to accept",
    });
    expect(await touches(personId, "Request sent")).toHaveLength(1);
    const [linked] = await touches(personId, "Request sent");
    expect(linked.planStepOrder).toBe(1);

    expect(await taskOn(2, personId)).toBeUndefined();
    const due = await taskOn(4, personId);
    expect(due).toMatchObject({ section: "due", kind: "withdraw" });
    expect(due?.detail).toMatch(/^Check-in: Waiting for them to accept/);
    const late = await taskOn(5, personId);
    expect(late).toMatchObject({ section: "backlog", daysLate: 1, dueDate: checkIn });

    // Still waiting on the check-in day: move the check-in on.
    const later = addDaysIst(today(), 8);
    const again = await call(rep, "complete_plan_step", {
      person_id: personId,
      waiting_for_acceptance: true,
      follow_up_date: later,
    });
    expect(obj(again.body.plan)).toMatchObject({ step: 2, next_due: later });
  });

  it("sent on a message step logs the message; the cadence rule refuses it on the acceptance day unless overridden", async () => {
    const { personId } = await personOnPlan();
    await call(rep, "log_activity", { person_id: personId, kind: "request_sent" });
    await call(rep, "log_activity", { person_id: personId, kind: "accepted" });
    expect((await planOf(personId)).step).toBe(2);
    const noText = await call(rep, "complete_plan_step", { person_id: personId });
    expect(noText.isError).toBe(true);
    expect(noText.body.error).toMatch(/Write the message/);
    const refused = await call(rep, "complete_plan_step", {
      person_id: personId,
      text: "Hi Priya, thanks for connecting.",
    });
    expect(refused.isError).toBe(true);
    expect(refused.body.refused).toBe("cadence");
    expect((await planOf(personId)).step).toBe(2);
    const forced = await call(rep, "complete_plan_step", {
      person_id: personId,
      text: "Hi Priya, thanks for connecting.",
      override: true,
      follow_up_date: addDaysIst(today(), 6),
    });
    expect(forced.isError, JSON.stringify(forced.body)).toBe(false);
    expect(forced.body.done).toBe("logged");
    expect(obj(forced.body.plan)).toMatchObject({ step: 3, next_due: addDaysIst(today(), 6) });
    expect(await touches(personId, "Message sent")).toHaveLength(1);
  });

  it("waiting keeps the step until follow_up_date with a check-in; skipped moves on without logging", async () => {
    const { personId } = await personOnPlan();
    await call(rep, "log_activity", { person_id: personId, kind: "request_sent" });
    await call(rep, "log_activity", { person_id: personId, kind: "accepted" });
    const noDate = await call(rep, "complete_plan_step", {
      person_id: personId,
      outcome: "waiting",
    });
    expect(noDate.body.error).toMatch(/follow_up_date/);
    const date = addDaysIst(today(), 3);
    const waiting = await call(rep, "complete_plan_step", {
      person_id: personId,
      outcome: "waiting",
      follow_up_date: date,
      note: "Waiting for the demo date",
    });
    expect(obj(waiting.body.plan)).toMatchObject({
      step: 2,
      next_due: date,
      check_in: "Waiting for the demo date",
    });
    expect(await taskOn(1, personId)).toBeUndefined();
    expect((await taskOn(3, personId))?.detail).toMatch(/^Check-in: Waiting for the demo date/);

    const skipped = await call(rep, "complete_plan_step", {
      person_id: personId,
      outcome: "skipped",
      expected_step: 2,
    });
    expect(skipped.body.done).toBe("skipped");
    expect(obj(skipped.body.plan)).toMatchObject({ step: 3, check_in: null });
    expect(await touches(personId, "Message sent")).toHaveLength(0);
  });

  it("refuses a stale expected_step (a retry never completes two steps), other reps, past dates and no plan", async () => {
    const { personId } = await personOnPlan();
    await call(rep, "complete_plan_step", { person_id: personId, outcome: "skipped" });
    const stale = await call(rep, "complete_plan_step", {
      person_id: personId,
      outcome: "skipped",
      expected_step: 1,
    });
    expect(stale.isError).toBe(true);
    expect(stale.body.current_step).toBe(2);
    expect((await planOf(personId)).step).toBe(2);

    const denied = await call(other, "complete_plan_step", {
      person_id: personId,
      outcome: "skipped",
    });
    expect(denied.body.error).toMatch(/^Not allowed/);
    const past = await call(rep, "complete_plan_step", {
      person_id: personId,
      outcome: "waiting",
      follow_up_date: addDaysIst(today(), -1),
    });
    expect(past.body.error).toMatch(/past/);
    const bad = await call(rep, "complete_plan_step", { person_id: personId, outcome: "maybe" });
    expect(bad.body.error).toMatch(/^Invalid input/);

    const loose = await call(rep, "create_person", {
      full_name: "No Plan",
      company: "Nowhere",
      linkedin_url: "https://www.linkedin.com/in/no-plan",
    });
    const none = await call(rep, "complete_plan_step", { person_id: loose.body.person_id });
    expect(none.body.error).toMatch(/isn't on a plan/);
  });

  it("is audited as Claude", async () => {
    const { personId } = await personOnPlan();
    await call(rep, "complete_plan_step", {
      person_id: personId,
      outcome: "waiting",
      follow_up_date: addDaysIst(today(), 2),
    });
    const audit = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "PlanEnrolment"));
    expect(audit.some((a) => a.source === "mcp" && a.clientName === "Claude")).toBe(true);
  });
});

describe("update_person: nurture_until", () => {
  it("pauses the plan, refuses touches, hides them until the date, then a Nurture check-in; null ends it", async () => {
    const { personId } = await personOnPlan();
    const until = addDaysIst(today(), 10);
    const set = await call(rep, "update_person", { person_id: personId, nurture_until: until });
    expect(set.isError, JSON.stringify(set.body)).toBe(false);
    expect(set.body.plan_paused).toBe(true);
    expect((await planOf(personId)).status).toBe("Paused");
    const touch = await call(rep, "log_activity", {
      person_id: personId,
      kind: "sent",
      text: "Hi",
      override: true,
    });
    expect(touch.isError).toBe(true);
    expect(touch.body.error).toMatch(/Nurture/);
    for (const n of [0, 1, 9]) expect(await taskOn(n, personId)).toBeUndefined();
    expect((await taskOn(10, personId))?.kind).toBe("nurture");

    const past = await call(rep, "update_person", { person_id: personId, nurture_until: today() });
    expect(past.isError).toBe(true);
    const cleared = await call(rep, "update_person", { person_id: personId, nurture_until: null });
    expect(cleared.isError).toBe(false);
    const p = (await call(rep, "get_person", { person_id: personId })).body;
    expect(p.nurture_until).toBeNull();
    const denied = await call(other, "update_person", {
      person_id: personId,
      nurture_until: until,
    });
    expect(denied.body.error).toMatch(/^Not allowed/);
  });
});

describe("set_plan_step", () => {
  it("puts someone on step N with a date, resumes a paused plan, and checks the step", async () => {
    const { personId } = await personOnPlan();
    await call(rep, "update_person", {
      person_id: personId,
      nurture_until: addDaysIst(today(), 5),
    });
    await call(rep, "update_person", { person_id: personId, nurture_until: null });
    expect((await planOf(personId)).status).toBe("Paused");
    const due = addDaysIst(today(), 2);
    const set = await call(rep, "set_plan_step", {
      person_id: personId,
      step: 3,
      due_date: due,
      note: "Met at the conference",
    });
    expect(set.isError, JSON.stringify(set.body)).toBe(false);
    expect(obj(set.body.plan)).toMatchObject({ status: "Active", step: 3, next_due: due });
    expect((await taskOn(2, personId))?.detail).toMatch(/Met at the conference/);
    expect((await call(rep, "set_plan_step", { person_id: personId, step: 9 })).body.error).toMatch(
      /Pick a step from 1 to 3/,
    );
    expect(
      (await call(other, "set_plan_step", { person_id: personId, step: 1 })).body.error,
    ).toMatch(/^Not allowed/);
    const waiting = await call(rep, "set_plan_step", {
      person_id: personId,
      step: 2,
      due_date: addDaysIst(today(), 4),
      waiting_for_acceptance: true,
    });
    expect(obj(waiting.body.plan)).toMatchObject({ step: 2, waiting_for_acceptance: true });
  });
});

describe("update_plan", () => {
  it("changes one step as a new version and moves the people on it; checks permission and the step", async () => {
    const { personId, planId } = await personOnPlan();
    const r = await call(rep, "update_plan", {
      plan_id: planId,
      step: 2,
      script: "Hi {first name}, thanks for connecting!",
      wait_days: 5,
    });
    expect(r.isError, JSON.stringify(r.body)).toBe(false);
    expect(r.body).toMatchObject({ new_version: true, version: 2, people_moved: 1 });
    const list = rows((await call(rep, "list_plans", {})).body.plans).find((p) => p.id === planId)!;
    expect(rows(list.steps)[1].wait_days).toBe(5);
    const [e] = await env.t.db
      .select()
      .from(planEnrolment)
      .where(eq(planEnrolment.personId, personId));
    expect(e.version).toBe(2);
    const kept = await call(rep, "update_plan", {
      plan_id: planId,
      step: 3,
      script: "Last note",
      move_enrolled: false,
    });
    expect(kept.body).toMatchObject({ version: 3, people_moved: 0 });

    expect(
      (await call(rep, "update_plan", { plan_id: planId, step: 7, script: "x" })).body.error,
    ).toMatch(/3 steps/);
    expect((await call(rep, "update_plan", { plan_id: planId, step: 1 })).body.error).toMatch(
      /Nothing to change/,
    );
    expect(
      (await call(other, "update_plan", { plan_id: planId, step: 1, script: "x" })).body.error,
    ).toMatch(/^Not allowed/);
  });
});

describe("list_drafts and delete_draft", () => {
  it("lists your drafts newest first with what was sent; deletes one (audited), the sent message stays", async () => {
    const { personId } = await personOnPlan();
    const save = (label: string) =>
      call(rep, "save_draft", {
        person_id: personId,
        channel: "LinkedIn message",
        options: [{ label, text: `Hi Priya (${label})` }],
      });
    const first = await save("first");
    const second = await save("second");
    const listed = await call(rep, "list_drafts", { person_id: personId });
    expect(listed.isError, JSON.stringify(listed.body)).toBe(false);
    expect(listed.body.total).toBe(2);
    expect(rows(listed.body.drafts).map((d) => d.draft_id)).toEqual([
      second.body.draft_id,
      first.body.draft_id,
    ]);
    // Someone else's lead: not allowed.
    expect((await call(other, "list_drafts", { person_id: personId })).body.error).toMatch(
      /^Not allowed/,
    );

    const sent = await call(rep, "mark_draft_sent", {
      person_id: personId,
      draft_id: first.body.draft_id,
      option_index: 0,
      override: true,
    });
    expect(sent.isError, JSON.stringify(sent.body)).toBe(false);
    const after = rows((await call(rep, "list_drafts", { person_id: personId })).body.drafts);
    expect(rows(after.find((d) => d.draft_id === first.body.draft_id)!.sent)).toHaveLength(1);

    const del = await call(rep, "delete_draft", {
      person_id: personId,
      draft_id: first.body.draft_id,
    });
    expect(del.body.deleted).toBe(true);
    expect(
      await env.t.db
        .select()
        .from(deskEntry)
        .where(eq(deskEntry.id, str(first.body.draft_id))),
    ).toHaveLength(0);
    expect(
      await env.t.db
        .select()
        .from(activity)
        .where(eq(activity.fromDraftId, str(first.body.draft_id))),
    ).toHaveLength(1);
    const [audit] = await env.t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.recordId, str(first.body.draft_id)), eq(auditLog.action, "Deleted")));
    expect(audit.source).toBe("mcp");
    const again = await call(rep, "delete_draft", {
      person_id: personId,
      draft_id: first.body.draft_id,
    });
    expect(again.body.error).toMatch(/doesn't exist/);
  });
});

describe("set_outreach_target", () => {
  it("sets today's target for yourself (shown by get_today); Admins for others; reps can't; checks the day and persona", async () => {
    const set = await call(rep, "set_outreach_target", { target: 7 });
    expect(set.isError, JSON.stringify(set.body)).toBe(false);
    const today1 = obj((await call(rep, "get_today", {})).body.outreach);
    expect(today1).toMatchObject({ target: 7, left: 7 });
    const changed = await call(rep, "set_outreach_target", { target: 9 });
    expect(changed.body.target).toBe(9);

    expect(
      (await call(other, "set_outreach_target", { target: 3, user_id: rep.actor.id })).body.error,
    ).toMatch(/^Not allowed/);
    const byAdmin = await call(admin, "set_outreach_target", {
      target: 4,
      user_id: other.actor.id,
      date: addDaysIst(today(), 1),
    });
    expect(byAdmin.isError, JSON.stringify(byAdmin.body)).toBe(false);
    expect(
      (await call(rep, "set_outreach_target", { target: 3, date: addDaysIst(today(), -1) })).body
        .error,
    ).toMatch(/today or a later day/);
    expect(
      (await call(rep, "set_outreach_target", { target: 3, persona_id: "nope" })).body.error,
    ).toMatch(/persona/);
    expect((await call(rep, "set_outreach_target", { target: 9999 })).body.error).toMatch(
      /^Invalid input/,
    );
  });
});

const str = (v: unknown) => v as string;
