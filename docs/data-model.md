# Data model

SQLite, defined in TypeScript with Drizzle ORM (`src/lib/db/schema/`). Locally it is the
file `data/app.db`; in production it is Turso. Migrations live in `drizzle/`.

This document must match the code. Update it in the same step as any schema change.

## Conventions

- Table and column names are snake_case.
- `id` is a text UUID, except the two single-row settings tables (`id` = 1).
- Every Lumor table has `id`, `created_at`, `created_by` (→ user.id) and `updated_at`.
  These are not repeated in the tables below. Better Auth's own `session`, `account` and
  `verification` tables follow Better Auth's layout (no `created_by`).
- `created_at` and `updated_at` are filled in automatically, by the app and by the database.
- Date-times are stored as integers: UTC milliseconds. They are shown in IST (Asia/Kolkata).
- Plain dates (no time) are `YYYY-MM-DD` text, meaning an IST calendar date.
- Lists and multi-selects are JSON text arrays. Their allowed values are checked with Zod.
  Persona function and seniority accept team-added options besides the built-in lists (D-018).
- Yes/no fields are integers 0 or 1.
- Fixed lists of allowed values (enums) are enforced with CHECK constraints.
- Foreign keys use ON DELETE RESTRICT. The database refuses to delete a row that others
  still point to, which is how "archive, don't delete" is enforced.
- Foreign keys are enforced on every connection, including inside transactions. libSQL turns
  this on by default, and a test fails if that ever changes.
- Schema code: `src/lib/db/schema/` (one file per table group). Allowed values:
  `src/lib/db/enums.ts`. Migrations: `drizzle/` (generated with `npm run db:generate`;
  the triggers are in the hand-written `0001_lock_audit_log_and_users.sql`).
  Apply them with `npm run db:migrate`.

## Enumerations

| Name               | Values                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role               | Admin, User                                                                                                                                                                                                                                                                                                                                                                                                       |
| Library type       | Official, Personal                                                                                                                                                                                                                                                                                                                                                                                                |
| Library status     | Active, Archived                                                                                                                                                                                                                                                                                                                                                                                                  |
| Proposal status    | None, Proposed, Approved, Rejected                                                                                                                                                                                                                                                                                                                                                                                |
| Seniority          | Entry Level, Senior, Entry Level Manager, Experienced Manager, Director, Vice President, CXO, Owner / Partner                                                                                                                                                                                                                                                                                                     |
| Level              | Leader, Practitioner (templates also allow Any)                                                                                                                                                                                                                                                                                                                                                                   |
| Company status     | Target, Engaged, Customer, Lost                                                                                                                                                                                                                                                                                                                                                                                   |
| Stage              | v2 (D-029): Prospect, Contacted, Connected, Replied, Meeting scheduled, Meeting done, Proposal sent, Trial, Paid, Active customer, Lost                                                                                                                                                                                                                                                                           |
| Lost reason        | No budget, Using competitor, Not a priority, No response, Wrong person, Other                                                                                                                                                                                                                                                                                                                                     |
| Activity type      | Profile viewed, Post engaged, Request sent, Request accepted, Request withdrawn, Message sent, Reply received, InMail sent, Meeting booked, Meeting held, Meeting note, Stage change, Deal update, Call, Task done, Plan change, and from 2.22.0 Content shared, Content opened, Content completed, Content form, Content response, Content downloaded (F32; never count as outreach and never clear a follow-up) |
| Thread channel     | LinkedIn, InMail, Email, WhatsApp, Call, In person (where a conversation message happened, F18)                                                                                                                                                                                                                                                                                                                   |
| Report frequency   | Daily, Weekly, Monthly, Quarterly, Half-yearly, Yearly                                                                                                                                                                                                                                                                                                                                                            |
| Report scope       | team, person, each-rep (each-rep only on schedules)                                                                                                                                                                                                                                                                                                                                                               |
| Report recipients  | admins, emails, each-rep                                                                                                                                                                                                                                                                                                                                                                                          |
| Direction          | out, in                                                                                                                                                                                                                                                                                                                                                                                                           |
| Channel            | LinkedIn, InMail, Email, Call, WhatsApp, In person (In person is for meetings only)                                                                                                                                                                                                                                                                                                                               |
| Call outcome       | Connected, No answer, Call back later, Wrong number, Not interested                                                                                                                                                                                                                                                                                                                                               |
| Plan type          | Outreach, Meeting follow-up, Trial, Onboarding                                                                                                                                                                                                                                                                                                                                                                    |
| Step channel       | LinkedIn connection request, LinkedIn message, InMail, Email, Call, WhatsApp, Manual task                                                                                                                                                                                                                                                                                                                         |
| Channel condition  | always, phone (a phone is known), email (an email is known)                                                                                                                                                                                                                                                                                                                                                       |
| Enrolment status   | Active, Paused, Completed, Stopped                                                                                                                                                                                                                                                                                                                                                                                |
| Reply type         | Interested, Asking for details, Not now, Objection, Using a competitor, Not interested                                                                                                                                                                                                                                                                                                                            |
| Template purpose   | Message 1, Follow-up 1, Follow-up 2, Break-up, Reply – interested, Reply – details, Reply – not now, Reply – competitor, Post-demo recap, InMail                                                                                                                                                                                                                                                                  |
| Template version   | A, B, C                                                                                                                                                                                                                                                                                                                                                                                                           |
| Edit level         | None, Light, Heavy                                                                                                                                                                                                                                                                                                                                                                                                |
| Proposal item type | Persona, AccountFilter, Template, Plan                                                                                                                                                                                                                                                                                                                                                                            |
| Proposal decision  | Pending, Approved, Rejected                                                                                                                                                                                                                                                                                                                                                                                       |
| AI prompt          | P01 (Today planner), P02 (Reply Assistant), P03 (Summarise), P04 (Draft message)                                                                                                                                                                                                                                                                                                                                  |
| Resource category  | Sales deck, Product video, One-pager, Case study, Image, Other                                                                                                                                                                                                                                                                                                                                                    |
| Resource kind      | file, link                                                                                                                                                                                                                                                                                                                                                                                                        |
| Audit action       | Created, Updated, Deleted, Approved, Rejected, Reassigned, Role changed, Deactivated, Reactivated                                                                                                                                                                                                                                                                                                                 |

