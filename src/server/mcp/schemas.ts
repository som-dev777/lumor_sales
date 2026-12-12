// The MCP tools' input schemas (F31). Claude reads these (with the descriptions) to decide what
// to call, so they stay short and plain. They're plain shapes (no transforms) so they convert
// to JSON Schema; the app's own form rules (personSchema, planSchema…) run inside each tool.
import { z } from "zod";
import {
  CALL_OUTCOMES,
  CHANNEL_CONDITIONS,
  COMPANY_STATUSES,
  CONTENT_MODES,
  CONTENT_SCOPES,
  CONTENT_STATUSES,
  CONTENT_TYPES,
  CONTENT_UPLOAD_KINDS,
  DECK_DOWNLOADS,
  FORM_FIELD_STATES,
  CURRENT_TOOLS,
  DESK_CHANNELS,
  DESK_TASKS,
  LEVELS,
  LIBRARY_TYPES,
  LOST_REASONS,
  PLAN_TYPES,
  REPLY_TYPES,
  RESEARCH_CONFIDENCE,
  SENIORITIES,
  STAGES,
  STEP_CHANNELS,
  TEMPLATE_PURPOSES,
  THREAD_CHANNELS,
  UPDATE_REQUEST_STATUSES,
  YT_PLAYLIST_STATUSES,
  YT_VIDEO_STATUSES,
} from "@/lib/db/enums";
import { CHUNK_BYTES } from "@/lib/validation/content";

const id = (what: string) => z.string().min(1).max(100).describe(`The ${what}'s id.`);
const date = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
    .describe(`${what} (YYYY-MM-DD, India time).`);
const clientRef = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe(
    "Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate.",
  );
const limit = z.number().int().min(1).max(100).optional().describe("Page size (default 25).");
const cursor = z.string().max(50).optional().describe("next_cursor from the previous page.");

export const searchPeopleInput = z.object({
  query: z.string().max(200).optional().describe("Words in the name, company, title or tool."),
  stage: z.enum(STAGES).optional(),
  owner: z.string().max(100).optional().describe('"me" (default), "anyone", or a user id.'),
  current_tool: z.enum(CURRENT_TOOLS).optional(),
  due_today: z
    .boolean()
    .optional()
    .describe("Only people whose follow-up is due today or overdue."),
  replied: z.boolean().optional().describe("true: they have replied at least once; false: never."),
  no_research: z.boolean().optional().describe("Only people without saved research."),
  limit,
  cursor,
});

export const getPersonInput = z.object({ person_id: id("person") });

export const getTodayInput = z.object({});

export const listChangesInput = z.object({
  since: z.iso
    .datetime({ offset: true })
    .describe("Return what changed after this time (ISO 8601, e.g. 2026-12-03T10:00:00Z)."),
  limit: z.number().int().min(1).max(200).optional().describe("Per kind of record (default 100)."),
});

const personFields = {
  full_name: z.string().min(2).max(120).optional(),
  title: z.string().max(200).nullish(),
  company: z.string().min(1).max(200).optional().describe("Company name; created if new."),
  linkedin_url: z.string().max(500).nullish().describe("Public profile link, linkedin.com/in/…"),
  email: z.string().max(200).nullish(),
  phone: z.string().max(30).nullish(),
  stage: z.enum(STAGES).optional(),
  lost_reason: z.enum(LOST_REASONS).nullish().describe("Required when stage is Lost."),
  persona_id: z.string().max(100).nullish(),
  level: z.enum(LEVELS).nullish(),
  seniority: z.enum(SENIORITIES).nullish(),
  market: z.string().max(100).nullish(),
  owner_id: z.string().max(100).nullish().describe("Admins only: give the person to another rep."),
  notes: z.string().max(5000).nullish(),
  next_action: z.string().max(200).nullish(),
  next_action_date: date("Next follow-up date").nullish(),
  current_tool: z.enum(CURRENT_TOOLS).nullish(),
  brief: z.string().max(5000).nullish().describe('"Who they are", shown on the Outreach Desk.'),
};

