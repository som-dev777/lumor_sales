// My tasks: content follow-ups (F32 phase 4, D-075, PRD §8.5). Suggestions only: worked out from
// the visits each time they're asked for, never written onto a person, a plan, a plan step or a
// follow-up date. Only "Done" is stored (content_suggestion_done, per rep).
import { and, desc, eq, gt, inArray, notInArray, or, gte } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import {
  CONTENT_SUGGESTIONS,
  NOT_A_TOUCH,
  type ContentSuggestionRule,
  type ContentType,
} from "@/lib/db/enums";
import {
  activity,
  company,
  contentAsset,
  contentEndResponse,
  contentFormSubmission,
  contentShareLink,
  contentSuggestionDone,
  contentViewSession,
  person,
} from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import { addDaysIst, istMidnight, toIstDate } from "@/lib/time";
import { ContentError } from "./errors";

const DAY = 24 * 60 * 60 * 1000;
/** A suggestion goes away this long after what it's about. */
export const SUGGESTION_DAYS = 7;
/** "Stopped" waits this long after the last visit. */
const STOPPED_AFTER = DAY;
/** "Opened n times": at least this many opens from at least two viewers. */
const MANY_OPENS = 3;

export type ContentFollowUp = {
  /** `${rule}:${linkId}`: what Done stores. */
  key: string;
  rule: ContentSuggestionRule;
  priority: "high" | "normal";
  linkId: string;
  assetCode: string;
  assetTitle: string;
  assetType: ContentType;
  personId: string | null;
  name: string;
  /** The line shown in My tasks. */
  text: string;
  /** When what it's about happened. */
  at: Date;
  /** The person's page, else the asset's Shares tab. */
  href: string;
};

export const suggestionKey = (rule: ContentSuggestionRule, linkId: string) => `${rule}:${linkId}`;

type Session = typeof contentViewSession.$inferSelect;

/**
 * Content follow-ups for the links `viewer` made, as of `now`. One per link: the first rule that
 * applies, in the order Book a call, completed, stopped, opened many times. Hidden once Done, or
 * when a touch is logged for the person after the event.
 */
