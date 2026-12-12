// Allowed values for every fixed list in the PRD (docs/data-model.md → Enumerations).
// The database enforces these with CHECK constraints; Zod schemas reuse the same arrays.

export const ROLES = ["Admin", "User"] as const;
export type Role = (typeof ROLES)[number];

export const LIBRARY_TYPES = ["Official", "Personal"] as const;
export const LIBRARY_STATUSES = ["Active", "Archived"] as const;
export const PROPOSAL_STATUSES = ["None", "Proposed", "Approved", "Rejected"] as const;

export const SENIORITIES = [
  "Entry Level",
  "Senior",
  "Entry Level Manager",
  "Experienced Manager",
  "Director",
  "Vice President",
  "CXO",
  "Owner / Partner",
] as const;

/** Persona "function" choices (D-015: the PRD's Base44 list isn't available). */
export const PERSONA_FUNCTIONS = [
  "Research",
  "Insights",
  "Product",
  "Design",
  "CX",
  "Brand",
  "Marketing",
  "Leadership",
  "Consulting",
] as const;

export const LEVELS = ["Leader", "Practitioner"] as const;
export const TEMPLATE_LEVELS = ["Leader", "Practitioner", "Any"] as const;
export const TIERS = [1, 2, 3] as const;

export const COMPANY_STATUSES = ["Target", "Engaged", "Customer", "Lost"] as const;

/** Company size choices the AI picks from (F24); the field itself stays free text. */
export const HEADCOUNT_BANDS = [
  "1–10",
  "11–50",
  "51–200",
  "201–500",
  "501–1,000",
  "1,001–5,000",
  "5,001–10,000",
  "10,001+",
] as const;

/** v2 stages (PRD Version 2 scope; D-029). Lost (with a reason) can be set from any stage. */
export const STAGES = [
  "Prospect",
  "Contacted",
  "Connected",
  "Replied",
  "Meeting scheduled",
  "Meeting done",
  "Proposal sent",
  "Trial",
  "Paid",
  "Active customer",
  "Lost",
] as const;
export type Stage = (typeof STAGES)[number];

export const LOST_REASONS = [
  "No budget",
  "Using competitor",
  "Not a priority",
  "No response",
  "Wrong person",
  "Other",
] as const;

export const ACTIVITY_TYPES = [
  "Profile viewed",
  "Post engaged",
  "Request sent",
  "Request accepted",
  "Request withdrawn",
  "Message sent",
  "Reply received",
  "InMail sent",
  "Meeting booked",
  "Meeting held",
  "Meeting note",
  "Stage change",
  "Deal update",
  "Call",
  "Task done",
  "Plan change",
  // Content Library (F32 phase 3, D-072): a rep shared links; what viewers did (phase 4).
  "Content shared",
  "Content opened",
  "Content completed",
  "Content form",
  "Content response",
  "Content downloaded",
] as const;

/** Content activities: none of them is a touch, a follow-up or a plan step (D-072). */
export const CONTENT_ACTIVITY_TYPES = [
  "Content shared",
  "Content opened",
  "Content completed",
  "Content form",
  "Content response",
  "Content downloaded",
] as const;

/** Logged on a person but never a rep's touch: they don't clear follow-ups or backlogs. */
export const NOT_A_TOUCH = ["Plan change", "Stage change", ...CONTENT_ACTIVITY_TYPES] as const;

