// People (F02): the shared, de-duplicated lead list. Every change checks the shared permission
// rules and is audited in the same transaction.
import { unlinkPersonContent } from "@/server/content/unlink";
import { stampFollowUp } from "./follow-up";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { writeAudit } from "@/lib/audit";
import { officeForPerson } from "./offices";
import { notifyOwnerChange } from "./ownership";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { Stage } from "@/lib/db/enums";
import {
  accountFilter,
  activity,
  aiChat,
  aiChatMessage,
  deskEntry,
  linkedinEmail,
  booking,
  company,
  person,
  persona,
  plan,
  planEnrolment,
  template,
  user,
  companyOffice,
} from "@/lib/db/schema";
import { normaliseLinkedInUrl } from "@/lib/linkedin";
import { stopPlanTx } from "../plans/enrolment";
import { assertCan, can, type Actor } from "@/lib/permissions";
import { addDaysIst, istDayRange, istWeekRange, toIstDate, todayIst } from "@/lib/time";
import type { PersonData } from "@/lib/validation/leads";
import { assertActiveOwner, LeadError, resolveCompanyByName } from "./companies";
import { followUpMovesPlan } from "../plans/sync";

type PersonRow = typeof person.$inferSelect;

function personAudit(row: PersonRow) {
  const {
    id: _i,
    createdAt: _c,
    updatedAt: _u,
    createdBy: _b,
    linkedinUrlNormalised: _n,
    ...rest
  } = row;
  return rest;
}

/**
 * The PRD's "Already added by {owner}" refusal, with a link to the existing person. Checked on
 * the LinkedIn profile, or on the email when there's no profile (D-043).
 */
async function assertNotDuplicate(
  tx: DbOrTx,
  key: { normalised: string | null; email: string | null },
  exceptId?: string,
) {
  const where = key.normalised
    ? eq(person.linkedinUrlNormalised, key.normalised)
    : key.email
      ? sql`lower(${person.email}) = ${key.email.toLowerCase()} and ${person.linkedinUrlNormalised} is null`
      : null;
  if (!where) return;
  const [existing] = await tx
    .select({ id: person.id, ownerName: user.name })
    .from(person)
    .leftJoin(user, eq(user.id, person.ownerId))
    .where(where);
  if (existing && existing.id !== exceptId) {
    throw new LeadError(
      `Already added by ${existing.ownerName ?? "someone"}.`,
      `/people/${existing.id}`,
    );
  }
}

function normalised(url: string | null) {
  if (!url) return null;
  const r = normaliseLinkedInUrl(url);
  if (!r.ok) throw new LeadError(r.error);
  return r.normalised;
}

/** The opener template's A/B/C version is stored with the person (for template stats). */
async function openerVersion(tx: DbOrTx, templateId: string | null) {
  if (!templateId) return null;
  const [row] = await tx
    .select({ version: template.version })
    .from(template)
    .where(eq(template.id, templateId));
  if (!row) throw new LeadError("That template doesn't exist.");
  return row.version;
}

async function logStageChange(tx: DbOrTx, actor: Actor, row: PersonRow, from: Stage) {
  await tx.insert(activity).values({
    personId: row.id,
    companyId: row.companyId,
    userId: actor.id,
    createdBy: actor.id,
    occurredAt: new Date(),
    type: "Stage change",
    channel: "LinkedIn",
    content: `${from} → ${row.stage}${row.lostReason ? ` (${row.lostReason})` : ""}`,
    toStage: row.stage,
  });
}

function columnsFrom(data: PersonData, before?: PersonRow) {
  const { companyName: _c, ownerId: _o, ...fields } = data;
  // Do not contact: the date it was set is kept until it's switched off (v2, F02).
  const dncDate = data.doNotContact ? (before?.doNotContact ? before.dncDate : todayIst()) : null;
  return {
    ...fields,
    market: fields.market ?? "India",
    dncReason: data.doNotContact ? data.dncReason : null,
    dncDate,
  };
}

export async function createPerson(db: Db, actor: Actor, data: PersonData) {
  assertCan(actor, "lead.create");
  return db.transaction((tx) => createPersonTx(tx, actor, data));
}