export const createPersonInput = z.object({
  ...personFields,
  full_name: z.string().min(2).max(120),
  company: z.string().min(1).max(200).describe("Company name; created if new."),
  client_ref: clientRef,
});

export const updatePersonInput = z.object({
  person_id: id("person"),
  ...personFields,
  do_not_contact: z
    .boolean()
    .optional()
    .describe("Do not contact: stops their plan and all outreach."),
  dnc_reason: z.string().max(500).nullish().describe("Required when do_not_contact is true."),
  nurture_until: date("Nurture until")
    .nullish()
    .describe(
      "Nurture until this date (after today): their plan pauses, touches are refused and My tasks shows nothing for them until then, when a Nurture check-in appears. null ends Nurture.",
    ),
});

export const researchShape = z.object({
  tool: z.enum(CURRENT_TOOLS).nullish(),
  confidence: z.enum(RESEARCH_CONFIDENCE).nullish(),
  summary: z.string().max(4000).nullish(),
  pain_points: z
    .array(
      z.object({ text: z.string().min(1).max(1000), source_url: z.string().max(1000).nullish() }),
    )
    .max(20)
    .optional(),
  pillar: z.string().max(200).nullish(),
  signals: z
    .array(z.object({ text: z.string().min(1).max(1000), url: z.string().max(1000).nullish() }))
    .max(20)
    .optional(),
  opener: z.string().max(2000).nullish(),
  researched_at: z.iso.datetime({ offset: true }).nullish(),
});

export const saveResearchInput = z.object({
  person_id: id("person"),
  research: researchShape.describe("Replaces their previous research (kept in the Audit Log)."),
  current_tool: z.enum(CURRENT_TOOLS).nullish().describe("Defaults to research.tool."),
});

export const LOG_KINDS = [
  "request_sent",
  "accepted",
  "sent",
  "reply",
  "call",
  "meeting_booked",
  "meeting_held",
  "proposal_sent",
  "converted",
  "lost",
  "note",
] as const;

export const logActivityInput = z.object({
  person_id: id("person"),
  kind: z
    .enum(LOG_KINDS)
    .describe(
      "request_sent: LinkedIn connection request (text = the note, if any); sent: a message the rep sent; reply: their reply; call; meeting_booked / meeting_held; proposal_sent; converted (paid); lost; note.",
    ),
  channel: z
    .enum(THREAD_CHANNELS)
    .optional()
    .describe("For sent / reply / note (default LinkedIn)."),
  text: z.string().max(5000).optional().describe("The message, reply or note, word for word."),
  subject: z.string().max(200).optional().describe("Email or InMail subject."),
  occurred_at: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      "When it happened (default now). Earlier days are logged as history: no cadence check.",
    ),
  reply_type: z.enum(REPLY_TYPES).optional().describe("For reply."),
  call_outcome: z.enum(CALL_OUTCOMES).optional().describe("For call (default Connected)."),
  meeting_date: date("Meeting date").optional().describe("Required for meeting_booked."),
  lost_reason: z.enum(LOST_REASONS).optional().describe("Required for lost."),
  follow_up_date: date("Next follow-up date").optional(),
  override: z
    .boolean()
    .optional()
    .describe("Log even though a cadence rule objects. Only when the rep says so."),
  as_plan_step: z
    .boolean()
    .optional()
    .describe(
      "request_sent / sent / call for someone whose plan's current step is that touch are logged as that step (the plan moves on). false = log it as a separate touch.",
    ),
  client_ref: clientRef,
});

export const saveDraftInput = z.object({
  person_id: id("person"),
  channel: z.enum(DESK_CHANNELS),
  task: z.enum(DESK_TASKS).optional().describe("first, reply, next (default) or ask."),
  options: z
    .array(
      z.object({
        label: z.string().max(60).describe('e.g. "Short and direct"'),
        subject: z.string().max(200).optional(),
        text: z.string().min(1).max(5000),
      }),
    )
    .min(1)
    .max(3),
  tip: z.string().max(600).optional(),
  client_ref: clientRef,
});

