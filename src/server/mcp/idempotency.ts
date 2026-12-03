// Safe retries (F31): a create or log call with the same client_ref (by the same user) returns
// the record already made instead of making a second one.
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db/client";
import { activity, company, deskEntry, person, plan } from "@/lib/db/schema";

const TABLES = { person, company, activity, deskEntry, plan } as const;
export type RefTable = keyof typeof TABLES;

/** The record this user already made with this client_ref, if any (its id). */
export async function findByClientRef(
  db: DbOrTx,
  table: RefTable,
  userId: string,
  clientRef: string | null | undefined,
): Promise<string | null> {
  if (!clientRef) return null;
  const t = TABLES[table];
  const [row] = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.createdBy, userId), eq(t.clientRef, clientRef)))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Remembers the client_ref on a record just made (bookkeeping only, not audited). Returns the id
 * of the record that holds it: a concurrent retry that got there first wins.
 */
export async function stampClientRef(
  db: DbOrTx,
  table: RefTable,
  id: string,
  userId: string,
  clientRef: string | null | undefined,
): Promise<string> {
  if (!clientRef) return id;
  const t = TABLES[table];
  try {
    await db.update(t).set({ clientRef }).where(eq(t.id, id));
    return id;
  } catch {
    return (await findByClientRef(db, table, userId, clientRef)) ?? id;
  }
}
