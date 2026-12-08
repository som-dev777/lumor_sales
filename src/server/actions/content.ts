"use server";

// Server Actions for the Content Library (F32, D-069): requireUser() → the same server functions
// as Claude's tools (Admin check and audit inside) → refresh the page.
import { refresh } from "next/cache";
import { z } from "zod";
import { errorMessage, fieldErrorsFrom, type ActionResult } from "@/lib/action-result";
import { getDb } from "@/lib/db/client";
import { CONTENT_UPLOAD_KINDS } from "@/lib/db/enums";
import { PermissionError } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import {
  assetCreateSchema,
  assetPatchSchema,
  CHUNK_BYTES,
  contentSettingsSchema,
} from "@/lib/validation/content";
import { createAsset, retireAsset, updateAsset } from "../content/assets";
import { ContentError } from "../content/errors";
import { updateContentSettings } from "../content/settings";
import { finishUpload, putChunk, startUpload } from "../content/upload";

const known = (e: unknown) => e instanceof PermissionError || e instanceof ContentError;

async function run(work: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof z.ZodError) return invalid(e.issues);
    if (known(e)) return { ok: false, error: (e as Error).message };
    console.error(e);
    return { ok: false, error: errorMessage(e, "Something went wrong. Please try again.") };
  }
}

const invalid = (issues: Parameters<typeof fieldErrorsFrom>[0]): ActionResult => ({
  ok: false,
  error: "Please fix the highlighted fields.",
  fieldErrors: fieldErrorsFrom(issues),
});

export async function createContentAsset(input: unknown): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = assetCreateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues);
  return run(async () => {
    const a = await createAsset(getDb(), viewer, parsed.data);
    refresh();
    return { ok: true, message: `${a.code} created.`, link: `/library/${a.code}` };
  });
}

/** Saves details; `updatedAt` is the time the form was opened (refused if changed since). */
export async function updateContentAsset(
  code: string,
  input: unknown,
  updatedAt: string,
): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = assetPatchSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues);
  const at = new Date(updatedAt);
  return run(async () => {
    try {
      const a = await updateAsset(
        getDb(),
        viewer,
        code,
        parsed.data,
        Number.isNaN(at.getTime()) ? null : at,
      );
      refresh();
      return { ok: true, message: `${a.code} saved.` };
    } catch (e) {
      if (e instanceof ContentError && e.details.conflict) {
        return {
          ok: false,
          error: "Someone changed this asset while you were editing. Reload and try again.",
        };
      }
      throw e;
    }
  });
}

export async function retireContentAsset(code: string): Promise<ActionResult> {
  const viewer = await requireUser();
  return run(async () => {
    const a = await retireAsset(getDb(), viewer, code);
    refresh();
    return { ok: true, message: `${a.code} retired.` };
  });
}

export type UploadStart =
  | { ok: true; uploadId: string; chunkCount: number; chunkBytes: number }
  | { ok: false; error: string };

const startSchema = z.object({
  asset: z.string().min(1).max(40),
  kind: z.enum(CONTENT_UPLOAD_KINDS),
  fileName: z.string().min(1).max(300),
  totalBytes: z.number().int().positive(),
  changeNote: z.string().max(1000).optional().nullable(),
});

export async function startContentUpload(input: unknown): Promise<UploadStart> {
  const viewer = await requireUser();
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That file can't be uploaded." };
  try {
    const s = await startUpload(getDb(), viewer, parsed.data);
    return { ok: true, uploadId: s.uploadId, chunkCount: s.chunkCount, chunkBytes: s.chunkBytes };
  } catch (e) {
    if (known(e)) return { ok: false, error: (e as Error).message };
    console.error(e);
    return { ok: false, error: "The upload couldn't start. Please try again." };
  }
}

/** One piece (FormData: uploadId, index, chunk). */
export async function uploadContentChunk(
  form: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const viewer = await requireUser();
  const uploadId = String(form.get("uploadId") ?? "");
  const index = Number(form.get("index"));
  const chunk = form.get("chunk");
  if (!(chunk instanceof Blob) || chunk.size > CHUNK_BYTES) {
    return { ok: false, error: "A piece of the file was too big." };
  }
  try {
    await putChunk(getDb(), viewer, uploadId, index, new Uint8Array(await chunk.arrayBuffer()));
    return { ok: true };
  } catch (e) {
    if (known(e)) return { ok: false, error: (e as Error).message };
    console.error(e);
    return { ok: false, error: "A piece of the file didn't arrive. Please try again." };
  }
}

export type UploadFinish =
  | { ok: true; version: number; warnings: string[]; madeReady: boolean }
  | { ok: false; error: string; errors?: string[] };

export async function finishContentUpload(uploadId: string): Promise<UploadFinish> {
  const viewer = await requireUser();
  try {
    const r = await finishUpload(getDb(), viewer, uploadId);
    refresh();
    return { ok: true, version: r.version, warnings: r.warnings, madeReady: r.madeReady };
  } catch (e) {
    if (e instanceof ContentError) {
      return { ok: false, error: e.message, errors: e.details.errors };
    }
    if (known(e)) return { ok: false, error: (e as Error).message };
    console.error(e);
    return { ok: false, error: "The upload couldn't be finished. Please try again." };
  }
}

export async function saveContentSettings(input: unknown): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = contentSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues);
  return run(async () => {
    await updateContentSettings(getDb(), viewer, parsed.data);
    refresh();
    return { ok: true, message: "Content settings saved." };
  });
}