export const markDraftSentInput = z.object({
  person_id: id("person"),
  draft_id: id("draft"),
  option_index: z.number().int().min(0).max(2).describe("0 for the first option."),
  text: z.string().max(5000).optional().describe("The text as actually sent, if edited."),
  subject: z.string().max(200).optional(),
  reply_by: date("Reply expected by").optional(),
  override: z.boolean().optional().describe("Only when the rep says to log it anyway."),
  client_ref: clientRef,
});

const companyFields = {
  website: z.string().max(500).nullish(),
  linkedin_url: z.string().max(500).nullish(),
  industry: z.string().max(100).nullish(),
  headcount_band: z.string().max(50).nullish(),
  city: z.string().max(100).nullish(),
  country: z.string().max(100).nullish(),
  status: z.enum(COMPANY_STATUSES).optional(),
  owner_id: z.string().max(100).nullish().describe("Admins only."),
  notes: z.string().max(5000).nullish(),
};

export const searchCompaniesInput = z.object({
  query: z.string().max(200).optional(),
  status: z.enum(COMPANY_STATUSES).optional(),
  limit,
  cursor,
});

export const createCompanyInput = z.object({
  name: z.string().min(1).max(200),
  ...companyFields,
  client_ref: clientRef,
});

export const updateCompanyInput = z.object({
  company_id: id("company"),
  name: z.string().min(1).max(200).optional(),
  ...companyFields,
});

export const listPlansInput = z.object({});

export const createPlanInput = z.object({
  name: z.string().min(2).max(80),
  plan_type: z.enum(PLAN_TYPES),
  type: z.enum(LIBRARY_TYPES).optional().describe("Personal (default) or Official (for everyone)."),
  persona_id: z.string().max(100).nullish(),
  skip_weekends: z.boolean().optional(),
  steps: z
    .array(
      z.object({
        channels: z
          .array(
            z.object({
              channel: z.enum(STEP_CHANNELS),
              when: z
                .enum(CHANNEL_CONDITIONS)
                .optional()
                .describe("always (default), phone, email"),
              label: z.string().max(60).optional().describe("Name of a Custom task."),
            }),
          )
          .min(1)
          .max(4),
        wait_days: z
          .number()
          .int()
          .min(0)
          .max(90)
          .describe("Days after this step until the next one."),
        template_purpose: z.enum(TEMPLATE_PURPOSES).nullish(),
        template_id: z.string().max(100).nullish(),
        script: z.string().max(2000).nullish(),
        custom_purpose: z.string().max(60).nullish(),
      }),
    )
    .min(1)
    .max(12),
  client_ref: clientRef,
});

export const applyPlanInput = z.object({
  plan_id: id("plan"),
  person_ids: z
    .array(z.string().min(1).max(100))
    .min(1)
    .max(50)
    .describe("People to put on the plan; anyone on another plan is switched."),
});

export const importThreadEntry = z.object({
  ref: z.string().max(200).optional().describe("The entry's own id in the export, if any."),
  at: z.iso.datetime({ offset: true }),
  from: z.enum(["request", "me", "them", "note"]),
  channel: z.enum(THREAD_CHANNELS).optional(),
  text: z.string().max(5000),
  subject: z.string().max(200).optional(),
});

export const importOutreachDeskInput = z.object({
  people: z
    .array(
      z.object({
        external_ref: z.string().min(1).max(200).describe("The person's id in the Outreach Desk."),
        full_name: z.string().min(2).max(120),
        company: z.string().min(1).max(200),
        title: z.string().max(200).nullish(),
        linkedin_url: z.string().max(500).nullish(),
        email: z.string().max(200).nullish(),
        stage: z.enum(STAGES).optional(),
        current_tool: z.enum(CURRENT_TOOLS).nullish(),
        research: researchShape.nullish(),
        brief: z.string().max(5000).nullish(),
        notes: z.string().max(5000).nullish(),
        thread: z.array(importThreadEntry).max(200).optional().describe("Oldest first."),
      }),
    )
    .min(1)
    .max(50),
});

