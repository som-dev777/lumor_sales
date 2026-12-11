// Content Library insights (F32 phase 4, D-075, PRD §8.1–8.2): an asset's analytics and
// responses, and the Library's numbers. Only visits that count: opened, not internal (PRD §7.3).
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db/client";
import type { ContentMilestone, ContentType, EndNextStep } from "@/lib/db/enums";
import {
  company,
  contentAsset,
  contentAssetVersion,
  contentEndResponse,
  contentFormSubmission,
  contentMilestone,
  contentShareLink,
  contentViewEvent,
  contentViewSession,
  person,
} from "@/lib/db/schema";

/** Visits that count. */
const counting = and(eq(contentViewSession.opened, true), eq(contentViewSession.isInternal, false));

// --- The step funnel ------------------------------------------------------------------------------

export type FunnelStep = { step: number; viewers: number; drop: number };
export type Funnel = { steps: FunnelStep[]; biggestDropAt: number | null };

/**
 * Viewers who reached each step, from each viewer's furthest step (across their visits). The
 * biggest fall from one step to the next is marked (none when nobody dropped).
 */
export function funnelOf(furthest: number[], stepCount: number): Funnel {
  const steps: FunnelStep[] = [];
  let biggest = 0;
  let biggestDropAt: number | null = null;
  for (let n = 1; n <= stepCount; n++) {
    const viewers = furthest.filter((f) => f >= n).length;
    const drop = n === 1 ? 0 : steps[n - 2].viewers - viewers;
    if (drop > biggest) {
      biggest = drop;
      biggestDropAt = n;
    }
    steps.push({ step: n, viewers, drop });
  }
  return { steps, biggestDropAt };
}

// --- An asset's analytics -------------------------------------------------------------------------

export type Split = { label: string; count: number }[];

export type AssetAnalytics = {
  type: ContentType;
  links: number;
  opens: number;
  viewers: number;
  completedViewers: number;
  /** Viewers who finished ÷ viewers (0–1); null with no viewers. */
  completionRate: number | null;
  /** Average active seconds per visit. */
  averageSeconds: number | null;
  stepCount: number;
  funnel: Funnel;
  downloads: number;
  modes: Split;
  devices: Split;
  ratings: { stars: number; count: number }[];
  averageRating: number | null;
  responses: number;
  tools: Split;
  features: Split;
  nextSteps: { step: EndNextStep; count: number }[];
};

