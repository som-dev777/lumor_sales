# PRD — Lumor Sales Hub: Content Library, Tracked Demo Links & YouTube

**Version:** 1.0 · 8 Dec 2026
**Owner:** Somnath (product) · **Builder:** Cursor + Claude Code, in the Sales Hub repo
**App:** Lumor Sales Hub (`lumor-sales.netlify.app`)

---

## 0. Instructions for the coding agent (read first)

1. **Inspect the repo before planning.** Find the existing stack, database/ORM, auth, routing, UI component patterns, the MCP server and its tool definitions, the Activity / Timeline / Today / Plans / Notifications code. **Reuse those patterns.** Do not add a new framework, database or UI library unless nothing suitable exists — if so, propose it in the plan and wait.
2. **Plan the whole PRD, build it phase by phase** (Section 13). Stop after each phase, summarise what changed, list the QC checklist for that phase and **wait for approval** before the next phase.
3. **Migrations are additive.** Never drop or rename existing tables/columns. Existing people, companies, activities and plans must keep working unchanged.
4. Anything in this PRD that conflicts with how the repo already works → **flag it in the plan**, propose the closest fit, don't silently diverge.
5. Every new capability must also be reachable through the **Sales Hub MCP server** (Section 11). Claude operates the Sales Hub through MCP; the UI and MCP must hit the same service functions.
6. Product name is **Lumor** (never "Loomer"). US spelling in all user-facing copy.

---

## 1. Goal

Build a Supademo-style system inside the Sales Hub so the Lumor team can:

1. Keep **one global library** of everything made for sales: **Tutorials, Demos, Decks, YouTube videos & playlists** — with counts.
2. **Host interactive demos** (Guided + Autoplay) built by Claude, at the Sales Hub URL.
3. **Share content via unique tracked links** tied to a **person and/or company**.
4. **Track engagement** — opens, unique viewers, steps reached, completion, time, form entries and end-screen answers — and feed it into the existing **timeline, Today view and in-app alerts**.
5. Stay **in sync with Claude** (Project registry files `demos.md`, `decks.md`, `youtube.md`) through stable IDs and MCP tools.

## 2. Non-goals (v1)

- No video hosting (YouTube hosts videos). No YouTube API integration (manual + Claude sync only).
- No AI voiceover, no background music in demos. Text callouts only.
- No CRM integrations, no email/WhatsApp alerts (in-app only).
- No in-browser demo editor. Demos are built by Claude and uploaded as packages.
- No changes to `lumor.tech` or the Lumor product app. No custom domain in v1 (route lives on the Sales Hub domain).
- No "this demo is tracked" banner. (Only the one-line privacy note under the form — §6.3.)

## 3. Concepts & IDs

| Concept | Description | ID format |
|---|---|---|
| **Asset** | A library item | `TUT-001`, `DEMO-001`, `DECK-001` |
| **Asset type** | `tutorial` · `demo` · `deck` | — |
| **Scope** | `standard` (for anyone) or `client` (made for one company; has `company_id`) | — |
| **Asset version** | Uploaded package/file for an asset. Integer versions `v1, v2…` with a change note | — |
| **Share link** | Unique URL for one asset, tied to a person and/or company, or `public` | token, 10 chars, URL-safe, unguessable |
| **Viewer** | One browser/device (anonymous id), optionally identified via form | uuid |
| **Session** | One visit of a viewer to a link | uuid |
| **YouTube playlist / video** | Registry entries | `PL-001`, `VID-001` |
| **Update request** | "This demo needs updating" ticket on an asset | `UR-001` |

- Human-readable IDs (`DEMO-001`…) are **permanent, unique, never reused**, auto-incremented per type, and also accepted as a caller-supplied value via MCP upsert (Claude creates them in the Project registry first).
- Tutorials and Demos use the **same player and package format**; the type only changes library grouping and defaults.
- A client-scoped asset may reference a **base asset** (`base_asset_id`, e.g. "DEMO-001 for HCG" → base `DEMO-001`).

## 4. Data model (adapt names to repo conventions)

All tables get `created_at`, `updated_at`, `created_by`, `updated_by` (`user id` or `"claude"`).

