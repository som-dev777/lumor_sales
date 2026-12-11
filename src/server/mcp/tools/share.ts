// MCP tools for share links and Demo leads (F32 phase 3, D-072): the same server functions as
// the Share panel and the Demo leads page, with the same checks and audit ("via Claude").
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { findAsset } from "../../content/assets";
import { dismissDemoLead, linkDemoLead, listDemoLeads, promoteDemoLead } from "../../content/leads";
import {
  createShareLinks,
  deactivateShareLink,
  listShareLinks,
  type MadeLink,
  type ShareLinkView,
} from "../../content/share";
import { McpUserError, pageUrl, type McpCaller } from "../context";
import type * as S from "../schemas";

function linkRecord(l: MadeLink) {
  return {
    link_id: l.id,
    token: l.token,
    url: l.url,
    preview_url: l.previewUrl,
    asset_id: l.assetCode,
    title: l.assetTitle,
    person_id: l.personId,
    person: l.personName,
    company_id: l.companyId,
    company: l.companyName,
    public: l.isPublic,
  };
}

function viewRecord(l: ShareLinkView) {
  return {
    ...linkRecord(l),
    active: l.isActive,
    expires_at: l.expiresAt?.toISOString() ?? null,
    created_at: l.createdAt.toISOString(),
    created_by: l.createdByName,
    mode: l.mode,
    pinned_version: l.pinnedVersion,
    note: l.note,
    opens: l.stats.opens,
    viewers: l.stats.viewers,
    furthest_step: l.stats.maxStep,
    steps: l.stats.stepCount,
    completed: l.stats.completed,
    active_seconds: l.stats.activeSeconds,
    last_opened_at: l.stats.lastOpenedAt?.toISOString() ?? null,
  };
}

async function assetIdOf(db: Db, code: string) {
  const a = await findAsset(db, code);
  if (!a) throw new McpUserError(`${code} isn't in the Content Library.`);
  return a.id;
}

/** What the share did besides making links: only people's links log an entry (D-072). */
export function shareNote(kind: "people" | "company" | "public"): string {
  const send = "Send the url; preview_url opens it without counting a view.";
  if (kind === "people") return `Each person got a Content shared entry. ${send}`;
  if (kind === "company")
    return `A company link: no Content shared entry is logged (it isn't tied to a person). ${send}`;
  return `A public link for anyone: no Content shared entry is logged. ${send}`;
}

export async function createShareLinksTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.createShareLinksInput>,
) {
  const assetIds: string[] = [];
  for (const code of input.asset_ids) assetIds.push(await assetIdOf(db, code));
  const target = input.person_ids?.length
    ? { kind: "people" as const, personIds: input.person_ids }
    : input.company_id
      ? { kind: "company" as const, companyId: input.company_id }
      : { kind: "public" as const };
  const r = await createShareLinks(db, caller.actor, {
    assetIds,
    target,
    mode: input.mode ?? null,
    form: input.form_config ?? null,
    expiresOn: input.expires_on ?? null,
    pinVersion: input.pin_version ?? false,
    note: input.note ?? null,
    markStepDone: input.mark_plan_step_done ?? false,
  });
  return {
    links: r.links.map(linkRecord),
    plan_steps_done: r.stepsDone,
    plan_step_problems: r.stepProblems.map((p) => ({
      person_id: p.personId,
      person: p.name,
      problem: p.message,
    })),
    note: shareNote(target.kind),
  };
}

export async function listShareLinksTool(
  db: Db,
  _caller: McpCaller,
  input: z.infer<typeof S.listShareLinksInput>,
) {
  const links = await listShareLinks(db, {
    assetId: input.asset_id ? await assetIdOf(db, input.asset_id) : undefined,
    personId: input.person_id,
    companyId: input.company_id,
    since: input.since ? new Date(input.since) : undefined,
    limit: input.limit ?? 50,
  });
  return {
    links: links.map(viewRecord),
    note: "Counts leave out visits by signed-in reps and previews. A view is an open of 2 seconds or more.",
  };
}

export async function deactivateShareLinkTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.deactivateShareLinkInput>,
) {
  const row = await deactivateShareLink(db, caller.actor, input.link);
  return {
    link_id: row.id,
    token: row.token,
    active: row.isActive,
    note: "Switched off: the link now shows “This link is no longer active.”",
  };
}

export async function listDemoLeadsTool(
  db: Db,
  _caller: McpCaller,
  input: z.infer<typeof S.listDemoLeadsInput>,
) {
  const leads = await listDemoLeads(db, { status: input.status ?? "new", limit: input.limit });
  return {
    leads: leads.map((l) => ({
      lead_id: l.id,
      name: l.name,
      email: l.email,
      mobile: l.mobile,
      company: l.company,
      status: l.status,
      created_at: l.createdAt.toISOString(),
      asset_id: l.assetCode,
      title: l.assetTitle,
      possible_duplicate: l.possibleDuplicate
        ? { person_id: l.possibleDuplicate.id, name: l.possibleDuplicate.name }
        : null,
      person: l.person ? { person_id: l.person.id, name: l.person.name } : null,
      suggested_company: l.suggestedCompany?.name ?? null,
    })),
    link: pageUrl("/library/leads"),
    note: "A possible duplicate has the same name as a person but another email: never merged by itself. Link it with link_demo_lead if it's them.",
  };
}

export async function promoteDemoLeadTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.promoteDemoLeadInput>,
) {
  const p = await promoteDemoLead(db, caller.actor, input.lead_id, {
    companyName: input.company,
    fullName: input.full_name ?? null,
  });
  return { person_id: p.id, name: p.fullName, link: pageUrl(`/people/${p.id}`) };
}

export async function linkDemoLeadTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.linkDemoLeadInput>,
) {
  const p = await linkDemoLead(db, caller.actor, input.lead_id, input.person_id);
  return { person_id: p.id, name: p.name, status: "linked" };
}

export async function dismissDemoLeadTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof S.dismissDemoLeadInput>,
) {
  await dismissDemoLead(db, caller.actor, input.lead_id);
  return { lead_id: input.lead_id, status: "dismissed" };
}
