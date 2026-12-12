// Form rules for Content Library phase 5 (F32, D-076): the YouTube register and update requests.
// Used by the app's forms and again on the server (Claude's tools go through the same rules).
import { z } from "zod";
import { UPDATE_REQUEST_STATUSES, YT_PLAYLIST_STATUSES, YT_VIDEO_STATUSES } from "../db/enums";

/** PL-001, VID-001, UR-001: a prefix, a dash, at least 3 digits. */
export const YT_CODE_PATTERN = /^(PL|VID)-(\d{3,6})$/;
export const REQUEST_CODE_PATTERN = /^UR-(\d{3,6})$/;
/** UR- codes named in free text, e.g. a version's change note. */
export const REQUEST_CODES_IN_TEXT = /\bUR-\d{3,6}\b/gi;

const YT_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character video ID in a YouTube link (watch, youtu.be, shorts, embed, live), or null. */
export function youtubeIdOf(link: string | null | undefined): string | null {
  if (!link) return null;
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") id = parts[0] ?? null;
  else if (YT_HOSTS.has(host)) {
    if (parts[0] === "watch") id = u.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/** True for a youtube.com link (a playlist or a channel page). */
export function isYoutubeLink(link: string): boolean {
  try {
    const host = new URL(link.trim()).hostname.toLowerCase();
    return YT_HOSTS.has(host) || host === "youtu.be";
  } catch {
    return false;
  }
}

/** "12:34", "1:02:03" or "754" (seconds) → seconds; null when empty; NaN when unreadable. */
export function parseDuration(text: string | null | undefined): number | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  const m = /^(?:(\d+):)?([0-5]?\d):([0-5]\d)$/.exec(t);
  if (!m) return Number.NaN;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** 754 → "12:34"; 3723 → "1:02:03". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const optionalLink = z
  .string()
  .trim()
  .max(500, "That link is too long.")
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => {
    if (v === null) return true;
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Use a full link starting with https://");

const title = z.string().trim().min(2, "Enter a title.").max(150, "Use at most 150 characters.");

export const playlistFields = {
  title,
  url: optionalLink.refine(
    (v) => v === null || isYoutubeLink(v),
    "Use a YouTube link (youtube.com/playlist?list=…).",
  ),
  description: optionalText(2000),
  status: z.enum(YT_PLAYLIST_STATUSES),
};
export const playlistSchema = z.object(playlistFields);
export const playlistPatchSchema = z.object(playlistFields).partial();
export type PlaylistInput = z.input<typeof playlistSchema>;
export type PlaylistPatch = z.input<typeof playlistPatchSchema>;

export const videoFields = {
  title,
  url: optionalLink.refine(
    (v) => v === null || youtubeIdOf(v) !== null,
    "Use a YouTube video link (youtube.com/watch?v=… or youtu.be/…).",
  ),
  status: z.enum(YT_VIDEO_STATUSES),
  publishDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a date like 2026-12-31."),
  durationSeconds: z
    .number()
    .int("Use whole seconds.")
    .min(1, "Use a length of at least 1 second.")
    .max(86_400, "Use a length under 24 hours.")
    .optional()
    .nullable()
    .transform((v) => v ?? null),
  sourceAssetCode: z
    .string()
    .trim()
    .max(20)
    .optional()
    .nullable()
    .transform((v) => (v ? v.toUpperCase() : null)),
  description: optionalText(5000),
  notes: optionalText(2000),
};
export const videoSchema = z.object(videoFields);
export const videoPatchSchema = z.object(videoFields).partial();
export type VideoInput = z.input<typeof videoSchema>;
export type VideoPatch = z.input<typeof videoPatchSchema>;

/** Update requests: what changed (required) and up to 3 screenshots. */
export const MAX_REQUEST_FILES = 3;
export const MAX_REQUEST_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_REQUEST_TOTAL_BYTES = 4 * 1024 * 1024;

export const requestNotesSchema = z
  .string()
  .trim()
  .min(3, "Say what changed.")
  .max(4000, "Use at most 4000 characters.");

export const resolveSchema = z.object({
  status: z.enum(UPDATE_REQUEST_STATUSES),
  version: z.number().int().min(1).optional().nullable(),
  note: optionalText(2000),
});
export type ResolveInput = z.input<typeof resolveSchema>;