- **content_assets**: `id (uuid)`, `asset_id (DEMO-001)`, `type`, `scope`, `company_id?`, `base_asset_id?`, `title`, `description`, `status (draft|ready|retired)`, `tags[]`, `current_version`, `default_mode (guided|autoplay)` (tutorial/demo only), `default_form_config (json)`, `estimated_minutes`, `notes`.
- **asset_versions**: `asset_id`, `version (int)`, `change_note`, `files (storage refs)`, `manifest (json, demos/tutorials)`, `step_count`, `uploaded_by`, `created_at`. Decks: `pdf_ref`, `pptx_ref?`, `page_count`.
- **share_links**: `token`, `asset_id`, `person_id?`, `company_id?`, `is_public (bool)`, `pinned_version?` (null = latest), `mode (guided|autoplay)`, `form_config (json)`, `expires_at?`, `is_active`, `created_by`, `created_at`, `note?`.
- **viewers**: `viewer_id`, `first_seen`, `last_seen`, `identified_name?`, `identified_email?`, `identified_company?`, `person_id?` (when matched).
- **view_sessions**: `session_id`, `token`, `viewer_id`, `asset_version`, `started_at`, `last_event_at`, `active_seconds`, `max_step_reached`, `completed (bool)`, `device (desktop|mobile|tablet)`, `ua`, `is_internal (bool)`, `referrer?`.
- **view_events**: `session_id`, `type`, `payload (json)`, `at`. Types in §7.2.
- **form_submissions**: `session_id`, `token`, `name?`, `email?`, `company?`, `at`.
- **end_responses**: `session_id`, `token`, `rating (1–5)`, `main_tool`, `main_tool_other?`, `features[]`, `other_tools[]`, `other_tools_text?`, `next_step?`, `at`.
- **demo_leads**: form submissions whose email didn't match a person — `name`, `email`, `company`, `token`, `status (new|promoted|dismissed)`, `promoted_person_id?`, `possible_duplicate_person_id?`.
- **update_requests**: `request_id (UR-001)`, `asset_id`, `notes`, `attachments[]`, `status (open|in_progress|done|dismissed)`, `resolved_version?`, `requested_by`, `resolved_by?`.
- **yt_playlists**: `playlist_id (PL-001)`, `title`, `url?`, `description?`, `status (planned|live)`, `sort_order`.
- **yt_videos**: `video_id (VID-001)`, `title`, `url?`, `youtube_id?`, `status (planned|scripted|recorded|uploaded|published)`, `publish_date?`, `duration?`, `source_asset_id?` (e.g. `TUT-003`), `description?`, `notes?`.
- **yt_playlist_items**: `playlist_id`, `video_id`, `position`.
- **content_settings** (singleton): `privacy_policy_url`, `feature_options[]` (end-screen Q3 list, editable), `tool_options[]` (Q2 list, editable), `other_tool_options[]` (Q4 list).

Storage for uploaded files: use what the repo already uses; if nothing exists, propose Netlify Blobs (or equivalent) in the plan.

## 5. Demo package format (contract between Claude and the Sales Hub)

Claude builds each Tutorial/Demo as a **zip package**. The Sales Hub serves it; the **player shell is owned by the Sales Hub**, the package is content only.

```
DEMO-001_v1.zip
├── manifest.json
├── screens/
│   ├── s01.html        # one desktop screen, self-contained (inline CSS/JS/SVG)
│   ├── s02.html
│   └── assets/…        # optional images/fonts referenced relatively
└── thumbnail.png       # 1600×900 library thumbnail
```

`manifest.json`:

```json
{
  "asset_id": "DEMO-001",
  "version": 1,
  "title": "From research question to findings",
  "canvas": { "width": 1440, "height": 810 },
  "estimated_minutes": 4,
  "chapters": [ { "id": "c1", "title": "Build a survey with AI" } ],
  "screens": [ { "id": "s01", "src": "screens/s01.html" } ],
  "steps": [
    {
      "id": "st01",
      "chapter": "c1",
      "screen": "s01",
      "screen_state": null,
      "hotspot": { "x": 980, "y": 120, "w": 160, "h": 44 },
      "callout": { "title": "Start with AI", "body": "Describe your research goal and Lumor drafts the full survey.", "placement": "bottom" },
      "advance": "hotspot",
      "autoplay_ms": 4500
    }
  ]
}
```

