// Permanent asset IDs (F32, PRD §3): TUT-001, DEMO-001, DECK-001. Each prefix counts up on its
// own in content_counter, so a number is never handed out twice, even after Claude supplies one
// out of order. Assets are never deleted, so an ID never comes back.
import { eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db/client";
import type { ContentType } from "@/lib/db/enums";
import { contentAsset, contentCounter } from "@/lib/db/schema";
import { CODE_PATTERN, CODE_PREFIX } from "@/lib/validation/content";
import { ContentError } from "./errors";

/** "DEMO-7" style numbers are written with at least 3 digits: DEMO-007. */
export function formatCode(prefix: string, n: number): string {
  return `${prefix}-${String(n).padStart(3, "0")}`;
}

/** The prefix and number of an ID, or null when it isn't one. */
export function parseCode(code: string): { prefix: string; n: number } | null {
  const m = CODE_PATTERN.exec(code.trim().toUpperCase());
  return m ? { prefix: m[1], n: Number(m[2]) } : null;
}

/**
 * The ID for a new asset, inside the transaction that creates it. A supplied ID must match the
 * type and be free; the counter then carries on after the highest number used.
 */
export async function allocateCode(
  tx: DbOrTx,
  type: ContentType,
  supplied: string | null,
): Promise<string> {
  const prefix = CODE_PREFIX[type];
  await tx.insert(contentCounter).values({ prefix, last: 0 }).onConflictDoNothing();
  if (supplied) {
    const parsed = parseCode(supplied);
    if (!parsed || parsed.prefix !== prefix) {
      throw new ContentError(
        `A ${type}'s ID starts with ${prefix}-, like ${formatCode(prefix, 7)}.`,
      );
    }
    const code = formatCode(prefix, parsed.n);
    const [taken] = await tx
      .select({ id: contentAsset.id })
      .from(contentAsset)
      .where(eq(contentAsset.code, code));
    if (taken) throw new ContentError(`${code} is already taken. IDs are never reused.`);
    await tx
      .update(contentCounter)
      .set({ last: sql`max(${contentCounter.last}, ${parsed.n})` })
      .where(eq(contentCounter.prefix, prefix));
    return code;
  }
  const [row] = await tx
    .update(contentCounter)
    .set({ last: sql`${contentCounter.last} + 1` })
    .where(eq(contentCounter.prefix, prefix))
    .returning({ last: contentCounter.last });
  let n = row.last;
  // An ID made before the counter existed (none today) is skipped rather than reused.
  for (;;) {
    const code = formatCode(prefix, n);
    const [taken] = await tx
      .select({ id: contentAsset.id })
      .from(contentAsset)
      .where(eq(contentAsset.code, code));
    if (!taken) return code;
    n++;
    await tx.update(contentCounter).set({ last: n }).where(eq(contentCounter.prefix, prefix));
  }
}

/**
 * Phase 5 (D-076): the next free PL-, VID- or UR- ID, or a supplied one, from the same counter.
 * `taken` says whether a code is in use or was ever used (a deleted playlist's or video's ID is
 * found in the audit log), so an ID never comes back.
 */
export async function allocateRegistryCode(
  tx: DbOrTx,
  prefix: "PL" | "VID" | "UR",
  supplied: string | null | undefined,
  taken: (code: string) => Promise<boolean>,
  what: string,
): Promise<string> {
  await tx.insert(contentCounter).values({ prefix, last: 0 }).onConflictDoNothing();
  const [counter] = await tx
    .select({ last: contentCounter.last })
    .from(contentCounter)
    .where(eq(contentCounter.prefix, prefix));
  if (supplied) {
    const m = new RegExp(`^${prefix}-(\\d{3,6})$`).exec(supplied.trim().toUpperCase());
    if (!m) {
      throw new ContentError(
        `A ${what}'s ID starts with ${prefix}-, like ${formatCode(prefix, 7)}.`,
      );
    }
    const n = Number(m[1]);
    const code = formatCode(prefix, n);
    if (await taken(code))
      throw new ContentError(`${code} is already taken. IDs are never reused.`);
    await tx
      .update(contentCounter)
      .set({ last: sql`max(${contentCounter.last}, ${n})` })
      .where(eq(contentCounter.prefix, prefix));
    return code;
  }
  let n = counter.last + 1;
  while (await taken(formatCode(prefix, n))) n++;
  await tx.update(contentCounter).set({ last: n }).where(eq(contentCounter.prefix, prefix));
  return formatCode(prefix, n);
}
