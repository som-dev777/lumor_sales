// One-time import of the Outreach Desk artifact's people and threads (F31; Admin only).
// Idempotent: people are matched on external_ref (then LinkedIn, email, name + company), thread
// entries carry client_ref "import:<external_ref>:<ref or position>", so running it again adds
// nothing twice. Entries go in as history (no cadence check), through the conversation thread.
import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { activity, person } from "@/lib/db/schema";
import { assertCan } from "@/lib/permissions";
import { personSchema } from "@/lib/validation/leads";
import { setBrief } from "../../ai/desk";
import { addEntryTx } from "../../conversation";
import { createPersonTx } from "../../leads/people";
import { linkExternalRef, savePersonResearch } from "../../leads/research";
import { describeError, type McpCaller } from "../context";
import { findByClientRef } from "../idempotency";
import type { importOutreachDeskInput } from "../schemas";
import { findExistingPerson } from "./people";

type ImportInput = z.infer<typeof importOutreachDeskInput>;
type ImportPerson = ImportInput["people"][number];

/** Stop starting new people after this long, so one call stays well inside the time limit. */
const TIME_BUDGET_MS = 7000;

export type ImportReport = {
  created: { external_ref: string; person_id: string }[];
  updated: { external_ref: string; person_id: string }[];
  skipped: { external_ref: string; reason: string }[];
  entries_added: number;
  entries_skipped: number;
  entry_errors: { external_ref: string; at: string; reason: string }[];
  not_processed: string[];
};

async function upsertPerson(db: Db, caller: McpCaller, p: ImportPerson, r: ImportReport) {
  const [byRef] = await db
    .select({ id: person.id })
    .from(person)
    .where(eq(person.externalRef, p.external_ref));
  let id = byRef?.id ?? null;
  let created = false;
  if (!id) {
    const match = await findExistingPerson(db, p);
    if (match) {
      id = match.id;
      await linkExternalRef(db, caller.actor, id, p.external_ref);
    }
  }
  if (!id) {
    const data = personSchema.parse({
      fullName: p.full_name,
      companyName: p.company,
      title: p.title ?? null,
      linkedinUrl: p.linkedin_url ?? null,
      email: p.email ?? null,
      notes: p.notes ?? null,
      stage: p.stage ?? "Prospect",
      lostReason: p.stage === "Lost" ? "Other" : null,
    });
    const row = await db.transaction(async (tx) => {
      const made = await createPersonTx(tx, caller.actor, data, {
        importedFrom: "Outreach Desk",
        externalRef: p.external_ref,
      });
      await tx.update(person).set({ externalRef: p.external_ref }).where(eq(person.id, made.id));
      return made;
    });
    id = row.id;
    created = true;
  }
  if (p.research || p.current_tool) {
    await savePersonResearch(db, caller.actor, id, {
      research: p.research ?? undefined,
      currentTool: p.current_tool ?? undefined,
    });
  }
  if (p.brief) await setBrief(db, caller.actor, id, p.brief);
  (created ? r.created : r.updated).push({ external_ref: p.external_ref, person_id: id });
  return id;
}

async function importThread(
  db: Db,
  caller: McpCaller,
  p: ImportPerson,
  personId: string,
  r: ImportReport,
  now: Date,
) {
  const entries = [...(p.thread ?? [])].sort((a, b) => a.at.localeCompare(b.at));
  for (const [i, e] of entries.entries()) {
    const clientRef = `import:${p.external_ref}:${e.ref ?? i}`;
    if (await findByClientRef(db, "activity", caller.actor.id, clientRef)) {
      r.entries_skipped++;
      continue;
    }
    try {
      await db.transaction(async (tx) => {
        const row = await addEntryTx(
          tx,
          caller.actor,
          personId,
          {
            from: e.from,
            channel: e.from === "request" ? "LinkedIn" : (e.channel ?? "LinkedIn"),
            at: new Date(e.at),
            text: e.text,
          },
          { now, history: true },
        );
        if (row) {
          await tx
            .update(activity)
            .set({ clientRef, ...(e.subject ? { subject: e.subject } : {}) })
            .where(eq(activity.id, row.id));
        }
      });
      r.entries_added++;
    } catch (err) {
      r.entry_errors.push({
        external_ref: p.external_ref,
        at: e.at,
        reason: describeError(err).message,
      });
    }
  }
}

export async function importOutreachDeskTool(
  db: Db,
  caller: McpCaller,
  input: ImportInput,
  now = new Date(),
  clock: () => number = Date.now,
): Promise<ImportReport> {
  assertCan(caller.actor, "mcp.import");
  const started = clock();
  const r: ImportReport = {
    created: [],
    updated: [],
    skipped: [],
    entries_added: 0,
    entries_skipped: 0,
    entry_errors: [],
    not_processed: [],
  };
  for (const p of input.people) {
    if (clock() - started > TIME_BUDGET_MS) {
      r.not_processed.push(p.external_ref);
      continue;
    }
    let personId: string;
    try {
      personId = await upsertPerson(db, caller, p, r);
    } catch (err) {
      r.skipped.push({ external_ref: p.external_ref, reason: describeError(err).message });
      continue;
    }
    await importThread(db, caller, p, personId, r, now);
  }
  return r;
}
