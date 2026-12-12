# F32: Content Library (tutorials, demos, decks, YouTube) and tracked demo links

- **Priority:** P1 · **Release:** v2.20.0 (Phase 1) → v2.24.0 (Phase 5) · **Status:** Phase 5 built (2.24.0); one combined owner's QC of Phases 2–5 to come
- **Spec:** [docs/specs/content-library.md](../specs/content-library.md) (PRD v1.0, 8 Dec 2026, word for word)
- **Decisions:** D-069 (Content Library: storage, uploads, naming, phases), D-070, D-072–D-076, D-067 (MCP connector),
  D-068 (pipeline tools), D-043 (no approvals)

## Why

The Lumor team makes tutorials, interactive demos, decks and YouTube videos for sales, and they
lived in different places with no counts and no way to see who opened what. The Content Library
keeps **one list** of everything, hosts interactive demos that Claude builds, gives every share a
**tracked link** tied to a person or company, and feeds what viewers do into the timeline, My
tasks and the bell. Claude works the library through the Sales Hub connector (F31), with the same
permanent IDs (`DEMO-001`) as its Project registry files (`demos.md`, `decks.md`, `youtube.md`).

## Phases (each one is a release; from Phase 5 the owner does one combined QC at the end, D-076)

| Phase | Version | What                                                                                                                      | Status              |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1     | 2.20.0  | Library foundation: assets, versions, IDs, file storage, Library page, asset page, uploads, settings, DEMO-000, MCP tools | Done (QC ✓)         |
| 2     | 2.21.0  | Public player and deck viewer (`/d/{token}`, `/k/{token}`), welcome, form, end screen, preview, recording mode            | Done (QC ✓ desktop) |
| 3     | 2.22.0  | Share links and the Share panel, tracking, viewers and sessions, identity matching, Demo leads                            | Done (QC ✓)         |
| 4     | 2.23.0  | Shares / Analytics / Responses tabs, "Content shared" cards, timeline entries, bell alerts, My tasks suggestions          | Done (combined QC)  |
| 5     | 2.24.0  | YouTube playlists and videos, update requests, two-way sync with Claude                                                   | Done (combined QC)  |
| Later | —       | Move the existing **Sales resources** decks (AI Resources) into the Content Library, so decks live in one place           | Parked until QC     |

## Owner's decisions (8 Dec 2026)

1. The `activity` and `notification` tables are rebuilt in Phase 3 to add the new kinds
   ("Content shared", content alerts), with a Turso backup and before/after row counts.
2. Files are kept in **Netlify Blobs** behind a storage adapter (locally: `data/blobs/`).
3. The menu item is **Content Library** (page `/library`). Inside the code everything is called
   `content`, because "library" already means Personas, Account filters and Templates.
4. One push (one Netlify deploy) per phase.
5. A person's and a company's page get a **"Content shared" card** (those pages have no tabs).
6. The client logo for co-branding is set **once per company** and reused by its client assets
   (Phase 2).
7. **Book a call** on the end screen opens the sharing rep's own booking link, or the booking URL
   in Settings → Content when the rep has none (Phase 2).
8. Share links have their own settings (Phase 3): mode, form (name, email and company, each off,
   optional or required), expiry, pin to a version, and an internal note.
9. The welcome screen (Phase 2) has the Guided / Autoplay chooser and "Not {FirstName}? Continue
   as a guest".
10. A **retired** asset's existing links keep working on its last version; retired assets are only
    hidden from the Share picker (and counted apart in the Library).

## Phase 1: the library (v2.20.0)

### Assets

- An **asset** is one library item: a **Tutorial** (`TUT-001`), a **Demo** (`DEMO-001`) or a
  **Deck** (`DECK-001`).
- **IDs are permanent and never reused.** Each type counts up on its own (`DEMO-001`,
  `DEMO-002`…). Claude (or an Admin) may give the ID when creating, e.g. `DEMO-007`, when it
  matches the type (`DEMO-` for a demo), has at least 3 digits and isn't taken; the counter then
  carries on after the highest number used. Assets are never deleted, only retired, so an ID can
  never come back.
- **Scope:** Standard (for anyone) or **Made for {Company}** (client scope: needs the company). A
  client asset may point to the standard asset it's based on (**Based on**, e.g. DEMO-001).
