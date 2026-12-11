// What viewers do on a share link (F32 phase 3, PRD §7, D-072). Strangers' browsers send small
// batches to POST /api/content/events; this file checks them (link, size, rate, robots), keeps
// the viewer, the visit and its counts, and matches a filled-in form to a person or makes a Demo
// lead. Visits by signed-in reps and previews are stored as internal and never counted.
import { cleanE164 } from "@/lib/content-form";
import { createHash } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import {
  CONTENT_EVENT_TYPES,
  CONTENT_MODES,
  END_NEXT_STEPS,
  type ContentDevice,
} from "@/lib/db/enums";
import {
  contentDemoLead,
  contentEndResponse,
  contentEventRate,
  contentFormSubmission,
  contentViewer,
  contentViewEvent,
  contentViewSession,
  person,
} from "@/lib/db/schema";
import { normaliseEmail } from "@/lib/tokens";
import { nothingHappened, recordMilestones } from "./milestones";
import { readLinkPreview, trackedLink } from "./viewer";

export const MAX_BATCH_BYTES = 64 * 1024;
export const MAX_BATCH_EVENTS = 50;
export const SESSION_GAP_MS = 30 * 60 * 1000;
export const HEARTBEAT_SECONDS = 15;
const RATE_WINDOW_MS = 10 * 60 * 1000;
export const RATE_PER_LINK = 120;
export const RATE_PER_ADDRESS = 600;

/** Link previewers and crawlers (PRD §7.1): never counted, nothing stored. */
const BOTS =
  /bot\b|bot\/|crawler|spider|crawling|preview|facebookexternalhit|facebot|linkedinbot|whatsapp|slackbot|slack-imgproxy|twitterbot|telegrambot|discordbot|googlebot|google-inspectiontool|bingbot|applebot|embedly|skypeuripreview|pinterest|redditbot|headlesschrome|lighthouse|curl\/|wget\/|python-requests|node-fetch|axios\//i;

export const isBot = (ua: string | null | undefined) => !ua || BOTS.test(ua);

export function deviceOf(ua: string | null | undefined): ContentDevice {
  if (!ua) return "desktop";
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return "mobile";
  return "desktop";
}

const text = (max: number) => z.string().trim().max(max);
const eventSchema = z.object({
  type: z.enum(CONTENT_EVENT_TYPES),
  data: z.record(z.string(), z.unknown()).optional(),
});
export const batchSchema = z.object({
  token: z.string().min(1).max(64),
  viewer: z.uuid(),
  pv: z.string().max(60).nullish(),
  events: z.array(eventSchema).min(1).max(MAX_BATCH_EVENTS),
});

const formSchema = z.object({
  name: text(200).optional(),
  email: text(200).optional(),
  company: text(200).optional(),
  // E.164 from the page (v2.22.2, D-074); checked again here, dropped when it isn't valid.
  mobile: text(20).nullish(),
});
const endSchema = z.object({
  rating: z.number().int().min(1).max(5).nullish(),
  tool: text(200).nullish(),
  toolOther: text(500).nullish(),
  features: z.array(text(200)).max(30).optional(),
  // Sent by pages loaded before v2.22.2 (question 4 had checkboxes); stored as given.
  otherTools: z.array(text(200)).max(30).optional(),
  otherText: text(500).nullish(),
  next: z.enum(END_NEXT_STEPS).nullish(),
});

export type BatchContext = {
  /** The visitor's browser. */
  userAgent: string | null;
  /** Network address, for the rate limit only (stored hashed with the link). */
  address: string;
  /** The request carried a Sales Hub session. */
  signedIn: boolean;
  referrer: string | null;
  now?: Date;
};

export type BatchResult =
  { status: 204; reason?: "bot" } | { status: 400 | 404 | 413 | 429; reason: string };

const hash = (s: string) => createHash("sha256").update(s).digest("base64url").slice(0, 32);

/** Counts a batch against a key's 10-minute window; false when over the limit. */
async function underLimit(db: DbOrTx, key: string, limit: number, now: Date) {
  const windowStart = Math.floor(now.getTime() / RATE_WINDOW_MS) * RATE_WINDOW_MS;
  const [row] = await db
    .insert(contentEventRate)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [contentEventRate.key, contentEventRate.windowStart],
      set: { count: sql`${contentEventRate.count} + 1` },
    })
    .returning({ count: contentEventRate.count });
  // Old windows are cleared now and then.
  if (Math.random() < 0.02) {
    await db
      .delete(contentEventRate)
      .where(sql`${contentEventRate.windowStart} < ${windowStart - RATE_WINDOW_MS}`);
  }
  return row.count <= limit;
}

