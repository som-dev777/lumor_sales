# Changelog

All notable changes to Lumor Sales Hub. Versions follow MAJOR.MINOR.PATCH:
MINOR once per release (R1 = 1.0.0, R2 = 1.1.0…), PATCH for fixes.

**Format** (`npm run releases:sync` reads this file into the About page, so keep it exact):

- Work in progress goes under `## [Unreleased]

Next: the owner does one combined QC of the Content Library, Phases 2–5 (docs/qa-checklist.md section 33). Moving the Sales resources decks into the Content Library stays parked until then.

## [Unreleased]

## [2.24.0] - 2026-12-12

The Content Library, phase 5 of 5: YouTube, update requests and sync with Claude (F32, D-076).

- **Content Library → YouTube:** playlists in order (drag, or Move up / Move down, then Save order) and every video with its status (Planned, Scripted, Recorded, Uploaded, Published; changed right in the list), playlists, publish date, length, source asset and YouTube link. Search and a status filter.
- **New playlist / New video / Edit / Delete** (Admins). The YouTube ID is read from the link; a wrong link is refused. IDs `PL-001` and `VID-001` count up and never come back, even after a delete.
- **Playlist page:** its videos in order; add, remove and reorder, then Save playlist. A video can be in several playlists. **Video page:** details and the playlists it's in.
- The Library counts YouTube videos and playlists, with how many are published / live.
- **Update demo** on any asset page: say what changed and attach up to 3 screenshots → `UR-001`. The Admins get a bell alert; the asset shows **Update requested** (page and Library list) until it's done.
- **Update requests** tab: every request with its screenshots, who asked, status and the version that answered it. Admins: In progress, Done (pick the version), Dismiss, Reopen; whoever asked is told.
- The **Versions** tab shows how many links are pinned to each version, and a change note naming `UR-001` links to the request.
- Edit forms (assets, YouTube, Settings → Content) refuse to save over a change someone made after you opened them.
- **Claude:** `create_update_request`, `list_update_requests`, `resolve_update_request`, `upsert_youtube_playlist`, `upsert_youtube_video`, `set_playlist_items`, `list_youtube`, `delete_youtube_item` and `list_content_changes` for two-way sync with demos.md / decks.md / youtube.md (52 tools in all). Every write to an existing record takes `expected_updated_at` and refuses a stale one, returning the current record.
- Database: migration 0032 adds 4 tables (update requests, playlists, videos, playlist items); nothing existing changes.

## [2.23.0] - 2026-12-11

The Content Library, phase 4 of 5: insights in the CRM (F32, D-075).

- **Asset page tabs:** Overview, **Shares**, **Analytics**, **Responses**, Versions.
- **Shares:** each link with opens, viewers, **Identified** (the person, or the name typed on the form), furthest step, completed, **rating** and next step, time, last opened and status. **Edit expiry** sets or removes a link's last day (its maker or an Admin).
- **Analytics:** links, opens, viewers, completion rate, average time per visit, the **step funnel** (viewers who reached each step, biggest drop marked; pages for decks, with downloads), mode, device, ratings, main tool, most useful features and next step.
- **Responses:** every end-screen answer, newest first, with who, email, **mobile**, company, the answers and the link it came from.
- **Content Library page:** each asset shows its links, opens, completion and average rating; an **activity row** for the last 7, 30 or 90 days (links created, opens, unique viewers, completions, average rating).
- **Content shared** card on the person page (their links) and the company page (the company's links, its people's and its own assets').
- **Timeline:** Content opened, Content completed, Content form, Content response ("Rated 4★ · Next: Book a call") and Content downloaded, once per link per person; no entry per step. They're events, not replies: they never clear a follow-up, move a plan or say "their turn".
- **Bell:** first open, completed and deck download once per link; each end-screen answer; each new Demo lead. To the rep who made the link and the person's owner.
- **My tasks → Follow-ups → Content follow-ups:** "{Name} chose Book a call on {Asset}" (high priority, at once), "{Name} completed {Asset}, rated 5★: follow up" (next day), "{Name} stopped at step 2 of 5…" (24 hours after the last visit), "{Name} opened {Asset} 4 times" (3+ opens by 2+ viewers). One per link; gone after 7 days, after you log a touch for them, or when you click **Done**. Suggestions only: plans, plan steps and follow-up dates never change.
- **Claude:** `get_link_stats`, `list_content_activity`, `list_end_responses` (with the mobile); `get_today` adds content follow-ups, `get_person` adds content shared, `list_changes` adds share links and what viewers did (43 tools in all).
- Deleting a person who had content links now works: their links are switched off and the history is kept without them.
- Database: migration 0031 adds 2 tables (content milestones, Done on content follow-ups); nothing existing changes.

## [2.22.2] - 2026-12-11

Fix: a mobile number on the viewer form, and question 4 as free text (D-074).

- **Mobile number** on the welcome form, with a searchable country list (flag and dialling code). It starts from the viewer's browser country, else India (+91). The number is checked for that country and saved as +919876543210. Set it off, optional or required like the other fields: in the Share panel, on an asset, in Settings → Content and in Preview. Default optional.
- **Demo leads** show the mobile. Promote makes it the new person's phone; Link fills the person's phone only if it's empty. A phone number never matches or merges anyone: only email does.
- **End screen question 4** ("Do you use any other tools or processes alongside it?") is now an optional text box. Settings → Content no longer shows its option list.
- Links and assets set up before keep working: they ask for the mobile as optional (a link with no form stays without one).

## [2.22.1] - 2026-12-11

Fix: share links show Lumor's own card when pasted in LinkedIn, WhatsApp or Slack (D-073).

- **Link-preview cards for prospects.** A demo or deck link showed Sales Hub's internal description in the card under the link. It now shows "{Asset title} · Lumor", "A short walkthrough of Lumor, the AI-native research platform." (decks: "A deck from the Lumor team.") and the asset's thumbnail, else the Lumor logo. A switched-off or expired link shows just "Lumor".
- **Claude's share note matches the link:** "Each person got a Content shared entry" only for people's links; company and public links say no entry is logged.

## [2.22.0] - 2026-12-11

The Content Library, phase 3 of 5: tracked share links, who viewed, and Demo leads (F32, D-072).

- **Share** on a person, a company and an asset page, and **Share content** for up to 50 people picked on the People list. Pick one or more Ready tutorials, demos or decks; each person gets their own link like `/d/fdJrVAkONr`.
- **Each link has its own settings:** Guided or Autoplay, the form (Name, Email, Company each off, optional or required), the last day it works, keep showing today's version, and an internal note.
- After sharing: **Copy**, **Preview** (never counted) and **Add to draft** (a new draft in the AI assistant with the link in it). Optionally **Mark current plan step as done**.
- Each share shows as **Content shared** in the person's conversation. It doesn't count as outreach and doesn't clear a follow-up.
- **Tracking:** an open counts after 2 seconds on screen; a new session after 30 minutes away; time on screen, furthest step, completed, device and mode. Link previewers (LinkedIn, Slack, WhatsApp…), your team's own visits and previews are never counted.
- **Share links** tab on an asset: every link with opens, viewers, furthest step, completed; **Switch off** a link ("This link is no longer active…").
- **Who filled in the form:** a known email is matched to that person; an unknown one becomes a **Demo lead** (Content Library → Demo leads), marked "possible duplicate" when the name matches someone. **Promote** (makes the person), **Link** (to someone who exists) or **Dismiss**. Never merged on its own.
- Retired assets keep their links working but can't be shared again.
- **Claude:** `create_share_links`, `list_share_links`, `deactivate_share_link`, `list_demo_leads`, `promote_demo_lead`, `link_demo_lead`, `dismiss_demo_lead` (40 tools in all).
- Database: migration 0029 adds 8 tables and rebuilds the activity and notification tables for the new kinds (every row copied; counts checked before and after).

- Browser tests are reliable again (D-071): each page waits until it can be clicked, each test file closes its windows, longer waits for a busy laptop; the full run takes 2–4 minutes.

## [2.21.0] - 2026-12-08

The Content Library, phase 2 of 5: the pages your viewers see, for demos, tutorials and decks (F32, D-070).

- **Preview** on an asset's page: see the page a viewer gets, as anyone, as a person (greeted by first name) or as a company, with the mode and form you choose. Open it, or copy the link to try it on your phone. Lasts 3 days; never tracked ("Internal preview, not tracked").
- **Welcome screen:** "Hi Priya, thanks for making time to explore Lumor." with "Not Priya? Continue as a guest", or "Welcome to Lumor." / "Welcome, Acme team."; Guided or Autoplay; the Name, Email and Company form (each off, optional or required) with the privacy line.
- **Player:** the desktop screens in a 16:9 frame, a hotspot and a callout for each step, chapters, Back / Next, Autoplay with a moving cursor, switching mode on the same step, Restart, keyboard keys, fullscreen. On a phone: black bars when upright with the callout underneath, Rotate, and controls over the picture when sideways; every hotspot at least 44 px to tap.
- **End screen:** five questions (rating, main survey tool with "Other: which tool?", what would help most, other tools, what next), then thank-you with Book a call (your own booking link, else Settings → Content), the free-study note or Visit lumor.tech, and Watch again.
- **Deck viewer:** the PDF page by page (buttons, swipe, arrow keys), "Page 3 of 12", fullscreen and Download (PDF or PPTX).
- **Recording mode** (from Preview): just the frame, playing by itself, for screen recordings.
- **Client logo:** set once per company from a client asset's page; its welcome screens say "Lumor × logo".
- Nothing a viewer does is saved yet: tracking comes in phase 3.

## [2.20.1] - 2026-12-08

Fix: the Sales Hub connector tells Claude its real version, so Claude picks up the Content Library tools.

- **Claude sees the Content Library tools.** The connector told Claude it was still version 2.18.0 (on Netlify the version wasn't read), so Claude could keep its old list of 23 tools. It now says its real version. If Claude still shows the old list, disconnect and reconnect Sales Hub in Claude once (F31).

## [2.20.0] - 2026-12-08

The Content Library, phase 1 of 5: one list of every tutorial, demo and deck (F32, D-069).

- **Content Library** in the menu: counts of tutorials, demos and decks (standard and made for a client), tabs Tutorials · Demos · Decks · YouTube (coming later), search and filters by scope, company, status and tag.
- **Permanent IDs:** TUT-001, DEMO-001, DECK-001, counting up per type and never reused. You (or Claude) can give the ID from Claude's registry, like DEMO-007.
- **Asset page:** details, defaults (mode, viewer form), Based on, notes, the thumbnail and the demo's chapters and steps; a Versions tab with each version's change note, who uploaded it and its files.
- **Uploads up to 30 MB:** a demo or tutorial zip package, or a deck PDF (plus an optional PPTX). The first upload makes a Draft Ready. A package is checked against the demo format (screens exist, chapters exist, hotspots inside the canvas, unique ids, the right asset ID) and every problem is listed if it's refused.
- **Settings → Content:** privacy policy and booking links, the end screen's question lists, the default form and mode, and test files (DEMO-000 package, a broken package, a sample PDF).
- **Claude:** 10 new connector tools (33 in all) to list, read, create and update assets (refusing a save over someone else's change), retire, upload in pieces and change the settings.
- Admins create, upload and retire; everyone sees the library.

## [2.19.0] - 2026-12-04

Claude can move your pipeline, not just log it (F31, D-068).

- **Fixed:** a connection request logged through Claude left step 1 of the plan due, so it sat in the backlog every day. Now a request, message or call that is someone's current plan step is logged as that step, like the app's "Yes, this is step N": the plan moves on, and after a request it waits for acceptance.
- **Mark a step done, with a follow-up:** Claude can do a plan step's **Done** (sent, skipped, or waiting until a date), say the request is out and you're waiting for them to accept, and pick when to check back. On that day it comes back as a **check-in**, and only counts as late from then.
- **Nurture until a date:** their plan pauses, touches are refused and My tasks leaves them alone until the date; then "Nurture ended" asks you to enrol them again or mark them Lost.
- **Put someone on a step:** when a call or a meeting moved things on, Claude can put them on step N, due on a date (a paused plan resumes).
- **Change a plan's step:** its text, wait days or channel, saved as a new version that the people on the plan move to.
- **Drafts:** Claude can list the drafts saved on a person and delete one.
- **Today's target:** Claude can set today's (or a later day's) new-outreach target, persona and account filter; My tasks shows it.

## [2.18.0] - 2026-12-03

Claude can read and update your Sales Hub (F31, D-067).

- **Connect Claude:** in claude.ai, Settings → Connectors → Add custom connector with `https://lumor-sales.netlify.app/api/mcp`, then Connect, log in to Sales Hub and click **Allow**. Only active users with an @lumor.tech email can connect, and Claude acts as you, with exactly your permissions.
- **What Claude can do:** find and read people (with their whole conversation), companies, plans and your My tasks list; see what changed since a time; add and update people and companies; save research and drafts; log any kind of contact (request, acceptance, message, reply, call, meeting, proposal, converted, lost, note); create a plan and put people on it. Do not contact and Nurture always stop a touch. A touch that breaks a cadence rule is refused with the reason, unless you tell Claude to log it anyway (recorded, like **Log anyway**). 17 tools in all.
- **Settings → Connected apps:** the apps you've allowed, when you connected and last used them, and **Revoke** to cut access at once.
- **Audit Log and change history:** Claude's changes show as "Your name via Claude".
- **A person's page** now shows their **Current tool** and Claude's **Research** (summary, pain points with sources, signals, opener).
- **Safe retries:** a repeated call from Claude never adds a second copy; at most 60 calls a minute per user.
- An Admin can import the Outreach Desk artifact's people and conversations through Claude, once; running it again adds nothing twice.
- Netlify's secrets scan no longer stops a deploy because the docs show the site address (`netlify.toml`).

