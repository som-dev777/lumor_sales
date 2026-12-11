// Share links (F32 phase 3, D-072): one tracked link per asset per target (a person, a company,
// or anyone). The Share panel, the asset page and Claude's tools all call these. Making links is
// checked (content.share) and audited with the "Content shared" activity in one transaction.
import { DEFAULT_FORM, formConfigOf } from "@/lib/content-form";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { currentAuditOrigin, writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { ContentType, EndNextStep } from "@/lib/db/enums";
import {
  activity,
  company,
  contentAsset,
  contentEndResponse,
  contentFormSubmission,
  contentSettings,
  contentShareLink,
  contentViewSession,
  person,
  user,
} from "@/lib/db/schema";
import { assertCan, PermissionError, type Actor } from "@/lib/permissions";
import { istDayRange, todayIst, type IstDate } from "@/lib/time";
import { appUrl } from "@/lib/tokens";
import { shareSchema, type ShareInput } from "@/lib/validation/content";
import { saveDeskDraft } from "@/server/ai/desk";
import { resolveStep } from "@/server/plans/enrolment";
import { ContentError } from "./errors";
import { signLinkPreview } from "./viewer";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const TOKEN_LENGTH = 10;

/** 10 characters from A–Z a–z 0–9, from the server's secure random source. */
export function makeToken(): string {
  let out = "";
  for (let i = 0; i < TOKEN_LENGTH; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export const isShareToken = (token: string) => /^[A-Za-z0-9]{10}$/.test(token);

/** The public address of a link: /d/… for tutorials and demos, /k/… for decks. */
export function linkUrl(token: string, type: ContentType): string {
  return `${appUrl()}/${type === "deck" ? "k" : "d"}/${token}`;
}

/** The same link, opened as an internal preview (never counted), for 3 days. */
export function linkPreviewUrl(token: string, type: ContentType, now = Date.now()): string {
  return `${linkUrl(token, type)}?pv=${signLinkPreview(token, now)}`;
}

// --- What can be shared --------------------------------------------------------------------------

export type ShareableAsset = {
  id: string;
  code: string;
  type: ContentType;
  title: string;
  scope: "standard" | "client";
  companyId: string | null;
  companyName: string | null;
  currentVersion: number;
  defaultMode: "guided" | "autoplay" | null;
};

/**
 * Ready assets with a version, for the Share picker: the company's own first, then Standard.
 * Retired and draft assets are left out (owner's decision c); other companies' assets too.
 */
export async function shareableAssets(
  db: DbOrTx,
  companyId: string | null = null,
): Promise<ShareableAsset[]> {
  const rows = await db
    .select({
      id: contentAsset.id,
      code: contentAsset.code,
      type: contentAsset.type,
      title: contentAsset.title,
      scope: contentAsset.scope,
      companyId: contentAsset.companyId,
      companyName: company.name,
      currentVersion: contentAsset.currentVersion,
      defaultMode: contentAsset.defaultMode,
    })
    .from(contentAsset)
    .leftJoin(company, eq(company.id, contentAsset.companyId))
    .where(and(eq(contentAsset.status, "ready"), isNotNull(contentAsset.currentVersion)))
    .orderBy(asc(contentAsset.code));
  return rows
    .filter((r) => r.scope === "standard" || !companyId || r.companyId === companyId)
    .sort(
      (a, b) =>
        Number(b.companyId === companyId && !!companyId) -
        Number(a.companyId === companyId && !!companyId),
    )
    .map((r) => ({ ...r, currentVersion: r.currentVersion! }));
}

// --- Making links --------------------------------------------------------------------------------

export type MadeLink = {
  id: string;
  token: string;
  url: string;
  previewUrl: string;
  assetId: string;
  assetCode: string;
  assetTitle: string;
  assetType: ContentType;
  personId: string | null;
  personName: string | null;
  companyId: string | null;
  companyName: string | null;
  isPublic: boolean;
};

export type ShareResult = {
  links: MadeLink[];
  /** People whose plan step couldn't be marked done, and why. */
  stepProblems: { personId: string; name: string; message: string }[];
  stepsDone: string[];
};

/** End of the chosen day, India time; refused if it has passed. */
function expiryOf(day: string | null, now: Date): Date | null {
  if (!day) return null;
  if (day < todayIst(now))
    throw new ContentError("The expiry date has passed. Pick today or later.");
  return istDayRange(day as IstDate).end;
}

export async function createShareLinks(
  db: Db,
  actor: Actor,
  raw: ShareInput,
  now = new Date(),
): Promise<ShareResult> {
  assertCan(actor, "content.share");
  const parsed = shareSchema.safeParse(raw);
  if (!parsed.success)
    throw new ContentError(parsed.error.issues[0]?.message ?? "Check the share.");
  const input = parsed.data;
  const expiresAt = expiryOf(input.expiresOn, now);
  const assetIds = [...new Set(input.assetIds)];

  const result = await db.transaction(async (tx) => {
    const assets = await tx.select().from(contentAsset).where(inArray(contentAsset.id, assetIds));
    for (const id of assetIds) {
      const a = assets.find((x) => x.id === id);
      if (!a) throw new ContentError("One of the items to share wasn't found.");
      if (a.status !== "ready" || !a.currentVersion) {
        throw new ContentError(
          `${a.code} can't be shared: only Ready items with an uploaded version can be.`,
        );
      }
    }
    const [settings] = await tx.select().from(contentSettings).where(eq(contentSettings.id, 1));

    // The targets: each person (with their company), a company, or public.
    type Target = {
      personId: string | null;
      personName: string | null;
      companyId: string | null;
      companyName: string | null;
      isPublic: boolean;
    };
    let targets: Target[] = [];
    if (input.target.kind === "people") {
      const ids = [...new Set(input.target.personIds)];
      const people = await tx
        .select({
          id: person.id,
          name: person.fullName,
          companyId: person.companyId,
          companyName: company.name,
        })
        .from(person)
        .leftJoin(company, eq(company.id, person.companyId))
        .where(inArray(person.id, ids));
      if (people.length !== ids.length) throw new ContentError("One of the people wasn't found.");
      targets = ids.map((id) => {
        const p = people.find((x) => x.id === id)!;
        return {
          personId: p.id,
          personName: p.name,
          companyId: p.companyId,
          companyName: p.companyName,
          isPublic: false,
        };
      });
    } else if (input.target.kind === "company") {
      const [co] = await tx
        .select({ id: company.id, name: company.name })
        .from(company)
        .where(eq(company.id, input.target.companyId));
      if (!co) throw new ContentError("That company wasn't found.");
      targets = [
        {
          personId: null,
          personName: null,
          companyId: co.id,
          companyName: co.name,
          isPublic: false,
        },
      ];
    } else {
      targets = [
        { personId: null, personName: null, companyId: null, companyName: null, isPublic: true },
      ];
    }

    const via = currentAuditOrigin().source;
    const links: MadeLink[] = [];
    for (const t of targets) {
      for (const id of assetIds) {
        const a = assets.find((x) => x.id === id)!;
        const isDemo = a.type !== "deck";
        const values = {
          assetId: a.id,
          personId: t.personId,
          companyId: t.companyId,
          isPublic: t.isPublic,
          pinnedVersion: input.pinVersion ? a.currentVersion : null,
          mode: isDemo ? (input.mode ?? a.defaultMode ?? settings?.defaultMode ?? "guided") : null,
          formConfig:
            formConfigOf(input.form) ??
            formConfigOf(a.defaultFormConfig) ??
            formConfigOf(settings?.defaultFormConfig) ??
            DEFAULT_FORM,
          expiresAt,
          note: input.note || null,
          createdBy: actor.id,
          createdVia: via,
        };
        let row: typeof contentShareLink.$inferSelect | undefined;
        // A clash between two random 10-character links is next to impossible; try again anyway.
        for (let attempt = 0; attempt < 5 && !row; attempt++) {
          const token = makeToken();
          const [clash] = await tx
            .select({ id: contentShareLink.id })
            .from(contentShareLink)
            .where(eq(contentShareLink.token, token));
          if (clash) continue;
          [row] = await tx
            .insert(contentShareLink)
            .values({ ...values, token })
            .returning();
        }
        if (!row) throw new ContentError("Couldn't make a link. Try again.");
        const who = t.personName ?? t.companyName ?? "anyone";
        await writeAudit(tx, {
          userId: actor.id,
          entityType: "Share link",
          recordId: row.id,
          recordName: `${a.code} for ${who}`,
          action: "Created",
          after: {
            asset: a.code,
            person: t.personId,
            company: t.companyId,
            public: t.isPublic,
            mode: row.mode,
            form: row.formConfig,
            expiresAt: row.expiresAt,
            pinnedVersion: row.pinnedVersion,
            note: row.note,
          },
        });
        links.push({
          id: row.id,
          token: row.token,
          url: linkUrl(row.token, a.type),
          previewUrl: linkPreviewUrl(row.token, a.type, now.getTime()),
          assetId: a.id,
          assetCode: a.code,
          assetTitle: a.title,
          assetType: a.type,
          personId: t.personId,
          personName: t.personName,
          companyId: t.companyId,
          companyName: t.companyName,
          isPublic: t.isPublic,
        });
      }

      // One "Content shared" activity per person, listing what they were sent (PRD §8.3.6).
      if (t.personId) {
        const mine = links.filter((l) => l.personId === t.personId);
        const content = mine.map((l) => `${l.assetCode} ${l.assetTitle}: ${l.url}`).join("\n");
        const [act] = await tx
          .insert(activity)
          .values({
            personId: t.personId,
            companyId: t.companyId,
            userId: actor.id,
            createdBy: actor.id,
            occurredAt: now,
            type: "Content shared",
            content,
          })
          .returning();
        await writeAudit(tx, {
          userId: actor.id,
          entityType: "Activity",
          recordId: act.id,
          recordName: `Content shared with ${t.personName}`,
          action: "Created",
          after: { person: t.personId, type: "Content shared", content },
        });
      }
    }
    return links;
  });

  // Only when asked: complete each person's current plan step through the plan's own logic.
  const stepProblems: ShareResult["stepProblems"] = [];
  const stepsDone: string[] = [];
  if (input.markStepDone && input.target.kind === "people") {
    const seen = new Set<string>();
    for (const l of result) {
      if (!l.personId || seen.has(l.personId)) continue;
      seen.add(l.personId);
      const sent = result.filter((x) => x.personId === l.personId);
      try {
        await resolveStep(db, actor, l.personId, {
          outcome: "sent",
          text: sent.map((x) => `${x.assetTitle}: ${x.url}`).join("\n"),
        });
        stepsDone.push(l.personId);
      } catch (e) {
        stepProblems.push({
          personId: l.personId,
          name: l.personName ?? "",
          message: e instanceof Error ? e.message : "The plan step couldn't be marked done.",
        });
      }
    }
  }
  return { links: result, stepProblems, stepsDone };
}

// --- Add to draft --------------------------------------------------------------------------------

/** Starts a new Outreach Desk draft for the link's person, holding the link (D-072). */
export async function addLinkToDraft(db: Db, actor: Actor, linkId: string) {
  assertCan(actor, "content.share");
  const [row] = await db
    .select({
      link: contentShareLink,
      title: contentAsset.title,
      type: contentAsset.type,
      name: person.fullName,
    })
    .from(contentShareLink)
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(person, eq(person.id, contentShareLink.personId))
    .where(eq(contentShareLink.id, linkId));
  if (!row) throw new ContentError("That link wasn't found.");
  if (!row.link.personId)
    throw new ContentError("Only a link made for a person can go in a draft.");
  const first = (row.name ?? "").trim().split(/\s+/)[0] || "there";
  const text = `Hi ${first}, here's ${row.title}, made to show you around: ${linkUrl(row.link.token, row.type)}`;
  return saveDeskDraft(db, actor, row.link.personId, {
    channel: "LinkedIn message",
    options: [{ label: "With the link", subject: "", text }],
  });
}

// --- Switching a link off ------------------------------------------------------------------------

export async function deactivateShareLink(db: Db, actor: Actor, ref: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ link: contentShareLink, code: contentAsset.code })
      .from(contentShareLink)
      .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
      .where(sql`${contentShareLink.id} = ${ref} OR ${contentShareLink.token} = ${ref}`);
    if (!row) throw new ContentError("That link wasn't found.");
    if (!row.link.createdBy) throw new PermissionError("Only an Admin can switch this link off.");
    assertCan(actor, "content.link", { ownerId: row.link.createdBy });
    if (!row.link.isActive) return row.link;
    const [after] = await tx
      .update(contentShareLink)
      .set({ isActive: false, deactivatedAt: now })
      .where(eq(contentShareLink.id, row.link.id))
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Share link",
      recordId: row.link.id,
      recordName: `${row.code} link ${row.link.token}`,
      action: "Deactivated",
      before: { isActive: true },
      after: { isActive: false },
    });
    return after;
  });
}