- **Status:** Draft, Ready or Retired. A new asset is a Draft. Its **first successful upload makes
  it Ready** (unless it's retired). Edit details can switch Draft ↔ Ready and restore a retired
  asset; **Retire** sets Retired.
- Details: title, description, tags, estimated minutes, notes; for tutorials and demos the
  default mode (Guided or Autoplay) and the default form (name, email, company: off, optional or
  required; empty = the Settings → Content default); for decks, which file viewers download (PDF
  or PPTX).
- Every record shows **updated at** and **updated by** ("Name", or "Name via Claude" when the
  change came through the connector).
- **Saving with a check:** a save can carry the `updated_at` it started from. If the asset changed
  in the meantime, nothing is saved and the current record comes back (Claude: a conflict; app:
  "Someone changed this asset while you were editing. Reload and try again.").

### Versions and uploads

- **Tutorials and demos** take a **zip package** (format below). **Decks** take a **PDF** (each
  PDF is a new version) and optionally a **PPTX**, which is added to the current version
  (uploading another PPTX replaces it).
- Each upload is a new **version** (v1, v2…) with a **change note** (required).
- Files are at most **30 MB**. They're sent in pieces of **2 MB at most** (the app does this on its
  own; Claude sends base64 pieces), then put together and checked:
  - zip: starts like a zip file; at most 2,000 files and 100 MB unpacked; only `.html`, `.htm`,
    `.css`, `.js`, `.json`, `.png`, `.jpg`, `.jpeg`, `.svg`, `.gif`, `.webp`, `.woff`, `.woff2`
    inside (Mac `__MACOSX/` and `.DS_Store` are ignored); no paths that climb out (`..`) or
    start with `/`. A package inside one folder (`DEMO-001_v1/manifest.json`) is fine.
  - PDF: starts with `%PDF-`. The page count is read when the file allows it.
  - PPTX: a zip with `ppt/presentation.xml` inside.
- A started upload is open for 24 hours. An upload that fails its checks is closed, with every
  error listed; start a new one after fixing the file.