/** Records one batch. Never throws for a stranger's bad input: it answers with a status. */
export async function recordBatch(db: Db, body: unknown, ctx: BatchContext): Promise<BatchResult> {
  const now = ctx.now ?? new Date();
  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) return { status: 400, reason: "Bad batch." };
  const input = parsed.data;
  if (isBot(ctx.userAgent)) return { status: 204, reason: "bot" };
  for (const e of input.events) {
    if (e.data && JSON.stringify(e.data).length > 4000) return { status: 413, reason: "Too big." };
  }

  if (!(await underLimit(db, `a:${hash(ctx.address)}`, RATE_PER_ADDRESS, now))) {
    return { status: 429, reason: "Too many." };
  }
  if (!(await underLimit(db, `l:${hash(`${ctx.address}|${input.token}`)}`, RATE_PER_LINK, now))) {
    return { status: 429, reason: "Too many." };
  }

  const link = await trackedLink(db, input.token, now.getTime());
  if (!link) return { status: 404, reason: "This link is no longer active." };
  const internal = ctx.signedIn || readLinkPreview(input.token, input.pv, now.getTime());

  await db.transaction(async (tx) => {
    // The viewer: one browser.
    const [known] = await tx.select().from(contentViewer).where(eq(contentViewer.id, input.viewer));
    if (known) {
      await tx.update(contentViewer).set({ lastSeen: now }).where(eq(contentViewer.id, known.id));
    } else {
      await tx.insert(contentViewer).values({ id: input.viewer, firstSeen: now, lastSeen: now });
    }

    // The visit: the latest one unless 30 minutes went by with nothing.
    const [recent] = await tx
      .select()
      .from(contentViewSession)
      .where(
        and(
          eq(contentViewSession.viewerId, input.viewer),
          eq(contentViewSession.linkId, link.linkId),
          gt(contentViewSession.lastEventAt, new Date(now.getTime() - SESSION_GAP_MS)),
        ),
      )
      .orderBy(desc(contentViewSession.lastEventAt))
      .limit(1);
    const session =
      recent ??
      (
        await tx
          .insert(contentViewSession)
          .values({
            linkId: link.linkId,
            viewerId: input.viewer,
            version: link.version,
            stepCount: link.stepCount,
            startedAt: now,
            lastEventAt: now,
            device: deviceOf(ctx.userAgent),
            userAgent: ctx.userAgent?.slice(0, 300) ?? null,
            referrer: ctx.referrer?.slice(0, 300) ?? null,
            isInternal: internal,
            personId: known?.personId ?? null,
          })
          .returning()
      )[0];

    const s = {
      opened: session.opened,
      activeSeconds: session.activeSeconds,
      maxStep: session.maxStep,
      completed: session.completed,
      mode: session.mode,
      isInternal: session.isInternal || internal,
      personId: session.personId,
    };
    // What reaches the CRM from this batch (D-075).
    const happened = nothingHappened();
    let viewerName: string | null = known?.name ?? null;
    const steps = session.stepCount ?? link.stepCount ?? null;
    const reach = (n: number) => {
      const capped = steps ? Math.min(n, steps) : n;
      if (Number.isFinite(capped) && capped > s.maxStep) s.maxStep = capped;
    };
    const elapsed = Math.ceil((now.getTime() - session.startedAt.getTime()) / 1000);

    for (const e of input.events) {
      const d = e.data ?? {};
      switch (e.type) {
        case "heartbeat":
          // Only while the tab is visible (the page sends none otherwise); never more than the
          // time since the visit began.
          s.activeSeconds = Math.min(
            s.activeSeconds + HEARTBEAT_SECONDS,
            elapsed + HEARTBEAT_SECONDS,
          );
          continue;
        case "open":
          s.opened = true;
          happened.opened = true;
          break;
        case "start": {
          const m = z.enum(CONTENT_MODES).safeParse(d.mode);
          if (m.success) s.mode = m.data;
          break;
        }
        case "mode_switch": {
          const m = z.enum(CONTENT_MODES).safeParse(d.to);
          if (m.success) s.mode = m.data;
          break;
        }
        case "step_view":
          if (typeof d.index === "number") reach(Math.floor(d.index) + 1);
          break;
        case "page_view":
          if (typeof d.page === "number") reach(Math.floor(d.page));
          break;
        case "complete":
          s.completed = true;
          happened.completed = true;
          if (steps) reach(steps);
          break;
        case "form_submit": {
          const f = formSchema.safeParse(d);
          if (!f.success) continue;
          const got = await formSubmitted(tx, {
            sessionId: session.id,
            linkId: link.linkId,
            viewerId: input.viewer,
            internal: s.isInternal,
            form: f.data,
            now,
          });
          s.personId = got.personId ?? s.personId;
          viewerName = f.data.name || viewerName;
          happened.forms.push({
            submissionId: got.submissionId,
            personId: got.personId,
            name: f.data.name || null,
          });
          if (got.lead) happened.leads.push(got.lead);
          break;
        }
        case "end_submit": {
          const a = endSchema.safeParse(d);
          if (!a.success) continue;
          const [response] = await tx
            .insert(contentEndResponse)
            .values({
              sessionId: session.id,
              linkId: link.linkId,
              rating: a.data.rating ?? null,
              mainTool: a.data.tool || null,
              mainToolOther: a.data.toolOther || null,
              features: a.data.features ?? [],
              otherTools: a.data.otherTools ?? [],
              otherToolsText: a.data.otherText || null,
              nextStep: a.data.next ?? null,
              at: now,
            })
            .returning();
          happened.responses.push({
            id: response.id,
            rating: response.rating,
            nextStep: response.nextStep,
            mainTool:
              response.mainTool === "Other"
                ? (response.mainToolOther ?? "Other")
                : response.mainTool,
          });
          break;
        }
        case "download":
          happened.downloaded = true;
          break;
        default:
          break;
      }
      await tx.insert(contentViewEvent).values({
        sessionId: session.id,
        type: e.type,
        payload: e.type === "form_submit" ? { fields: Object.keys(d) } : d,
        at: now,
      });
    }

    await tx
      .update(contentViewSession)
      .set({ ...s, lastEventAt: now })
      .where(eq(contentViewSession.id, session.id));
    // Internal visits never reach the CRM (PRD §7.3); nothing counts before an open.
    if (!s.isInternal && s.opened) {
      await recordMilestones(
        tx,
        {
          linkId: link.linkId,
          sessionId: session.id,
          viewerId: input.viewer,
          personId: s.personId ?? link.personId,
          viewerName,
          now,
        },
        happened,
      );
    }
  });
  return { status: 204 };
}

