// What a viewer did that reaches the CRM (F32 phase 4, D-075, PRD §8.4–8.5): a timeline entry
// on the person and a bell alert for the rep, each once. A milestone row (unique per link, rule
// and subject) is inserted first; only when it is new are the entry and the alert written, so
// repeats, retries and second browsers never double them. Internal visits never get here.
import { and, eq, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { DbOrTx } from "@/lib/db/client";
import type { CONTENT_ACTIVITY_TYPES, ContentMilestone, EndNextStep } from "@/lib/db/enums";
import {
  activity,
  company,
  contentAsset,
  contentMilestone,
  contentShareLink,
  person,
} from "@/lib/db/schema";
import { addNotificationsTx, type NewNotification } from "@/server/notifications";

/** What one batch did, collected by the tracker. */
export type Happened = {
  opened: boolean;
  completed: boolean;
  downloaded: boolean;
  forms: { submissionId: string; personId: string | null; name: string | null }[];
  responses: {
    id: string;
    rating: number | null;
    nextStep: EndNextStep | null;
    mainTool: string | null;
  }[];
  leads: { id: string; name: string | null; email: string }[];
};

export const nothingHappened = (): Happened => ({
  opened: false,
  completed: false,
  downloaded: false,
  forms: [],
  responses: [],
  leads: [],
});

export const NEXT_STEP_LABEL: Record<EndNextStep, string> = {
  call: "Book a call",
  trial: "Run my first study free",
  exploring: "Just exploring for now",
};

const ENTRY: Partial<Record<ContentMilestone, (typeof CONTENT_ACTIVITY_TYPES)[number]>> = {
  first_open: "Content opened",
  completed: "Content completed",
  form: "Content form",
  response: "Content response",
  download: "Content downloaded",
};

/** "Rated 4★ · Next: Book a call · Main tool: Typeform". */
export function describeResponse(r: Happened["responses"][number]): string {
  return [
    r.rating ? `Rated ${r.rating}★` : null,
    r.nextStep ? `Next: ${NEXT_STEP_LABEL[r.nextStep]}` : null,
    r.mainTool ? `Main tool: ${r.mainTool}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

type Context = {
  linkId: string;
  sessionId: string;
  viewerId: string;
  /** The person the visit belongs to after this batch (the link's, or matched by a form). */
  personId: string | null;
  /** The name typed on the form, when there's no person. */
  viewerName: string | null;
  now: Date;
};

async function loadLink(tx: DbOrTx, linkId: string) {
  const [row] = await tx
    .select({
      createdBy: contentShareLink.createdBy,
      personId: contentShareLink.personId,
      companyId: contentShareLink.companyId,
      code: contentAsset.code,
      title: contentAsset.title,
      companyName: company.name,
    })
    .from(contentShareLink)
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(company, eq(company.id, contentShareLink.companyId))
    .where(eq(contentShareLink.id, linkId));
  return row ?? null;
}

async function loadPerson(tx: DbOrTx, id: string | null) {
  if (!id) return null;
  const [p] = await tx
    .select({
      id: person.id,
      name: person.fullName,
      ownerId: person.ownerId,
      companyId: person.companyId,
    })
    .from(person)
    .where(eq(person.id, id));
  return p ?? null;
}

/** Writes the batch's milestones, entries and alerts (inside the tracker's transaction). */
export async function recordMilestones(tx: DbOrTx, c: Context, h: Happened): Promise<void> {
  const any =
    h.opened ||
    h.completed ||
    h.downloaded ||
    h.forms.length > 0 ||
    h.responses.length > 0 ||
    h.leads.length > 0;
  if (!any) return;
  const link = await loadLink(tx, c.linkId);
  if (!link) return;
  const who = await loadPerson(tx, c.personId ?? link.personId);
  const asset = `${link.code} ${link.title}`;
  const name =
    who?.name ?? c.viewerName ?? (link.companyName ? `Someone at ${link.companyName}` : "Someone");
  const subject = who ? who.id : `v:${c.viewerId}`;
  const recipients = [...new Set([link.createdBy, who?.ownerId].filter((x): x is string => !!x))];
  const where = who ? `/people/${who.id}` : `/library/${link.code}?tab=links`;
  const alerts: NewNotification[] = [];
  const alert = (title: string, body: string, to = where) => {
    for (const userId of recipients)
      alerts.push({ userId, kind: "content", title, body, link: to });
  };

  /** Inserts the milestone; true when it is new. `firstForLink` says it's the link's first. */
  const reach = async (rule: ContentMilestone, subj: string, content: string | null) => {
    const [row] = await tx
      .insert(contentMilestone)
      .values({
        linkId: c.linkId,
        rule,
        subject: subj,
        personId: who?.id ?? null,
        sessionId: c.sessionId,
        at: c.now,
      })
      .onConflictDoNothing()
      .returning({ id: contentMilestone.id });
    if (!row) return { fresh: false, firstForLink: false };
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(contentMilestone)
      .where(and(eq(contentMilestone.linkId, c.linkId), eq(contentMilestone.rule, rule)));
    // The timeline entry: only for a known person, by the rep who made the link.
    const type = ENTRY[rule];
    const userId = link.createdBy ?? who?.ownerId ?? null;
    if (type && who && userId && content !== null) {
      const [act] = await tx
        .insert(activity)
        .values({
          personId: who.id,
          companyId: who.companyId,
          userId,
          occurredAt: c.now,
          type,
          content,
          // No direction: an event, never a reply (a reply would say "their turn" and wait for you).
          direction: null,
        })
        .returning({ id: activity.id });
      await tx
        .update(contentMilestone)
        .set({ activityId: act.id })
        .where(eq(contentMilestone.id, row.id));
      await writeAudit(tx, {
        userId: null,
        entityType: "Activity",
        recordId: act.id,
        recordName: `${type}: ${who.name}`,
        action: "Created",
        after: { person: who.id, type, content, link: c.linkId },
      });
    }
    return { fresh: true, firstForLink: n === 1 };
  };

  // A form that names a person after the visit began: their timeline gets the open too.
  if (h.opened || (h.forms.some((f) => f.personId) && who)) {
    const r = await reach("first_open", subject, `Opened ${asset}`);
    if (r.firstForLink) alert(`${name} opened ${asset}`, "First open of this link.");
  }
  if (h.completed) {
    const r = await reach("completed", subject, `Completed ${asset}`);
    if (r.firstForLink) alert(`${name} completed ${asset}`, "They reached the end.");
  }
  if (h.forms.length) await reach("form", subject, `Filled in the form on ${asset}`);
  for (const r of h.responses) {
    const text = describeResponse(r);
    const got = await reach("response", r.id, `${text || "Answered the end screen"} on ${asset}`);
    if (got.fresh) alert(`${name} answered on ${asset}`, text || "End-screen answers.");
  }
  if (h.downloaded) {
    const r = await reach("download", subject, `Downloaded ${asset}`);
    if (r.firstForLink) alert(`${name} downloaded ${asset}`, "They downloaded the deck.");
  }
  for (const l of h.leads) {
    const got = await reach("lead", l.id, null);
    if (got.fresh) {
      alert(
        `New Demo lead: ${l.name ?? l.email}`,
        `${l.email} filled in the form on ${asset}.`,
        "/library/leads",
      );
    }
  }
  await addNotificationsTx(tx, null, alerts);
}