// --- Pipeline tools (D-068) -----------------------------------------------------------------

export const STEP_OUTCOMES = ["sent", "skipped", "waiting"] as const;

export const completePlanStepInput = z.object({
  person_id: id("person"),
  expected_step: z
    .number()
    .int()
    .min(1)
    .max(13)
    .optional()
    .describe(
      "The step number you mean (plan.step from get_person). Refused if they're no longer on it, so a retry never completes two steps.",
    ),
  outcome: z
    .enum(STEP_OUTCOMES)
    .optional()
    .describe(
      "sent (default): the step was done; logged now, or linked to the touch already logged for it. skipped: move past it, nothing logged. waiting: stay on this step until follow_up_date, then a check-in.",
    ),
  follow_up_date: date("When the next step, or the check-in, is due")
    .optional()
    .describe(
      "When the next step (or the check-in) is due (YYYY-MM-DD, India time, today or later). It resurfaces that day as a check-in, late only from then.",
    ),
  waiting_for_acceptance: z
    .boolean()
    .optional()
    .describe(
      "true: the connection request is out and they haven't accepted. Nothing shows until follow_up_date (default: the withdraw date in Playbook Settings), then a check-in.",
    ),
  text: z
    .string()
    .max(5000)
    .optional()
    .describe("For a message step not logged yet: the message as sent. For a task: a note."),
  call_outcome: z.enum(CALL_OUTCOMES).optional().describe("For a call step (default Connected)."),
  note: z
    .string()
    .max(200)
    .optional()
    .describe('Why it waits, shown on the check-in (e.g. "Waiting for the demo date").'),
  override: z.boolean().optional().describe("Only when the rep says to log it anyway."),
});

export const setPlanStepInput = z.object({
  person_id: id("person"),
  step: z
    .number()
    .int()
    .min(1)
    .max(13)
    .describe("The step they're on now (1 = first). One past the last step = all steps done."),
  due_date: date("When that step is due").optional().describe("Default today."),
  waiting_for_acceptance: z
    .boolean()
    .optional()
    .describe(
      "true: their connection request is out, not accepted yet: nothing due until due_date.",
    ),
  note: z.string().max(200).optional().describe("Why (shown in the plan's history)."),
});

export const updatePlanInput = z.object({
  plan_id: id("plan"),
  step: z.number().int().min(1).max(12).describe("The step to change (1 = first)."),
  script: z
    .string()
    .max(2000)
    .nullish()
    .describe("The step's message or task text (used when no template fits; null clears it)."),
  wait_days: z
    .number()
    .int()
    .min(0)
    .max(90)
    .optional()
    .describe("Days after this step until the next one."),
  channels: z
    .array(
      z.object({
        channel: z.enum(STEP_CHANNELS),
        when: z.enum(CHANNEL_CONDITIONS).optional().describe("always (default), phone, email"),
        label: z.string().max(60).optional().describe("Name of a Custom task."),
      }),
    )
    .min(1)
    .max(4)
    .optional(),
  template_purpose: z.enum(TEMPLATE_PURPOSES).nullish(),
  template_id: z.string().max(100).nullish(),
  custom_purpose: z.string().max(60).nullish(),
  move_enrolled: z
    .boolean()
    .optional()
    .describe(
      "People on the plan move to the new version, keeping their step and date (default true).",
    ),
});

export const listDraftsInput = z.object({
  person_id: id("person"),
  limit: z.number().int().min(1).max(50).optional().describe("Page size (default 10)."),
  cursor,
});

export const deleteDraftInput = z.object({
  person_id: id("person"),
  draft_id: id("draft"),
});

export const setOutreachTargetInput = z.object({
  target: z.number().int().min(0).max(500).describe("How many new people to reach that day."),
  date: date("The day").optional().describe("Default today (India time). Today or later."),
  persona_id: z.string().max(100).nullish().describe("The persona to work on (list from the app)."),
  account_filter_id: z.string().max(100).nullish().describe("The account filter to work on."),
  user_id: z.string().max(100).optional().describe("Admins only: another rep's target."),
});