## The 12 PRD entities

### user

Better Auth's user table, with Lumor's fields added.

| Column               | Rules                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------- |
| name                 | required                                                                               |
| email                | required, unique                                                                       |
| email_verified       | 0/1 (required by Better Auth)                                                          |
| image                | optional (required by Better Auth)                                                     |
| role                 | Role, default User                                                                     |
| active               | 0/1, default 1                                                                         |
| must_change_password | 0/1, default 0. Forces a password change before any other page (D-006)                 |
| job_title            | text, optional; for sign-offs in Outreach Desk drafts, asked once in the panel (D-056) |
| created_by           | may be empty: the first Admin is created by a script                                   |

### persona

| Column           | Rules                          |
| ---------------- | ------------------------------ |
| name             | required                       |
| type             | Library type                   |
| owner_id         | → user, required               |
| functions        | JSON list                      |
| seniority        | JSON list of Seniority values  |
| job_titles       | JSON list                      |
| geography        | JSON list, default `["India"]` |
| tier             | 1, 2 or 3                      |
| who_it_covers    | text                           |
| tools_used_today | text                           |
| lead_with_angle  | text                           |
| notes            | text                           |
| status           | Library status, default Active |
| proposal_status  | Proposal status, default None  |

### account_filter

| Column            | Rules                                             |
| ----------------- | ------------------------------------------------- |
| code              | required (e.g. A1). Unique among Official filters |
| name              | required                                          |
| type              | Library type                                      |
| owner_id          | → user, required                                  |
| industries        | JSON list                                         |
| company_headcount | text (e.g. "11–500")                              |
| hq_locations      | JSON list                                         |
| key_filters       | text                                              |
| exclusions        | text                                              |
| keywords          | text                                              |
| why_it_matters    | text                                              |
| status            | Library status, default Active                    |
| proposal_status   | Proposal status, default None                     |

### company

| Column              | Rules                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| name                | required                                                                                                                     |
| website             | text                                                                                                                         |
| linkedin_url        | text                                                                                                                         |
| industry            | text                                                                                                                         |
| headcount_band      | text                                                                                                                         |
| city                | text                                                                                                                         |
| country             | text                                                                                                                         |
| account_filter_id   | → account_filter                                                                                                             |
| owner_id            | → user, required                                                                                                             |
| status              | Company status, default Target                                                                                               |
| plan_tier           | text                                                                                                                         |
| deal_value_inr      | integer, whole rupees                                                                                                        |
| customer_start_date | plain date                                                                                                                   |
| notes               | text                                                                                                                         |
| logo_path           | text, optional (F32 phase 2, D-070): the client logo's Blobs key, shown as "Lumor × logo" on its client assets' viewer pages |

Unique: the company name, ignoring case and surrounding spaces (`lower(trim(name))`, D-021).

### company_office (F28, D-054)

| Column     | Rules                                                   |
| ---------- | ------------------------------------------------------- |
| company_id | → company, required                                     |
| name       | required, e.g. "Corporate office" or "Bangalore office" |
| city       | text                                                    |
| country    | text                                                    |
| address    | text                                                    |
| is_main    | 0/1, default 0: the main (corporate) office             |
| owner_id   | → user, required: who added it, unless changed          |

Unique: the office name within a company, ignoring case and spaces; at most one main office per
company (partial unique index). created_by records who added it. An office with people can't be
deleted; offices move with a company merge and go with a deleted company.

### person

