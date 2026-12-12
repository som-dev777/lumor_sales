// Update requests (F32 phase 5, PRD §8.8, D-076): "this demo needs updating" → UR-001. Anyone
// signed in raises one (with up to 3 screenshots); Admins move it to in progress, done (with the
// version that answers it) or dismissed. Claude reads them, uploads a version whose change note
// names the request, and resolves it. Every change is audited in the same transaction.
import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, like } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { currentAuditOrigin, writeAudit } from "@/lib/audit";
import type { Db, DbOrTx } from "@/lib/db/client";
import type { UpdateRequestStatus } from "@/lib/db/enums";
import {
  auditLog,
  contentAsset,
  contentAssetVersion,
  contentUpdateRequest,
  user,
  type RequestAttachment,
} from "@/lib/db/schema";
import { assertCan, type Actor } from "@/lib/permissions";
import { fileStore } from "@/lib/storage";
import {
  MAX_REQUEST_FILE_BYTES,
  MAX_REQUEST_FILES,
  MAX_REQUEST_TOTAL_BYTES,
  REQUEST_CODES_IN_TEXT,
  requestNotesSchema,
  resolveSchema,
  type ResolveInput,
} from "@/lib/validation/youtube";
import { addNotificationsTx } from "../notifications";
import { findAsset } from "./assets";
import { allocateRegistryCode } from "./codes";
import { assertManage, ContentError } from "./errors";

type RequestRow = typeof contentUpdateRequest.$inferSelect;

export const REQUEST_ENTITY = "Update request";
export const OPEN_STATUSES: UpdateRequestStatus[] = ["open", "in_progress"];
export const REQUEST_STATUS_LABEL: Record<UpdateRequestStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
  dismissed: "Dismissed",
};

const requester = alias(user, "ur_requester");
const resolver = alias(user, "ur_resolver");
const editor = alias(user, "ur_editor");

export type RequestView = RequestRow & {
  assetCode: string;
  assetTitle: string;
  requestedByName: string | null;
  resolvedByName: string | null;
  updatedByLabel: string | null;
};

async function selectRequests(
  db: DbOrTx,
  where: ReturnType<typeof and> | undefined,
  limit = 500,
): Promise<RequestView[]> {
  const rows = await db
    .select({
      r: contentUpdateRequest,
      assetCode: contentAsset.code,
      assetTitle: contentAsset.title,
      requestedByName: requester.name,
      resolvedByName: resolver.name,
      editorName: editor.name,
    })
    .from(contentUpdateRequest)
    .innerJoin(contentAsset, eq(contentAsset.id, contentUpdateRequest.assetId))
    .leftJoin(requester, eq(requester.id, contentUpdateRequest.createdBy))
    .leftJoin(resolver, eq(resolver.id, contentUpdateRequest.resolvedBy))
    .leftJoin(editor, eq(editor.id, contentUpdateRequest.updatedBy))
    .where(where)
    .orderBy(desc(contentUpdateRequest.createdAt))
    .limit(limit);
  return rows.map((x) => ({
    ...x.r,
    assetCode: x.assetCode,
    assetTitle: x.assetTitle,
    requestedByName: x.requestedByName,
    resolvedByName: x.resolvedByName,
    updatedByLabel: x.editorName
      ? x.r.updatedVia === "mcp"
        ? `${x.editorName} via Claude`
        : x.editorName
      : null,
  }));
}

export async function findRequest(db: DbOrTx, ref: string): Promise<RequestView | null> {
  const r = ref.trim();
  const [row] = await selectRequests(
    db,
    and(
      /^[0-9a-f-]{36}$/i.test(r)
        ? eq(contentUpdateRequest.id, r)
        : eq(contentUpdateRequest.code, r.toUpperCase()),
    ),
    1,
  );
  return row ?? null;
}

export type RequestFilters = {
  assetId?: string;
  /** "open" (open and in progress), one status, or "all" (default). */
  status?: UpdateRequestStatus | "open_any" | "all";
  since?: Date;
  limit?: number;
};

export async function listUpdateRequests(db: DbOrTx, actor: Actor, f: RequestFilters = {}) {
  assertCan(actor, "content.view");
  const conds = [];
  if (f.assetId) conds.push(eq(contentUpdateRequest.assetId, f.assetId));
  if (f.status === "open_any") conds.push(inArray(contentUpdateRequest.status, OPEN_STATUSES));
  else if (f.status && f.status !== "all") conds.push(eq(contentUpdateRequest.status, f.status));
  if (f.since) conds.push(gt(contentUpdateRequest.updatedAt, f.since));
  return selectRequests(db, conds.length ? and(...conds) : undefined, f.limit ?? 500);
}