const tally = (values: (string | null | undefined)[], none?: string): Split => {
  const m = new Map<string, number>();
  for (const v of values) {
    const key = v ?? none;
    if (!key) continue;
    m.set(key, (m.get(key) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

const DEVICE_LABEL: Record<string, string> = {
  desktop: "Computer",
  mobile: "Phone",
  tablet: "Tablet",
};

export async function assetAnalytics(db: DbOrTx, assetId: string): Promise<AssetAnalytics | null> {
  const [a] = await db.select().from(contentAsset).where(eq(contentAsset.id, assetId));
  if (!a) return null;
  const [v] = a.currentVersion
    ? await db
        .select()
        .from(contentAssetVersion)
        .where(
          and(
            eq(contentAssetVersion.assetId, a.id),
            eq(contentAssetVersion.version, a.currentVersion),
          ),
        )
    : [];
  const [{ links }] = await db
    .select({ links: sql<number>`count(*)`.mapWith(Number) })
    .from(contentShareLink)
    .where(eq(contentShareLink.assetId, a.id));
  const sessions = await db
    .select({
      id: contentViewSession.id,
      viewerId: contentViewSession.viewerId,
      maxStep: contentViewSession.maxStep,
      stepCount: contentViewSession.stepCount,
      completed: contentViewSession.completed,
      activeSeconds: contentViewSession.activeSeconds,
      mode: contentViewSession.mode,
      device: contentViewSession.device,
    })
    .from(contentViewSession)
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentViewSession.linkId))
    .where(and(eq(contentShareLink.assetId, a.id), counting));

  const isDeck = a.type === "deck";
  const stepCount = Math.max(
    (isDeck ? v?.pageCount : v?.stepCount) ?? 0,
    ...sessions.map((s) => s.stepCount ?? 0),
  );
  const furthest = new Map<string, number>();
  const finished = new Set<string>();
  for (const s of sessions) {
    furthest.set(s.viewerId, Math.max(furthest.get(s.viewerId) ?? 0, s.maxStep));
    if (s.completed) finished.add(s.viewerId);
  }
  const viewers = furthest.size;

  const answers = await db
    .select({
      rating: contentEndResponse.rating,
      mainTool: contentEndResponse.mainTool,
      mainToolOther: contentEndResponse.mainToolOther,
      features: contentEndResponse.features,
      nextStep: contentEndResponse.nextStep,
    })
    .from(contentEndResponse)
    .innerJoin(contentViewSession, eq(contentViewSession.id, contentEndResponse.sessionId))
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentEndResponse.linkId))
    .where(and(eq(contentShareLink.assetId, a.id), eq(contentViewSession.isInternal, false)));
  const rated = answers.map((r) => r.rating).filter((r): r is number => !!r);

  const [{ downloads }] = sessions.length
    ? await db
        .select({ downloads: sql<number>`count(*)`.mapWith(Number) })
        .from(contentViewEvent)
        .where(
          and(
            eq(contentViewEvent.type, "download"),
            inArray(
              contentViewEvent.sessionId,
              sessions.map((s) => s.id),
            ),
          ),
        )
    : [{ downloads: 0 }];

  return {
    type: a.type,
    links,
    opens: sessions.length,
    viewers,
    completedViewers: finished.size,
    completionRate: viewers ? finished.size / viewers : null,
    averageSeconds: sessions.length
      ? Math.round(sessions.reduce((n, s) => n + s.activeSeconds, 0) / sessions.length)
      : null,
    stepCount,
    funnel: funnelOf([...furthest.values()], stepCount),
    downloads,
    modes: tally(
      sessions.map((s) =>
        s.mode === "autoplay" ? "Autoplay" : s.mode === "guided" ? "Guided" : null,
      ),
      isDeck ? undefined : "Didn't start",
    ),
    devices: tally(sessions.map((s) => DEVICE_LABEL[s.device ?? ""] ?? "Other")),
    ratings: [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: rated.filter((r) => r === stars).length,
    })),
    averageRating: rated.length
      ? Math.round((rated.reduce((n, r) => n + r, 0) / rated.length) * 10) / 10
      : null,
    responses: answers.length,
    tools: tally(
      answers.map((r) =>
        r.mainTool === "Other" ? `Other: ${r.mainToolOther ?? "not given"}` : r.mainTool,
      ),
    ),
    features: tally(answers.flatMap((r) => r.features ?? [])),
    nextSteps: (["call", "trial", "exploring"] as const).map((step) => ({
      step,
      count: answers.filter((r) => r.nextStep === step).length,
    })),
  };
}

// --- An asset's responses ---------------------------------------------------------------------------

export type ResponseRow = {
  id: string;
  at: Date;
  personId: string | null;
  personName: string | null;
  /** The name typed on the form (when there's no person, or to show both). */
  formName: string | null;
  email: string | null;
  /** E.164 from the form (D-074): the same visit's, else the viewer's latest on that link. */
  mobile: string | null;
  company: string | null;
  rating: number | null;
  mainTool: string | null;
  features: string[];
  otherText: string | null;
  /** From pages before v2.22.2 (question 4 had checkboxes). */
  otherTools: string[];
  nextStep: EndNextStep | null;
  linkToken: string;
  assetCode: string;
  assetTitle: string;
  linkFor: string;
};

