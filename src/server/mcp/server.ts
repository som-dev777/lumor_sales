// The Sales Hub MCP server (F31, D-067): the tools Claude sees, with their descriptions.
// One fresh server per request (stateless), acting as the caller resolved from the access token.
import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { withAuditOrigin } from "@/lib/audit";
import type { Db } from "@/lib/db/client";
import { countCall, describeError, type McpCaller } from "./context";
import * as S from "./schemas";
import { logActivityTool, markDraftSentTool, saveDraftTool } from "./tools/activity";
import { createCompanyTool, searchCompaniesTool, updateCompanyTool } from "./tools/companies";
import { importOutreachDeskTool } from "./tools/import";
import {
  createPersonTool,
  getPersonTool,
  saveResearchTool,
  searchPeople,
  updatePersonTool,
} from "./tools/people";
import { applyPlanTool, createPlanTool, listPlansTool } from "./tools/plans";
import { getTodayTool, listChangesTool } from "./tools/today";

export const MCP_SERVER_NAME = "lumor-sales-hub";

type ToolDef<I extends z.ZodObject> = {
  description: string;
  input: I;
  readOnly: boolean;
  run: (db: Db, caller: McpCaller, input: z.infer<I>) => Promise<unknown>;
};

const tool = <I extends z.ZodObject>(d: ToolDef<I>) => d;

/** Every tool: name → description, input schema and what it runs. Word for word in docs F31. */
export const TOOLS = {
  search_people: tool({
    description:
      "Find people (prospects) in Sales Hub. By default only your own; filter by words, stage, tool, due today, replied or missing research. Paged.",
    input: S.searchPeopleInput,
    readOnly: true,
    run: (db, c, i) => searchPeople(db, c, i),
  }),
  get_person: tool({
    description:
      "One person in full: details, stage, research, brief, plan, touches, the next step and when it's due, and the whole thread (messages, replies, notes, drafts), oldest first.",
    input: S.getPersonInput,
    readOnly: true,
    run: (db, c, i) => getPersonTool(db, c, i),
  }),
  get_today: tool({
    description:
      "Your My tasks list for today, as on the Sales Hub home screen: who is due, replies waiting, meetings, backlog, and today's outreach target.",
    input: S.getTodayInput,
    readOnly: true,
    run: (db, c) => getTodayTool(db, c),
  }),
  list_changes: tool({
    description:
      "Everything changed since a time: people, companies, activities, your drafts, and deletions. Call again with next_since while more is true.",
    input: S.listChangesInput,
    readOnly: true,
    run: (db, c, i) => listChangesTool(db, c, i),
  }),
  search_companies: tool({
    description: "Find companies by name or status. Paged.",
    input: S.searchCompaniesInput,
    readOnly: true,
    run: (db, c, i) => searchCompaniesTool(db, c, i),
  }),
  list_plans: tool({
    description: "The outreach plans you can use, with their steps.",
    input: S.listPlansInput,
    readOnly: true,
    run: (db, c) => listPlansTool(db, c),
  }),
  create_person: tool({
    description:
      "Add a person. If they're already in Sales Hub (same LinkedIn profile, email, or name at the same company) the existing one is returned instead (existing: true). Needs a LinkedIn profile or an email.",
    input: S.createPersonInput,
    readOnly: false,
    run: (db, c, i) => createPersonTool(db, c, i),
  }),
  update_person: tool({
    description:
      "Change a person's details, stage, owner, current tool, brief, notes, follow-up or Do not contact. Send only the fields to change. Same rules as the app.",
    input: S.updatePersonInput,
    readOnly: false,
    run: (db, c, i) => updatePersonTool(db, c, i),
  }),
  save_research: tool({
    description:
      "Save your research on a person (tool, confidence, summary, pain points with sources, pillar, signals, opener) and their current tool.",
    input: S.saveResearchInput,
    readOnly: false,
    run: (db, c, i) => saveResearchTool(db, c, i),
  }),
  log_activity: tool({
    description:
      "Log what happened with a person: connection request, acceptance, a message sent, their reply, a call, meeting booked or held, proposal, converted, lost, or a note. Sent messages follow the cadence rules and Do not contact; a refusal says which rule and when the next touch is allowed.",
    input: S.logActivityInput,
    readOnly: false,
    run: (db, c, i) => logActivityTool(db, c, i),
  }),
  save_draft: tool({
    description:
      "Save your draft message options (up to 3) on the person's Outreach Desk. Not logged as sent.",
    input: S.saveDraftInput,
    readOnly: false,
    run: (db, c, i) => saveDraftTool(db, c, i),
  }),
  mark_draft_sent: tool({
    description:
      "The rep sent one of a draft's options: log it as sent (cadence rules apply), linked to the draft.",
    input: S.markDraftSentInput,
    readOnly: false,
    run: (db, c, i) => markDraftSentTool(db, c, i),
  }),
  create_company: tool({
    description:
      "Add a company. If one with the same name exists it is returned instead (existing: true).",
    input: S.createCompanyInput,
    readOnly: false,
    run: (db, c, i) => createCompanyTool(db, c, i),
  }),
  update_company: tool({
    description: "Change a company's details. Send only the fields to change.",
    input: S.updateCompanyInput,
    readOnly: false,
    run: (db, c, i) => updateCompanyTool(db, c, i),
  }),
  create_plan: tool({
    description:
      "Create an outreach plan: its steps (channel, wait days, template purpose). The cadence guardrails apply; a plan that breaks one is refused with why.",
    input: S.createPlanInput,
    readOnly: false,
    run: (db, c, i) => createPlanTool(db, c, i),
  }),
  apply_plan: tool({
    description:
      "Put people on a plan (anyone on another plan is switched). Returns who was enrolled and who was skipped, with why.",
    input: S.applyPlanInput,
    readOnly: false,
    run: (db, c, i) => applyPlanTool(db, c, i),
  }),
  import_outreach_desk: tool({
    description:
      "Admin only, one-time: import people and their threads from the Outreach Desk export, matched by external_ref. Safe to run again. If not_processed is not empty, call again with those people.",
    input: S.importOutreachDeskInput,
    readOnly: false,
    run: (db, c, i) => importOutreachDeskTool(db, c, i),
  }),
} as const;

