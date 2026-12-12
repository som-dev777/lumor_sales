// The Sales Hub MCP server (F31, D-067): the tools Claude sees, with their descriptions.
// One fresh server per request (stateless), acting as the caller resolved from the access token.
import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { withAuditOrigin } from "@/lib/audit";
import { APP_VERSION } from "@/lib/version";
import type { Db } from "@/lib/db/client";
import { countCall, describeError, type McpCaller } from "./context";
import * as S from "./schemas";
import { logActivityTool, markDraftSentTool, saveDraftTool } from "./tools/activity";
import { createCompanyTool, searchCompaniesTool, updateCompanyTool } from "./tools/companies";
import {
  finishAssetUploadTool,
  getAssetTool,
  getContentSettingsTool,
  getLibrarySummaryTool,
  listAssetsTool,
  retireAssetTool,
  startAssetUploadTool,
  updateContentSettingsTool,
  uploadAssetChunkTool,
  upsertAssetTool,
} from "./tools/content";
import { importOutreachDeskTool } from "./tools/import";
import {
  completePlanStepTool,
  deleteDraftTool,
  listDraftsTool,
  setOutreachTargetTool,
  setPlanStepTool,
  updatePlanTool,
} from "./tools/pipeline";
import {
  createPersonTool,
  getPersonTool,
  saveResearchTool,
  searchPeople,
  updatePersonTool,
} from "./tools/people";
import { applyPlanTool, createPlanTool, listPlansTool } from "./tools/plans";
import {
  createShareLinksTool,
  deactivateShareLinkTool,
  dismissDemoLeadTool,
  linkDemoLeadTool,
  listDemoLeadsTool,
  listShareLinksTool,
  getLinkStatsTool,
  listContentActivityTool,
  listEndResponsesTool,
  promoteDemoLeadTool,
} from "./tools/share";
import { getTodayTool, listChangesTool } from "./tools/today";
import {
  createUpdateRequestTool,
  deleteYoutubeItemTool,
  listContentChangesTool,
  listUpdateRequestsTool,
  listYoutubeTool,
  resolveUpdateRequestTool,
  setPlaylistItemsTool,
  upsertYoutubePlaylistTool,
  upsertYoutubeVideoTool,
} from "./tools/youtube";

export const MCP_SERVER_NAME = "lumor-sales-hub";