/** Adds a person inside a transaction the caller already holds (also used by bookings, F22). */
export async function createPersonTx(
  tx: DbOrTx,
  actor: Actor,
  data: PersonData,
  auditExtra: Record<string, unknown> = {},
) {
  assertCan(actor, "lead.create");
  const norm = normalised(data.linkedinUrl);
  await assertNotDuplicate(tx, { normalised: norm, email: data.email });

  let ownerId = actor.id;
  if (data.ownerId && data.ownerId !== actor.id) {
    assertCan(actor, "lead.reassign");
    await assertActiveOwner(tx, data.ownerId);
    ownerId = data.ownerId;
  }
  const companyId = data.companyName
    ? (await resolveCompanyByName(tx, actor, data.companyName, ownerId)).id
    : null;
  // F28: the office must be one of the company's offices.
  const officeId = await officeForPerson(tx, data.officeId, companyId);

  const [row] = await tx
    .insert(person)
    .values({
      ...columnsFrom(data),
      // When the first follow-up was set, so a plan started later goes ahead of it (D-060).
      ...stampFollowUp({}, columnsFrom(data)),
      linkedinUrlNormalised: norm,
      companyId,
      officeId,
      ownerId,
      openerTemplateVersion: await openerVersion(tx, data.openerTemplateId),
      createdBy: actor.id,
    })
    .returning();
  await writeAudit(tx, {
    userId: actor.id,
    entityType: "Person",
    recordId: row.id,
    recordName: row.fullName,
    action: "Created",
    after: { ...personAudit(row), ...auditExtra },
  });
  return row;
}

export async function loadPerson(tx: DbOrTx, id: string) {
  const [row] = await tx.select().from(person).where(eq(person.id, id));
  if (!row) throw new LeadError("That person doesn't exist.");
  return row;
}

export async function updatePerson(db: Db, actor: Actor, id: string, data: PersonData) {
  return db.transaction(async (tx) => {
    const before = await loadPerson(tx, id);
    assertCan(actor, "lead.edit", before);
    const norm = normalised(data.linkedinUrl);
    await assertNotDuplicate(tx, { normalised: norm, email: data.email }, id);

    let ownerId = before.ownerId;
    if (data.ownerId && data.ownerId !== before.ownerId) {
      assertCan(actor, "lead.reassign");
      await assertActiveOwner(tx, data.ownerId);
      ownerId = data.ownerId;
    }
    const companyId = data.companyName
      ? (await resolveCompanyByName(tx, actor, data.companyName, ownerId)).id
      : null;
    // F28: an office from another company is refused; a new company clears the old office.
    const officeId = await officeForPerson(tx, data.officeId, companyId, before.officeId);

    const [after] = await tx
      .update(person)
      .set({
        ...columnsFrom(data, before),
        ...stampFollowUp(before, columnsFrom(data, before)),
        linkedinUrlNormalised: norm,
        companyId,
        officeId,
        ownerId,
        openerTemplateVersion:
          data.openerTemplateId === before.openerTemplateId
            ? before.openerTemplateVersion
            : await openerVersion(tx, data.openerTemplateId),
      })
      .where(eq(person.id, id))
      .returning();

    // One follow-up per person: a new date moves their active plan too (D-061).
    if (after.nextActionDate !== before.nextActionDate) {
      await followUpMovesPlan(tx, actor, id, after.nextActionDate);
    }
    // PRD: changing the stage manually logs a "Stage change" activity.
    if (after.stage !== before.stage) await logStageChange(tx, actor, after, before.stage);
    // Do not contact overrides everything: it stops the person's plan (F17, guardrail 8).
    if (after.doNotContact && !before.doNotContact) {
      await stopPlanTx(tx, actor, id, "Do not contact", new Date());
    }

    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: id,
      recordName: after.fullName,
      action: ownerId !== before.ownerId ? "Reassigned" : "Updated",
      before: personAudit(before),
      after: personAudit(after),
    });
    // F28 (D-054): the previous and the new owner are told.
    await notifyOwnerChange(
      tx,
      actor,
      { kind: "person", name: after.fullName, link: `/people/${id}` },
      before.ownerId,
      ownerId,
    );
    return after;
  });
}

/**
 * Admins delete a person, with their activities and plan history (the audit log keeps a copy of
 * the record). Saved reports keep their numbers.
 */