## [2.17.0] - 2026-11-18

Acceptances and replies are logged from LinkedIn's emails in Gmail (F30, D-066).

- **Connect Gmail** (follow-up sprint, or Calendar → Availability): Sales Hub then reads LinkedIn's "accepted your invitation" and "new message" emails in your Gmail every 15 minutes, finds the person by their profile link, and logs **Request accepted** (the plan moves on) or **Reply received** with what they wrote. It only reads LinkedIn's emails; it never sends or changes anything, and never opens LinkedIn.
- **LinkedIn emails** panel in the follow-up sprint: **Check now**, and the last 10 emails read with what happened (logged, already logged, not matched).
- Replies with no reply type now show in the follow-up sprint as **Answer the reply**, with a reply written for you.
- **Fixed:** deleting a person failed once a sprint or the Outreach Desk had drafted for them.

## [2.16.0] - 2026-11-18

Outreach sprints: more LinkedIn outreach in less time, with no ban risk (F30, D-065).

- **Add many** (People): paste up to 50 LinkedIn profile links (with name, title and company if you have them) or pick a CSV, and they're all added at once, with the same duplicate check as Add person.
- **Connection sprint** (My tasks → Start connection sprint): the people you haven't contacted yet, Tier 1 first, one at a time, each with a connection note written for them. Open the profile, copy the note, send it on LinkedIn yourself, then click **Sent ✓**. It puts them on the Official Outreach plan and moves to the next person. Notes over LinkedIn's 300 characters can't be sent, and the sprint stops at 100 requests a week (5 days of your daily target) to keep your account safe.
- **Follow-up sprint** (My tasks → Start follow-up sprint): who's still to accept (click **Accepted** when they have), then each message that's due, written for you, and people who said they're interested (**Book the demo**, with your booking link).
- A connection request done as a plan step now keeps the note you sent.