type ToolDef<I extends z.ZodObject> = {
  description: string;
  input: I;
  readOnly: boolean;
  /** Deletes something (MCP's destructiveHint). */
  destructive?: boolean;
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
      "One person in full: details, stage, research, brief, plan, touches, the next step and when it's due, the whole thread (messages, replies, notes, drafts), oldest first, and content_shared (their share links with opens, furthest step, rating).",
    input: S.getPersonInput,
    readOnly: true,
    run: (db, c, i) => getPersonTool(db, c, i),
  }),
  get_today: tool({
    description:
      "Your My tasks list for today, as on the Sales Hub home screen: who is due, replies waiting, meetings, backlog, today's outreach target, and content_follow_ups (suggestions from what people did with your share links; they never change plans).",
    input: S.getTodayInput,
    readOnly: true,
    run: (db, c) => getTodayTool(db, c),
  }),
  list_changes: tool({
    description:
      "Everything changed since a time: people, companies, activities, your drafts, deletions, share links, and content_activity (what viewers did). Call again with next_since while more is true.",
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
      "Change a person's details, stage, owner, current tool, brief, notes, follow-up, Do not contact or Nurture (nurture_until). Send only the fields to change. Same rules as the app.",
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
      "Log what happened with a person: connection request, acceptance, a message sent, their reply, a call, meeting booked or held, proposal, converted, lost, or a note. A request, message or call that is their plan's current step is logged as that step (the plan moves on; see plan_step in the result). Sent messages follow the cadence rules and Do not contact; a refusal says which rule and when the next touch is allowed.",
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
  complete_plan_step: tool({
    description:
      "The plan's Done for a person's current step, with the follow-up. outcome sent (default; logs the step's touch, or links the one already logged), skipped, or waiting (stays until follow_up_date). waiting_for_acceptance: the request is out; nothing shows until follow_up_date, then a check-in. Clears it from the backlog.",
    input: S.completePlanStepInput,
    readOnly: false,
    run: (db, c, i) => completePlanStepTool(db, c, i),
  }),
  set_plan_step: tool({
    description:
      "Put a person on step N of their plan, due on a date (when a call or meeting moved things on outside the plan). Resumes a paused plan.",
    input: S.setPlanStepInput,
    readOnly: false,
    run: (db, c, i) => setPlanStepTool(db, c, i),
  }),
  update_plan: tool({
    description:
      "Change one step of a plan: its text, wait days, channels or purpose. Saved as a new version; people on the plan move to it, keeping their step and date. The cadence guardrails apply.",
    input: S.updatePlanInput,
    readOnly: false,
    run: (db, c, i) => updatePlanTool(db, c, i),
  }),
  list_drafts: tool({
    description:
      "Your saved drafts on a person, newest first, with each option's text and which options were sent. Paged.",
    input: S.listDraftsInput,
    readOnly: true,
    run: (db, c, i) => listDraftsTool(db, c, i),
  }),
  delete_draft: tool({
    description: "Delete one of your drafts on a person. Messages already sent from it stay.",
    input: S.deleteDraftInput,
    readOnly: false,
    destructive: true,
    run: (db, c, i) => deleteDraftTool(db, c, i),
  }),
  set_outreach_target: tool({
    description:
      "Set the new-outreach target for today (or a later date): how many people, and the persona and account filter to work on. Yours; Admins can set another rep's. My tasks and get_today show it.",
    input: S.setOutreachTargetInput,
    readOnly: false,
    run: (db, c, i) => setOutreachTargetTool(db, c, i),
  }),
  get_library_summary: tool({
    description:
      "Content Library counts: tutorials, demos and decks (standard / made for a client), YouTube videos and playlists, drafts and retired.",
    input: S.getLibrarySummaryInput,
    readOnly: true,
    run: (db, c) => getLibrarySummaryTool(db, c),
  }),
  list_assets: tool({
    description:
      "Content Library assets (tutorials TUT-, demos DEMO-, decks DECK-): filter by type, scope, company, status, tag or words. Each has its permanent ID, version, updated_at and updated_by. Paged.",
    input: S.listAssetsInput,
    readOnly: true,
    run: (db, c, i) => listAssetsTool(db, c, i),
  }),
  get_asset: tool({
    description:
      "One asset by its ID (e.g. DEMO-001): details, defaults, every version with its change note, the current version's chapters and steps, and its open update requests.",
    input: S.getAssetInput,
    readOnly: true,
    run: (db, c, i) => getAssetTool(db, c, i),
  }),
  upsert_asset: tool({
    description:
      "Admin: create or update a Content Library asset by asset_id. A new ID from your registry is used as given (TUT-/DEMO-/DECK- and 3+ digits, never reused); leave it out for the next free one. Send expected_updated_at to refuse the write if the asset changed since (conflict: true with the current record).",
    input: S.upsertAssetInput,
    readOnly: false,
    run: (db, c, i) => upsertAssetTool(db, c, i),
  }),
  retire_asset: tool({
    description:
      "Admin: retire an asset. It leaves sharing and the counts; links already sent keep working on its last version.",
    input: S.retireAssetInput,
    readOnly: false,
    run: (db, c, i) => retireAssetTool(db, c, i),
  }),
  start_asset_upload: tool({
    description:
      "Admin: start uploading a file to an asset: a tutorial/demo zip package (manifest.json, screens/, thumbnail.png), a deck PDF (new version) or PPTX (added to the current version). 30 MB at most. Returns upload_id and how many 2 MB pieces to send.",
    input: S.startAssetUploadInput,
    readOnly: false,
    run: (db, c, i) => startAssetUploadTool(db, c, i),
  }),
  upload_asset_chunk: tool({
    description:
      "Admin: send one piece of an upload (base64, 2 MB of file at most), in any order. Sending a piece again replaces it.",
    input: S.uploadAssetChunkInput,
    readOnly: false,
    run: (db, c, i) => uploadAssetChunkTool(db, c, i),
  }),
  finish_asset_upload: tool({
    description:
      "Admin: finish an upload. The file is checked (zip contents, manifest rules: screens exist, chapters exist, hotspots inside the canvas, unique ids, asset_id matches) and saved as the next version with its change note; a draft becomes ready. If refused, errors lists every problem and nothing is saved.",
    input: S.finishAssetUploadInput,
    readOnly: false,
    run: (db, c, i) => finishAssetUploadTool(db, c, i),
  }),
  get_content_settings: tool({
    description:
      "Settings → Content: privacy policy and booking links, the end screen's tool, feature and other-tool lists, the default form and mode.",
    input: S.getContentSettingsInput,
    readOnly: true,
    run: (db, c) => getContentSettingsTool(db, c),
  }),
  update_content_settings: tool({
    description:
      "Admin: change Settings → Content. Send only the fields to change; expected_updated_at refuses the write if they changed since (conflict: true).",
    input: S.updateContentSettingsInput,
    readOnly: false,
    run: (db, c, i) => updateContentSettingsTool(db, c, i),
  }),
  create_share_links: tool({
    description:
      "Share Content Library assets: one tracked link per asset per target. Give exactly one of person_ids (each person's company is filled in), company_id, or public: true. Optional mode, form_config, expires_on, pin_version, note. Logs a Content shared entry on each person (company and public links log none). mark_plan_step_done completes each person's current plan step: only when the rep asks. Returns url and preview_url (a preview never counts as a view).",
    input: S.createShareLinksInput,
    readOnly: false,
    run: (db, c, i) => createShareLinksTool(db, c, i),
  }),
  list_share_links: tool({
    description:
      "Share links by asset_id, person_id, company_id or since a time, newest first, with opens, viewers, furthest step, completed, active time and last opened (visits by reps and previews never count).",
    input: S.listShareLinksInput,
    readOnly: true,
    run: (db, c, i) => listShareLinksTool(db, c, i),
  }),
  deactivate_share_link: tool({
    description:
      "Switch off a share link (by link_id or token): it then shows “This link is no longer active.” Its maker or an Admin.",
    input: S.deactivateShareLinkInput,
    readOnly: false,
    run: (db, c, i) => deactivateShareLinkTool(db, c, i),
  }),
  get_link_stats: tool({
    description:
      "One share link (by link_id or token) in full: opens, viewers, identified (who they turned out to be), furthest step, completed, latest rating and next step, and every end-screen answer with the mobile.",
    input: S.getLinkStatsInput,
    readOnly: true,
    run: (db, c, i) => getLinkStatsTool(db, c, i),
  }),
  list_content_activity: tool({
    description:
      "What viewers did with share links since a time, oldest first: first open, completed, form, end-screen answer, deck download, new Demo lead (once each; no per-step entries). Optionally for a person_id or a company_id.",
    input: S.listContentActivityInput,
    readOnly: true,
    run: (db, c, i) => listContentActivityTool(db, c, i),
  }),
  list_end_responses: tool({
    description:
      "End-screen answers, newest first, by asset_id, person_id or since a time: rating, main tool, features, anything else, next step, with the viewer's email and mobile from the form.",
    input: S.listEndResponsesInput,
    readOnly: true,
    run: (db, c, i) => listEndResponsesTool(db, c, i),
  }),
  list_demo_leads: tool({
    description:
      "Demo leads: people who filled in a share link's form with an email that matched no one. Default status new. possible_duplicate = same name as a person, other email (never merged by itself). mobile is E.164 when the form asked for it; never used to match anyone.",
    input: S.listDemoLeadsInput,
    readOnly: true,
    run: (db, c, i) => listDemoLeadsTool(db, c, i),
  }),
  promote_demo_lead: tool({
    description:
      "Make a Demo lead a person (owned by the rep, source Demo form) at the company named: an existing company by that name is used, otherwise it's created. The form's mobile becomes the person's phone. Ask the rep before using a suggested company.",
    input: S.promoteDemoLeadInput,
    readOnly: false,
    run: (db, c, i) => promoteDemoLeadTool(db, c, i),
  }),
  link_demo_lead: tool({
    description:
      "Link a Demo lead to a person already in Sales Hub (their visits then count for them). The form's mobile fills the person's phone only if it is empty.",
    input: S.linkDemoLeadInput,
    readOnly: false,
    run: (db, c, i) => linkDemoLeadTool(db, c, i),
  }),
  dismiss_demo_lead: tool({
    description: "Dismiss a Demo lead (spam, a test, not a prospect).",
    input: S.dismissDemoLeadInput,
    readOnly: false,
    run: (db, c, i) => dismissDemoLeadTool(db, c, i),
  }),
  // --- Content Library phase 5 (D-076): update requests, YouTube, sync ---
  create_update_request: tool({
    description:
      "Raise an update request (UR-001) on an asset: what needs updating, optionally up to 3 screenshots (base64 PNG/JPG/WebP, 2 MB each). The Admins get a bell alert; the asset shows Update requested.",
    input: S.createUpdateRequestInput,
    readOnly: false,
    run: (db, c, i) => createUpdateRequestTool(db, c, i),
  }),
  list_update_requests: tool({
    description:
      "Update requests, newest first: by asset_id, status (default open_any = open and in progress) or changed since a time. Each has what needs updating, screenshots (names and links), who asked, status and the version that answered it.",
    input: S.listUpdateRequestsInput,
    readOnly: true,
    run: (db, c, i) => listUpdateRequestsTool(db, c, i),
  }),
  resolve_update_request: tool({
    description:
      "Admin: answer an update request. status done (default) links the version that answers it (default: the asset's current version; upload it first with a change_note naming the UR- ID); in_progress, dismissed, or open to reopen. Optional note goes to who asked. expected_updated_at refuses the write if it changed (conflict: true with the current record).",
    input: S.resolveUpdateRequestInput,
    readOnly: false,
    run: (db, c, i) => resolveUpdateRequestTool(db, c, i),
  }),
  upsert_youtube_playlist: tool({
    description:
      "Admin: create or update a YouTube playlist by playlist_id (PL-001; a new ID from youtube.md is used as given, never reused; leave out for the next free one). position = its place among playlists. Send expected_updated_at to refuse the write if it changed since (conflict: true with the current record).",
    input: S.upsertYoutubePlaylistInput,
    readOnly: false,
    run: (db, c, i) => upsertYoutubePlaylistTool(db, c, i),
  }),
  upsert_youtube_video: tool({
    description:
      "Admin: create or update a YouTube video by video_id (VID-001; a new ID from youtube.md is used as given, never reused). youtube_id is read from url. source_asset_id = the tutorial it was made from. Send expected_updated_at to refuse the write if it changed since (conflict: true with the current record).",
    input: S.upsertYoutubeVideoInput,
    readOnly: false,
    run: (db, c, i) => upsertYoutubeVideoTool(db, c, i),
  }),
  set_playlist_items: tool({
    description:
      "Admin: a playlist's videos, first to last (replaces its list; a video may be in several playlists). expected_updated_at refuses the write if the playlist changed since.",
    input: S.setPlaylistItemsInput,
    readOnly: false,
    run: (db, c, i) => setPlaylistItemsTool(db, c, i),
  }),
  list_youtube: tool({
    description:
      "The YouTube register: playlists in order (with their video_ids in order) and videos (status, publish date, duration, source asset, playlists, link), each with updated_at and updated_by.",
    input: S.listYoutubeInput,
    readOnly: true,
    run: (db, c, i) => listYoutubeTool(db, c, i),
  }),
  delete_youtube_item: tool({
    description:
      "Admin: delete a playlist (its videos stay) or a video (taken out of every playlist). The ID is never reused. Only when the rep asks.",
    input: S.deleteYoutubeItemInput,
    readOnly: false,
    destructive: true,
    run: (db, c, i) => deleteYoutubeItemTool(db, c, i),
  }),
  list_content_changes: tool({
    description:
      "Two-way sync with demos.md / decks.md / youtube.md: Content Library assets, versions, playlists (with their order), videos, update requests, settings and deleted YouTube entries changed since a time, each with updated_at and updated_by. Call again with next_since while more is true. Then push your changes with expected_updated_at.",
    input: S.listContentChangesInput,
    readOnly: true,
    run: (db, c, i) => listContentChangesTool(db, c, i),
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
    version: APP_VERSION,
  });
  for (const name of Object.keys(TOOLS) as ToolName[]) {
    const def: ToolDef<z.ZodObject> = TOOLS[name];
    server.registerTool(
      name,
      {
        description: def.description,
        inputSchema: def.input,
        annotations: {
          readOnlyHint: def.readOnly,
          destructiveHint: Boolean(def.destructive),
          openWorldHint: false,
        },
      },
      (args: unknown) => runTool(db, caller, name, args),
    );
  }
  return server;
}