// --- Content Library (F32, D-069) ---
const assetId = z
  .string()
  .min(1)
  .max(20)
  .describe("The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002.");
const formConfig = z
  .object({
    name: z.enum(FORM_FIELD_STATES),
    email: z.enum(FORM_FIELD_STATES),
    company: z.enum(FORM_FIELD_STATES),
    mobile: z
      .enum(FORM_FIELD_STATES)
      .optional()
      .describe("Mobile number with a country picker, stored as +919876543210. Default optional."),
  })
  .describe("Each form field off, optional or required.");

export const getLibrarySummaryInput = z.object({});

export const listAssetsInput = z.object({
  type: z.enum(CONTENT_TYPES).optional(),
  scope: z.enum(CONTENT_SCOPES).optional(),
  company_id: z.string().max(100).optional().describe("Only assets made for this company."),
  status: z
    .enum([...CONTENT_STATUSES, "active", "all"])
    .optional()
    .describe("active (default: draft and ready), draft, ready, retired, or all."),
  tag: z.string().max(30).optional(),
  query: z.string().max(200).optional().describe("Words in the ID, title, description or tags."),
  limit,
  cursor,
});

export const getAssetInput = z.object({ asset_id: assetId });

export const upsertAssetInput = z.object({
  asset_id: assetId
    .optional()
    .describe(
      "Existing ID → that asset is updated. New ID (from your registry) → created with it. Leave out → created with the next free ID.",
    ),
  type: z.enum(CONTENT_TYPES).optional().describe("Required when creating."),
  title: z.string().min(2).max(120).optional().describe("Required when creating."),
  description: z.string().max(2000).nullish(),
  scope: z.enum(CONTENT_SCOPES).optional().describe("standard (default) or client."),
  company_id: z.string().max(100).nullish().describe("Required for client scope."),
  base_asset_id: z
    .string()
    .max(20)
    .nullish()
    .describe("Client assets: the standard asset it's based on, e.g. DEMO-001."),
  status: z
    .enum(CONTENT_STATUSES)
    .optional()
    .describe("draft or ready (ready needs an uploaded version); retired is retire_asset."),
  tags: z.array(z.string().max(30)).max(15).optional(),
  default_mode: z.enum(CONTENT_MODES).nullish().describe("Tutorials and demos."),
  default_form_config: formConfig.nullish().describe("null = the Settings default."),
  estimated_minutes: z.number().int().min(1).max(120).nullish(),
  notes: z.string().max(2000).nullish(),
  deck_download: z.enum(DECK_DOWNLOADS).optional().describe("Decks: pdf (default) or pptx."),
  expected_updated_at: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      "The updated_at you last read. If the asset changed since, nothing is saved and conflict: true comes back with the current record.",
    ),
});

export const retireAssetInput = z.object({ asset_id: assetId });

export const startAssetUploadInput = z.object({
  asset_id: assetId,
  kind: z
    .enum(CONTENT_UPLOAD_KINDS)
    .describe(
      "package (tutorial/demo zip), pdf (deck: a new version) or pptx (deck: added to the current version).",
    ),
  file_name: z.string().min(1).max(200),
  total_bytes: z.number().int().min(1).describe("The whole file's size; 30 MB at most."),
  change_note: z
    .string()
    .max(1000)
    .optional()
    .describe("What's new in this version (required for package and pdf). Name any UR- request."),
});

export const uploadAssetChunkInput = z.object({
  upload_id: id("upload"),
  index: z.number().int().min(0).describe("The piece's number, from 0. Any order."),
  data_base64: z
    .string()
    .min(1)
    .max(Math.ceil(CHUNK_BYTES / 3) * 4)
    .describe("The piece, base64 (2 MB of file at most)."),
});

export const finishAssetUploadInput = z.object({
  upload_id: id("upload"),
  change_note: z.string().max(1000).optional().describe("Replaces the note given at start."),
});

export const getContentSettingsInput = z.object({});

