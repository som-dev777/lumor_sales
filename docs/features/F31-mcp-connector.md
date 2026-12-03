# F31: MCP connector (Claude reads and writes Sales Hub)

- **Priority:** P1 · **Release:** v2.18.0 · **Status:** In progress
- **Decisions:** D-067 (MCP, Better Auth's plugin, Sales Hub as the source of truth), D-056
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
- **Audit Log:** every change is recorded like a change in the app, with **Source: Claude
  (MCP)** and the client's name (for example "Claude").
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

## Tools

Tool names, what they do and their inputs are listed in **Tool reference** below, word for word
as Claude sees them.

## Tool reference

(Filled in when built: every tool's description and input schema, word for word.)

## Screens

- `/oauth/consent`: "Allow Claude to read and update your Sales Hub data", Allow / Deny.
- **Settings → Connected apps** (`/settings/connected-apps`).
- Person page: **Research** card and **Current tool** (when set).
- Audit Log: a **Source** column (App / Claude (MCP)).

## Tests

- Vitest (`src/server/mcp/*.test.ts`): every tool's happy path, permission denied, cadence and
  DNC refusals (and override), duplicate `client_ref`, invalid input; the rate limit; audit rows
  carry the source; registration refuses other return addresses; `/api/auth` refuses everything
  but the OAuth endpoints; `/api/mcp` without a token = 401 with `resource_metadata`.
- Browser (`e2e/v218-mcp.spec.ts`): sign in, the consent page, Allow, Connected apps lists it,
  Revoke removes it.
- MCP Inspector against a local build: the sign-in, the tool list, one call per tool.

## Change history

| Date       | Version | Change                              |
| ---------- | ------- | ----------------------------------- |
| 2026-12-03 | 2.18.0  | Feature doc written (D-067).        |