// --- Changing a link's last day (phase 4) ---------------------------------------------------------

/** Sets or clears a link's last day (YYYY-MM-DD, India time; null = no end). Maker or Admin. */
export async function setLinkExpiry(
  db: Db,
  actor: Actor,
  ref: string,
  expiresOn: string | null,
  now = new Date(),
) {
  if (expiresOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
    throw new ContentError("Pick a date.");
  }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ link: contentShareLink, code: contentAsset.code })
      .from(contentShareLink)
      .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
      .where(sql`${contentShareLink.id} = ${ref} OR ${contentShareLink.token} = ${ref}`);
    if (!row) throw new ContentError("That link wasn't found.");
    if (!row.link.createdBy) throw new PermissionError("Only an Admin can change this link.");
    assertCan(actor, "content.link", { ownerId: row.link.createdBy });
    const expiresAt = expiryOf(expiresOn, now);
    const [after] = await tx
      .update(contentShareLink)
      .set({ expiresAt })
      .where(eq(contentShareLink.id, row.link.id))
      .returning();
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Share link",
      recordId: row.link.id,
      recordName: `${row.code} link ${row.link.token}`,
      action: "Updated",
      before: { expiresAt: row.link.expiresAt?.toISOString() ?? null },
      after: { expiresAt: expiresAt?.toISOString() ?? null },
    });
    return after;
  });
}

