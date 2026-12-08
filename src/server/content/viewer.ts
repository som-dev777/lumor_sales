// The public viewer pages' data (F32 phase 2, D-070): what a link shows and which files it may
// serve. In phase 2 the only links are signed preview links; phase 3 adds stored share links
// (10 characters) that resolve to the same ViewerData.
//
// Public pages get only what the viewer needs: the asset's title and files, the link's choices,
// the person's FIRST name and the company's name (PRD §12). Never an email, note or other link.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db/client";
import type { ContentType } from "@/lib/db/enums";
import {
  company,
  contentAsset,
  contentAssetVersion,
  contentSettings,
  person,
  type FormConfig,
} from "@/lib/db/schema";
import {
  estimateMinutes,
  playerDataOf,
  viewerFileUrl,
  type Mode,
  type PlayerData,
} from "@/lib/content-player";
import { bookingLinksFor } from "@/server/calendar";

export const PREVIEW_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const DEFAULT_FORM: FormConfig = { name: "required", email: "required", company: "optional" };

/** What a preview link holds: IDs and choices only. */
export type PreviewPayload = {
  /** content_asset.id */
  a: string;
  /** A version to show instead of the current one. */
  v?: number;
  m?: Mode;
  f?: FormConfig;
  /** Preview as this person… */
  p?: string;
  /** …or this company. */
  c?: string;
  /** Who made it (their booking link is "Book a call"). */
  u: string;
  /** Expires at (ms since 1970). */
  e: number;
};

function key(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set.");
  return createHash("sha256").update(`content-preview:${secret}`).digest();
}

const sign = (body: string) =>
  createHmac("sha256", key()).update(body).digest().subarray(0, 18).toString("base64url");

/** A preview link's token: "p." + the payload + "." + its signature. */
export function signPreview(payload: Omit<PreviewPayload, "e">, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, e: now + PREVIEW_TTL_MS })).toString(
    "base64url",
  );
  return `p.${body}.${sign(body)}`;
}

/** The payload, or null when the token was changed, isn't a preview or has expired. */
export function readPreview(token: string, now = Date.now()): PreviewPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "p" || parts[1].length > 2000) return null;
  const [, body, sig] = parts;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as PreviewPayload;
    if (typeof p.a !== "string" || typeof p.u !== "string" || typeof p.e !== "number") return null;
    return p.e > now ? p : null;
  } catch {
    return null;
  }
}

export type ViewerError = { error: "inactive" | "not-ready" };

/** Everything a viewer page shows. Safe to send to a stranger's browser. */
export type ViewerData = {
  token: string;
  /** A preview (or later: a visit by someone signed in): shown, never tracked. */
  internal: boolean;
  type: ContentType;
  title: string;
  version: number;
  mode: Mode;
  form: FormConfig;
  firstName: string | null;
  companyName: string | null;
  minutes: number;
  hasLogo: boolean;
  player: PlayerData | null;
  deck: {
    pdfUrl: string;
    downloadUrl: string;
    downloadName: string;
    pageCount: number | null;
  } | null;
  privacyPolicyUrl: string | null;
  bookingUrl: string | null;
  toolOptions: string[];
  featureOptions: string[];
  otherToolOptions: string[];
};

type Resolved = {
  payload: PreviewPayload;
  asset: typeof contentAsset.$inferSelect;
  version: typeof contentAssetVersion.$inferSelect;
  logoPath: string | null;
  companyName: string | null;
};

/** The link's asset and version. Retired assets keep working on their last version. */
async function resolve(db: DbOrTx, token: string): Promise<Resolved | ViewerError> {
  const payload = readPreview(token);
  if (!payload) return { error: "inactive" };
  const [row] = await db
    .select({ asset: contentAsset, logoPath: company.logoPath, companyName: company.name })
    .from(contentAsset)
    .leftJoin(company, eq(company.id, contentAsset.companyId))
    .where(eq(contentAsset.id, payload.a));
  if (!row) return { error: "inactive" };
  const wanted = payload.v ?? row.asset.currentVersion;
  if (!wanted) return { error: "not-ready" };
  const [version] = await db
    .select()
    .from(contentAssetVersion)
    .where(
      and(eq(contentAssetVersion.assetId, row.asset.id), eq(contentAssetVersion.version, wanted)),
    );
  if (!version) return { error: "not-ready" };
  if (row.asset.type !== "deck" && !version.manifest) return { error: "not-ready" };
  if (row.asset.type === "deck" && !version.pdfPath) return { error: "not-ready" };
  return {
    payload,
    asset: row.asset,
    version,
    logoPath: row.asset.scope === "client" ? row.logoPath : null,
    companyName: row.companyName,
  };
}

