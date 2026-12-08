# F32: Content Library (tutorials, demos, decks, YouTube) and tracked demo links

- **Priority:** P1 · **Release:** v2.20.0 (Phase 1) → v2.24.0 (Phase 5) · **Status:** Phase 1 built (2.20.0)
- **Spec:** [docs/specs/content-library.md](../specs/content-library.md) (PRD v1.0, 8 Dec 2026, word for word)
- **Decisions:** D-069 (Content Library: storage, uploads, naming, phases), D-067 (MCP connector),
  D-068 (pipeline tools), D-043 (no approvals)

## Why

The Lumor team makes tutorials, interactive demos, decks and YouTube videos for sales, and they
lived in different places with no counts and no way to see who opened what. The Content Library
keeps **one list** of everything, hosts interactive demos that Claude builds, gives every share a
**tracked link** tied to a person or company, and feeds what viewers do into the timeline, My
tasks and the bell. Claude works the library through the Sales Hub connector (F31), with the same
permanent IDs (`DEMO-001`) as its Project registry files (`demos.md`, `decks.md`, `youtube.md`).

## Phases (each one is a release; the owner approves each before the next starts)

| Phase | Version | What                                                                                                                      | Status        |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1     | 2.20.0  | Library foundation: assets, versions, IDs, file storage, Library page, asset page, uploads, settings, DEMO-000, MCP tools | Built         |
| 2     | 2.21.0  | Public player and deck viewer (`/d/{token}`, `/k/{token}`), welcome, form, end screen, preview, recording mode            | Not started   |
| 3     | 2.22.0  | Share links and the Share panel, tracking, viewers and sessions, identity matching, Demo leads                            | Not started   |
| 4     | 2.23.0  | Shares / Analytics / Responses tabs, "Content shared" cards, timeline entries, bell alerts, My tasks suggestions          | Not started   |
| 5     | 2.24.0  | YouTube playlists and videos, update requests, two-way sync with Claude                                                   | Not started   |
| Later | —       | Move the existing **Sales resources** decks (AI Resources) into the Content Library, so decks live in one place           | After Phase 5 |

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

| Date       | Version | Change                                                                                                                                                                               |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-08 | 2.20.0  | Feature doc written; PRD copied to docs/specs/content-library.md; owner's answers (D-069).                                                                                           |
| 2026-12-08 | 2.20.0  | Phase 1 built and tested: tables (0027), storage, IDs, uploads, manifest checks, Library and asset pages, Settings → Content, DEMO-000 test files, 10 MCP tools, browser exit check. |
