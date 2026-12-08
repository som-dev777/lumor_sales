// The MCP connector's per-call plumbing (F31, D-067): who is calling, the rate limit, and turning
// errors into plain messages for Claude (never stack traces).
import { and, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { appUrl } from "@/lib/tokens";
import type { Db, DbOrTx } from "@/lib/db/client";
import { mcpRate, user } from "@/lib/db/schema";
import { PermissionError, type Actor } from "@/lib/permissions";
import { addDaysIst, todayIst } from "@/lib/time";
import { ContentError } from "../content/errors";
import { LeadError } from "../leads/companies";
import { getPlaybookSettings } from "../leads/quicklog";
import { GuardrailWarning, touchHistory } from "../plans/enrolment";
import { checkTouch, type TouchKind } from "../plans/guardrails";
import { PlanError } from "../plans/plans";
import { clientName, hasConsent, mayConnect } from "./grants";

/** The signed-in user Claude acts as, and the app (client) making the call. */
export type McpCaller = {
  actor: Actor;
  name: string;
  email: string;
  clientId: string;
  clientName: string;
};

/**
 * From a verified access token to the caller. null (→ 401) when the user is gone, deactivated,
 * not @lumor.tech, or has revoked the app.
 */
export async function resolveCaller(
  db: DbOrTx,
  claims: { sub?: unknown; azp?: unknown; client_id?: unknown },
): Promise<McpCaller | null> {
  const userId = typeof claims.sub === "string" ? claims.sub : null;
  const clientId =
    typeof claims.azp === "string"
      ? claims.azp
      : typeof claims.client_id === "string"
        ? claims.client_id
        : null;
  if (!userId || !clientId) return null;
  const [u] = await db
    .select({
      id: user.id,
      role: user.role,
      active: user.active,
      name: user.name,
      email: user.email,
    })
    .from(user)
    .where(eq(user.id, userId));
  if (!u || !mayConnect(u)) return null;
  if (!(await hasConsent(db, u.id, clientId))) return null;
  return {
    actor: { id: u.id, role: u.role, active: u.active },
    name: u.name,
    email: u.email,
    clientId,
    clientName: (await clientName(db, clientId)) ?? "Claude",
  };
}

export const RATE_LIMIT_PER_MINUTE = 60;

/** Counts one call; throws McpUserError past 60 calls in the current minute. */
export async function countCall(db: Db, userId: string, now = new Date()): Promise<void> {
  const windowStart = Math.floor(now.getTime() / 60_000) * 60_000;
  const [row] = await db
    .insert(mcpRate)
    .values({ userId, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [mcpRate.userId, mcpRate.windowStart],
      set: { count: sql`${mcpRate.count} + 1` },
    })
    .returning({ count: mcpRate.count });
  // Old minutes are cleared now and then.
  if (row.count === 1) {
    await db
      .delete(mcpRate)
      .where(and(eq(mcpRate.userId, userId), lt(mcpRate.windowStart, windowStart - 3_600_000)));
  }
  if (row.count > RATE_LIMIT_PER_MINUTE) {
    throw new McpUserError(
      `Too many calls: at most ${RATE_LIMIT_PER_MINUTE} a minute. Wait a minute and try again.`,
    );
  }
}

/** An error whose message is meant for Claude (and the rep) as it is. */
export class McpUserError extends Error {
  constructor(
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "McpUserError";
  }
}

/**
 * The first day (IST) a touch of this kind breaks no cadence rule, looking up to 60 days ahead.
 * null when none in that time (e.g. the follow-up limit is reached).
 */
export async function nextTouchAllowed(
  db: DbOrTx,
  personId: string,
  kind: TouchKind,
  now = new Date(),
): Promise<string | null> {
  const settings = await getPlaybookSettings(db);
  const history = await touchHistory(db, personId);
  const today = todayIst(now);
  for (let i = 1; i <= 60; i++) {
    const day = addDaysIst(today, i);
    const findings = checkTouch(
      { today: day, touch: { kind }, history, doNotContact: false, nurtureUntil: null },
      settings,
    );
    if (findings.length === 0) return day;
  }
  return null;
}

/** A cadence warning as a refusal Claude can act on. */
export async function cadenceRefusal(
  db: DbOrTx,
  personId: string,
  w: GuardrailWarning,
  kind: TouchKind,
  now = new Date(),
): Promise<McpUserError> {
  const next = await nextTouchAllowed(db, personId, kind, now);
  return new McpUserError(
    `Refused by the cadence rules: ${w.message} ` +
      (next
        ? `The next touch is allowed from ${next}. `
        : "No touch is allowed in the next 60 days. ") +
      "Retry with override: true only if the rep says to log it anyway.",
    {
      refused: "cadence",
      rules: w.findings.map((f) => ({ rule: f.rule, message: f.message })),
      next_touch_allowed: next,
    },
  );
}

/** A plain message for any error, plus details when there are some. */
export function describeError(e: unknown): { message: string; details?: Record<string, unknown> } {
  if (e instanceof McpUserError) {
    return { message: e.message, details: Object.keys(e.details).length ? e.details : undefined };
  }
  if (e instanceof z.ZodError) {
    const parts = e.issues.slice(0, 5).map((i) => {
      const path = i.path.join(".");
      return path ? `${path}: ${i.message}` : i.message;
    });
    return { message: `Invalid input. ${parts.join("; ")}` };
  }
  if (e instanceof PermissionError) {
    return {
      message:
        e.message === "Not allowed"
          ? "Not allowed: you can only change your own leads (or ask an Admin)."
          : e.message,
    };
  }
  if (e instanceof GuardrailWarning) {
    return {
      message: `Refused by the cadence rules: ${e.message} Retry with override: true only if the rep says to log it anyway.`,
    };
  }
  if (e instanceof ContentError) {
    const { errors, warnings } = e.details;
    const details = {
      ...(errors?.length && { errors }),
      ...(warnings?.length && { warnings }),
    };
    return { message: e.message, details: Object.keys(details).length ? details : undefined };
  }
  if (e instanceof LeadError || e instanceof PlanError) {
    const link = e instanceof LeadError && e.link ? ` ${appUrl()}${e.link}` : "";
    return { message: `${e.message}${link}` };
  }
  return { message: "Something went wrong in Sales Hub. Try again in a moment." };
}

/** The app's link to a page, for Claude to show the rep. */
export function pageUrl(path: string): string {
  return `${appUrl()}${path}`;
}