export async function deletePerson(db: Db, actor: Actor, id: string) {
  assertCan(actor, "lead.delete");
  return db.transaction(async (tx) => {
    const before = await loadPerson(tx, id);
    const acts = await tx
      .delete(activity)
      .where(eq(activity.personId, id))
      .returning({ id: activity.id });
    await tx.delete(planEnrolment).where(eq(planEnrolment.personId, id));
    // Bookings stay on the calendar, unlinked (F22); their AI chats (F23) go.
    await tx.update(booking).set({ personId: null }).where(eq(booking.personId, id));
    const chats = tx.select({ id: aiChat.id }).from(aiChat).where(eq(aiChat.personId, id));
    await tx.delete(aiChatMessage).where(inArray(aiChatMessage.chatId, chats));
    await tx.delete(aiChat).where(eq(aiChat.personId, id));
    // Outreach Desk drafts go too; LinkedIn emails read stay, unlinked (D-066).
    await tx.delete(deskEntry).where(eq(deskEntry.personId, id));
    await tx.update(linkedinEmail).set({ personId: null }).where(eq(linkedinEmail.personId, id));
    // Content Library history stays, unlinked; their share links are switched off (D-075).
    const content = await unlinkPersonContent(tx, id);
    await tx.delete(person).where(eq(person.id, id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: id,
      recordName: before.fullName,
      action: "Deleted",
      before: personAudit(before),
      after: { activitiesDeleted: acts.length, ...content },
    });
    return before;
  });
}

/** Anyone can add a note to anyone's lead (PRD); it's a "Meeting note" on the timeline. */
export async function addNote(db: Db, actor: Actor, personId: string, text: string) {
  assertCan(actor, "lead.addNote");
  return db.transaction(async (tx) => {
    const target = await loadPerson(tx, personId);
    const [row] = await tx
      .insert(activity)
      .values({
        personId,
        companyId: target.companyId,
        userId: actor.id,
        createdBy: actor.id,
        occurredAt: new Date(),
        type: "Meeting note",
        channel: "LinkedIn",
        content: text,
      })
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Activity",
      recordId: row.id,
      recordName: `Note on ${target.fullName}`,
      action: "Created",
      after: { type: row.type, content: row.content, person: target.fullName },
    });
    return row;
  });
}

/** Admin: give several people a new owner; each gets its own "Reassigned" audit entry. */
export async function reassignPeople(db: Db, actor: Actor, ids: string[], ownerId: string) {
  assertCan(actor, "lead.reassign");
  if (ids.length === 0) return 0;
  return db.transaction(async (tx) => {
    await assertActiveOwner(tx, ownerId);
    const rows = await tx.select().from(person).where(inArray(person.id, ids));
    let changed = 0;
    for (const row of rows) {
      if (row.ownerId === ownerId) continue;
      await tx.update(person).set({ ownerId }).where(eq(person.id, row.id));
      await writeAudit(tx, {
        userId: actor.id,
        entityType: "Person",
        recordId: row.id,
        recordName: row.fullName,
        action: "Reassigned",
        before: { ownerId: row.ownerId },
        after: { ownerId },
      });
      await notifyOwnerChange(
        tx,
        actor,
        { kind: "person", name: row.fullName, link: `/people/${row.id}` },
        row.ownerId,
        ownerId,
      );
      changed += 1;
    }
    return changed;
  });
}

// --- Reading -------------------------------------------------------------------------------

export type NextActionBucket = "overdue" | "today" | "week" | "backlog";

export const PEOPLE_SORTS = [
  { value: "name", label: "Name A–Z" },
  { value: "name_desc", label: "Name Z–A" },
  { value: "next", label: "Next action date" },
  { value: "activity", label: "Recent activity first" },
  { value: "activity_old", label: "Oldest activity first" },
  { value: "created", label: "Newest added first" },
  { value: "created_old", label: "Oldest added first" },
  { value: "backlog", label: "Backlog first" },
] as const;
export type PeopleSort = (typeof PEOPLE_SORTS)[number]["value"];

/** Activity filters on People (D-055). */
export const PEOPLE_ACTIVITY = [
  { value: "today", label: "Active today" },
  { value: "recent", label: "Active in the last 7 days" },
  { value: "quiet", label: "No activity in 30 days" },
  { value: "never", label: "Nothing logged yet" },
] as const;
export type PeopleActivity = (typeof PEOPLE_ACTIVITY)[number]["value"];