## [2.15.1] - 2026-11-18

A security update for the framework the app is built on (D-064).

- **Security:** Next.js moved from 16.4.2 to 16.4.6, which fixes a published security advisory. Nothing changes on screen.

## [2.15.0] - 2026-11-17

Reports count everything on the date it was registered for, and find demos in the conversations (D-063).

- **Fixed:** something logged today for an earlier day (a message, a follow-up, a reply) no longer shows in today's report. It counts on the day you chose, so it shows in that day's report.
- **New outreach (people added):** one number for new people and people contacted for the first time, each counted once, on the day they were first contacted (or added, if not contacted yet).
- **Demos scheduled:** besides booked meetings, the AI reads each conversation in the period and counts a demo date you agreed, even a tentative one. People with a demo show "Demo scheduled".
- **Events** show only what happened in the dates you picked, with each person's facts for those dates.
- **Removed:** the Replies and outcomes table, and the five counts at the top of Events.

## [2.14.2] - 2026-11-17

My tasks loads again, in three tabs (D-062).

- **Fixed:** My tasks hung on the live site. It read the database several times for every person; now it reads everything at once, so it loads in a moment however many people you have. The automatic refresh no longer restarts a page that's still loading.
- **Tabs on My tasks:** New outreach (connection requests, invites to withdraw, people not contacted yet, and the daily target), Follow-ups (replies, plan messages and every other follow-up) and Calls (calls and meetings). Each tab shows how many tasks it has.

## [2.14.1] - 2026-11-13

One follow-up per person, the same everywhere (D-061).

- **Fixed:** applying a plan updated the person page but not My tasks or People. Now the plan's next date is the person's follow-up: My tasks, the date beside each log, People and the person page all show it.
- **Synced both ways:** changing a follow-up anywhere (My tasks, People, the person form, the conversation) moves the plan's next step to that date, and the plan moving on updates the follow-up.
- **People already on plans** are brought in line once when this version goes live.

## [2.14.0] - 2026-11-11

Plan follow-ups work step by step, plans read the history, and the next follow-up shows at the top (D-060).

- **Follow up after (days):** each plan step's days are now the follow-up after that step. A 4-day follow-up on step 2 makes step 3 due 4 days after step 2 is done, and it shows on My tasks that day. Step 1 is due the day someone is put on the plan; the plan finishes after the last step's follow-up. Each step says in words when the next one follows.
- **Plans read the history:** putting someone on a plan who was already contacted starts them at the right step, worked out from what's logged (requests, acceptances, messages, calls, tasks). **Match step to history** does the same for people already on a plan.
- **Your follow-up goes first:** a follow-up date you set on a person after they joined a plan goes ahead of the plan's date, on their page and on My tasks, until you log something for it. Otherwise the plan's date shows.
- **Top of the person page:** Next follow-up (date and what) and Plan (step N of M) show first.

## [2.13.0] - 2026-11-05

Downloads follow what's on screen, follow-ups default to tomorrow, loading feedback, My tasks (D-059).

- **Report downloads match the page:** the PDF and CSV leave out every section switched off on screen, even when clicked straight away. Email waits until the switches have saved; while numbers are being edited, downloads wait for Save or Cancel.
- **Every entry comes with a next follow-up:** the conversation box (Connection request, From me, From them) has **Next follow-up**, set to tomorrow, saved with the entry. Follow-up dates elsewhere (Follow-up, Set next follow-up, Add follow-up, adding a person) also start on tomorrow. You can change any of them.
- **Loading feedback:** a spinning circle shows while a page loads, at the top of the screen while moving between pages or applying filters, and on buttons while they work.
- **My tasks** (was Today): under the list, **What you logged today** shows each person's follow-up date beside the log, ready to change, or **Set follow-up** when there's none. The same on earlier days.

