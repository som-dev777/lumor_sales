// MCP tools for companies (F31): search, create (or find), update.
import type { z } from "zod";
import type { Db } from "@/lib/db/client";
import { assertCan } from "@/lib/permissions";
import { companySchema, type CompanyInput } from "@/lib/validation/leads";
import {
  createCompany,
  findCompanyByName,
  getCompany,
  listCompanies,
  updateCompany,
} from "../../leads/companies";
import { McpUserError, pageUrl, type McpCaller } from "../context";
import { findByClientRef, stampClientRef } from "../idempotency";
import type { createCompanyInput, searchCompaniesInput, updateCompanyInput } from "../schemas";

export async function searchCompaniesTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof searchCompaniesInput>,
) {
  assertCan(caller.actor, "record.view");
  const limit = input.limit ?? 25;
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  const all = await listCompanies(db, {
    q: input.query?.trim() || undefined,
    status: input.status,
  });
  const page = all.slice(offset, offset + limit);
  return {
    companies: page.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      city: c.city,
      owner: c.ownerName,
      people: c.people,
      last_activity_at: c.lastActivityAt?.toISOString() ?? null,
    })),
    total: all.length,
    next_cursor: offset + page.length < all.length ? String(offset + page.length) : null,
  };
}

type CompanyPatch = Partial<z.infer<typeof updateCompanyInput>>;

function companyValues(i: CompanyPatch): Partial<CompanyInput> {
  const out: Partial<CompanyInput> = {};
  const set = <K extends keyof CompanyInput>(k: K, v: CompanyInput[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set("name", i.name);
  set("website", i.website);
  set("linkedinUrl", i.linkedin_url);
  set("industry", i.industry);
  set("headcountBand", i.headcount_band);
  set("city", i.city);
  set("country", i.country);
  set("status", i.status);
  set("ownerId", i.owner_id);
  set("notes", i.notes);
  return out;
}

export async function createCompanyTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof createCompanyInput>,
) {
  assertCan(caller.actor, "lead.create");
  const already = await findByClientRef(db, "company", caller.actor.id, input.client_ref);
  if (already)
    return { company_id: already, duplicate: true, link: pageUrl(`/companies/${already}`) };
  const existing = await findCompanyByName(db, input.name);
  if (existing) {
    return {
      company_id: existing.id,
      existing: true,
      message: "A company with this name is already in Sales Hub; nothing was created.",
      link: pageUrl(`/companies/${existing.id}`),
    };
  }
  const data = companySchema.parse({ status: "Target", ...companyValues(input) });
  const row = await createCompany(db, caller.actor, data);
  const companyId = await stampClientRef(db, "company", row.id, caller.actor.id, input.client_ref);
  return { company_id: companyId, created: true, link: pageUrl(`/companies/${companyId}`) };
}

export async function updateCompanyTool(
  db: Db,
  caller: McpCaller,
  input: z.infer<typeof updateCompanyInput>,
) {
  const c = await getCompany(db, input.company_id);
  if (!c) throw new McpUserError("That company doesn't exist.");
  assertCan(caller.actor, "lead.edit", c);
  const patch = companyValues(input);
  if (Object.keys(patch).length === 0)
    throw new McpUserError("Nothing to change: send at least one field.");
  const data = companySchema.parse({
    name: c.name,
    website: c.website,
    linkedinUrl: c.linkedinUrl,
    industry: c.industry,
    headcountBand: c.headcountBand,
    city: c.city,
    country: c.country,
    accountFilterId: c.accountFilterId,
    ownerId: c.ownerId,
    status: c.status,
    notes: c.notes,
    ...patch,
  } satisfies CompanyInput);
  await updateCompany(db, caller.actor, c.id, data);
  return {
    company_id: c.id,
    updated: Object.keys(input).filter((k) => k !== "company_id"),
    link: pageUrl(`/companies/${c.id}`),
  };
}