// --- Listing links with their counts --------------------------------------------------------------

const maker = alias(user, "maker");

export type LinkStats = {
  opens: number;
  viewers: number;
  maxStep: number;
  stepCount: number | null;
  completed: boolean;
  activeSeconds: number;
  lastOpenedAt: Date | null;
  /** Who viewers turned out to be (phase 4): the person, else the name on the form. */
  identified: string[];
  /** The latest end-screen answer's rating and next step (phase 4). */
  rating: number | null;
  nextStep: EndNextStep | null;
};

export type ShareLinkView = MadeLink & {
  isActive: boolean;
  expiresAt: Date | null;
  /** Past its last day. */
  expired: boolean;
  createdAt: Date;
  createdByName: string | null;
  createdById: string | null;
  mode: string | null;
  pinnedVersion: number | null;
  note: string | null;
  stats: LinkStats;
};

/** Counts per link from visits that count: opened, not internal (PRD §7.1, §7.3). */
export async function statsFor(db: DbOrTx, linkIds: string[]): Promise<Map<string, LinkStats>> {
  const out = new Map<string, LinkStats>();
  for (let i = 0; i < linkIds.length; i += 400) {
    const rows = await db
      .select({
        linkId: contentViewSession.linkId,
        opens: sql<number>`count(*)`.mapWith(Number),
        viewers: sql<number>`count(distinct ${contentViewSession.viewerId})`.mapWith(Number),
        maxStep: sql<number>`max(${contentViewSession.maxStep})`.mapWith(Number),
        stepCount: sql<number | null>`max(${contentViewSession.stepCount})`,
        completed: sql<number>`max(${contentViewSession.completed})`.mapWith(Number),
        active: sql<number>`sum(${contentViewSession.activeSeconds})`.mapWith(Number),
        last: sql<number | null>`max(${contentViewSession.startedAt})`,
      })
      .from(contentViewSession)
      .where(
        and(
          inArray(contentViewSession.linkId, linkIds.slice(i, i + 400)),
          eq(contentViewSession.opened, true),
          eq(contentViewSession.isInternal, false),
        ),
      )
      .groupBy(contentViewSession.linkId);
    for (const r of rows) {
      out.set(r.linkId, {
        opens: r.opens,
        viewers: r.viewers,
        maxStep: r.maxStep ?? 0,
        stepCount: r.stepCount === null ? null : Number(r.stepCount),
        completed: r.completed === 1,
        activeSeconds: r.active ?? 0,
        lastOpenedAt: r.last === null ? null : new Date(Number(r.last)),
        identified: [],
        rating: null,
        nextStep: null,
      });
    }
    const ids = [...out.keys()].filter((id) => linkIds.slice(i, i + 400).includes(id));
    if (!ids.length) continue;
    // Identified viewers: the visit's person, else the name typed on the form.
    const named = await db
      .selectDistinct({
        linkId: contentViewSession.linkId,
        name: sql<string | null>`coalesce(${person.fullName}, ${contentFormSubmission.name})`,
      })
      .from(contentViewSession)
      .leftJoin(person, eq(person.id, contentViewSession.personId))
      .leftJoin(contentFormSubmission, eq(contentFormSubmission.sessionId, contentViewSession.id))
      .where(
        and(
          inArray(contentViewSession.linkId, ids),
          eq(contentViewSession.opened, true),
          eq(contentViewSession.isInternal, false),
        ),
      );
    for (const n of named) {
      const s = out.get(n.linkId);
      if (s && n.name && !s.identified.includes(n.name)) s.identified.push(n.name);
    }
    // The latest answer on each link (from visits that count).
    const answers = await db
      .select({
        linkId: contentEndResponse.linkId,
        rating: contentEndResponse.rating,
        next: contentEndResponse.nextStep,
      })
      .from(contentEndResponse)
      .innerJoin(contentViewSession, eq(contentViewSession.id, contentEndResponse.sessionId))
      .where(and(inArray(contentEndResponse.linkId, ids), eq(contentViewSession.isInternal, false)))
      .orderBy(asc(contentEndResponse.at));
    for (const a of answers) {
      const s = out.get(a.linkId);
      if (!s) continue;
      if (a.rating) s.rating = a.rating;
      if (a.next) s.nextStep = a.next;
    }
  }
  return out;
}