## [2.12.0] - 2026-11-05

A simpler report with Events of the day, and Connection request on the person page (D-058).

- **Fixed:** a report section switched off with Include in report can be switched back on (also with **Include it again** inside the folded section).
- **Pipeline:** five headline numbers (New outreach, Follow-ups, Responded, Demos scheduled, Demos conducted) and one table per rep (People added, Companies added, New outreach, Follow-ups, Replied, Converted). The charts and "No response yet" are gone.
- **Removed from reports:** Plan adherence, Funnel and Plan performance (the Dashboard keeps its funnel).
- **Events of the day:** counts on top, then company by company with **New** pills for new companies and people, and a short summary next to each person: when you reached out, since when you've been talking, what we offered, what they said, the outlook and the next step.
- **Person page:** the conversation box has **Connection request** first, with an optional note. It counts as a connection request everywhere, and on a plan's request step it asks "Is this step N?".

## [2.11.0] - 2026-11-04

Reports you can shape, a daily sales report, follow-ups on People, Today by day (D-057).

- **Report numbers match Today and People:** New outreach counts people added, sent a connection request or contacted for the first time, the same as Today's bar. Replied counts each person who replied (or was moved to Replied), credited to their owner. Converted now also counts people moved to Paid in the edit form. Make a new report to see the fix; saved reports keep their numbers.
- **What happened (daily sales report):** every report lists the companies and people added, and everyone contacted, with the message, the reply or the meeting, the rep and the company.
- **Include in report:** each section has a switch. A section switched off folds away and is left out of the PDF, CSV, email and print.
- **Edit numbers:** fix any number in a report's tables, on that report only. Edited numbers are marked; rates follow; Undo all edits goes back. The app's data isn't changed.
- **People:** the Activity filter has Active today. Each row's next action has Add follow-up or Edit, and Today follows.
- **Today:** Previous day and Next day, 7 days back and 7 ahead. Ahead shows what falls due that day; back shows what's still open from that day and what you logged.

## [2.10.0] - 2026-11-04

Outreach Desk in the AI assistant panel (D-056).

- **The AI assistant panel is now the Outreach Desk:** a chat-style thread of everything with the person (Who they are, notes, their replies, what you sent or called, your instructions to the AI and its drafts), with every earlier activity and AI chat still shown.
- **Initiate** drafts first messages when nothing has been sent yet. The composer has three modes (Their reply, Info about them, Ask AI), six channels (LinkedIn message, connection note, InMail, Email, WhatsApp, Call) and Dictate.
- **Draft cards** give 2–3 options with Copy, Edit, and Mark as sent (Mark as called for calls). Mark as sent is blocked until every {placeholder} is filled in. For a reply, the tip names the reply type and saves it.
- Drafts follow the team's writing rules and use the matching Official templates as style references (template stats keep counting). A checker blocks banned phrases, speed or savings claims and upcoming features.
- **Summarise conversation** stays in the panel.
- Everything is logged as before (Reply received pauses the plan; Message sent counts in the funnel; a connection note counts as a request sent), so plans and the Dashboard work as they did. The database change only adds things; no existing data changed.

## [2.9.0] - 2026-11-04

The owner's second list of 4 November (D-055).

- **Backlogs clear when you act:** log anything on a person (a call, a message, a reply, a meeting or a note), on Today or on their page, on or after their follow-up date, and the follow-up and its backlog leave Today and the People and Companies lists at once.
- **Today shows only what's left:** a meeting leaves once its end time passes. Today, People, Companies and a person's page fetch themselves again the moment you come back to them, so a follow-up you set, a snooze or anything you logged shows straight away.
- **Companies and People:** listed A–Z, with **Sort by** (name, recent or oldest activity, newest or oldest added, backlog first, and more), new filters (Needs action on Companies; Activity and Plan on People) and a **Last activity** column on Companies. The filters now sit in a slim bar: a **Filters** button opens them, and chips show what's on.
- **Follow-up in the conversation:** next to From me, From them and Note, **Follow-up** sets the next action and its date, with an optional note. It shows on Today that day.
- **AI chat:** a new one-click question, "They accepted my LinkedIn request: first message?", which writes a first message from who they are.
- **Voice typing (F29):** a mic on the AI text boxes (the AI chat, Ask AI about this company, Paste a whole conversation). Speak, press Stop, and the text appears.

## [2.8.0] - 2026-11-04

The owner's list of 4 November (D-054).

- **Company offices (F28):** a company can have a main (corporate) office and other offices; people can be linked to the office they work from. Any rep can add an office; "Added by" and "Owner" are always shown.
- **Owner changes notify:** when an office, a person or a company gets a new owner, the previous and the new owner are told who changed it.
- **Today:** only today's meetings (the rest are on the Calendar), and the page refreshes itself so bookings and cancellations show up during the day. Follow-ups and backlog items have **Remove**, with a confirmation.
- **Ask AI about this company:** a chat box in the company form (it opens after Fill with AI); answers come with sources and can be added to the notes.
- **Fixed:** after Fill with AI, Add company seemed to do nothing when the save was refused (for example the company already exists). The reason now shows next to the buttons, on the person form too.
- **AI messages:** a demo invitation gives the rep's own booking link, or asks the prospect for a date and time that suits them.

## [2.7.10] - 2026-11-04

Meet links open to anyone, checked and shown (D-053).

- Each Meet is set to Open and the app checks that Google kept it. Anyone with the link joins at any time, before or after the start, without asking and without a host.
- **Check Google Meet** on Calendar → Availability proves it works with a test meeting, then opens your upcoming meetings, including ones booked earlier. Reconnecting Google opens them too.
- The meeting window shows the link as text under Join (the same on the "You're booked" page), says whether the meeting is open, and names the Google account that owns it.
- When a Meet can't be opened, the rep gets one notification with the reason in plain words.

## [2.7.9] - 2026-11-03

Nobody waits in the Meet lobby; iPhones don't zoom the booking pages (D-052).

- Each new booking's Google Meet is open: anyone with the link joins straight away, instead of waiting for the host to let them in. Needs the Google Meet REST API switched on and each rep to click **Reconnect Google** once (docs/deploy.md).
- Fixed: on iPhones the "You're booked" page appeared zoomed in and cut off. Form boxes now use 16px text on phones.

## [2.7.8] - 2026-11-03