export type PeopleFilters = {
  mine?: boolean;
  viewerId?: string;
  q?: string;
  ownerId?: string;
  personaId?: string;
  level?: string;
  accountFilterId?: string;
  stage?: string;
  market?: string;
  next?: NextActionBucket;
  activity?: PeopleActivity;
  /** On a plan (Active or Paused) or not. */
  plan?: "on" | "off";
  sort?: PeopleSort;
  /** For "Backlog only" (D-043) and "Backlog first": the people with a backlog, from the page. */
  backlogIds?: string[];
  // MCP connector (F31): their survey tool; ever replied; no research yet; follow-up due by.
  currentTool?: string;
  replied?: boolean;
  noResearch?: boolean;
  dueBy?: string;
};

/** When the person's latest real activity happened (plan and stage events don't count). */
const lastActivityAt = sql`(select max(a.occurred_at) from activity a where a.person_id = ${person.id} and a.type not in ('Plan change', 'Stage change'))`;

const CLOSED: Stage[] = ["Paid", "Lost"];

export function peopleWhere(f: PeopleFilters, now = new Date()): SQL | undefined {
  const parts: SQL[] = [];
  if (f.mine && f.viewerId) parts.push(eq(person.ownerId, f.viewerId));
  else if (f.ownerId) parts.push(eq(person.ownerId, f.ownerId));
  if (f.personaId) parts.push(eq(person.personaId, f.personaId));
  if (f.level) parts.push(eq(person.level, f.level as "Leader" | "Practitioner"));
  if (f.accountFilterId) parts.push(eq(person.accountFilterId, f.accountFilterId));
  if (f.stage) parts.push(eq(person.stage, f.stage as Stage));
  if (f.market) parts.push(sql`lower(${person.market}) = lower(${f.market})`);
  if (f.q) {
    const pattern = `%${f.q.toLowerCase().replace(/[%_\\]/g, "")}%`;
    parts.push(
      or(
        sql`lower(${person.fullName}) like ${pattern}`,
        sql`lower(coalesce(${person.title}, '')) like ${pattern}`,
        sql`lower(coalesce(${company.name}, '')) like ${pattern}`,
        sql`lower(coalesce(${person.currentTool}, '')) like ${pattern}`,
      )!,
    );
  }
  if (f.currentTool) parts.push(eq(person.currentTool, f.currentTool as "Unknown"));
  if (f.replied !== undefined) {
    const replied = sql`exists (select 1 from activity r where r.person_id = ${person.id} and r.type = 'Reply received')`;
    parts.push(f.replied ? replied : sql`not ${replied}`);
  }
  if (f.noResearch) parts.push(sql`${person.research} is null`);
  if (f.dueBy) {
    parts.push(notInArray(person.stage, CLOSED));
    parts.push(sql`${person.nextActionDate} is not null`);
    parts.push(sql`${person.nextActionDate} <= ${f.dueBy}`);
  }
  if (f.activity === "never") parts.push(sql`${lastActivityAt} is null`);
  // Something done with them today, IST (D-057).
  if (f.activity === "today") {
    parts.push(sql`${lastActivityAt} >= ${istDayRange(todayIst(now)).start.getTime()}`);
  }
  if (f.activity === "quiet") {
    parts.push(sql`coalesce(${lastActivityAt}, 0) < ${now.getTime() - 30 * 86_400_000}`);
  }
  if (f.activity === "recent") {
    parts.push(sql`${lastActivityAt} >= ${now.getTime() - 7 * 86_400_000}`);
  }
  if (f.plan) {
    const live = sql`exists (select 1 from plan_enrolment e where e.person_id = ${person.id} and e.status in ('Active', 'Paused'))`;
    parts.push(f.plan === "on" ? live : sql`not ${live}`);
  }
  if (f.next) {
    const today = todayIst(now);
    parts.push(notInArray(person.stage, CLOSED));
    if (f.next === "overdue") parts.push(lt(person.nextActionDate, today));
    if (f.next === "backlog") {
      parts.push(f.backlogIds?.length ? inArray(person.id, f.backlogIds) : sql`0`);
    }
    if (f.next === "today") parts.push(eq(person.nextActionDate, today));
    if (f.next === "week") {
      const week = istWeekRange(now);
      parts.push(gte(person.nextActionDate, toIstDate(week.start)));
      parts.push(lt(person.nextActionDate, addDaysIst(toIstDate(week.start), 7)));
    }
  }
  return parts.length ? and(...parts) : undefined;
}