export type ToolName = keyof typeof TOOLS;

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

/**
 * Runs one tool as the caller: counts it against the rate limit, marks its audit entries
 * "mcp", and turns any error into a plain message.
 */
export async function runTool(
  db: Db,
  caller: McpCaller,
  name: ToolName,
  args: unknown,
): Promise<ToolResult> {
  const def = TOOLS[name] as ToolDef<z.ZodObject>;
  try {
    await countCall(db, caller.actor.id);
    const input = def.input.parse(args ?? {});
    const result = await withAuditOrigin({ source: "mcp", clientName: caller.clientName }, () =>
      def.run(db, caller, input),
    );
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (e) {
    const { message, details } = describeError(e);
    if (message.startsWith("Something went wrong")) {
      console.error(`MCP tool ${name} failed:`, e instanceof Error ? e.message : e);
    }
    return {
      isError: true,
      content: [{ type: "text", text: JSON.stringify({ error: message, ...details }) }],
    };
  }
}

/** A fresh MCP server for one request, with every tool bound to the caller. */
export function buildMcpServer(db: Db, caller: McpCaller): McpServer {
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: process.env.npm_package_version ?? "2.18.0",
  });
  for (const name of Object.keys(TOOLS) as ToolName[]) {
    const def = TOOLS[name];
    server.registerTool(
      name,
      {
        description: def.description,
        inputSchema: def.input,
        annotations: { readOnlyHint: def.readOnly, destructiveHint: false, openWorldHint: false },
      },
      (args: unknown) => runTool(db, caller, name, args),
    );
  }
  return server;
}