- Files are stored under `content/{ID}/v{n}/…` (zip contents under `package/`, plus the original
  zip, `deck.pdf`, `deck.pptx`). Signed-in users can open them from the asset page; HTML screens
  are served sandboxed (they can't reach Sales Hub).

### Demo package format (the contract with Claude, PRD §5)

```
DEMO-001_v1.zip
├── manifest.json
├── screens/
│   ├── s01.html        # one desktop screen, self-contained (inline CSS/JS/SVG)
│   └── assets/…        # optional images/fonts referenced relatively
└── thumbnail.png       # 1600×900 library thumbnail (optional; .jpg works too)
```

`manifest.json` has `asset_id`, `version`, `title`, `canvas` (`width`, `height`; default
1440×810), `estimated_minutes`, `chapters` (`id`, `title`), `screens` (`id`, `src`) and `steps`
(`id`, `chapter`, `screen`, `screen_state`, `hotspot` `{x, y, w, h}` or null, `callout`
`{title, body, placement}`, `advance` `hotspot` or `next`, `autoplay_ms`). The full example is in
the spec.

**Errors** (the upload is refused, every error listed):

- not valid JSON, or a field missing or the wrong type (the field's path is named)
- `asset_id` isn't this asset's ID
- canvas not 16:9 (width × 9 must equal height × 16)
- no screens, or no steps
- two chapters, screens or steps with the same `id`
- a screen whose `src` file isn't in the zip
- a step whose `screen` or `chapter` doesn't exist
- a step with `advance: "hotspot"` and no hotspot
- a hotspot outside the canvas, or with no width or height
- `placement` not one of top, bottom, left, right, center

**Warnings** (saved anyway, shown after the upload): a callout title over 60 characters or body
over 180; `version` in the manifest different from the version Sales Hub gives it (Sales Hub's
number is kept); `estimated_minutes` missing.

### Test files (`DEMO-000`)

The repo has a test package with 3 placeholder screens, 2 chapters and 5 steps
(`fixtures/content/DEMO-000/`; `npm run content:fixture` builds the zips). Admins can download
them from **Settings → Content → Test files**: `DEMO-000_v1.zip` (valid),
`DEMO-000_broken.zip` (the errors list) and `sample-deck.pdf` (a 2-page PDF).

### Screens

- **Content Library** (menu): counts per type (Tutorials; Demos and Decks as standard / client;
  YouTube videos and playlists from Phase 5; retired assets not counted), tabs **Tutorials ·
  Demos · Decks · YouTube** (YouTube: "Coming in a later release"), search (ID, title,
  description, tags) and filters (scope, company, status, tag). Each row: thumbnail, ID, title,
  scope badge ("Standard" / "Made for Acme"), status, version, tags, updated. Admins: **New
  asset**. Link opens, viewers and ratings join the list in Phase 4.
- **Asset page** `/library/{ID}`: ID, title, scope, status, version; Admins: **Edit details**,
  **Upload new version**, **Retire**. Tabs **Overview** (details, defaults, Based on, notes,
  thumbnail, chapters and steps of the current version) and **Versions** (each version: change
  note, who uploaded it and when, steps or pages, size, files). Shares, Analytics, Responses and
  Update requests come in Phases 3–5.
- **Settings → Content** (everyone reads, Admins edit): privacy policy URL, booking URL, the end
  screen's tool list (Q2), feature list (Q3) and other-tools list (Q4), the default form and the
  default mode; and the test files.

### Who can do what

| Action                                                                 | Admin | User |
| ---------------------------------------------------------------------- | ----- | ---- |
| See the library, assets, versions and files (`content.view`)           | ✓     | ✓    |
| Share and preview (`content.share`, Phases 2–3)                        | ✓     | ✓    |
| New asset, edit, upload, retire, Settings → Content (`content.manage`) | ✓     | —    |

### Claude (MCP tools, Phase 1)

All tools go through the same server functions as the app (`src/server/content/`), with the same
permission checks and audit ("via Claude").

- `get_library_summary` (read): counts per type and scope.
- `list_assets` (read): by type, scope, company, status, tag and words; paged.
- `get_asset` (read): one asset by ID, with its versions and the current version's chapters and
  steps.
- `upsert_asset` (write, Admin): create or update by `asset_id`; Claude may supply the ID;
  `expected_updated_at` refuses the write when the asset changed since (returns `conflict: true`
  and the current record).
- `retire_asset` (write, Admin).
- `start_asset_upload` → `upload_asset_chunk` (base64, at most 2 MB each, any order) →
  `finish_asset_upload` (write, Admin): returns the new version and warnings, or every error.
- `get_content_settings` (read) / `update_content_settings` (write, Admin).

## Phase 2: the player and the deck viewer (v2.21.0)

Decision D-070. Share links come in Phase 3, so in Phase 2 the pages are opened with **preview
links** from the asset page. The pages, copy and player are the ones real links will use.

### Pages (public, no sign-in, `noindex, nofollow`)

- `/d/{token}`: a tutorial or demo. `/k/{token}`: a deck. Opening the wrong one moves to the right
  one. No Sales Hub menu or app code; Lumor branding (#3D5DFD on white, Inter).
- `/d/{token}/f/…`: the files of that link's version only (package screens and images, deck PDF,
  PPTX, thumbnail, client logo). Screens are served with `Content-Security-Policy: sandbox
allow-scripts` and shown in `<iframe sandbox="allow-scripts">`, so they can't reach Sales Hub,
  its cookies or its API.
- A link opens the asset's **current version**, or the pinned one (Phase 3). A **retired** asset's
  links keep working on its last version. An asset with no upload shows "not ready yet".
- Errors (PRD §6.7): a bad, expired or (Phase 3) switched-off link shows "This link is no longer
  active. Reach out to the Lumor team for a fresh one." with a lumor.tech link. A screen or the PDF
  that fails to load shows **Try again**; never a blank page.
- All the wording is in `src/lib/content-copy.ts` (PRD §10).

### Preview links (Phase 2; kept in Phase 3 for "Preview")

- Asset page → **Preview** (anyone who can share, `content.share`; the asset needs an upload).
  Choose **Preview as**: anyone (no name), a person, or a company; the **mode** (tutorials and
  demos); the **form** (name, email, company: off, optional, required; starts from the asset's
  default, then Settings → Content). **Open preview** opens a new tab; **Copy link** is for opening
  it on a phone.
- The link is signed with the app's secret and lasts **3 days**. It holds only IDs and choices.
  Nothing is stored and nothing is tracked.
- A preview, or any visit by someone signed in to Sales Hub, shows the pill **"Internal preview,
  not tracked"** (in the player it sits in the top bar).
- The dialog keeps its last choices while the page is open. Claude gets preview links with share
  links in phase 3 (`create_share_links` returns them).

### Welcome screen (PRD §6.2)

- Lumor logo, or **Lumor × {client logo}** when the asset is made for a company that has a logo.
- Linked to a person: "Hi {FirstName}, thanks for making time to explore Lumor." / "In about {N}
  minutes, see how your team goes from a research question to clear findings, with AI at every
  step." and the small link **"Not {FirstName}? Continue as a guest"**, which switches to the
  general wording and empties the name it filled in.
- No person: "Welcome to Lumor." (a company: "Welcome, {Company} team.") / "Take a {N}-minute
  walkthrough of the research platform customized to your team."
- Decks: the same headings; "Here's the deck we put together for you." (person or company) or
  "Here's an overview of Lumor."
- Tutorials and demos: **Guided** ("Click through at your pace") / **Autoplay** ("Sit back and
  watch"), starting on the link's mode.
- {N} = the manifest's `estimated_minutes`, else the asset's, else 1 minute per 4 steps (at least 1).
- Button: **Start the walkthrough** (decks: **View the deck**).

### Form (PRD §6.3)

- Name, Email, Company, each off / optional / required (link → asset default → Settings). Email
  format is checked; required fields block Start. Under the form: "We'll use this to follow up
  about Lumor." + **Privacy policy** (Settings → Content; no link when empty).
- **Filled in for the viewer:** the person's **first name** and the company's name only. The
  email is never put on the page: PRD §12 allows no person data beyond the first name on public
  pages, which wins over §6.3's "prefill" (D-070).
- In Phase 2 what's typed isn't saved (tracking and form submissions are Phase 3).

### Player (PRD §6.1, §6.4)

- The screen is always the desktop canvas (1440×810 by default) in a **16:9 frame**, scaled to fit,
  with black bars when the phone is upright. On a computer the frame is at most 1440 px wide,
  centred on grey.
- Top: title, **Chapters** menu (jump to a chapter's first step), "Step 4 of 18" and a thin bar.
- Controls: **Back**, **Play/Pause** (Autoplay), **Next**, **Guided ⇄ Autoplay**, **Restart**,
  **Rotate** (touch screens), **Fullscreen** (where the browser allows it; not on iPhone). Upright:
  below the frame. Sideways or fullscreen: the top bar goes (so it never covers a hotspot), "Step
  n of N" moves into the controls, and they float over the bottom of the frame, hidden after 3 s
  without a touch or mouse move.
- On a narrow screen (under 560 px, a phone held upright) the callout sits **under** the frame
  instead of on it, so it stays readable.
- **Guided:** a pulsing ring on the hotspot and a callout card beside it (per `placement`, moved
  to the other side when it wouldn't fit inside the frame). Clicking the hotspot or Next goes on.
  A step with no hotspot shows the callout in the middle.
- **Autoplay:** a cursor glides to the hotspot and "clicks", then the next step after
  `autoplay_ms` (default 4.5 s). Back or Next pauses it on that step.
- Switching mode mid-demo keeps the **same step** (no restart).
- Keys: → or Space next, ← back, P play/pause, F fullscreen, Esc leaves fullscreen.
- Hotspots are at least **44×44 px** to tap on touch screens, whatever the scale.
- The next 2 screens are loaded ahead (hidden frames), so a step change is instant.
  `screen_state` is sent to the screen as `{ type: "lumor-demo:state", value }`.
- **Rotate:** fullscreen + turn to landscape where the phone allows it; on iPhone (which doesn't)
  a card says "Turn your phone sideways for the best view" (can be closed).
- Accessibility: every control has a label and a visible focus ring; the callout is read out
  (`aria-live="polite"`).
- How the frame is sized: the player measures the frame and sets CSS variables (scale and
  positions) from code; there's no `style` attribute in the markup (D-070).

### End screen (PRD §6.5)

- "Thanks for exploring Lumor." / "Two quick questions help us show you what matters most."
- 1 stars (required) · 2 main survey tool (required; **Other** shows "Which tool?", required) ·
  3 what would help most (required, at least one, Settings' feature list) · 4 "Do you use any
  other tools or processes alongside it?" (free text, optional; checkboxes until v2.22.2) · 5 what
  next (optional).
- **Submit** → "Thank you, {FirstName|there}." and: **Book a call** (the sharing rep's booking
  link: their first active event, one with "demo" in its name first; else Settings → Content's
  booking URL; else "We'll reach out shortly."), or "We'll set up your first study. Expect a note
  from us soon.", or **Visit lumor.tech**; and **Watch again**.
- In Phase 2 the answers aren't saved (Phase 4 stores them).

### Deck viewer (PRD §6.6)

- The PDF page by page with pdf.js (new dependency `pdfjs-dist`, loaded only on deck pages),
  **Previous / Next**, swipe and arrow keys, "Page 3 of 12", fullscreen, **Download** (the PDF or
  the PPTX, per the asset). Same welcome screen and form; no end-screen questions.

### Recording mode (`?record=1`)

- For screen-recording a walkthrough (e.g. for YouTube): no welcome, form, top bar, controls or
  pill; the frame fills the window and plays in Autoplay; it stops on the last step. Only for
  internal visits (a preview link, or someone signed in); otherwise ignored.

### Client logo (owner's decision 6)

- Stored once on the **company** (`company.logo_path`, migration 0028: one new empty column).
- An Admin sets it from a client asset's page: **Client logo → Upload / Remove** (PNG, JPG or SVG,
  at most 1 MB), audited on the company. Every client asset for that company uses it.

### Tests (Phase 2)

- `src/server/content/viewer.test.ts`: preview links (signed, tampered, expired), which version
  opens (current, retired, none), first name only, booking link order, file allow-list.
- `src/lib/content-player.test.ts`: steps (next, back, chapter jump, mode switch keeps the step,
  autoplay timing), end-screen rules (required questions, Other text, question 4's list).
- `e2e/v221-player.spec.ts` (exit check): preview DEMO-000 as a person → welcome copy → "Continue
  as a guest" → form rules → Guided (hotspot click) → Autoplay mid-demo on the same step →
  keyboard → end screen rules → thank-you CTA; a phone held upright (letterbox, Rotate) and
  sideways (hotspots stay on target at every size); the deck viewer and Download; a bad link; no
  console errors.

## Phase 3: share links, tracking and who viewed (v2.22.0)

Decisions: D-072. Phase 3 turns previews into real, tracked links. Bell alerts, the "Content
shared" cards, timeline entries for opens and My tasks suggestions are Phase 4; Phase 3 stores
everything they need.

### Share links (PRD §3, §8.3)

- A link is **10 characters** from `A–Z a–z 0–9` (62 characters, made with the server's secure
  random source; about 8 × 10¹⁷ possible links). Demos and tutorials open at `/d/{token}`, decks
  at `/k/{token}` (the same pages as Phase 2).
- One link per asset per target. A target is a **person** (their company is filled in), a
  **company** only, or **public** (anyone).
- Each link keeps its own settings, filled in from the asset's defaults (owner's decision 8):
  **mode** (tutorials and demos), **form** (name, email and company, each off, optional or
  required), **expiry date** (the link stops at the end of that day, India time), **pin to the
  current version** (off by default: the link shows the newest version), and an **internal note**
  (never shown on the public page).
- Only **Ready** assets with an uploaded version can be shared. Retired assets are hidden from the
  Share picker, but their links keep working on the last version (owner's decision c).
- A link can be **switched off** (Deactivate) by whoever made it, or by an Admin. A switched-off
  or expired link shows "This link is no longer active."

### Share content panel (PRD §8.3)

- Opened from **Share** on a person's page, a company's page, an asset's page, and from the
  People list when people are ticked ("Share content" in the selected-leads bar).
- Tabs **Tutorials · Demos · Decks**. Assets made for this company come first, then Standard.
  More than one asset can be ticked.
- Settings as above; the target is set by where the panel was opened (from an asset's page:
  pick a person, a company, or Public).
- **Create links** makes the links and lists each one with **Copy**, **Preview** (opens it marked
  internal) and **Add to draft** (starts a new Outreach Desk draft for that person holding the
  asset's title and link; edit and send it from the Desk).
- **Mark current plan step as done** (unticked by default): completes each person's current plan
  step through the plan's own step logic (D-068). If a person has no active step, their links are
  still made and the panel says why the step wasn't done. Nothing else ever moves a plan.
- Each person gets one **Content shared** activity listing the assets and links (on their
  company too). A company-only or public link has no person, so it logs no activity (Phase 4's
  company card lists those links).
- "Content shared" never clears a follow-up or a backlog and never counts as outreach: only
  "Mark current plan step as done" changes a plan.

### Tracking (PRD §7)

- The viewer page sends what happens to `POST /api/content/events` in small batches: every 15
  seconds while the tab is visible, and with `navigator.sendBeacon` when the page is hidden or
  closed.
- **Open:** the welcome screen was on screen (tab visible) for 2 seconds. A link preview made by
  LinkedIn, WhatsApp, Slack, Facebook, X, Google and other robots never runs the page, and their
  user agents are refused anyway.
- **Viewer:** one browser, remembered in a first-party cookie and the browser's local storage.
  Another browser or device is another viewer.
- **Session:** one visit; a new one starts after 30 minutes without anything happening.
- **Active time:** a heartbeat every 15 seconds while the tab is visible.
- **Furthest step** and **completed** (the last step of a demo, the last page of a deck).
- Stored events: open, start (mode), step view, chapter jump, mode switch, pause, resume, restart,
  rotate, fullscreen, complete, form submit, end-screen answers, button clicks, deck page view
  and download.
- **Never counted:** a visit by someone signed in to Sales Hub (checked on the server from the
  session cookie), and any Preview (signed preview links, and a link's own Preview button). Those
  sessions are stored, marked internal, and left out of every count, alert, timeline entry and
  My tasks item. The page shows "Internal preview — not tracked".
- **Limits:** the link must exist, be switched on and not expired; at most 64 KB and 50 events
  per batch; at most 120 batches per 10 minutes per link and network address (a second limit per
  address alone stops floods across links).
- End-screen answers are stored from Phase 3 (Phase 4 shows them).

### Who viewed: the form and Demo leads (PRD §7.4, §8.6)

- When a viewer fills in the form: an **email that exactly matches a person** (in lower case)
  attaches the viewer and the visit to that person (and their company).
- Otherwise a **Demo lead** is made: name, email, company, which asset and link. If the name
  matches a person but the email doesn't, the lead is marked **Possible duplicate** with that
  person. People are **never merged on a name**. The same email on the same link again updates
  the open lead instead of adding another.
- **Content Library → Demo leads** lists them (New, then Promoted, Linked, Dismissed) with:
  **Promote to person** (asks for the company: the suggested match by name, another company, or a
  new one; the person is added with source "Demo form"), **Link to a person** (the possible
  duplicate or any person), and **Dismiss**. Everyone can see and act on leads.
- Internal visits never make leads.

### Link-preview card (v2.22.1, D-073)

Viewer pages set their own title, description, og and twitter tags (`src/lib/viewer-meta.ts`):
"{Asset title} · Lumor", "A short walkthrough of Lumor, the AI-native research platform." (decks:
"A deck from the Lumor team."), the thumbnail or `public/lumor-share.png`, site name "Lumor". A
link that doesn't open shows only "Lumor". Never the app's metadata; tested in `share.test.ts`
and `e2e/v222-share.spec.ts` (the HTML never contains "sales hub" or "prospecting").

### Mobile number and question 4 (v2.22.2, D-074)

- The welcome form has a fourth field, **Mobile number** (off / optional / required; default
  optional), set wherever the form is set: the Share panel, the asset, Settings → Content and
  Preview. A searchable country list (flag, name, dialling code) starts from the browser's
  region, else India. The number is checked for the country and stored as +919876543210 on the
  form entry and the Demo lead. Demo leads show it; Promote makes it the person's phone; Link
  fills the phone only when it is empty. It never matches or merges anyone (email only).
- Settings saved before v2.22.2 read mobile as optional (no form stays no form).
- End-screen question 4 is an optional text box. Settings → Content no longer shows its old
  option list (kept in the database).
- Phase 4's Responses tab shows the mobile with each form entry.

### Claude (MCP tools, Phase 3)

- `create_share_links`: assets × targets (people, a company, or public) with mode, form, expiry,
  pin, note and `mark_plan_step_done`; returns each link with its preview link.
- `list_share_links`: by asset, person, company, or since a time; with opens, viewers, furthest
  step and completed (internal visits left out).
- `deactivate_share_link`.
- `list_demo_leads`, `promote_demo_lead`, `link_demo_lead`, `dismiss_demo_lead`.

### Tests (Phase 3)

- `src/server/content/share.test.ts`: tokens (length, alphabet, unique), settings from defaults,
  only Ready assets, one link per asset per target, the activity, Add to draft, the plan step
  only when ticked, permissions, deactivate, retired assets keep working.
- `src/server/content/tracking.test.ts`: open after 2 seconds only, bots refused, sessions after
  30 minutes, heartbeats, furthest step and completed, internal visits stored but not counted,
  switched-off and expired links refused, size and rate limits, identity matching (email →
  person, unknown → lead, name only → possible duplicate, never merged), lead actions.
- The 7 new MCP tools are tested in `share.test.ts` too (works, refused, bad input).
- `e2e/v222-share.spec.ts` (exit check): a rep shares a demo with a person from the person page
  and copies the link; a signed-out browser opens it → counted; the rep's own signed-in visit and
  Preview → not counted; LinkedInBot → not counted; a second browser → two viewers; an unknown
  email → a Demo lead, a name-only match → marked possible duplicate; Promote makes the person;
  a switched-off link says so.

## Phase 4: insights in the CRM (v2.23.0)

Decision: D-075. Everything here reads visits that count (opened, not internal, PRD §7.3).
Nothing in Phase 4 changes a plan, a plan step or a person's follow-up date.

### Asset page tabs (PRD §8.2)

- **Shares** (was "Share links"; `?tab=links` still works): per link, who it's for, made
  by/when, opens, viewers, **identified** (names from the form, or the person), furthest
  step/page, completed, **rating** (latest), status, last opened; actions Copy, Preview,
  **Edit expiry** (the link's maker or an Admin; audited) and Switch off.
- **Analytics**: links, opens, viewers, completion rate (viewers who finished ÷ viewers),
  average time per visit; the **step funnel** (viewers who reached each step; the biggest
  drop is marked); for decks the pages-reached funnel and downloads; mode split, device
  split, rating distribution, Q2 main tool, Q3 feature votes, Q5 next step.
  A viewer's furthest step is the highest `step_view` index (or the last step on `complete`)
  across their visits: the same rule as the visit's own furthest step, so the funnel matches
  the raw events (tested).
- **Responses**: every end-screen answer, newest first: when, who (the person, else the name
  given on the form, else "Anonymous"), email, **mobile** (from that visit's form, else the
  viewer's latest form on that link), company, rating, main tool, features, question 4 text,
  next step, and the link it came from.

### Content Library page (PRD §8.1)

- List columns: links sent, opens, completion % (links with a finished visit ÷ links opened)
  and average rating.
- An **activity row** with a range (7, 30 or 90 days; default 30): links created, opens,
  unique viewers, completions, average rating.

### Person and company pages (PRD §8.4; owner's decision 5: a card)

- **Content shared** card: asset, link (Copy), shared on/by, opens, viewers, furthest
  step/total, completed, rating, next-step answer, last opened.
- The company card adds links made for the company, links made for its people, and links of
  assets made for that company.

### Timeline entries (PRD §8.4)

Written when the tracking endpoint stores an event, for visits that count and a known person
(the link's person, or the person a form's email matched). Once per link per person:
**Content opened** (first open), **Content completed**, **Content form**, **Content
downloaded**; each end-screen answer is one **Content response** ("Rated 4★ · Next: Book a
call"). No entry per step. They are events (no direction, so never a reply and never
"their turn") by the rep who made the link, audited as system actions, and are not touches (D-072): they never clear a follow-up or move a plan.

### Bell alerts (PRD §8.5)

To the rep who made the link (and the person's owner when that's someone else), kind
`content`. Once per link: first open, completed, deck downloaded. Once each: an end-screen
answer (rating and next step), a new Demo lead. "Once" is kept by `content_milestone`
(unique per link, rule and subject), so a repeat event, a retry or a second browser never
sends a second alert.

### My tasks: content follow-ups (PRD §8.5)

A separate section, **Content follow-ups**, on the Follow-ups tab, for links you made.
Suggestions only: they are read from the visits each time My tasks loads and never written
onto a person, a plan or a follow-up date; they don't count towards "one task per person".

| Rule                                                      | Shown from                              | Priority |
| --------------------------------------------------------- | --------------------------------------- | -------- |
| "{Name} chose Book a call on {Asset}"                     | the answer                              | high     |
| "{Name} completed {Asset}, rated {n}★: follow up"         | the next day (IST)                      | normal   |
| "{Name} stopped at step {x} of {y} on {Asset}: follow up" | 24 h after the last visit, not finished | normal   |
| "{Name} opened {Asset} {n} times"                         | 3+ opens from 2+ viewers                | normal   |

One suggestion per link (the first rule that applies, in that order). It goes away after 7
days, when anything that counts as a touch is logged for the person after the event, or when
you click **Done** (stored per rep in `content_suggestion_done`, audited).

### Claude (MCP tools, Phase 4)

- `get_link_stats`: one link's counts, identified viewers and answers.
- `list_content_activity`: what viewers did since a time (the milestones above), optionally
  for a person or company.
- `list_end_responses`: by asset, person or since a time; with the mobile.
- `get_today` adds `content_follow_ups`; `get_person` adds `content_shared`; `list_changes`
  adds share links made and content milestones.

### Data (migration 0031, additive)

- `content_milestone`: link_id, rule (first_open, completed, form, response, download, lead),
  subject (person, viewer, answer or lead id), person_id, session_id, activity_id, at; unique
  (link_id, rule, subject).
- `content_suggestion_done`: user_id, suggestion key (rule + link), at; unique per rep.

### Tests (Phase 4)

- `src/server/content/insights.test.ts`: funnel against the raw events, completion and ratings,
  responses with the mobile, Library activity row, person and company cards.
- `src/server/content/milestones.test.ts`: timeline entries once per link per person, alerts
  once per rule, internal visits and bots make neither, plans and follow-ups unchanged.
- `src/server/content/suggestions.test.ts`: each rule's timing and order, Done, a later touch
  hides it, plan steps, enrolments and follow-up dates are unchanged.
- MCP tools in the same files; `e2e/v223-insights.spec.ts` (exit check).

## Phase 5: YouTube, update requests and sync with Claude (v2.24.0)

Decision: D-076. Built without a stop; the owner does one combined QC of Phases 2–5.

### YouTube (PRD §8.7)

- **Content Library → YouTube** tab: **Playlists** in order (ID, title, status Planned/Live,
  number of videos, link) and **Videos** (ID, title, status, playlists, publish date, duration,
  source asset, YouTube link). Search and a status filter on videos.
- Video status: Planned · Scripted · Recorded · Uploaded · Published, changed **inline** from
  the list (Admins). Playlist status: Planned · Live.
- **New playlist / New video / Edit / Delete** (Admins). A video's YouTube ID is read from its
  link; the source asset links to the tutorial (or any asset) it was made from.
- **Playlist page** (`/library/youtube/PL-001`): its videos in order, **drag to reorder** (or
  Move up / Move down), **Add video**, **Remove**. Playlists are reordered the same way on the
  tab. A video may be in several playlists. **Video page** (`/library/youtube/VID-001`):
  details and its playlists.
- The Library summary counts videos and playlists (any status), with how many are published
  or live.
- IDs `PL-001` and `VID-001` count up on their own, may be supplied by Claude, and never come
  back after a delete.

### Update requests (PRD §8.8)

- **Update demo** on an asset page (anyone): "What changed?" (required) and up to 3 screenshots
  (PNG, JPG or WebP, 2 MB each, 4 MB together) → `UR-001`, status **Open**.
- The asset shows an **Update requested** badge (page and Library list) while a request is Open
  or In progress. The **Update requests** tab lists them all: ID, what changed, screenshots,
  raised by/when, status, resolved by/when and the version.
- Admins: **In progress**, **Done** (links a version: the one chosen, else the current one) and
  **Dismiss**, with an optional note.
- Claude reads them (`list_update_requests`), rebuilds, uploads a version whose change note names
  `UR-001` (the upload answers with the requests it named), then `resolve_update_request`.
  The version row shows the request it names.
- Bell: a new request goes to the Admins; done or dismissed goes back to who raised it.

### Sync with Claude (PRD §9)

- `list_content_changes` since a time: assets, versions, playlists (with their videos in
  order), videos, update requests, the settings, deleted playlists/videos. Paged with
  `next_since` and `more`.
- Every write to an existing record takes `expected_updated_at`; if the record changed since,
  nothing is saved and the answer is `conflict: true` with the current record. Every record
  returns `updated_at` and `updated_by` ("Name via Claude").

### Claude (MCP tools, Phase 5)

`create_update_request`, `list_update_requests`, `resolve_update_request`,
`upsert_youtube_playlist`, `upsert_youtube_video`, `set_playlist_items`, `list_youtube`,
`delete_youtube_item`, `list_content_changes` (52 tools in all). `get_asset` fills
`open_update_requests`; `get_library_summary` counts YouTube; `update_content_settings` takes
`expected_updated_at`.

### Also in Phase 5

- **Versions** tab: "Pinned links" per version (PRD §8.2).

### Data (migration 0032, new tables only)

- `content_update_request`: code (UR-001), asset, notes, attachments (JSON list of stored
  images), status (open, in_progress, done, dismissed), resolved version, resolution note,
  requested by, resolved by/at.
- `yt_playlist`: code (PL-001), title, url, description, status (planned, live), sort order.
- `yt_video`: code (VID-001), title, url, youtube_id, status, publish date, duration (seconds),
  source asset, description, notes.
- `yt_playlist_item`: playlist, video, position (one row per video per playlist).

### Tests (Phase 5)

- `src/server/content/youtube.test.ts`: IDs (count up, supplied, never reused after delete),
  YouTube ID from links, playlists' order, items replace, delete, conflicts, Admin only, audit.
- `src/server/content/requests.test.ts`: raise (anyone), screenshots' limits and types, Admin
  moves, Done links a version, bell alerts, badge, Claude's loop (request → version naming it →
  resolved), the settings conflict.
- Claude's new tools are tested in those two files: every tool, `list_content_changes` paging
  and deletions, conflicts carrying the current record.
- `e2e/v224-youtube.spec.ts` (exit check): a playlist and videos in the app, reorder, inline
  status, the same through Claude, a conflicting save refused, Update demo → version via Claude
  → resolved and linked.

## Data (migration 0027, new tables only)

- `content_asset`, `content_asset_version`, `content_counter` (the last number per ID prefix),
  `content_upload` (pieces of an upload in progress), `content_settings` (one row).
  Details in [data-model.md](../data-model.md).

## Tests

- `src/server/content/manifest.test.ts`: every manifest rule and warning, zip checks.
- `src/server/content/assets.test.ts`: IDs (count up, supplied, never reused), create/update/retire,
  the conflict check, permissions, audit.
- `src/server/content/upload.test.ts`: pieces in any order, size and type limits, PDF/PPTX,
  DEMO-000 end to end, a broken package's errors.
- `src/server/mcp/content.test.ts`: each MCP tool (works, refused for a User, bad input).
- `e2e/v220-library.spec.ts` (exit check): an Admin creates DEMO-000 and uploads the zip, a broken
  zip shows its errors, a PDF deck uploads, the counts are right, a User sees the library without
  Admin buttons.

## Change history

| Date       | Version | Change                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-08 | 2.20.0  | Feature doc written; PRD copied to docs/specs/content-library.md; owner's answers (D-069).                                                                                                                                                                                                                                                                                                                                |
| 2026-12-08 | 2.20.0  | Phase 1 built and tested: tables (0027), storage, IDs, uploads, manifest checks, Library and asset pages, Settings → Content, DEMO-000 test files, 10 MCP tools, browser exit check.                                                                                                                                                                                                                                      |
| 2026-12-08 | 2.20.0  | Owner's QC of phase 1 passed.                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-12-08 | 2.21.0  | Phase 2 built and tested (D-070): `/d` and `/k` viewer pages, preview links, welcome/form/end screen/thank-you, Guided and Autoplay, phone layout, recording mode, deck viewer (pdf.js), client logo (0028), `e2e/v221-player.spec.ts`.                                                                                                                                                                                   |
| 2026-12-11 | 2.22.0  | Phase 3 built and tested (D-072): share links with their own settings, Share panel (person, company, asset, People list), Content shared activity, Add to draft, plan step, tracking endpoint, Demo leads, 7 MCP tools, migration 0029 (activity/notification rebuilt), `e2e/v222-share.spec.ts`.                                                                                                                         |
| 2026-12-11 | 2.22.1  | Owner's QC of phase 3 passed. Viewer pages get their own link-preview card, never the app's (D-073); `create_share_links` note matches the target.                                                                                                                                                                                                                                                                        |
| 2026-12-11 | 2.22.2  | Mobile number on the viewer form (searchable country list, E.164, on form entries and Demo leads, copied to an empty phone; migration 0030); question 4 free text; Q4 options hidden in Settings (D-074).                                                                                                                                                                                                                 |
| 2026-12-11 | 2.23.0  | Phase 4 built and tested (D-075): Shares (identified, rating, Edit expiry), Analytics (funnel), Responses (mobile), Library numbers and activity row, Content shared cards, timeline entries as events, bell alerts once per rule, My tasks content follow-ups (never change plans), 3 MCP tools and get_today/get_person/list_changes, migration 0031, person delete keeps content history, `e2e/v223-insights.spec.ts`. |
| 2026-12-12 | 2.24.0  | Phase 5 built and tested (D-076): YouTube playlists and videos (CRUD, reorder, inline status), update requests with screenshots, `list_content_changes`, `expected_updated_at` on every write, 9 MCP tools (52), Versions "Pinned links", migration 0032, `e2e/v224-youtube.spec.ts`. Owner moved to one combined QC of Phases 2–5.                                                                                       |