const owner = alias(user, "owner");

function peopleQuery(db: DbOrTx) {
  return (
    db
      .select({
        id: person.id,
        fullName: person.fullName,
        title: person.title,
        linkedinUrl: person.linkedinUrl,
        salesNavUrl: person.salesNavUrl,
        companyId: person.companyId,
        companyName: company.name,
        companyStatus: company.status,
        personaId: person.personaId,
        personaName: persona.name,
        level: person.level,
        accountFilterCode: accountFilter.code,
        market: person.market,
        ownerId: person.ownerId,
        ownerName: owner.name,
        stage: person.stage,
        planName: plan.name,
        planStatus: planEnrolment.status,
        planStep: planEnrolment.currentStep,
        doNotContact: person.doNotContact,
        nextAction: person.nextAction,
        nextActionDate: person.nextActionDate,
        lostReason: person.lostReason,
        converted: person.converted,
        currentTool: person.currentTool,
        email: person.email,
        updatedAt: person.updatedAt,
      })
      .from(person)
      .leftJoin(company, eq(company.id, person.companyId))
      .leftJoin(persona, eq(persona.id, person.personaId))
      .leftJoin(accountFilter, eq(accountFilter.id, person.accountFilterId))
      .leftJoin(owner, eq(owner.id, person.ownerId))
      // At most one live plan per person (database rule), so this never duplicates rows.
      .leftJoin(
        planEnrolment,
        and(
          eq(planEnrolment.personId, person.id),
          inArray(planEnrolment.status, ["Active", "Paused"]),
        ),
      )
      .leftJoin(plan, eq(plan.id, planEnrolment.planId))
  );
}

export async function listPeople(
  db: DbOrTx,
  f: PeopleFilters,
  {
    limit = 50,
    offset = 0,
    now = new Date(),
  }: { limit?: number; offset?: number; now?: Date } = {},
) {
  const where = peopleWhere(f, now);
  const [rows, [{ n }]] = await Promise.all([
    peopleQuery(db)
      .where(where)
      .orderBy(...peopleOrder(f))
      .limit(limit)
      .offset(offset),
    db
      .select({ n: count() })
      .from(person)
      .leftJoin(company, eq(company.id, person.companyId))
      .where(where),
  ]);
  return { rows, total: n };
}

/** The People list order (D-055): A–Z by default; ties fall back to the name. */
function peopleOrder(f: PeopleFilters): SQL[] {
  const name = sql`lower(${person.fullName})`;
  switch (f.sort ?? "name") {
    case "name_desc":
      return [desc(name)];
    case "next":
      return [sql`${person.nextActionDate} is null`, asc(person.nextActionDate), asc(name)];
    case "activity":
      return [sql`${lastActivityAt} is null`, sql`${lastActivityAt} desc`, asc(name)];
    case "activity_old":
      return [sql`${lastActivityAt} is null`, sql`${lastActivityAt} asc`, asc(name)];
    case "created":
      return [desc(person.createdAt), asc(name)];
    case "created_old":
      return [asc(person.createdAt), asc(name)];
    case "backlog":
      return [
        f.backlogIds?.length ? sql`${inArray(person.id, f.backlogIds)} desc` : sql`0`,
        sql`${person.nextActionDate} is null`,
        asc(person.nextActionDate),
        asc(name),
      ];
    default:
      return [asc(name)];
  }
}

export async function getPerson(db: DbOrTx, id: string) {
  const [row] = await peopleQuery(db).where(eq(person.id, id));
  if (!row) return null;
  const [full] = await db.select().from(person).where(eq(person.id, id));
  // F28: their office, and who added them.
  const [extra] = await db
    .select({ officeName: companyOffice.name, addedByName: user.name })
    .from(person)
    .leftJoin(companyOffice, eq(companyOffice.id, person.officeId))
    .leftJoin(user, eq(user.id, person.createdBy))
    .where(eq(person.id, id));
  return {
    ...row,
    ...full,
    companyName: row.companyName,
    personaName: row.personaName,
    ownerName: row.ownerName,
    officeName: extra?.officeName ?? null,
    addedByName: extra?.addedByName ?? null,
  };
}

