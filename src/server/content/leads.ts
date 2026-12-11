// Demo leads (F32 phase 3, PRD §7.4 and §8.6, D-072): form entries on share links whose email
// matched nobody. Everyone can see them and act: Promote to a person (source "Demo form"), Link
// to an existing person, or Dismiss. Each action is checked and audited in one transaction.
// People are never merged on a name.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { DemoLeadStatus } from "@/lib/db/enums";
import {
  company,
  contentAsset,
  contentDemoLead,
  contentFormSubmission,
  contentShareLink,
  contentViewer,
  contentViewSession,
  person,
} from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import { personSchema } from "@/lib/validation/leads";
import { findCompanyByName } from "@/server/leads/companies";
import { createPersonTx } from "@/server/leads/people";
import { ContentError } from "./errors";

const dup = alias(person, "duplicate");
const linked = alias(person, "linked_person");

export type DemoLeadView = {
  id: string;
  name: string | null;
  email: string;
  company: string | null;
  /** E.164 (v2.22.2), e.g. +919876543210. */
  mobile: string | null;
  status: DemoLeadStatus;
  createdAt: Date;
  assetCode: string;
  assetTitle: string;
  linkToken: string;
  possibleDuplicate: { id: string; name: string } | null;
  person: { id: string; name: string } | null;
  /** An existing company with the same name: suggested on Promote, never applied by itself. */
  suggestedCompany: { id: string; name: string } | null;
};

export async function listDemoLeads(
  db: DbOrTx,
  filter: { status?: DemoLeadStatus | "all"; limit?: number } = {},
): Promise<DemoLeadView[]> {
  const status = filter.status ?? "new";
  const rows = await db
    .select({
      lead: contentDemoLead,
      code: contentAsset.code,
      title: contentAsset.title,
      token: contentShareLink.token,
      dupId: dup.id,
      dupName: dup.fullName,
      personId: linked.id,
      personName: linked.fullName,
      coId: company.id,
      coName: company.name,
    })
    .from(contentDemoLead)
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentDemoLead.linkId))
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(dup, eq(dup.id, contentDemoLead.possibleDuplicateId))
    .leftJoin(linked, eq(linked.id, contentDemoLead.personId))
    .leftJoin(company, sql`lower(trim(${company.name})) = lower(trim(${contentDemoLead.company}))`)
    .where(status === "all" ? undefined : eq(contentDemoLead.status, status))
    .orderBy(desc(contentDemoLead.createdAt))
    .limit(Math.min(filter.limit ?? 200, 500));
  return rows.map((r) => ({
    id: r.lead.id,
    name: r.lead.name,
    email: r.lead.email,
    company: r.lead.company,
    mobile: r.lead.mobile,
    status: r.lead.status,
    createdAt: r.lead.createdAt,
    assetCode: r.code,
    assetTitle: r.title,
    linkToken: r.token,
    possibleDuplicate: r.dupId ? { id: r.dupId, name: r.dupName! } : null,
    person: r.personId ? { id: r.personId, name: r.personName! } : null,
    suggestedCompany: r.coId ? { id: r.coId, name: r.coName! } : null,
  }));
}

export async function countNewDemoLeads(db: DbOrTx): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(contentDemoLead)
    .where(eq(contentDemoLead.status, "new"));
  return row?.n ?? 0;
}

async function openLead(tx: DbOrTx, id: string) {
  const [lead] = await tx.select().from(contentDemoLead).where(eq(contentDemoLead.id, id));
  if (!lead) throw new ContentError("That Demo lead wasn't found.");
  if (lead.status !== "new") {
    throw new ContentError("That Demo lead was already handled. Refresh the page.");
  }
  return lead;
}