Meetings always open; same-day booking; Google busy times don't hide slots (D-051).

- Fixed: after closing or cancelling a meeting, clicking another one sometimes did nothing.
- People can book later the same day (no minimum notice by default; existing events set to 0).
- Times that are busy in a rep's Google Calendar are still offered; the rep decides afterwards. The switch on Availability is off by default.
- Fixed: on the booking page, the dates now line up under the days of the week.

## [2.7.7] - 2026-11-03

One meeting, one Meet link (D-050).

- Fixed: the rep and the person who booked could get different meeting links. Now everyone (the person who booked, the rep, teammates and guests) gets the same Google Meet link, everywhere.

## [2.7.6] - 2026-11-03

The person who books always gets an email (D-049).

- Fixed: with email not set up, nobody was emailed after 2.7.4. Now Google sends its invite whenever the app can't send email; once Gmail is set up, Lumor's own branded emails go instead.

## [2.7.5] - 2026-11-03

No gaps between meetings; clearer booking times; delete events (D-048).

- The gap between meetings is gone everywhere.
- The booking page says how many times are available that day and shows taken times greyed out; unavailable dates are black.
- Events can be deleted for good, after a confirmation. Event cards say Online or Offline, with **Go online** / **Go offline** buttons.

## [2.7.4] - 2026-11-03

Booking emails, the booking page in steps, taken times and missing slots (D-047).

- People who book now get Lumor's own email (the event's title and date in the subject, your wording inside, the calendar file attached) instead of Google's "Invitation from an unknown sender". Google still keeps the event and the Meet link.
- **Send me a test email** on Calendar → Availability shows how emails go out and, if they fail, exactly why.
- The booking page goes in steps: first what the meeting is about with **Choose a time**, then the day and time with the time zone on top, then the details.
- A time someone has booked, or a meeting you scheduled, is never offered again, even when two people book at the same moment.
- Availability's **Why some times are missing** lists every missing time and its reason (minimum notice, a meeting, the gap after it, Google Calendar busy). New events start with no gap. You can switch off using Google Calendar busy times for booking.
- Your Lumor icon is saved for the Gmail account's profile photo (the picture people see next to the email).

## [2.7.3] - 2026-11-03

Emails can go out through a Gmail account, so no domain is needed (D-046).

- New: set GMAIL_USER and GMAIL_APP_PASSWORD (a Gmail App Password) and every email (booking confirmations, reminders, rep emails, invitations, reports) is sent from that Gmail account. Replies still go to the rep. Resend still works if you set it up later instead.

## [2.7.2] - 2026-11-03

Plans, calendar and Today fixes from the owner's second list of 3 November (D-045).

- Plans: Delete replaces Archive; the seeded plans lose "(draft)" and are ready to use; tabs All plans, Official, Made by me. The Enrol button lines up with the plan dropdown.
- Events get a random link code that doesn't change when you rename them, so shared links keep working.
- Availability: **Why some times are missing** shows, for the next 7 days, your hours, what took time out (Google Calendar busy times, meetings, gaps) and how many times each event offers, and warns when Google couldn't be read. Days that can't be booked show in subtle red on the booking page.
- Meeting pop-up: Add without an icon; **Custom: any email address…** adds a client or colleague as a guest (invited through Google, or by our email); it closes at once. Fixed: after a success message, the first Escape only closed the message; now Escape closes the pop-up straight away.
- Today: **Your meetings** lists today's and the next 7 days' meetings with Join and Details. The Calendar number in the sidebar now counts today's meetings; notifications stay on the bell.
- Short meetings show their title on one line in the week and day views.

## [2.7.1] - 2026-11-03

Today shows every follow-up until a person is converted or lost (D-044).

- Fixed: Today said "Nothing due" while People showed overdue next actions. Today only read "Hold meeting" and "Send recap"; now any next action that's due shows under **Follow-ups due**, and overdue ones stay in **Backlog** until dealt with.
- New section **Needs a follow-up date**: people from Contacted to Trial with no next date, so nobody is forgotten.
- **Done · set next follow-up** / **Set follow-up date** on those tasks: what comes next and when.
- Someone whose plan is paused (they replied) now shows their next action; an active plan still follows its own dates.

## [2.7.0] - 2026-11-03

The owner's list of 3 November: events and the booking form, reminders, bookings that update the person, Calendly, Schedule a meeting, Today backlogs, custom plan tasks, no approvals, and reports you can send (D-043).

- Calendar round 3: "Meeting types" are now Events; each event's booking form lists email first, then name, company, phone, LinkedIn and "online or in person", each with Show and Required; reminders 24 hours and 1 hour before; the owner's email wording; the Lumor logo on booking pages; the phone box shows "IN +91"; the confirmation page offers only Reschedule and Cancel; Schedule a meeting with To and CC; the calendar shows one rep at a time, starting with you.
- Fixed: a required checkbox question refused ticked answers ("Pick from the choices given"), which stopped the booking, so nothing reached the calendar, notifications or email.
- Bookings update the person: Meeting booked with the answers, Meeting scheduled, plan paused; a cancel returns them to Replied and resumes the plan; a reschedule is one Meeting moved. Someone new is added (no LinkedIn needed) with a Check details flag.
- Calendly (F27): a verified webhook applies the same rules to Calendly bookings.
- Today: a Backlog section at the top for anything due on an earlier day (a reply not answered, a meeting not marked held, a nudge, a plan step, a withdraw), with how many days late. Snooze asks for a date and the task comes back that day.
- People and Companies show a red Backlog badge; People has a "Backlog only" filter. A person added by a booking shows "Check details" until someone clicks Done checking.
- Team tab: the counters follow each person's My day exactly (Backlog and Meetings today added); click any number to see the list behind it.
- Plans: "Channel" is now "Task", with a Custom task (type your own name, offered again next time) and a custom template purpose; Remove step is labelled; saving changed steps can move the people already on the plan to the new version.
- No more approvals: anyone creates Official or Personal plans, personas, account filters and templates; "Propose as Official" is now "Make Official"; the Approvals page is gone.
- Reports: choose who gets it (tick teammates, type any email addresses) and it's emailed with the PDF attached; Email this report on any saved report; Report history has Made by me, Shared with me and (Admins) All, and teammates get a notification when a report is sent to them.
- Reports now start with a Pipeline section per rep: people and companies added, new outreach, replied, converted, no response yet, and where their people stand by stage, with charts. Download PDF gives a real PDF with charts and every table.

