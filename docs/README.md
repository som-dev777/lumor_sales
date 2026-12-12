# Lumor Sales Hub: documentation

Lumor Sales Hub is the internal web app where Lumor's sales team manages LinkedIn
prospecting, from finding a lead in Sales Navigator to a paying customer.

**Current version:** 2.24.0 (released 12 Dec 2026: Content Library phase 5, the YouTube register (playlists and videos), update requests with screenshots and two-way sync with Claude, F32, D-076; one combined owner's QC of Phases 2–5 in qa-checklist section 33; before that 2.23.0, Content Library phase 4, insights in the CRM: Shares, Analytics and Responses tabs, Content shared cards, timeline entries, bell alerts and My tasks content follow-ups, F32, D-075; before that 2.22.2, mobile number on the viewer form and question 4 as free text, D-074; before that 2.22.1, Lumor's own link-preview card on share links, D-073; before that 2.22.0, Content Library phase 3: tracked share links, who viewed and Demo leads, F32, D-072; before that 2.21.0, Content Library phase 2: the player, deck viewer and preview links, F32, D-070; before that 2.20.1, the connector's version fix, and 2.20.0: Content Library phase 1: tutorials, demos and decks with permanent IDs and uploads, F32, D-069). See [qa-checklist.md](qa-checklist.md) and [deploy.md](deploy.md).

## Documents

| Document                                     | What it holds                                                    |
| -------------------------------------------- | ---------------------------------------------------------------- |
| [PRD.md](PRD.md)                             | Product requirements. The source of truth.                       |
| [CHANGELOG.md](CHANGELOG.md)                 | Every change, grouped by release.                                |
| [data-model.md](data-model.md)               | Every database table, column, rule and trigger.                  |
| [roles-permissions.md](roles-permissions.md) | Who can do what, and how the server enforces it.                 |
| [ai-prompts.md](ai-prompts.md)               | The AI prompts, word for word, with versions.                    |
| [decisions.md](decisions.md)                 | Significant choices and why they were made.                      |
| [ai-knowledge/](ai-knowledge/)               | The AI knowledge base (the starting AI Resources files).         |
| [email-templates/](email-templates/)         | The owner's email wording for bookings, word for word.           |
| [deploy.md](deploy.md)                       | Putting the app online (Turso + Netlify), step by step.          |
| [qa-checklist.md](qa-checklist.md)           | The manual check of the whole app before the team uses it.       |
| [features/](features/)                       | One file per feature (F01–F32): requirements, tests, change log. |
| [../CLAUDE.md](../CLAUDE.md)                 | Standing rules every Claude Code session follows.                |

## Feature index

| ID  | Feature                                                              | Priority | Release | Status           |
| --- | -------------------------------------------------------------------- | -------- | ------- | ---------------- |
| F01 | [Auth and users](features/F01-auth-users.md)                         | P0       | R1      | Done (1.0.0)     |
| F14 | [Audit Log](features/F14-audit-log.md)                               | P0       | R1      | Done (1.0.0)     |
| F16 | [About and releases](features/F16-about-releases.md)                 | P0       | R1      | Done (1.0.0)     |
| F04 | [Personas](features/F04-personas.md)                                 | P0       | R2      | Done (1.1.0)     |
| F05 | [Account filters](features/F05-account-filters.md)                   | P0       | R2      | Done (1.1.0)     |
| F06 | [Templates](features/F06-templates.md)                               | P0       | R2      | Done (1.1.0)     |
| F07 | [Approvals](features/F07-approvals.md) (retired)                     | P1       | R2      | Retired (2.7.0)  |
| F02 | [People](features/F02-people.md)                                     | P0       | R3      | Done (1.2.0)     |
| F03 | [Companies](features/F03-companies.md)                               | P0       | R3      | Done (1.2.0)     |
| F15 | [Quick-log and sequence automation](features/F15-quick-log.md)       | P0       | R4      | Done (1.3.0)     |
| F11 | [Dashboard](features/F11-dashboard.md)                               | P0       | R4      | Done (1.3.0)     |
| F12 | [Product Facts](features/F12-product-facts.md)                       | P0       | R5      | Done (1.4.0)     |
| F13 | [Playbook Settings](features/F13-playbook-settings.md)               | P0       | R5      | Done (1.4.0)     |
| F08 | [Today planner](features/F08-today-planner.md)                       | P1       | R6      | Done (1.5.0)     |
| F09 | [Reply Assistant](features/F09-reply-assistant.md) (replaced by F18) | P1       | R6      | Replaced (2.2.0) |
| F10 | [Conversation summary and draft](features/F10-summary-draft.md)      | P1       | R6      | Done (1.5.0)     |
| F17 | [Plans](features/F17-plans.md)                                       | P0       | R7      | Done (2.0.0)     |
| F18 | [Conversation thread](features/F18-conversation-thread.md)           | P0       | R8      | Done (2.10.0)    |
| F19 | [Reports](features/F19-reports.md)                                   | P1       | R9      | Done (2.3.0)     |
| F20 | [AI Resources](features/F20-ai-resources.md)                         | P0       | 2.1.0   | Done             |
| F21 | [Industries](features/F21-industries.md)                             | P1       | 2.4.0   | Done (2.4.0)     |
| F22 | [Calendar and booking links](features/F22-calendar.md)               | P1       | 2.5.0   | Done (2.7.0)     |
| F23 | [AI chat on a person](features/F23-ai-chat.md)                       | P1       | 2.5.0   | Done (2.5.0)     |
| F24 | [Fill with AI](features/F24-ai-autofill.md)                          | P1       | 2.5.0   | Done (2.5.0)     |
| F25 | [Notifications](features/F25-notifications.md)                       | P1       | 2.6.0   | Done (2.6.0)     |
| F26 | [Google Calendar and Meet links](features/F26-google-meet.md)        | P1       | 2.6.0   | Done (2.6.0)     |
| F27 | [Calendly integration](features/F27-calendly.md)                     | P1       | 2.7.0   | Done (2.7.0)     |
| F28 | [Company offices](features/F28-company-offices.md)                   | P1       | 2.8.0   | Done (2.8.0)     |
| F29 | [Voice typing](features/F29-voice-typing.md)                         | P1       | 2.9.0   | Done (2.9.0)     |
| F30 | [Outreach sprints](features/F30-outreach-sprints.md)                 | P1       | 2.17.0  | Done (2.17.0)    |
| F31 | [MCP connector](features/F31-mcp-connector.md)                       | P1       | 2.18.0  | Done (2.20.0)    |
| F32 | [Content Library](features/F32-content-library.md)                   | P1       | 2.20.0  | Phase 5 (2.24.0) |

## Connect Claude

Claude (claude.ai, the desktop app, Claude Code) can read and update your Sales Hub as you:

1. In claude.ai: **Settings → Connectors → Add custom connector**.
2. Name `Lumor Sales Hub`, URL `https://lumor-sales.netlify.app/api/mcp`, then **Add**.
3. Click **Connect**, log in to Sales Hub, and click **Allow**.
4. In a chat, turn the connector on and ask, for example, "Who is due today in my Sales Hub?"

Revoke any time in **Settings → Connected apps**. Details and every tool:
[features/F31-mcp-connector.md](features/F31-mcp-connector.md).

## Releases

| Release                | Version | Features                                    | Status              |
| ---------------------- | ------- | ------------------------------------------- | ------------------- |
| R1 Foundation          | 1.0.0   | F01, F14, F16                               | Released 2026-10-16 |
| R2 Library             | 1.1.0   | F04, F05, F06, F07                          | Released 2026-10-17 |
| R3 Leads               | 1.2.0   | F02, F03                                    | Released 2026-10-17 |
| R4 Daily work          | 1.3.0   | F15, F11                                    | Released 2026-10-17 |
| R5 Settings            | 1.4.0   | F12, F13                                    | Released 2026-10-17 |
| R6 AI                  | 1.5.0   | F08, F09, F10                               | Released 2026-10-17 |
| R7 Plans               | 2.0.0   | F17, F08 (v2)                               | Released 2026-10-18 |
| AI Resources           | 2.1.0   | F20                                         | Released 2026-10-22 |
| R8 Conversations       | 2.2.0   | F18, F08, F09, F10                          | Released 2026-10-22 |
| R9 Reports             | 2.3.0   | F19                                         | Released 2026-10-30 |
| QA round 1             | 2.4.0   | F02, F03, F21, F08, F01                     | Released 2026-10-30 |
| Calendar + AI          | 2.5.0   | F22, F23, F24                               | Released 2026-11-02 |
| Calendar round 2       | 2.6.0   | F22, F25, F26                               | Released 2026-11-02 |
| Owner's list 3 Nov     | 2.7.0   | F22, F27, F08, F17, F07, F19, F02, F03, F25 | Released 2026-11-03 |
| Owner's list 4 Nov     | 2.8.0   | F28, F08, F03, F02, F24, F25, F18, F23      | Released 2026-11-04 |
| Owner's list 4 Nov (2) | 2.9.0   | F08, F02, F03, F18, F23, F24, F29           | Released 2026-11-04 |
| Outreach Desk          | 2.10.0  | F18, F23, F10                               | Released 2026-11-04 |
| Outreach sprints       | 2.16.0  | F30, F02, F08, F17                          | Released 2026-11-18 |
| LinkedIn emails        | 2.17.0  | F30, F26, F18                               | Released 2026-11-18 |
| MCP connector          | 2.18.0  | F31                                         | Released 2026-12-03 |
| MCP pipeline tools     | 2.19.0  | F31, F17, F08                               | Released 2026-12-04 |
| Content Library 1      | 2.20.0  | F32, F31                                    | Released 2026-12-08 |
| Content Library 2      | 2.21.0  | F32                                         | Released 2026-12-08 |
| Content Library 3      | 2.22.0  | F32                                         | Released 2026-12-11 |
| Content Library 4      | 2.23.0  | F32, F31                                    | Released 2026-12-11 |
| Content Library 5      | 2.24.0  | F32, F31                                    | Released 2026-12-12 |

## Running the app locally

See the [project README](../README.md).