/** How many open (or in progress) requests each asset has: the "Update requested" badge. */
export async function openRequestCounts(db: DbOrTx, assetIds?: string[]) {
  if (assetIds && assetIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ assetId: contentUpdateRequest.assetId })
    .from(contentUpdateRequest)
    .where(
      and(
        inArray(contentUpdateRequest.status, OPEN_STATUSES),
        assetIds ? inArray(contentUpdateRequest.assetId, assetIds) : undefined,
      ),
    );
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.assetId, (out.get(r.assetId) ?? 0) + 1);
  return out;
}

/** The UR- codes a change note names that belong to this asset, with their status. */
export async function requestsNamedIn(db: DbOrTx, assetId: string, note: string | null) {
  const codes = [...new Set((note ?? "").match(REQUEST_CODES_IN_TEXT) ?? [])].map((c) =>
    c.toUpperCase(),
  );
  if (!codes.length) return [];
  const rows = await db
    .select({ code: contentUpdateRequest.code, status: contentUpdateRequest.status })
    .from(contentUpdateRequest)
    .where(
      and(eq(contentUpdateRequest.assetId, assetId), inArray(contentUpdateRequest.code, codes)),
    );
  return rows;
}

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);

/** png, jpg or webp (by their first bytes, not the name), else null. */
export function screenshotKind(bytes: Uint8Array): "png" | "jpg" | "webp" | null {
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "jpg";
  if (starts(bytes, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "webp";
  }
  return null;
}

const TYPE_OF = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;

/** Checks screenshots before anything is stored; every problem in one message. */
export function checkScreenshots(files: { name: string; bytes: Uint8Array }[]) {
  if (files.length > MAX_REQUEST_FILES) {
    throw new ContentError(`Attach at most ${MAX_REQUEST_FILES} screenshots.`);
  }
  const total = files.reduce((n, f) => n + f.bytes.length, 0);
  if (total > MAX_REQUEST_TOTAL_BYTES) {
    throw new ContentError("The screenshots are over 4 MB together. Use smaller images.");
  }
  return files.map((f) => {
    if (f.bytes.length === 0) throw new ContentError(`${f.name} is empty.`);
    if (f.bytes.length > MAX_REQUEST_FILE_BYTES) {
      throw new ContentError(`${f.name} is over 2 MB. Use a smaller image.`);
    }
    const kind = screenshotKind(f.bytes);
    if (!kind) throw new ContentError(`${f.name} isn't a PNG, JPG or WebP image.`);
    return { ...f, kind };
  });
}

/** Admins to tell about a new request (not the one who raised it). */
async function adminsBut(tx: DbOrTx, actorId: string) {
  const rows = await tx
    .select({ id: user.id, role: user.role, active: user.active })
    .from(user)
    .where(eq(user.role, "Admin"));
  return rows.filter((r) => r.active && r.id !== actorId).map((r) => r.id);
}

export async function createUpdateRequest(
  db: Db,
  actor: Actor,
  input: { asset: string; notes: string; files?: { name: string; bytes: Uint8Array }[] },
) {
  assertCan(actor, "content.share");
  const notes = requestNotesSchema.parse(input.notes);
  const asset = await findAsset(db, input.asset);
  if (!asset) throw new ContentError(`${input.asset} isn't in the Content Library.`);
  if (asset.status === "retired") {
    throw new ContentError(`${asset.code} is retired, so it won't be updated.`);
  }
  const files = checkScreenshots(input.files ?? []);
  // Files first (under the request's own id), then the row; files are removed if that fails.
  const id = crypto.randomUUID();
  const store = await fileStore();
  const attachments: RequestAttachment[] = [];
  for (const [i, f] of files.entries()) {
    const path = `content/requests/${id}/${i + 1}-${randomBytes(4).toString("hex")}.${f.kind}`;
    await store.put(path, f.bytes);
    attachments.push({
      path,
      name: f.name.replace(/[^\w .()-]/g, "_").slice(0, 120) || `screenshot-${i + 1}.${f.kind}`,
      size: f.bytes.length,
      type: TYPE_OF[f.kind],
    });
  }
  const via = currentAuditOrigin().source;
  try {
    await db.transaction(async (tx) => {
      const code = await allocateRegistryCode(
        tx,
        "UR",
        null,
        async (c) => {
          const [row] = await tx
            .select({ id: contentUpdateRequest.id })
            .from(contentUpdateRequest)
            .where(eq(contentUpdateRequest.code, c));
          if (row) return true;
          const [old] = await tx
            .select({ id: auditLog.id })
            .from(auditLog)
            .where(
              and(eq(auditLog.entityType, REQUEST_ENTITY), like(auditLog.recordName, `${c} %`)),
            )
            .limit(1);
          return Boolean(old);
        },
        "request",
      );
      const [row] = await tx
        .insert(contentUpdateRequest)
        .values({
          id,
          code,
          assetId: asset.id,
          notes,
          attachments,
          createdBy: actor.id,
          updatedBy: actor.id,
          updatedVia: via,
        })
        .returning();
      await writeAudit(tx, {
        userId: actor.id,
        entityType: REQUEST_ENTITY,
        recordId: row.id,
        recordName: `${row.code} ${asset.code}`,
        action: "Created",
        after: {
          code: row.code,
          asset: asset.code,
          notes,
          screenshots: attachments.map((a) => a.name),
          status: "open",
        },
      });
      const admins = await adminsBut(tx, actor.id);
      const [me] = await tx.select({ name: user.name }).from(user).where(eq(user.id, actor.id));
      await addNotificationsTx(
        tx,
        actor.id,
        admins.map((userId) => ({
          userId,
          kind: "content" as const,
          title: `Update requested: ${asset.code}`,
          body: `${me?.name ?? "Someone"}${via === "mcp" ? " via Claude" : ""} asked for ${asset.code} ${asset.title} to be updated (${row.code}): ${notes}`,
          link: `/library/${asset.code}?tab=requests`,
        })),
      );
    });
  } catch (e) {
    await Promise.all(attachments.map((a) => store.delete(a.path).catch(() => undefined)));
    throw e;
  }
  return (await findRequest(db, id))!;
}

/**
 * Admin: move a request (in progress, done, dismissed, or open again). Done links a version: the
 * one given, else the asset's current one. With `expectedUpdatedAt`, nothing is saved when the
 * request changed since (a conflict carrying the current record).
 */
export async function resolveUpdateRequest(
  db: Db,
  actor: Actor,
  ref: string,
  input: ResolveInput,
  expectedUpdatedAt?: Date | null,
) {
  assertManage(actor);
  const d = resolveSchema.parse(input);
  const via = currentAuditOrigin().source;
  const id = await db.transaction(async (tx) => {
    const current = await findRequest(tx, ref);
    if (!current) throw new ContentError(`${ref} isn't an update request.`);
    if (expectedUpdatedAt && current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new ContentError(
        `${current.code} was changed (${current.updatedAt.toISOString()} by ${current.updatedByLabel ?? "someone"}) since you read it. Nothing was saved.`,
        { conflict: true, current },
      );
    }
    let version: number | null = null;
    if (d.status === "done") {
      const [asset] = await tx
        .select({ current: contentAsset.currentVersion })
        .from(contentAsset)
        .where(eq(contentAsset.id, current.assetId));
      version = d.version ?? asset?.current ?? null;
      if (!version) {
        throw new ContentError(
          `${current.assetCode} has no uploaded version yet. Upload the updated one first.`,
        );
      }
      const [v] = await tx
        .select({ id: contentAssetVersion.id })
        .from(contentAssetVersion)
        .where(
          and(
            eq(contentAssetVersion.assetId, current.assetId),
            eq(contentAssetVersion.version, version),
          ),
        );
      if (!v) throw new ContentError(`${current.assetCode} has no version ${version}.`);
    }
    const closing = d.status === "done" || d.status === "dismissed";
    const next = {
      status: d.status,
      resolvedVersion: version,
      resolutionNote: d.note ?? (d.status === current.status ? current.resolutionNote : null),
      resolvedBy: closing ? actor.id : null,
      resolvedAt: closing ? new Date() : null,
    };
    const before = {
      status: current.status,
      version: current.resolvedVersion,
      note: current.resolutionNote,
    };
    const after = { status: next.status, version: next.resolvedVersion, note: next.resolutionNote };
    if (JSON.stringify(before) === JSON.stringify(after)) return current.id;
    await tx
      .update(contentUpdateRequest)
      .set({ ...next, updatedBy: actor.id, updatedVia: via, updatedAt: new Date() })
      .where(eq(contentUpdateRequest.id, current.id));
    await writeAudit(tx, {
      userId: actor.id,
      entityType: REQUEST_ENTITY,
      recordId: current.id,
      recordName: `${current.code} ${current.assetCode}`,
      action: "Updated",
      before,
      after,
    });
    if (closing && current.createdBy && current.createdBy !== actor.id) {
      const [who] = await tx
        .select({ active: user.active })
        .from(user)
        .where(eq(user.id, current.createdBy));
      if (who?.active) {
        await addNotificationsTx(tx, actor.id, [
          {
            userId: current.createdBy,
            kind: "content",
            title:
              d.status === "done"
                ? `${current.assetCode} updated (${current.code})`
                : `Update request dismissed (${current.code})`,
            body:
              d.status === "done"
                ? `Version ${version} of ${current.assetCode} ${current.assetTitle} answers your request${d.note ? `: ${d.note}` : "."}`
                : `${current.assetCode} ${current.assetTitle}: your request was dismissed${d.note ? `: ${d.note}` : "."}`,
            link: `/library/${current.assetCode}?tab=requests`,
          },
        ]);
      }
    }
    return current.id;
  });
  return (await findRequest(db, id))!;
}