export async function contentFollowUps(
  db: DbOrTx,
  viewer: { id: string },
  now = new Date(),
): Promise<ContentFollowUp[]> {
  const since = new Date(now.getTime() - SUGGESTION_DAYS * DAY);
  // Links of mine with a counting visit or an answer in the window.
  const recent = await db
    .selectDistinct({ id: contentShareLink.id })
    .from(contentViewSession)
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentViewSession.linkId))
    .where(
      and(
        eq(contentShareLink.createdBy, viewer.id),
        eq(contentViewSession.opened, true),
        eq(contentViewSession.isInternal, false),
        or(gte(contentViewSession.lastEventAt, since), gte(contentViewSession.startedAt, since)),
      ),
    );
  const linkIds = recent.map((r) => r.id);
  if (!linkIds.length) return [];

  const links = await db
    .select({
      id: contentShareLink.id,
      personId: contentShareLink.personId,
      companyName: company.name,
      code: contentAsset.code,
      title: contentAsset.title,
      type: contentAsset.type,
    })
    .from(contentShareLink)
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(company, eq(company.id, contentShareLink.companyId))
    .where(inArray(contentShareLink.id, linkIds));
  const sessions = await db
    .select()
    .from(contentViewSession)
    .where(
      and(
        inArray(contentViewSession.linkId, linkIds),
        eq(contentViewSession.opened, true),
        eq(contentViewSession.isInternal, false),
      ),
    )
    .orderBy(desc(contentViewSession.lastEventAt));
  const answers = await db
    .select({
      linkId: contentEndResponse.linkId,
      sessionId: contentEndResponse.sessionId,
      rating: contentEndResponse.rating,
      nextStep: contentEndResponse.nextStep,
      at: contentEndResponse.at,
    })
    .from(contentEndResponse)
    .innerJoin(contentViewSession, eq(contentViewSession.id, contentEndResponse.sessionId))
    .where(
      and(inArray(contentEndResponse.linkId, linkIds), eq(contentViewSession.isInternal, false)),
    )
    .orderBy(desc(contentEndResponse.at));
  const forms = await db
    .select({
      sessionId: contentFormSubmission.sessionId,
      viewerId: contentFormSubmission.viewerId,
      linkId: contentFormSubmission.linkId,
      name: contentFormSubmission.name,
    })
    .from(contentFormSubmission)
    .where(inArray(contentFormSubmission.linkId, linkIds))
    .orderBy(desc(contentFormSubmission.at));
  const personIds = [
    ...new Set(
      [...links.map((l) => l.personId), ...sessions.map((s) => s.personId)].filter(
        (x): x is string => !!x,
      ),
    ),
  ];
  const names = new Map(
    personIds.length
      ? (
          await db
            .select({ id: person.id, name: person.fullName })
            .from(person)
            .where(inArray(person.id, personIds))
        ).map((p) => [p.id, p.name])
      : [],
  );

  const found: ContentFollowUp[] = [];
  for (const l of links) {
    const mine = sessions.filter((s) => s.linkId === l.id);
    const said = answers.filter((a) => a.linkId === l.id);
    const recentEnough = (at: Date) => at.getTime() >= since.getTime() && at <= now;

    // Who: the session's person, else the link's, else the name on the form, else the company.
    const who = (s: Session | undefined): { personId: string | null; name: string } => {
      const personId = s?.personId ?? l.personId ?? null;
      if (personId && names.has(personId)) return { personId, name: names.get(personId)! };
      const typed =
        forms.find((f) => f.linkId === l.id && f.sessionId === s?.id)?.name ??
        forms.find((f) => f.linkId === l.id && f.viewerId === s?.viewerId)?.name ??
        forms.find((f) => f.linkId === l.id)?.name;
      if (typed) return { personId: null, name: typed };
      return { personId: null, name: l.companyName ? `Someone at ${l.companyName}` : "Someone" };
    };
    const unit = l.type === "deck" ? "page" : "step";
    const make = (
      rule: ContentSuggestionRule,
      at: Date,
      s: Session | undefined,
      text: (name: string) => string,
    ): ContentFollowUp => {
      const w = who(s);
      return {
        key: suggestionKey(rule, l.id),
        rule,
        priority: rule === "book_call" ? "high" : "normal",
        linkId: l.id,
        assetCode: l.code,
        assetTitle: l.title,
        assetType: l.type,
        personId: w.personId,
        name: w.name,
        text: text(w.name),
        at,
        href: w.personId ? `/people/${w.personId}` : `/library/${l.code}?tab=links`,
      };
    };

    const candidates: (ContentFollowUp | null)[] = [
      // 1. Book a call: from the answer, high priority.
      (() => {
        const a = said.find((x) => x.nextStep === "call" && recentEnough(x.at));
        if (!a) return null;
        const s = mine.find((x) => x.id === a.sessionId);
        return make("book_call", a.at, s, (n) => `${n} chose Book a call on ${l.title}`);
      })(),
      // 2. Completed: from the next day (IST), with the rating if there is one.
      (() => {
        const s = mine.find((x) => x.completed);
        if (!s || !recentEnough(s.lastEventAt)) return null;
        const from = istMidnight(addDaysIst(toIstDate(s.lastEventAt), 1));
        if (now < from) return null;
        const rating = said.find((x) => x.rating)?.rating;
        return make(
          "completed",
          s.lastEventAt,
          s,
          (n) => `${n} completed ${l.title}${rating ? `, rated ${rating}★` : ""}: follow up`,
        );
      })(),
      // 3. Stopped: 24 hours after the last visit, nobody finished.
      (() => {
        const last = mine[0];
        if (!last || mine.some((x) => x.completed)) return null;
        const total = Math.max(0, ...mine.map((x) => x.stepCount ?? 0));
        const reached = Math.max(1, ...mine.map((x) => x.maxStep));
        if (!total || reached >= total) return null;
        if (now.getTime() - last.lastEventAt.getTime() < STOPPED_AFTER) return null;
        if (!recentEnough(last.lastEventAt)) return null;
        return make(
          "stopped",
          last.lastEventAt,
          last,
          (n) => `${n} stopped at ${unit} ${reached} of ${total} on ${l.title}: follow up`,
        );
      })(),
      // 4. Opened many times by more than one viewer (likely passed around).
      (() => {
        const viewers = new Set(mine.map((x) => x.viewerId)).size;
        if (mine.length < MANY_OPENS || viewers < 2) return null;
        const latest = mine.reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
        if (!recentEnough(latest.startedAt)) return null;
        // Name the link's person (the one it was sent to), not whoever opened it last.
        return make(
          "many_opens",
          latest.startedAt,
          undefined,
          (n) => `${n} opened ${l.title} ${mine.length} times`,
        );
      })(),
    ];
    const first = candidates.find((c): c is ContentFollowUp => !!c);
    if (first) found.push(first);
  }
  if (!found.length) return [];

  // Done (per rep) and later touches hide a suggestion.
  const done = new Set(
    (
      await db
        .select({ key: contentSuggestionDone.key })
        .from(contentSuggestionDone)
        .where(
          and(
            eq(contentSuggestionDone.userId, viewer.id),
            inArray(
              contentSuggestionDone.key,
              found.map((f) => f.key),
            ),
          ),
        )
    ).map((d) => d.key),
  );
  const out: ContentFollowUp[] = [];
  for (const f of found) {
    if (done.has(f.key)) continue;
    if (f.personId) {
      const [touch] = await db
        .select({ id: activity.id })
        .from(activity)
        .where(
          and(
            eq(activity.personId, f.personId),
            notInArray(activity.type, [...NOT_A_TOUCH]),
            gt(activity.occurredAt, f.at),
          ),
        )
        .limit(1);
      if (touch) continue;
    }
    out.push(f);
  }
  return out.sort(
    (a, b) =>
      (a.priority === b.priority ? 0 : a.priority === "high" ? -1 : 1) ||
      b.at.getTime() - a.at.getTime(),
  );
}

/** Done on a content follow-up: hides it for this rep. Never touches a plan or a person. */
export async function dismissContentFollowUp(db: Db, actor: Actor, key: string, now = new Date()) {
  assertCan(actor, "content.share");
  const [rule, linkId] = key.split(":");
  if (!CONTENT_SUGGESTIONS.includes(rule as ContentSuggestionRule) || !linkId) {
    throw new ContentError("That follow-up isn't one we know.");
  }
  return db.transaction(async (tx) => {
    const [link] = await tx
      .select({
        id: contentShareLink.id,
        createdBy: contentShareLink.createdBy,
        code: contentAsset.code,
      })
      .from(contentShareLink)
      .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
      .where(eq(contentShareLink.id, linkId));
    if (!link) throw new ContentError("That link no longer exists.");
    const [row] = await tx
      .insert(contentSuggestionDone)
      .values({ userId: actor.id, key, at: now })
      .onConflictDoNothing()
      .returning();
    if (row) {
      await writeAudit(tx, {
        userId: actor.id,
        entityType: "Content follow-up",
        recordId: link.id,
        recordName: `${link.code}: ${rule.replace("_", " ")}`,
        action: "Updated",
        before: { done: false },
        after: { done: true, rule },
      });
    }
    return { done: true };
  });
}