| Column                  | Rules                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| full_name               | required                                                                                                                                                            |
| title                   | text                                                                                                                                                                |
| linkedin_url            | optional, must contain `linkedin.com/in/` (D-043)                                                                                                                   |
| linkedin_url_normalised | **unique** when set, set by the server (see F02)                                                                                                                    |
| sales_nav_url           | optional                                                                                                                                                            |
| company_id              | → company                                                                                                                                                           |
| office_id               | → company_office, one of the company's offices (F28)                                                                                                                |
| persona_id              | → persona                                                                                                                                                           |
| level                   | Leader or Practitioner                                                                                                                                              |
| account_filter_id       | → account_filter                                                                                                                                                    |
| market                  | text (market/country)                                                                                                                                               |
| owner_id                | → user, required                                                                                                                                                    |
| stage                   | Stage, default Prospect                                                                                                                                             |
| opener_template_id      | → template                                                                                                                                                          |
| opener_template_version | A, B or C                                                                                                                                                           |
| next_action             | text                                                                                                                                                                |
| next_action_date        | plain date                                                                                                                                                          |
| next_action_set_at      | when the next action or its date last changed (D-055); anything logged after it, on or after the date, clears the follow-up                                         |
| snoozed_until           | plain date; hidden from Today until then (F08)                                                                                                                      |
| follow_up_removed_at    | when Remove was used on Today (D-054); off the follow-up lists until new activity                                                                                   |
| lost_reason             | Lost reason. **Required when stage is Lost** (CHECK)                                                                                                                |
| converted               | 0/1, default 0                                                                                                                                                      |
| converted_date          | plain date                                                                                                                                                          |
| notes                   | text                                                                                                                                                                |
| phone                   | optional (v2)                                                                                                                                                       |
| email                   | optional (v2)                                                                                                                                                       |
| seniority               | Seniority, optional; Vice President/CXO get 45 days (D-033)                                                                                                         |
| do_not_contact          | 0/1, default 0; stops plans and blocks outreach                                                                                                                     |
| dnc_reason              | required when do_not_contact is on (form rule)                                                                                                                      |
| dnc_date                | plain date it was set                                                                                                                                               |
| nurture_until           | plain date; no touches until then (F17)                                                                                                                             |
| awaiting_reply_until    | plain date; the reply-by date the rep confirmed (F18)                                                                                                               |
| nudge_count             | nudges sent since the last reply, default 0 (F18: at most 2)                                                                                                        |
| review_note             | "From the booking page / Calendly: check details" (D-043)                                                                                                           |
| brief                   | text, optional; "Who they are" on the Outreach Desk (D-056)                                                                                                         |
| current_tool            | Current tool, optional (CHECK; F31): Unknown, Qualtrics, QuestionPro, SurveyMonkey, SurveySparrow, Google / Microsoft Forms, Typeform, Internal tool, Agency, Other |
| research                | JSON, optional (F31): `{tool, confidence, summary, pain_points[{text, source_url}], pillar, signals[{text, url}], opener, researched_at}`                           |
| external_ref            | text, **unique** when set (F31): the id from the Outreach Desk artifact, so its import can run again                                                                |
| client_ref              | text, optional (F31): the caller's retry key; **unique** per (created_by, client_ref)                                                                               |

CHECK `person_contact_check`: a LinkedIn profile **or** an email (D-043).
`sequence_step` was removed in v2 (D-032); a plan's current step replaces it.

Indexes: owner_id, stage, next_action_date, company_id, persona_id, email, updated_at (F31).

### activity

| Column              | Rules                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| person_id           | → person, required                                                                                                                              |
| company_id          | → company                                                                                                                                       |
| user_id             | → user, required                                                                                                                                |
| occurred_at         | date-time, required                                                                                                                             |
| type                | Activity type                                                                                                                                   |
| channel             | Channel, default LinkedIn                                                                                                                       |
| content             | text                                                                                                                                            |
| reply_type          | Reply type. **Only allowed when type is Reply received** (CHECK)                                                                                |
| template_id         | → template                                                                                                                                      |
| template_version    | A, B or C                                                                                                                                       |
| ai_suggestion_used  | 0/1, default 0                                                                                                                                  |
| suggestion_approach | text                                                                                                                                            |
| edit_level          | Edit level                                                                                                                                      |
| call_outcome        | Call outcome (v2)                                                                                                                               |
| plan_enrolment_id   | the plan enrolment this touch or reply belongs to (no FK)                                                                                       |
| plan_step_order     | the plan step number                                                                                                                            |
| to_stage            | for Stage change: the stage moved to (filled for v1 rows, D-029)                                                                                |
| request_note        | 0/1: a connection request sent with a note (counts as a touch)                                                                                  |
| direction           | `out` (from the rep), `in` (from the prospect) or empty (F18)                                                                                   |
| plan_due_date       | plain date the plan step was due when it was done (F19; empty before R9)                                                                        |
| desk_channel        | Outreach Desk channel (LinkedIn message, LinkedIn connection note, LinkedIn InMail, Email, WhatsApp, Call); new rows from the Desk only (D-056) |
| subject             | Email or InMail subject, from the Desk (D-056)                                                                                                  |
| from_draft_id       | the `desk_entry` draft a sent message came from (plain id, D-056)                                                                               |
| option_index        | which option of that draft (0, 1 or 2; D-056)                                                                                                   |

Indexes: (person_id, occurred_at), (user_id, occurred_at), (type, occurred_at), plan_enrolment_id.

### template

| Column          | Rules                                                   |
| --------------- | ------------------------------------------------------- |
| name            | required                                                |
| type            | Library type                                            |
| owner_id        | → user, required                                        |
| purpose         | Template purpose                                        |
| persona_id      | → persona, optional                                     |
| level           | Leader, Practitioner or Any                             |
| version         | A, B or C: the A/B test variant                         |
| body            | text with `{Name}`, `{Company}`, `{topic}` placeholders |
| revision        | integer, starts at 1, +1 each time the body is edited   |
| status          | Library status, default Active                          |
| proposal_status | Proposal status, default None                           |

### proposal

| Column        | Rules                                 |
| ------------- | ------------------------------------- |
| item_type     | Proposal item type                    |
| item_id       | id of the persona, filter or template |
| proposed_by   | → user, required                      |
| proposed_at   | date-time                             |
| decision      | Proposal decision, default Pending    |
| decided_by    | → user                                |
| decided_at    | date-time                             |
| reviewer_note | text                                  |