/** "Done checking": clears the Check details flag a booking left (D-043). Audited. */
export async function clearReviewNote(db: Db, actor: Actor, id: string) {
  return db.transaction(async (tx) => {
    const before = await loadPerson(tx, id);
    assertCan(actor, "lead.edit", before);
    if (!before.reviewNote) return before;
    const [after] = await tx
      .update(person)
      .set({ reviewNote: null })
      .where(eq(person.id, id))
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Person",
      recordId: id,
      recordName: after.fullName,
      action: "Updated",
      before: { reviewNote: before.reviewNote },
      after: { reviewNote: null },
    });
    return after;
  });
}

/** Every activity on one person, newest first. */
export async function personTimeline(db: DbOrTx, id: string) {
  return db
    .select({
      id: activity.id,
      occurredAt: activity.occurredAt,
      type: activity.type,
      channel: activity.channel,
      content: activity.content,
      replyType: activity.replyType,
      userName: user.name,
    })
    .from(activity)
    .leftJoin(user, eq(user.id, activity.userId))
    .where(eq(activity.personId, id))
    .orderBy(desc(activity.occurredAt));
}

/** Distinct markets for the filter dropdown. */
export async function marketChoices(db: DbOrTx) {
  const rows = await db
    .selectDistinct({ market: person.market })
    .from(person)
    .where(ne(person.market, ""))
    .orderBy(asc(person.market));
  return rows.map((r) => r.market).filter((m): m is string => Boolean(m));
}

/** Everything the CSV export needs, for the current filters (up to 10,000 rows). */
export async function peopleForExport(db: DbOrTx, f: PeopleFilters) {
  return peopleQuery(db).where(peopleWhere(f)).orderBy(asc(person.fullName)).limit(10_000);
}

/** Who may log outreach on this lead (owner or Admin); others see "claimed by". */
export function canLogOutreach(actor: Actor, ownerId: string) {
  return can(actor, "lead.edit", { ownerId });
}

/** Reads People filters from the page address. Users default to "My leads", Admins to "All". */
export function parsePeopleFilters(
  params: Record<string, string | string[] | undefined>,
  viewer: { id: string; role: string },
): PeopleFilters {
  const one = (k: string) => {
    const v = params[k];
    const s = (Array.isArray(v) ? v[0] : v)?.trim();
    return s ? s.slice(0, 200) : undefined;
  };
  const view = one("view") ?? (viewer.role === "Admin" ? "all" : "mine");
  const next = one("next");
  const sort = one("sort");
  const activity = one("activity");
  const planned = one("plan");
  return {
    mine: view === "mine",
    viewerId: viewer.id,
    q: one("q"),
    ownerId: view === "mine" ? undefined : one("owner"),
    personaId: one("persona"),
    level: one("level"),
    accountFilterId: one("filter"),
    stage: one("stage"),
    market: one("market"),
    next:
      next === "overdue" || next === "today" || next === "week" || next === "backlog"
        ? next
        : undefined,
    activity: PEOPLE_ACTIVITY.some((a) => a.value === activity)
      ? (activity as PeopleActivity)
      : undefined,
    plan: planned === "on" || planned === "off" ? planned : undefined,
    sort: PEOPLE_SORTS.some((x) => x.value === sort) ? (sort as PeopleSort) : undefined,
  };
}

/** The filters back as an address query (for links, paging and export). */
export function peopleQueryString(f: PeopleFilters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  p.set("view", f.mine ? "mine" : "all");
  const set = (k: string, v?: string) => v && p.set(k, v);
  set("q", f.q);
  set("owner", f.ownerId);
  set("persona", f.personaId);
  set("level", f.level);
  set("filter", f.accountFilterId);
  set("stage", f.stage);
  set("market", f.market);
  set("next", f.next);
  set("activity", f.activity);
  set("plan", f.plan);
  set("sort", f.sort);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return `?${p.toString()}`;
}