/** "In person" is kept for logging meetings only, never a plan step (D-033). */
export const CHANNELS = ["LinkedIn", "InMail", "Email", "Call", "WhatsApp", "In person"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Where a conversation message happened (F18). */
export const THREAD_CHANNELS = [
  "LinkedIn",
  "InMail",
  "Email",
  "WhatsApp",
  "Call",
  "In person",
] as const satisfies readonly Channel[];
export type ThreadChannel = (typeof THREAD_CHANNELS)[number];

/** The Outreach Desk's channels (D-056), stored in activity.desk_channel and desk_entry.channel. */
export const DESK_CHANNELS = [
  "LinkedIn message",
  "LinkedIn connection note",
  "LinkedIn InMail",
  "Email",
  "WhatsApp",
  "Call",
] as const;
export type DeskChannel = (typeof DESK_CHANNELS)[number];
/** The nearest existing activity channel for each desk channel. */
export const DESK_TO_CHANNEL: Record<DeskChannel, Channel> = {
  "LinkedIn message": "LinkedIn",
  "LinkedIn connection note": "LinkedIn",
  "LinkedIn InMail": "InMail",
  Email: "Email",
  WhatsApp: "WhatsApp",
  Call: "Call",
};
export const DESK_KINDS = ["ask", "draft"] as const;
export const DESK_TASKS = ["first", "reply", "next", "ask"] as const;
export type DeskTask = (typeof DESK_TASKS)[number];

/** Which side of the conversation a message is on (F18): from the rep or from the prospect. */
export const DIRECTIONS = ["out", "in"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const CALL_OUTCOMES = [
  "Connected",
  "No answer",
  "Call back later",
  "Wrong number",
  "Not interested",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

// --- Plans (F17) ---
export const PLAN_TYPES = ["Outreach", "Meeting follow-up", "Trial", "Onboarding"] as const;
export type PlanType = (typeof PLAN_TYPES)[number];

export const STEP_CHANNELS = [
  "LinkedIn connection request",
  "LinkedIn message",
  "InMail",
  "Email",
  "Call",
  "WhatsApp",
  "Manual task",
  // A task the plan's author names (D-043); works like Manual task.
  "Custom",
] as const;
export type StepChannel = (typeof STEP_CHANNELS)[number];

/** When a step's channel option applies (D-033: an ordered list of options per step). */
export const CHANNEL_CONDITIONS = ["always", "phone", "email"] as const;
export type ChannelCondition = (typeof CHANNEL_CONDITIONS)[number];

export const ENROLMENT_STATUSES = ["Active", "Paused", "Completed", "Stopped"] as const;
export type EnrolmentStatus = (typeof ENROLMENT_STATUSES)[number];

export const REPLY_TYPES = [
  "Interested",
  "Asking for details",
  "Not now",
  "Objection",
  "Using a competitor",
  "Not interested",
] as const;

export const TEMPLATE_PURPOSES = [
  "Message 1",
  "Follow-up 1",
  "Follow-up 2",
  "Break-up",
  "Reply – interested",
  "Reply – details",
  "Reply – not now",
  "Reply – competitor",
  "Post-demo recap",
  "InMail",
] as const;

export const TEMPLATE_VERSIONS = ["A", "B", "C"] as const;
export const EDIT_LEVELS = ["None", "Light", "Heavy"] as const;

export const PROPOSAL_ITEM_TYPES = ["Persona", "AccountFilter", "Template", "Plan"] as const;
export const PROPOSAL_DECISIONS = ["Pending", "Approved", "Rejected"] as const;

export const AUDIT_ACTIONS = [
  "Created",
  "Updated",
  "Deleted",
  "Approved",
  "Rejected",
  "Reassigned",
  "Role changed",
  "Deactivated",
  "Reactivated",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// --- Reports (F19) ---
export const REPORT_FREQUENCIES = [
  "Daily",
  "Weekly",
  "Monthly",
  "Quarterly",
  "Half-yearly",
  "Yearly",
] as const;
export type ReportFrequency = (typeof REPORT_FREQUENCIES)[number];

/** Who a report is about: the whole team, one person, or (schedules only) each rep. */
export const REPORT_SCOPES = ["team", "person", "each-rep"] as const;
export type ReportScope = (typeof REPORT_SCOPES)[number];

/** Who a scheduled report is emailed to. */
export const REPORT_RECIPIENTS = ["admins", "emails", "each-rep"] as const;
export type ReportRecipients = (typeof REPORT_RECIPIENTS)[number];

// --- AI Resources (F20) ---
export const AI_PROMPT_IDS = ["P01", "P02", "P03", "P04"] as const;

/** Calendar (F22). */
export const BOOKING_STATUSES = ["Confirmed", "Cancelled"] as const;
export const BOOKING_CANCELLERS = ["invitee", "host"] as const;
export const MEETING_LENGTHS = [15, 20, 30, 45, 60, 90, 120] as const;
/** Booking question types (F22 round 2, D-042). */
export const QUESTION_TYPES = ["short", "paragraph", "dropdown", "checkboxes"] as const;
/** How a meeting happens (F22 round 3, D-043). */
export const MEETING_MODES = ["online", "in_person"] as const;
export type MeetingMode = (typeof MEETING_MODES)[number];
/** The standard booking fields an event can show or require (D-043). Email and name always show. */
export const STANDARD_FIELDS = ["company", "phone", "linkedin", "mode"] as const;
export type StandardField = (typeof STANDARD_FIELDS)[number];
/** A booking made on Calendly (F27). */
export const CALENDLY_STATUSES = ["Booked", "Cancelled", "Moved"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
/** What a notification is about (F25). */
export const NOTIFICATION_KINDS = [
  "booked",
  "cancelled",
  "rescheduled",
  "added",
  "removed",
  "google",
  // v2.7.0 (D-043): a report sent to you; a booking or cancellation from Calendly (F27).
  "report",
  "calendly",
  // F32 phase 4 (added with phase 3's rebuild, D-072): someone opened or finished your content.
  "content",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Who wrote a message in an AI chat (F23). */
export const CHAT_ROLES = ["rep", "ai"] as const;
export type AiPromptId = (typeof AI_PROMPT_IDS)[number];

export const RESOURCE_CATEGORIES = [
  "Sales deck",
  "Product video",
  "One-pager",
  "Case study",
  "Image",
  "Other",
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export const RESOURCE_KINDS = ["file", "link"] as const;

// LinkedIn emails read from the rep's Gmail (F30, D-066).
export const LINKEDIN_EMAIL_KINDS = ["Accepted", "Message", "Other"] as const;
export const LINKEDIN_EMAIL_RESULTS = [
  "Logged",
  "Already logged",
  "Not matched",
  "Skipped",
] as const;

/** What survey or feedback tool the person's team uses today (F31). */
export const CURRENT_TOOLS = [
  "Unknown",
  "Qualtrics",
  "QuestionPro",
  "SurveyMonkey",
  "SurveySparrow",
  "Google / Microsoft Forms",
  "Typeform",
  "Internal tool",
  "Agency",
  "Other",
] as const;
export type CurrentTool = (typeof CURRENT_TOOLS)[number];

/** How confident the research is (F31). */
export const RESEARCH_CONFIDENCE = ["High", "Medium", "Low"] as const;

/** Where an audit entry came from (F31, D-067). */
export const AUDIT_SOURCES = ["app", "mcp"] as const;
export type AuditSource = (typeof AUDIT_SOURCES)[number];

// --- Content Library (F32, D-069) ---
export const CONTENT_TYPES = ["tutorial", "demo", "deck"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
/** Standard = for anyone; client = made for one company. */
export const CONTENT_SCOPES = ["standard", "client"] as const;
export type ContentScope = (typeof CONTENT_SCOPES)[number];
export const CONTENT_STATUSES = ["draft", "ready", "retired"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];
/** How a tutorial or demo plays: the viewer clicks through, or it plays itself. */
export const CONTENT_MODES = ["guided", "autoplay"] as const;
export type ContentMode = (typeof CONTENT_MODES)[number];
/** The fields of a link's welcome form (mobile from v2.22.2, D-074). */
export const FORM_FIELDS = ["name", "email", "company", "mobile"] as const;
export type FormField = (typeof FORM_FIELDS)[number];
/** Each form field on a link's welcome screen. */
export const FORM_FIELD_STATES = ["off", "optional", "required"] as const;
export type FormFieldState = (typeof FORM_FIELD_STATES)[number];
/** Which file a deck's viewers download. */
export const DECK_DOWNLOADS = ["pdf", "pptx"] as const;
export type DeckDownload = (typeof DECK_DOWNLOADS)[number];
/** What an upload is: a tutorial/demo zip, a deck's PDF, or a deck's PPTX. */
export const CONTENT_UPLOAD_KINDS = ["package", "pdf", "pptx"] as const;
export type ContentUploadKind = (typeof CONTENT_UPLOAD_KINDS)[number];
export const CONTENT_UPLOAD_STATUSES = ["open", "finished", "failed"] as const;
/** Phase 3 (D-072): the device a visit came from. */
export const CONTENT_DEVICES = ["desktop", "mobile", "tablet"] as const;
export type ContentDevice = (typeof CONTENT_DEVICES)[number];
/** What a viewer page reports (PRD §7.2). */
export const CONTENT_EVENT_TYPES = [
  "open",
  "start",
  "step_view",
  "chapter_jump",
  "mode_switch",
  "pause",
  "resume",
  "restart",
  "rotate",
  "fullscreen",
  "complete",
  "form_submit",
  "end_submit",
  "cta_click",
  "heartbeat",
  "page_view",
  "download",
] as const;
export type ContentEventType = (typeof CONTENT_EVENT_TYPES)[number];
/** A Demo lead (PRD §7.4): new, made a person, linked to a person, or dismissed. */
export const DEMO_LEAD_STATUSES = ["new", "promoted", "linked", "dismissed"] as const;
export type DemoLeadStatus = (typeof DEMO_LEAD_STATUSES)[number];
/** End screen question 5. */
export const END_NEXT_STEPS = ["call", "trial", "exploring"] as const;
export type EndNextStep = (typeof END_NEXT_STEPS)[number];
/** What a viewer did that reaches the CRM (D-075): one timeline entry / alert per milestone. */
export const CONTENT_MILESTONES = [
  "first_open",
  "completed",
  "form",
  "response",
  "download",
  "lead",
] as const;
export type ContentMilestone = (typeof CONTENT_MILESTONES)[number];
/** My tasks' content follow-up rules (D-075), in the order they win. */
export const CONTENT_SUGGESTIONS = ["book_call", "completed", "stopped", "many_opens"] as const;
export type ContentSuggestionRule = (typeof CONTENT_SUGGESTIONS)[number];
/** Content Library phase 5 (D-076): update requests and the YouTube register. */
export const UPDATE_REQUEST_STATUSES = ["open", "in_progress", "done", "dismissed"] as const;
export type UpdateRequestStatus = (typeof UPDATE_REQUEST_STATUSES)[number];
export const YT_PLAYLIST_STATUSES = ["planned", "live"] as const;
export type YtPlaylistStatus = (typeof YT_PLAYLIST_STATUSES)[number];
export const YT_VIDEO_STATUSES = [
  "planned",
  "scripted",
  "recorded",
  "uploaded",
  "published",
] as const;
export type YtVideoStatus = (typeof YT_VIDEO_STATUSES)[number];