export async function listResponses(
  db: DbOrTx,
  filter: { assetId?: string; linkId?: string; personId?: string; since?: Date; limit?: number },
): Promise<ResponseRow[]> {
  const who = sql<
    string | null
  >`coalesce(${contentViewSession.personId}, ${contentShareLink.personId})`;
  const where = [
    eq(contentViewSession.isInternal, false),
    filter.assetId ? eq(contentShareLink.assetId, filter.assetId) : undefined,
    filter.linkId ? eq(contentShareLink.id, filter.linkId) : undefined,
    filter.personId ? sql`${who} = ${filter.personId}` : undefined,
    filter.since ? gte(contentEndResponse.at, filter.since) : undefined,
  ].filter(Boolean);
  const rows = await db
    .select({
      r: contentEndResponse,
      viewerId: contentViewSession.viewerId,
      personId: person.id,
      personName: person.fullName,
      personEmail: person.email,
      token: contentShareLink.token,
      linkPerson: contentShareLink.personId,
      linkCompany: company.name,
      isPublic: contentShareLink.isPublic,
      code: contentAsset.code,
      title: contentAsset.title,
    })
    .from(contentEndResponse)
    .innerJoin(contentViewSession, eq(contentViewSession.id, contentEndResponse.sessionId))
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentEndResponse.linkId))
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(person, sql`${person.id} = ${who}`)
    .leftJoin(company, eq(company.id, contentShareLink.companyId))
    .where(and(...where))
    .orderBy(desc(contentEndResponse.at))
    .limit(Math.min(filter.limit ?? 200, 500));
  if (!rows.length) return [];

  // The forms of these links: by visit, and each viewer's latest on the link.
  const forms = await db
    .select()
    .from(contentFormSubmission)
    .where(inArray(contentFormSubmission.linkId, [...new Set(rows.map((r) => r.r.linkId))]))
    .orderBy(asc(contentFormSubmission.at));
  const bySession = new Map<string, (typeof forms)[number]>();
  const byViewer = new Map<string, (typeof forms)[number]>();
  for (const f of forms) {
    bySession.set(f.sessionId, f);
    byViewer.set(`${f.viewerId}|${f.linkId}`, f);
  }

  return rows.map((row) => {
    const f = bySession.get(row.r.sessionId) ?? byViewer.get(`${row.viewerId}|${row.r.linkId}`);
    const mobile =
      bySession.get(row.r.sessionId)?.mobile ??
      byViewer.get(`${row.viewerId}|${row.r.linkId}`)?.mobile ??
      null;
    return {
      id: row.r.id,
      at: row.r.at,
      personId: row.personId,
      personName: row.personName,
      formName: f?.name ?? null,
      email: f?.email ?? row.personEmail ?? null,
      mobile,
      company: f?.company ?? row.linkCompany ?? null,
      rating: row.r.rating,
      mainTool:
        row.r.mainTool === "Other"
          ? `Other: ${row.r.mainToolOther ?? "not given"}`
          : row.r.mainTool,
      features: row.r.features ?? [],
      otherText: row.r.otherToolsText,
      otherTools: row.r.otherTools ?? [],
      nextStep: row.r.nextStep,
      linkToken: row.token,
      assetCode: row.code,
      assetTitle: row.title,
      linkFor: row.linkPerson
        ? (row.personName ?? "A person")
        : row.linkCompany
          ? row.linkCompany
          : "Anyone (public)",
    };
  });
}

// --- The Content Library page -----------------------------------------------------------------------

export type AssetListStats = {
  links: number;
  opens: number;
  /** Links with a finished visit ÷ links opened (0–1); null when none was opened. */
  completion: number | null;
  averageRating: number | null;
};

/** The list's columns: links sent, opens, completion and rating per asset. */
export async function assetListStats(
  db: DbOrTx,
  assetIds: string[],
): Promise<Map<string, AssetListStats>> {
  const out = new Map<string, AssetListStats>();
  if (!assetIds.length) return out;
  const links = await db
    .select({
      assetId: contentShareLink.assetId,
      n: sql<number>`count(*)`.mapWith(Number),
    })
    .from(contentShareLink)
    .where(inArray(contentShareLink.assetId, assetIds))
    .groupBy(contentShareLink.assetId);
  const visits = await db
    .select({
      assetId: contentShareLink.assetId,
      opens: sql<number>`count(*)`.mapWith(Number),
      opened: sql<number>`count(distinct ${contentShareLink.id})`.mapWith(Number),
      finished:
        sql<number>`count(distinct case when ${contentViewSession.completed} = 1 then ${contentShareLink.id} end)`.mapWith(
          Number,
        ),
    })
    .from(contentViewSession)
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentViewSession.linkId))
    .where(and(inArray(contentShareLink.assetId, assetIds), counting))
    .groupBy(contentShareLink.assetId);
  const ratings = await db
    .select({
      assetId: contentShareLink.assetId,
      avg: sql<number | null>`avg(${contentEndResponse.rating})`,
    })
    .from(contentEndResponse)
    .innerJoin(contentViewSession, eq(contentViewSession.id, contentEndResponse.sessionId))
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentEndResponse.linkId))
    .where(
      and(inArray(contentShareLink.assetId, assetIds), eq(contentViewSession.isInternal, false)),
    )
    .groupBy(contentShareLink.assetId);
  for (const id of assetIds) {
    const v = visits.find((x) => x.assetId === id);
    const r = ratings.find((x) => x.assetId === id)?.avg;
    out.set(id, {
      links: links.find((x) => x.assetId === id)?.n ?? 0,
      opens: v?.opens ?? 0,
      completion: v && v.opened ? v.finished / v.opened : null,
      averageRating: r === null || r === undefined ? null : Math.round(Number(r) * 10) / 10,
    });
  }
  return out;
}