### product_facts (single row, id = 1)

what_lumor_does, live_features, features_not_live, pricing_guidance, positioning_rules,
calendar_link, last_edited_by (→ user), last_edited_at. Since v2.1.0 (D-037) only
`calendar_link` is used (edited on AI Resources); the other text columns are kept but no longer
read or shown. The AI's facts come from `knowledge_file`.

### playbook_settings (single row, id = 1)

| Column                          | Default                          |
| ------------------------------- | -------------------------------- |
| withdraw_after_days             | 14                               |
| daily_connection_target         | 20                               |
| daily_message_target            | 10 (PRD gives no default; D-007) |
| stale_lead_days                 | 21                               |
| msg_after_accept_min_days / max | 1 / 3 (guardrail 1)              |
| min_gap_days                    | 3 (guardrail 2)                  |
| max_follow_ups                  | 4 (guardrail 3)                  |
| weekly_touch_limit              | 2 (guardrail 4)                  |
| outreach_max_days / _senior     | 30 / 45 (guardrail 7)            |
| nurture_days                    | 60                               |
| reply_deadline_min_days / max   | 1 / 10 (F18, from R8)            |

The v1 follow-up delays (4/7/10) were removed in v2: timing is set per plan step (D-032).

### plan (F17)

name, plan_type (Plan type), persona_id (→ persona, optional), type (Official/Personal),
owner_id (→ user), status (Active/Archived), proposal_status, current_version (default 1),
skip_weekends (0/1, default 1).

### plan_step

