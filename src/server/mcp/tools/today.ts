// MCP tools for keeping up (F31): the rep's My tasks, and everything changed since a time.
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { activity, auditLog, company, deskEntry, person } from "@/lib/db/schema";
import { assertCan } from "@/lib/permissions";
import { buildToday } from "../../today";
import { pageUrl, type McpCaller } from "../context";
import type { listChangesInput } from "../schemas";

export async function getTodayTool(db: Db, caller: McpCaller, now = new Date()) {
  assertCan(caller.actor, "record.view");
  const plan = await buildToday(db, caller.actor, now);
  return {
    today: plan.today,
    outreach: plan.outreach,
    tasks: plan.tasks.map((t) => ({
      person_id: t.personId,
      name: t.name,
      company: t.company,
      title: t.title,
      section: t.section,
      kind: t.kind,
      detail: t.detail,
      due: t.dueDate ?? null,
      days_late: t.daysLate ?? null,
      plan: t.planName ?? null,
      channel: t.channel ?? null,
      next_action: t.nextAction ?? null,
      since: t.since ?? null,
    })),
    link: pageUrl("/"),
  };
}

/** Kinds of record whose deletions are reported. */
const DELETED_KINDS = ["Person", "Company", "Activity", "AI draft"];

export async function listChangesTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof listChangesInput>,
  now = new Date(),
) {
  assertCan(caller.actor, "record.view");
  const since = new Date(input.since);
  const limit = input.limit ?? 100;
  const [people, companies, activities, drafts, deleted] = await Promise.all([
    db
      .select({
        id: person.id,
        name: person.fullName,
        company_id: person.companyId,
        stage: person.stage,
        owner_id: person.ownerId,
        current_tool: person.currentTool,
        do_not_contact: person.doNotContact,
        next_action: person.nextAction,
        next_action_date: person.nextActionDate,
        external_ref: person.externalRef,
        updated_at: person.updatedAt,
      })
      .from(person)
      .where(gt(person.updatedAt, since))
      .orderBy(asc(person.updatedAt))
      .limit(limit + 1),
    db
      .select({
        id: company.id,
        name: company.name,
        status: company.status,
        updated_at: company.updatedAt,
      })
      .from(company)
      .where(gt(company.updatedAt, since))
      .orderBy(asc(company.updatedAt))
      .limit(limit + 1),
    db
      .select({
        id: activity.id,
        person_id: activity.personId,
        type: activity.type,
        channel: activity.channel,
        direction: activity.direction,
        occurred_at: activity.occurredAt,
        text: activity.content,
        subject: activity.subject,
        client_ref: activity.clientRef,
        updated_at: activity.updatedAt,
      })
      .from(activity)
      .where(gt(activity.updatedAt, since))
      .orderBy(asc(activity.updatedAt))
      .limit(limit + 1),
    // Desk entries are the rep's own.
    db
      .select({
        id: deskEntry.id,
        person_id: deskEntry.personId,
        kind: deskEntry.kind,
        channel: deskEntry.channel,
        options: deskEntry.options,
        tip: deskEntry.tip,
        client_ref: deskEntry.clientRef,
        updated_at: deskEntry.updatedAt,
      })
      .from(deskEntry)
      .where(and(eq(deskEntry.userId, caller.actor.id), gt(deskEntry.updatedAt, since)))
      .orderBy(asc(deskEntry.updatedAt))
      .limit(limit + 1),
    db
      .select({
        kind: auditLog.entityType,
        id: auditLog.recordId,
        name: auditLog.recordName,
        at: auditLog.occurredAt,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "Deleted"),
          inArray(auditLog.entityType, DELETED_KINDS),
          gt(auditLog.occurredAt, since),
        ),
      )
      .orderBy(asc(auditLog.occurredAt))
      .limit(limit + 1),
  ]);

  // Each list stops at `limit`; the next call starts from the earliest place one was cut off.
  const cuts: Date[] = [];
  const page = <T extends Record<string, unknown>>(rows: T[], at: (r: T) => Date) => {
    if (rows.length > limit) {
      const kept = rows.slice(0, limit);
      // Minus 1 ms so rows sharing the last time aren't skipped (they may repeat; that's fine).
      cuts.push(new Date(at(kept[kept.length - 1]).getTime() - 1));
      return kept;
    }
    return rows;
  };
  const iso = <T extends { updated_at: Date }>(rows: T[]) =>
    rows.map((r) => ({ ...r, updated_at: r.updated_at.toISOString() }));

  const p = page(people, (r) => r.updated_at);
  const c = page(companies, (r) => r.updated_at);
  const a = page(activities, (r) => r.updated_at);
  const d = page(drafts, (r) => r.updated_at);
  const x = page(deleted, (r) => r.at);
  const truncated = cuts.length > 0;
  const nextSince = truncated ? new Date(Math.min(...cuts.map((t) => t.getTime()))) : now;
  return {
    people: iso(p),
    companies: iso(c),
    activities: iso(a).map((r) => ({ ...r, occurred_at: r.occurred_at.toISOString() })),
    desk_entries: iso(d),
    deleted: x.map((r) => ({ kind: r.kind, id: r.id, name: r.name, at: r.at.toISOString() })),
    more: truncated,
    next_since: nextSince.toISOString(),
  };
}
