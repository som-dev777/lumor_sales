# Lumor Sales Hub: standing rules for every Claude Code session

The owner is not a developer. Always explain what you did and what to do next
in plain language, with exact clicks or commands.

Source of truth: docs/PRD.md. Read the relevant section before building any feature.
Where this file and the PRD disagree, this file wins and the reason is in docs/decisions.md.

This project uses a newer Next.js than you may know. Read the note below and the
guides in node_modules/next/dist/docs/ before writing Next.js code.
@AGENTS.md

## Stack (do not change without a decision record)

Next.js (App Router) + TypeScript · SQLite via Drizzle ORM + libSQL client
(local file data/app.db; Turso in production) · Better Auth · SCSS modules with
CSS variables (no Tailwind, no inline styles) · Radix UI · Lucide icons ·
React Hook Form + Zod · TanStack Table · Recharts · date-fns + date-fns-tz
(Asia/Kolkata) · Vitest + Playwright · ESLint + Prettier · OpenAI API
(server-side only; D-036) · Resend or Gmail via nodemailer (D-046) · Node.js 22+. Hosting: Netlify.
All dates are stored in UTC and shown in IST. Weeks run Monday to Sunday.

## Data changes

- Every create, update, delete, approval, rejection, reassignment, role change,
  deactivation and reactivation goes through ONE server action pattern:
  requireUser() → assertCan() from src/lib/permissions.ts → the change and
  writeAudit() from src/lib/audit.ts in the SAME database transaction.
- No data change anywhere else: no direct DB writes from pages or components,
  no client-side DB access.
- Never add code that updates or deletes audit_log rows. Database triggers block it.
- Hiding a button is never the only protection. The server check is the rule.

## Secrets

- Secrets live only in .env.local (never committed). .env.example lists every
  variable name with a fake value. Add new variables to both.
- data/ and .env.local must stay in .gitignore.
- Never print secrets in logs, docs or chat.

## Documentation and versioning (every change, in the same step)

