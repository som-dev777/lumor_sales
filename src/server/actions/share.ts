"use server";

// Server Actions for sharing content and Demo leads (F32 phase 3, D-072): requireUser() → the
// same server functions as Claude's tools (permission check and audit inside) → refresh.
import { refresh } from "next/cache";
import { getDb } from "@/lib/db/client";
import { PermissionError } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import type { ShareInput } from "@/lib/validation/content";
import { ContentError } from "../content/errors";
import { dismissDemoLead, linkDemoLead, promoteDemoLead } from "../content/leads";
import {
  addLinkToDraft,
  createShareLinks,
  deactivateShareLink,
  shareableAssets,
  type ShareableAsset,
  type ShareResult,
} from "../content/share";
import { LeadError } from "../leads/companies";
import { PlanError } from "../plans/plans";

type Result<T = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string };

const known = (e: unknown) =>
  e instanceof PermissionError ||
  e instanceof ContentError ||
  e instanceof LeadError ||
  e instanceof PlanError;

async function run<T extends object>(
  work: () => Promise<{ ok: true; message?: string } & T>,
  fallback: string,
): Promise<Result<T>> {
  try {
    return await work();
  } catch (e) {
    if (known(e)) return { ok: false, error: (e as Error).message };
    console.error(e);
    return { ok: false, error: fallback };
  }
}

/** Ready assets for the Share panel (the company's own first). */
export async function loadShareables(
  companyId: string | null,
): Promise<Result<{ assets: ShareableAsset[] }>> {
  await requireUser();
  return run(
    async () => ({ ok: true, assets: await shareableAssets(getDb(), companyId) }),
    "The list couldn't be loaded. Please try again.",
  );
}

export async function shareContent(input: ShareInput): Promise<Result<ShareResult>> {
  const viewer = await requireUser();
  return run(async () => {
    const result = await createShareLinks(getDb(), viewer, input);
    refresh();
    const n = result.links.length;
    return { ok: true, message: `${n} link${n === 1 ? "" : "s"} made.`, ...result };
  }, "The links couldn't be made. Please try again.");
}

export async function addShareToDraft(linkId: string): Promise<Result> {
  const viewer = await requireUser();
  return run(async () => {
    await addLinkToDraft(getDb(), viewer, linkId);
    return { ok: true, message: "Added to a new draft on the Outreach Desk." };
  }, "The draft couldn't be saved. Please try again.");
}

export async function deactivateLink(id: string): Promise<Result> {
  const viewer = await requireUser();
  return run(async () => {
    await deactivateShareLink(getDb(), viewer, id);
    refresh();
    return { ok: true, message: "Link switched off." };
  }, "The link couldn't be switched off. Please try again.");
}

export async function promoteLead(
  id: string,
  input: { companyName: string; fullName?: string | null },
): Promise<Result<{ personId: string }>> {
  const viewer = await requireUser();
  return run(async () => {
    const row = await promoteDemoLead(getDb(), viewer, id, input);
    refresh();
    return { ok: true, message: `${row.fullName} added to People.`, personId: row.id };
  }, "The person couldn't be added. Please try again.");
}

export async function linkLead(id: string, personId: string): Promise<Result> {
  const viewer = await requireUser();
  return run(async () => {
    const p = await linkDemoLead(getDb(), viewer, id, personId);
    refresh();
    return { ok: true, message: `Linked to ${p.name}.` };
  }, "The lead couldn't be linked. Please try again.");
}

export async function dismissLead(id: string): Promise<Result> {
  const viewer = await requireUser();
  return run(async () => {
    await dismissDemoLead(getDb(), viewer, id);
    refresh();
    return { ok: true, message: "Dismissed." };
  }, "The lead couldn't be dismissed. Please try again.");
}