## [2.6.0] - 2026-11-02

Calendar round 2: question types, a friendlier booking page, notifications, teammates on meetings, a month/week/day calendar and Google Meet links (D-042).

- Meeting types: questions can be Short answer, Paragraph, Dropdown or Checkboxes (with your own choices), up to 10; any length (Custom); optional Google Meet link per booking.
- Availability: as many time ranges a day as you need (e.g. 11:00–11:30, 12:00–12:30); **What people see** previews the free times and warns when a meeting doesn't fit; choose where your booking emails go.
- Booking page: month calendar and times side by side (one column on phones), India Standard Time first with every time zone in a dropdown, only your own questions, red stars on required fields, a real email check, phone with a country flag dropdown, footer "Lumor". Wrong or changed links show a plain "This link doesn't work" page with no way into the app.
- Notifications (F25): a bell with the number of new ones (also on Calendar) for new bookings, cancellations, reschedules and teammate changes, each also emailed.
- Calendar: month, week, day and list views; everyone sees everyone's meetings (filter by rep); click a meeting for details, **Add a teammate**, **Reschedule** and **Cancel**. Teammates are notified and their meetings block their own booking slots.
- Google Calendar and Meet (F26): connect your Google account and every booking gets its own Meet link, lands in your Google Calendar (booker and teammates invited) and avoids your Google busy times. Needs a one-time setup (docs/deploy.md).

## [2.5.0] - 2026-11-02

Calendar with booking links, an AI chat on every person, and Fill with AI on the company and person forms (D-041).

- Calendar (F22): under Today in the sidebar. Set weekly hours (IST) and days off, create meeting types, and share a booking link for each; anyone books without an account, in their own time zone. Bookings email both sides a calendar invite, link to the person (logging Meeting booked) and show on Today. Reschedule and cancel from the visitor's link or from Calendar.
- AI chat (F23): the person page's AI assistant opens on **Chat**: talk it through with the AI, then **Use this message** and Mark as sent. Chats are saved and private.
- Fill with AI (F24): on the Add/Edit company and person forms, the AI searches the web and fills the empty fields (India office, Bangalore first; a foreign headquarters goes in the notes).
- The AI offers each rep's own booking link to prospects.
- Your logo is the brand icon; the sidebar lists Companies before People.

## [2.4.0] - 2026-10-30

QA round 1: people need a company, company page shortcuts, delete and merge, an Industries list, the Lumor icon, new outreach counts added people, and fixes for reset login, the lead tabs and AI.

