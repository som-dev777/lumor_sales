// Errors from the Content Library (F32) whose message is meant for the person (or Claude) as it
// is. `details` carries the full error list of a refused upload, or the current record when a
// save hit a conflict.
import { PermissionError, can, type Actor } from "@/lib/permissions";

export class ContentError extends Error {
  constructor(
    message: string,
    readonly details: {
      errors?: string[];
      warnings?: string[];
      conflict?: boolean;
      current?: unknown;
    } = {},
  ) {
    super(message);
    this.name = "ContentError";
  }
}

/** Admins only: creating, editing, uploading, retiring and settings. */
export function assertManage(actor: Actor): void {
  if (!can(actor, "content.manage")) {
    throw new PermissionError(
      actor.active
        ? "Only an Admin can change the Content Library."
        : "Access disabled, contact your admin",
    );
  }
}