plan_id (→ plan), version, step_order, channels (JSON ordered list of `{channel, when, label}`;
the first that applies is used, D-033; `label` names a Custom task, D-043), template_purpose
(Template purpose, optional), custom_purpose (a purpose the author typed, D-043), template_id
(→ template, optional), script (call script, task text or connection-request note), wait_days
(≥ 0: the follow-up after this step, the days until the next step is due, or until the plan
finishes after the last step; D-060. While a plan is active its next date is also the
person's next_action_date, D-061 — before 2.14.0 it was read as the days before this step). Unique (plan_id, version, step_order).

### plan_enrolment

person_id (→ person), plan_id (→ plan), version, status (Enrolment status), current_step
(1-based; more than the step count = all done), next_due_date, waiting_for_acceptance (0/1),
request_sent_date, accepted_date, ends_by, call_attempts, started_at, paused_at, ended_at,
end_reason, check_in_note (D-068: why the task waits until next_due_date, shown as a check-in that
day; cleared by the next change to the plan). **Partial unique index `plan_enrolment_one_live`: one Active or Paused row per
person** (`WHERE status IN ('Active','Paused')`).

### knowledge_file (F20)

slug (unique, e.g. `01-company-and-positioning`), title, content (Markdown), load_for (JSON list
of AI prompts that read it), place_last (0/1: read after the others so its rules win), active
(0/1), sort_order, version (starts at 1, +1 on every text change), last_edited_by (→ user),
last_edited_at. `npm run seed:knowledge` adds the starting files from `docs/ai-knowledge/`
and never changes a file that exists.

### knowledge_revision

file_id (→ knowledge_file), version, content: the text a file had before each change. Unique
(file_id, version).

### sales_resource (F20)

title, description (optional), category (Resource category), kind (Resource kind), url (links,
https only), file_name, mime_type, size_bytes (files). Check: a link has a url, a file has a
file_name. Index on category.

### sales_resource_file

resource_id (primary key, → sales_resource), data (blob, 5 MB at most: PDF, JPG, PNG, MD or
MP4). Kept apart so the list never loads file bytes. Removing a resource deletes both rows.

### audit_log (insert-only)

| Column      | Rules                                           |
| ----------- | ----------------------------------------------- |
| occurred_at | date-time, required                             |
| user_id     | → user; empty for system actions                |
| entity_type | e.g. User, Persona, Person                      |
| record_name | readable name at the time of the change         |
| record_id   | id of the changed row                           |
| action      | Audit action                                    |
| changes     | JSON `{ "field": { "before": …, "after": … } }` |
| source      | `app` (default) or `mcp` (F31; CHECK)           |
| client_name | the connected app's name when source is `mcp`   |

Indexes: occurred_at, (entity_type, record_id), user_id.

### industry (F21)

name (unique ignoring case; index on `lower(name)`). The shared list behind companies'
industry and account filters' industries. `npm run seed:industries` starts it from the values
already in use.

### ai_chat (F23)

person_id (→ person), user_id (→ user: the rep who started it; only they see it), title (the
first words of their first message). Index (person_id, user_id, updated_at). Deleted with the
person.

### ai_chat_message (F23)

chat_id (→ ai_chat), role (`rep` or `ai`), content, drafts (JSON list of {approach, text}: the
AI's ready-to-send messages), flags (JSON list), reply_by (JSON {date, reason} or empty),
created_at. Index (chat_id, created_at). At most 200 per chat.

### calendar_profile (F22)

user_id (→ user, unique), slug (unique: the rep's part of the booking link), weekly_hours (JSON:
ISO weekday "1"–"7" → list of {start, end} in IST "HH:mm", up to 12 a day), days_off (JSON list
of IST dates), notify_email (where booking emails go; empty = the login email; D-042),
email_title ("Co-founder, Lumor" after the rep's name in booking emails; D-043).
Created the first time the rep saves their hours or a meeting type.

### meeting_type (F22)

owner_id (→ user), name, slug (unique per owner), duration_min (5–240 in steps of 5; presets 15,
20, 30, 45, 60, 90, 120), description, location (meeting link, phone or address), buffer_min
(0–60), min_notice_hours (0–72), max_days_ahead (1–90), max_per_day (empty = no limit),
questions (JSON list of {label, required, type: short/paragraph/dropdown/checkboxes, options for
dropdown and checkboxes}, up to 10; old rows without a type read as short), active (0/1),
google_meet (0/1: make a Meet link per booking when Google is connected, F26), standard_fields
(JSON: `{company, phone, linkedin, mode}` each `{show, required}`; empty = the defaults; D-043),
email_name ("Lumor demo"), email_note (the paragraph in the confirmation), in_person_address,
hidden (0/1: the rep's "Scheduled meeting" event that holds meetings they schedule themselves;
never listed or bookable).

### booking (F22)

meeting_type_id (→ meeting_type), host_id (→ user), starts_at, ends_at, status (`Confirmed` or
`Cancelled`), invitee_name, invitee_email (lower case), invitee_company, invitee_phone,
invitee_linkedin, invitee_note, answers (JSON list of {question, answer}), invitee_time_zone,
manage_token_hash (unique; hash of the visitor's private code), person_id (→ person; emptied if
the person is deleted), cancelled_at, cancelled_by (`invitee` or `host`), cancel_reason,
rescheduled_from_id (the first booking in a reschedule chain, so calendar invites update one
event), google_event_id and meet_link (the host's Google Calendar event and its Meet link, F26;
carried across reschedules), meet_open (the Meet is open to anyone with the link: 1 confirmed
open, 0 couldn't be opened, empty when not tried; D-053, carried across reschedules), mode (`online` or `in_person`, D-043), manage_token_enc (the private
code encrypted for reminder links, from 2.7.0), reminder_24_at and reminder_1_at (when each
reminder was sent), and for meetings a rep scheduled: title, to_emails, cc_emails (JSON lists),
message and location. invitee_note is only filled by v2.5.0 bookings (the note field was
removed in v2.6.0). A partial unique index stops two confirmed bookings at the same start for one rep.
Indexes (host_id, starts_at), person_id, (invitee_email, created_at).

### booking_participant (D-042)

booking_id (→ booking: the first booking of a reschedule chain, so teammates stay when it
moves), user_id (→ user). Unique (booking_id, user_id). Teammates on a meeting; their meetings
block their own booking slots.

### notification (F25)

user_id (→ user: only they see it), kind (`booked`, `cancelled`, `rescheduled`, `added`,
`removed`, `google`, and from 2.7.0 `report` and `calendly`; from 2.8.0 `added`/`removed` also mean "you now own" / "you no longer own" an office, person or company, D-054; from 2.22.0 `content`, F32), title, body, link (an app path), booking_id (→ booking), read_at (empty =
unread). created_by = who caused it (empty for a visitor). Indexes (user_id, created_at) and
unread per user.

### google_connection (F26)

user_id (→ user, unique), google_email, refresh_token_enc (AES-256-GCM, key derived from
BETTER_AUTH_SECRET; never shown, never audited), scope, last_error (e.g. access removed).

### report_schedule (F19)

name (unique), frequency (Report frequency), time_of_day (`HH:mm` IST, on the hour or half
hour), day (weekly: 1 Monday … 7 Sunday; monthly and longer: 1–28; empty for daily), scope
(Report scope), person_user_id (→ user, for scope `person`), recipients (Report recipients),
emails (JSON list, for recipients `emails`), active (0/1), next_run_at, last_run_at. Index
(active, next_run_at). `npm run seed:reports` adds the three PRD defaults once.

### report_run (F19)

scope (`team` or `person`), person_user_id (→ user), from_date and to_date (plain IST dates,
both included), title, data (JSON snapshot of every number, so a saved report never changes),
ai_summary (P06), generated_by (→ user; empty when a schedule made it), schedule_id (→
report_schedule), emailed_to (JSON list), shared_with (JSON list of user ids it was sent to; they
can open it, D-043), hidden_sections (JSON list of sections left out of the downloads, default
`[]`, D-057) and edits (JSON map of numbers edited on this report only, default `{}`, D-057; the
data snapshot itself is never changed). From v2.11.0 the data includes `details` (What happened:
companies and people added, and every contact, reply and meeting, up to 500 of each); from
v2.12.0 (version 4, D-058) `events` instead (Events of the day: counts, then company by company
with New flags, each person's facts and their P12 summary) and `pipeline.*.followUps`; from
v2.15.0 (version 5, D-063) everything by the date registered, `pipeline.*.demosScheduled`, each
event person's `demoScheduled`, and no `events.counts`. Indexes on created_at and person_user_id.

### calendly_booking (F27)

invitee_uri (unique: each Calendly invitee is handled once), event_uri, event_name, starts_at,
ends_at, join_url, invitee_name, invitee_email, answers (JSON list of {question, answer}), status
(`Booked`, `Cancelled`, `Moved`), cancel_reason, person_id (→ person), replaces_uri (the Calendly
invitee a reschedule replaced).

### app_release

| Column       | Rules            |
| ------------ | ---------------- |
| version      | required, unique |
| release_date | plain date       |
| summary      | text             |
| changes      | JSON list        |

### linkedin_email (D-066)

A LinkedIn email read from a rep's Gmail ("… accepted your invitation", a new message), kept so
each email is read once and the rep sees what was logged. Unique on (`user_id`, `gmail_id`).

| Column      | Rules                                                                     |
| ----------- | ------------------------------------------------------------------------- |
| user_id     | → user, required (whose Gmail)                                            |
| gmail_id    | Gmail's id for the email, required                                        |
| kind        | `Accepted`, `Message` or `Other` (CHECK)                                  |
| from_name   | the person's name as LinkedIn wrote it                                    |
| subject     | the email's subject, required                                             |
| received_at | when Gmail received it (UTC), required                                    |
| person_id   | → person, the person it was matched to (emptied if the person is deleted) |
| activity_id | the activity logged from it (plain id)                                    |
| result      | `Logged`, `Already logged`, `Not matched` or `Skipped` (CHECK)            |

### desk_entry (D-056)

The Outreach Desk's instructions to the AI and its drafts. They never count in the funnel;
messages, replies and notes stay `activity` rows.

| Column            | Rules                                                              |
| ----------------- | ------------------------------------------------------------------ |
| person_id         | → person, required                                                 |
| user_id           | → user, required (who asked)                                       |
| kind              | `ask` or `draft` (CHECK)                                           |
| channel           | one of the six desk channels (CHECK)                               |
| task              | `first`, `reply`, `next` or `ask` (drafts; CHECK)                  |
| content           | the instruction (asks)                                             |
| options           | JSON `[{label, subject, text}]`, 2–3 options (drafts)              |
| tip               | the AI's tip; for replies it starts with the reply type            |
| warning           | the output checker's problem, when it still failed after one retry |
| template_id       | → template; the style reference credited on Mark as sent           |
| reply_activity_id | the reply a reply-draft answers (plain id)                         |

Index: (person_id, created_at).

### client_ref on other tables (F31, D-067)

`activity`, `desk_entry`, `company` and `plan` (like `person`) have an optional `client_ref`:
the retry key an MCP caller sends. Unique per (created_by or user_id, client_ref), so a repeated
call returns the record already made. `activity`, `desk_entry` and `company` also get an
`updated_at` index, for `list_changes`.

### outreach_target (D-068)

A rep's new-outreach target for one day, set through Claude (`set_outreach_target`). My tasks
uses it instead of Playbook Settings' daily target for that day.

| Column            | Rules                                            |
| ----------------- | ------------------------------------------------ |
| user_id           | → user, required (the rep)                       |
| day               | plain IST date, required                         |
| target            | 0–500 (CHECK)                                    |
| persona_id        | → persona, optional (set null if it's deleted)   |
| account_filter_id | → account_filter, optional (set null if deleted) |

Unique (user_id, day).

### Content Library tables (F32, D-069)

Tutorials, demos and decks with permanent IDs. Files live in Netlify Blobs (store `content`;
on a computer `data/blobs/`), never in the database; these tables hold what they are and where.

**content_asset** (one library item)

| Column              | Rules                                                                          |
| ------------------- | ------------------------------------------------------------------------------ |
| code                | permanent ID, unique: `TUT-001`, `DEMO-001`, `DECK-001` (never reused)         |
| type                | tutorial, demo, deck (CHECK); never changes                                    |
| scope               | standard, client (CHECK); client needs company_id (CHECK)                      |
| company_id          | → company, for client scope                                                    |
| base_asset_id       | → content_asset, the standard asset a client one is based on (same type)       |
| title, description  | title required (2–120)                                                         |
| status              | draft, ready, retired (CHECK); the first upload makes a draft ready            |
| tags                | JSON list, lowercase                                                           |
| current_version     | the latest version number; empty until the first upload                        |
| default_mode        | guided, autoplay or empty = Settings default (tutorials and demos)             |
| default_form_config | JSON {name, email, company: off/optional/required} or empty = Settings default |
| estimated_minutes   | 1–120; empty takes the manifest's on upload                                    |
| notes               | internal                                                                       |
| deck_download       | pdf, pptx (CHECK; decks)                                                       |
| updated_by          | → user, who last changed it                                                    |
| updated_via         | app, mcp (CHECK): "Name via Claude" when mcp                                   |

**content_asset_version** (one upload): asset_id → content_asset, version (unique per asset),
change_note (required), manifest (JSON, tutorials/demos), step_count, files (JSON list of paths in
the package), thumbnail_path, package_path, pdf_path, pptx_path (storage keys under
`content/{code}/v{n}/`), page_count, size_bytes, warnings (JSON list).

**content_counter**: prefix (TUT, DEMO, DECK) → last number handed out, so IDs never repeat.

**content_upload** (a file arriving in pieces of at most 2 MB): asset_id, kind (package, pdf,
pptx; CHECK), file_name, total_bytes, chunk_count, received (JSON list of piece numbers),
change_note, status (open, finished, failed; CHECK), expires_at (24 hours). The pieces are kept in
Blobs under `uploads/{id}/` until finish.

**content_settings** (one row, id = 1; CHECK): privacy_policy_url, booking_url, tool_options,
feature_options, other_tool_options (JSON lists for the end screen's Q2, Q3, Q4),
default_form_config (JSON), default_mode, updated_by, updated_via.

From 2.22.0 (migration 0029, D-072), sharing and tracking:

**content_share_link**: token (10 letters and digits, unique), asset_id, person_id, company_id,
is_public (a link for no one in particular), pinned_version (empty = always the current one), mode,
form_config (JSON `{name, email, company, mobile}`, each off/optional/required; a setting
saved before 2.22.2 has no mobile and reads it as optional, or off when the other three are off;
empty = the asset's default), expires_at, is_active, deactivated_at, note
(internal), created_via (app or Claude), base columns. CHECK: a person, a company or public.

**content_viewer**: one browser (id kept in the browser), first/last seen, the person it was
matched to (by email).

**content_view_session**: link_id, viewer_id, version, started_at, last_event_at (a new session
after 30 minutes), opened, active_seconds, max_step, step_count, completed, mode, device,
user_agent, referrer, is_internal (Sales Hub sign-in or preview: stored, never counted),
person_id.

**content_view_event**: session_id, type (open, start, step_view, … download), step, data (JSON),
at.

**content_form_submission**: link_id, session_id, name, email, company, mobile (E.164, e.g.
+919876543210; from 2.22.2, D-074; never used to match), person_id (matched by exact email),
lead_id.

**content_end_response**: the five end-screen answers of a session. Question 4 is free text
from 2.22.2 (`other_tools_text`); `other_tools` (a list) holds answers from before.

**content_demo_lead**: someone who filled in a form with an email that isn't a person yet: name,
email, company, mobile (E.164; copied to the person's phone on Promote, and on Link only when
it is empty), link_id, submission_id, status (new, promoted, linked, dismissed), person_id,
possible_duplicate_id (a person with the same name; never merged), resolved_by, resolved_at.

**content_event_rate**: key + window_start → count (rate limit for the tracking endpoint).

**content_milestone** (v2.23.0, D-075): what a viewer did, once: link_id, rule (`first_open`,
`completed`, `form`, `response`, `download`, `lead`), subject (the person id, else `v:` + viewer
id; the answer or lead id for `response` and `lead`), person_id, session_id, activity_id (plain
id: the timeline entry it wrote, if any), at. Unique (link_id, rule, subject): the one place that
decides a timeline entry and a bell alert, so neither repeats. Timeline entries it writes are
events (no direction), never replies.

**content_suggestion_done** (v2.23.0, D-075): user_id, key (`rule:link_id`), at; primary key
(user_id, key). Done on a My tasks content follow-up, per rep. The follow-ups themselves are
never stored: they are worked out from the visits each time.

**content_update_request** (v2.24.0, D-076): code (`UR-001`, unique, never reused), asset_id,
notes, attachments (JSON list of `{path, name, size, type}`: up to 3 PNG/JPG/WebP screenshots
in Blobs under `content/requests/{id}/`), status (`open` · `in_progress` · `done` ·
`dismissed`), resolved_version (Done), resolution_note, resolved_by, resolved_at, plus
created/updated by and `updated_via`. Anyone raises one; Admins move it.

**yt_playlist** (v2.24.0, D-076): code (`PL-001`), title, url, description, status (`planned` ·
`live`), sort_order, plus created/updated by and `updated_via`.

**yt_video** (v2.24.0, D-076): code (`VID-001`), title, url, youtube_id (read from the url),
status (`planned` · `scripted` · `recorded` · `uploaded` · `published`), publish_date
(YYYY-MM-DD), duration_seconds, source_asset_id (an asset), description, notes, plus
created/updated by and `updated_via`.

**yt_playlist_item** (v2.24.0): playlist_id, video_id, position; primary key (playlist_id,
video_id). A video may be in several playlists. Playlists and videos can be deleted (assets
can't); their IDs never come back (the counter in `content_counter`, prefixes PL, VID, UR, only
goes up, and a deleted ID is found in the audit log).

Deleting a person who has content history (v2.23.0): their share links are switched off and
kept (no person; company or public as before), and their viewers, visits, form entries,
milestones and Demo leads keep their rows with the person emptied. Audited on the person
(`linksSwitchedOff`).

### OAuth tables (F31, D-067)

Better Auth's MCP plugin (Sales Hub as the OAuth 2.1 server for Claude): `oauth_client`
(registered apps: name, redirect URIs, public), `oauth_access_token`, `oauth_refresh_token`
(rotating), `oauth_consent` (who allowed which app), `oauth_resource`, `oauth_client_resource`,
`oauth_client_assertion`, `jwks` (signing keys). Lists and JSON are stored as text. Revoking an
app in Settings → Connected apps deletes that user's consent and tokens for it.

`mcp_rate` (user_id, window_start, count): calls per user per minute, for the 60-a-minute limit
(serverless functions share no memory, so it lives in the database). Not audited.

## Support tables (not business entities)

| Table             | Why it exists                                                                                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| session           | Better Auth: one row per signed-in browser (token, expires_at, user_id, ip_address, user_agent).                                                                           |
| account           | Better Auth: login method and password hash.                                                                                                                               |
| verification      | Better Auth layout: password-reset tokens (`reset-password:…`) and sign-up email confirmations (`verify-email:` + a hash of the secret; value = user id; 24 hours, D-023). |
| login_attempt     | email, succeeded, occurred_at; index (email, occurred_at). Pauses logins after 5 wrong passwords in 15 minutes (D-023). Rows older than a day are pruned; not audited.     |
| invite            | email, role, token_hash (unique; only a hash of the link's secret is stored), expires_at (7 days), accepted_at, revoked_at.                                                |
| template_revision | template_id, revision, body; unique (template_id, revision). Keeps old template bodies (F06).                                                                              |

The PRD's `role` and `active` columns are the source of truth. The Better Auth admin plugin is
not used (D-010).

The two settings tables get their single row (with PRD defaults) from the migration itself.

## Triggers (database-level locks)

Deactivation no longer deletes sessions: the app needs the session to show "Access disabled"
(D-010). Every page and action checks `active` instead.

| Trigger             | What it does                                                 |
| ------------------- | ------------------------------------------------------------ |
| audit_log_no_update | Rejects any UPDATE of audit_log: "audit_log is insert-only". |
| audit_log_no_delete | Rejects any DELETE of audit_log.                             |
| user_no_delete      | Rejects any DELETE of a user: deactivate instead.            |

Limit: someone with direct admin access to the database file or the Turso console could
drop a trigger. The app never runs schema-changing commands at runtime.

## Migrations and backups

`npm run db:migrate` applies the files in `drizzle/` in order. Before applying any pending
migration to a local database file, it copies the file to `data/backups/`. Afterwards it runs
`PRAGMA foreign_key_check` and prints the number of people per stage before and after.
0005 and 0006 move v1 data to v2 (D-029): stages, activity types, `to_stage`, new columns and
tables, and dropping `sequence_step` and the old follow-up delays. 0007 adds the four AI
Resources tables (F20). 0008 (R8) adds `activity.direction` (filled in for old rows: messages
and calls `out`, replies `in`) and `person.nudge_count`. 0009 (R9) adds `report_schedule`, `report_run` and
`activity.plan_due_date`. 0010 adds `industry`. 0011 adds `ai_chat` and
`ai_chat_message` (F23). 0012 adds `calendar_profile`, `meeting_type` and `booking` (F22).
0013 (v2.6.0) adds `booking_participant`, `notification` and `google_connection`, and the
columns `calendar_profile.notify_email`, `meeting_type.google_meet`, `booking.google_event_id`
and `booking.meet_link`. 0014 (v2.7.0, D-043) makes `person.linkedin_url` optional (with the
LinkedIn-or-email check) and adds `person.review_note`; adds `calendly_booking`; the round 3
calendar columns on `calendar_profile`, `meeting_type` and `booking`; `plan_step.custom_purpose`;
`report_run.shared_with`; and the `report` and `calendly` notification kinds. 0015 (v2.7.2, D-045) turns the seeded draft plans into ordinary Official plans and drops "(draft)" from their names. From 2.7.2 a meeting's `cc_emails` also holds guests added by email. 0016 (v2.7.4, D-047) adds `calendar_profile.use_google_busy` (default on). 0017 (v2.7.5, D-048) adds `meeting_type.deleted_at` and sets every `buffer_min` to 0 (gaps are gone). 0018 (v2.7.8, D-051) sets every `min_notice_hours` to 0 (same-day booking) and every `use_google_busy` to off; the app now uses 0 and off as the defaults. 0019 (v2.7.10, D-053) adds `booking.meet_open`. 0020 (v2.8.0, D-054) adds the `company_office` table, `person.office_id` and `person.follow_up_removed_at`. 0021 (v2.9.0, D-055) adds `person.next_action_set_at` (empty for existing people: any activity on or after their follow-up date clears it). 0022 (v2.10.0, D-056) adds the `desk_entry` table, `person.brief`, `user.job_title` and `activity.desk_channel`, `subject`, `from_draft_id` and `option_index`; additive only, no existing row changed (proved by `src/server/desk-migration.test.ts`). 0023 (v2.11.0, D-057) adds `report_run.hidden_sections` and `report_run.edits`. 0024 (v2.17.0, D-066) adds the `linkedin_email` table; additive only. 0025 (v2.18.0, D-067) adds `person.current_tool`, `research`, `external_ref`, `client_ref` on person, activity, desk_entry, company and plan, `audit_log.source` and `client_name`, `updated_at` indexes, the OAuth tables and `mcp_rate`; additive only (the audit triggers are untouched). 0026 (v2.19.0, D-068) adds `plan_enrolment.check_in_note` and the `outreach_target` table; additive only. 0027 (v2.20.0, D-069) adds the Content Library tables (`content_asset`, `content_asset_version`, `content_counter`, `content_upload`, `content_settings` with its default row); additive only. 0028 (v2.21.0, D-070) adds `company.logo_path` (empty for every company); additive only. 0029 (v2.22.0, D-072) adds the sharing and tracking tables (`content_share_link`, `content_viewer`, `content_view_session`, `content_view_event`, `content_form_submission`, `content_end_response`, `content_demo_lead`, `content_event_rate`) and rebuilds `activity` and `notification` (copy every row into a new table with the longer CHECK lists, then swap), so their row counts must match before and after. 0030 (v2.22.2, D-074) adds `content_form_submission.mobile` and `content_demo_lead.mobile`; additive only. 0031 (v2.23.0, D-075) adds `content_milestone` and `content_suggestion_done`; additive only. 0032 (v2.24.0, D-076) adds `content_update_request`, `yt_playlist`, `yt_video` and `yt_playlist_item`; additive only (no existing table changes).
