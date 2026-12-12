# F31: MCP connector (Claude reads and writes Sales Hub)

- **Priority:** P1 · **Release:** v2.18.0, v2.19.0 (pipeline tools) · **Status:** Done (2.19.0)
- **Decisions:** D-068 (pipeline tools), D-067 (MCP, Better Auth's plugin, Sales Hub as the source of truth), D-056
  (Outreach Desk drafts), D-030 (cadence guardrails), D-043 (no approvals), D-010 (auth)

## Why

The owner works with Claude (claude.ai, the Claude desktop app, Claude Code and Claude
artifacts) to research prospects, draft messages and keep track of replies. Until now that work
lived in Claude (the "Outreach Desk" artifact) and in Sales Hub separately, so the two drifted
apart. With this connector Claude reads and writes Sales Hub directly, as the signed-in rep.
**Sales Hub is the single source of truth:** whatever Claude does is written here, and whatever
the rep changes here is what Claude reads next.

## Connect Claude (setup)

1. In claude.ai: **Settings → Connectors → Add custom connector**.
2. Name: `Lumor Sales Hub`. URL: `https://lumor-sales.netlify.app/api/mcp`. Click **Add**.
3. Click **Connect**. Sales Hub's login page opens; sign in with your Sales Hub email and
   password (if you're already signed in, this is skipped).
4. The page "Allow Claude to read and update your Sales Hub data" opens. Click **Allow**.
5. Back in Claude, turn the connector on in a chat (the tools menu) and ask, for example,
   "Search my Sales Hub people at Acme".

Claude Code: `claude mcp add --transport http lumor-sales https://lumor-sales.netlify.app/api/mcp`,
then `/mcp` to sign in.

## Rules

### Who can connect

- Only an **active** Sales Hub user with an **@lumor.tech** email can allow access. Anyone else
  sees "Only active Lumor Sales Hub users with an @lumor.tech email can connect Claude." and
  nothing is granted.
- Claude acts **as that user**. Every tool runs the same permission check as the app
  (`assertCan`), so a rep sees and changes exactly what they could in the app; an Admin can do
  what an Admin can. Deactivating a user stops their connector at the next call.
- The import tool (`import_outreach_desk`) is **Admin only**.

### How the sign-in works (OAuth 2.1)

- Sales Hub is the authorisation server (Better Auth's MCP plugin, D-067).
- Claude registers itself (Dynamic Client Registration, or a Client ID Metadata Document). Only
  these return addresses are accepted: `https://claude.ai/api/mcp/auth_callback`,
  `https://claude.com/api/mcp/auth_callback`, and `localhost` / `127.0.0.1` on any port (Claude
  Code). Any other address is refused.
- PKCE (S256) is required. The token endpoint accepts form-encoded requests. Refresh tokens
  rotate; an unknown or used-up refresh token returns `invalid_grant` (a retry within 30 seconds
  gets the same answer, so a dropped connection doesn't log Claude out).
- A call without a valid token gets **401** with a `WWW-Authenticate` header pointing at
  `/.well-known/oauth-protected-resource/api/mcp`, which tells Claude where to sign in.
- Only the sign-in endpoints Claude needs are open under `/api/auth/…`. Logging in to the app
  still goes through the login page and its lockout (5 wrong passwords = 15 minutes).

### Connected apps (revoke)

- **Settings → Connected apps** (every user) lists the apps you've allowed: name, when you
  connected, when it was last used. **Revoke** removes its access at once (its tokens and your
  consent are deleted, and the next call from Claude gets 401). The revoke is in the Audit Log.

### What every write follows

- The same server functions as the app's buttons (no separate logic), so stages, the plan,
  follow-ups, My tasks and reports update exactly as if the rep had clicked.
- **Audit Log:** every change is recorded like a change in the app, shown as **"Name via
  Claude"** (stored as `source = mcp` with the client's name).
- **Do not contact and Nurture** always refuse a touch, with the reason.
- **Cadence rules** (at least the minimum gap between touches with each gap longer, at most the
  weekly touch limit, at most the maximum follow-ups; numbers from Playbook Settings): a touch
  that breaks one is **refused** with the rule and when the next touch is allowed. Claude may
  retry with `override: true` only when the rep says to log it anyway, exactly like the app's
  **Log anyway** (the overridden rules are recorded in the Audit Log).
- **Retries are safe:** every create and log tool takes an optional `client_ref`. A repeat call
  with the same `client_ref` (by the same user) returns the record already made, with
  `duplicate: true`, instead of making a second one.
- **Limits:** 60 calls a minute per user (then "Too many calls: wait a minute"); lists are paged
  (at most 100 a page).
- Bad input gets a plain error naming the field; never a stack trace.

### New fields on a person

- **Current tool:** Unknown, Qualtrics, QuestionPro, SurveyMonkey, SurveySparrow, Google /
  Microsoft Forms, Typeform, Internal tool, Agency, Other.
- **Research** (saved by Claude): tool, confidence (High / Medium / Low), summary, pain points
  (each with a source link), pillar, signals (each with a link), opener, when researched. Shown on
  the person's page under **Research**.
- **External ref:** the id a person had in the Outreach Desk artifact, so the import can run
  again without duplicates.

## Moving the pipeline (v2.19.0, D-068)

Claude can do what the plan buttons do, not only log what happened:

- **Logging a step logs the step.** `log_activity` with `request_sent`, `sent` or `call` for
  someone whose active plan's current step is that touch is done **as that step**, like the
  app's "Yes, this is step N": the plan moves on, and a connection request switches the plan to
  waiting for acceptance (no task until the withdraw date). `as_plan_step: false` logs it as a
  separate touch.
- **`complete_plan_step`** (the plan's Done):
  - `outcome: "sent"` (default): the step was done. If it was already logged (for example by
    `log_activity` with `as_plan_step: false`, or in the app), that entry is linked to the step
    and nothing is logged twice; otherwise it's logged now (a message step needs `text`).
  - `outcome: "skipped"`: move past the step without logging anything.
  - `outcome: "waiting"`: the step stays, but isn't due until `follow_up_date` (required), when it
    comes back as a **check-in**.
  - `waiting_for_acceptance: true`: the connection request is out; nothing shows until
    `follow_up_date` (default: the withdraw date from Playbook Settings), then a check-in: "Still
    not accepted: withdraw the invite or wait".
  - `follow_up_date`: when the next step (or the check-in) is due. A task that comes back is due
    on that date, and only counts as late from then.
- **`update_person` → `nurture_until`:** Nurture until a date. Their plan pauses, touches are
  refused, and My tasks shows nothing for them until the date; then "Nurture ended" asks to enrol
  them again or mark them Lost. `nurture_until: null` ends Nurture early.
- **`set_plan_step`:** put someone on step N with its due date (and optionally waiting for
  acceptance), when something outside the plan (a call, a meeting) moved things on. A paused
  plan resumes.
- **`update_plan`:** change one step's text, wait days, channels or purpose. Saved as a new
  version (like the plan editor); people on the plan move to it, keeping their step and date.
- **`list_drafts` / `delete_draft`:** the drafts saved on a person, and deleting one.
- **`set_outreach_target`:** the new-outreach target for today (or a date), with the persona and
  account filter to work on. Yourself; Admins for anyone. My tasks shows it.

## Tools

52 tools (17 from v2.18.0, 6 more in v2.19.0, 10 for the Content Library in v2.20.0, 7 for share links and Demo leads in v2.22.0, 3 for insights in v2.23.0, 9 for update requests, YouTube and sync in v2.24.0: F32). Names, what they do and their inputs are listed in
**Tool reference** below, word for word as Claude sees them.

## Tool reference

Generated from `src/server/mcp/server.ts` and `src/server/mcp/schemas.ts`. Every tool returns
JSON as text; an error comes back with `isError: true` and `{ "error": "…" }` (a cadence refusal
also carries `refused: "cadence"`, `rules` and `next_touch_allowed`). Write tools return a
`link` to the record in Sales Hub. "?" after a nested field = optional.

### `search_people` (read)

Find people (prospects) in Sales Hub. By default only your own; filter by words, stage, tool, due today, replied or missing research. Paged.

| Input          | Type                                                                                                                                                        | Required | Description                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------- |
| `query`        | string                                                                                                                                                      | no       | Words in the name, company, title or tool.           |
| `stage`        | `Prospect` / `Contacted` / `Connected` / `Replied` / `Meeting scheduled` / `Meeting done` / `Proposal sent` / `Trial` / `Paid` / `Active customer` / `Lost` | no       |                                                      |
| `owner`        | string                                                                                                                                                      | no       | "me" (default), "anyone", or a user id.              |
| `current_tool` | `Unknown` / `Qualtrics` / `QuestionPro` / `SurveyMonkey` / `SurveySparrow` / `Google / Microsoft Forms` / `Typeform` / `Internal tool` / `Agency` / `Other` | no       |                                                      |
| `due_today`    | boolean                                                                                                                                                     | no       | Only people whose follow-up is due today or overdue. |
| `replied`      | boolean                                                                                                                                                     | no       | true: they have replied at least once; false: never. |
| `no_research`  | boolean                                                                                                                                                     | no       | Only people without saved research.                  |
| `limit`        | integer 1–100                                                                                                                                               | no       | Page size (default 25).                              |
| `cursor`       | string                                                                                                                                                      | no       | next_cursor from the previous page.                  |

### `get_person` (read)

One person in full: details, stage, research, brief, plan, touches, the next step and when it's due, the whole thread (messages, replies, notes, drafts), oldest first, and content_shared (their share links with opens, furthest step, rating).

| Input       | Type   | Required | Description      |
| ----------- | ------ | -------- | ---------------- |
| `person_id` | string | yes      | The person's id. |

### `get_today` (read)

Your My tasks list for today, as on the Sales Hub home screen: who is due, replies waiting, meetings, backlog, today's outreach target, and content_follow_ups (suggestions from what people did with your share links; they never change plans).

No inputs.

### `list_changes` (read)

Everything changed since a time: people, companies, activities, your drafts, deletions, share links, and content_activity (what viewers did). Call again with next_since while more is true.

| Input   | Type               | Required | Description                                                                |
| ------- | ------------------ | -------- | -------------------------------------------------------------------------- |
| `since` | string (date-time) | yes      | Return what changed after this time (ISO 8601, e.g. 2026-12-03T10:00:00Z). |
| `limit` | integer 1–200      | no       | Per kind of record (default 100).                                          |

### `search_companies` (read)

Find companies by name or status. Paged.

| Input    | Type                                       | Required | Description                         |
| -------- | ------------------------------------------ | -------- | ----------------------------------- |
| `query`  | string                                     | no       |                                     |
| `status` | `Target` / `Engaged` / `Customer` / `Lost` | no       |                                     |
| `limit`  | integer 1–100                              | no       | Page size (default 25).             |
| `cursor` | string                                     | no       | next_cursor from the previous page. |

### `list_plans` (read)

The outreach plans you can use, with their steps.

No inputs.

### `create_person` (write)

Add a person. If they're already in Sales Hub (same LinkedIn profile, email, or name at the same company) the existing one is returned instead (existing: true). Needs a LinkedIn profile or an email.

| Input              | Type                                                                                                                                                                | Required | Description                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `full_name`        | string                                                                                                                                                              | yes      |                                                                                                                              |
| `title`            | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `company`          | string                                                                                                                                                              | yes      | Company name; created if new.                                                                                                |
| `linkedin_url`     | string or null                                                                                                                                                      | no       | Public profile link, linkedin.com/in/…                                                                                       |
| `email`            | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `phone`            | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `stage`            | `Prospect` / `Contacted` / `Connected` / `Replied` / `Meeting scheduled` / `Meeting done` / `Proposal sent` / `Trial` / `Paid` / `Active customer` / `Lost`         | no       |                                                                                                                              |
| `lost_reason`      | `No budget` / `Using competitor` / `Not a priority` / `No response` / `Wrong person` / `Other` or null                                                              | no       | Required when stage is Lost.                                                                                                 |
| `persona_id`       | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `level`            | `Leader` / `Practitioner` or null                                                                                                                                   | no       |                                                                                                                              |
| `seniority`        | `Entry Level` / `Senior` / `Entry Level Manager` / `Experienced Manager` / `Director` / `Vice President` / `CXO` / `Owner / Partner` or null                        | no       |                                                                                                                              |
| `market`           | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `owner_id`         | string or null                                                                                                                                                      | no       | Admins only: give the person to another rep.                                                                                 |
| `notes`            | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `next_action`      | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `next_action_date` | string or null                                                                                                                                                      | no       |                                                                                                                              |
| `current_tool`     | `Unknown` / `Qualtrics` / `QuestionPro` / `SurveyMonkey` / `SurveySparrow` / `Google / Microsoft Forms` / `Typeform` / `Internal tool` / `Agency` / `Other` or null | no       |                                                                                                                              |
| `brief`            | string or null                                                                                                                                                      | no       | "Who they are", shown on the Outreach Desk.                                                                                  |
| `client_ref`       | string                                                                                                                                                              | no       | Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate. |

### `update_person` (write)

Change a person's details, stage, owner, current tool, brief, notes, follow-up, Do not contact or Nurture (nurture_until). Send only the fields to change. Same rules as the app.

| Input              | Type                                                                                                                                                                | Required | Description                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `person_id`        | string                                                                                                                                                              | yes      | The person's id.                                                                                                                                                                  |
| `full_name`        | string                                                                                                                                                              | no       |                                                                                                                                                                                   |
| `title`            | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `company`          | string                                                                                                                                                              | no       | Company name; created if new.                                                                                                                                                     |
| `linkedin_url`     | string or null                                                                                                                                                      | no       | Public profile link, linkedin.com/in/…                                                                                                                                            |
| `email`            | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `phone`            | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `stage`            | `Prospect` / `Contacted` / `Connected` / `Replied` / `Meeting scheduled` / `Meeting done` / `Proposal sent` / `Trial` / `Paid` / `Active customer` / `Lost`         | no       |                                                                                                                                                                                   |
| `lost_reason`      | `No budget` / `Using competitor` / `Not a priority` / `No response` / `Wrong person` / `Other` or null                                                              | no       | Required when stage is Lost.                                                                                                                                                      |
| `persona_id`       | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `level`            | `Leader` / `Practitioner` or null                                                                                                                                   | no       |                                                                                                                                                                                   |
| `seniority`        | `Entry Level` / `Senior` / `Entry Level Manager` / `Experienced Manager` / `Director` / `Vice President` / `CXO` / `Owner / Partner` or null                        | no       |                                                                                                                                                                                   |
| `market`           | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `owner_id`         | string or null                                                                                                                                                      | no       | Admins only: give the person to another rep.                                                                                                                                      |
| `notes`            | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `next_action`      | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `next_action_date` | string or null                                                                                                                                                      | no       |                                                                                                                                                                                   |
| `current_tool`     | `Unknown` / `Qualtrics` / `QuestionPro` / `SurveyMonkey` / `SurveySparrow` / `Google / Microsoft Forms` / `Typeform` / `Internal tool` / `Agency` / `Other` or null | no       |                                                                                                                                                                                   |
| `brief`            | string or null                                                                                                                                                      | no       | "Who they are", shown on the Outreach Desk.                                                                                                                                       |
| `do_not_contact`   | boolean                                                                                                                                                             | no       | Do not contact: stops their plan and all outreach.                                                                                                                                |
| `dnc_reason`       | string or null                                                                                                                                                      | no       | Required when do_not_contact is true.                                                                                                                                             |
| `nurture_until`    | string or null                                                                                                                                                      | no       | Nurture until this date (after today): their plan pauses, touches are refused and My tasks shows nothing for them until then, when a Nurture check-in appears. null ends Nurture. |

### `save_research` (write)

Save your research on a person (tool, confidence, summary, pain points with sources, pillar, signals, opener) and their current tool.

| Input          | Type                                                                                                                                                                | Required | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `person_id`    | string                                                                                                                                                              | yes      | The person's id.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `research`     | object {tool, confidence, summary, pain_points, pillar, signals, opener, researched_at}                                                                             | yes      | Replaces their previous research (kept in the Audit Log). Each: tool: `Unknown` / `Qualtrics` / `QuestionPro` / `SurveyMonkey` / `SurveySparrow` / `Google / Microsoft Forms` / `Typeform` / `Internal tool` / `Agency` / `Other` or null; confidence: `High` / `Medium` / `Low` or null; summary: string or null; pain_points: list of object {text, source_url} (max 20); pillar: string or null; signals: list of object {text, url} (max 20); opener: string or null; researched_at: string (date-time) or null. |
| `current_tool` | `Unknown` / `Qualtrics` / `QuestionPro` / `SurveyMonkey` / `SurveySparrow` / `Google / Microsoft Forms` / `Typeform` / `Internal tool` / `Agency` / `Other` or null | no       | Defaults to research.tool.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### `log_activity` (write)

Log what happened with a person: connection request, acceptance, a message sent, their reply, a call, meeting booked or held, proposal, converted, lost, or a note. A request, message or call that is their plan's current step is logged as that step (the plan moves on; see plan_step in the result). Sent messages follow the cadence rules and Do not contact; a refusal says which rule and when the next touch is allowed.

| Input            | Type                                                                                                                                          | Required | Description                                                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `person_id`      | string                                                                                                                                        | yes      | The person's id.                                                                                                                                                                                         |
| `kind`           | `request_sent` / `accepted` / `sent` / `reply` / `call` / `meeting_booked` / `meeting_held` / `proposal_sent` / `converted` / `lost` / `note` | yes      | request_sent: LinkedIn connection request (text = the note, if any); sent: a message the rep sent; reply: their reply; call; meeting_booked / meeting_held; proposal_sent; converted (paid); lost; note. |
| `channel`        | `LinkedIn` / `InMail` / `Email` / `WhatsApp` / `Call` / `In person`                                                                           | no       | For sent / reply / note (default LinkedIn).                                                                                                                                                              |
| `text`           | string                                                                                                                                        | no       | The message, reply or note, word for word.                                                                                                                                                               |
| `subject`        | string                                                                                                                                        | no       | Email or InMail subject.                                                                                                                                                                                 |
| `occurred_at`    | string (date-time)                                                                                                                            | no       | When it happened (default now). Earlier days are logged as history: no cadence check.                                                                                                                    |
| `reply_type`     | `Interested` / `Asking for details` / `Not now` / `Objection` / `Using a competitor` / `Not interested`                                       | no       | For reply.                                                                                                                                                                                               |
| `call_outcome`   | `Connected` / `No answer` / `Call back later` / `Wrong number` / `Not interested`                                                             | no       | For call (default Connected).                                                                                                                                                                            |
| `meeting_date`   | string                                                                                                                                        | no       | Required for meeting_booked.                                                                                                                                                                             |
| `lost_reason`    | `No budget` / `Using competitor` / `Not a priority` / `No response` / `Wrong person` / `Other`                                                | no       | Required for lost.                                                                                                                                                                                       |
| `follow_up_date` | string                                                                                                                                        | no       | Next follow-up date (YYYY-MM-DD, India time).                                                                                                                                                            |
| `override`       | boolean                                                                                                                                       | no       | Log even though a cadence rule objects. Only when the rep says so.                                                                                                                                       |
| `as_plan_step`   | boolean                                                                                                                                       | no       | request_sent / sent / call for someone whose plan's current step is that touch are logged as that step (the plan moves on). false = log it as a separate touch.                                          |
| `client_ref`     | string                                                                                                                                        | no       | Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate.                                                                             |

### `save_draft` (write)

Save your draft message options (up to 3) on the person's Outreach Desk. Not logged as sent.

| Input        | Type                                                                                                | Required | Description                                                                                                                  |
| ------------ | --------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `person_id`  | string                                                                                              | yes      | The person's id.                                                                                                             |
| `channel`    | `LinkedIn message` / `LinkedIn connection note` / `LinkedIn InMail` / `Email` / `WhatsApp` / `Call` | yes      |                                                                                                                              |
| `task`       | `first` / `reply` / `next` / `ask`                                                                  | no       | first, reply, next (default) or ask.                                                                                         |
| `options`    | list of object {label, subject, text} (max 3)                                                       | yes      | Each: label: string; subject: string?; text: string.                                                                         |
| `tip`        | string                                                                                              | no       |                                                                                                                              |
| `client_ref` | string                                                                                              | no       | Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate. |

### `mark_draft_sent` (write)

The rep sent one of a draft's options: log it as sent (cadence rules apply), linked to the draft.

| Input          | Type        | Required | Description                                                                                                                  |
| -------------- | ----------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `person_id`    | string      | yes      | The person's id.                                                                                                             |
| `draft_id`     | string      | yes      | The draft's id.                                                                                                              |
| `option_index` | integer 0–2 | yes      | 0 for the first option.                                                                                                      |
| `text`         | string      | no       | The text as actually sent, if edited.                                                                                        |
| `subject`      | string      | no       |                                                                                                                              |
| `reply_by`     | string      | no       | Reply expected by (YYYY-MM-DD, India time).                                                                                  |
| `override`     | boolean     | no       | Only when the rep says to log it anyway.                                                                                     |
| `client_ref`   | string      | no       | Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate. |

### `create_company` (write)

Add a company. If one with the same name exists it is returned instead (existing: true).

| Input            | Type                                       | Required | Description                                                                                                                  |
| ---------------- | ------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `name`           | string                                     | yes      |                                                                                                                              |
| `website`        | string or null                             | no       |                                                                                                                              |
| `linkedin_url`   | string or null                             | no       |                                                                                                                              |
| `industry`       | string or null                             | no       |                                                                                                                              |
| `headcount_band` | string or null                             | no       |                                                                                                                              |
| `city`           | string or null                             | no       |                                                                                                                              |
| `country`        | string or null                             | no       |                                                                                                                              |
| `status`         | `Target` / `Engaged` / `Customer` / `Lost` | no       |                                                                                                                              |
| `owner_id`       | string or null                             | no       | Admins only.                                                                                                                 |
| `notes`          | string or null                             | no       |                                                                                                                              |
| `client_ref`     | string                                     | no       | Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate. |

### `update_company` (write)

Change a company's details. Send only the fields to change.

| Input            | Type                                       | Required | Description       |
| ---------------- | ------------------------------------------ | -------- | ----------------- |
| `company_id`     | string                                     | yes      | The company's id. |
| `name`           | string                                     | no       |                   |
| `website`        | string or null                             | no       |                   |
| `linkedin_url`   | string or null                             | no       |                   |
| `industry`       | string or null                             | no       |                   |
| `headcount_band` | string or null                             | no       |                   |
| `city`           | string or null                             | no       |                   |
| `country`        | string or null                             | no       |                   |
| `status`         | `Target` / `Engaged` / `Customer` / `Lost` | no       |                   |
| `owner_id`       | string or null                             | no       | Admins only.      |
| `notes`          | string or null                             | no       |                   |

### `create_plan` (write)

Create an outreach plan: its steps (channel, wait days, template purpose). The cadence guardrails apply; a plan that breaks one is refused with why.

| Input           | Type                                                                                                 | Required | Description                                                                                                                                                                                                                                                                                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | string                                                                                               | yes      |                                                                                                                                                                                                                                                                                                                                                                                           |
| `plan_type`     | `Outreach` / `Meeting follow-up` / `Trial` / `Onboarding`                                            | yes      |                                                                                                                                                                                                                                                                                                                                                                                           |
| `type`          | `Official` / `Personal`                                                                              | no       | Personal (default) or Official (for everyone).                                                                                                                                                                                                                                                                                                                                            |
| `persona_id`    | string or null                                                                                       | no       |                                                                                                                                                                                                                                                                                                                                                                                           |
| `skip_weekends` | boolean                                                                                              | no       |                                                                                                                                                                                                                                                                                                                                                                                           |
| `steps`         | list of object {channels, wait_days, template_purpose, template_id, script, custom_purpose} (max 12) | yes      | Each: channels: list of object {channel, when, label} (max 4); wait_days: integer 0–90; template_purpose: `Message 1` / `Follow-up 1` / `Follow-up 2` / `Break-up` / `Reply – interested` / `Reply – details` / `Reply – not now` / `Reply – competitor` / `Post-demo recap` / `InMail` or null?; template_id: string or null?; script: string or null?; custom_purpose: string or null?. |
| `client_ref`    | string                                                                                               | no       | Your own unique key for this change. Calling again with the same key returns the record already made instead of a duplicate.                                                                                                                                                                                                                                                              |

### `apply_plan` (write)

Put people on a plan (anyone on another plan is switched). Returns who was enrolled and who was skipped, with why.

| Input        | Type                    | Required | Description                                                    |
| ------------ | ----------------------- | -------- | -------------------------------------------------------------- |
| `plan_id`    | string                  | yes      | The plan's id.                                                 |
| `person_ids` | list of string (max 50) | yes      | People to put on the plan; anyone on another plan is switched. |

### `complete_plan_step` (write)

The plan's Done for a person's current step, with the follow-up. outcome sent (default; logs the step's touch, or links the one already logged), skipped, or waiting (stays until follow_up_date). waiting_for_acceptance: the request is out; nothing shows until follow_up_date, then a check-in. Clears it from the backlog.

| Input                    | Type                                                                              | Required | Description                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `person_id`              | string                                                                            | yes      | The person's id.                                                                                                                                                                                      |
| `expected_step`          | integer 1–13                                                                      | no       | The step number you mean (plan.step from get_person). Refused if they're no longer on it, so a retry never completes two steps.                                                                       |
| `outcome`                | `sent` / `skipped` / `waiting`                                                    | no       | sent (default): the step was done; logged now, or linked to the touch already logged for it. skipped: move past it, nothing logged. waiting: stay on this step until follow_up_date, then a check-in. |
| `follow_up_date`         | string                                                                            | no       | When the next step (or the check-in) is due (YYYY-MM-DD, India time, today or later). It resurfaces that day as a check-in, late only from then.                                                      |
| `waiting_for_acceptance` | boolean                                                                           | no       | true: the connection request is out and they haven't accepted. Nothing shows until follow_up_date (default: the withdraw date in Playbook Settings), then a check-in.                                 |
| `text`                   | string                                                                            | no       | For a message step not logged yet: the message as sent. For a task: a note.                                                                                                                           |
| `call_outcome`           | `Connected` / `No answer` / `Call back later` / `Wrong number` / `Not interested` | no       | For a call step (default Connected).                                                                                                                                                                  |
| `note`                   | string                                                                            | no       | Why it waits, shown on the check-in (e.g. "Waiting for the demo date").                                                                                                                               |
| `override`               | boolean                                                                           | no       | Only when the rep says to log it anyway.                                                                                                                                                              |

### `set_plan_step` (write)

Put a person on step N of their plan, due on a date (when a call or meeting moved things on outside the plan). Resumes a paused plan.

| Input                    | Type         | Required | Description                                                                          |
| ------------------------ | ------------ | -------- | ------------------------------------------------------------------------------------ |
| `person_id`              | string       | yes      | The person's id.                                                                     |
| `step`                   | integer 1–13 | yes      | The step they're on now (1 = first). One past the last step = all steps done.        |
| `due_date`               | string       | no       | Default today.                                                                       |
| `waiting_for_acceptance` | boolean      | no       | true: their connection request is out, not accepted yet: nothing due until due_date. |
| `note`                   | string       | no       | Why (shown in the plan's history).                                                   |

### `update_plan` (write)

Change one step of a plan: its text, wait days, channels or purpose. Saved as a new version; people on the plan move to it, keeping their step and date. The cadence guardrails apply.

| Input              | Type                                                                                                                                                                                  | Required | Description                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan_id`          | string                                                                                                                                                                                | yes      | The plan's id.                                                                                                                                                                                |
| `step`             | integer 1–12                                                                                                                                                                          | yes      | The step to change (1 = first).                                                                                                                                                               |
| `script`           | string or null                                                                                                                                                                        | no       | The step's message or task text (used when no template fits; null clears it).                                                                                                                 |
| `wait_days`        | integer 0–90                                                                                                                                                                          | no       | Days after this step until the next one.                                                                                                                                                      |
| `channels`         | list of object {channel, when, label} (max 4)                                                                                                                                         | no       | Each: channel: `LinkedIn connection request` / `LinkedIn message` / `InMail` / `Email` / `Call` / `WhatsApp` / `Manual task` / `Custom`; when: `always` / `phone` / `email`?; label: string?. |
| `template_purpose` | `Message 1` / `Follow-up 1` / `Follow-up 2` / `Break-up` / `Reply – interested` / `Reply – details` / `Reply – not now` / `Reply – competitor` / `Post-demo recap` / `InMail` or null | no       |                                                                                                                                                                                               |
| `template_id`      | string or null                                                                                                                                                                        | no       |                                                                                                                                                                                               |
| `custom_purpose`   | string or null                                                                                                                                                                        | no       |                                                                                                                                                                                               |
| `move_enrolled`    | boolean                                                                                                                                                                               | no       | People on the plan move to the new version, keeping their step and date (default true).                                                                                                       |

### `list_drafts` (read)

Your saved drafts on a person, newest first, with each option's text and which options were sent. Paged.

| Input       | Type         | Required | Description                         |
| ----------- | ------------ | -------- | ----------------------------------- |
| `person_id` | string       | yes      | The person's id.                    |
| `limit`     | integer 1–50 | no       | Page size (default 10).             |
| `cursor`    | string       | no       | next_cursor from the previous page. |

### `delete_draft` (write)

Delete one of your drafts on a person. Messages already sent from it stay.

| Input       | Type   | Required | Description      |
| ----------- | ------ | -------- | ---------------- |
| `person_id` | string | yes      | The person's id. |
| `draft_id`  | string | yes      | The draft's id.  |

### `set_outreach_target` (write)

Set the new-outreach target for today (or a later date): how many people, and the persona and account filter to work on. Yours; Admins can set another rep's. My tasks and get_today show it.

| Input               | Type           | Required | Description                                 |
| ------------------- | -------------- | -------- | ------------------------------------------- |
| `target`            | integer 0–500  | yes      | How many new people to reach that day.      |
| `date`              | string         | no       | Default today (India time). Today or later. |
| `persona_id`        | string or null | no       | The persona to work on (list from the app). |
| `account_filter_id` | string or null | no       | The account filter to work on.              |
| `user_id`           | string         | no       | Admins only: another rep's target.          |

### `import_outreach_desk` (write)

Admin only, one-time: import people and their threads from the Outreach Desk export, matched by external_ref. Safe to run again. If not_processed is not empty, call again with those people.

| Input    | Type                                                                                                                                        | Required | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `people` | list of object {external_ref, full_name, company, title, linkedin_url, email, stage, current_tool, research, brief, notes, thread} (max 50) | yes      | Each: external_ref: string; full_name: string; company: string; title: string or null?; linkedin_url: string or null?; email: string or null?; stage: `Prospect` / `Contacted` / `Connected` / `Replied` / `Meeting scheduled` / `Meeting done` / `Proposal sent` / `Trial` / `Paid` / `Active customer` / `Lost`?; current_tool: `Unknown` / `Qualtrics` / `QuestionPro` / `SurveyMonkey` / `SurveySparrow` / `Google / Microsoft Forms` / `Typeform` / `Internal tool` / `Agency` / `Other` or null?; research: object {tool, confidence, summary, pain_points, pillar, signals, opener, researched_at} or null?; brief: string or null?; notes: string or null?; thread: list of object {ref, at, from, channel, text, subject} (max 200)?. |

### Content Library tools (v2.20.0, F32)

Same server functions as the Library pages; changes are Admin only. Details: [F32](F32-content-library.md).

### `get_library_summary` (read)

Content Library counts: tutorials, demos and decks (standard / made for a client), YouTube videos and playlists, drafts and retired.

No inputs.

### `list_assets` (read)

Content Library assets (tutorials TUT-, demos DEMO-, decks DECK-): filter by type, scope, company, status, tag or words. Each has its permanent ID, version, updated_at and updated_by. Paged.

| Input        | Type                                             | Required | Description                                                       |
| ------------ | ------------------------------------------------ | -------- | ----------------------------------------------------------------- |
| `type`       | `tutorial` / `demo` / `deck`                     | no       |                                                                   |
| `scope`      | `standard` / `client`                            | no       |                                                                   |
| `company_id` | string                                           | no       | Only assets made for this company.                                |
| `status`     | `draft` / `ready` / `retired` / `active` / `all` | no       | active (default: draft and ready), draft, ready, retired, or all. |
| `tag`        | string                                           | no       |                                                                   |
| `query`      | string                                           | no       | Words in the ID, title, description or tags.                      |
| `limit`      | whole number                                     | no       | Page size (default 25).                                           |
| `cursor`     | string                                           | no       | next_cursor from the previous page.                               |

### `get_asset` (read)

One asset by its ID (e.g. DEMO-001): details, defaults, every version with its change note, the current version's chapters and steps, and its open update requests.

| Input      | Type   | Required | Description                                                 |
| ---------- | ------ | -------- | ----------------------------------------------------------- |
| `asset_id` | string | yes      | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002. |

### `upsert_asset` (write)

Admin: create or update a Content Library asset by asset_id. A new ID from your registry is used as given (TUT-/DEMO-/DECK- and 3+ digits, never reused); leave it out for the next free one. Send expected_updated_at to refuse the write if the asset changed since (conflict: true with the current record).

| Input                 | Type                                  | Required | Description                                                                                                                       |
| --------------------- | ------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `asset_id`            | string                                | no       | Existing ID → that asset is updated. New ID (from your registry) → created with it. Leave out → created with the next free ID.    |
| `type`                | `tutorial` / `demo` / `deck`          | no       | Required when creating.                                                                                                           |
| `title`               | string                                | no       | Required when creating.                                                                                                           |
| `description`         | string or null                        | no       |                                                                                                                                   |
| `scope`               | `standard` / `client`                 | no       | standard (default) or client.                                                                                                     |
| `company_id`          | string or null                        | no       | Required for client scope.                                                                                                        |
| `base_asset_id`       | string or null                        | no       | Client assets: the standard asset it's based on, e.g. DEMO-001.                                                                   |
| `status`              | `draft` / `ready` / `retired`         | no       | draft or ready (ready needs an uploaded version); retired is retire_asset.                                                        |
| `tags`                | list of string (max 15)               | no       |                                                                                                                                   |
| `default_mode`        | `guided` / `autoplay` or null         | no       | Tutorials and demos.                                                                                                              |
| `default_form_config` | object {name, email, company} or null | no       | null = the Settings default.                                                                                                      |
| `estimated_minutes`   | whole number or null                  | no       |                                                                                                                                   |
| `notes`               | string or null                        | no       |                                                                                                                                   |
| `deck_download`       | `pdf` / `pptx`                        | no       | Decks: pdf (default) or pptx.                                                                                                     |
| `expected_updated_at` | date-time                             | no       | The updated_at you last read. If the asset changed since, nothing is saved and conflict: true comes back with the current record. |

### `retire_asset` (write)

Admin: retire an asset. It leaves sharing and the counts; links already sent keep working on its last version.

| Input      | Type   | Required | Description                                                 |
| ---------- | ------ | -------- | ----------------------------------------------------------- |
| `asset_id` | string | yes      | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002. |

### `start_asset_upload` (write)

Admin: start uploading a file to an asset: a tutorial/demo zip package (manifest.json, screens/, thumbnail.png), a deck PDF (new version) or PPTX (added to the current version). 30 MB at most. Returns upload_id and how many 2 MB pieces to send.

| Input         | Type                       | Required | Description                                                                                          |
| ------------- | -------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `asset_id`    | string                     | yes      | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002.                                          |
| `kind`        | `package` / `pdf` / `pptx` | yes      | package (tutorial/demo zip), pdf (deck: a new version) or pptx (deck: added to the current version). |
| `file_name`   | string                     | yes      |                                                                                                      |
| `total_bytes` | whole number               | yes      | The whole file's size; 30 MB at most.                                                                |
| `change_note` | string                     | no       | What's new in this version (required for package and pdf). Name any UR- request.                     |

### `upload_asset_chunk` (write)

Admin: send one piece of an upload (base64, 2 MB of file at most), in any order. Sending a piece again replaces it.

| Input         | Type         | Required | Description                               |
| ------------- | ------------ | -------- | ----------------------------------------- |
| `upload_id`   | string       | yes      | The upload's id.                          |
| `index`       | whole number | yes      | The piece's number, from 0. Any order.    |
| `data_base64` | string       | yes      | The piece, base64 (2 MB of file at most). |

### `finish_asset_upload` (write)

Admin: finish an upload. The file is checked (zip contents, manifest rules: screens exist, chapters exist, hotspots inside the canvas, unique ids, asset_id matches) and saved as the next version with its change note; a draft becomes ready. If refused, errors lists every problem and nothing is saved.

| Input         | Type   | Required | Description                       |
| ------------- | ------ | -------- | --------------------------------- |
| `upload_id`   | string | yes      | The upload's id.                  |
| `change_note` | string | no       | Replaces the note given at start. |

### `get_content_settings` (read)

Settings → Content: privacy policy and booking links, the end screen's tool, feature and other-tool lists, the default form and mode.

No inputs.

### `update_content_settings` (write)

Admin: change Settings → Content. Send only the fields to change; expected_updated_at refuses the write if they changed since (conflict: true).

| Input                 | Type                                   | Required | Description                                                                                     |
| --------------------- | -------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `privacy_policy_url`  | string or null                         | no       |                                                                                                 |
| `booking_url`         | string or null                         | no       |                                                                                                 |
| `tool_options`        | list of string (max 30)                | no       | End screen Q2 list.                                                                             |
| `feature_options`     | list of string (max 30)                | no       | End screen Q3 list.                                                                             |
| `other_tool_options`  | list of string (max 30)                | no       | No longer shown: end screen Q4 is free text since v2.22.2. Kept for old data.                   |
| `default_form_config` | object {name, email, company, mobile?} | no       | Each form field off, optional or required.                                                      |
| `default_mode`        | `guided` / `autoplay`                  | no       |                                                                                                 |
| `expected_updated_at` | string (date-time)                     | no       | The updated_at you last read; if the settings changed since, nothing is saved (conflict: true). |

### Share link tools (v2.22.0 and v2.23.0, F32)

Same server functions as the Share panel, the asset page and Demo leads. Details: [F32](F32-content-library.md).

### `create_share_links` (write)

Share Content Library assets: one tracked link per asset per target. Give exactly one of person_ids (each person's company is filled in), company_id, or public: true. Optional mode, form_config, expires_on, pin_version, note. Logs a Content shared entry on each person (company and public links log none). mark_plan_step_done completes each person's current plan step: only when the rep asks. Returns url and preview_url (a preview never counts as a view).

| Input                 | Type                                          | Required | Description                                                        |
| --------------------- | --------------------------------------------- | -------- | ------------------------------------------------------------------ |
| `asset_ids`           | list of string (max 20)                       | yes      | The assets to share (Ready ones only).                             |
| `person_ids`          | list of string (max 50)                       | no       | One link per person per asset; each person's company is filled in. |
| `company_id`          | string                                        | no       | A link for a company (no person).                                  |
| `public`              | boolean                                       | no       | A link for anyone.                                                 |
| `mode`                | `guided` / `autoplay` or null                 | no       | Tutorials and demos; empty = default.                              |
| `form_config`         | object {name, email, company, mobile} or null | no       | Empty = the asset's default.                                       |
| `expires_on`          | string or null                                | no       | Last day the links work (India time), YYYY-MM-DD.                  |
| `pin_version`         | boolean                                       | no       | Keep showing today's version (default: newest).                    |
| `note`                | string or null                                | no       | Internal note; never shown to the viewer.                          |
| `mark_plan_step_done` | boolean                                       | no       | Complete each person's current plan step (only when the rep asks). |

### `list_share_links` (read)

Share links by asset_id, person_id, company_id or since a time, newest first, with opens, viewers, furthest step, completed, active time and last opened (visits by reps and previews never count).

| Input        | Type               | Required | Description                                                 |
| ------------ | ------------------ | -------- | ----------------------------------------------------------- |
| `asset_id`   | string             | no       | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002. |
| `person_id`  | string             | no       |                                                             |
| `company_id` | string             | no       |                                                             |
| `since`      | string (date-time) | no       | Links made since this time.                                 |
| `limit`      | integer 1–200      | no       |                                                             |

### `deactivate_share_link` (write)

Switch off a share link (by link_id or token): it then shows “This link is no longer active.” Its maker or an Admin.

| Input  | Type   | Required | Description                              |
| ------ | ------ | -------- | ---------------------------------------- |
| `link` | string | yes      | The link's id or its 10-character token. |

### `get_link_stats` (read)

One share link (by link_id or token) in full: opens, viewers, identified (who they turned out to be), furthest step, completed, latest rating and next step, and every end-screen answer with the mobile.

| Input  | Type   | Required | Description                              |
| ------ | ------ | -------- | ---------------------------------------- |
| `link` | string | yes      | The link's id or its 10-character token. |

### `list_content_activity` (read)

What viewers did with share links since a time, oldest first: first open, completed, form, end-screen answer, deck download, new Demo lead (once each; no per-step entries). Optionally for a person_id or a company_id.

| Input        | Type               | Required | Description                       |
| ------------ | ------------------ | -------- | --------------------------------- |
| `since`      | string (date-time) | yes      | What viewers did since this time. |
| `person_id`  | string             | no       |                                   |
| `company_id` | string             | no       | Its links and its people's.       |
| `limit`      | integer 1–500      | no       |                                   |

### `list_end_responses` (read)

End-screen answers, newest first, by asset_id, person_id or since a time: rating, main tool, features, anything else, next step, with the viewer's email and mobile from the form.

| Input       | Type               | Required | Description                                                 |
| ----------- | ------------------ | -------- | ----------------------------------------------------------- |
| `asset_id`  | string             | no       | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002. |
| `person_id` | string             | no       |                                                             |
| `since`     | string (date-time) | no       |                                                             |
| `limit`     | integer 1–500      | no       |                                                             |

### `list_demo_leads` (read)

Demo leads: people who filled in a share link's form with an email that matched no one. Default status new. possible_duplicate = same name as a person, other email (never merged by itself). mobile is E.164 when the form asked for it; never used to match anyone.

| Input    | Type                                                | Required | Description  |
| -------- | --------------------------------------------------- | -------- | ------------ |
| `status` | `new` / `promoted` / `linked` / `dismissed` / `all` | no       | Default new. |
| `limit`  | integer 1–200                                       | no       |              |

### `promote_demo_lead` (write)

Make a Demo lead a person (owned by the rep, source Demo form) at the company named: an existing company by that name is used, otherwise it's created. The form's mobile becomes the person's phone. Ask the rep before using a suggested company.

| Input       | Type   | Required | Description                                  |
| ----------- | ------ | -------- | -------------------------------------------- |
| `lead_id`   | string | yes      |                                              |
| `company`   | string | yes      | The company: an existing name, or a new one. |
| `full_name` | string | no       |                                              |

### `link_demo_lead` (write)

Link a Demo lead to a person already in Sales Hub (their visits then count for them). The form's mobile fills the person's phone only if it is empty.

| Input       | Type   | Required | Description |
| ----------- | ------ | -------- | ----------- |
| `lead_id`   | string | yes      |             |
| `person_id` | string | yes      |             |

### `dismiss_demo_lead` (write)

Dismiss a Demo lead (spam, a test, not a prospect).

| Input     | Type   | Required | Description |
| --------- | ------ | -------- | ----------- |
| `lead_id` | string | yes      |             |

### Update requests, YouTube and sync tools (v2.24.0, F32)

Same server functions as the asset page's Update requests tab and the YouTube tab. Details: [F32](F32-content-library.md), D-076.

### `create_update_request` (write)

Raise an update request (UR-001) on an asset: what needs updating, optionally up to 3 screenshots (base64 PNG/JPG/WebP, 2 MB each). The Admins get a bell alert; the asset shows Update requested.

| Input         | Type                                            | Required | Description                                                 |
| ------------- | ----------------------------------------------- | -------- | ----------------------------------------------------------- |
| `asset_id`    | string                                          | yes      | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002. |
| `notes`       | string                                          | yes      | What changed / what needs updating.                         |
| `screenshots` | list of object {file_name, data_base64} (max 3) | no       | Optional: up to 3 images, 4 MB together.                    |

### `list_update_requests` (read)

Update requests, newest first: by asset_id, status (default open_any = open and in progress) or changed since a time. Each has what needs updating, screenshots (names and links), who asked, status and the version that answered it.

| Input      | Type                                                               | Required | Description                                                   |
| ---------- | ------------------------------------------------------------------ | -------- | ------------------------------------------------------------- |
| `asset_id` | string                                                             | no       | The asset's permanent ID, e.g. DEMO-001, TUT-003, DECK-002.   |
| `status`   | `open` / `in_progress` / `done` / `dismissed` / `open_any` / `all` | no       | open_any (default: open and in_progress), one status, or all. |
| `since`    | string (date-time)                                                 | no       | Changed since this time.                                      |
| `limit`    | integer 1–200                                                      | no       |                                                               |

### `resolve_update_request` (write)

Admin: answer an update request. status done (default) links the version that answers it (default: the asset's current version; upload it first with a change_note naming the UR- ID); in_progress, dismissed, or open to reopen. Optional note goes to who asked. expected_updated_at refuses the write if it changed (conflict: true with the current record).

| Input                 | Type                                          | Required | Description                                                                                                                        |
| --------------------- | --------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `request_id`          | string                                        | yes      | UR-001.                                                                                                                            |
| `status`              | `open` / `in_progress` / `done` / `dismissed` | no       | done (default), in_progress, dismissed, or open (reopen).                                                                          |
| `version`             | integer 1–9007199254740991                    | no       | Done: the version that answers it (default: the asset's current version).                                                          |
| `note`                | string or null                                | no       | Shown to the person who asked.                                                                                                     |
| `expected_updated_at` | string (date-time)                            | no       | The updated_at you last read. If the record changed since, nothing is saved and conflict: true comes back with the current record. |

### `upsert_youtube_playlist` (write)

Admin: create or update a YouTube playlist by playlist_id (PL-001; a new ID from youtube.md is used as given, never reused; leave out for the next free one). position = its place among playlists. Send expected_updated_at to refuse the write if it changed since (conflict: true with the current record).

| Input                 | Type                       | Required | Description                                                                                                                                       |
| --------------------- | -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playlist_id`         | string                     | no       | Existing ID → that playlist is updated. New ID (from youtube.md, PL- and 3+ digits) → created with it. Leave out → created with the next free ID. |
| `title`               | string                     | no       | Required when creating.                                                                                                                           |
| `url`                 | string or null             | no       | youtube.com/playlist?list=…                                                                                                                       |
| `description`         | string or null             | no       |                                                                                                                                                   |
| `status`              | `planned` / `live`         | no       | planned (default) or live.                                                                                                                        |
| `position`            | integer 1–9007199254740991 | no       | Its place among playlists, from 1.                                                                                                                |
| `expected_updated_at` | string (date-time)         | no       | The updated_at you last read. If the record changed since, nothing is saved and conflict: true comes back with the current record.                |

### `upsert_youtube_video` (write)

Admin: create or update a YouTube video by video_id (VID-001; a new ID from youtube.md is used as given, never reused). youtube_id is read from url. source_asset_id = the tutorial it was made from. Send expected_updated_at to refuse the write if it changed since (conflict: true with the current record).

| Input                 | Type                                                           | Required | Description                                                                                                                                     |
| --------------------- | -------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `video_id`            | string                                                         | no       | Existing ID → that video is updated. New ID (from youtube.md, VID- and 3+ digits) → created with it. Leave out → created with the next free ID. |
| `title`               | string                                                         | no       | Required when creating.                                                                                                                         |
| `url`                 | string or null                                                 | no       | The YouTube video link; youtube_id is read from it.                                                                                             |
| `status`              | `planned` / `scripted` / `recorded` / `uploaded` / `published` | no       | planned (default), scripted, recorded, uploaded, published.                                                                                     |
| `publish_date`        | string or null                                                 | no       | YYYY-MM-DD.                                                                                                                                     |
| `duration_seconds`    | integer 1–86400 or null                                        | no       |                                                                                                                                                 |
| `source_asset_id`     | string or null                                                 | no       | The asset it was made from, e.g. TUT-003.                                                                                                       |
| `description`         | string or null                                                 | no       |                                                                                                                                                 |
| `notes`               | string or null                                                 | no       |                                                                                                                                                 |
| `expected_updated_at` | string (date-time)                                             | no       | The updated_at you last read. If the record changed since, nothing is saved and conflict: true comes back with the current record.              |

### `set_playlist_items` (write)

Admin: a playlist's videos, first to last (replaces its list; a video may be in several playlists). expected_updated_at refuses the write if the playlist changed since.

| Input                 | Type                     | Required | Description                                                                                                                        |
| --------------------- | ------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `playlist_id`         | string                   | yes      |                                                                                                                                    |
| `video_ids`           | list of string (max 500) | yes      | Every video in the playlist, first to last (replaces the list).                                                                    |
| `expected_updated_at` | string (date-time)       | no       | The updated_at you last read. If the record changed since, nothing is saved and conflict: true comes back with the current record. |

### `list_youtube` (read)

The YouTube register: playlists in order (with their video_ids in order) and videos (status, publish date, duration, source asset, playlists, link), each with updated_at and updated_by.

| Input    | Type                                                           | Required | Description                                  |
| -------- | -------------------------------------------------------------- | -------- | -------------------------------------------- |
| `status` | `planned` / `scripted` / `recorded` / `uploaded` / `published` | no       | Only videos with this status.                |
| `query`  | string                                                         | no       | Words in a video's ID, title or description. |

### `delete_youtube_item` (write)

Admin: delete a playlist (its videos stay) or a video (taken out of every playlist). The ID is never reused. Only when the rep asks.

| Input | Type   | Required | Description                                |
| ----- | ------ | -------- | ------------------------------------------ |
| `id`  | string | yes      | PL-001 or VID-001. The ID is never reused. |

### `list_content_changes` (read)

Two-way sync with demos.md / decks.md / youtube.md: Content Library assets, versions, playlists (with their order), videos, update requests, settings and deleted YouTube entries changed since a time, each with updated_at and updated_by. Call again with next_since while more is true. Then push your changes with expected_updated_at.

| Input   | Type               | Required | Description                                     |
| ------- | ------------------ | -------- | ----------------------------------------------- |
| `since` | string (date-time) | yes      | Return what changed after this time (ISO 8601). |
| `limit` | integer 1–200      | no       | Per kind of record (default 100).               |

## Screens

- `/oauth/consent`: "Allow Claude to read and update your Sales Hub data", Allow / Deny.
- **Settings → Connected apps** (`/settings/connected-apps`).
- Person page: **Research** card and **Current tool** (when set).
- Audit Log and every record's change history: Claude's changes show as **"Name via Claude"**
  (for example "Asha Rep via Claude"); the row stores `source = mcp` and the client's name.

## Tests

- Vitest (`src/server/mcp/*.test.ts`): every tool's happy path, permission denied, cadence and
  DNC refusals (and override), duplicate `client_ref`, invalid input; the rate limit; audit rows
  carry the source; registration refuses other return addresses; `/api/auth` refuses everything
  but the OAuth endpoints; `/api/mcp` without a token = 401 with `resource_metadata`.
- Browser (`e2e/v218-mcp.spec.ts`, the release exit check, on the built app): Claude's 401 and
  discovery, registration, authorize → login ("Log in to connect Claude") → consent → Allow →
  the code back at Claude's address → tokens → the 17 tools listed → create_person,
  log_activity, search_people, get_person, list_changes → the person page shows the message,
  the current tool and "via Claude" → Connected apps → Revoke → the next call gets 401. This
  replaces a manual MCP Inspector run: it drives the same HTTP calls Claude makes.

- v2.19.0 (D-068): `src/server/mcp/pipeline.test.ts` (13 tests): a request logged through Claude
  is step 1 and nothing is late on the following days; `as_plan_step: false`; complete_plan_step
  links a request already logged, waits for acceptance until the follow-up date, then a check-in
  late only from that date; the cadence refusal and override on a message step; waiting and
  skipped; a stale `expected_step`, other reps, past dates, no plan; audit as Claude; Nurture
  (plan paused, touches refused, hidden until the date, then the Nurture check-in); set_plan_step;
  update_plan (new version, people moved, permission); list_drafts / delete_draft; and
  set_outreach_target (own, Admin, refused, checks). Browser: `e2e/v219-pipeline.spec.ts`.

## Known difference from the app

- The Outreach Desk's **Mark as sent** button in the app does not check the cadence rules (it
  never did). `mark_draft_sent` does check them (refused unless `override: true`), as the brief
  asked. The app button was left as it is.

## Change history

| Date       | Version | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-03 | 2.18.0  | Feature doc written (D-067).                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-12-03 | 2.18.0  | Built: OAuth, 17 tools, Connected apps, Research panel; tool reference filled in.                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-12-04 | 2.19.0  | Pipeline tools built and tested (D-068): complete_plan_step, nurture_until, set_plan_step, update_plan, list_drafts, delete_draft, set_outreach_target; log_activity does the plan step.                                                                                                                                                                                                                                                                                    |
| 2026-12-08 | 2.20.0  | 10 Content Library tools (F32, D-069): get_library_summary, list_assets, get_asset, upsert_asset, retire_asset, start/upload_chunk/finish asset upload, get/update_content_settings.                                                                                                                                                                                                                                                                                        |
| 2026-12-08 | 2.20.1  | The server reports the app's real version (it said 2.18.0 on Netlify, where npm_package_version isn't set), so Claude sees the update. If Claude still shows 23 tools: Customize → Connectors → Sales Hub → Disconnect, then Connect. Browser test checks the version and the content tool names.                                                                                                                                                                           |
| 2026-12-11 | 2.23.0  | 3 insight tools (F32 phase 4, D-075): get_link_stats, list_content_activity, list_end_responses (with the mobile); get_today adds content_follow_ups, get_person adds content_shared, list_changes adds share_links and content_activity. The tool reference now also lists the 7 share link and Demo lead tools of v2.22.0. 43 tools.                                                                                                                                      |
| 2026-12-12 | 2.24.0  | 9 tools (F32 phase 5, D-076): create_update_request, list_update_requests, resolve_update_request, upsert_youtube_playlist, upsert_youtube_video, set_playlist_items, list_youtube, delete_youtube_item, list_content_changes (52 in all). get_asset fills open_update_requests; finish_asset_upload returns update_requests_named; get_library_summary counts YouTube; update_content_settings takes expected_updated_at. Disconnect and Connect Claude again to see them. |