export const updateContentSettingsInput = z.object({
  privacy_policy_url: z.string().max(500).nullish(),
  booking_url: z.string().max(500).nullish(),
  tool_options: z.array(z.string().max(80)).max(30).optional().describe("End screen Q2 list."),
  feature_options: z.array(z.string().max(80)).max(30).optional().describe("End screen Q3 list."),
  other_tool_options: z
    .array(z.string().max(80))
    .max(30)
    .optional()
    .describe("No longer shown: end screen Q4 is free text since v2.22.2. Kept for old data."),
  default_form_config: formConfig.optional(),
  default_mode: z.enum(CONTENT_MODES).optional(),
  expected_updated_at: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      "The updated_at you last read; if the settings changed since, nothing is saved (conflict: true).",
    ),
});

// --- Content Library phase 3 (D-072): share links and Demo leads ---
export const createShareLinksInput = z
  .object({
    asset_ids: z.array(assetId).min(1).max(20).describe("The assets to share (Ready ones only)."),
    person_ids: z
      .array(z.string().min(1))
      .max(50)
      .optional()
      .describe("One link per person per asset; each person's company is filled in."),
    company_id: z.string().min(1).optional().describe("A link for a company (no person)."),
    public: z.boolean().optional().describe("A link for anyone."),
    mode: z
      .enum(["guided", "autoplay"])
      .nullish()
      .describe("Tutorials and demos; empty = default."),
    form_config: formConfig.nullish().describe("Empty = the asset's default."),
    expires_on: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish()
      .describe("Last day the links work (India time), YYYY-MM-DD."),
    pin_version: z.boolean().optional().describe("Keep showing today's version (default: newest)."),
    note: z.string().max(500).nullish().describe("Internal note; never shown to the viewer."),
    mark_plan_step_done: z
      .boolean()
      .optional()
      .describe("Complete each person's current plan step (only when the rep asks)."),
  })
  .refine(
    (v) =>
      [v.person_ids?.length ? 1 : 0, v.company_id ? 1 : 0, v.public ? 1 : 0].reduce(
        (a, b) => a + b,
      ) === 1,
    { message: "Give exactly one of person_ids, company_id or public: true." },
  );

export const listShareLinksInput = z.object({
  asset_id: assetId.optional(),
  person_id: z.string().optional(),
  company_id: z.string().optional(),
  since: z.iso.datetime({ offset: true }).optional().describe("Links made since this time."),
  limit: z.number().int().min(1).max(200).optional(),
});

export const deactivateShareLinkInput = z.object({
  link: z.string().min(1).describe("The link's id or its 10-character token."),
});

export const getLinkStatsInput = z.object({
  link: z.string().min(1).describe("The link's id or its 10-character token."),
});

export const listContentActivityInput = z.object({
  since: z.iso.datetime({ offset: true }).describe("What viewers did since this time."),
  person_id: z.string().optional(),
  company_id: z.string().optional().describe("Its links and its people's."),
  limit: z.number().int().min(1).max(500).optional(),
});

export const listEndResponsesInput = z.object({
  asset_id: assetId.optional(),
  person_id: z.string().optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  limit: z.number().int().min(1).max(500).optional(),
});

export const listDemoLeadsInput = z.object({
  status: z
    .enum(["new", "promoted", "linked", "dismissed", "all"])
    .optional()
    .describe("Default new."),
  limit: z.number().int().min(1).max(200).optional(),
});

export const promoteDemoLeadInput = z.object({
  lead_id: z.string().min(1),
  company: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe("The company: an existing name, or a new one."),
  full_name: z.string().trim().min(2).max(120).optional(),
});

export const linkDemoLeadInput = z.object({
  lead_id: z.string().min(1),
  person_id: z.string().min(1),
});

export const dismissDemoLeadInput = z.object({ lead_id: z.string().min(1) });

// --- Content Library phase 5 (D-076): update requests, YouTube, sync ---
const expectedUpdatedAt = z.iso
  .datetime({ offset: true })
  .optional()
  .describe(
    "The updated_at you last read. If the record changed since, nothing is saved and conflict: true comes back with the current record.",
  );