1. Update the feature's doc in docs/features/ and its change-history section.
2. Add a CHANGELOG.md entry (under "Unreleased" until a release).
3. Versioning: bump MINOR once per completed release (R1 = 1.0.0, R2 = 1.1.0…)
   and PATCH for fixes. Version 2 starts at R7 = 2.0.0, then MINOR again (AI Resources = 2.1.0,
   R8 = 2.2.0, R9 = 2.3.0, QA round 1 = 2.4.0, Calendar + AI = 2.5.0, Calendar round 2 = 2.6.0, Owner's list 3 Nov = 2.7.0, Owner's list 4 Nov = 2.8.0, Owner's second list 4 Nov = 2.9.0, Outreach Desk = 2.10.0, Reports + Today by day = 2.11.0, Simpler report = 2.12.0, My tasks + downloads = 2.13.0, Plan follow-ups = 2.14.0, Report dates = 2.15.0, Outreach sprints = 2.16.0, LinkedIn emails = 2.17.0, MCP connector = 2.18.0, MCP pipeline tools = 2.19.0, Content Library phase 1 = 2.20.0, phase 2 = 2.21.0, phase 3 = 2.22.0, phase 4 = 2.23.0, phase 5 = 2.24.0; D-028, D-037).
   Do not bump the version on every commit.
4. Update docs/README.md (feature index) if anything changed there.
5. At a release or patch, add the AppRelease record (run `npm run releases:sync`).
6. Record significant choices in docs/decisions.md.

- A new feature gets the next F-number and its doc BEFORE any code is written.
- docs/data-model.md and docs/roles-permissions.md must match the code.
- AI prompts are stored word for word, with version numbers, in docs/ai-prompts.md.

## Done means tested

- Run `npm test`, `npm run typecheck` and `npm run lint` before saying something
  is done. Check real exit codes; never hide a failure behind a pipe.
  Report failures honestly, with the output.
- New business rules get a Vitest test.
- Before every release, also run `npm run test:e2e` (the browser tests in e2e/). Each
  release's exit check gets a browser test.
- Then tell the owner exactly what to check in the browser.

## Commits

- Commit after every working step, with a clear message, then push to origin/main.
  Never commit failing code.
- Never create a GitHub repository. Push only to the existing remote
  (`git remote -v`). If none is set, ask the owner for the URL first.
- Never commit .env.local or anything in data/.

## Working pace

Work in phases: one phase = one release (R2, R3…). Build a phase's steps one after
another without waiting for a go-ahead, committing and pushing after each working step,
and tag each release. By default, stop at the end of each phase with a plain-language
summary and the browser checklist for its exit check.

Done (2026-12-12): v2.24.0 (Content Library phase 5: YouTube register PL-/VID- with reorder and inline status, update requests UR- with screenshots, list_content_changes, expected_updated_at on every write, 9 MCP tools (52), migration 0032; D-076; owner switched to ONE combined QC of Phases 2–5 (qa-checklist section 33); "migrate Sales resources decks" stays parked until after that QC), v2.23.0 (Content Library phase 4: Shares/Analytics/Responses tabs with the mobile, Edit expiry, Library numbers, Content shared cards, timeline entries as events (never replies), bell alerts once per rule via content_milestone, My tasks content follow-ups that never change plans, 3 MCP tools (43), migration 0031; D-075), v2.22.2 (viewer form Mobile number with searchable country list, E.164 on form entries and Demo leads, copied to an empty phone; Q4 free text; migration 0030; D-074), v2.22.1 (viewer pages' own link-preview card, never the app's; create_share_links note matches the target; D-073), v2.22.0 (Content Library phase 3: share links with per-link settings, Share panel, tracking endpoint, viewers/sessions, Demo leads, 7 MCP tools, migration 0029 rebuilds activity/notification; D-072), e2e reliability (D-071: hydration wait, windows closed, longer waits), v2.21.0 (Content Library phase 2: public /d and /k viewer pages, signed preview links, player, end screen, deck viewer with pdf.js, client logo on company, migration 0028; D-070), v2.20.1 (MCP server reports APP_VERSION, not npm_package_version, so Claude refreshes its tool list), v2.20.0 (Content Library phase 1, F32: assets with permanent IDs, chunked uploads to Netlify Blobs, manifest checks, Settings → Content, 10 MCP tools; D-069; stop after each phase for the owner's QC, per the PRD), v2.19.0 (MCP pipeline tools: complete_plan_step, set_plan_step, update_plan, list_drafts, delete_draft, set_outreach_target, nurture_until; log_activity does the plan step; D-068), v2.18.0 (MCP connector F31: Claude reads and writes Sales Hub at /api/mcp with OAuth via Better Auth's MCP plugin, 17 tools, Connected apps, audit "via Claude"; D-067), v2.17.0 (LinkedIn emails from Gmail: Connect Gmail, acceptances and replies logged every 15 minutes, linkedin_email table; D-066), v2.16.0 (outreach sprints F30: Add many, connection and follow-up sprints, the rep sends on LinkedIn; D-065), v2.15.1 (Next.js 16.4.2 → 16.4.6 security update; D-064), v2.15.0 (reports by the date registered, New outreach (people added) as one
number, Demos scheduled from the conversation via P12 1.1, Events period-only, Replies and outcomes
removed; D-063), v2.14.2 (My tasks in a fixed 13 reads via planStatesFor, no overlapping
auto-refresh, New outreach / Follow-ups / Calls tabs; D-062), v2.14.1 (one follow-up per person: plan dates written onto the person, follow-ups
set anywhere move the plan, deploy runs `npm run sync:followups`; D-061), v2.14.0 (each plan step's days are the follow-up after it, enrolment reads the
history, own follow-up date ahead of the plan's, next follow-up at the top of a person; D-060),
v2.13.0 (downloads follow on-screen switches, Next follow-up with each entry,
loading spinner, Today renamed My tasks with follow-ups beside logs; D-059), v2.12.0 (simpler report: five headline numbers, Events of the day with P12
summaries, no plan sections; Connection request in the conversation box; D-058), v2.11.0 (reports you can shape + What happened, People follow-ups and Active today,
Today by day; D-057), v2.10.0 (Outreach Desk in the AI assistant panel, D-056; spec docs/specs/outreach-desk.md),
v2.9.0 (owner's second list of 4 Nov: logging clears backlogs, Today only what's left,
sort and filter bar on Companies/People, Follow-up in the conversation, LinkedIn first-message question,
voice typing F29; D-055), v2.8.0 (owner's list of 4 Nov: offices F28, Today, Remove, Ask AI about a company, demo links; D-054), v2.7.10 (Meet open to anyone, checked and shown, D-053), v2.7.9 (open Meet, no iPhone zoom, D-052), v2.7.8 (meetings open, same-day booking, D-051), v2.7.7 (one Meet link, D-050), v2.7.6 (booker always emailed, D-049), v2.7.5 (no gaps, delete events, D-048), v2.7.4 (booking emails and page, D-047), v2.7.3 (Gmail email, D-046), v2.7.2 (D-045 plans/calendar fixes) and v2.7.1 (Today follow-ups, D-044) on top of v2.7.0, the owner's list of 3 November (D-043): events, reminders, booking sync,
Calendly (F27), Schedule a meeting, Today backlogs, custom plan tasks, no approvals, reports you
can send. The owner checks it on the live site (docs/qa-checklist.md sections 14 to 20). Work through the
owner's lists without asking questions; report once at the end with a checklist. Each push to
GitHub costs a Netlify deploy, so push once per release (D-043).