export type LibraryActivity = {
  since: Date;
  linksCreated: number;
  opens: number;
  viewers: number;
  completions: number;
  averageRating: number | null;
};

/** The Library's activity row: what happened since a time. */
export async function libraryActivity(db: DbOrTx, since: Date): Promise<LibraryActivity> {
  const [{ linksCreated }] = await db
    .select({ linksCreated: sql<number>`count(*)`.mapWith(Number) })
    .from(contentShareLink)
    .where(gte(contentShareLink.createdAt, since));
  const [v] = await db
    .select({
      opens: sql<number>`count(*)`.mapWith(Number),
      viewers: sql<number>`count(distinct ${contentViewSession.viewerId})`.mapWith(Number),
      completions: sql<number>`coalesce(sum(${contentViewSession.completed}), 0)`.mapWith(Number),
    })
    .from(contentViewSession)
    .where(and(counting, gte(contentViewSession.startedAt, since)));
  const [r] = await db
    .select({ avg: sql<number | null>`avg(${contentEndResponse.rating})` })
    .from(contentEndResponse)
    .innerJoin(contentViewSession, eq(contentViewSession.id, contentEndResponse.sessionId))
    .where(and(eq(contentViewSession.isInternal, false), gte(contentEndResponse.at, since)));
  return {
    since,
    linksCreated,
    opens: v?.opens ?? 0,
    viewers: v?.viewers ?? 0,
    completions: v?.completions ?? 0,
    averageRating:
      r?.avg === null || r?.avg === undefined ? null : Math.round(Number(r.avg) * 10) / 10,
  };
}

// --- What viewers did (for Claude) ------------------------------------------------------------------

export type ContentActivityRow = {
  at: Date;
  rule: ContentMilestone;
  personId: string | null;
  personName: string | null;
  linkId: string;
  linkToken: string;
  assetCode: string;
  assetTitle: string;
  companyId: string | null;
  createdById: string | null;
};

/**
 * The milestones (D-075) since a time, oldest first: first open, completed, form, response,
 * download, lead. Optionally for one person, or about one company (its links and its people).
 */
export async function listContentActivity(
  db: DbOrTx,
  filter: { since: Date; personId?: string; companyId?: string; limit?: number },
): Promise<ContentActivityRow[]> {
  const where = [
    gte(contentMilestone.at, filter.since),
    filter.personId ? eq(contentMilestone.personId, filter.personId) : undefined,
    filter.companyId
      ? sql`(${contentShareLink.companyId} = ${filter.companyId} OR ${person.companyId} = ${filter.companyId})`
      : undefined,
  ].filter(Boolean);
  const rows = await db
    .select({
      at: contentMilestone.at,
      rule: contentMilestone.rule,
      personId: contentMilestone.personId,
      personName: person.fullName,
      linkId: contentShareLink.id,
      linkToken: contentShareLink.token,
      assetCode: contentAsset.code,
      assetTitle: contentAsset.title,
      companyId: sql<string | null>`coalesce(${person.companyId}, ${contentShareLink.companyId})`,
      createdById: contentShareLink.createdBy,
    })
    .from(contentMilestone)
    .innerJoin(contentShareLink, eq(contentShareLink.id, contentMilestone.linkId))
    .innerJoin(contentAsset, eq(contentAsset.id, contentShareLink.assetId))
    .leftJoin(person, eq(person.id, contentMilestone.personId))
    .where(and(...where))
    .orderBy(asc(contentMilestone.at))
    .limit(Math.min(filter.limit ?? 100, 500));
  return rows;
}