export const createUpdateRequestInput = z.object({
  asset_id: assetId,
  notes: z.string().min(3).max(4000).describe("What changed / what needs updating."),
  screenshots: z
    .array(
      z.object({
        file_name: z.string().min(1).max(120),
        data_base64: z.string().min(1).max(2_800_000).describe("PNG, JPG or WebP; 2 MB at most."),
      }),
    )
    .max(3)
    .optional()
    .describe("Optional: up to 3 images, 4 MB together."),
});

export const listUpdateRequestsInput = z.object({
  asset_id: assetId.optional(),
  status: z
    .enum([...UPDATE_REQUEST_STATUSES, "open_any", "all"])
    .optional()
    .describe("open_any (default: open and in_progress), one status, or all."),
  since: z.iso.datetime({ offset: true }).optional().describe("Changed since this time."),
  limit: z.number().int().min(1).max(200).optional(),
});

export const resolveUpdateRequestInput = z.object({
  request_id: z.string().min(1).max(40).describe("UR-001."),
  status: z
    .enum(UPDATE_REQUEST_STATUSES)
    .optional()
    .describe("done (default), in_progress, dismissed, or open (reopen)."),
  version: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Done: the version that answers it (default: the asset's current version)."),
  note: z.string().max(2000).nullish().describe("Shown to the person who asked."),
  expected_updated_at: expectedUpdatedAt,
});

const ytCode = (prefix: "PL" | "VID") =>
  z
    .string()
    .max(20)
    .describe(
      `Existing ID → that ${prefix === "PL" ? "playlist" : "video"} is updated. New ID (from youtube.md, ${prefix}- and 3+ digits) → created with it. Leave out → created with the next free ID.`,
    );

export const upsertYoutubePlaylistInput = z.object({
  playlist_id: ytCode("PL").optional(),
  title: z.string().min(2).max(150).optional().describe("Required when creating."),
  url: z.string().max(500).nullish().describe("youtube.com/playlist?list=…"),
  description: z.string().max(2000).nullish(),
  status: z.enum(YT_PLAYLIST_STATUSES).optional().describe("planned (default) or live."),
  position: z.number().int().min(1).optional().describe("Its place among playlists, from 1."),
  expected_updated_at: expectedUpdatedAt,
});

export const upsertYoutubeVideoInput = z.object({
  video_id: ytCode("VID").optional(),
  title: z.string().min(2).max(150).optional().describe("Required when creating."),
  url: z
    .string()
    .max(500)
    .nullish()
    .describe("The YouTube video link; youtube_id is read from it."),
  status: z
    .enum(YT_VIDEO_STATUSES)
    .optional()
    .describe("planned (default), scripted, recorded, uploaded, published."),
  publish_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish()
    .describe("YYYY-MM-DD."),
  duration_seconds: z.number().int().min(1).max(86_400).nullish(),
  source_asset_id: z
    .string()
    .max(20)
    .nullish()
    .describe("The asset it was made from, e.g. TUT-003."),
  description: z.string().max(5000).nullish(),
  notes: z.string().max(2000).nullish(),
  expected_updated_at: expectedUpdatedAt,
});

export const setPlaylistItemsInput = z.object({
  playlist_id: z.string().min(1).max(20),
  video_ids: z
    .array(z.string().max(20))
    .max(500)
    .describe("Every video in the playlist, first to last (replaces the list)."),
  expected_updated_at: expectedUpdatedAt,
});

export const listYoutubeInput = z.object({
  status: z.enum(YT_VIDEO_STATUSES).optional().describe("Only videos with this status."),
  query: z.string().max(200).optional().describe("Words in a video's ID, title or description."),
});

export const deleteYoutubeItemInput = z.object({
  id: z.string().min(1).max(20).describe("PL-001 or VID-001. The ID is never reused."),
});

export const listContentChangesInput = z.object({
  since: z.iso
    .datetime({ offset: true })
    .describe("Return what changed after this time (ISO 8601)."),
  limit: z.number().int().min(1).max(200).optional().describe("Per kind of record (default 100)."),
});
