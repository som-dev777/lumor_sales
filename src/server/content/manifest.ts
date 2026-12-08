// A demo or tutorial package's manifest.json (F32, PRD §5): its shape, then the checks between
// its parts. Errors refuse the upload (every one is listed); warnings are kept with the version.
import { z } from "zod";

export const PLACEMENTS = ["top", "bottom", "left", "right", "center"] as const;
export const DEFAULT_CANVAS = { width: 1440, height: 810 };
/** Callout lengths the player is designed for (PRD §6.4): longer only warns. */
export const CALLOUT_TITLE_MAX = 60;
export const CALLOUT_BODY_MAX = 180;

const idField = z.string().min(1).max(60);

const hotspotSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});

const stepSchema = z.object({
  id: idField,
  chapter: idField,
  screen: idField,
  screen_state: z.string().max(500).nullable().optional(),
  hotspot: hotspotSchema.nullable().optional(),
  callout: z.object({
    title: z.string().max(300),
    body: z.string().max(2000),
    placement: z.string().optional(),
  }),
  advance: z.enum(["hotspot", "next"]),
  autoplay_ms: z.number().int().min(500).max(120_000).optional(),
});

export const manifestSchema = z.object({
  asset_id: z.string().min(1).max(20),
  version: z.number().int().positive().optional(),
  title: z.string().max(200).optional(),
  canvas: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .optional(),
  estimated_minutes: z.number().positive().max(120).optional(),
  chapters: z.array(z.object({ id: idField, title: z.string().min(1).max(200) })).max(100),
  screens: z.array(z.object({ id: idField, src: z.string().min(1).max(300) })).max(500),
  steps: z.array(stepSchema).max(1000),
});
export type Manifest = z.infer<typeof manifestSchema>;

export type ManifestCheck = {
  errors: string[];
  warnings: string[];
  manifest: Manifest | null;
};

const where = (path: PropertyKey[]) =>
  path.reduce<string>(
    (s, p) => (typeof p === "number" ? `${s}[${p}]` : s ? `${s}.${String(p)}` : String(p)),
    "",
  );

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/**
 * Checks manifest.json's text against PRD §5. `files` = the paths in the package; `assetCode` =
 * the asset it's uploaded to; `version` = the version Sales Hub will give it.
 */
export function checkManifest(
  text: string,
  ctx: { assetCode: string; files: Set<string>; version: number },
): ManifestCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { errors: ["manifest.json isn't valid JSON."], warnings, manifest: null };
  }
  const parsed = manifestSchema.safeParse(json);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 50)) {
      errors.push(`manifest.json ${where(issue.path) || "(top)"}: ${issue.message}`);
    }
    return { errors, warnings, manifest: null };
  }
  const m = parsed.data;
  const canvas = m.canvas ?? DEFAULT_CANVAS;

  if (m.asset_id.toUpperCase() !== ctx.assetCode) {
    errors.push(`asset_id is ${m.asset_id}, but this upload is for ${ctx.assetCode}.`);
  }
  if (canvas.width * 9 !== canvas.height * 16) {
    errors.push(`canvas ${canvas.width}×${canvas.height} isn't 16:9 (e.g. 1440×810).`);
  }
  if (m.chapters.length === 0) errors.push("chapters is empty: add at least one chapter.");
  if (m.screens.length === 0) errors.push("screens is empty: add at least one screen.");
  if (m.steps.length === 0) errors.push("steps is empty: add at least one step.");

  for (const [what, list] of [
    ["chapter", m.chapters],
    ["screen", m.screens],
    ["step", m.steps],
  ] as const) {
    for (const id of duplicates(list.map((x) => x.id))) {
      errors.push(`Two or more ${what}s have the id "${id}"; ids must be unique.`);
    }
  }

  for (const s of m.screens) {
    const src = s.src.replace(/^\.\//, "");
    if (!ctx.files.has(src)) errors.push(`Screen ${s.id}: ${s.src} isn't in the zip.`);
    else if (!/\.html?$/i.test(src)) errors.push(`Screen ${s.id}: ${s.src} isn't an .html file.`);
  }

  const chapterIds = new Set(m.chapters.map((c) => c.id));
  const screenIds = new Set(m.screens.map((s) => s.id));
  m.steps.forEach((st, i) => {
    const name = `Step ${st.id} (#${i + 1})`;
    if (!screenIds.has(st.screen)) errors.push(`${name}: screen "${st.screen}" doesn't exist.`);
    if (!chapterIds.has(st.chapter)) errors.push(`${name}: chapter "${st.chapter}" doesn't exist.`);
    const p = st.callout.placement;
    if (p !== undefined && !(PLACEMENTS as readonly string[]).includes(p)) {
      errors.push(`${name}: placement "${p}" isn't one of ${PLACEMENTS.join(", ")}.`);
    }
    if (st.advance === "hotspot" && !st.hotspot) {
      errors.push(`${name}: advance is "hotspot" but there's no hotspot (use advance "next").`);
    }
    if (st.hotspot) {
      const h = st.hotspot;
      if (h.w <= 0 || h.h <= 0) errors.push(`${name}: the hotspot needs a width and height.`);
      else if (h.x < 0 || h.y < 0 || h.x + h.w > canvas.width || h.y + h.h > canvas.height) {
        errors.push(
          `${name}: the hotspot (x ${h.x}, y ${h.y}, ${h.w}×${h.h}) is outside the ${canvas.width}×${canvas.height} canvas.`,
        );
      }
    }
    if (st.callout.title.length > CALLOUT_TITLE_MAX) {
      warnings.push(`${name}: callout title is over ${CALLOUT_TITLE_MAX} characters.`);
    }
    if (st.callout.body.length > CALLOUT_BODY_MAX) {
      warnings.push(`${name}: callout body is over ${CALLOUT_BODY_MAX} characters.`);
    }
  });

  if (m.version !== undefined && m.version !== ctx.version) {
    warnings.push(
      `The manifest says version ${m.version}; Sales Hub saves it as version ${ctx.version}.`,
    );
  }
  if (m.estimated_minutes === undefined) {
    warnings.push("estimated_minutes is missing; the welcome screen won't say how long it takes.");
  }
  return { errors, warnings, manifest: m };
}

/** A short outline of a manifest: its chapters with their step titles. */
export function outlineOf(m: Manifest | null) {
  if (!m) return [];
  return m.chapters.map((c) => ({
    id: c.id,
    title: c.title,
    steps: m.steps
      .filter((s) => s.chapter === c.id)
      .map((s) => ({ id: s.id, title: s.callout.title, screen: s.screen })),
  }));
}