/** The rep's booking link for "Book a call": an event with "demo" in its name first. */
export async function repBookingUrl(db: DbOrTx, userId: string): Promise<string | null> {
  const links = await bookingLinksFor(db, userId);
  return (links.find((l) => /demo/i.test(l.name)) ?? links[0])?.link ?? null;
}

const firstNameOf = (full: string) => full.trim().split(/\s+/)[0] || null;

export async function viewerData(db: DbOrTx, token: string): Promise<ViewerData | ViewerError> {
  const r = await resolve(db, token);
  if ("error" in r) return r;
  const { payload: p, asset, version } = r;

  const [settings] = await db.select().from(contentSettings).where(eq(contentSettings.id, 1));
  let firstName: string | null = null;
  let companyName: string | null = null;
  if (p.p) {
    const [who] = await db
      .select({ fullName: person.fullName })
      .from(person)
      .where(eq(person.id, p.p));
    firstName = who ? firstNameOf(who.fullName) : null;
  } else if (p.c) {
    const [co] = await db.select({ name: company.name }).from(company).where(eq(company.id, p.c));
    companyName = co?.name ?? null;
  }

  const fileUrl = (path: string) => viewerFileUrl(token, path);
  const manifest = version.manifest as Parameters<typeof playerDataOf>[0] & {
    estimated_minutes?: number;
  };
  const isDeck = asset.type === "deck";
  const usePptx = isDeck && asset.deckDownload === "pptx" && Boolean(version.pptxPath);
  const slug =
    asset.title
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") || asset.code;

  return {
    token,
    internal: true,
    type: asset.type,
    title: asset.title,
    version: version.version,
    mode: p.m ?? asset.defaultMode ?? settings?.defaultMode ?? "guided",
    form: p.f ?? asset.defaultFormConfig ?? settings?.defaultFormConfig ?? DEFAULT_FORM,
    firstName,
    companyName,
    minutes: estimateMinutes(
      isDeck ? null : manifest.estimated_minutes,
      asset.estimatedMinutes,
      isDeck ? (version.pageCount ?? 4) : (version.stepCount ?? 4),
    ),
    hasLogo: Boolean(r.logoPath),
    player: isDeck ? null : playerDataOf(manifest, (path) => fileUrl(`package/${path}`)),
    deck: isDeck
      ? {
          pdfUrl: fileUrl("deck.pdf"),
          downloadUrl: `${fileUrl(usePptx ? "deck.pptx" : "deck.pdf")}?download=1`,
          downloadName: `${slug}.${usePptx ? "pptx" : "pdf"}`,
          pageCount: version.pageCount,
        }
      : null,
    privacyPolicyUrl: settings?.privacyPolicyUrl ?? null,
    bookingUrl: (await repBookingUrl(db, p.u)) ?? settings?.bookingUrl ?? null,
    toolOptions: settings?.toolOptions ?? [],
    featureOptions: settings?.featureOptions ?? [],
    otherToolOptions: settings?.otherToolOptions ?? [],
  };
}

/**
 * The storage key behind /d/{token}/f/{path}, or null. Only this link's version's files:
 * package/<a file in the package>, deck.pdf, deck.pptx, thumbnail, logo.
 */
export async function viewerFile(db: DbOrTx, token: string, path: string): Promise<string | null> {
  if (path.split("/").some((part) => part === ".." || part === "." || part === "")) return null;
  const r = await resolve(db, token);
  if ("error" in r) return null;
  const v = r.version;
  if (path.startsWith("package/")) {
    const inner = path.slice("package/".length);
    return v.files.includes(inner)
      ? `content/${r.asset.code}/v${v.version}/package/${inner}`
      : null;
  }
  if (path === "deck.pdf") return v.pdfPath;
  if (path === "deck.pptx") return v.pptxPath;
  if (path === "thumbnail") return v.thumbnailPath;
  if (path === "logo") return r.logoPath;
  return null;
}

/** People and companies to preview as (the Preview dialog). */
export async function previewTargets(db: DbOrTx) {
  const [people, companies] = await Promise.all([
    db
      .select({ id: person.id, name: person.fullName, company: company.name })
      .from(person)
      .leftJoin(company, eq(company.id, person.companyId))
      .orderBy(asc(person.fullName))
      .limit(2000),
    db
      .select({ id: company.id, name: company.name })
      .from(company)
      .orderBy(asc(company.name))
      .limit(2000),
  ]);
  return { people, companies };
}