const NO_STATS: LinkStats = {
  opens: 0,
  viewers: 0,
  maxStep: 0,
  stepCount: null,
  completed: false,
  activeSeconds: 0,
  lastOpenedAt: null,
  identified: [],
  rating: null,
  nextStep: null,
};

export async function listShareLinks(
  db: DbOrTx,
  filter: {
    /** One link, by its id or token (get_link_stats). */
    link?: string;
    assetId?: string;
    personId?: string;
    companyId?: string;
    /** The company card (phase 4): its own links, its people's, and its client assets'. */
    aboutCompanyId?: string;
    since?: Date;
    limit?: number;
  },
  now = new Date(),
): Promise<ShareLinkView[]> {
  const where = [
    filter.link
      ? sql`(${contentShareLink.id} = ${filter.link} OR ${contentShareLink.token} = ${filter.link})`
      : undefined,
    filter.assetId ? eq(contentShareLink.assetId, filter.assetId) : undefined,
    filter.personId ? eq(contentShareLink.personId, filter.personId) : undefined,
    filter.companyId ? eq(contentShareLink.companyId, filter.companyId) : undefined,
    filter.since ? gte(contentShareLink.createdAt, filter.since) : undefined,
    filter.aboutCompanyId
      ? sql`(${contentShareLink.companyId} = ${filter.aboutCompanyId}
          OR ${contentShareLink.personId} IN (SELECT ${person.id} FROM ${person} WHERE ${person.companyId} = ${filter.aboutCompanyId})
          OR ${contentShareLink.assetId} IN (SELECT ${contentAsset.id} FROM ${contentAsset} WHERE ${contentAsset.companyId} = ${filter.aboutCompanyId}))`
      : undefined,
  ].filter(Boolean);
  const rows = await db
    .select({
      link: contentShareLink,
      code: contentAsset.code,
      title: contentAsset.title,
      type: contentAsset.type,
      personName: person.fullName,
      companyName: company.name,
      makerName: maker.name,
    })
    .from(contentShareLink)
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(person, eq(person.id, contentShareLink.personId))
    .leftJoin(company, eq(company.id, contentShareLink.companyId))
    .leftJoin(maker, eq(maker.id, contentShareLink.createdBy))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(contentShareLink.createdAt))
    .limit(Math.min(filter.limit ?? 200, 500));
  const stats = await statsFor(
    db,
    rows.map((r) => r.link.id),
  );
  return rows.map((r) => ({
    id: r.link.id,
    token: r.link.token,
    url: linkUrl(r.link.token, r.type),
    previewUrl: linkPreviewUrl(r.link.token, r.type),
    assetId: r.link.assetId,
    assetCode: r.code,
    assetTitle: r.title,
    assetType: r.type,
    personId: r.link.personId,
    personName: r.personName,
    companyId: r.link.companyId,
    companyName: r.companyName,
    isPublic: r.link.isPublic,
    isActive: r.link.isActive,
    expiresAt: r.link.expiresAt,
    expired: r.link.expiresAt !== null && r.link.expiresAt.getTime() <= now.getTime(),
    createdAt: r.link.createdAt,
    createdByName: r.makerName,
    createdById: r.link.createdBy,
    mode: r.link.mode,
    pinnedVersion: r.link.pinnedVersion,
    note: r.link.note,
    stats: stats.get(r.link.id) ?? NO_STATS,
  }));
}
