# Decisions

Significant choices and why they were made. Newest at the bottom. Each entry has a number,
date, status, decision and reason. Never rewrite an old decision; add a new one that
replaces it.

## D-001: SQLite + Better Auth, with server-side permission checks

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** Use SQLite (Drizzle ORM + libSQL client; `data/app.db` locally, Turso in
  production) and Better Auth, as the PRD specifies. SQLite has no row-level security, so
  every permission is enforced by one shared server-side check (`assertCan()`). Hard rules
  are also locked in the database with triggers and constraints:
  - the audit log is insert-only
  - users can't be deleted
  - deactivation deletes sessions
  - in-use items can't be deleted (foreign keys are RESTRICT)
- **Why:** One code path for local and production, no external database service to manage,
  and the browser never talks to the database, so the server check is the gate.
  This replaces the Supabase plan from the earlier PRD draft.

## D-002: Invite and password-reset links are copied by the Admin (no email yet)

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** In R1 the app shows invite and reset links to the Admin, who sends them by
  WhatsApp, Slack or email. Links are also printed in the terminal during development.
  The "Forgot password" page tells users to ask their admin for a reset link.
- **Why:** Gets R1 working without an email provider account or domain setup.
- **Planned for R4:** send invite and reset emails through Resend (listed in the PRD stack),
  before the team starts using the app.

## D-003: Node.js 22 or newer

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** `package.json` requires Node `>=22`. The owner's computer runs Node 24, which is
  fine. Netlify will be pinned to Node 22 at R4.
- **Why:** The PRD names Node 22 LTS. Node 24 is also an LTS version and runs the same code.

## D-004: Version bumps once per release, not per change

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** Bump MINOR once per release (R1 = 1.0.0, R2 = 1.1.0…) and PATCH for fixes.
  Between releases, changes collect under "Unreleased" in the CHANGELOG. AppRelease records
  are added only at a release or patch.
- **Why:** The owner's instruction. It overrides the PRD line "every change … bumps the
  version", which would create dozens of meaningless versions during a release.

## D-005: Known warnings in development-only tools are accepted

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** `npm audit` reports moderate/high issues in `drizzle-kit`'s bundled esbuild
  and other build-time tools. They are left as is and rechecked at each release.
- **Why:** These tools only run on the developer's computer while building. They are not
  part of the app that runs on Netlify. The suggested "fix" downgrades drizzle-kit to a
  much older, incompatible version.

## D-006: Forced password change for the seeded Admin

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** `user.must_change_password` (0/1). The seed script creates the first Admin
  with a one-time password and the flag set to 1. While it is 1, every page and server
  action sends the user to `/change-password`. Changing the password clears the flag and
  writes an audit entry.
- **Why:** The owner's instruction. A printed one-time password must not stay usable.

## D-007: Extra support tables and defaults not in the PRD

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:**
  - an `invite` table (stores only a hash of each invite link's secret)
  - a `template_revision` table (keeps old template bodies when one is edited)
  - `daily_message_target` defaults to 10
- **Why:** The PRD needs invite-only signup and "editing a template creates a new version
  and keeps the old one", but its data model has no place for either. It gives no default
  for the daily message target.

## D-008: Better Auth admin plugin, with `active` as the source of truth

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** Use Better Auth's admin plugin (as the PRD lists). Its extra columns (`banned`,
  `ban_reason`, `ban_expires` on user; `impersonated_by` on session) are in the schema.
  Lumor's own `role` ('Admin'/'User') and `active` columns stay the source of truth.
  Deactivating a user sets `active = 0` and `banned = 1` in the same transaction;
  reactivating clears both.
- **Why:** Two independent locks. Our checks refuse inactive users, and Better Auth refuses
  banned users at login by itself. Database tests cover the session trigger.

## D-009: Keep Next.js Cache Components and Partial Prefetching on

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:** Keep `cacheComponents: true` and `partialPrefetching: true`, which this
  Next.js version sets by default. Pages are pre-built as a static frame (sidebar, headings).
  Anything that depends on the signed-in user or the database is placed inside a
  `<Suspense>` boundary and streams in at request time. Nothing user-specific is cached
  with `use cache`.
- **Why:** Both become mandatory in the next major Next.js version, so turning them off would
  mean redoing the work later. The static frame also makes pages appear instantly, which
  helps the PRD's 400 ms feedback target.
- **Note:** Next's experimental `forbidden()` page isn't used. A normal "Not allowed"
  screen is rendered instead.

## D-010: No Better Auth admin plugin or web endpoints; deactivation keeps the session

- **Date:** 2026-10-16 · **Status:** Accepted. **Replaces D-008** and the session-deleting
  trigger listed under D-001.
- **Decision:**
  - The Better Auth admin plugin isn't used. Its `banned`, `ban_reason`, `ban_expires` and
    `impersonated_by` columns are removed.
  - Better Auth's own web endpoints aren't mounted (no `/api/auth` route). Login, logout and
    password changes run through our Server Actions, which call `auth.api.*` on the server.
  - Users are created only by our code (invite registration, seed script). A Better Auth hook
    refuses every other attempt.
  - Deactivation no longer deletes sessions (the `user_deactivate_kills_sessions` trigger is
    gone). Every page and action checks `active` and sends the person to `/disabled`.
    Better Auth refuses a deactivated user's login.
- **Why:**
  - The admin plugin exposes about 15 endpoints (create user, set role, remove user,
    impersonate…) that an Admin could call directly, skipping `assertCan()` and
    `writeAudit()`. That breaks the PRD's "every change is auditable".
  - Its only other job, refusing banned users at login, is a few lines in our own hook.
  - The PRD says a deactivated user opening any URL sees "Access disabled, contact your
    admin". If the session were deleted, the app couldn't know who they were and would show
    the login page instead.
  - With no Better Auth endpoints mounted and every page and action re-checking `active`,
    a kept session gives a deactivated user no access.

## D-011: Login attempt limiting is still to do (before R4)

- **Date:** 2026-10-16 · **Status:** Open
- **Decision:** Better Auth's built-in rate limiting only covers its web endpoints, which aren't
  mounted (D-010). Nothing limits repeated wrong passwords yet. Before the team starts using
  the app at R4, add attempt limiting to the login action, stored in the database so it works
  on Netlify.
- **Why:** It doesn't matter on a single computer, but it does once the app is on the internet.

## D-012: Self sign-up for @lumor.tech emails

- **Date:** 2026-10-16 · **Status:** Accepted. Changes the PRD rule "Users can't sign up
  without an invite".
- **Decision:**
  - A public `/signup` page lets anyone with an `@lumor.tech` email create their own account
    as a **User**.
  - Other emails, look-alike domains (`lumor.tech.evil.com`) and subdomains are refused.
  - The default Admin emails (D-013) can't be claimed through sign-up.
  - People with other emails still need an invite from an Admin.
- **Why:** The owner's choice. The team can join without waiting for an Admin.
- **Known risk until R4:** there's no email sending yet (D-002), so the app can't check that
  the person really owns the address they type. Anyone who can reach the app could sign up
  as an unused @lumor.tech address and see all data.
- **Planned for R4:** verify sign-up emails through Resend before the account works, and
  before the app goes online.

## D-013: Three default Admins with a shared starting password

- **Date:** 2026-10-16 · **Status:** Accepted. Replaces D-006 (forced password change) and
  the PRD's first Admin (s.chakraborty1409@gmail.com).
- **Decision:**
  - `npm run seed:admin` creates somnath@, arijeet@ and prince@lumor.tech as Admins.
  - Their starting password is `SEED_ADMIN_PASSWORD` from `.env.local`. It is never in the
    code or on GitHub.
  - They aren't forced to change it; they can change it any time from the sidebar
    ("Change password").
  - `npm run seed:admin -- --reset` puts the starting password back if someone is locked out.
  - The forced-change mechanism (`must_change_password`) stays in the app for later use.
- **Why:** The owner's choice.
- **Known risk:** a shared, guessable Admin password. Each default Admin should change theirs
  before the app goes online at R4. The R4 checklist includes checking this.

## D-014: Dependency warnings rechecked at v1.0.0

- **Date:** 2026-10-16 · **Status:** Accepted. Confirms D-005 for this release.
- **Decision:** `npm audit` still reports 9 warnings (4 moderate, 5 high). None of them reach
  the live app:
  - **High:** `braces`, inside ESLint (the code checker), which only runs on the developer's
    computer.
  - **Moderate:** esbuild, inside `drizzle-kit` (the database setup tool). It's listed as an
    optional peer of Better Auth's command-line tool, which the app doesn't use.
  - The suggested "fix" downgrades these tools to old, incompatible versions.
- **Why:** Re-checking at every release is the rule in D-005. Recheck again at v1.1.0.

## D-015: Persona lists come from the PRD (the Base44 spec isn't available)

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:**
  - The PRD says the full seniority, function and title lists are in
    `base44-prompt-lumor-sales-hub.md` §6, which isn't in the project. So:
    - seniority uses the PRD's 8 levels
    - job titles and tools use the PRD appendix examples
    - function uses: Research, Insights, Product, Design, CX, Brand, Marketing,
      Leadership, Consulting
  - Admins can edit any Official persona.
  - If the Base44 file is added to docs/, the seed and the function list will be updated
    from it.
- **Why:** The owner's choice: start R2 with what the PRD has.

## D-016: No SMB QR persona or account filter in the seed (for now)

- **Date:** 2026-10-16 · **Status:** Accepted. Answers a PRD open question.
- **Decision:** The seed loads only the PRD's 5 personas and 6 account filters. An Admin can
  add SMB QR items in the app later.
- **Why:** The owner's choice: the details aren't decided yet.

## D-017: Library details the PRD leaves open

- **Date:** 2026-10-16 · **Status:** Accepted
- **Decision:**
  - The Personal tab shows everyone's Personal items (the PRD lets anyone view and duplicate
    them), with a "Mine only" switch.
  - Only the owner edits, archives or deletes a Personal item. Admins manage Official items.
  - **Reply rate** on persona, filter and template cards = people with a reply ÷ people who
    accepted the connection request. That's the PRD's Accepted → Replied benchmark step.
  - Archiving or deleting an item with a pending proposal withdraws it (recorded as Rejected,
    "Withdrawn by the owner").
  - Approving an account filter whose code clashes with an Official one is refused until
    it's renamed.
- **Why:** These keep ownership simple and make stats comparable with the dashboard
  benchmarks (R4).

## D-018: Teams can add their own persona function and seniority options

- **Date:** 2026-10-17 · **Status:** Accepted. Extends D-015.
- **Decision:**
  - In the persona form, Function and Seniority still offer the built-in lists as tick-boxes,
    plus an "Add another" box.
  - A new option is saved on that persona and offered to everyone as a tick-box from then on.
  - Options are up to 40 characters, at most 20 per persona.
  - The database stores them as plain text lists, so no schema change was needed.
- **Why:** The owner asked for a way to add functions and seniority. The PRD's seniority
  list (8 levels) stays as the default set.

## D-019: Dependency warnings rechecked at v1.1.0

- **Date:** 2026-10-17 · **Status:** Accepted. Confirms D-014 for this release.
- **Decision:** `npm audit` reports the same 9 warnings as at v1.0.0 (`braces` in ESLint,
  esbuild in drizzle-kit). No packages were added in R2. None of them reach the live app.
  Recheck at v1.2.0.

## D-020: PRD open questions answered with the PRD's own assumptions

- **Date:** 2026-10-17 · **Status:** Accepted (the owner asked to proceed without stopping;
  any of these can be changed later)
- **Decision:**
  - **Deal value:** INR only, whole rupees, as in the data model. USD can be added later as a
    second field.
  - **Follow-up delays:** counted from the Message 1 date (days 4, 7, 10), as the PRD assumes.
  - **Funnel:** counts events dated inside the selected period (not a cohort), as the PRD
    assumes.
  - **Trial/Pilot:** kept as a stage, set from the stage dropdown.
  - **Who besides the default Admins is Admin:** decided in the app (Settings → Users).
- **Why:** These are the PRD's stated defaults. The owner asked for R3–R6 to be built
  back-to-back.

## D-021: Company names are unique; people link to companies by name

- **Date:** 2026-10-17 · **Status:** Accepted
- **Decision:**
  - Company names are unique, ignoring case and surrounding spaces. A unique index on the
    lower-cased, trimmed name enforces it.
  - On the person form you type a company name: an existing company is linked; otherwise a
    new one is created, owned by the lead's owner.
- **Why:** Prevents "Acme" and "ACME" becoming two companies, the same way LinkedIn links
  prevent duplicate people, and keeps adding a lead to one form.

## D-022: Dependency warnings rechecked at v1.2.0

- **Date:** 2026-10-17 · **Status:** Accepted. Confirms D-019.
- **Decision:** Same 9 build-time warnings (ESLint's `braces`, drizzle-kit's esbuild). No
  packages added in R3. None reach the live app. Recheck at v1.3.0.

## D-023: Getting ready to go online (R4)