/**
 * The welcome form (PRD §7.4): an email that exactly matches a person attaches the viewer to
 * them; otherwise a Demo lead, marked a possible duplicate when only the name matches. Never
 * merged on a name. Internal visits keep the entry but make no lead. Returns the person matched.
 */
async function formSubmitted(
  tx: DbOrTx,
  f: {
    sessionId: string;
    linkId: string;
    viewerId: string;
    internal: boolean;
    form: z.infer<typeof formSchema>;
    now: Date;
  },
): Promise<{
  personId: string | null;
  submissionId: string;
  /** A new Demo lead (for the bell). */
  lead: { id: string; name: string | null; email: string } | null;
}> {
  const name = f.form.name || null;
  const email = f.form.email ? normaliseEmail(f.form.email) : null;
  const companyName = f.form.company || null;
  // Never used to match or merge anyone: only email does (PRD §7.4, D-074).
  const mobile = cleanE164(f.form.mobile);
  const validEmail = email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;

  const [match] = validEmail
    ? await tx
        .select({ id: person.id })
        .from(person)
        .where(sql`lower(trim(${person.email})) = ${validEmail}`)
        .limit(1)
    : [];
  const personId = f.internal ? null : (match?.id ?? null);

  const [submission] = await tx
    .insert(contentFormSubmission)
    .values({
      sessionId: f.sessionId,
      linkId: f.linkId,
      viewerId: f.viewerId,
      name,
      email: validEmail ?? email,
      company: companyName,
      mobile,
      personId,
      at: f.now,
    })
    .returning();
  await tx
    .update(contentViewer)
    .set({
      name,
      email: validEmail,
      company: companyName,
      ...(personId ? { personId } : {}),
    })
    .where(eq(contentViewer.id, f.viewerId));
  if (f.internal || personId || !validEmail) {
    return { personId, submissionId: submission.id, lead: null };
  }

  // A Demo lead: the same email on the same link updates the open lead.
  const [open] = await tx
    .select()
    .from(contentDemoLead)
    .where(
      and(
        eq(contentDemoLead.email, validEmail),
        eq(contentDemoLead.linkId, f.linkId),
        eq(contentDemoLead.status, "new"),
      ),
    )
    .limit(1);
  const [sameName] = name
    ? await tx
        .select({ id: person.id })
        .from(person)
        .where(sql`lower(trim(${person.fullName})) = ${name.trim().toLowerCase()}`)
        .limit(1)
    : [];
  const values = {
    name,
    company: companyName,
    mobile,
    submissionId: submission.id,
    possibleDuplicateId: sameName?.id ?? null,
  };
  if (open) {
    await tx.update(contentDemoLead).set(values).where(eq(contentDemoLead.id, open.id));
    return { personId: null, submissionId: submission.id, lead: null };
  }
  const [lead] = await tx
    .insert(contentDemoLead)
    .values({ ...values, email: validEmail, linkId: f.linkId })
    .returning();
  await writeAudit(tx, {
    userId: null,
    entityType: "Demo lead",
    recordId: lead.id,
    recordName: `Demo lead ${name ?? validEmail}`,
    action: "Created",
    after: {
      name,
      email: validEmail,
      company: companyName,
      mobile,
      link: f.linkId,
      possibleDuplicate: sameName?.id ?? null,
    },
  });
  return {
    personId: null,
    submissionId: submission.id,
    lead: { id: lead.id, name, email: validEmail },
  };
}
