"use server";

// Server Actions for Content Library phase 5 (F32, D-076): the YouTube register and update
// requests. requireUser() → the same server functions as Claude's tools (permission check and
// audit inside, in one transaction) → refresh the page.
import { refresh } from "next/cache";
import { z } from "zod";
import { errorMessage, fieldErrorsFrom, type ActionResult } from "@/lib/action-result";
import { getDb } from "@/lib/db/client";
import { UPDATE_REQUEST_STATUSES, YT_VIDEO_STATUSES } from "@/lib/db/enums";
import { PermissionError } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import {
  MAX_REQUEST_FILE_BYTES,
  MAX_REQUEST_FILES,
  MAX_REQUEST_TOTAL_BYTES,
  parseDuration,
  playlistSchema,
  videoSchema,
} from "@/lib/validation/youtube";
import { ContentError } from "../content/errors";
import { createUpdateRequest, resolveUpdateRequest } from "../content/requests";
import {
  createPlaylist,
  createVideo,
  deleteYoutubeItem,
  orderPlaylists,
  setPlaylistItems,
  updatePlaylist,
  updateVideo,
} from "../content/youtube";

const invalid = (issues: Parameters<typeof fieldErrorsFrom>[0]): ActionResult => ({
  ok: false,
  error: "Please fix the highlighted fields.",
  fieldErrors: fieldErrorsFrom(issues),
});

const CONFLICT = "Someone changed this while you were editing. Reload and try again.";

async function run(work: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof z.ZodError) return invalid(e.issues);
    if (e instanceof ContentError && e.details.conflict) return { ok: false, error: CONFLICT };
    if (e instanceof PermissionError || e instanceof ContentError) {
      return { ok: false, error: e.message };
    }
    console.error(e);
    return { ok: false, error: errorMessage(e, "Something went wrong. Please try again.") };
  }
}

const when = (s: string | null | undefined) => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** New playlist (no code) or edit (code + the time the form was opened). */
export async function savePlaylist(
  code: string | null,
  input: unknown,
  updatedAt?: string | null,
): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = playlistSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues);
  return run(async () => {
    const db = getDb();
    const p = code
      ? await updatePlaylist(db, viewer, code, parsed.data, when(updatedAt))
      : await createPlaylist(db, viewer, parsed.data);
    refresh();
    return {
      ok: true,
      message: `${p.code} ${code ? "saved" : "created"}.`,
      link: `/library/youtube/${p.code}`,
    };
  });
}

/** The form sends the length as typed ("12:34"); it is stored in seconds. */
const videoForm = z
  .object({ duration: z.string().max(20).optional().nullable() })
  .passthrough()
  .transform((v, ctx) => {
    const seconds = parseDuration(v.duration);
    if (Number.isNaN(seconds)) {
      ctx.addIssue({
        code: "custom",
        path: ["duration"],
        message: "Use minutes:seconds, like 12:34.",
      });
      return z.NEVER;
    }
    const { duration, ...rest } = v;
    void duration;
    return { ...rest, durationSeconds: seconds };
  });

export async function saveVideo(
  code: string | null,
  input: unknown,
  updatedAt?: string | null,
): Promise<ActionResult> {
  const viewer = await requireUser();
  const form = videoForm.safeParse(input);
  if (!form.success) return invalid(form.error.issues);
  const parsed = videoSchema.safeParse(form.data);
  if (!parsed.success) return invalid(parsed.error.issues);
  return run(async () => {
    const db = getDb();
    const v = code
      ? await updateVideo(db, viewer, code, parsed.data, when(updatedAt))
      : await createVideo(db, viewer, parsed.data);
    refresh();
    return {
      ok: true,
      message: `${v.code} ${code ? "saved" : "created"}.`,
      link: `/library/youtube/${v.code}`,
    };
  });
}

/** Inline status change from the Videos list. */
export async function setVideoStatus(code: string, status: string): Promise<ActionResult> {
  const viewer = await requireUser();
  const s = z.enum(YT_VIDEO_STATUSES).safeParse(status);
  if (!s.success) return { ok: false, error: "Choose a status." };
  return run(async () => {
    const v = await updateVideo(getDb(), viewer, code, { status: s.data });
    refresh();
    return { ok: true, message: `${v.code}: ${s.data}.` };
  });
}

const codes = z.array(z.string().min(1).max(20)).max(500);

/** A playlist's videos, first to last; refused if it changed since the page was loaded. */
export async function savePlaylistItems(
  code: string,
  videoCodes: unknown,
  updatedAt: string,
): Promise<ActionResult> {
  const viewer = await requireUser();
  const list = codes.safeParse(videoCodes);
  if (!list.success) return { ok: false, error: "That list of videos isn't valid." };
  return run(async () => {
    const p = await setPlaylistItems(getDb(), viewer, code, list.data, when(updatedAt));
    refresh();
    return { ok: true, message: `${p.code} saved: ${p.videoCodes.length} videos.` };
  });
}

export async function savePlaylistOrder(playlistCodes: unknown): Promise<ActionResult> {
  const viewer = await requireUser();
  const list = codes.safeParse(playlistCodes);
  if (!list.success) return { ok: false, error: "That order isn't valid." };
  return run(async () => {
    await orderPlaylists(getDb(), viewer, list.data);
    refresh();
    return { ok: true, message: "Playlist order saved." };
  });
}

export async function deleteYoutube(code: string): Promise<ActionResult> {
  const viewer = await requireUser();
  return run(async () => {
    const r = await deleteYoutubeItem(getDb(), viewer, code);
    refresh();
    return { ok: true, message: `${r.code} deleted.`, link: "/library?tab=youtube" };
  });
}

// ---- Update requests ----

/** Update demo (FormData: notes, files). Anyone signed in. */
export async function raiseUpdateRequest(code: string, form: FormData): Promise<ActionResult> {
  const viewer = await requireUser();
  const notes = String(form.get("notes") ?? "");
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_REQUEST_FILES) {
    return { ok: false, error: `Attach at most ${MAX_REQUEST_FILES} screenshots.` };
  }
  if (files.some((f) => f.size > MAX_REQUEST_FILE_BYTES)) {
    return { ok: false, error: "Each screenshot must be 2 MB or less." };
  }
  if (files.reduce((n, f) => n + f.size, 0) > MAX_REQUEST_TOTAL_BYTES) {
    return { ok: false, error: "The screenshots are over 4 MB together. Use smaller images." };
  }
  return run(async () => {
    const r = await createUpdateRequest(getDb(), viewer, {
      asset: code,
      notes,
      files: await Promise.all(
        files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      ),
    });
    refresh();
    return { ok: true, message: `${r.code} sent. The Admins have been told.` };
  });
}

const resolveForm = z.object({
  status: z.enum(UPDATE_REQUEST_STATUSES),
  version: z.number().int().min(1).optional().nullable(),
  note: z.string().max(2000).optional().nullable(),
});

/** Admin: In progress, Done (with a version), Dismiss or Reopen. */
export async function moveUpdateRequest(
  code: string,
  input: unknown,
  updatedAt: string,
): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = resolveForm.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues);
  return run(async () => {
    const r = await resolveUpdateRequest(getDb(), viewer, code, parsed.data, when(updatedAt));
    refresh();
    return {
      ok: true,
      message:
        r.status === "done"
          ? `${r.code} done (version ${r.resolvedVersion}).`
          : `${r.code}: ${r.status.replace("_", " ")}.`,
    };
  });
}