- **Date:** 2026-10-17 · **Status:** Accepted
- **Decision:**
  - **Login attempt limiting (closes D-011):** after 5 wrong passwords for the same email in
    15 minutes, logging in to that email is paused for 15 minutes, with a plain message.
    Attempts are stored in the database (a `login_attempt` table), so it works on Netlify.
  - **Email (closes D-002's R4 item):** when `RESEND_API_KEY` and `EMAIL_FROM` are set, the app
    emails sign-up verification links, invites and password-reset links through Resend.
    Without them, it works as before: links are shown to the Admin, and sign-ups are
    verified at once. The QA checklist and deploy guide say to set them before going online.
  - **Sign-up verification (closes D-012's R4 item):** with email set up, a new @lumor.tech
    account can't log in until its owner clicks the link sent to that address (valid 24 hours).
  - **Deploying:** `netlify.toml` pins Node 22. Its build runs migrations,
    `releases:sync` and the build. `docs/deploy.md` gives the click-by-click Turso and Netlify
    setup. The owner creates the accounts; nothing is published automatically.
- **Why:** These were the items deferred to "before going online" in R1. Accounts and API
  keys can only come from the owner.

## D-024: Dependency warnings rechecked at v1.3.0

- **Date:** 2026-10-17 · **Status:** Accepted. Confirms D-019 and D-022.
- **Decision:** Same 9 build-time warnings (ESLint's `braces`, drizzle-kit's esbuild). R4
  added Recharts, which brings no new warnings. None reach the live app. Recheck at v1.4.0.

## D-025: Dependency warnings rechecked at v1.4.0

- **Date:** 2026-10-17 · **Status:** Accepted. Confirms D-024.
- **Decision:** Same 9 build-time warnings. No packages added in R5. Recheck at v1.5.0.

## D-026: How the AI features run (R6)

- **Date:** 2026-10-17 · **Status:** Accepted
- **Decision:**
  - Claude Opus 5.5 (`claude-opus-5-5`) through the official Anthropic SDK, server-side only,
    with structured outputs (a fixed JSON shape checked by Zod), effort `low` for speed, a
    30-second timeout with no automatic retry (the screen offers Try again), and the
    server-side refusal fallback (`fallbacks: "default"`).
  - Today's AI ranking runs only when the rep clicks **Rank with AI**, not on every page load
    (PRD: AI runs only on a click). The rule-based list always shows first.
  - The pasted reply is saved before the AI call, so nothing is lost if the AI fails.
  - The AI refuses to run until Product Facts has "What Lumor does" and "Live features".
  - Browser tests use a stand-in AI (`AI_FAKE=1`), which only works with a local database file,
    so it can never switch on in production.
- **Why:** PRD AI rules (click-only, Product Facts only, 30 s timeout, degrade without
  blocking), plus predictable, free automated tests.

## D-027: Dependency warnings rechecked at v1.5.0

- **Date:** 2026-10-17 · **Status:** Accepted. Confirms D-025.
- **Decision:** Same 9 build-time warnings. R6 added `@anthropic-ai/sdk`, which brings no new
  warnings. None reach the live app.

## D-028: Version 2 starts at 2.0.0

- **Date:** 2026-10-18 · **Status:** Accepted (owner, D-033 F11)
- **Decision:** R7 is released as **v2.0.0** (a MAJOR bump), as the PRD says, because v2 changes
  the stage list and replaces the fixed sequence. After that it's MINOR per release again
  (R8 = 2.1.0, R9 = 2.2.0) and PATCH for fixes. CLAUDE.md's versioning line says so.
- **Why:** The PRD's v2 plan names v2.0.0; CLAUDE.md said MINOR per release, which would have
  made it 1.6.0.

## D-029: Migrating v1 data to v2 stages, with a backup

- **Date:** 2026-10-18 · **Status:** Accepted
- **Decision:**
  - Migration 0005 maps stages exactly as the PRD table says: Request sent → Contacted;
    Connected and Messaged → Connected; Demo booked → Meeting scheduled; Demo done → Meeting
    done; Trial/Pilot → Trial; the rest unchanged.
  - Activity types Demo booked/held become Meeting booked/held. Past stage-change activities
    get a `to_stage` value read from their text.
  - The audit log is never changed: old entries keep the v1 names, which is a true record.
  - SQLite can't change a CHECK list in place, so person, activity, proposal and
    playbook_settings are rebuilt in one transaction (libSQL's migrate switches foreign keys
    off for it). Afterwards `PRAGMA foreign_key_check` must find nothing.
  - `npm run db:migrate` copies a local database file to `data/backups/` before applying any
    pending migration. Production (Turso): make a copy first (docs/deploy.md).
- **Why:** The PRD requires the migration; a backup makes it reversible.

## D-030: One guardrail module; block or warn

- **Date:** 2026-10-18 · **Status:** Accepted
- **Decision:**
  - All cadence rules live in `src/server/plans/guardrails.ts`: `checkPlan` for the builder and
    `checkTouch` for single touches. The builder, quick-log, Today's Done and Snooze all use
    them, so they can't disagree.
  - Each finding is a **block** (refused, on the server) or a **warn** (the rep may choose "Log
    anyway"; the overridden rules go in the audit entry).
  - The values live in Playbook Settings.
- **Why:** The PRD says the builder blocks bad plans and Today warns before a rep breaks a rule
  by hand.

## D-031: How plan scheduling works

- **Date:** 2026-10-18 · **Status:** Accepted
- **Decision:**
  - A step is due on the actual done date of the previous step plus its wait, in calendar days.
    With Skip weekends on, a Saturday or Sunday moves to Monday.
  - A date that would make a 3rd touch in 7 days moves later.
  - After a connection request the plan waits for Accepted. The withdraw task comes at day 14.
  - Pausing for a reply moves the time limit later by the days paused.
  - Finished and expired plans are worked out when a page is read; there's no background job.
- **Why:** The PRD's scheduling rules, with no scheduler needed until R9.

## D-032: The fixed sequence step is removed

- **Date:** 2026-10-18 · **Status:** Accepted (owner, D-033 F3)
- **Decision:** `person.sequence_step` is dropped in migration 0005. A plan's current step
  replaces it. Its history stays in the audit log. Quick-log no longer sets follow-up dates;
  plans do.
- **Why:** The PRD says plans replace F15's fixed sequence.

## D-033: Owner's answers on R7 (2026-10-18)

- **Date:** 2026-10-18 · **Status:** Accepted (owner)
- **Decision:**
  - **Seed plan:** 5 steps. Call and Follow-up 2 merge into step 4 at +7 days (Call if a phone
    is known → otherwise Email → otherwise LinkedIn message). Waits: Message 1 = 2 days after
    acceptance, then +4, +7, +10. Rule 2 is not relaxed for calls.
  - **Sixth touch** = a 5th follow-up after Message 1.
  - **sequence_step** removed (D-032).
  - **Channels:** a step has an ordered list of channel options, each with a condition (phone
    known / email known / always). There is no separate condition field.
  - **Skip weekends:** waits are calendar days rolled forward to Monday. Call retries use
    business days.
  - **Seniority:** optional on a person. Vice President or CXO get a 45-day plan limit; empty
    or anything else gets 30.
  - **Today:** withdraw is a plan task; the target bar stays; Stale only lists people not on a
    plan.
  - **Call outcomes** as proposed. Nurture is a date (`nurture_until`). The day-30 limit and
    "finished with no reply" give the same Nurture/Lost choice. When Nurture ends, Today shows a
    **Nurture check** task (enrol in a plan, or Lost).
  - **"In person"** stays as a channel for logging meetings, not for plan steps.
  - **Test date override:** only for local testing. It refuses to run unless the database is
    the local file, and never runs in production.
  - **v2.0.0** (D-028).
  - **R7 starts now;** the v1.5.0 QA checklist is done after R7, together with R7's exit check.
  - **Dashboard:** a simple per-plan and per-step reply-rate table in R7.
  - **Prompts:** P01–P04 go to v1.1 (v2 stage names, guardrail 6).
  - **"Contacted"** on the Dashboard = a person's first outreach touch of any kind in the
    period.
  - **Connection requests without a note** don't count as touches for rule 3 or rule 4; with a
    note they count.
  - **ends_by** counts from the acceptance date, or from the first touch when the plan doesn't
    start with a connection request; not from enrolment.
  - **Placeholders:** Done and Mark as sent are refused while any `{…}` is unfilled, with a
    message naming it.
  - **Quick-log on a plan:** a quick-log button that matches the current step's channel asks
    "Is this step N of their plan?" Yes advances the plan; No logs an extra touch, checked by
    the guardrails.
  - **Pace:** R7 is built in one go; ask only if a decision would change the PRD or this
    record, if data could be lost, or if blocked.
- **Why:** The owner's answers to the R7 plan's flags.

## D-034: Choices made while building R7

- **Date:** 2026-10-18 · **Status:** Accepted
- **Decision:**
  - **What counts as a touch:** a connection request with a note, a LinkedIn message, an
    InMail, an email, a WhatsApp message, or a call that **connected**. Calls with no answer
    don't count. Otherwise the PRD's next-business-day retries would break rules 2 and 4.
  - **Which guardrails apply to which plans:** rules 1–4 and 7 apply to **Outreach** plans
    (people who haven't replied). Meeting follow-up, Trial and Onboarding plans run after a
    conversation has started, so only rules 5, 6 and 8 apply to them.
  - **Templates for steps:** a step names a template purpose. The app picks the best active
    template for the person: one for their persona and level first, Official before Personal,
    then any active template with that purpose.
  - **Wrong number** removes the phone number from the person. The number stays in the call
    activity text, so the change is recorded.
  - **A finished plan stays Active** (with no next step) until the rep chooses Nurture or Lost
    on Today, so the person can't be enrolled twice in the meantime.
  - **Plan steps move the stage forward only:** a person's first outreach moves Prospect →
    Contacted; acceptance → Connected.
  - **Replies are linked to the plan and step** that came just before them, for the
    per-step reply rate.
  - **"Sixth touch" in the exit check:** after D-033 merged the call into step 4, the seed
    plan has 3 follow-ups after Message 1. Adding one more step is refused by guardrail 7 (the
    plan would run longer than 30 days). Adding two is also refused by guardrail 3 (a 5th
    follow-up). The exit check shows both.
  - **The test date switch** lives on the About page, as a cookie. It shows only when the
    database is a local file, and the server refuses it otherwise.
- **Why:** Gaps the PRD doesn't cover; none changes what the PRD or D-033 says.

## D-035: Dependency warnings rechecked at v2.0.0

- **Date:** 2026-10-18 · **Status:** Accepted. Confirms D-027.
- **Decision:** Same 9 build-time warnings (ESLint's `braces`, drizzle-kit's esbuild). R7 added no
  packages. None reach the live app. Recheck at v2.1.0.

## D-036: The AI features use OpenAI instead of Anthropic

- **Date:** 2026-10-18 · **Status:** Accepted (owner). Replaces the model and provider part of
  D-026; everything else in D-026 still applies.
- **Decision:**
  - All four AI features (Today's Rank with AI P01, Reply Assistant P02, Summarise P03, Draft
    P04) call **OpenAI** through the official `openai` library's Responses API, from one file
    (`src/server/ai/client.ts`). The prompts (P01–P04 v1.1), structured answers checked with
    Zod, the 30-second limit with Try again, the Product Facts requirement and the stand-in AI
    for tests are unchanged.
  - Default model **`gpt-5.5`**: the newest general model on the account with a fixed, dated
    version (2026-04-23), with reasoning effort `low` to stay well inside 30 seconds. A test
    call on the Reply Assistant prompt answered in about 8 seconds and followed the guardrails.
    `OPENAI_MODEL` can name another model without a code change.
  - The key lives only in `.env.local` (locally) and Netlify's environment variables
    (production) as `OPENAI_API_KEY`. `@anthropic-ai/sdk` is removed.
  - CLAUDE.md's stack line now says OpenAI API. The PRD's stack table still says Anthropic;
    CLAUDE.md wins (it points here).
- **Why:** The owner chose OpenAI for all AI features and provided the key.

## D-037: AI Resources replaces Product Facts (owner, 2026-10-22)

- **Date:** 2026-10-22 · **Status:** Accepted (owner: "go with your recommendations")
- **Decision:**
  - A new **AI Resources** page (F20) holds the AI knowledge base: the owner's Markdown files,
    which become the only facts the AI may use. Each prompt reads the files the knowledge
    base's README assigns to it, with the guardrails file placed last. This **replaces Product
    Facts** (F12); only its calendar link is kept, moved to AI Resources.
  - **Admins only** change AI knowledge and add or remove sales resources; everyone reads and
    downloads.
  - Sales resources are PDF, JPG, PNG, MD or MP4 files **up to 5 MB**, stored in the app's
    database (no new storage account), or **links**. Videos and large decks go in as links,
    because the online host (Netlify) can't take uploads over about 6 MB.
  - The AI reads the **Markdown knowledge files only**, not PDFs, images or videos.
  - Prompts P01–P04 move to **version 1.2**: they read the KNOWLEDGE BASE instead of Product
    Facts, and the Draft prompt now leaves an unknown placeholder visible and tells the rep, as
    the guardrails file says. The app still refuses to log a message with an unfilled `{…}`.
  - **Release numbering:** this ships as **v2.1.0**, before R8. R8 Conversations becomes
    **v2.2.0** and R9 Reports **v2.3.0** (the PRD's release plan said 2.1.0 and 2.2.0;
    CLAUDE.md follows this record).
- **Why:** The owner's knowledge base is more complete and better governed than the Product Facts
  form, and reps need one place for decks and videos.

## D-038: Conversations: who, where and when for every message (owner, 2026-10-22)

- **Date:** 2026-10-22 · **Status:** Accepted (owner answered the R8 questions)
- **Owner's choices:**
  - Build the conversation thread now, as R8 (v2.2.0), with the Team tab the PRD puts in R8.
  - Messages can be added **one at a time** and by **pasting a whole conversation**, which the
    AI splits for the rep to review before saving.
  - A message dated in the past **re-plans quietly**: no warning.
  - **Reply Assistant becomes "Suggest next message"**, which also works when the prospect
    hasn't replied.
  - Every message records its **source**: LinkedIn, email, phone call or an in-person meeting
    (plus InMail and WhatsApp, which the app already has), so the order of the whole
    conversation is clear.
- **My choices (within the PRD):**
  - A new `activity.direction` column (`out`/`in`) says which side a message is on; the
    migration fills it for old rows. "From me" in person is a Meeting note on the rep's side;
    "From them" on any channel is a Reply received.
  - An earlier "From me" entry is history: no guardrail warnings (Do not contact still
    refuses). Today's entries keep the warnings. Pasted conversations never ask "Is this step
    N?"; their outbound rows are extra touches.
  - The app, not the AI, works out the situation (reply, wait, nudge, close the loop, start),
    so the advice is predictable; the AI writes the words.
  - The AI's reply type is saved on the reply when it had none (before, it was only saved if
    the rep changed it, so the Dashboard's Interested count missed it).
  - New prompt **P05 Split conversation** (no knowledge base needed: it only reads the pasted
    text). The optional AI summary in F19 Reports becomes **P06**. P02 goes to v2.0 (new
    name and output), P03 and P04 to v1.3 (they read the thread).
  - The nudge count lives on the person (`nudge_count`), reset by any reply.
  - "Done today" on the Team tab counts outreach steps and calls, messages, withdrawals and
    meetings held logged by that rep today.
- **Why:** The AI could only see what was logged, and messages the rep sent were often logged
  without their text or time. Recording each message's side, channel and time gives the AI and
  Today the real conversation.

## D-039: Reports: email first, print-to-PDF, AI summary on request (owner, 2026-10-30)

- **Date:** 2026-10-30 · **Status:** Accepted (owner answered the R9 questions)
- **Owner's choices:**
  - **Set up email (Resend) before building**, so scheduled reports are tested end to end.
  - **PDF = a print-ready report page** saved with the browser's Save as PDF. No PDF library is
    added; emails link to the saved report instead of attaching a file.
  - **AI summary on request:** a "Write AI summary" button; scheduled reports include it
    automatically when AI is set up.
- **My choices (within the PRD):**
  - Reports are **saved snapshots** (JSON), so a saved or emailed report never changes later.
  - Quarters and half-years follow the **calendar** (Jan–Mar, Jan–Jun). Easy to switch to the
    Indian financial year (Apr–Mar) if the owner prefers.
  - Scheduled runs: a Netlify scheduled function every 15 minutes calls `/api/cron/reports`
    with a new secret, `CRON_SECRET`, so the app code runs inside Next.js and the route is
    closed to everyone else. Daily schedules cover that day; the others cover the previous
    full period.
  - Plan adherence needs each step's due date, which wasn't stored: `activity.plan_due_date` is
    saved from R9; older steps show as "not recorded".
  - The AI summary is **P06** (P05 is Split conversation, D-038). It reads only the report's
    numbers, nothing goes to a prospect, so like P05 it carries no prospect guardrails.
  - New permissions: `reports.team` (report on the team or anyone) and `reports.schedule`
    (manage schedules), both Admin only. Anyone can report on themselves.
- **Why:** Matches the PRD's F19 with the least new machinery: no PDF service and no file
  storage, and the email key the owner is adding now.

## D-040: The owner's first live QA round (owner, 2026-10-30)

- **Date:** 2026-10-30 · **Status:** Accepted (owner listed the changes; asked for them done
  without further questions)
- **Owner's requests, as built:**
  - **Every person needs a company**, picked from existing companies (with **+ Add a new
    company**). **Add person** on a company page. **Editable company notes.**
  - **Delete and merge companies; delete people.**
  - **An Industries list** with add, edit and delete (new feature F21, on Settings).
  - **The Lumor icon** in the top-left instead of the full logo (keeping "Sales Hub"), and as
    the browser tab icon (it was Next.js's default icon). One file, `public/brand-icon.png`.
  - **Adding people counts as new outreach** on Today.
  - **Login after a password reset**, **My leads / All leads**, and **AI features** fixed.
- **My choices:**
  - Deleting and merging are **Admin only** (`lead.delete`): they remove data. A company can
    only be deleted once it has no people; merging keeps everything.
  - "Counts as new outreach": each person a rep **adds** today, or sends a connection request
    to today, counts **once** toward the daily target (previously only connection requests).
  - Industries: anyone adds (so reps aren't blocked adding a company); Admins rename and
    delete, and the change follows through to companies and account filters.
  - Reset login: a successful reset or change now clears the 15-minute pause from earlier
    wrong passwords, and counts as confirming the email (with email switched on, unconfirmed
    accounts were refused even with the right new password).
  - My leads / All leads worked correctly in a browser test; the slowness on the live site
    comes from each page's database round trips (the database is in Mumbai). The tabs now show
    a loading dot at once. Moving the database and the site's functions to the same region is
    an owner step (docs/deploy.md).
  - AI: the key was valid, but the OpenAI project only allows `gpt-5.4-nano`, and the app
    showed that as "key refused". Now the app falls back to the best model the project allows
    (preference list in `src/server/ai/client.ts`) and logs which one; the owner can allow
    `gpt-5.5` in OpenAI for better answers.
  - **Version 2.4.0** (MINOR): this round adds features (merge, delete, industries), not only
    fixes. The F21 doc was written alongside the code rather than before it.

## D-041: Calendar, AI chat and Fill with AI (owner, 2026-11-02)

- **Date:** 2026-11-02 · **Status:** Accepted (owner approved the plan: "go ahead")
- **Owner's requests:** a Calendly-like calendar with booking links (F22); a chat with the AI on
  each person instead of one-shot suggestions (F23); a button that researches and fills the
  company and person forms (F24); Companies above People in the sidebar; their logo.
- **Owner's answers to my three questions (all my recommendations):** the calendar works on its
  own first (slots only from the hours set; invites by email), Google Calendar sync later; every
  rep has their own calendar and links; Fill with AI with web search for everyone.
- **My choices:**
  - **Public booking without a login.** `/book/…` and `/booking/…` are the only places data
    changes without a signed-in user. Instead of requireUser() and assertCan(), each change is
    checked against the meeting type's link (must be on, slot must be free) or the booking's
    private code (a random 32-character code), and audited in the same transaction with the rep
    as the actor and "via booking page". At most 3 bookings per email per day, plus a spam trap
    field.
  - **New people from bookings only with a LinkedIn profile**, because every person needs one
    (it's how duplicates are stopped). Otherwise the booking offers **Add as person**.
  - **Times:** hours are set in IST (the app's rule); the booking page shows the visitor's own
    time zone. Slots every 15 minutes for meetings up to 20 minutes, otherwise every 30.
  - **Double bookings** are blocked twice: the slot is re-checked inside the saving transaction,
    and a unique index stops two confirmed bookings at the same start for one rep.
  - **Invites** are standard calendar files (.ics) attached to Resend emails, and downloadable
    from the confirmation page, so booking works even without email set up.
  - **AI chat replaces Suggest next message on the person page**; Today keeps its one-click
    suggestion (P02 unchanged). Chats are private to their author, Admins included; the audit
    entry records the message count, not the text.
  - **Fill with AI** fills only empty fields and never saves by itself. Low confidence fills
    nothing. It uses OpenAI's web search tool (searching from Bangalore); if the project's model
    can't search, it falls back to the model's own knowledge and says so. 60-second limit.
  - **New prompts P07 (chat), P08 (fill company), P09 (fill person).** P07 carries the prospect
    guardrails for drafts. P08 and P09 don't write to prospects, so they don't.
  - **New permission `calendar.manage`** (every active user, own calendar; Admins anyone's).
  - **Version 2.5.0** (MINOR): new features.

## D-042: Calendar round 2: questions, notifications, teammates, calendar view, Google Meet (owner, 2026-11-02)

- **Date:** 2026-11-02 · **Status:** Accepted (owner's list; "complete the entire task" without
  questions, see the standing preference)
- **Owner's requests:** question types and more questions; more hours per day, and availability
  changes that clearly reach the booking page; a booking email to the rep at an address they
  choose; booking pages that never lead into the app; a stricter booking form (email check,
  phone with country flags, no default questions, required stars, footer "Lumor"); IST shown
  with a time zone dropdown; automatic Google Meet links; a notification bubble; a friendly,
  responsive booking page; a proper month/week/day calendar; teammates on a meeting; every rep
  sees everyone's meetings; notifications and emails for cancels and reschedules.
- **My choices:**
  - **Question types:** Short answer, Paragraph, Dropdown (pick one), Checkboxes (pick any).
    Dropdowns and checkboxes have 2–20 options. Up to **10 questions** per meeting type. Old
    questions read as Short answer, so nothing needs migrating. Checkbox answers are stored as
    one line ("A, B").
  - **Length:** the presets plus **Custom** (5–240 minutes, in steps of 5).
  - **Availability:** up to 12 ranges a day. The availability bug report: the slot rules were
    right (a 30-minute meeting in 11:00–11:30, 12:00–12:30, 13:00–13:30 offers 11:00, 12:00 and
    13:00), but a meeting longer than every range offers nothing, silently. Now Availability
    shows **what people will see** (the next free times for each meeting type) and warns when a
    meeting type fits in none of a day's ranges.
  - **The rep's notification email:** set on Availability (defaults to their login email).
  - **Booking pages never show the app:** a public "link not found" page with no app links, for
    wrong rep names, meeting types and booking codes, and for extra parts added to the address.
  - **Booking form:** the free-text note is gone (only the meeting type's own questions show);
    required fields have a red star; email must have a domain with a dot (name@company.com,
    .in, .tech…), not literally ".com", because Indian and tech companies use other endings;
    phone is optional but, when given, needs a country (flag dropdown, India first) and must be
    a valid number for it (checked with the libphonenumber-js library); stored as +91 98765 43210.
  - **Time zones:** the booking page starts in **India Standard Time (IST)**, as asked, with a
    dropdown of every time zone. A visitor whose browser is elsewhere gets a one-click "Use my
    time zone (…)" so they don't misread IST times.
  - **In-app notifications** (new F25): a bell with the unread count in the sidebar and a count
    on Calendar. A notification for: a new booking, a cancellation, a reschedule, being added
    to or removed from a meeting. Marking them read is audited like every other change (one
    entry per "mark all read"). Each one also emails the rep's notification address.
  - **Teammates on a meeting:** the host, anyone already on the meeting, or an Admin can add or
    remove other active reps. A teammate's meetings block their own booking pages too. Adding
    shows a warning if the teammate is busy then, but still allows it.
  - **Transparency:** every signed-in rep sees everyone's meetings on the calendar (filter:
    Everyone / Just me / one rep). Cancelling, rescheduling and adding people stay with the
    host, the meeting's teammates (add/remove only) and Admins.
  - **Rep reschedule:** the host or an Admin can move a meeting to another free time; the
    person who booked gets a new email with the new manage link.
  - **Google Meet (new F26):** each rep can **Connect Google Calendar** (Google's sign-in, their
    own account). Then each booking creates an event in their Google Calendar with a fresh Meet
    link, invites the person who booked and the teammates, and moves or cancels with the
    booking. The rep's Google busy times block their booking slots too (this fixes the "no
    Google sync" caveat of v2.5.0). When Google is connected the invite comes from Google, so
    our email doesn't attach a second calendar file. Without a connection, everything works
    as before (the meeting type's own "Where" link, and our calendar file).
    - Google needs a one-time setup by the owner (a Google Cloud OAuth client; steps in
      docs/deploy.md). New variables GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
    - The rep's Google refresh token is stored encrypted (AES-256-GCM, key derived from
      BETTER_AUTH_SECRET), never shown, and revoked on Disconnect. Changing BETTER_AUTH_SECRET
      means reps reconnect.
    - Scopes: `calendar.events` (create/move/cancel events) and `calendar.freebusy` (busy
      times only, not event details). If Google refuses the busy check, slots fall back to the
      app's own bookings.
    - If Google fails while booking, the booking still stands; the rep gets a notification to
      add a link themselves.
  - **Calendar view:** month, week and day views built in the app (no new calendar library),
    in IST, with the old list kept as a "List" view.
  - **Booking emails** gain a simple HTML layout, the Meet link and the manage link.
  - **"Booking session"** in the owner's list is read as: every booking creates a calendar
    event with its own meeting link (F26).
  - **Version 2.6.0** (MINOR): new features.

## D-043: Owner's list of 2026-11-03: events, reminders, booking sync, Calendly, backlogs, plans, reports

- **Date:** 2026-11-03 · **Status:** Accepted (owner's list of 12 points; "complete everything"
  without questions, see the standing preference)
- **Owner's requests:**
  1. "Meeting type" becomes "event" everywhere.
  2. Reminders by email to the person who booked, so email is always collected and comes first.
  3. The phone country shows "IN +91" once picked.
  4. The standard fields (name, email, company, phone, LinkedIn) appear on every new or edited
     event and can be made required or optional. No "* Required" line at the bottom.
  5. The Lumor logo on the booking pages.
  6. A required checkbox question said "Pick from the choices given" even when ticked.
  7. A booking didn't reach the calendar, notifications or email. The owner's email copy, and
     the Calendly integration instructions.
  8. Calendar filter aligned, no "Everyone", the signed-in rep by default. Reps schedule a
     meeting themselves, with To and CC recipients emailed.
  9. Today shows backlogs, and Snooze asks for a date. A backlog indicator on People and
     Companies. Team tab counters rechecked, with details behind each number.
  10. Plans: add and delete steps; "channel" becomes "task", with a Custom task and a custom
      template purpose; plans reach Today. No approvals: people create their own plans.
  11. Reports: choose who they're emailed to; see reports others sent you; a consolidated
      report (people and companies added, outreach, status, replies, conversions, no
      response, per rep) as a PDF with charts.
  12. Each event asks "online or in person" by default. After booking, the person only sees
      the confirmation and can only cancel or reschedule.
- **My choices:**
  - **Words:** in the app the rep sees **Events** (Calendar → Events, **New event**); a booking
    made from an event is still a **meeting**. The database keeps its names (`meeting_type`).
    The old address /calendar/meeting-types forwards to /calendar/events.
  - **Booking form fields (point 4):** every event has a **Booking form** section listing, in
    order: Work email, Your name, Company, Phone, LinkedIn profile, How to meet (online or in
    person), then the event's own questions. Email and name are always shown and required
    (email for the confirmation and reminders, the name for the record), so their switches are
    locked. The others each have **Show** and **Required**. Defaults for a new event: company
    shown and required, phone and LinkedIn shown and optional, how to meet shown and required.
    Existing events get the same defaults (so nothing they showed disappears). Up to 10 own
    questions as before.
  - **Online or in person (point 12):** online = Google Meet when the rep has Google connected,
    otherwise the event's meeting link. In person = the event's new **In-person address**; when
    it's empty, the confirmation says the rep will confirm the place. No Meet link is made for
    in-person meetings. When **How to meet** is hidden, every meeting is online.
  - **The checkbox bug (point 6):** choices are now matched ignoring spaces, case and accents
    on both sides, and a choice that isn't on the list (for example, a page opened before the
    event was edited) is dropped rather than refusing the booking. "Pick at least one" still
    applies when nothing valid is left. A browser test books with a required checkbox question.
  - **Why the owner's booking went nowhere (point 7):** the checkbox error stopped it from
    being saved, so there was nothing to show, notify or email. Booking emails also need
    RESEND_API_KEY and EMAIL_FROM on Netlify (checked on the QA list).
  - **Emails (point 7):** the owner's copy is used word for word (docs/email-templates/). Two
    new event fields fill it: **Name in emails** ("Lumor demo"; defaults to the event name)
    and **Note in emails** (the "To get the most from…" paragraph). A new Availability field,
    **Your title in emails** ("Co-founder, Lumor"), fills "With:". Reminders go **24 hours** and
    **1 hour** before, by the scheduled job that already runs every 15 minutes (now also for
    reminders); the 24-hour one only when booked more than a day ahead, the 1-hour one only when
    booked more than 2 hours ahead. They carry a **Choose a new time** link, so each booking now
    keeps its private manage code encrypted (AES-256-GCM, like Google tokens), not just its
    hash. Bookings made before 2.7.0 get reminders without that link.
  - **Booking sync (point 7, the owner's Calendly rules, applied to our own booking page too):**
    - Find the person by email, then by name + company, then by LinkedIn.
    - Found: log **Meeting booked** with the date, the meeting link and the answers; move them
      to **Meeting scheduled**; **pause their plan**; the meeting shows on Today that day.
    - Not found: create the person, owned by the event's rep (from Calendly: by the default
      Admin, as instructed), with a **Check details** flag shown on their page until someone
      clears it.
    - Cancelled: log it with the reason, stage back to **Replied**, **resume the plan**.
    - Rescheduled: one **Meeting moved** note, and Today's meeting date moves.
    - The rep's email uses the owner's copy, with **Open in Sales Hub** to the person's page.
  - **People without LinkedIn:** to create people from bookings, a person now needs **a
    LinkedIn profile or an email** (previously LinkedIn was required). The duplicate check
    still runs on LinkedIn when there is one, and on email otherwise.
  - **Calendly (new F27):** a webhook at /api/calendly/webhook for `invitee.created` and
    `invitee.canceled`, verified with CALENDLY_WEBHOOK_SIGNING_KEY (HMAC-SHA256, 5-minute
    window), each event handled once. A reschedule (Calendly sends a cancel marked
    "rescheduled", then a new booking) is one **Meeting moved**. The company comes from a
    booking question mentioning "company"; otherwise the email's domain (not for free email
    services, which read "Not given"). Setting up the webhook on Calendly's side needs a paid
    Calendly plan; the steps are in docs/deploy.md.
  - **Calendar page (point 8):** the person filter lines up with the view buttons; it lists
    the reps only, starting on the signed-in rep (Admins and reps alike can pick anyone).
  - **Schedule a meeting (point 8):** a button on the Calendar page. Title, date, start time,
    length, how to meet (Google Meet, in person, phone, or another link), place or link, **To**
    and **CC** email addresses (up to 20 each), and an optional message. It's saved as a
    meeting on the rep's calendar (with Google Meet when connected) and emailed to To with CC
    copied. Saved through a hidden per-rep "Scheduled meeting" event, so it works with
    teammates, reschedule and cancel like any other meeting. Linked to a person when the first
    To address matches one.
  - **After booking (point 12):** the confirmation page shows the success message, the details
    and the Join button, and only **Reschedule** and **Cancel**. The "add to calendar" buttons
    are gone: the email brings the invite.
  - **Logo (point 5):** the owner's logo (mark and wordmark) at the top of every public page and
    in the footer, and in the booking emails' header.
  - **Phone (point 6 of the form, point 3):** the closed country box shows "🇮🇳 IN +91"; the open
    list keeps full names.
  - **Today backlogs (point 9):** a new first section, **Backlog**: anything that was due on an
    earlier day and isn't done (a reply not answered, a meeting not marked held, a recap not
    sent, a nudge, a plan step, a withdraw), each with "due {date} · {n} days late". Today's
    own work follows in the usual sections. The old "Overdue steps" section is part of Backlog.
  - **Snooze (point 9):** Snooze asks for a date (Tomorrow, In 2 days, Next Monday, or pick
    one; up to 60 days). On that date the task comes back as due that day, not as a backlog.
    Plan steps snoozed to a date still respect the weekly touch limit.
  - **Backlog on People and Companies (point 9):** a red **Backlog** badge on the person's row
    and page, a "Backlog only" filter on People, and a Backlog count (people with a backlog) on
    Companies.
  - **Team tab (point 9):** the counters are the same rules as each person's My day: **Due
    today**, **Backlog**, **Meetings today** (calendar), **Done today**, **On active plans**,
    **Replies waiting over 1 day**. The zeros the owner saw were real: "Due today" left out
    overdue work, which now shows under Backlog, and calendar meetings weren't counted. Each
    number opens the list behind it.
  - **Plans (point 10):** steps could already be added, removed and moved; that stays, with
    clearer buttons. "Channel" reads **Task** in the builder. The task list gains **Custom**:
    type a name (for example "Send a case study"); a custom task works like Manual task, and
    names used before appear in the list for everyone. **Template purpose** gains **Custom** the
    same way (no template is picked for a custom purpose; the rep writes the message).
    **Saving a changed plan** asks whether to move the people already on it to the new version
    (their current step and due date stay).
  - **No approvals (point 10):** the Approvals page and the Propose buttons are gone. Anyone can
    create **Official** (the team's) or **Personal** plans, personas, account filters and
    templates; an Official item can be edited by its creator or an Admin. Proposals waiting at
    the upgrade stay as Personal items; their creator can switch them to Official. The `proposal`
    table and its history are kept (audit).
  - **Reports (point 11):**
    - **Email to:** the Make a report form takes teammates (ticked) and any other email
      addresses; Generate saves the report and emails it, with the PDF attached, to all of them.
      A saved report can be emailed again from its page.
    - **Shared with me:** teammates a report is sent to get a notification and can open it.
      Report history has **Made by me**, **Shared with me** and (Admins) **All**. Scheduled
      reports share with the Admins or reps they're sent to.
    - **Consolidated content:** a new first section, **Pipeline**, per rep and in total: people
      added, companies added, new outreach (people contacted for the first time), replied,
      converted, no response yet (contacted in the period, no reply so far), and where their
      people stand now (by stage).
    - **PDF with charts:** the PDF is now made by the app (jsPDF, a small library that runs on
      the server; this replaces D-039's print-only PDF), with charts for outreach per rep, the
      funnel and people by stage. **Download PDF** downloads it; the print view stays.
  - **Pushing:** each push to GitHub costs a Netlify deploy (see the credits note on 2026-11-03),
    so this work is committed after each step but pushed once, at the release.
  - **Version 2.7.0** (MINOR): new features.

## D-044: Today shows every person's next action until they're converted or lost (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Owner's request:** People showed five overdue next actions, but Today said "Nothing due".
  Today must list every person's follow-up until they're converted or lost: a next action that's
  due or overdue always shows (overdue ones stay until dealt with), and a person in an active
  stage with no follow-up date shows too, so nobody is forgotten.
- **Why it happened:** Today only read two next actions ("Hold meeting" and "Send recap"); any
  other next action ("Send message", "Call him…") was ignored unless the person was on a plan.
- **My choices:**
  - **Follow-ups due** (new section): any next action whose date is today or earlier, whatever
    its words, for people not converted, Paid, Active customer, Lost or Do not contact. Overdue
    ones go to **Backlog** like everything else (D-043).
  - **Needs a follow-up date** (new section, near the end): people in Contacted, Connected,
    Replied, Meeting scheduled, Meeting done, Proposal sent or Trial with no next-action date
    and nothing else on Today. (Prospects without a date are still covered by Stale leads.)
  - **Plans come first:** someone on an active plan follows the plan's dates (a step due, or
    waiting for acceptance). A **paused** plan (they replied) no longer hides them: their next
    action shows.
  - **Buttons:** **Set next follow-up** (what and when, today or later; audited) on both new
    sections, plus Snooze and Open. Logging what you did stays on the person's page.
  - The Team tab and the Backlog badges use the same rules, so they count these too.
  - **Version 2.7.1** (PATCH): a fix to Today.

## D-045: Owner's list of 3 November, round 2: plans, calendar, guests, Today meetings (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Owner's requests and my choices:**
  1. **Plan panel:** the Enrol/Switch button lines up with the plan dropdown.
  2. **Calendar badge:** the sidebar's Calendar number now means **meetings you have today**;
     notifications (including new bookings) live only on the bell. Meetings of 30 minutes or
     less show time and title on one line in the week and day views, so the title isn't cut.
  3. **Event links:** a new event gets a random 8-character **link code** (e.g.
     /book/somnath/k7m2q9xa) that never follows the name, so renaming an event keeps links that
     were shared. It can still be edited. Existing events keep their links.
  4. **Missing slots:** the slot rules match the weekly hours; times disappear because of
     Google Calendar busy times (any event marked Busy, including all-day ones), meetings and
     their gaps, and minimum notice. When Google can't be read, its busy times are ignored, so
     slots can come and go. Availability now has **Why some times are missing**: each of the next
     7 days with your hours, what took time out (and why), and the times offered per event, plus
     a warning when Google couldn't be read. On the booking page, days that can't be booked
     (past days, days without hours, full days) have a subtle red background and red text.
  5. **Meeting pop-up:** the Add button is just "Add". The dropdown ends with **Custom: any email
     address…** to add anyone (client, colleague) as a guest. Guests join the Google event
     (Google emails them) or, without Google, get our invitation with a calendar file; they're
     kept with the meeting's CC list, can be removed, and stay when it moves. The pop-up closes
     at once instead of waiting for the page.
  6. **Today:** **Your meetings** lists today's meetings and the next 7 days, each with **Join**
     (when there's a link) and **Details** (opens it on the calendar).
  7. **Plans:** no Archive and no approval leftovers. The seeded plans lose "(draft)" and become
     ordinary Official plans (migration 0015). Tabs: **All plans** (default), Official, **Made by
     me**. **Delete** replaces Archive: an unused plan is removed for good; a plan people have
     been on leaves every list and their live plans stop ("Plan deleted"), so timelines keep
     their history.
  - **Version 2.7.2** (PATCH).

## D-046: Email through a Gmail account, without buying a domain (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Owner's request:** send the app's emails without using lumor.tech and without buying a
  domain; a Gmail account is fine.
- **Why a change was needed:** Resend (D-023) only sends from a domain you own, and gmail.com
  can't be verified there.
- **My choices:**
  - **New option: Gmail.** The app sends through Gmail's mail server (smtp.gmail.com) with a
    Gmail **App Password**, using the nodemailer library (10.1.7, pinned). This is a stack
    change, recorded here.
  - New variables `GMAIL_USER` (the address) and `GMAIL_APP_PASSWORD` (the 16-letter app
    password, not the normal password). When both are set, Gmail is used. Otherwise Resend, as
    before, when `RESEND_API_KEY` is set. Without either, no emails (as before).
  - **From:** Gmail only sends as the account itself, so the sender is `EMAIL_FROM` when it uses
    that address, otherwise "Lumor <the Gmail address>". **Replies** still go to the rep
    (Reply-To), as with Resend.
  - Advice to the owner: use a separate Gmail account for the Sales Hub, not a personal one
    (prospects see the address). Gmail's limit (about 500 emails a day) is far above our use.
  - Everything else (calendar files, PDFs, CC) works the same.
  - **Version 2.7.3** (PATCH).

## D-047: Booking emails, the booking page in steps, taken times, missing slots (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Owner's findings and my choices:**
  1. **"Invitation from an unknown sender" with no content, from "Somnath Chakravarti":** that
     was Google Calendar's own invite, sent from the rep's Google account because we asked
     Google to email the guests (`sendUpdates=all`). Now Google never emails anyone
     (`sendUpdates=none`); Lumor's branded emails go instead, each with the calendar file
     attached (the host's own copy is in their Google Calendar). Google still keeps the event
     and its Meet link.
  2. **Subjects** start with the event's title, then the date: "Lumor demo: … · Wednesday 4
     November at 3:00 pm" (also moved, cancelled and invitations). The body keeps the owner's
     wording under a "You're booked" heading.
  3. **Sender name and avatar:** the sender is "Lumor <the Gmail address>" (D-046). The round
     picture in people's inboxes is the sending Gmail account's own profile photo, which the
     app can't set: the owner sets the Lumor icon (public/lumor-icon-512.png) as that
     account's photo. The icon is saved in the app as public/lumor-icon.svg.
  4. **The rep got no email:** booking emails were going nowhere (email wasn't set up, or was
     failing). Rep emails already go to each rep's own address (their booking-email address,
     or their login email), so they follow whoever's booking link was used. New: **Send me a
     test email** on Availability, which says how emails go out and, if sending fails, why
     (for example a wrong App Password).
  5. **Taken times:** booked meetings, meetings a rep schedules themselves and meetings they're a
     teammate on are never offered. New: after saving a booking the app checks again for any
     overlapping meeting in the same transaction and refuses the second of two people booking at
     once.
  6. **Missing slots:** the rules offer every start the hours allow, every 30 minutes (every 15
     for meetings of 20 minutes or less). Times go missing because of the minimum notice, a
     booked meeting, its **gap** (a 10-minute gap after a 12:00 meeting also hides 11:30 and
     12:30), Google Calendar busy times, or the day's limit. Now: new events start with **no
     gap**; the Availability report lists **every missing time with its reason**; and a switch
     on Availability lets a rep stop using Google busy times for booking (migration 0016,
     `calendar_profile.use_google_busy`, default on).
  7. **The booking page in steps (phone and desktop):** 1) the introduction (who, the event,
     how long, how to meet, the description) with **Choose a time**; 2) the day and time, with
     the **time zone at the top** (India Standard Time unless changed); 3) the details form.
  - **Version 2.7.4** (PATCH).

## D-048: No gaps; free times counted and taken times greyed; delete events; Online/Offline (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Owner's requests and my choices:**
  - **No gap between meetings at all:** the "Gap after" field is gone; every event's gap is set
    to 0 (migration 0017) and the slot rules ignore any saved gap.
  - **The booking page** shows, for the chosen day, how many times are available, and keeps
    **taken** times in the list, greyed out and crossed through (booked, a meeting, busy in
    Google, or the day's limit). Times inside the minimum notice aren't shown.
  - **Unavailable dates** are plain black instead of red.
  - **Delete an event** for good, after a confirmation that says it can't be undone (and how many
    upcoming meetings it has: they stay on the calendar). An event never booked is removed; one
    with meetings disappears from every list and its link stops working
    (`meeting_type.deleted_at`, migration 0017).
  - **Event cards** say **● Online** or **○ Offline**, and the button reads **Go online** / **Go
    offline**.
  - **Version 2.7.5** (PATCH).

## D-049: The person who books always gets an email; why 11:00 was missing (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Email:** Netlify had no email settings (no GMAIL_USER/GMAIL_APP_PASSWORD, no Resend key), so
  after D-047 switched Google's invites off, the person who booked got nothing. Now Google sends
  its own invite whenever the app can't send email, and stays quiet only when Lumor's emails are
  set up (they carry the invite then). Setting up Gmail (D-046) gives the branded emails and the
  rep emails.
- **11:00 missing every day:** with the owner's exact hours and bookings, the slot rules offer
  11:00 on every day (tested). The only other thing that removes times is the rep's **Google
  Calendar**: a busy event at or around 11:00 (for example a daily meeting), which with the old
  10-minute gap also removed 11:00 when something started at 11:30. Gaps are gone (D-048), taken
  times now show greyed out on the booking page, Availability's "Why some times are missing"
  names the reason for each time, and Google busy times can be switched off on Availability.
- **Version 2.7.6** (PATCH).

## D-050: One meeting, one Meet link (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Problem:** the rep and the person who booked joined different Google Meet rooms. Google makes
  the Meet link a moment after the event is created; while it was missing, the app fell back to
  the event's own saved online link and put that in the Google event (location and description),
  in the emails and on the calendar. So the Google invite had one link and other places another.
- **Rule:** when a meeting uses Google Meet, the Meet link Google made is the only link anywhere:
  the Google event (which every guest and teammate gets), Lumor's emails, the confirmation page,
  Today and the calendar. The event's own "online link" is never used for it. The app now waits
  up to about 10 seconds for Google's link; if it still isn't ready, places say "Google Meet (the
  link is in your calendar invite)" instead of showing a different link. Teammates and guests
  added later join the same Google event, so they get the same link.
- **Version 2.7.7** (PATCH).

## D-051: Meetings always open; same-day booking; Google busy times don't hide slots (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **Meeting window:** on the live site, closing a meeting waits for the page to update. Clicking
  the next meeting before that finished left the window "closed", so nothing opened (often
  noticed right after cancelling one, which makes the page slower). The window now opens for
  whichever meeting the address names. A browser test slows the page down to prove it. Also, if a
  pop-up disappears while open, the page can no longer stay frozen.
- **Same day:** new events have no minimum notice (0 hours), and every existing event was set to
  0 (migration 0018). Any time later today can be booked. Reps can still set a notice per event.
- **Google busy times:** the owner wants reps to see every time their hours allow, even when
  their Google Calendar has something then, and decide afterwards which meeting to keep. Google
  busy times no longer hide booking times: the switch on Availability is off for everyone and
  off by default. Meetings already booked in Lumor still can't be double-booked, so two clients
  never get the same time.
- **Booking page:** the dates now sit under their weekday letters.
- **Version 2.7.8** (PATCH).

## D-052: Nobody waits in the Meet lobby; iPhones don't zoom the booking pages (owner, 2026-11-03)

- **Date:** 2026-11-03 · **Status:** Accepted
- **What the owner saw:** the rep's Join button and the booker's Join button "opened different
  meetings". The screenshots show the same meeting code both times: one person was inside and the
  other was waiting in Google's lobby ("Please wait until a meeting host brings you into the
  call"). Google lets someone in without asking only when they're signed in with the exact
  address that was invited, so a booker on another account, or signed out, has to wait.
- **Rule:** after a booking's Meet is made, the app sets the meeting to **open** through the
  Google Meet REST API (`spaces.patch`, `config.accessType = OPEN`): anyone with the link joins
  straight away. This needs a new Google permission (`meetings.space.settings`) and the Meet REST
  API switched on in Google Cloud; reps connected earlier see a yellow note on Availability to
  reconnect. Without it, meetings work as before (the host lets people in). Only new bookings are
  opened.
- **iPhone zoom:** iPhones zoom in when a form box's text is under 16px, and stay zoomed on the next
  page, so the "You're booked" page looked cut off. Form boxes now use 16px text on phones,
  across the app.
- **Version 2.7.9** (PATCH).

## D-053: Meet links open to anyone, checked and shown (owner, 2026-11-04)

- **Date:** 2026-11-04 · **Status:** Accepted
- **What the owner saw (again):** the rep's laptop showed "Ask to join" and the person who booked
  was alone in the call, so it looked like two meetings. Both screenshots show the same meeting
  code (tsg-nbyh-xum). That meeting was booked before 2.7.9, so it was never set to open: the
  booker (invited with that exact Google account) went straight in, the laptop (signed in as
  another account, not the meeting's owner) had to knock, and nobody inside could let it in.
- **Owner's rule:** every meeting link must let anyone in, at any time (before or after the
  start), without asking and without a host.
- **What Google allows:** a personal Google account's meeting can be set to Open (Calendar's host
  controls), and apps can set it with the Google Meet REST API (`spaces.patch`,
  `config.accessType = OPEN`, permission `meetings.space.settings`, non-sensitive). Google
  Calendar's own API has no such setting, so the Meet REST API must be switched on in Google
  Cloud and each rep must reconnect once. This can't be done without those two steps.
- **What changes:** the app reads the setting back to confirm it's Open; saves it per meeting
  (`booking.meet_open`); shows it in the meeting window with the link as text and the host's
  Google account; notifies the rep (once, with the reason) when a Meet can't be opened; adds
  **Check Google Meet** on Availability (test meeting made, opened, checked and deleted; then
  upcoming meetings opened); and opens upcoming meetings when a rep reconnects Google. Meetings
  booked before this (like tsg-nbyh-xum) are opened by the check or the reconnect.
- **Version 2.7.10** (PATCH).

## D-054: The owner's list of 4 November (owner, 2026-11-04)

- **Date:** 2026-11-04 · **Status:** Accepted · **Version 2.8.0** (MINOR: a new feature, F28)
- **Today's meetings only:** Today lists only today's meetings (the next 7 days are gone; they're
  on the Calendar). The page refreshes itself every minute and when you come back to the tab, so a
  meeting booked or cancelled during the day shows up without reloading.
- **Company offices (F28):** a company has offices, one of them the main office; people can be
  linked to an office. Any rep can add an office; its owner, the company's owner or an Admin can
  edit it. "Added by" and "Owner" are always shown. When an office, person or company gets a new
  owner, the previous and the new owner are notified. Notifications reuse the existing "added" and
  "removed" kinds (kinds aren't shown in the app), so the notification table needs no rebuild.
- **Add company after Fill with AI:** the save was refused (for example "already exists") but the
  message showed at the top of the form, scrolled out of view, so the button seemed to do nothing.
  Messages now show next to the buttons, including any field that needs fixing.
- **Ask AI about a company (P10):** after Fill with AI (and when editing), the company form has a
  chat box: ask anything about the company, the AI searches the web and answers with sources; an
  answer can be added to the notes. Nothing is stored except what you add to the notes.
- **Remove a follow-up:** Today's follow-up, backlog, "needs a follow-up date", reply-deadline and
  "no activity" items get **Remove** (before Snooze), with a confirmation. It clears the next action,
  its date, the reply-by date and any snooze, and keeps the person off those lists until something
  new happens (new activity, or a new follow-up date). Replies, meetings and plan steps aren't
  affected. Audited (`person.follow_up_removed_at`).
- **Demo invitations in AI messages:** whenever a message invites the prospect to a demo, it gives
  the rep's own booking link (their first event that's online on Calendar → Events; else the team
  link) and offers the alternative: reply with a date and time that suits them and the rep will
  set it up. No other links, and no invented time slots. The guardrails change, so P01–P04 and P07
  get new versions.

## D-055: The owner's second list of 4 November (owner, 2026-11-04)

- **Date:** 2026-11-04 · **Status:** Accepted · **Version 2.9.0** (MINOR: new features, F29)
- **Anything logged clears a follow-up and its backlog:** a follow-up (and the backlog it becomes
  when it's late) counts as done once anything is logged on that person **on or after its date**,
  from Today or from their page: a call, a message, a reply, a meeting or a note. It leaves Today
  and the People and Companies backlog badges at once. Before this, logging a call kept the old
  date, so the backlog stayed. To tell "logged after the follow-up was set" from "logged before
  it", the person now records when the next action or its date last changed
  (`person.next_action_set_at`, migration 0021); a follow-up set again after a call counts from
  then. The same goes for an expired reply-by date (a follow-up after it clears the nudge). Someone
  worked on today with no next date isn't asked for one until the next day. Plan steps still move
  only when the step itself is done ("Is this step N?"), so the plan stays right.
- **Today shows only what's left:** a meeting leaves Today once its end time passes (the page
  refreshes every minute). Next.js keeps a page alive when you leave it and shows it again as it
  was; Today, People, Companies and the person page now fetch themselves again the moment you come
  back, so a follow-up set, a snooze or anything logged elsewhere shows straight away.
- **Companies and People lists:** A–Z by default. **Sort by**: name A–Z or Z–A, recent or oldest
  activity first, newest or oldest added first, backlog first (and most people first on
  Companies; next action date on People). New filters: on Companies **Needs action** (has a
  backlog, no activity in 30 days, active in the last 7 days, no people yet); on People
  **Activity** (active in the last 7 days, no activity in 30 days, nothing logged yet) and
  **Plan** (on a plan or not). Companies gain a **Last activity** column. The filter boxes moved
  into a slim bar (search, Sort by, a **Filters** button that opens them, and chips for what's
  on); every change applies at once. People's "Overdue" filter is now **Backlog (late work)**, the
  same rule as Today.
- **First message after a LinkedIn acceptance:** a one-click question in the AI chat on a person
  (F23): "They accepted my LinkedIn request: first message?" asks the AI to look at who they are
  and write a short, personal first message. It's a question the rep sends, so no prompt changes.
- **Voice typing (F29):** a mic button on the AI text boxes (the AI chat, Ask AI about this
  company, and Paste a whole conversation). The browser records; the server turns it into text
  with OpenAI's speech-to-text (gpt-4o-mini-transcribe, falling back to whisper-1), like other AI
  apps. Nothing is stored. It works in Chrome, Edge and Safari (iPhone too); the browser asks for
  the microphone once.
- **Follow-up in the conversation:** next to From me, From them and Note, a **Follow-up** choice
  sets the next action and its date (shown on Today that day, and as a backlog if it's missed),
  with an optional note added to the conversation. Owner or Admin, audited.

## D-056: Outreach Desk in the AI assistant panel (owner, 2026-11-04)

- **Date:** 2026-11-04 · **Status:** Accepted · **Version 2.10.0** (MINOR)
- **What:** the AI assistant panel on the person page becomes the Outreach Desk from
  docs/specs/outreach-desk.md, sections 4–9 only, fitted inside the panel: a chat-style thread
  (Who they are, notes, their replies, sent messages, instructions, AI drafts), Initiate, a
  composer with three modes (Their reply / Info about them / Ask AI), six channels and Dictate,
  draft cards with 2–3 options (Copy, Mark as sent or Mark as called, inline editing, placeholder
  block), and Summarise conversation. The spec's sections 2–3 beyond the panel (People status
  chips, replacing the page's timeline) are out of scope; the rest of the page is unchanged.
  The spec wins over the earlier F18/F23 panel text.
- **Replaces in the panel:** the AI chat (F23, P07) and Draft message from a template (P04).
  Old chats still show in the thread to the rep who wrote them (they were private).
- **Data, additive only (migration 0022):** `person.brief`, `user.job_title`,
  `activity.desk_channel`, `activity.subject`, `activity.from_draft_id`,
  `activity.option_index`, and a new `desk_entry` table for instructions and drafts. Instructions
  and drafts don't go in `activity` (as the spec suggests) because `activity.type` and
  `activity.channel` have fixed value lists in the database; new values would need the table
  rebuilt. The six desk channels are kept in `desk_channel`, and `channel` gets the nearest
  existing value (connection note → LinkedIn, InMail → InMail). No `thread_kind` column: the kind
  is worked out from type and direction, the same for old and new rows. No existing row is
  changed; old activities are mapped to thread entries for display only.
- **Same activity types:** Their reply → Reply received (pauses the plan, reply type from the
  AI); Mark as sent → Message sent or InMail sent (AI suggestion used, edit level against the
  option); Mark as called → Call (outcome Connected), as the conversation box logs it; a
  LinkedIn connection note → **Request sent with note** (owner's choice, as quick-log does, so
  the funnel counts it as a request). Drafts and instructions never count in the funnel.
- **Templates (owner):** the Official, Active templates matching the person's persona and the
  draft's purpose (Message 1, a follow-up, or the reply type's template) go into the prompt as
  style references after the writing rules. The first one is saved on the draft and carried to
  the activity on Mark as sent, so template stats keep counting.
- **AI:** a new prompt, P11 "Outreach Desk draft", with the spec's input order (knowledge, with
  08-ai-guardrails last; writing rules; booking link; templates; the person; the last 40 thread
  entries in the spec's transcript format; the task). Structured Outputs. Model
  `AI_MODEL_WRITING` (default gpt-5.4-mini), used for P11 only (the owner allowed gpt-5.4-mini in
  OpenAI just for this); other prompts keep their model. Output limit about 700 tokens of text;
  the hard limit is higher because the model's reasoning counts toward it. An output checker
  rejects banned phrases, speed or savings claims and upcoming feature names, retries once, then
  saves the draft with a red warning. Summarise (P03 v1.5) reads the same transcript format.
  Drafting runs as a server action (the app's pattern), not `POST /api/ai/draft`.
- **Owner's choices:** no daily AI cap; Dictate uses the existing OpenAI mic (F29), with the
  spec's fallback message where a browser can't record; the rep's title for sign-offs is asked
  once in the panel and saved on their user; the third mode is called "Ask AI" (the AI is
  OpenAI, not Claude).

## D-057: Reports you can shape, a daily sales report, follow-ups on People, Today by day (owner, 2026-11-04)

- **Date:** 2026-11-04 · **Status:** Accepted · **Version 2.11.0** (MINOR)
- **Report numbers now match the rest of the app** (the owner saw different numbers on Today and
  People):
  - **New outreach** uses Today's rule, shared by both (one function): each person the rep added
    in the period, sent a connection request to, or first contacted in any way (message, InMail,
    call), counted once. Today's "new people" bar uses the same rule, so a first message to
    someone already connected now counts there too. Before, the report counted only first
    contacts, so people added (and counted on Today) were missing.
  - **Replied** counts each person who replied in the period, or whose stage was moved to Replied
    in it, credited to the person's owner (it was whoever logged the reply).
  - **Converted** counts each person marked converted in the period, or moved to Paid or Active
    customer in the edit form (that logged a stage change but never counted). Deal value still
    counts once per company.
  - Saved reports keep their numbers (they're snapshots); make a new report to see the fix.
- **Choose what goes in a report:** each section (AI summary, Pipeline, Activity, Replies and
  outcomes, Plan adherence, Funnel, Plan performance, What happened) has **Include in report**.
  A section switched off stays on the page, greyed and folded, and is left out of the PDF, CSV,
  email and print. Saved on the report (`report_run.hidden_sections`).
- **Edit a report's numbers:** **Edit numbers** turns every number in the Pipeline, Activity,
  Replies and outcomes, Plan adherence, Funnel and Plan performance tables into a box. Changes are
  saved on that report only (`report_run.edits`, the original kept), never in the app's data;
  edited numbers are marked, rates are worked out again from edited counts, and **Undo all
  edits** goes back to the original. Downloads use the edited numbers. Who may: the report's maker
  or an Admin. Audited.
- **What happened (a daily sales report):** a new section listing, for the period, the companies
  added (by whom, when), the people added, and everything done with people: connection requests,
  messages (with their text), InMails, emails, calls, replies (with their text) and meetings, each
  with the rep, the person and their company. Up to 500 rows per list; the rest are counted.
  Reports made before this don't have it.
- **People:** the Activity filter gets **Active today**. The Next action column gets **Add
  follow-up** when there's none and **Edit** when there is (what and when); it saves like Set next
  follow-up on Today, so Today updates. Owner or Admin.
- **Today by day:** **Previous day** and **Next day** buttons go up to 7 days back and 7 ahead.
  A day ahead lists what's due that day (follow-ups, plan steps, trial check-ins, reply deadlines
  ending) and that day's meetings, so reps can prepare. A day back lists what was due that day and
  is still open, what the rep did that day, and that day's meetings. Today itself is unchanged.
- **Migration 0023** adds `report_run.hidden_sections` and `report_run.edits` (empty by default);
  nothing else changes.

## D-058: A simpler report with Events of the day, and Connection request on the person page (owner, 2026-11-05)

- **Date:** 2026-11-05 · **Status:** Accepted · **Version 2.12.0** (MINOR)
- **Include in report could not be switched back on:** fixed, with a test that switches a section
  off and on again.
- **Pipeline:** five headline numbers instead of charts: **New outreach**, **Follow-ups** (people
  already contacted before the period who were contacted again in it), **Responded** (people who
  replied or interacted back in the period; owner's choice 2a: anyone who replied, not only new
  outreach), **Demos scheduled** (was Meetings booked) and **Demos conducted** (meetings held).
  Then one table per rep: People added, Companies added, New outreach, Follow-ups, Replied,
  Converted. "No response yet", the outreach bar chart and "Where their people stand now" are
  gone.
- **Activity:** Connection requests, Messages, Emails, Calls, Calls connected (kept, owner).
  **Replies and outcomes:** unchanged.
- **Removed from reports:** Plan adherence, Funnel and Plan performance, on screen and in the PDF,
  CSV and email, for older saved reports too (their data stays stored). The Dashboard keeps its
  funnel.
- **Events of the day** (was What happened; "Events in this period" for longer periods): counts
  on top (companies added, people added, contacts, replies, meetings and demos), then company by
  company, each with the people who are new or had something happen in the period. A company or
  person added in the period gets a **New** pill, so a new company shows new people, and an
  existing company can show new people (pill) and existing people (no pill). Next to each person,
  a short summary: the facts from the data (when the connection request went out, since when
  you've been talking, messages each way, the stage, and the follow-up date if one is set) and,
  from the AI (new prompt P12), what we offered, what they said, the outlook and the next step
  (the follow-up if scheduled, else a suggestion). Written when the report is generated (owner's
  choice 1a) and saved with it. Up to 60 people get an AI summary (in parallel batches, so
  generating stays within the time limit); everyone gets the facts; if the AI is off or slow, the
  report is made with the facts only. The long list of every message is gone. Reports made before
  this keep their What happened list.
- **Connection request on the person page:** the conversation box gets **Connection request**
  first (before From me, From them, Note, Follow-up). It logs a Request sent, with the note if one
  is typed, so it counts in Activity, Today's new outreach and the funnel. When the person's plan
  is on its connection-request step, it asks "Is this step N of their plan?" (owner's choice).

## D-059: Downloads follow what's on screen, follow-ups default to tomorrow, loading feedback, My tasks (owner, 2026-11-05)

- **Date:** 2026-11-05 · **Status:** Accepted · **Version 2.13.0** (MINOR)
- **Downloads follow the Include in report choices:** the PDF and CSV links carry the sections
  switched off on screen (`?hide=…`), so a download always matches the page, even if it's clicked
  while a switch is still saving. Email waits until the switches have saved. While numbers are
  being edited, downloads wait for Save or Cancel. The saved choices still apply to anything
  opened later (email, schedules, the links without `?hide`).
- **Every entry comes with a next follow-up:** the conversation box (Connection request, From me,
  From them) has **Next follow-up**, set to tomorrow; it's saved with the entry (clear it for
  none). Before, logging a message cleared the follow-up date, so nothing was left to remind the
  rep.
- **Follow-up dates default to tomorrow:** the conversation box's Follow-up, Set next follow-up
  on My tasks, Add follow-up on People, and the Next action date when adding a person all start on
  tomorrow (IST), and can be changed. Editing an existing person keeps their date as it is, so
  saving another change never adds a follow-up by itself.
- **Loading feedback:** a spinning circle shows whenever the app is loading: on the page while it
  loads, at the top of the screen while moving between pages or applying filters, and on buttons
  while they work (as before).
- **My tasks:** the Today page is renamed **My tasks** (sidebar, page title, tabs). Its address
  stays `/`. Under the list, **What you logged today** (and **What you logged that day** on an
  earlier day) shows each person's follow-up date next to the log, ready to change; when none is
  set, **Set follow-up** offers tomorrow. It saves like Set next follow-up, so the list updates.
  Owner or Admin, as everywhere.

## D-060: A step's days are the follow-up after it; plans read the history; your own date goes first (owner, 2026-11-11)

- **Date:** 2026-11-11 · **Status:** Accepted · **Version 2.14.0** (MINOR) · Changes D-031/D-033
- **The follow-up after each step:** each plan step's days (`plan_step.wait_days`, shown as
  **Follow up after (days)**) are now how long after _that_ step the next one is due. Step 1 is due
  the day someone is put on the plan. After a connection request, the next step is due that many
  days after they accept. After the last step, the plan counts as finished once its days have
  passed. Before, each step's days counted from the step before it, so a 4-day follow-up on step 2
  delayed step 2 rather than step 3 (owner's report).
- **No data rewritten:** the stored numbers stay as they are (additive-only rule); they're read
  the new way. The seed plans for new installs are shifted one step so their timing is unchanged
  (Official Outreach: 2 → 4 → 7 → 10 days apart). Plans in use should be checked once on their
  plan page, which now says in words when each next step follows. People already on a plan keep
  the due date they have; the new rule applies from their next step.
- **Plan builder checks:** the guardrails (message 1–3 days after acceptance, growing gaps, weekly
  limit, 30-day limit) read the same timeline as before; guardrail 1 now points at step 1's
  follow-up. A new plan starts with step 1 = 2 days, step 2 = 3 days.
- **Placed from history:** putting someone on a plan (enrol or switch) reads what's already
  logged and starts them at the next step. A connection request is done by a request sent or
  accepted (or a LinkedIn message, which means they're already connected); a message step by any
  message sent; a call by a call; a task by a task done; steps are matched in order. The next step
  is due from the last matched touch plus that step's follow-up, never before today; a request not
  yet accepted waits for acceptance (withdraw date as usual). The time limit counts from today.
  Meeting follow-up plans read from the last meeting held; Trial and Onboarding from the last
  stage change. The plan's event line says "starting at step N of M". **Match step to history**
  on the Plan panel does the same for someone already on a plan (owner or Admin, audited).
- **Your own date goes first:** a follow-up date set on the person _after_ they were put on the
  plan (People, the conversation's Follow-up or Next follow-up, My tasks) overrides the plan's date
  until something is logged for it; the task on My tasks is still the plan's step, on your date.
  A date set before the plan gives way to it (the later decision wins). Logging a request or an
  acceptance on someone with an active plan no longer sets "Check acceptance" / "Send Message 1",
  since the plan sets those dates. On an active plan the conversation's **Next follow-up** starts
  empty ("the plan sets the next date"); a reply still defaults to tomorrow (the plan pauses).
  Snoozing a plan step also snoozes the person when their own date would show sooner.
- **Top of the person page:** **Next follow-up** (date and what: the plan step, or your note, with
  "ahead of the plan's date" when yours wins) and **Plan** (name, step N of M and its task, paused
  or waiting) show first, above the other details. The old Plan and Next action details moved
  there.

## D-061: One follow-up per person, kept in line with their plan (owner, 2026-11-13)

- **Date:** 2026-11-13 · **Status:** Accepted · **Version 2.14.1** (PATCH) · Changes D-060's
  "your own date goes first"
- **The bug:** the plan kept its next date on the enrolment, and the person kept their own
  follow-up date. The person page showed the plan's date (D-060), but My tasks' "What you
  logged" date, Set next follow-up, the People list and the person form read the person's own
  date, which applying or re-applying a plan never changed. So the two disagreed.
- **One follow-up:** while someone is on an active plan, the person's follow-up _is_ the plan's
  next step: the plan writes its date and "Step N of M: task" onto the person whenever it changes
  (enrol, switch, Match step to history, a step done, accepted, resumed, snoozed). Setting a
  follow-up anywhere (My tasks, the date beside a log, People's Add/Edit follow-up, the person
  form, the conversation's Follow-up or Next follow-up, the AI summary's Confirm next step) moves
  the plan's next step to that date too. The rep's own words stay beside the step ("Step 3 of 5:
  LinkedIn message · Send the deck").
- **Plans pausing or ending:** a pause, stop or finish clears the follow-up the plan wrote (one the
  rep wrote is kept). A reply still sets "Respond". Outreach logged outside the plan (an extra
  message, a call) leaves the plan's follow-up as it is.
- **People already on plans:** `npm run sync:followups` (run by the Netlify build after the
  migrations) brings each active plan and its person in line once: a follow-up the rep set after
  the plan last changed, and not in the past, wins and moves the plan; otherwise the plan's date
  is written onto the person. Each change is audited; running it again changes nothing.

## D-062: My tasks loads in a fixed handful of reads, and has three tabs (owner, 2026-11-17)

- **Date:** 2026-11-17 · **Status:** Accepted · **Version 2.14.2** (PATCH)
- **The bug:** My tasks hung on the live site. For each of the rep's people it read the database
  about seven times, one after another (the plan, its steps, templates, owner, company…). For 300
  people with 150 on plans that was 758 reads; locally it takes a tenth of a second, but every read
  to Turso is a network round trip, so on Netlify the page ran for minutes and was cut off. The
  page also refreshes itself every minute, and each refresh restarted the slow load.
- **The fix:** every person's plan is read together (`planStatesFor` in
  src/server/plans/enrolment.ts): one read each for enrolments, plans, steps, templates, owners
  and companies. My tasks now takes 13 reads however many people there are (a test checks it
  stays at 20 or fewer). The single-person page uses the same code, so both give the same answer.
  The automatic refresh no longer starts while the previous one is still loading.
- **Three tabs** on My tasks (owner's idea): **New outreach** (connection-request steps, invites
  to withdraw, people never contacted, and the daily new-people target), **Follow-ups**
  (everything that recurs: replies, plan messages, follow-ups, nudges, finished plans, Nurture),
  and **Calls** (call steps, follow-ups that say "call", and meetings to hold). Late tasks go on
  the tab they came from. Each tab shows its count; only the open tab is drawn. It opens on the
  first tab with something in it.

## D-063: Reports go by the date registered; Demos scheduled from the conversations; a simpler report (owner, 2026-11-17)

- **Date:** 2026-11-17 · **Status:** Accepted · **Version 2.15.0** (MINOR)
- **The owner's rule:** the date an action is registered for is the only truth. A follow-up typed
  in on 17 Nov for 13 Nov counts in 13 Nov's report and never in 17 Nov's; the same for replies
  and new outreach.
- **What was wrong:** activities were already stored with the date chosen, but three things still
  used the day something was typed in. (1) A person added today counted as today's new outreach
  even when their first contact was registered for an earlier day. (2) Events listed every person
  added in the period, and each person's facts line described their whole history ("First
  contacted 5 Nov · Talking since 11 Nov · 4 messages…"), so a one-day report showed earlier
  days. (3) A company added today for such a person showed as today's new company.
- **New outreach (people added)** is one number (owner: they are the same). A person counts once,
  on the day they first entered our outreach: their first contact ever (request, message,
  InMail or call), or, when they were added in the period and nobody contacted them before it,
  the day they were added. A connection request to someone already contacted is a follow-up now,
  not new outreach. Each person is credited to one rep: whoever added them in the period, else
  whoever first contacted them. My tasks' "new people today" bar uses the same rule
  (`newOutreach` in src/server/outreach.ts).
- **Follow-ups:** people contacted in the period who aren't new outreach in it, by the date
  registered. **Responded:** replies registered in the period (unchanged).
- **Demos scheduled:** each person, once, with a Meeting booked (or moved to Meeting scheduled) in
  the period, or whose conversation in the period sets up a demo for a later date, even a
  tentative one. The AI reads it (P12 1.1 returns `demoScheduled` and `demoDate`). When the AI is
  off, slow or over its 60-person limit, the app counts a message in the period that mentions a
  demo and a day or time (`mentionsDemo`). It is a new Pipeline column; older reports keep showing
  their meetings booked.
- **Events** list only the period: people who are new outreach in it or had something registered
  in it. Their facts are "New outreach: first contacted 13 Nov" (or "added …, not contacted
  yet"), "On the day / In this period: 1 connection request, 2 messages or calls from us, 1
  reply", "Demo scheduled: …", then stage and follow-up. P12 gets the PERIOD and a dated
  conversation that stops at the end of the period, without drafts. A new company is shown when
  it has someone in the period, or has nobody yet.
- **Removed (owner):** the Replies and outcomes table, and the counts row at the top of Events
  (companies added, people added, contacts, replies, meetings and demos), from the page, PDF, CSV
  and email. Old reports' saved `outcomes` switches are simply ignored.
- **Saved reports:** version 5. Reports made before keep their saved numbers; they only lose the
  removed tables on screen.

## D-064: Next.js security update 16.4.2 → 16.4.6 (owner, 2026-11-18)

- **Why:** Next.js 16.4.2 is affected by a published security advisory. Its build also stops with
  a "SecurityFatalError" when an AI agent runs it, which broke the browser tests' first run.
- **What:** `next` and `eslint-config-next` pinned to 16.4.6 (same major, no code changes), and
  `experimental.agentUpgrade: "security"` in next.config.ts, as the official `next upgrade
--agent=security` asks, so future agent upgrades stay security-only.
- **How it was checked:** done in a separate git worktree (owner's choice); format, typecheck,
  lint, 529 unit tests, the production build and 118 browser tests all pass. Released as the
  patch 2.15.1. No migration, so no Turso backup was needed.

## D-065: Outreach sprints: Sales Hub writes and logs, the rep clicks Send on LinkedIn (owner, 2026-11-18)

- **Why:** more LinkedIn sales (connection requests with a personal note, follow-ups, demos)
  without the ban risk. Tools that send for the rep (Expandi, HeyReach, Dripify, Waalaxy, Linked
  Helper, PhantomBuster…) break LinkedIn's User Agreement and get accounts restricted; LinkedIn has
  no API for sending requests or messages from normal accounts. The owner chose **assisted
  sending** with **Sales Navigator** (2026-11-13), and approved the plan on 2026-11-18.
- **What (F30):** People → **Add many** (up to 50 profile links pasted or from a CSV, each added
  like Add person). My tasks → **Start connection sprint**: your people never contacted, persona
  Tier 1 first, one card at a time, the note drafted ahead by the Outreach Desk (P11, unchanged),
  **Open profile**, **Copy note**, **Sent ✓**. **Start follow-up sprint**: requests waiting for
  acceptance (**Accepted** moves the plan), plan messages due, and Interested / Asking for details
  replies not answered (**Book the demo**, with the booking link the Desk already puts in).
- **Sent ✓ goes through the plan**, as a plan step or Mark as sent does: someone on no plan is put
  on Official Outreach first, so the request is its step 1 and the plan waits for acceptance. The
  connection request now keeps the note's text when done as a plan step (it kept only "with a
  note" before). The activity is credited to the AI draft (template stats, edit level).
- **Limits:** a note is 300 characters at most (LinkedIn's limit) and can't keep a `{placeholder}`.
  The weekly limit is 5 × the daily connection target (100 by default), checked on the server;
  no new setting, so no database change. The sprint offers the day's target left, within the week.
- **Sales Navigator lead links** (`linkedin.com/sales/…`) can't be matched to a profile, and every
  person needs a profile or an email (D-043), so Add many asks for the public profile link (in
  Sales Navigator: ⋯ → Copy LinkedIn.com URL).
- **Not done (later, optional):** reading LinkedIn's "accepted your invitation" and "new message"
  emails from Gmail to log acceptances and replies by themselves (Google treats Gmail read access
  as restricted; a decision for later). The server never opens LinkedIn pages.

## D-066: LinkedIn emails read from Gmail log acceptances and replies (owner, 2026-11-18)

- **Why:** the owner asked for the optional Release C of the outreach sprints plan (D-065): reps
  shouldn't have to click Accepted or paste replies by hand. LinkedIn emails the rep when someone
  accepts ("… accepted your invitation") and when someone messages them ("New message from …").
  Reading the rep's own email is within LinkedIn's rules: Sales Hub still never opens LinkedIn.
- **What:** a rep can **Connect Gmail** (follow-up sprint, or Calendar → Availability). Google's
  `gmail.readonly` permission is asked for only then, on top of the calendar permissions, with the
  same encrypted token (F26). Every 15 minutes (the existing scheduled job) and on **Check now**,
  Sales Hub asks Gmail only for emails from linkedin.com about invitations and messages since the
  last one it read (the first time, the last 7 days, up to 30 a run), and for each:
  - **Matches the person** by the profile links in the email (`linkedin.com/in/…`, compared with
    each person's normalised profile link), else by the sender's full name when exactly one of
    the rep's own people has it. Only the rep's own people are changed.
  - **Accepted:** logs Request accepted at the email's time through the plan (the next step is
    dated from that day, D-060), unless their last request event is already an acceptance.
  - **Message:** logs Reply received (LinkedIn, no reply type) with the message text from the email
    through the conversation (F18), so the plan, the follow-up ("Respond") and My tasks update as
    if the rep had typed it, unless the same words are already in the thread. LinkedIn's email can
    shorten long messages.
  - **Remembers every email** it read (`linkedin_email`: Gmail's id, kind, sender, result), so an
    email is never logged twice, and shows the latest 10 with what happened (Logged, Already
    logged, Not matched, Skipped). Each email read is audited.
- **Unanswered replies without a reply type** (as Gmail logs them) now also show in the follow-up
  sprint as **Answer the reply**, so they get a drafted answer; Interested / Asking for details
  stay **Book the demo**.
- **Google's rules:** `gmail.readonly` is a restricted permission. It works without Google's
  security review while the OAuth app is used by the team's own accounts (under 100 users; an
  "unverified app" notice may show on Google's screen) or is an Internal app on Google Workspace.
  The owner turns on the Gmail API and adds the permission to the consent screen once
  (docs/deploy.md). Disconnecting Google removes Gmail access too.
- **Also fixed:** deleting a person now also deletes their Outreach Desk drafts (they blocked the
  delete once a sprint had drafted for them).

## D-067: Claude connects to Sales Hub through an MCP server (owner, 2026-12-03)

- **Why:** the owner works with Claude (claude.ai, the desktop app, Claude Code, an "Outreach
  Desk" artifact) to research prospects and draft messages. That work lived beside Sales Hub
  and drifted from it. The owner wants **Sales Hub to be the single source of truth**: what
  Claude does is written to Sales Hub, and what the rep changes in Sales Hub is what Claude reads.
- **Why MCP:** the Model Context Protocol is how Claude connects to outside systems (claude.ai
  "custom connectors", the desktop app, Claude Code, artifacts). One endpoint
  (`/api/mcp`, Streamable HTTP, stateless so it runs on Netlify's serverless functions) serves
  all of them; no Claude-specific code.
- **Why Better Auth's MCP plugin:** claude.ai connectors need OAuth 2.1 (discovery, client
  registration, PKCE, rotating refresh tokens, 401 with `resource_metadata`). Sales Hub already
  uses Better Auth (D-010), whose `@better-auth/mcp` plugin is exactly that authorisation server,
  using our own users and login page. No second login system, no API keys to hand out. Upgrading
  better-auth 1.7.10 → 1.7.29 was needed for it (a patch-level upgrade; all tests pass).
- **Choices:**
  - Claude acts as the signed-in user, with the same `assertCan` checks and the **same server
    functions** as the app's buttons, so the plan, follow-ups, My tasks and reports stay right.
  - Only active users with an @lumor.tech email can allow access.
  - **Cadence:** a touch that breaks a cadence rule is refused with the rule and the next allowed
    date; Claude may override it only when the rep says so (the app's **Log anyway**, audited).
    Do not contact and Nurture can never be overridden. (Owner, 3 Dec.)
  - Claude may also create companies, create plans and put people on a plan (owner, 3 Dec).
  - Better Auth's web endpoints are mounted at `/api/auth/…` for the **OAuth endpoints only**;
    password sign-in stays in our Server Actions with the login lockout.
  - Client registration accepts only Claude's return addresses and localhost.
  - Every audit entry now records its **source** (`app` or `mcp`) and the client's name, through
    a request-scoped context, so no server function's signature changed.
  - Idempotency with `client_ref` on people, companies, activities, desk entries and plans;
    rate limit 60 calls a minute per user, counted in the database (serverless functions keep no
    memory).
  - Older MCP protocol versions are accepted so claude.ai works whichever version it speaks.
- **Data:** additive migration only (new nullable columns, new tables, new indexes). Production
  backed up before the deploy (docs/deploy.md).

## D-068: Claude can move the pipeline, not just log it (owner, 2026-12-04)

- **Why:** the owner runs Sales Hub through Claude. Claude could log activity but not do what
  the app's plan buttons do, so a connection request logged through Claude left step 1 of the
  plan due, and it sat in the backlog every day. The owner asked for the missing actions as MCP
  tools, #1 (complete a plan step) and #2 (Nurture) first.
- **Root cause fixed in `log_activity`:** in the app, logging a request, message or call for
  someone whose current plan step is that touch asks "Is this step N?" and Yes does the step.
  `log_activity` now does the same on its own: when the kind matches the current step of an
  active plan, it is logged **as that step** (the plan moves on; a request waits for acceptance).
  `as_plan_step: false` logs it as a separate touch, as before.
- **New tools (all through the same server functions, permission checks and audit as the app):**
  - `complete_plan_step` (the plan's **Done**): `outcome` `sent` (default: the step was done;
    logged now, or linked to the touch already logged for it), `skipped` (moved past it, nothing
    logged) or `waiting` (stays on this step until `follow_up_date`, e.g. waiting for a reply or
    an event). `waiting_for_acceptance: true` = the request is out and they haven't accepted:
    no task until `follow_up_date`. `follow_up_date` sets when the step comes back.
    A step that comes back on that date is a **check-in** task due on that date (late only from
    then), not "overdue since" its first date. The reason is kept on the enrolment
    (`plan_enrolment.check_in_note`, cleared by the next change to the plan).
  - `update_person.nurture_until`: Nurture until a date. An active plan pauses; touches are
    refused (as before for Nurture); My tasks shows nothing for them (no follow-ups, no nudges)
    until the date, then a **Nurture ended** check-in. `null` ends Nurture (the plan stays
    paused until `set_plan_step` or the app's Resume).
  - `set_plan_step`: put someone on step N (when real life moved things on), with its due date
    and optionally waiting for acceptance; resumes a paused plan.
  - `update_plan`: change one step (text, wait days, channels, purpose). Saved as a new version of
    the plan, like the editor; people on the plan move to it (keeping their step and date) unless
    `move_enrolled: false`. The cadence guardrails still check the plan.
  - `list_drafts` / `delete_draft`: the person's saved drafts (newest first, with which options
    were sent); delete one (audited; messages already sent keep their text).
  - `set_outreach_target`: today's (or a date's) new-outreach target, persona and account filter
    for a rep (yourself; Admins anyone). Stored per rep per day in a new `outreach_target` table;
    My tasks and `get_today` use it instead of the Playbook default for that day. New permission
    `outreach.target` (own; Admin for others).
- **Data:** additive migration 0026 (`plan_enrolment.check_in_note`, table `outreach_target`).

## D-069: Content Library inside Sales Hub, in five phases (owner, 2026-12-08)

- **Why:** the owner wants one library of tutorials, demos, decks and YouTube videos, interactive
  demos built by Claude and hosted by Sales Hub, and tracked share links whose engagement reaches
  the timeline, My tasks and the bell (PRD: docs/specs/content-library.md). Feature F32.
- **Phases:** five releases, 2.20.0 to 2.24.0, one push each. The owner approves each phase
  before the next starts (the PRD asks for it; it overrides "work without stopping" for F32).
- **Storage:** files live in **Netlify Blobs** (store `content`), not in the database (which keeps
  files of 5 MB at most, D-037; demo packages go to 30 MB). A small adapter (`src/lib/storage.ts`)
  writes to `data/blobs/` on a computer and in tests. New dependency `@netlify/blobs` (Netlify's
  own SDK; it brings Netlify's helper packages).
- **Uploads in pieces:** Netlify functions take about 6 MB per request, so the app and Claude send
  files in pieces of at most 2 MB (start → pieces → finish) through the same server functions.
  Finish puts the pieces together, checks and unpacks the file. New dependency `fflate` (small zip
  reader, no dependencies).
- **Naming:** the menu says **Content Library** (`/library`). Inside the code it's `content`
  (`src/server/content/`, permissions `content.view`, `content.share`, `content.manage`), because
  "library" already means Personas, Account filters and Templates (`library.*`).
- **Roles:** the PRD's "Member" is the User role. `content.manage` (create, edit, upload, retire,
  settings) is Admin only; viewing and sharing are everyone's.
- **"updated by Claude":** records keep the real user (`updated_by`) plus where the change came
  from (`updated_via`: app or mcp), shown as "Name via Claude", like the Audit Log (D-067).
- **IDs:** a counter per prefix (`content_counter`) so numbers are never reused, even when Claude
  supplies an ID out of order. Assets are retired, never deleted.
- **First upload makes a Draft Ready:** fewer clicks; Edit details can set it back to Draft.
- **Additive vs the CHECK lists:** "Content shared" and the new bell kinds need the `activity` and
  `notification` CHECK lists rebuilt (copy into a new table and swap, as in migrations 0005, 0008,
  0014). The owner approved it for Phase 3, with a Turso backup and before/after row counts.
  Phases 1, 2, 4 and 5 only add tables.
- **Owner's answers:** company logo once per company; Book a call → the rep's own booking link,
  else Settings → Content; "Content shared" as a card on person and company pages; per-link
  settings (mode, form, expiry, pin, note); retired assets keep their links working. Later (after
  Phase 5): move AI Resources' Sales resources decks into the Content Library.

## D-070: Content Library phase 2: preview links, first name only, measured frame (2026-12-08)

- **Previews before share links:** share links are Phase 3, so Phase 2's pages open with signed
  preview links made on the asset page (HMAC with the app's secret, 3 days, IDs and choices only,
  nothing stored or tracked). Phase 3's real links (10 characters, stored) use the same pages;
  Preview stays for reps to check a link.
- **First name only on public pages:** PRD §6.3 says to prefill the form from the person, but §12
  says public pages show nothing about the person beyond the first name. §12 wins: Name gets the
  first name, Company the company name, Email is never filled in.
- **No `style` attribute:** the player has to place the scaled screen, hotspots and callouts at
  sizes known only in the browser. It measures the frame and sets CSS variables from code
  (`element.style.setProperty`); the SCSS module does the rest. The markup keeps no inline styles.
- **Screens isolated:** package files are served only for the link's version, under the link
  (`/d/{token}/f/…`), with a `sandbox allow-scripts` CSP, in `sandbox="allow-scripts"` iframes.
- **pdf.js** (`pdfjs-dist`, Mozilla) for decks: the browser's own PDF viewer can't report pages,
  and on iPhone shows only the first page. Loaded only on deck pages.
- **Company logo:** one new column, `company.logo_path` (migration 0028, additive). Set by an Admin
  from a client asset's page; audited on the company.
- **End-screen answers and form entries aren't saved in Phase 2** (previews are never tracked);
  they're stored from Phase 3 (form) and Phase 4 (answers).
- **Book a call:** the sharing rep's first active booking event ("demo" in its name first), then
  Settings → Content's booking URL, then "We'll reach out shortly." For a preview, the rep is the
  person who made it.

## D-071: Reliable browser tests (2026-12-11)

The full `npm run test:e2e` sometimes took about 14 minutes instead of 4, and "add lead"
(v24) and "calendar booking" (v25, v26) timed out now and then. What was measured:

- **Not parallel workers:** the suite already runs one test at a time (`workers: 1`).
- **Not the Content Library tests:** v220 and v221 add about 24 seconds in all.
- **The laptop running out of memory:** on the 8 GB Mac, with Chrome tabs, Claude, Discord,
  WhatsApp, a video and the editor open, swap reached 5 GB and the load average 360. The run
  stalled for minutes and took 15.8 minutes; the same suite took 3.7 minutes when memory was free.
- **Clicks lost before a page was ready:** tests clicked straight after opening a page. On a
  slow machine React hadn't taken over yet, so the click did nothing and the test waited its
  full 60 seconds (v25 "Choose a time", v24 "Add person").
- **Forgotten windows:** about 50 test windows stayed open to the end of the run, each
  refreshing My tasks and the bell every minute, adding load exactly when the machine was slow.
- **A race in v26:** the month check counted meeting chips before deciding to go to the next
  month and could then pick a chip on the hidden month left behind.

Fixes: `e2e/fixtures.ts` makes every `page.goto` wait until the page is hydrated, and gives
`closeWindows`, which every spec file runs after its tests. v26 looks only at chips on screen.
Waits allow 20 seconds (was 10) and a test 90 seconds (was 60). A wait ends as soon as its
condition is true, so healthy runs are no slower. Close other heavy apps before a full run.

## D-072: Content Library phase 3: share links, tracking and Demo leads (2026-12-11)

- **One table rebuild for phases 3 and 4.** Migration 0029 rebuilds `activity` and
  `notification` (SQLite can't change a CHECK list in place) and adds every content kind at
  once: activities "Content shared", "Content opened", "Content completed", "Content form",
  "Content response" and "Content downloaded", and the bell kind "content". Phase 3 writes only
  "Content shared"; Phase 4 then needs no second rebuild. A Turso backup and row counts before
  and after are taken at the push (owner's decision 1).
- **Content activities aren't touches.** None of them clears a follow-up, empties a backlog,
  counts as outreach, or moves a plan. Only "Mark current plan step as done" in the Share panel
  completes a step (PRD §8.5, the plan-disruption rule).
- **Tracking isn't audited row by row.** Views, sessions, events and rate counters are
  measurements written by strangers' browsers, like login attempts. Writing an audit entry per
  heartbeat would bury the log. What a rep or Admin changes (links, switching off, lead
  actions) goes through requireUser → assertCan → change + writeAudit as always. A Demo lead
  made from a form is audited as a system action (no user).
- **Internal is decided on the server.** A visit counts as internal when the request carries a
  Sales Hub session cookie, or a valid preview signature; the browser's own claim is ignored.
- **Company-only and public links log no activity:** an activity needs a person.
- **Add to draft starts a new draft.** It writes a new Outreach Desk draft with the link, rather
  than editing an existing one, so a draft the AI wrote is never changed behind the rep's back.
- **End-screen answers are stored from Phase 3** (`content_end_response`), so nothing is lost
  before Phase 4 shows them.
- **Everyone can see and act on Demo leads** (like People): Promote, Link and Dismiss are
  audited.

## D-073: Viewer pages have their own link-preview card (2026-12-11)

The public viewer pages (`/d`, `/k`) inherited the app's description ("Lumor's internal sales hub
for LinkedIn prospecting."), which LinkedIn, WhatsApp and Slack show in the card under a link
sent to a prospect. Decision (owner's QC of phase 3):

- Viewer pages set all their own metadata (`src/lib/viewer-meta.ts`), never the app's:
  title "{Asset title} · Lumor"; description and og:description "A short walkthrough of Lumor,
  the AI-native research platform." (decks: "A deck from the Lumor team."); og:title = the
  title; og:image = the version's thumbnail (1600×900), else `public/lumor-share.png` (the
  Lumor logo on white, 1600×900); og:site_name "Lumor"; twitter:card summary_large_image.
  Image addresses are full ones, from BETTER_AUTH_URL.
- A bad, switched-off or expired link: title "Lumor", a general description, the Lumor image,
  no asset details.
- The card never names the person a link is for: it's the same for whoever opens it.
- Fetching the page or its thumbnail for a card is never tracked (only the page's script
  reports, and link previewers are refused as robots anyway).
- A test checks the viewer HTML never contains "sales hub" or "prospecting".
- Also: `create_share_links` says "Each person got a Content shared entry" only for people's
  links; company and public links say no entry is logged.

## D-074: Mobile number on the viewer form; question 4 as free text (2026-12-11)

Owner's changes after the phase 3 QC (v2.22.2):

- **Question 4** ("Do you use any other tools or processes alongside it?") is an optional text
  box, no checkboxes. The answer goes in `content_end_response.other_tools_text`;
  `other_tools` stays for answers from pages loaded before (a page open during the update still
  sends its checkboxes, and they are stored). Settings → Content no longer shows the Q4 option
  list; `content_settings.other_tool_options` is kept, not deleted.
- **Mobile number** is a fourth form field (off / optional / required) on links, assets,
  Settings → Content and Preview. The country list is searchable (name, code or dialling
  code), with flags; it starts from the browser's language region (en-GB → United Kingdom),
  else India. The page checks the number for that country (libphonenumber-js, already used by
  the booking page) and sends it in E.164 (+919876543210); the server checks it again and drops
  an invalid one. It is stored on `content_form_submission.mobile` and
  `content_demo_lead.mobile` (migration 0030, additive), never in the event log.
- **Stored settings without mobile** (every form setting saved before v2.22.2) read as mobile
  optional, the default, so existing links and assets ask for it without rewriting any row
  (`formConfigOf`). Exception: a setting with name, email and company all off ("no form") stays
  without a form. The Settings default the owner asked for (name, email, company required;
  mobile optional) was sent through Claude before the field existed, so only the first three
  were saved; mobile now reads as optional, which is what was asked.
- **Promote** puts the mobile in the new person's phone. **Link** fills the person's phone only
  when it is empty (audited on the person); a phone already there is never replaced.
- **Phone never matches or merges anyone.** Matching stays email-only (PRD §7.4).
- Demo leads show the number ("+91 98765 43210"); Claude's `list_demo_leads` returns it. The
  asset's Responses tab comes in phase 4 and will show it.

## D-075: Content Library phase 4: insights in the CRM (2026-12-11)

- **Milestones, not raw events, drive the CRM.** A new table `content_milestone` holds one row
  per link, rule and subject (first open, completed, form, response, download, lead). Inserting
  it is the single place that writes a timeline entry and a bell alert, so "once per rule"
  holds under retries, repeated visits and several browsers (unique index; insert or nothing).
- **Timeline entries are system entries** by the rep who made the link (the activity table
  needs a user), with no direction (events, like Content shared: never a reply, so the
  conversation never says "their turn" and Replies waiting is unchanged), audited with no user, like Demo leads (D-072). They are not
  touches. Company and public links make an entry only once a form names a known person.
- **Content follow-ups are computed, never stored.** My tasks reads them from visits each time;
  they live in their own section, outside `buildToday`'s plan rules, so a demo can never
  advance, complete or reschedule a plan or a follow-up (PRD §8.5, the plan-disruption rule).
  Only Done is stored (`content_suggestion_done`, audited), so a dismissed one stays gone.
  A suggestion also disappears once a real touch is logged for the person after the event,
  and after 7 days.
- **Funnel = furthest step per viewer.** The same rule the tracker uses for a visit's furthest
  step, taken across a viewer's visits, so the funnel always agrees with the raw events.
- **Responses show the mobile** from the same visit's form, else the viewer's latest form on
  that link (owner's request).
- **Edit expiry** is allowed to the link's maker and Admins (`content.link`), audited.

## D-076: Content Library phase 5: YouTube, update requests and sync with Claude (2026-12-12)

- **Process change (owner, 12 Dec):** Phases 2–4 count as accepted for now. Phase 5 is built and
  released without a stop, and the owner does **one combined QC** of Phases 2–5 afterwards. The
  "migrate Sales resources decks" follow-up stays parked until after that QC.
- **YouTube is a register, not an integration.** Playlists (`PL-001`) and videos (`VID-001`) are
  typed in (by an Admin or by Claude); nothing is read from YouTube's API. The video's YouTube
  ID is taken from its link (watch, youtu.be, shorts, embed, live). IDs come from the same
  counter as assets (prefixes PL, VID, UR), may be supplied by Claude, and are never reused.
- **Playlists and videos can be deleted** (PRD "full manual CRUD"), unlike assets, which are only
  retired. A deleted ID never comes back; the deletion reaches Claude through
  `list_content_changes` (read from the audit log), so its `youtube.md` can drop the row.
- **A video may sit in several playlists**, in its own position in each. Order is changed by
  dragging, with Move up / Move down buttons beside it for keyboards and phones. Playlists
  themselves are ordered the same way. Setting a playlist's videos replaces the whole list in
  one transaction and moves the playlist's `updated_at`, so a sync sees it.
- **The Library counts every video and playlist** (any status); the label adds how many are
  published / live.
- **Update requests:** anyone signed in raises one (`content.share`, like sharing); only Admins
  move it to in progress, done or dismissed (`content.manage`). **Done needs a version**: the
  one given, else the asset's current version. Screenshots are optional: at most 3 images
  (PNG, JPG or WebP, checked by their bytes), 2 MB each and 4 MB together, so one request fits
  Netlify's request limit both from the app and from Claude (base64). They are kept in Blobs
  under `content/requests/{request id}/` and open only for signed-in users. Claude sees their names and
  links, not the pictures.
- **Claude resolves; nothing resolves itself.** An upload whose change note names `UR-…` of the
  same asset gets `update_requests_named` back (with their status) so Claude resolves them, as
  PRD §8.8 says. The version row shows the named request as a link.
- **Bell:** a new request alerts every active Admin but the requester; done or dismissed alerts
  the requester (unless they did it). Kind `content`, which already exists, so the
  `notification` table is not rebuilt.
- **"Activity on the asset"** is the asset's Change history (audit), plus the Update requests
  tab; the `activity` table stays about people.
- **Optimistic concurrency everywhere a record already exists:** `upsert_asset`,
  `upsert_youtube_playlist`, `upsert_youtube_video`, `set_playlist_items`,
  `resolve_update_request` and `update_content_settings` accept `expected_updated_at`; when the
  record changed since, nothing is saved and `conflict: true` comes back with the current
  record. The app's edit forms send the time they were opened, with the same rule.
- **`list_content_changes`** (since a time, paged like `list_changes`): assets, versions,
  playlists (with their video order), videos, update requests, the settings, and deleted
  YouTube entries. Tracking data stays in Sales Hub (PRD §9).
- **Versions tab** gets the "Links pinned to this version" count PRD §8.2 asks for.
- Migration **0032** adds new tables only (`content_update_request`, `yt_playlist`,
  `yt_video`, `yt_playlist_item`); no existing table changes.
