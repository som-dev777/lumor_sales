"use server";

// Server Actions for the Content Library (F32, D-069): requireUser() → the same server functions
// as Claude's tools (Admin check and audit inside) → refresh the page.
import { refresh } from "next/cache";
import { z } from "zod";
import { errorMessage, fieldErrorsFrom, type ActionResult } from "@/lib/action-result";
import { getDb } from "@/lib/db/client";
import { CONTENT_UPLOAD_KINDS } from "@/lib/db/enums";
import { assertCan, PermissionError } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { appUrl } from "@/lib/tokens";
import {
  assetCreateSchema,
  assetPatchSchema,
  CHUNK_BYTES,
  contentSettingsSchema,
  formConfigSchema,
} from "@/lib/validation/content";
import { createAsset, findAsset, retireAsset, updateAsset } from "../content/assets";
import { ContentError } from "../content/errors";
import { updateContentSettings } from "../content/settings";
import { MAX_LOGO_BYTES, setCompanyLogo } from "../content/logo";
import { finishUpload, putChunk, startUpload } from "../content/upload";
import { previewTargets, signPreview } from "../content/viewer";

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

/** `updatedAt` is when the form was loaded: refused if someone saved since (D-076). */
export async function saveContentSettings(
  input: unknown,
  updatedAt?: string,
): Promise<ActionResult> {
  const viewer = await requireUser();
  // The Q4 option list is no longer on the form (v2.22.2): the saved one is kept as it is.
  const parsed = contentSettingsSchema.partial({ otherToolOptions: true }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues);
  const at = updatedAt ? new Date(updatedAt) : null;
  return run(async () => {
    try {
      await updateContentSettings(
        getDb(),
        viewer,
        parsed.data,
        at && !Number.isNaN(at.getTime()) ? at : null,
      );
    } catch (e) {
      if (e instanceof ContentError && e.details.conflict) {
        return {
          ok: false,
          error: "Someone saved these settings while you were editing. Reload and try again.",
        };
      }
      throw e;
    }
    refresh();
    return { ok: true, message: "Content settings saved." };
  });
}

// ---- Phase 2 (D-070): preview links and the client logo ----

const previewSchema = z.object({
  as: z.enum(["anyone", "person", "company"]),
  personId: z.string().max(60).optional().nullable(),
  companyId: z.string().max(60).optional().nullable(),
  mode: z.enum(["guided", "autoplay"]).optional().nullable(),
  form: formConfigSchema.optional().nullable(),
});

export type PreviewResult =
  { ok: true; url: string; recordUrl: string | null } | { ok: false; error: string };

/** A signed preview link (3 days, never tracked) for anyone who can share (content.share). */
export async function makePreviewLink(code: string, input: unknown): Promise<PreviewResult> {
  const viewer = await requireUser();
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the preview choices." };
  try {
    assertCan(viewer, "content.share");
    const asset = await findAsset(getDb(), code);
    if (!asset) return { ok: false, error: "That asset doesn't exist." };
    if (!asset.currentVersion) return { ok: false, error: "Upload a version first." };
    const o = parsed.data;
    if (o.as === "person" && !o.personId) return { ok: false, error: "Choose a person." };
    if (o.as === "company" && !o.companyId) return { ok: false, error: "Choose a company." };
    const isDeck = asset.type === "deck";
    const token = signPreview({
      a: asset.id,
      u: viewer.id,
      ...(o.as === "person" ? { p: o.personId! } : {}),
      ...(o.as === "company" ? { c: o.companyId! } : {}),
      ...(o.mode && !isDeck ? { m: o.mode } : {}),
      ...(o.form ? { f: o.form } : {}),
    });
    const url = `${appUrl()}/${isDeck ? "k" : "d"}/${token}`;
    return { ok: true, url, recordUrl: isDeck ? null : `${url}?record=1` };
  } catch (e) {
    if (known(e)) return { ok: false, error: (e as Error).message };
    console.error(e);
    return { ok: false, error: "The preview link couldn't be made. Please try again." };
  }
}

/** People and companies for "Preview as". */
export async function loadPreviewTargets() {
  const viewer = await requireUser();
  assertCan(viewer, "content.share");
  return previewTargets(getDb());
}

/** Admin: the client logo of the company a client asset is made for (FormData: file). */
export async function setClientLogo(code: string, form: FormData): Promise<ActionResult> {
  const viewer = await requireUser();
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Choose a PNG, JPG or SVG file." };
  if (file.size > MAX_LOGO_BYTES) {
    return { ok: false, error: "The logo is over 1 MB. Use a smaller PNG, JPG or SVG." };
  }
  return run(async () => {
    const r = await setCompanyLogo(getDb(), viewer, code, {
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    refresh();
    return { ok: true, message: `Logo saved for ${r.companyName}.` };
  });
}

export async function removeClientLogo(code: string): Promise<ActionResult> {
  const viewer = await requireUser();
  return run(async () => {
    const r = await setCompanyLogo(getDb(), viewer, code, null);
    refresh();
    return { ok: true, message: `Logo removed for ${r.companyName}.` };
  });
}