/** The lead's form entries and viewer now belong to the person (their visits count for them). */
async function attach(tx: DbOrTx, lead: typeof contentDemoLead.$inferSelect, personId: string) {
  const subs = await tx
    .select({
      id: contentFormSubmission.id,
      viewerId: contentFormSubmission.viewerId,
      sessionId: contentFormSubmission.sessionId,
    })
    .from(contentFormSubmission)
    .where(
      and(
        eq(contentFormSubmission.linkId, lead.linkId),
        sql`lower(${contentFormSubmission.email}) = ${lead.email}`,
      ),
    );
  if (!subs.length) return;
  await tx
    .update(contentFormSubmission)
    .set({ personId })
    .where(
      inArray(
        contentFormSubmission.id,
        subs.map((s) => s.id),
      ),
    );
  await tx
    .update(contentViewer)
    .set({ personId })
    .where(inArray(contentViewer.id, [...new Set(subs.map((s) => s.viewerId))]));
  await tx
    .update(contentViewSession)
    .set({ personId })
    .where(inArray(contentViewSession.id, [...new Set(subs.map((s) => s.sessionId))]));
}

async function close(
  tx: DbOrTx,
  actor: Actor,
  lead: typeof contentDemoLead.$inferSelect,
  status: DemoLeadStatus,
  personId: string | null,
  now: Date,
) {
  await tx
    .update(contentDemoLead)
    .set({ status, personId, resolvedBy: actor.id, resolvedAt: now })
    .where(eq(contentDemoLead.id, lead.id));
  await writeAudit(tx, {
    userId: actor.id,
    entityType: "Demo lead",
    recordId: lead.id,
    recordName: `Demo lead ${lead.name ?? lead.email}`,
    action: "Updated",
    before: { status: lead.status, person: lead.personId },
    after: { status, person: personId },
  });
}

/**
 * Makes the lead a person, owned by the rep who promotes it. The company: the one picked, else
 * a new company by the name given (PRD §7.4: only suggested, never applied by itself).
 */
export async function promoteDemoLead(
  db: Db,
  actor: Actor,
  id: string,
  input: { companyName: string; fullName?: string | null },
  now = new Date(),
) {
  assertCan(actor, "content.share");
  assertCan(actor, "lead.create");
  return db.transaction(async (tx) => {
    const lead = await openLead(tx, id);
    const parsed = personSchema.safeParse({
      fullName: input.fullName?.trim() || lead.name || lead.email.split("@")[0],
      email: lead.email,
      phone: lead.mobile,
      companyName: input.companyName,
      stage: "Prospect",
      notes: `From a Demo form (${new Date(lead.createdAt).toISOString().slice(0, 10)}).`,
    });
    if (!parsed.success)
      throw new ContentError(parsed.error.issues[0]?.message ?? "Check the person.");
    const row = await createPersonTx(tx, actor, parsed.data, {
      source: "Demo form",
      demoLead: lead.id,
    });
    await attach(tx, lead, row.id);
    await close(tx, actor, lead, "promoted", row.id, now);
    return row;
  });
}

/** Links the lead to someone already in Sales Hub (e.g. the possible duplicate). */
export async function linkDemoLead(
  db: Db,
  actor: Actor,
  id: string,
  personId: string,
  now = new Date(),
) {
  assertCan(actor, "content.share");
  return db.transaction(async (tx) => {
    const lead = await openLead(tx, id);
    const [p] = await tx
      .select({ id: person.id, name: person.fullName, phone: person.phone })
      .from(person)
      .where(eq(person.id, personId));
    if (!p) throw new ContentError("That person wasn't found.");
    // The form's mobile fills an empty phone; a phone already there is never replaced (D-074).
    if (lead.mobile && !p.phone?.trim()) {
      await tx
        .update(person)
        .set({ phone: lead.mobile, updatedAt: now })
        .where(eq(person.id, p.id));
      await writeAudit(tx, {
        userId: actor.id,
        entityType: "Person",
        recordId: p.id,
        recordName: p.name,
        action: "Updated",
        before: { phone: p.phone ?? null },
        after: { phone: lead.mobile, source: "Demo form" },
      });
    }
    await attach(tx, lead, p.id);
    await close(tx, actor, lead, "linked", p.id, now);
    return p;
  });
}

export async function dismissDemoLead(db: Db, actor: Actor, id: string, now = new Date()) {
  assertCan(actor, "content.share");
  return db.transaction(async (tx) => {
    const lead = await openLead(tx, id);
    await close(tx, actor, lead, "dismissed", null, now);
  });
}

/** For Promote: the company with the lead's company name, if there is one. */
export async function suggestedCompanyFor(db: DbOrTx, name: string | null) {
  return name ? findCompanyByName(db, name) : null;
}