- People: a company is required, picked from existing companies (or **+ Add a new company**). Admins can delete a person.
- Company page: **Add person** with the company filled in; notes are editable; Admins can **merge** duplicate companies and **delete** empty ones.
- New **Settings → Industries** (F21): add, rename and delete industries; the company form picks from the list.
- The Lumor icon now sits in the top-left with "Sales Hub", and is the browser tab icon (it was Next.js's default).
- Today: each person added today counts toward the daily new-outreach target.
- Fixes: logging in after a password reset (earlier wrong passwords and email confirmation no longer get in the way); My leads / All leads show a loading dot; AI features switch to a model the OpenAI project allows and explain model problems clearly.

## [2.3.0] - 2026-10-30

R9 Reports: saved reports on anyone's work for any period, with print-to-PDF, CSV, an optional AI summary, and scheduled reports emailed with a link.

- Feature doc written for Reports (F19) with the owner's choices; decision D-039.
- New **Reports** page (sidebar): make a report on yourself (Admins: the whole team or anyone) for today, this week, month, quarter, half-year, year or a custom range. It shows activity, replies and outcomes with deal value, plan steps done on time or late, plan reply rates and the funnel. Every report is saved in Report history and never changes afterwards.
- **Download PDF** (a print-ready page saved with the browser's Save as PDF) and **Download CSV**. **Write AI summary** adds 2–3 sentences from the report's numbers (new prompt P06).
- **Scheduled reports** (Admins): daily, weekly, monthly, quarterly, half-yearly or yearly, at a time in IST, for the whole team, one person or each rep, emailed to Admins, a list or each rep with a link to the saved report. Three defaults: Daily team report, Weekly team report and Daily personal summary. They run online every 15 minutes through a Netlify scheduled function (needs `CRON_SECRET`), and are emailed once the Resend key is set.
- Plan steps now keep the date they were due, so reports can tell on time from late.

- Deploy guide: example site addresses are placeholders (they tripped Netlify's secrets scan), and it explains `SECRETS_SCAN_OMIT_KEYS`.

## [2.2.0] - 2026-10-22

R8 Conversations: every message is recorded with who sent it, where and when, and the AI suggests the next message from the whole conversation, with reply-by dates and nudges on Today.

- Feature doc written for the conversation thread (F18) with the owner's choices; decision D-038.
- Person pages get a chat-style **Conversation** instead of the timeline: every message shows who sent it (you or them), where (LinkedIn, InMail, Email, WhatsApp, Call or In person) and when. Add messages one at a time, with an earlier time if needed, or **paste a whole conversation** and let the AI split it for you to check. Old activities appear in it automatically.
- A reply pauses the plan from the time it arrived; messages dated earlier re-plan quietly from their real date.
- **Suggest next message** replaces the Reply Assistant: it reads the whole conversation and knows whether to reply, wait, nudge, close the loop or start. Accepting a suggestion sets an **Expect a reply by** date you confirm.
- **Today**: when that date passes, a nudge task with **Draft nudge** (at most 2 nudges, then close the loop). Admins get a **Team** tab.
- Summarise and Draft read the conversation; no more pasting. AI prompts: P02 v2.0, P03 and P04 v1.3, new P05 (split conversation).

## [2.1.0] - 2026-10-22

AI Resources: the AI now runs on OpenAI and reads a knowledge base the team manages, and reps get one place for decks and product videos.

- Feature doc written for AI Resources (F20); decision D-037. The owner's AI knowledge base is stored in docs/ai-knowledge/.
- New **AI Resources** page (sidebar). AI knowledge: the 8 starting files about Lumor, which the AI may only quote from; Admins add or edit files (each change keeps the old version and is in the history) and set the demo calendar link. Sales resources: Admins upload decks, images and short videos (PDF, JPG, PNG, MD, MP4 up to 5 MB) or add links; everyone opens and downloads them.
- Product Facts is replaced by AI Resources; its old page now opens AI Resources.
- All four AI prompts move to v1.2 and read the knowledge files (guardrails file last). Draft message leaves a placeholder it can't fill visible and tells the rep, instead of making one up.

- All AI features (Today's Rank with AI, Reply Assistant, Summarise conversation, Draft message) now run on OpenAI (default model gpt-5.5, or the one in OPENAI_MODEL). Same prompts, guardrails and screens. Set OPENAI_API_KEY to turn AI on.

## [2.0.0] - 2026-10-18

R7 Plans: version 2 starts. New stages, Plans with cadence guardrails and the seed Official Outreach plan, and a Today driven by plans.

- PRD Version 2 scope added. Feature docs written for Plans (F17) and the plan-driven Today (F08 v2), with placeholders for F18 and F19; decisions D-028 to D-034.
- Stages renamed for v2 (Contacted, Meeting scheduled, Meeting done, Trial; new Proposal sent and Active customer). Existing people and activities are migrated automatically, with a backup of the database file made first.
- People get phone, email, seniority and Do not contact (with a reason). Do not contact blocks outreach.
- Quick-log buttons for v2: Message sent on any channel, Call with its outcome, Meeting booked and held, Proposal sent. Follow-up dates now come from plans.
- Playbook Settings: the follow-up delays are replaced by the cadence guardrail values.
- Seed plans: the Official Outreach plan (5 steps), plus Meeting follow-up, Trial and Onboarding drafts waiting for Admin approval.
- Cadence guardrails and plan scheduling rules (weekends skipped, late steps shift later ones, the weekly touch limit, call retries, pausing), with tests for every rule.
- New **Plans** page (sidebar): Official and Personal plans, a step-by-step builder that checks the guardrails as you type, versions (people keep the version they started), Duplicate, Propose as Official and Archive. Plan proposals show in Approvals.
- Enrol people in a plan from People (select rows) or the person page. The person page's Plan panel shows the current step with the message filled in (or the call script) and Done, call outcomes, Snooze, Pause/Resume, Switch and Stop. Done is refused while a {placeholder} is unfilled.
- Replies (logged or pasted into the Reply Assistant) pause the plan; Do not contact stops it; unaccepted invites are withdrawn after 14 days and finished plans end in Nurture or Lost.
- Quick-log checks the cadence guardrails and asks "Is this step N of their plan?" when it matches the current step.
- **Today** is now driven by plans: replies waiting, meetings, expired reply deadlines, plan steps due and overdue, trial check-ins, finished plans (Nurture or Lost), Nurture checks, and stale leads not on a plan. Each step shows the exact message or call script, with Done right there.
- **Dashboard**: v2 stages and benchmarks (Contacted is each person's first touch of any kind; Proposal sent and Active customer counted), and a Plans table with reply rates per plan and per step.
- About page (local test database only): a test date switch to check late steps and weekends without waiting.
- AI prompts P01–P04 updated to version 1.1 (v2 stage names; every follow-up must add something new).

## [1.5.0] - 2026-10-17

R6 AI: the Today planner as the home page, the Reply Assistant, conversation summaries and drafted messages, plus the manual QA checklist.

- Feature docs written for Today (F08), Reply Assistant (F09) and Summary/Draft (F10); the four AI prompts recorded word for word in docs/ai-prompts.md.
- Today is the home page: replies waiting, demos and recaps, follow-ups due, requests to withdraw and stale leads, plus today's connection target with a suggested persona and account filter. Done logs the matching activity; Snooze hides a lead until tomorrow. Rank with AI orders the list with a reason for each task and a 2-sentence summary of the week (F08).
- Person page AI assistant (owner or Admin): Reply Assistant (paste a reply → reply type, 2–3 suggested replies, a suggested next step, and flags for anything Product Facts doesn't cover), Summarise conversation and Draft message from a template. Mark as sent logs the message with the approach and how much it was edited (F09, F10).
- AI runs only when a button is clicked, uses only Product Facts for claims about Lumor, times out after 30 seconds with Try again, and works once ANTHROPIC_API_KEY is added. Without it, everything else works and the app says AI isn't set up.
- docs/qa-checklist.md: a step-by-step manual check of the whole app, and the launch steps only the owner can do.

## [1.4.0] - 2026-10-17

R5 Settings: Product Facts and Playbook Settings, readable by everyone and edited by Admins.

- Feature docs written for Product Facts (F12) and Playbook Settings (F13).
- Product Facts page: what Lumor does, live features, features not live yet, pricing guidance, positioning rules and the calendar link. Everyone reads; Admins edit. Shows who edited last and warns while the facts the AI needs are empty (F12).
- Playbook Settings page: follow-up delays, withdraw-after, daily targets and the stale-lead threshold. Everyone reads; Admins edit, with limits and delays kept in order. Quick-log uses the new delays straight away (F13).
- Both keep a change history.

## [1.3.0] - 2026-10-17

R4 Daily work: one-click quick-log with automatic follow-up dates, the funnel Dashboard, and everything needed to go online.

- Feature docs written for Quick-log (F15) and Dashboard (F11); D-023 (getting ready to go online).
- Quick-log rules on the server: each action logs the activity and moves the stage, sequence step and next action, with follow-up dates counted from Message 1 (F15).
- Person page: a "Log what happened" bar (Request sent, Accepted, Message 1 sent, the next follow-up, Got a reply, Demo booked, Demo held, Mark converted, Mark lost). Reply type, demo date and lost reason are asked for; a note can be added. After converting, the page offers to mark the company as a customer (F15).
- Dashboard counting on the server: funnel stages for a week or month in IST, conversions against benchmarks (amber only with 10+ in the earlier stage), and breakdowns (F11).
- Dashboard page: Week/Month switch with previous/next arrows, the funnel as a bar chart, the five conversions as tiles (amber below benchmark, or "low sample"), and a breakdown table by persona, level, account filter, template version, market or rep (F11).
- Logging in is paused for 15 minutes after 5 wrong passwords for the same email.
- Email through Resend (once a key is added): invite and password-reset links are emailed, and new @lumor.tech sign-ups confirm their email before logging in. Without a key, links are copied by hand as before.
- Ready to go online: `netlify.toml` (Node 22; each build updates the database, adds the default Admins and starting library if missing, and syncs releases) and a step-by-step guide in docs/deploy.md.

## [1.2.0] - 2026-10-17

R3 Leads: one shared, de-duplicated list of people and companies.

- People page: My leads / All leads, filters (owner, persona, level, account filter, stage, market, next action Overdue/Today/This week), search, and Export CSV of what you see.
- Add a person with their public LinkedIn link. The same profile can never be added twice: any variant of the link (with or without www, https, tracking codes, mobile or country addresses) is recognised, and you're shown "Already added by {owner}" with a link to them. Sales Navigator links go in their own field.
- Person page: details, LinkedIn link, Edit (owner or Admin) or "This lead is claimed by {owner}", notes anyone can add, a timeline of everything logged, and the change history. Lost needs a reason, and changing the stage is logged.
- Admins can select several leads and reassign their owner in one go.
- Companies: typed on a person, linked by name (no duplicates, whatever the capitals). Company page with the deal in ₹, its people, a combined timeline, and Mark as customer.
- Change history and the Audit Log show names instead of internal codes.

## [1.1.0] - 2026-10-17

R2 Library: the team's playbook of personas, account filters and templates, with proposals and approvals.

- Personas, Account Filters and Templates pages, each with Official and Personal tabs, "Mine only" and "Show archived", and a card per item with live stats (leads, replied, demos, paid, reply rate; templates show times used and reply rate).
- The starting playbook from the PRD is loaded: 5 personas, account filters A1–A6 and 12 version-A templates.
- Official items are the team's playbook: only Admins change them, and Users see a lock. Anyone can keep Personal items and duplicate any item into their own Personal copy.
- Propose a Personal item as Official. Admins approve (it becomes Official, owned by them) or reject with a note on the new Approvals page, which shows the number waiting in the sidebar. You see the outcome on your item and in "Your proposals".
- Archive instead of delete: items that leads use can't be deleted, only archived, and archived items can be restored.
- Persona function and seniority: tick the built-in options or add your own, which everyone can then pick.
- Templates are grouped by purpose, with A/B/C versions and highlighted {placeholders}. Changing a template's wording keeps the earlier wording.
- Account filter codes: Official codes are unique; copies get a "-copy" code.
- Every change is recorded in the Audit Log, and each card has its own change history.
- Short confirmation messages after each action; fixed a console warning caused by browser extensions.

## [1.0.0] - 2026-10-16

R1 Foundation: login and team management, the Audit Log, the About page, and the app's design and navigation.

- Log in with email and password. Anyone with an @lumor.tech email can sign up as a User; anyone else joins through an Admin's invite link (works once, for 7 days).
- Three default Admins: somnath@, arijeet@ and prince@lumor.tech. Everyone can change their password from the sidebar.
- Settings → Users (Admins): invite people, see pending invites, make someone an Admin or a User, deactivate and reactivate, and create password reset links (work once, for 24 hours). You can't change your own role or deactivate yourself, and there's always at least one active Admin.
- Deactivated people are blocked at once: every page shows "Access disabled, contact your admin" and their login is refused. Nobody is ever deleted.
- Users don't see Approvals or Audit Log, and get "Not allowed" if they open them, checked on the server, not just hidden.
- Audit Log (Admins): every change with who, when and before/after values; search, filters, CSV export. Entries can't be edited or deleted by anyone, enforced by the database itself.
- About page: the current version and the latest releases.
- Lumor design: logo, Inter font, brand colours, a left sidebar with all 11 sections (later ones show which release builds them), and a mobile menu.
- Behind the scenes: one shared permission check and one audit writer for every change, the full database for all 16 features, India time everywhere, 106 automated tests and 13 browser tests, and the docs system.
- Known gaps before going online at R4: email verification for sign-up, limits on repeated wrong passwords, and changing the shared default Admin password (decisions D-011 to D-013).
- Library rules on the server (F04–F07): create, edit, archive, restore, delete (blocked when in use), duplicate and propose for personas, account filters and templates; template wording edits keep old revisions; approve (becomes Official and Admin-owned) and reject with a note; live stats per item. Every change checks permissions and is audited. 23 new tests.
- Starting playbook: `npm run seed:library` loads the PRD's 5 Official personas, 6 account filters (A1–A6) and 12 version-A templates, owned by somnath@lumor.tech. Running it again adds nothing and keeps edits.
- Personas page (F04): Official and Personal tabs (with "Mine only" and "Show archived"), a card per persona with live stats and all fields, Add and Edit forms, Duplicate to my Personal, Propose as Official, Archive/Restore, Delete (refused with a clear message when in use) and Change history. Official personas show a lock for Users. A "Your proposals" strip shows outcomes. Short confirmation messages appear after each action.
- Persona form: Function and Seniority have an "Add another" box; a new option is offered to everyone afterwards (D-018).
- Fixed a console warning caused by browser extensions (such as ColorZilla) adding attributes to the page.
- Account Filters page (F05): the same tabs, cards and actions as Personas, sorted by code, with each filter's industries ("Any" when empty), headcount, HQ, key filters, keywords, exclusions and why it matters. Official codes must be unique; Personal filters may reuse one; copies get a "-copy" code.
- Templates page (F06): templates grouped by purpose in the PRD's order, each with its version (A/B/C), persona, level and revision number, the wording with {placeholders} highlighted, times used and reply rate. The form lists placeholders as you type. Changing the wording keeps the old one under "Earlier wordings"; renaming doesn't create a revision.
- Approvals page (F07, Admins): proposals oldest first, each with a preview of the item and who proposed it; Approve (it becomes Official, owned by you, and locked for Users) or Reject with an optional note the proposer sees; a "Recently decided" list; the number waiting shows next to Approvals in the sidebar.
- Browser tests for the R2 exit check (10 tests): a User proposes a persona, an Admin approves it, and it shows as Official and locked.
- People and company rules on the server: LinkedIn links normalised so the same profile can never be added twice ("Already added by {owner}"), Sales Navigator links refused in the main field, owner rules, notes on anyone's lead, manual stage changes logged, Lost needs a reason, Admin bulk reassign, company names unique ignoring case, mark as customer. 24 new tests.
- People page (F02): My leads / All leads, filters (owner, persona, level, account filter, stage, market, next action Overdue/Today/This week) and search, 50 per page, Add person (pick or type a company), Admin bulk reassign, Export CSV. Person page: details, LinkedIn link, Edit (owner or Admin) or "This lead is claimed by {owner}", notes by anyone, timeline and change history.
- Companies pages (F03): list with status, people, owner and deal; company page with deal (₹), people, a timeline of all their people, Edit and Mark as customer.
- Change history and the Audit Log now show names instead of record ids, use plain labels, and leave out empty fields.
- Browser tests for the R3 exit check (11 tests): the same person through five URL variants and a Sales Navigator link creates exactly one record.