Rules:
- `canvas` is fixed 16:9 (default 1440×810). Hotspot coords are in canvas pixels; the player scales.
- Each screen renders in a **sandboxed iframe** (`sandbox="allow-scripts"`, no same-origin), sized to the canvas and scaled with CSS transform.
- `screen_state` (optional string): the player `postMessage`s `{ type: "lumor-demo:state", value }` to the screen iframe so one screen can show small state changes (e.g. text typed, panel open). Screens ignore unknown messages.
- `advance`: `hotspot` (click/tap the hotspot or Next) or `next` (Next only; no hotspot required → `hotspot` may be null and callout is centered).
- `autoplay_ms`: dwell time in Autoplay.
- Validation on upload: manifest schema valid, every `screen` exists, every step's `chapter` exists, hotspots inside canvas, IDs unique, `asset_id` matches the asset. Reject with a clear error list.
- Include a **test fixture package `DEMO-000`** (3 screens, 5 steps, 2 chapters, placeholder screens) in the repo for QC.

Decks: upload a **PDF** (required, used for the viewer) and optionally a **PPTX** (download). Either can be the download file; setting per asset.

## 6. Viewer experience (public pages)

Route: `/{prefix}/{token}` → e.g. `/d/x7k2p9a4bq` for tutorials/demos, `/k/{token}` for decks (or one route that switches on asset type — agent's choice). Pages are public (no login), `noindex, nofollow`, no Sales Hub chrome, Lumor branding.

### 6.1 Layout & mobile
- **Shell is fully responsive** (welcome, form, controls, end screen, error pages) — designed for phone and desktop.
- **Product screens are always desktop**: the canvas renders in a **16:9 frame**, scaled to fit, letterboxed (black bars) when the device is portrait — like a video.
- **Rotate button** (visible on touch devices): requests Fullscreen + `screen.orientation.lock('landscape')` (try/catch). Where unsupported (iOS Safari), show a dismissible overlay: "Turn your phone sideways for the best view" and enter fullscreen where possible.
- In portrait, controls sit below the frame; in landscape/fullscreen, controls overlay the bottom of the frame and auto-hide after 3s of no interaction.
- Hotspot tap area on touch devices expands to a **minimum 44×44 CSS px** effective target regardless of scale.
- Desktop: frame max width 1440px, centered on a neutral background.

### 6.2 Welcome screen
- Lumor logo; optional **co-brand** "Lumor × {client logo}" when the asset is client-scoped and has a logo uploaded (asset field `client_logo`). Otherwise Lumor only.
- Copy when the link is tied to a person (first name known):
  - H1: **"Hi {FirstName}, thanks for making time to explore Lumor."**
  - Body: "In about {N} minutes, see how your team goes from a research question to clear findings, with AI at every step."
  - Small link under the button: **"Not {FirstName}? Continue as a guest"** → switches to the generic copy and clears prefilled identity.
- Copy when no person (company link, public link, or after "Not {Name}"):
  - H1: **"Welcome to Lumor."** (company link: **"Welcome, {Company} team."**)
  - Body: "Take a {N}-minute walkthrough of the research platform customized to your team."
- Deck links use: H1 as above, body "Here's the deck we put together for you." / "Here's an overview of Lumor."
- **Mode chooser** (tutorial/demo only): two segmented options **Guided** ("Click through at your pace") / **Autoplay** ("Sit back and watch"); preselected from the link's `mode`.
- **Form** (if enabled — §6.3), then primary button **"Start the walkthrough"** (decks: **"View the deck"**).
- {N} = `estimated_minutes` from the manifest/asset.

### 6.3 Form (per-link config, defaults from asset)
- Fields: **Name**, **Email**, **Company** — each `off | optional | required`. Default: name required, email required, company optional.
- Prefill from the linked person/company where known.
- Email format validation; required fields block Start.
- Privacy line directly under the form (only when the form is shown):
  **"We'll use this to follow up about Lumor."** + link **"Privacy policy"** → `content_settings.privacy_policy_url`.

### 6.4 Player (tutorial/demo)
- Top bar (minimal): title, chapter menu (jump to chapter), progress "Step 4 of 18" + thin progress bar.
- Control bar: **Back**, **Play/Pause** (Autoplay), **Next**, **Guided ⇄ Autoplay toggle**, **Restart**, **Rotate** (touch only), **Fullscreen**.
- **Guided**: hotspot shows a pulsing ring; callout card anchored per `placement`, auto-flips to stay inside the frame. Advance on hotspot click/tap or Next. Back allowed.
- **Autoplay**: callout shows; an animated cursor glides to the hotspot and "clicks"; advances after `autoplay_ms`. Pause/Play. Any user click on Next/Back pauses autoplay at that step.
- **Mode toggle mid-demo** switches immediately **from the current step** (no restart). Logged as an event.
- Keyboard (desktop): → / Space = next, ← = back, P = play/pause, F = fullscreen, Esc = exit fullscreen.
- Callouts are text only (title ≤ 60 chars, body ≤ 180 chars recommended — validator warns, doesn't block).
- Preload the next 2 screens. Screen switch should feel instant (< 400 ms).
- Accessibility: focus-visible on all controls, aria-labels, callout is an `aria-live="polite"` region, contrast WCAG AA.

### 6.5 End screen (tutorial/demo)
Heading: **"Thanks for exploring Lumor."** Sub: "Two quick questions help us show you what matters most."

| # | Question | Type | Required |
|---|---|---|---|
| 1 | How useful was this walkthrough? | 1–5 stars | **Yes** |
| 2 | What's your main survey tool today? | Single select: SurveyMonkey · Typeform · Google Forms · Qualtrics · Other → **text field appears** ("Which tool?", required when Other) | **Yes** |
| 3 | Which of these would help your team most? | **Multi-select checkboxes** from `content_settings.feature_options`, min 1 | **Yes** |
| 4 | Do you use any other tools or processes alongside it? | Multi-select (same tool list minus the Q2 pick + "Excel / Google Sheets" + "In-house tools" + "Research agency") + optional free text | No |
| 5 | What would you like to do next? | Single select: Book a call · Run my first study free · Just exploring for now | No |

Default `feature_options` (editable in Settings):
Build a survey with AI · Visual Logic Map & branching · Quotas · A/B testing · Multi-language surveys · Cohorts · Intercepts (bring your own panel) · Panel access through our partners · Screen & audio recording with transcription · AI results & reports · Team collaboration & comments

Submit → thank-you state: **"Thank you, {FirstName|there}."** + CTA matching Q5:
- Book a call → button "Book a call" (URL from settings `booking_url`; if empty, show "We'll reach out shortly.")
- Run my first study free → "We'll set up your first study. Expect a note from us soon."
- Just exploring / skipped → button "Visit lumor.tech" (`https://lumor.tech`)
Plus "Watch again" link.

If the viewer closes before submitting, nothing is lost — progress events are already recorded.

### 6.6 Deck viewer
- Renders the PDF page by page (pdf.js or equivalent), swipe/arrow navigation, page counter, fullscreen, responsive.
- **Download** button (PDF or PPTX per asset setting). Works on mobile.
- Tracks open, pages viewed, time, download (§7.2). Form gate per link like demos. No end-screen questions for decks in v1.

### 6.7 Error states
- Inactive/expired link: "This link is no longer active. Reach out to the Lumor team for a fresh one." + lumor.tech link.
- Retired asset: link keeps working on its last version unless the link is deactivated.
- Load failure: retry button; never a blank page.

## 7. Tracking

### 7.1 Counting rules
- **Open** = the page's JS ran and the welcome screen was visible ≥ 2 s (Page Visibility API), plus user-agent not a known bot/link-preview crawler (LinkedInBot, WhatsApp, Slackbot, facebookexternalhit, Twitterbot, Googlebot, etc.). A plain server fetch with no JS beacon never counts.
- **Viewer** = anonymous `viewer_id` stored in a first-party cookie + localStorage. New browser/device = new viewer.
- **Identified viewer** = viewer who submitted the form.
- **Session** = a visit; a new session starts after 30 min of inactivity.
- **Active time** = heartbeat every 15 s only while the tab is visible.
- **Completed** = reached the last step (tutorial/demo) or last page (deck).
- Show per link: **Opens · Unique viewers · Identified viewers (names) · Max step reached · Completed · Total active time · Last opened**.

### 7.2 Events
`open`, `start` (mode), `step_view` (step id, index), `chapter_jump`, `mode_switch` (from, to, at step), `pause`, `resume`, `restart`, `rotate`, `fullscreen`, `complete`, `form_submit`, `end_submit`, `cta_click` (which), `heartbeat`, deck: `page_view` (n), `download` (format).
Events are batched and sent with `navigator.sendBeacon` on page hide. Endpoint validates token and rate-limits per IP/token.

### 7.3 Internal visits never count
- If the visitor has a **logged-in Sales Hub session** on the same origin → session `is_internal = true`.
- The **Preview** button opens the link with a short-lived signed preview param → `is_internal = true` even if not logged in.
- Internal sessions are stored (for debugging) but **excluded from every count, alert, timeline entry and Today item**.
- Internal pages show a small pill: **"Internal preview — not tracked"**.
- **Recording mode** (internal only, from Preview menu): `?record=1` → hides welcome, form, controls and end screen; canvas fills the window at exact 16:9; keyboard controls still work. Used to screen-record YouTube tutorials.

### 7.4 Identity matching (respect the name-collision rule)
On `form_submit`:
1. **Email exactly matches an existing person** → attach viewer + session to that person (and their company).
2. Else → create a **Demo lead** (`status: new`). If the name matches an existing person but email doesn't, set `possible_duplicate_person_id` — **never auto-merge on name**.
3. Demo leads page: **Promote to person** (creates person with source "Demo form", links/creates company after confirming), **Link to existing person**, **Dismiss**.
4. Company match is by normalized name and only suggested, not auto-applied, for leads.

## 8. Sales Hub UI

### 8.1 Content Library (new main nav item "Library")
- **Summary row:** Tutorials n · Demos n (standard / client) · Decks n (standard / client) · YouTube videos n · Playlists n. Second row (date range selector, default last 30 days): links created · opens · unique viewers · completions · avg rating.
- **Tabs:** Tutorials · Demos · Decks · YouTube.
- **List (tutorial/demo/deck):** thumbnail, ID, title, scope badge (Standard / "Made for {Company}"), status, version, tags, links sent, opens, completion %, avg rating, updated. Filters: scope, company, status, tags; search.
- Actions (admin): **New asset**, **Upload new version**, **Edit details**, **Retire**. (Members: **Share**, **Preview**.)

### 8.2 Asset detail page
- Header: ID, title, scope, status, version, **Preview** (opens internal preview), **Share**, **Update demo**.
- Tabs:
  - **Overview** — details, defaults (mode, form config), client logo (client scope), base asset link, notes.
  - **Shares** — every link: person, company, created by/date, mode, opens, viewers, identified names, max step, completed, rating, status; row actions: **Copy link**, **Preview**, **Deactivate**, **Edit expiry**.
  - **Analytics** — step funnel (viewers reaching each step, drop-off highlighted), completion rate, avg active time, mode split, device split, rating distribution, Q2 tool distribution, Q3 feature votes, Q5 next-step split. Decks: pages-reached funnel and downloads.
  - **Responses** — table of end-screen responses with viewer/person.
  - **Versions** — version list with change notes, uploaded by/date; "Links pinned to this version: n".
  - **Update requests** — open/closed requests.

### 8.3 Share flow ("Share content")
Entry points: **Person page**, **Company page**, **Asset detail page**, **multi-select people list**.
1. Panel with tabs Tutorials / Demos / Decks. Items **made for this company** appear first, then Standard. Only `ready` assets are listed. Multi-select allowed.
2. Settings (prefilled from asset defaults, editable per link): mode (tutorials/demos), form config (3 fields × off/optional/required), expiry date, pin to current version (toggle, default off), internal note.
3. Target: person (→ company inferred) / company only / public link.
4. **Create links** → one link per asset per target. For each: **Copy**, **Preview**, **Add to draft** (inserts the URL into a new or existing outreach draft for that person, using the existing drafts feature).
5. Checkbox **"Mark current plan step as done"** (unchecked by default) → completes the person's current plan step through the existing plan-step logic.
6. Logs an activity on the person and company: kind `content_shared`, with asset ID/title and link.
Multi-select people → one link per person per asset; one activity per person.

### 8.4 Person & Company pages
- New tab **"Content shared"**: asset, link, shared date/by, opens, viewers, max step/total, completed, rating, next-step answer, last opened. Company tab aggregates all its people + company/public-targeted links + client-scoped assets for that company.
- Timeline entries for: shared, first open, completed, form submitted, end response (with rating + next step), deck downloaded. Aggregate noisy events — **no per-step timeline entries**.

### 8.5 Today view & alerts
- **In-app notifications** (existing notification system if present; else a bell with unread count): first open of a link, completed, end response submitted (show rating + next step), form submitted by an unknown viewer (new lead), deck downloaded.
- **Today items** (suggestions, never automatic plan changes):
  - "**{Name}** chose *Book a call* on {Asset}" — high priority, same day.
  - "**{Name}** completed {Asset}, rated {n}★ — follow up" — next day.
  - "**{Name}** stopped at step {x} of {y} on {Asset} — follow up" — 24 h after last activity with no completion.
  - "**{Name}** opened {Asset} {n} times" — when opens ≥ 3 and multiple viewers (likely shared internally).
- Demo activity **must not auto-advance or auto-complete plans** (plan-disruption rule). Only the explicit checkbox in §8.3 completes a step.

### 8.6 Demo leads (sub-page of Library or People)
List of leads with source asset/link, name, email, company, date, possible duplicate flag; actions per §7.4.

### 8.7 YouTube section (Library → YouTube tab)
- Playlists list (ordered) with video count; playlist detail shows ordered videos (drag to reorder).
- Videos list: ID, title, status, playlist(s), publish date, source asset (links to the tutorial), URL (opens YouTube).
- Full manual CRUD for playlists and videos (admin), status changes inline.
- Summary counts feed the Library summary row.

### 8.8 Update demo flow
- **Update demo** button on asset page → modal: "What changed?" (text, required) + attachments (screenshots, optional) → creates `UR-xxx` (status `open`), activity on the asset.
- Claude picks it up via MCP, rebuilds, uploads a new version with `change_note` referencing `UR-xxx`, and resolves the request.
- Asset page shows an "Update requested" badge while any request is open.

### 8.9 Settings → Content
Privacy policy URL, booking URL, Q2 tool options, Q3 feature options, Q4 options, default form config, default mode. Admin only.

### 8.10 Permissions
- **Admin:** create/edit/retire assets, upload versions, settings, YouTube CRUD, resolve update requests, deactivate any link.
- **Member:** view library, share, preview, raise update requests, deactivate own links, view analytics.

## 9. Sync model with Claude (Project registry files)

- Claude keeps `demos.md`, `decks.md`, `youtube.md` in the Lumor Project. Every asset/playlist/video has the same permanent ID in both places.
- **Both sides can edit** asset details and YouTube entries. Conflict handling:
  - Every record exposes `updated_at` + `updated_by`.
  - MCP upserts accept optional `expected_updated_at`; if the record changed since, return **409-style conflict** with the current record (no write).
  - Claude's "sync" = pull changes (`list_content_changes since`) → reconcile Project files → push upserts with `expected_updated_at`.
- Tracking data (links, sessions, responses, leads) lives **only in the Sales Hub**; Claude reads it via MCP.

## 10. Copy reference (all strings in one constants file for easy editing)

Welcome, form, privacy line, end screen, thank-you and error copy exactly as in §6. Buttons: "Start the walkthrough", "View the deck", "Continue as a guest", "Submit", "Watch again", "Book a call", "Visit lumor.tech", "Download".

## 11. MCP tools to add (Sales Hub MCP server)

Follow the existing tool naming/arg conventions in the repo. All return the IDs and `updated_at`.

| Tool | Purpose |
|---|---|
| `get_library_summary` | Counts per type/scope + activity totals for a date range |
| `list_assets` | Filter by type, scope, company, status, tag, search |
| `get_asset` | Asset + versions + share summary + open update requests |
| `upsert_asset` | Create/update by `asset_id` (caller may supply ID), with `expected_updated_at` |
| `start_asset_upload` → `upload_asset_chunk` → `finish_asset_upload` | Upload a demo zip or deck PDF/PPTX as base64 chunks (≤ 2 MB per chunk, ≤ 30 MB total); finish validates (manifest checks per §5), creates the new version with `change_note`, returns errors if invalid |
| `retire_asset` | Set status retired |
| `create_share_links` | asset_ids[] × target (person_id / company_id / public), mode, form_config, expiry, pin_version, mark_plan_step_done, note → links + preview URLs; logs activities |
| `list_share_links` | By asset / person / company / since |
| `deactivate_share_link` | — |
| `get_link_stats` | Opens, viewers, identified viewers, max step, completed, active time, last opened, responses |
| `list_content_activity` | Non-internal engagement events (aggregated) since a timestamp, optionally by person/company |
| `list_end_responses` | By asset / person / since |
| `list_demo_leads` / `promote_demo_lead` / `link_demo_lead` / `dismiss_demo_lead` | Lead handling per §7.4 |
| `create_update_request` / `list_update_requests` / `resolve_update_request` | Update flow per §8.8 |
| `upsert_youtube_playlist` / `upsert_youtube_video` / `set_playlist_items` / `list_youtube` | YouTube registry |
| `list_content_changes` | Assets, versions, YouTube, update requests changed since timestamp (for two-way sync) |
| `get_content_settings` / `update_content_settings` | Settings §8.9 |

Also extend the existing `list_changes` / `get_today` / `get_person` outputs to include content shares and engagement where it fits the existing shape.

## 12. Non-functional requirements

- Public viewer pages: first meaningful paint < 2 s on 4G; screen switch < 400 ms; viewer bundle kept small (no Sales Hub app bundle on public routes).
- Tokens unguessable (≥ 10 chars from a 62-char alphabet); public routes never expose other links, person data beyond the linked first name, or internal notes.
- Event endpoint: token validation, rate limiting, payload size limits; reject events for inactive/expired links.
- Sandboxed iframes for package screens; packages cannot access the Sales Hub origin, cookies or APIs.
- Uploaded files size-limited and type-checked (zip, pdf, pptx, png/jpg/svg inside zips).
- Works on latest Chrome, Safari (macOS + iOS), Edge, Firefox; Android Chrome.
- Light theme UI consistent with the existing Sales Hub design. Public viewer uses Lumor branding (primary #3D5DFD on white; Inter).
- All new UI states: empty, loading, error.

## 13. Build phases & QC gates

Stop after each phase for review.

**Phase 1 — Library foundation**
Data model (assets, versions, settings, IDs), file storage, Library page with summary + tabs + list, asset detail (Overview, Versions), create/edit/retire, deck upload (PDF/PPTX), demo zip upload with manifest validation, `DEMO-000` fixture, MCP: summary, list/get/upsert/retire assets, chunked upload, settings.
*QC:* upload DEMO-000 and a sample PDF via UI **and** via MCP; invalid manifest shows clear errors; counts correct; IDs auto-increment and accept supplied IDs; existing app unaffected.

**Phase 2 — Player & deck viewer**
Public routes, welcome screen (all copy variants), form + privacy line, player (Guided, Autoplay, toggle mid-demo, chapters, keyboard, preload), 16:9 frame + letterbox + rotate/fullscreen, end screen with 5 questions and Other field, thank-you CTAs, deck viewer + download, error states, internal preview pill, recording mode.
*QC:* DEMO-000 end-to-end on desktop Chrome/Safari, iPhone Safari (portrait + landscape), Android Chrome; toggle mid-demo resumes at same step; required questions enforced; Other text appears/required; hotspots stay aligned at every size; no console errors.

**Phase 3 — Sharing, tracking & identity**
Share links + share flow from person/company/asset/multi-select, Copy / Preview / Add to draft, optional plan-step completion, activities, event pipeline + counting rules + bot filtering + internal exclusion, viewers/sessions, form submissions, identity matching, Demo leads page.
*QC:* open a link from a logged-out browser → counted; from logged-in Sales Hub → not counted; Preview → not counted; paste link into LinkedIn/WhatsApp preview → not counted; same link on two devices → 2 viewers; email of existing person → attached; unknown email → lead; name-only match → flagged duplicate, not merged.

**Phase 4 — Insights in the CRM**
Shares/Analytics/Responses tabs, step funnel, Library activity row, Person/Company "Content shared" tabs, timeline entries, notifications, Today items, MCP stats/activity/responses/leads tools, extend `get_today`/`get_person`/`list_changes`.
*QC:* funnel numbers match raw events; Today items appear per rules and never change plans; alerts fire once per rule.

**Phase 5 — YouTube, update requests & sync**
YouTube CRUD + reorder, update request flow, `list_content_changes`, optimistic concurrency on all upserts, remaining MCP tools.
*QC:* create playlist/video in UI and via MCP; conflicting upsert returns conflict with current record; update request → new version via MCP → request resolved and linked.

## 14. Acceptance criteria (overall)

- A standard demo can be uploaded by Claude via MCP, shared to a person in ≤ 3 clicks, opened on a phone, and the person's engagement + answers appear on their timeline, the asset analytics and Today — with internal previews excluded.
- Library summary shows accurate counts of all content types.
- Every UI action has an MCP equivalent and vice versa.
- No existing Sales Hub feature regresses.
