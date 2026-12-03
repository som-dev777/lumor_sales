"use server";

// Connected apps and the "Allow Claude" consent (F31, D-067).
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { errorMessage, type ActionResult } from "@/lib/action-result";
import { getAuth } from "@/lib/auth";
import { getDb } from "@/lib/db/client";
import { requireUser } from "@/lib/session";
import {
  CONNECT_REFUSED_MESSAGE,
  mayConnect,
  recordConnected,
  revokeConnectedApp,
} from "../mcp/grants";

const consentSchema = z.object({ accept: z.boolean(), oauthQuery: z.string().min(1).max(8000) });

/** Allow or Deny on the consent page. Redirects back to the app (Claude) either way. */
export async function decideConsent(input: unknown): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = consentSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "That request is incomplete. Start again from Claude." };
  const { accept, oauthQuery } = parsed.data;
  if (accept && !mayConnect(viewer)) return { ok: false, error: CONNECT_REFUSED_MESSAGE };

  let url: string;
  try {
    const result = (await getAuth().api.oauth2Consent({
      body: { accept, oauth_query: oauthQuery },
      // A copy: Better Auth sets headers on it, and Next's request headers are read-only.
      headers: new Headers(await headers()),
    })) as { url?: string };
    if (!result?.url) throw new Error("No address to go back to.");
    url = result.url;
  } catch (e) {
    console.error("OAuth consent failed:", e instanceof Error ? e.message : e);
    return {
      ok: false,
      error: errorMessage(e, "That request has expired. Start again from Claude."),
    };
  }
  const clientId = new URLSearchParams(oauthQuery).get("client_id");
  if (accept && clientId) await recordConnected(getDb(), viewer, clientId);
  redirect(url);
}

/** Settings → Connected apps → Revoke. */
export async function revokeApp(clientId: unknown): Promise<ActionResult> {
  const viewer = await requireUser();
  const parsed = z.string().min(1).max(500).safeParse(clientId);
  if (!parsed.success) return { ok: false, error: "Pick an app to revoke." };
  try {
    await revokeConnectedApp(getDb(), viewer, parsed.data);
  } catch (e) {
    return { ok: false, error: errorMessage(e, "Couldn't revoke that app.") };
  }
  refresh();
  return { ok: true, message: "Access revoked." };
}
