// MCP tools for people (F31): search, read one, create, update, research.
// Every change goes through the same server functions as the app's buttons.
import { and, asc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { company, deskEntry, person } from "@/lib/db/schema";
import { normaliseLinkedInUrl } from "@/lib/linkedin";
import { assertCan } from "@/lib/permissions";
import { todayIst } from "@/lib/time";
import { personSchema, type PersonInput } from "@/lib/validation/leads";
import { threadOf } from "../../conversation";
import { setBrief } from "../../ai/desk";
import { createPersonTx, getPerson, listPeople, updatePerson } from "../../leads/people";
import { savePersonResearch } from "../../leads/research";
import { planState, setNurture, touchHistory } from "../../plans/enrolment";
import { nextFollowUpFor } from "../../today";
import { NEXT_STEP_LABEL } from "../../content/milestones";
import { listShareLinks } from "../../content/share";
import { McpUserError, pageUrl, type McpCaller } from "../context";
import { findByClientRef, stampClientRef } from "../idempotency";
import type {
  createPersonInput,
  getPersonInput,
  saveResearchInput,
  searchPeopleInput,
  updatePersonInput,
} from "../schemas";

const offsetOf = (cursor?: string) => {
  const n = cursor ? Number.parseInt(cursor, 10) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export async function searchPeople(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof searchPeopleInput>,
  now = new Date(),
) {
  assertCan(caller.actor, "record.view");
  const owner = input.owner ?? "me";
  const limit = input.limit ?? 25;
  const offset = offsetOf(input.cursor);
  const { rows, total } = await listPeople(
    db,
    {
      mine: owner === "me",
      viewerId: caller.actor.id,
      ownerId: owner !== "me" && owner !== "anyone" ? owner : undefined,
      q: input.query?.trim() || undefined,
      stage: input.stage,
      currentTool: input.current_tool,
      replied: input.replied,
      noResearch: input.no_research,
      dueBy: input.due_today ? todayIst(now) : undefined,
      sort: input.due_today ? "next" : "name",
    },
    { limit, offset, now },
  );
  return {
    people: rows.map((r) => ({
      id: r.id,
      name: r.fullName,
      title: r.title,
      company: r.companyName,
      stage: r.stage,
      owner: r.ownerName,
      current_tool: r.currentTool,
      do_not_contact: r.doNotContact,
      next_action: r.nextAction,
      next_action_date: r.nextActionDate,
      plan: r.planName ? { name: r.planName, status: r.planStatus, step: r.planStep } : null,
      linkedin_url: r.linkedinUrl,
      email: r.email,
      updated_at: r.updatedAt.toISOString(),
    })),
    total,
    next_cursor: offset + rows.length < total ? String(offset + rows.length) : null,
  };
}

const TOUCH_KINDS = new Set(["request", "message", "call"]);

export async function getPersonTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof getPersonInput>,
  now = new Date(),
) {
  assertCan(caller.actor, "record.view");
  const p = await getPerson(db, input.person_id);
  if (!p) throw new McpUserError("That person doesn't exist.");
  const today = todayIst(now);
  const [state, thread, desk, history, shared] = await Promise.all([
    planState(db, p.id, today),
    threadOf(db, p.id),
    // Desk instructions and drafts are the rep's own (as on the Outreach Desk).
    db
      .select()
      .from(deskEntry)
      .where(and(eq(deskEntry.personId, p.id), eq(deskEntry.userId, caller.actor.id)))
      .orderBy(asc(deskEntry.createdAt)),
    touchHistory(db, p.id),
    // Content shared (F32 phase 4, D-075).
    listShareLinks(db, { personId: p.id, limit: 50 }),
  ]);
  const next = await nextFollowUpFor(db, p, state);
  const touches = history.filter((h) => TOUCH_KINDS.has(h.kind));
  const items = [
    ...thread.map((t) => ({
      type: "activity" as const,
      id: t.id,
      at: t.at.toISOString(),
      kind: t.type,
      side: t.side,
      channel: t.channel,
      text: t.content,
      reply_type: t.replyType,
      by: t.userName,
    })),
    ...desk.map((d) => ({
      type: d.kind === "draft" ? ("draft" as const) : ("instruction" as const),
      id: d.id,
      at: d.createdAt.toISOString(),
      channel: d.channel,
      task: d.task,
      text: d.content,
      options: d.options,
      tip: d.tip,
      warning: d.warning,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return {
    id: p.id,
    name: p.fullName,
    title: p.title,
    company: p.companyName ? { id: p.companyId, name: p.companyName } : null,
    stage: p.stage,
    lost_reason: p.lostReason,
    owner: { id: p.ownerId, name: p.ownerName },
    persona: p.personaName,
    level: p.level,
    seniority: p.seniority,
    market: p.market,
    linkedin_url: p.linkedinUrl,
    email: p.email,
    phone: p.phone,
    do_not_contact: p.doNotContact,
    dnc_reason: p.dncReason,
    nurture_until: p.nurtureUntil,
    current_tool: p.currentTool,
    research: p.research,
    brief: p.brief,
    notes: p.notes,
    external_ref: p.externalRef,
    plan: state
      ? {
          id: state.plan.id,
          name: state.plan.name,
          status: state.enrolment.status,
          step: state.enrolment.currentStep,
          steps: state.steps.length,
          step_channel: state.step ? (state.taskName ?? state.channel) : null,
          next_due: state.enrolment.nextDueDate,
          waiting_for_acceptance: state.enrolment.waitingForAcceptance,
          check_in: state.enrolment.checkInNote,
        }
      : null,
    touches: touches.length,
    last_touch: touches.length ? touches[touches.length - 1].date : null,
    next_step: next
      ? { what: next.what, due: next.date, source: next.source, overdue: next.date < today }
      : null,
    thread: items,
    content_shared: shared.map((l) => ({
      link_id: l.id,
      token: l.token,
      url: l.url,
      asset_id: l.assetCode,
      title: l.assetTitle,
      shared_at: l.createdAt.toISOString(),
      shared_by: l.createdByName,
      active: l.isActive && !l.expired,
      opens: l.stats.opens,
      viewers: l.stats.viewers,
      furthest_step: l.stats.maxStep,
      steps: l.stats.stepCount,
      completed: l.stats.completed,
      rating: l.stats.rating,
      next_step: l.stats.nextStep ? NEXT_STEP_LABEL[l.stats.nextStep] : null,
      last_opened_at: l.stats.lastOpenedAt?.toISOString() ?? null,
    })),
    link: pageUrl(`/people/${p.id}`),
    updated_at: p.updatedAt.toISOString(),
  };
}

/** The app's person form values from a stored person (for partial updates). */
function formValues(p: NonNullable<Awaited<ReturnType<typeof getPerson>>>): PersonInput {
  return {
    fullName: p.fullName,
    title: p.title,
    linkedinUrl: p.linkedinUrl,
    salesNavUrl: p.salesNavUrl,
    companyName: p.companyName ?? "",
    officeId: p.officeId,
    personaId: p.personaId,
    level: p.level,
    accountFilterId: p.accountFilterId,
    market: p.market,
    ownerId: p.ownerId,
    stage: p.stage,
    lostReason: p.lostReason,
    openerTemplateId: p.openerTemplateId,
    nextAction: p.nextAction,
    nextActionDate: p.nextActionDate,
    notes: p.notes,
    phone: p.phone,
    email: p.email,
    seniority: p.seniority,
    doNotContact: p.doNotContact,
    dncReason: p.dncReason,
  };
}

type PersonPatch = Partial<z.infer<typeof updatePersonInput>>;

/** Only the fields Claude sent (undefined = leave as it is). */
function patchValues(i: PersonPatch): Partial<PersonInput> {
  const out: Partial<PersonInput> = {};
  const set = <K extends keyof PersonInput>(k: K, v: PersonInput[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set("fullName", i.full_name);
  set("title", i.title);
  set("companyName", i.company);
  set("linkedinUrl", i.linkedin_url);
  set("email", i.email);
  set("phone", i.phone);
  set("stage", i.stage);
  set("lostReason", i.lost_reason);
  set("personaId", i.persona_id);
  set("level", i.level);
  set("seniority", i.seniority);
  set("market", i.market);
  set("ownerId", i.owner_id);
  set("notes", i.notes);
  set("nextAction", i.next_action);
  set("nextActionDate", i.next_action_date);
  set("doNotContact", i.do_not_contact);
  set("dncReason", i.dnc_reason);
  return out;
}

/** The person already in Sales Hub: same LinkedIn profile, same email, or same name at the company. */
export async function findExistingPerson(
  db: Db,
  i: { full_name: string; company: string; linkedin_url?: string | null; email?: string | null },
) {
  if (i.linkedin_url) {
    const r = normaliseLinkedInUrl(i.linkedin_url);
    if (r.ok) {
      const [row] = await db
        .select({ id: person.id })
        .from(person)
        .where(eq(person.linkedinUrlNormalised, r.normalised));
      if (row) return { id: row.id, matchedOn: "linkedin_url" };
    }
  }
  if (i.email) {
    const [row] = await db
      .select({ id: person.id })
      .from(person)
      .where(sql`lower(${person.email}) = ${i.email.trim().toLowerCase()}`);
    if (row) return { id: row.id, matchedOn: "email" };
  }
  const [row] = await db
    .select({ id: person.id })
    .from(person)
    .innerJoin(company, eq(company.id, person.companyId))
    .where(
      and(
        sql`lower(trim(${person.fullName})) = ${i.full_name.trim().toLowerCase()}`,
        sql`lower(trim(${company.name})) = ${i.company.trim().toLowerCase()}`,
      ),
    );
  return row ? { id: row.id, matchedOn: "name_and_company" } : null;
}

export async function createPersonTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof createPersonInput>,
) {
  assertCan(caller.actor, "lead.create");
  const already = await findByClientRef(db, "person", caller.actor.id, input.client_ref);
  if (already) return { person_id: already, duplicate: true, link: pageUrl(`/people/${already}`) };

  const existing = await findExistingPerson(db, input);
  if (existing) {
    return {
      person_id: existing.id,
      existing: true,
      matched_on: existing.matchedOn,
      message: "This person is already in Sales Hub; nothing was created.",
      link: pageUrl(`/people/${existing.id}`),
    };
  }
  const data = personSchema.parse({
    ...patchValues(input),
    stage: input.stage ?? "Prospect",
  } satisfies Partial<PersonInput>);
  const row = await db.transaction((tx) => createPersonTx(tx, caller.actor, data));
  const personId = await stampClientRef(db, "person", row.id, caller.actor.id, input.client_ref);
  if (input.current_tool) {
    await savePersonResearch(db, caller.actor, personId, { currentTool: input.current_tool });
  }
  if (input.brief) await setBrief(db, caller.actor, personId, input.brief);
  return { person_id: personId, created: true, link: pageUrl(`/people/${personId}`) };
}

export async function updatePersonTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof updatePersonInput>,
) {
  const p = await getPerson(db, input.person_id);
  if (!p) throw new McpUserError("That person doesn't exist.");
  assertCan(caller.actor, "lead.edit", p);
  const patch = patchValues(input);
  const changed: string[] = [];
  if (Object.keys(patch).length > 0) {
    if (!p.companyName && !patch.companyName) {
      throw new McpUserError("This person has no company yet: send company too.");
    }
    const data = personSchema.parse({ ...formValues(p), ...patch });
    await updatePerson(db, caller.actor, p.id, data);
    changed.push(
      ...Object.keys(input).filter(
        (k) => k !== "person_id" && k !== "current_tool" && k !== "brief" && k !== "nurture_until",
      ),
    );
  }
  let nurture: { paused: boolean } | null = null;
  if (input.nurture_until !== undefined) {
    nurture = await setNurture(db, caller.actor, p.id, input.nurture_until ?? null);
    changed.push("nurture_until");
  }
  if (input.current_tool !== undefined) {
    await savePersonResearch(db, caller.actor, p.id, { currentTool: input.current_tool });
    changed.push("current_tool");
  }
  if (input.brief !== undefined) {
    await setBrief(db, caller.actor, p.id, input.brief ?? "");
    changed.push("brief");
  }
  if (changed.length === 0) throw new McpUserError("Nothing to change: send at least one field.");
  return {
    person_id: p.id,
    updated: changed,
    ...(nurture?.paused ? { plan_paused: true } : {}),
    link: pageUrl(`/people/${p.id}`),
  };
}

export async function saveResearchTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof saveResearchInput>,
) {
  const after = await savePersonResearch(db, caller.actor, input.person_id, {
    research: input.research,
    currentTool: input.current_tool ?? undefined,
  });
  return {
    person_id: after.id,
    current_tool: after.currentTool,
    researched_at: after.research?.researched_at ?? null,
    link: pageUrl(`/people/${after.id}`),
  };
}
