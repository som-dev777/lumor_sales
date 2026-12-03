// Connected apps (F31, D-067): who may allow Claude in, the apps a user has allowed, revoking.
import { and, desc, eq, max } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { isSignupDomain } from "@/lib/auth-rules";
import type { Db, DbOrTx } from "@/lib/db/client";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";

export const CONNECT_REFUSED_MESSAGE =
  "Only active Lumor Sales Hub users with an @lumor.tech email can connect Claude.";

/** Only an active user with an @lumor.tech email may allow an app in. */
export function mayConnect(viewer: Actor & { email: string }): boolean {
  return viewer.active && isSignupDomain(viewer.email);
}

/** The app's name as it registered (e.g. "Claude"), for the consent page and the audit. */
export async function clientName(db: DbOrTx, clientId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: oauthClient.name })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId));
  return row ? (row.name ?? "An unnamed app") : null;
}

/** Does this user still allow this app? (Revoking deletes the consent.) */
export async function hasConsent(db: DbOrTx, userId: string, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .limit(1);
  return !!row;
}

export type ConnectedApp = {
  clientId: string;
  name: string;
  connectedAt: Date;
  lastUsedAt: Date | null;
};

/** The apps this user has allowed, newest first. */
export async function listConnectedApps(db: DbOrTx, actor: Actor): Promise<ConnectedApp[]> {
  assertCan(actor, "mcp.connect");
  const rows = await db
    .select({
      clientId: oauthConsent.clientId,
      name: oauthClient.name,
      connectedAt: oauthConsent.createdAt,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, actor.id))
    .orderBy(desc(oauthConsent.createdAt));
  const used = await db
    .select({ clientId: oauthRefreshToken.clientId, last: max(oauthRefreshToken.createdAt) })
    .from(oauthRefreshToken)
    .where(eq(oauthRefreshToken.userId, actor.id))
    .groupBy(oauthRefreshToken.clientId);
  const lastBy = new Map(used.map((u) => [u.clientId, u.last]));
  return rows.map((r) => ({
    clientId: r.clientId,
    name: r.name ?? "An unnamed app",
    connectedAt: r.connectedAt,
    lastUsedAt: lastBy.get(r.clientId) ?? null,
  }));
}

/** Records that the user allowed an app in (the consent itself is saved by Better Auth). */
export async function recordConnected(db: Db, actor: Actor, clientId: string): Promise<void> {
  assertCan(actor, "mcp.connect");
  const name = (await clientName(db, clientId)) ?? clientId;
  await db.transaction(async (tx) => {
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Connected app",
      recordId: clientId,
      recordName: name,
      action: "Created",
      after: { app: name, userId: actor.id },
    });
  });
}

/** Revoke: the app's tokens and the user's consent go at once; the next call gets 401. */
export async function revokeConnectedApp(db: Db, actor: Actor, clientId: string): Promise<void> {
  assertCan(actor, "mcp.connect");
  const name = (await clientName(db, clientId)) ?? clientId;
  await db.transaction(async (tx) => {
    const mine = (t: typeof oauthAccessToken | typeof oauthRefreshToken | typeof oauthConsent) =>
      and(eq(t.userId, actor.id), eq(t.clientId, clientId));
    const removed = await tx.delete(oauthConsent).where(mine(oauthConsent)).returning();
    if (removed.length === 0) throw new Error("That app isn't connected.");
    await tx.delete(oauthAccessToken).where(mine(oauthAccessToken));
    await tx.delete(oauthRefreshToken).where(mine(oauthRefreshToken));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: "Connected app",
      recordId: clientId,
      recordName: name,
      action: "Deleted",
      before: { app: name, userId: actor.id },
    });
  });
}
