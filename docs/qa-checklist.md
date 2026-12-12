# Manual QA checklist (v2.0.0)

This is for Somnath, to check the whole app by hand before the team uses it. Each step
says what to click and what you should see. Tick the box when it works; if something doesn't,
note the step number and what you saw instead.

The automated tests already cover every rule here (273 checks plus 48 browser walkthroughs).
This list makes sure it also _feels_ right to a person.

**Time needed:** about 1.5 hours for everything. Sections can be done on different days.

---

## 0. Start the app on your Mac

Open Cursor, then **Terminal → New Terminal**, and run these one at a time:

```
npm install
npm run db:migrate
npm run seed:admin
npm run seed:library
npm run seed:plans
npm run seed:knowledge
npm run seed:reports
npm run seed:industries
npm run releases:sync
npm run dev
```

Open http://localhost:3000. Use **two browsers** (for example Chrome and Safari, or Chrome
plus an Incognito window): one for you as Admin, one for a test rep.

- **Admin login:** `somnath@lumor.tech` with the default Admin password (the
  `SEED_ADMIN_PASSWORD` value in your `.env.local`).
- **Test rep:** you'll create one in step 1.3 (any `@lumor.tech` address, e.g. `test.rep@lumor.tech`).

**AI without a key (optional):** to see the AI screens with stand-in answers, stop the app
(Ctrl+C in the Terminal) and start it with `AI_FAKE=1 npm run dev`. The answers are canned, not
real AI. To try the real AI, put your key in `.env.local` as `OPENAI_API_KEY=...` (already done on your Mac) and run
`npm run dev` again.

---

## 1. Logging in and the team (F01)

- [ ] 1.0 `npm run db:migrate` printed "Backup saved: data/backups/…" and the number of people per
      stage before and after. Your old leads now show v2 stages (Request sent → Contacted, Demo
      booked → Meeting scheduled, Demo done → Meeting done, Trial/Pilot → Trial).
- [ ] 1.1 Log in as Admin. You land on **Today**. The left menu shows Today, People, Companies,
      Personas, Account Filters, Templates, Dashboard, Approvals, Audit Log, Settings, About.
- [ ] 1.2 Bottom left shows your name, "Admin", **Change password** and **Log out**.
- [ ] 1.3 In the second browser, open http://localhost:3000/signup and create a test rep with an
      `@lumor.tech` email. You're signed straight in as a **User**.
- [ ] 1.4 Try signing up with a gmail address: it's refused with a clear message.
- [ ] 1.5 As the rep, the menu has **no** Approvals or Audit Log. Type
      http://localhost:3000/audit-log in the address bar: you see "Not allowed".
- [ ] 1.6 As the rep, log out and type a wrong password 5 times. The 6th try says logging in is
      **paused for 15 minutes**. (Use another email for the rest, or wait 15 minutes.)
- [ ] 1.7 As Admin: **Settings → Users**. The rep is listed. Use the **⋯** menu: **Make Admin**,
      then **Make User** again. Each asks for confirmation.
- [ ] 1.8 **Invite person** with any email: you get a link to copy. Open it in the second browser,
      set a name and password, then log in with it.
- [ ] 1.9 **Deactivate** the test rep. In the rep's browser, click anything: "Access disabled,
      contact your admin". Logging in is refused. **Reactivate**: they can log in again.
- [ ] 1.10 Try to deactivate yourself: it's blocked.
- [ ] 1.11 **Create password reset link** for the rep, open it in the second browser, set a new
      password, and log in with it.
- [ ] 1.12 **Change password** (bottom left) for yourself works, and other devices are logged out.

## 2. Library: personas, account filters, templates and approvals (F04–F07)

- [ ] 2.1 **Personas** shows the 5 starting personas with tiers. **Account Filters** shows 6, and
      **Templates** shows 12.
- [ ] 2.2 As Admin, add a persona, edit it (the change history shows the change), then archive it.
- [ ] 2.3 As the rep, **Propose** a new template. It shows as Proposed and Personal.
- [ ] 2.4 As Admin, **Approvals** shows it. Open it, **Reject** it with a note. As the rep, the
      note is visible. Propose again; as Admin, **Approve**. It becomes Official.
- [ ] 2.5 Edit a template body: a new revision is kept and the old text can still be seen.
- [ ] 2.6 **Duplicate** an Official item as the rep: you get your own Personal copy to edit.

## 3. People and companies (F02, F03)

- [ ] 3.1 As the rep: **People → Add person** with a LinkedIn link and a new company name. You're
      taken to the person page; the company was created.
- [ ] 3.2 Add the same person again with a different form of the link (add `www.`, `?utm_...`,
      or use `in.linkedin.com`): it's refused with "Already added by {owner}" and a link.
- [ ] 3.3 Put a Sales Navigator link in the LinkedIn field: refused, with a pointer to the Sales
      Navigator field.
- [ ] 3.4 As Admin, open the rep's person: you can edit it. As a second rep (or after making the
      Admin a User), you see "This lead is claimed by…" but can still **add a note**.
- [ ] 3.5 **People** filters (owner, persona, stage, next action Overdue/Today/This week) and
      search work; **Export CSV** downloads what you see.
- [ ] 3.6 As Admin, tick two people and **Reassign** them to another owner.
- [ ] 3.7 Set a person's stage to **Lost** without a reason: refused. With a reason: saved, and
      the timeline shows the stage change.
- [ ] 3.8 **Companies**: open the company, see its people, then **Mark as customer** with a plan,
      a deal value in ₹ and a start date.

## 4. Daily work: quick-log and Dashboard (F15, F11)

- [ ] 4.1 On a person (not on a plan), use **Log what happened**: Request sent (tick "with a note"
      or not) → Accepted → Message sent. Because it's the same day as Accepted, a **"This breaks a
      cadence guardrail"** box appears; click **Log anyway**. Then Got a reply (choose a type) →
      Meeting booked (pick a date) → Meeting held → Proposal sent. The stage moves each time:
      Contacted, Connected, Replied, Meeting scheduled, Meeting done, Proposal sent.
- [ ] 4.2 **Call**: pick an outcome (for example No answer). It shows in the timeline.
- [ ] 4.3 **Edit** → stage Trial → Save. Then **Mark converted**: stage Paid, and the page offers
      to mark the company as a customer. **Mark lost** asks for a reason.
- [ ] 4.4 **Dashboard**: this week's funnel counts the lead once at every stage (Contacted is
      their first touch). Tiles show "low sample". Switch to **Month**, use the arrows, try each
      **Break down by** option, and see the **Plans** table at the bottom.

## 5. AI Resources and Settings (F20, F13)

- [ ] 5.1 **AI Resources** (sidebar): the 8 starting knowledge files are listed, AI guardrails
      last with "Placed last". As Admin, set the **Calendar link for demos** (it must start with
      `https://`) and **Save link**. Open a file, **Edit**, change a line, **Save**: it shows
      version 2, and "Earlier versions" keeps the old text.
- [ ] 5.2 **Sales resources** tab: **Add resource** → upload a small PDF deck, then **Add a link**
      for a product video. As the rep, open the files and **Download** the PDF; there's no Edit,
      Add or Remove button. A file over 5 MB, or a .docx, is refused with a clear message.
- [ ] 5.3 **Settings → Playbook Settings**: the follow-up delays are gone; the cadence guardrail
      values are there (message 1–3 days after accepting, 3-day gaps, 4 follow-ups, 2 touches a
      week, 30/45-day plans, 60-day Nurture). As Admin, try setting "Message after accepting: at
      most" below "at least": refused.

## 6. Today and the AI (F08, F09, F10)

Needs the knowledge files (5.1; loaded by `npm run seed:knowledge`), and either a real key or `AI_FAKE=1` (see step 0).

- [ ] 6.1 As the rep, log **Got a reply** on two leads. **Today** shows them under Replies
      waiting, with the "x of 20 requests sent" bar and a suggested persona.
- [ ] 6.2 **Rank with AI**: the list is reordered with a short reason under each task and a
      2-sentence summary of your week appears.
- [ ] 6.3 **Mark replied** on one task: it disappears and the lead's timeline shows "Responded".
      **Snooze** the other: it disappears until tomorrow.
- [ ] 6.4 On a person page, in **Conversation**, choose **From {their name}**, paste their message
      and click **Add to conversation**. Then **AI assistant → Suggest next message**. You get a
      reply type (change it: "Reply type saved"), 2–3 replies with approach labels, an **Expect a
      reply by** date, a suggested next step, and flags if they asked something the knowledge
      files don't cover.
- [ ] 6.5 With a real key, read the suggestions carefully: 2–4 lines, friendly, **no invented
      features or prices**, the partner panel never called proprietary, and two 20-minute demo
      slots plus your calendar link when the prospect is interested.
- [ ] 6.6 Edit a suggestion a little and **Mark as sent**: it's logged as a message. **Confirm**
      the next step: stage and next action update.
- [ ] 6.7 **Summarise conversation**: one click summarises the conversation: a summary, needs,
      objections and a next step; **Save as note** adds it to the conversation.
- [ ] 6.8 **Draft message**: choose a template and click **Draft**. The placeholders are filled
      in; **Mark as sent** logs it.
- [ ] 6.9 Without a key (normal `npm run dev`, no `OPENAI_API_KEY`): the AI panel says "AI isn't
      set up yet" and everything else still works.

## 7. Audit Log and About (F14, F16)

- [ ] 7.1 As Admin, **Audit Log** lists everything you did today with before/after values. Filters
      and **Export CSV** work. There's no edit or delete anywhere.
- [ ] 7.2 Each detail page (person, company, persona, template, settings) has a readable **Change
      history** (names, not codes).
- [ ] 7.3 **About** shows version 2.0.0 and the latest releases.

## 8. Plans (F17) and the plan-driven Today (F08)

Tip: on the **About** page there's a **Test date** box (only on your own Mac). It lets you
pretend today is another date, so you can check late steps and weekends without waiting.
Set it back to today when you're done.

- [ ] 8.1 **Plans → Official Outreach**: 5 steps. Step 4 says "Call if a phone is known →
      otherwise Email if an email is known → otherwise LinkedIn message". Waits 2, 4, 7, 10; "Skip
      weekends: on"; "This plan follows every guardrail".
- [ ] 8.2 **Approvals** lists 3 draft plans (Meeting follow-up, Trial, Onboarding). Open each,
      read the steps, and **Approve** the ones you're happy with (or edit them first).
- [ ] 8.3 **Builder**: open Official Outreach → **Duplicate** → **Edit steps**. **Add step** (wait 14)
      → Save: refused, because the plan would run past 30 days. Add one more → Save: refused, "At
      most 4 follow-ups after Message 1". Remove them, set step 4's wait to 3 → refused, "each gap
      must be longer than the last". The guardrail box updates as you type.
- [ ] 8.4 Test date: a Monday. **People** → tick a test lead → **Enrol in plan** → Official
      Outreach: "1 enrolled". **Today** shows it under **Plan steps due today**; click **Done**.
- [ ] 8.5 On the person page the Plan panel says "Waiting for … to accept". Test date: Thursday;
      click **Accepted**. Message 1 is due Monday (Saturday moved to Monday).
- [ ] 8.6 Test date: the next Thursday (3 days late). Today shows it under **Overdue steps** with
      the message filled in. Leave a `{topic}` in the text and click Done: refused, "Fill in {topic}
      first". Fix the text and click Done. The next step is due 4 days after **this** date.
- [ ] 8.7 Paste a reply into the **Reply Assistant**: the Plan panel shows **Paused** and the step
      leaves Today (the reply shows under Replies waiting). **Resume**: the step is due again.
- [ ] 8.8 With a phone number on the person, step 4 is a **Call**: try **No answer** (due again the
      next working day) and the other outcomes.
- [ ] 8.9 **Quick-log on a plan**: when a button matches the current step, the app asks "Is this
      step N of their plan?" **Yes** moves the plan on; **No** logs an extra touch.
- [ ] 8.10 **Edit → Do not contact** with a reason: the plan stops and outreach is refused.
- [ ] 8.11 Finished plans and Nurture: when all steps are done, Today offers **Nurture** or
      **Lost**; when Nurture ends, a **Nurture check** offers **Enrol again** or **Lost**.

## 9. Conversations (F18) and the Team tab

- [ ] 9.1 On a person page, **Conversation** shows every message with who sent it, the channel
      and the date and time; your messages on the right, theirs on the left, notes in the
      middle. **Show plan and stage events** reveals plan and stage changes.
- [ ] 9.2 Add **From me** on **Call** with an earlier time: it appears in the right place in the
      order. A time in the future is refused.
- [ ] 9.3 **Paste a whole conversation**: copy a real LinkedIn thread, paste it, **Split into
      messages**. Check From and When for each row (fix any), untick anything already there,
      **Save**. A reply in it moves them to Replied and pauses their plan.
- [ ] 9.4 With your last message unanswered, **Suggest next message** says to wait until the
      reply-by date. Accept a suggestion with a 2-day **Expect a reply by** date.
- [ ] 9.5 On the About page, set the **Test date** past that date: **Today → Expired reply
      deadlines** shows the person ("nudge 1 of 2"). **Draft nudge**, then **Mark as sent** with
      a new date: the task goes. Clear the test date afterwards.
- [ ] 9.6 As Admin, **Today → Team**: one row per person with due, overdue, done today, on plans
      and replies waiting over 1 day. As the rep, there's no Team link.

## 10. Reports (F19)

- [ ] 10.1 **Reports** (sidebar) → Who **Me**, Period **This month** → **Generate**: the report opens
      with Activity, Replies and outcomes, Plan adherence, Funnel and Plan performance. It's in
      **Report history**.
- [ ] 10.2 **Download PDF**: the print window shows the report without the sidebar or buttons;
      choose **Save as PDF**. **Download CSV** opens in Excel or Google Sheets with every table.
- [ ] 10.3 As Admin, **Who → Whole team**, **Custom** From–To: one row per person and a Total.
      With AI set up, **Write AI summary** adds 2–3 sentences that only quote the report's
      numbers.
- [ ] 10.4 As the rep, **Who** only offers **Me**, and opening an Admin's team report link shows
      "Page not found".
- [ ] 10.5 **Scheduled reports**: the three defaults are there. **Add schedule** (Weekly, Friday,
      17:30, Whole team, Admins), then **Run now**: a "Scheduled" report appears in history and,
      with email set up, arrives in your inbox with a link that opens it after logging in.
- [ ] 10.6 Online, after adding `CRON_SECRET`: the next day at 19:00 IST the Daily team report
      arrives by itself (Netlify → Logs → Functions shows report-schedules running).

## 11. QA round 1 fixes (v2.4.0)

- [ ] 11.1 The top-left shows the Lumor icon with "Sales Hub", and the browser tab shows the
      same icon (refresh with Cmd + Shift + R if the old one sticks).
- [ ] 11.2 **People → Add person** without a company: "Choose the company." The Company list
      shows your companies; **+ Add a new company** shows a name box.
- [ ] 11.3 On a company page, **People → Add person**: the company is already filled in. Save;
      the person appears under People.
- [ ] 11.4 Company page **Notes → Add notes / Edit notes**: the text saves and stays after a
      reload.
- [ ] 11.5 As Admin, on a duplicate company, **Merge** into the right one: its people move
      across and the duplicate disappears. **Delete** on a company with people says to merge
      or delete them first; on an empty company it deletes.
- [ ] 11.6 As Admin, **Delete** on a person's page removes them (with a confirmation). As a rep,
      there's no Delete or Merge.
- [ ] 11.7 **Settings → Industries**: add one; as Admin, rename it (companies using it follow)
      and delete it. The company form's Industry picks from this list.
- [ ] 11.8 **Today**: after adding 2 people, the bar says "2 of 20 new people today".
- [ ] 11.9 **People → My leads / All leads** switch lists (a small dot shows while loading). If
      you own every lead, both lists are the same; that's expected.
- [ ] 11.10 Password reset: as the rep, type a wrong password 5 times; as Admin, create a reset
      link; the rep sets a new password and logs in straight away.
- [ ] 11.11 AI: the AI tools on a person page answer (no "key refused"). Since v2.5.0 the first tab is **Chat**.

## 12. Calendar, AI chat and Fill with AI (v2.5.0)

- [ ] 12.1 The sidebar reads Today, **Calendar**, Companies, People… and the top-left shows your
      new logo (also on the browser tab; Cmd + Shift + R if the old one sticks).
- [ ] 12.2 **Calendar → Availability**: change your hours (add a second range on a day for a
      lunch break), add a day off, **Save availability**.
- [ ] 12.3 **Calendar → Meeting types → New meeting type**: "Lumor demo", 30 minutes, your Google
      Meet link in **Where**, one question. **Create**. Click **Copy** on its booking link.
- [ ] 12.4 Open the link in a private window (signed out). You see free days and times in your
      time zone. Pick one, fill in a name, an email you can read, a company and a LinkedIn
      link, **Confirm booking**: "You're booked." With email set up, both you and that email get
      a confirmation with a calendar invite.
- [ ] 12.5 Back in the app: **Calendar → Bookings** shows it; the person was added (or linked,
      if the email matches someone), at **Meeting scheduled**, and it's on **Today** that day
      under **Meetings today**. The time you picked is gone from the booking page.
- [ ] 12.6 From the confirmation page (or the email), **Reschedule** to another time, then
      **Cancel booking**. Each shows on the person's conversation as a note.
- [ ] 12.7 Book once without a LinkedIn link: the booking shows **Add as person**; adding them
      links the booking.
- [ ] 12.8 A person page → **AI assistant → Chat**: ask "What should I send?", then "Make it
      shorter". **Use this message** opens it below the chat; edit, **Mark as sent**: it's in the
      conversation. Reload: the chat is still there. **New chat** starts fresh; **Chats** lists
      the old one.
- [ ] 12.9 The AI's drafts offer your own booking link when it suggests a demo.
- [ ] 12.10 **Companies → Add company**: type only a name (e.g. a real company), **Fill with AI**.
      Within a minute the empty fields fill, each marked "Filled by AI. Check it.", with a
      Bangalore office where there is one and a foreign headquarters in the notes. Edit
      anything, save.
- [ ] 12.11 **People → Add person**: name and company, **Fill with AI**: title, persona, level
      and seniority fill in. Fields you'd already filled stay as you typed them.

## 13. Calendar round 2 (v2.6.0)

- [ ] 13.1 **Calendar → Meeting types → New meeting type**: Length → **Custom…** → 25. Add
      questions: a **Dropdown (pick one)** with 3 choices (one per line) marked Required, a
      **Checkboxes (pick any)** question, and a **Paragraph**. You can add up to 10. Create.
- [ ] 13.2 **Calendar → Availability**: on Monday click **Add hours** a few times: 11:00–11:30,
      then 12:00–12:30, 13:00–13:30 appear (edit them if you like). **Save**. The **What people
      see** box lists the next free times for each meeting type; a meeting longer than every
      range on a day shows a warning instead of silently offering nothing.
- [ ] 13.3 Same page: **Send booking emails to** your work address (e.g. you@lumor.tech). Save.
- [ ] 13.4 Open your booking link in a private window on your **phone**: meeting details at the
      top, a month calendar of free days, the day's times, and **Time zone** set to India
      Standard Time (change it and the times change). Pick a time.
- [ ] 13.5 The form: only name, work email, company, phone (with a country flag dropdown, India
      first), LinkedIn and **your own questions**; no "Anything you'd like to cover?" box.
      Required ones have a red star. Try "name@company" (refused: needs .com/.in…), and a short
      phone number (refused). Fix them, book: **You're booked**. The footer says just "Lumor".
- [ ] 13.6 Change the link a little (e.g. add "x" to the end, or remove a letter): a plain "This
      link doesn't work" page, with no link into the Sales Hub.
- [ ] 13.7 Back in the app: the **bell** (top-left, next to the logo) shows **1**, and Calendar
      shows 1. Open the bell: "New booking…". Click it: the meeting opens on the calendar.
      With email set up, your notification address got an email too.
- [ ] 13.8 **Calendar**: switch **Month / Week / Day / List**, go back and forward, **Today**.
      **Whose meetings: Everyone / Just me / a rep**. Click a meeting: who booked, the answers,
      the people on the meeting.
- [ ] 13.9 In the meeting: **Add a teammate** (another rep) → **Add**. Sign in as that rep (or
      ask them): their bell says who added them, the meeting is in their calendar and on their
      Today, and that time is no longer offered on their own booking links.
- [ ] 13.10 In the meeting: **Reschedule** → pick a new time → **Move to this time**. The booker
      gets an email with the new time and a new link; your teammate gets a notification.
      **Cancel** works the same way.
- [ ] 13.11 **Google Meet (after the one-time Google setup in deploy.md):** Availability →
      **Connect Google Calendar** → allow. Book a test meeting: the confirmation page shows
      **Join with Google Meet**, the event is in your Google Calendar with the booker invited,
      and a busy time in your Google Calendar is no longer offered on your booking page.

## 14. The owner's list of 3 November (v2.7.0)

Before you start: Netlify must have **RESEND_API_KEY** and **EMAIL_FROM** (emails), **CRON_SECRET**
(reminders), and **GOOGLE_CLIENT_ID** / **GOOGLE_CLIENT_SECRET** (Meet links), then a fresh deploy.

**Calendar and booking**

- [ ] 14.1 **Calendar → Events** (was Meeting types). Open your demo event → **Edit**. Under
      **Booking form**: Work email and Your name are ticked and locked; tick or untick **Show**
      and **Required** for Company, Phone, LinkedIn and "How would you like to meet?".
- [ ] 14.2 Same dialog, **Emails**: **Name in emails** = "Lumor demo"; **Note in emails** = "To get
      the most from the 30 minutes, have a study you're working on to hand. We'll show you Lumor
      on something like it." Add your office under **In person: address**. Save.
- [ ] 14.3 **Calendar → Availability**: **Your title in emails** = "Co-founder, Lumor". Save.
- [ ] 14.4 Open your booking link in a private window on your phone. The Lumor logo is at the top
      and the bottom. Pick a time: **Work email** is the first box; there's no "* Required" line
      at the bottom.
- [ ] 14.5 The phone box: pick India from the list; once closed it shows **🇮🇳 IN +91**.
- [ ] 14.6 Tick choices in your required checkbox question (the one that failed before), choose
      **Online** or **In person**, and book. You get **You're booked** with only **Reschedule**
      and **Cancel** below it (no "add to calendar" links).
- [ ] 14.7 Your email inbox (the address you booked with): "You're booked: Lumor demo on …" in
      your wording, with the Meet link (or the address for In person), "With: Somnath
      Chakraborty, Co-founder, Lumor", and **Reschedule or cancel**.
- [ ] 14.8 Your rep inbox: "Lumor demo booked: {name}, {company} · {date} at {time} IST" with the
      answers and **Open in Sales Hub**. The bell shows the booking; the meeting is on
      **Calendar**.
- [ ] 14.9 Click **Open in Sales Hub**: the person is at **Meeting scheduled**, with Meeting
      booked (date, link, answers) on the timeline; if they were new, a yellow "From the booking
      page: check details" banner with **Done checking**. If they were on a plan, the plan is
      paused.
- [ ] 14.10 Reminders: book a meeting for the day after tomorrow. About 24 hours before, an email
      "Tomorrow: your Lumor demo at …"; 1 hour before, "Starting in an hour: Lumor demo".
- [ ] 14.11 From the confirmation link, **Cancel** with a reason: the person goes back to
      **Replied**, the plan resumes, and your rep inbox gets "Lumor demo cancelled: …".
- [ ] 14.12 **Calendar**: the person box sits level with Month/Week/Day/List, starts on you, and
      has no "Everyone". Pick another rep to see theirs.
- [ ] 14.13 **Schedule a meeting**: title, date, time, length, "How to meet", **To** (two
      addresses) and **CC**. Send. It's on your calendar; the To addresses get the invitation
      with CC copied (and a Google invite when Google is connected). Click it: To, CC and the
      message show; **Reschedule** lets you pick any date and time.

**Today, People and Companies**

- [ ] 14.14 **Today**: work from earlier days sits at the top under **Backlog (from earlier days)**,
      each with "due … · n days late".
- [ ] 14.15 **Snooze** on any task: choose **Tomorrow**, **In 2 days**, **Next Monday** or a date.
      It disappears and comes back on that day.
- [ ] 14.16 **People**: a red **Backlog · n days** badge on people with late work; **Next action →
      Backlog only** filters to them. **Companies**: a **Backlog** column.
- [ ] 14.17 **Today → Team**: columns Due today, **Backlog**, **Meetings today**, Done today, On
      active plans, Replies waiting. Click any number: the list behind it opens below.

- [ ] 14.17a (v2.7.1) Everyone on **People** with an overdue next action is on **Today** (Backlog,
      "Follow-up: …"). Click **Done · set next follow-up**, type what's next and pick a date: they
      leave Today until then. Someone in Contacted to Trial with no next date shows under **Needs a
      follow-up date**.

**Plans and approvals**

- [ ] 14.18 **Plans → New plan**: the dropdown says **Task**. Pick **Custom…** and type "Send a
      case study". **Template purpose → Custom…** and type your own. **Add step** / **Remove
      step**. Save. Make another plan: your custom names are offered in the list.
- [ ] 14.19 Edit a plan with people on it, change a step, tick "also move the people on this plan"
      and save: the message says how many moved.
- [ ] 14.20 There's no **Approvals** in the sidebar. As a User: add an Official persona or plan
      directly; on a Personal item, **⋯ → Make Official**.

**Reports**

- [ ] 14.21 **Reports → Make a report**: tick a teammate and type an email address under **Email
      to** → **Generate and send**. The report opens; both get the email with the PDF attached.
- [ ] 14.22 The report starts with **Pipeline**: a chart per rep, then people added, companies
      added, new outreach, replied, converted, no response yet, and a stages chart.
- [ ] 14.23 **Download PDF**: a real PDF with the charts and tables. **Email this report** sends
      it again.
- [ ] 14.24 Sign in as the teammate: the bell shows the report; **Reports → Shared with me** lists
      it and it opens.

**v2.7.2**

- [ ] 14.26 A person's page → **Plan**: the **Enrol** button sits level with the plan dropdown.
- [ ] 14.27 The sidebar's **Calendar** number = your meetings today; new bookings show on the bell.
- [ ] 14.28 **Events → New event**: the **Link code** is random (e.g. k7m2q9xa). Rename the event
      later: the link stays the same.
- [ ] 14.29 **Availability → Why some times are missing**: each day's hours, what's taken out
      (Google busy times, meetings) and times offered. On your booking page, unbookable days are
      in subtle red.
- [ ] 14.30 Open a meeting → **Add someone to the meeting → Custom: any email address…** → type an
      email → **Add**. They appear as Guest and get the invite (in Google Meet too when
      connected). Close the pop-up: it closes at once.
- [ ] 14.31 **Today → Your meetings**: today's and the next 7 days' meetings, with **Join** and
      **Details**.
- [ ] 14.32 **Plans**: no "(draft)" names, no Archive; open one of your plans → **Delete**.

**v2.7.4**

- [ ] 14.33 Calendar → Availability → **Send me a test email**: it arrives, or the message says why
      not.
- [ ] 14.34 Book from your phone: first the introduction with **Choose a time**, then the time zone
      on top of the calendar, then your details.
- [ ] 14.35 The person who booked gets one email from **Lumor**, subject "{event title} · {date}",
      with your text and a calendar file, and no "Invitation from an unknown sender".
- [ ] 14.36 Your rep inbox gets "… booked: …".
- [ ] 14.37 Try to book the same time again in another window: it's gone, or refused.
- [ ] 14.38 Availability → **Why some times are missing**: every missing time has a reason.

**v2.7.5**

- [ ] 14.39 Events: each card says **● Online** or **○ Offline**; **Go offline** / **Go online**
      switch it; there's no "Gap after" field.
- [ ] 14.40 **Delete** an event: a confirmation, then it's gone and its link says it doesn't work.
- [ ] 14.41 On your booking page: "N times available" under the day; taken times are grey and
      crossed out; unavailable dates are black.
- [ ] 14.42 Book an online meeting (with Google connected). Open the email or invite the person
      got and your own Google Calendar event: the Meet link is exactly the same. Add a teammate
      or guest to the meeting: they get the same link too.
- [ ] 14.43 Calendar: open a meeting, close it and straight away click another: it opens. Cancel
      one, close it, and click another: it opens.
- [ ] 14.44 Your booking page: today has times (any time later today). A time that's busy in
      your Google Calendar is still offered.
- [ ] 14.45 Your booking page on a laptop: each date sits right under its day (Mon, Tue…).
- [ ] 14.46 After the Google steps in docs/deploy.md (Meet REST API, the new permission) and
      **Reconnect Google**: book a new online meeting. Join from your account and from the
      booker's email on a phone signed in with a different (or no) Google account: both are in the
      same call straight away, nobody waits.
- [ ] 14.47 On an iPhone, book a meeting: the page doesn't zoom in when you tap a box, and "You're
      booked" fits the screen with the Lumor logo fully visible.
- [ ] 14.48 Calendar → Availability → **Check Google Meet**: green "Google Meet works…" (or a red
      message saying exactly what to fix; fix it and check again).
- [ ] 14.49 Open a meeting on the Calendar: the link is shown as text under **Join Google Meet**,
      with "Open: anyone with this link can join at any time, without asking."
- [ ] 14.50 Book a new online meeting. Open the link from the booker's email on a phone and from
      Lumor on your laptop (any Google account, or signed out): both land in the same call, with
      no "Ask to join", even an hour before the start.

**Calendly (only if you still use it)**

- [ ] 14.25 Follow docs/deploy.md → "Calendly". Book on Calendly: the person gets Meeting booked
      (or is created, flagged "From Calendly: check details") and their owner gets the email.

## 15. Phone check

- [ ] 14.1 On your phone (or Chrome's device toolbar), Today, People, a person's conversation and a booking page work: the menu collapses
      to a button, nothing runs off the side of the screen.

## 15. The owner's list of 4 November (v2.8.0)

- [ ] 15.1 **Today**: only today's meetings show (no "Next 7 days"). Book a meeting for later
      today from another browser: within a minute (or when you come back to the tab) it appears;
      cancel it and it disappears.
- [ ] 15.2 Open a company → **Offices → Add office**: "Corporate office", London, United Kingdom,
      tick **Main (corporate) office**. Ask a teammate to add "Bangalore office" on the same
      company. Both show with **Owner** and **Added by**; the main office has the "Main office" tag.
- [ ] 15.3 **Add person** on that company: the **Office** choice lists its offices; pick Bangalore
      office. The person page shows the office and who added them; the company's People list shows
      the office.
- [ ] 15.4 Edit the teammate's office and change its **Owner** (as an Admin): the teammate's bell
      shows "New owner for the office …". Do the same with a person's or company's owner.
- [ ] 15.5 **Add company** → type a name → **Fill with AI**: the **Ask AI about this company** box
      opens. Ask "Where are their offices in India?", then **Add to notes**. Then **Add company**:
      it's added. Try again with the same name: "… already exists. Open it" shows right next to
      the buttons.
- [ ] 15.6 **Today** → a follow-up or backlog item → **Remove** (before Snooze) → the confirmation →
      **Remove follow-up**: it's gone, and stays gone after a reload.
- [ ] 15.7 On a person who replied, **Suggest next message** (or ask the AI chat) for a demo: the
      message gives your booking link (Calendar → Events, your first event that's online) and
      says they can also reply with a date and time that suits them. No other links.

## 16. The owner's second list of 4 November (v2.9.0)

- [ ] 16.1 On a person with a follow-up or backlog on Today, open their page and log anything (for
      example **From me → Channel: Call**, "Called, no answer", **Add to conversation**). Go back
      to **Today**: they're gone from the list straight away. On **People**, their red Backlog
      badge is gone too.
- [ ] 16.2 On Today, use **Done · set next follow-up** or **Snooze** on an item: it disappears at
      once. Open someone from Today, log something, press the browser's Back button: Today is
      already up to date.
- [ ] 16.3 A meeting today that has ended (its end time has passed) is no longer under
      **Today's meetings**; meetings still to come are.
- [ ] 16.4 **Companies**: listed A–Z. **Sort by → Recent activity first**, then **Newest added
      first**: the order changes. **Filters → Needs action → Has a backlog**: only those
      companies, with a chip "Needs action: Has a backlog"; click the chip's × to clear it. The
      **Last activity** column shows a date or "Never".
- [ ] 16.5 **People**: listed A–Z; try **Sort by → Backlog first** and **Filters → Activity →
      No activity in 30 days**. The filters stay folded away until you click **Filters**.
- [ ] 16.6 On a person, the conversation box has **Follow-up**: type a next action, pick a date
      (today), add a note, **Set follow-up**. The note shows in the conversation, the Next action
      at the top changes, and they're on **Today** under Follow-ups due.
- [ ] 16.7 On a person's AI chat, click **They accepted my LinkedIn request: first message?**:
      the AI writes a short first message based on their role and company.
- [ ] 16.8 Click the **mic** next to Send in the AI chat. Allow the microphone, say a question,
      click **Stop**: the words appear in the box. Try the mic in **Ask AI about this company**
      (Add company → Fill with AI) and in **Paste a whole conversation**, and once on your phone.

## 17. Outreach Desk in the AI assistant panel (v2.10.0)

- [ ] 17.1 Open a person you've worked with before: the **AI assistant** panel shows a thread with
      everything already logged (messages, their replies, notes, calls, stage and plan events),
      oldest first. Your earlier AI chats on them show too.
- [ ] 17.2 The panel asks **Your title, for signatures** once: type it, **Save title**.
- [ ] 17.3 On a new person: fill **Who they are**, pick **LinkedIn message**, **Initiate**: 2
      options with labels and a tip. **Copy** one (paste it somewhere to check), then **Mark as
      sent**: a blue bubble on the right.
- [ ] 17.4 **Their reply**, pick **WhatsApp**, paste a reply, **Add reply & draft**: a bubble on
      the left, short WhatsApp drafts, the tip starts with the reply type and the Reply type box
      shows it; if they were on a plan, it's paused.
- [ ] 17.5 **Ask AI**, pick **Email**, type "make it shorter", **Draft**: email drafts with subject
      lines.
- [ ] 17.6 A draft with `{slot 1}`: **Mark as sent** says "Fill in {slot 1} first" and opens the
      text to edit; replace it, then Mark as sent works.
- [ ] 17.7 Pick **Call**, **Ask AI**, **Draft**: a talk track (opening, questions, objection,
      close) with **Mark as called**.
- [ ] 17.8 **Dictate**: allow the microphone, speak, Stop: the words appear in the box.
- [ ] 17.9 **Summarise conversation** → **Summarise**: the summary appears; Save as note works.
- [ ] 17.10 The Dashboard and Today still count the messages and replies you logged here.

## 18. Reports you can shape, follow-ups on People, Today by day (v2.11.0)

- [ ] 18.1 **Reports → Make a report → Period: Today → Generate.** Compare **New outreach** with
      Today's "x of 20 new people today": they match. Replied and Converted match what you see on
      People.
- [ ] 18.2 The report's **What happened** section lists the companies and people added today and
      everyone contacted, with the message text, the rep and the company.
- [ ] 18.3 Switch **Include in report** off on **Funnel**: it folds away. **Download PDF** and
      **Download CSV**: the Funnel isn't in them. Switch it back on.
- [ ] 18.4 **Edit numbers**, change one number, **Save numbers**: it's marked as edited, and the
      PDF and CSV show the new number. **Undo all edits** puts the original back. People and
      Today are unchanged.
- [ ] 18.5 **People → Filters → Activity → Active today**: only people with something done today.
- [ ] 18.6 On a row with no next action, **Add follow-up** → Tomorrow → **Save follow-up**. On a
      row with one, **Edit** changes the date. Today (Next day) shows it.
- [ ] 18.7 **Today → Next day**: what falls due tomorrow, and tomorrow's meetings. Go up to 7 days
      ahead. **Previous day**: what's still open from that day and what you logged. **Back to
      today** returns.

## 19. A simpler report with Events of the day (v2.12.0)

- [ ] 19.1 On a person, choose **Connection request** in the conversation box, type a note, **Log
      connection request**: "Connection request logged", and the AI assistant's thread shows it.
- [ ] 19.2 **Reports → Period: Today → Generate.** The Pipeline shows five numbers (New outreach,
      Follow-ups, Responded, Demos scheduled, Demos conducted) and one table, with no charts.
- [ ] 19.3 Activity shows Connection requests, Messages, Emails, Calls and Calls connected. There's
      no Plan adherence, Funnel or Plan performance.
- [ ] 19.4 **Events of the day**: counts on top, then each company (a **New** pill if added today)
      with its people (a **New** pill if added today), each with facts and a summary (Offered,
      They said, Outlook, Next step). An existing company with a new person shows the person as
      New.
- [ ] 19.5 Switch **Include in report** off on any section, then on again (or use **Include it
      again**). Reload: it stays as you left it. Try it on your phone too.

## 20. Downloads, follow-ups by default, loading, My tasks (v2.13.0)

- [ ] 20.1 On a report, switch **Include in report** off on a section and click **Download PDF**
      straight away: that section isn't in the PDF. The same with **Download CSV**.
- [ ] 20.2 On a person, choose **From me**, type a message: **Next follow-up** already shows
      tomorrow. Change it or leave it, **Add to conversation**: the person's Next action date is
      that day. **Add person**: Next action date starts on tomorrow.
- [ ] 20.3 Click between pages (Companies, People, Reports) and change a filter: a small
      "Loading…" pill with a spinning circle shows at the top until the page is ready.
- [ ] 20.4 The sidebar says **My tasks**. Under the list, **What you logged today** shows each
      person with their follow-up date; change one and **Save**: it moves on the list. **Previous
      day** shows the same for that day.

## 21. Plan follow-ups, history and the next follow-up at the top (v2.14.0)

- [ ] 21.1 Open each plan you use (**Plans** → the plan). Under every step it says when the next
      step follows ("Step 3 follows 4 days later."). If a number is now on the wrong step, **Edit**
      and move it: each step's **Follow up after (days)** is the gap _after_ that step.
- [ ] 21.2 On someone on a plan, do the current step (**Done**). The Plan panel shows the next
      step due that step's follow-up days later; on that day it's on **My tasks** (use **Next
      day** to look ahead).
- [ ] 21.3 Take someone with messages already logged and no plan; enrol them. The Plan panel and
      the top of the page show the right step (for Official Outreach after one LinkedIn message:
      step 3 of 5), not step 1.
- [ ] 21.4 For someone already on a plan at the wrong step: **Switch, match or stop this plan** →
      **Match step to history**: the step moves to match what's logged.
- [ ] 21.5 At the top of a person on a plan: **Next follow-up** shows the plan's date and step.
      Set a follow-up for them (conversation → **Follow-up**): the top shows your date "ahead of the
      plan's", and My tasks shows the step on your date instead.

## 22. One follow-up everywhere (v2.14.1)

- [ ] 22.1 Put someone on a plan from their page. The top shows the next follow-up; **People**
      shows the same date in Next action, and **My tasks** shows them on that day (use **Next
      day** if it's later).
- [ ] 22.2 On **My tasks**, change that person's follow-up date (beside the log, or Set next
      follow-up). Open their page: the Plan panel's step is due on the new date, and so is the top.
- [ ] 22.3 On **People**, **Edit the follow-up** for someone on a plan and pick another date: My
      tasks and their page follow.
- [ ] 22.4 Do the plan step (**Done**): the follow-up moves to the next step's date everywhere.

## 23. My tasks loads, in three tabs (v2.14.2)

- [ ] 23.1 Open **My tasks**: the list appears within a few seconds.
- [ ] 23.2 Three tabs show at the top with counts: **New outreach**, **Follow-ups**, **Calls**.
      Connection requests are under New outreach, with the "new people today" target; call steps
      and meetings under Calls; replies and messages under Follow-ups.
- [ ] 23.3 Do a task (Done or Snooze): it leaves the tab and the count goes down.

## 24. Reports by the date registered, demos from the conversation (v2.15.0)

- [ ] 24.1 Open someone you contacted before. In **Conversation**, add a message **From me** and
      set its date to a few days ago (say 13 Nov). Make a report for **Today**: they're not in
      Events and Follow-ups doesn't count them. Make one for **13 Nov** (Custom dates): they are,
      and Follow-ups counts them.
- [ ] 24.2 Add a new person and log a first message dated a few days ago. Today's report doesn't
      count them; that day's report shows them as **New** under **New outreach (people added)**.
- [ ] 24.3 Add a reply **From them** that says e.g. "Thursday 3 pm works for the demo". Today's
      report counts 1 under **Demos scheduled**, and the person shows **Demo scheduled**.
- [ ] 24.4 The report has no **Replies and outcomes** section, and Events has no row of five
      counts at the top. The Pipeline table's first column is **New outreach (people added)**.

## 25. Outreach sprints and Add many (v2.16.0)

- [ ] 25.1 In Sales Navigator, open a lead list. For 3 people, open ⋯ → **Copy LinkedIn.com URL**
      and paste each link on its own line in **People → Add many**. Type a company in **Company
      for lines without one** (or add ", Name, Title, Company" after each link). Click **Add 3
      people**: "Added 3 people". Adding the same links again lists them as already added.
- [ ] 25.2 **My tasks → Start connection sprint**: the first card shows a person you haven't
      contacted, with a note written for them and "0 of 20 sent today · 0 of 100 this week".
- [ ] 25.3 Click **Open profile** (LinkedIn opens in a new tab) and **Copy note**. On LinkedIn,
      click Connect → Add a note, paste, send. Back in Sales Hub click **Sent ✓**: the next card
      appears and the count goes up.
- [ ] 25.4 Make a note longer than 300 characters: **Sent ✓** greys out and the count turns red.
- [ ] 25.5 Open that person's page: the Plan panel shows Official Outreach, waiting for them to
      accept; the conversation shows the note you sent.
- [ ] 25.6 **My tasks → Start follow-up sprint**: they're under **Waiting for acceptance**. When
      someone accepts on LinkedIn, click **Accepted**: their plan's next message gets its date.
      On that day the message shows under **Messages to send**, written for you.
- [ ] 25.7 Someone who replied "Interested" (logged in their conversation) shows as **Book the
      demo**, with a reply that includes your booking link.

## 26. LinkedIn emails from Gmail (v2.17.0)

Do the "LinkedIn emails from Gmail" steps in [deploy.md](deploy.md) first (Gmail API on, the
Gmail permission added, `CRON_SECRET` on Netlify).

- [ ] 26.1 **My tasks → Start follow-up sprint**: the **LinkedIn emails** box says to connect Gmail.
      Click **Connect Gmail**, pick the Gmail your LinkedIn emails go to, tick every box, Continue.
      You're back on the follow-up sprint with "Gmail connected".
- [ ] 26.2 Click **Check now**: "Read N LinkedIn emails…" (or "No new LinkedIn emails"). The list
      shows the last emails read and what happened to each.
- [ ] 26.3 When someone you sent a request to accepts on LinkedIn, wait for LinkedIn's email (or
      click Check now after it arrives): they leave **Waiting for acceptance**, and their page
      shows Request accepted with the time of the email and the plan's next step dated from it.
- [ ] 26.4 When one of your people messages you on LinkedIn: their page shows **Reply received**
      with what they wrote, the follow-up is **Respond** today, and the follow-up sprint shows
      them as **Answer the reply** with a reply written for you.
- [ ] 26.5 An email from someone who isn't in Sales Hub shows "Not matched" with their name.
      Click Check now again: nothing is logged twice.
- [ ] 26.6 Calendar → Availability still shows Google connected, with "LinkedIn emails: Sales Hub
      reads…".

## 27. Claude connector (v2.18.0)

- [ ] 27.1 In Terminal: `curl -i -X POST https://lumor-sales.netlify.app/api/mcp` answers `401`
      with a `WWW-Authenticate` line that contains `resource_metadata`.
- [ ] 27.2 claude.ai → **Settings → Connectors → Add custom connector**: name `Lumor Sales Hub`,
      URL `https://lumor-sales.netlify.app/api/mcp`, **Add**, then **Connect**. Sales Hub's login
      says "Log in to connect Claude to your Sales Hub." Log in; the page "Allow Claude to read and
      update your Sales Hub data" opens. Click **Allow**: you're back in Claude, connected.
- [ ] 27.3 In a new chat (connector turned on): "Search my Sales Hub people for <a name>". Claude
      lists them (search_people). "Show me everything about <that person>": details, stage, the
      conversation (get_person).
- [ ] 27.4 On a test person: "Log that I sent <name> this LinkedIn message: …" (log_activity). On
      their Sales Hub page the message is there, and the history says "<your name> via Claude".
      Ask again straight away: Claude says it breaks a cadence rule and when the next touch is
      allowed; it only logs it if you say "log it anyway".
- [ ] 27.5 "What changed in my Sales Hub in the last hour?" (list_changes): that person is listed.
- [ ] 27.6 Ask Claude to research the test person and save it (save_research): their page shows
      **Current tool** and a **Research** card.
- [ ] 27.7 Sales Hub → **Settings → Connected apps**: Claude is listed. **Revoke**: "Access
      revoked." Claude's next request fails until you Connect again.

## 28. Claude moves the pipeline (v2.19.0)

Use a test person on a plan whose first step is a connection request, in a chat with the Lumor
Sales Hub connector on.

- [ ] 28.1 "Log that I sent <name> a connection request." Claude says it was logged as step 1. On
      My tasks, their step 1 is gone (it shows under What you logged today with "Follow-up: Check
      acceptance"). Their page says they're waiting for acceptance. The next days, they don't show
      in the backlog.
- [ ] 28.2 On another person whose request you logged earlier and who still shows as overdue: "Mark
      <name>'s connection request step done, waiting for acceptance, check back in 4 days." They
      leave the backlog. In 4 days they're back on My tasks as "Check-in: Waiting for them to
      accept…", due that day (not "late since" the first date).
- [ ] 28.3 "Put <name> in Nurture until <a date next month>." Their page shows the plan paused; My
      tasks doesn't show them. Asking Claude to log a message for them is refused (Nurture).
- [ ] 28.4 "<name> and I had a call; put them on step 3, due Monday." Their page shows step 3, due
      Monday.
- [ ] 28.5 "Change step 2 of <your plan> to say: …" The plan's page shows the new text (a new
      version).
- [ ] 28.6 "Show my drafts for <name>", then "delete the first one". The draft is gone from their
      Outreach Desk.
- [ ] 28.7 "Set my outreach target for today to 7." My tasks says "… of 7 new people today".

## 29. Content Library, phase 1 (v2.20.0)

On the live site, as an Admin. First download the test files from **Settings → Content → Test
files** (DEMO-000_v1.zip, DEMO-000_broken.zip, sample-deck.pdf).

- [ ] 29.1 The menu has **Content Library**. It opens with counts (all 0), tabs Tutorials · Demos ·
      Decks · YouTube, and "Nothing here yet".
- [ ] 29.2 Demos tab → **New asset**: ID `DEMO-000`, title "Test demo", **Create**. Its page opens:
      DEMO-000, Standard, Draft, "No upload yet".
- [ ] 29.3 **Upload new version** → DEMO-000_broken.zip, change note "test" → **Upload**. It's
      refused: "4 problems", listed one per line (wrong asset_id, missing screen, unknown chapter,
      hotspot outside the canvas). The asset is still Draft with no version.
- [ ] 29.4 **Upload new version** → DEMO-000_v1.zip, change note "First version" → **Upload**. "Version
      1 uploaded and marked Ready." The page shows Ready, Version 1, the thumbnail, 2 chapters and 5
      steps. **Versions** shows v1 (current), your note, your name, and a Zip link that downloads.
- [ ] 29.5 Decks tab → **New asset** "Sample deck" (gets DECK-001) → upload sample-deck.pdf → "PDF, 2
      pages" and **Open the PDF** opens it.
- [ ] 29.6 Demos tab → **New asset** with no ID → it gets **DEMO-001**. The counts say Demos 2 (2
      standard · 0 client), Decks 1.
- [ ] 29.7 **Edit details** on DEMO-001: Made for a company (pick one), Based on DEMO-000, a tag →
      Save. The list shows "Made for <company>" and the tag; the scope and tag filters find it.
- [ ] 29.8 **Retire** DEMO-001 → it leaves the list and the Demos count; Filters → Status → Retired
      shows it. Edit details → Status Draft restores it.
- [ ] 29.9 Through Claude (connector on): "List my Content Library demos" → DEMO-000 and DEMO-001.
      "Create demo DEMO-010 called Claude test" → it appears with that ID; the next one made in the
      app is DEMO-011. Attach DEMO-000_v1.zip in Claude and ask it to upload it to DEMO-010 (Claude
      will need to change the manifest's asset_id to DEMO-010 first) → version 1 appears.
- [ ] 29.10 Settings → Content: set the privacy policy URL → Save → "Last changed … by <you>".
- [ ] 29.11 Log in as a User (not Admin): Content Library and the asset pages show, but no New
      asset, Upload, Edit or Retire buttons; Settings → Content is read-only.
- [ ] 29.12 Nothing else changed: My tasks, People, a person's page, Plans and the Claude connector
      ("Who's due today?") work as before.

## 30. Content Library, phase 2: the player and deck viewer (v2.21.0)

On the live site. Use DEMO-000 and the sample deck from section 29 (or upload them again).

- [ ] 30.1 Open **Content Library → DEMO-000**. Click **Preview**. Preview as **A person** → pick
      someone → **Make preview link** → **Open preview**. A new tab says "Hi {first name}, thanks
      for making time to explore Lumor.", "In about 2 minutes…", and the orange "Internal preview,
      not tracked". Name is filled in with the first name; Email is empty.
- [ ] 30.2 Click **Not {name}? Continue as a guest** → "Welcome to Lumor." and the name is gone.
- [ ] 30.3 Click **Start the walkthrough** with the form empty → "Please enter your name." and
      "Please enter your email.". Type a bad email → "Please enter a valid email address.". Fill it
      in properly → Start.
- [ ] 30.4 Guided: the blue ring sits exactly on the "+ Create with AI" button, with "Start with
      AI" beside it. Click the ring → step 2. Press → and ← on the keyboard → it moves.
- [ ] 30.5 Click **Switch to Autoplay** on step 2: it stays on step 2, a cursor moves to the
      button and "clicks", and it goes on by itself. Click **Switch to Guided**: it stays on the
      step it reached.
- [ ] 30.6 Use the **chapters** list → "See the findings" jumps to step 4. **Next**, **Finish** →
      "Thanks for exploring Lumor.".
- [ ] 30.7 Click **Submit** with nothing chosen → three messages. Pick **Other** → "Which tool?"
      appears and is required. Picking a tool in question 2 removes it from question 4. Choose
      **Book a call** → Submit → "Thank you, {name}." with **Book a call** (opens your booking
      page; or "We'll reach out shortly." if you have none and Settings → Content has no booking
      link). **Watch again** starts over.
- [ ] 30.8 **iPhone, upright:** copy the preview link (Copy in the Preview window) and open it on
      the phone. The screen shows with black bars above and below, the callout under it, the
      controls at the bottom. The ring is on the button and easy to tap. Tap the phone button
      (**Rotate**) → "Turn your phone sideways for the best view" → Close.
- [ ] 30.9 **iPhone, sideways:** the picture fills the screen; the controls float over the bottom
      and hide after 3 seconds (tap to bring them back); the ring is still on the button.
- [ ] 30.10 **Android Chrome** (if you have one): Rotate goes fullscreen and sideways by itself.
- [ ] 30.11 **Safari on a Mac** and **Chrome on a computer**: 30.1–30.7 look and work the same;
      **Fullscreen** works.
- [ ] 30.12 Deck: open the sample deck → **Preview** → as **A company** → open. "Welcome, {Company}
      team." / "Here's the deck we put together for you." → **View the deck** → "Page 1 of 2",
      Next page, swipe on the phone, **Download** saves the PDF.
- [ ] 30.13 Preview → **Recording mode**: only the picture, playing by itself, no buttons.
- [ ] 30.14 Make an asset for a company (Edit details → Made for a company). On its page, **Client
      logo → Upload logo** (a PNG). Its preview says "Lumor × {logo}". Other assets for that
      company show the same logo.
- [ ] 30.15 Change one letter of a preview link → "This link is no longer active…".
- [ ] 30.16 As a User (not Admin): Preview works; no Client logo buttons.

## 31. Content Library, phase 3: share links and tracking (v2.22.0)

On the live site, with a Ready demo (DEMO-000 from section 29). Use a phone or a private window for
"the viewer": being signed in to Sales Hub makes a visit internal (not counted).

- [ ] 31.1 Open a person → **Share**. The panel lists Ready items under Tutorials / Demos / Decks
      (retired ones are missing). Tick the demo, leave the settings → **Create links**. You see the
      link with **Copy**, **Preview** and **Add to draft**, and "1 link made.".
- [ ] 31.2 Close the panel: the person's conversation shows "Content shared: DEMO-000 …" with the
      link. My tasks for that person is unchanged (sharing isn't outreach).
- [ ] 31.3 **Add to draft** → AI assistant drafts have a new draft with the link.
- [ ] 31.4 Open the link in a **private window** (or on your phone). Wait a few seconds, click
      through a few steps. On the asset page → **Share links** tab: Opens 1, Viewers 1, the
      furthest step.
- [ ] 31.5 Open the same link in your normal (signed-in) browser, and click **Preview**: the
      numbers don't change.
- [ ] 31.6 Paste the link in a LinkedIn message to yourself (don't send to a prospect) so LinkedIn
      shows its preview: the numbers don't change.
- [ ] 31.7 Share again with **Link settings**: Mode Autoplay, Set the form → Email required, a last
      day of tomorrow, a note. Open it privately: it plays in Autoplay and asks for the email.
- [ ] 31.8 Fill the form with that person's own email → the session is matched to them (no Demo
      lead). Fill it on another link with a new email → **Content Library → Demo leads** shows it.
      Use the name of someone who exists with a different email → "Possible duplicate".
- [ ] 31.9 On a Demo lead: **Promote** → a new person appears in People. On another: **Link** →
      choose a person. **Dismiss** → it moves to the Dismissed tab.
- [ ] 31.10 Company page → **Share** → for the company: the link's welcome says "Welcome, {Company}
      team.".
- [ ] 31.11 People list → tick 2–3 people → **Share content** → one link each.
- [ ] 31.12 Person on a plan: Share with **Mark current plan step as done** → the plan moves one step.
- [ ] 31.13 Share links tab → **Switch off** a link → opening it says "This link is no longer
      active…".
- [ ] 31.14 Retire an asset that has a link: the old link still plays; the asset isn't in the Share
      panel any more.
- [ ] 31.15 Ask Claude: "Make a share link for DEMO-000 for {person}" and "Who opened my links this
      week?" → it uses the new tools.
- [ ] 31.16 Everything from before still works: My tasks, People, Companies, the conversation, the
      bell, reports (the activity and notification tables were rebuilt).
- [ ] 31.17 (v2.22.1) Paste a share link in a LinkedIn message box or a WhatsApp chat to yourself
      (don't send it to a prospect). The card shows "{Asset title} · Lumor", "A short walkthrough
      of Lumor, the AI-native research platform." and the asset's picture (or the Lumor logo),
      never "sales hub" or "prospecting". A deck says "A deck from the Lumor team.". LinkedIn
      keeps old cards for a while: check a link made after the update, or use LinkedIn's Post
      Inspector.
- [ ] 31.18 (v2.22.1) Ask Claude to make a company link: its reply says no Content shared entry
      was logged.
- [ ] 31.19 (v2.22.2) Settings → Content → Edit: "Default for new links" has four fields; Mobile
      number shows **Optional**, Name, Email and Company **Required**. The Q4 option list is gone.
- [ ] 31.20 (v2.22.2) Share a demo with someone, open the link in a private window: **Mobile
      number (optional)** with a flag and +91 (or your browser's country). Click it, type "uni" →
      United Kingdom / United States… pick one → the code changes. Type a short number → "Please
      enter a valid mobile number for {country}." Fix it → Start.
- [ ] 31.21 (v2.22.2) Use a new email: **Content Library → Demo leads** shows the number as
      "+91 98765 43210". **Promote** → the new person's phone is that number. On another lead,
      **Link** to someone with no phone → their phone is filled; to someone with a phone → it's
      unchanged.
- [ ] 31.22 (v2.22.2) Share panel → Set the form → Mobile number **Required**: the link won't
      start without a valid number. **Off**: no mobile field.
- [ ] 31.23 (v2.22.2) Finish the demo: question 4 is a text box marked (optional); Submit works
      with it empty.
- [ ] 31.24 (v2.22.2) A link you made before today still opens and asks for the mobile as
      optional.

## 32. Content Library, phase 4: insights in the CRM (v2.23.0)

Use a demo you shared before (or share one now) and open its link in a private window (a
signed-in visit never counts). Check on the live site.

- [ ] 32.1 Open the asset → tabs read Overview, **Shares**, **Analytics**, **Responses**,
      Versions. Old "Share links" addresses still open Shares.
- [ ] 32.2 Shares: after a private-window visit where you filled in the form, **Identified**
      shows the name; after the end screen, **Rating** shows the stars and the next step.
- [ ] 32.3 Shares → **Edit expiry** → pick a day next week → Save: "Until {day}". Edit expiry →
      **No end date**: the date goes. Someone else's link has no Edit expiry for a User.
- [ ] 32.4 Analytics: open the link in 2–3 private windows and stop at different steps (say 2, 4
      and the end). The **Step funnel** counts match what you did (each viewer counted once at
      their furthest step); the biggest drop is marked. Completion rate = viewers who finished ÷
      viewers.
- [ ] 32.5 Responses: each answer shows who, email, **mobile** (+91…), company, rating, tool,
      features, question 4 text and next step. The mobile number opens your phone app.
- [ ] 32.6 Content Library list: each demo shows "N links · N opens · N% completed · N★". The
      activity row switches between 7, 30 and 90 days.
- [ ] 32.7 The person's page: **Content shared** card with the demo, opens, furthest step,
      completed, rating and next step, and Copy / Preview. The company page shows the same for
      its people.
- [ ] 32.8 The person's conversation shows **Opened**, **Completed**, the rating line, once each,
      not once per step. The top still says it's **your** turn as before (not "they replied").
- [ ] 32.9 The bell: one alert for the first open, one for completed, one per end-screen answer;
      opening the link again doesn't send another.
- [ ] 32.10 Answer **Book a call** on the end screen → **My tasks → Follow-ups → Content
      follow-ups** shows "{Name} chose Book a call on {Asset}" at the top. Their plan step and
      next follow-up date on the person page are unchanged. Click **Done** → it goes.
- [ ] 32.11 A link opened but not finished shows "stopped at step x of y" the next day; one
      finished shows "completed…" from the next day. Logging a message to them makes it go.
- [ ] 32.12 Ask Claude: "How is the demo link I sent {name} doing?" → it uses get_link_stats.
      "Show me end-screen answers this week" → list_end_responses with the mobile. "What's on my
      list today?" → includes content follow-ups. Claude shows 43 tools (if not: Customize →
      Connectors → Sales Hub → Disconnect, then Connect).
- [ ] 32.13 Delete a test person who had a demo link: it works; their link now says it's no
      longer active.

## 33. Content Library: one combined QC of Phases 2–5 (v2.24.0, D-076)

One walkthrough on the live site, replacing separate checks of sections 30–32 and Phase 5.
Steps marked **[Claude]** can be checked by Claude through the Sales Hub connector: ask it and
skip the step yourself. Everything else needs your eyes. Before you start: in Claude,
**Customize → Connectors → Sales Hub → Disconnect**, then **Connect**, so it sees all 52 tools.
"Private window" = a private/incognito window on your computer (a signed-in visit never counts).

**A. Set up (5 minutes)**

- [ ] 33.1 Add a test company **QC Test Co** and a test person **QC Tester** at it, with an email
      you'll recognise (e.g. qc-tester@example.com) and an Outreach plan applied.
- [ ] 33.2 Make sure DEMO-000 (or any demo) is **Ready** with a version, and a deck (DECK-…) is
      Ready. **[Claude]** "Is DEMO-000 ready, and which version?" (`get_asset`).

**B. Share**

- [ ] 33.3 Person page → **Share** → tick the demo and the deck → **Link settings**: Form → Mobile
      **Optional**, a last day next week → **Create links**. Each link has Copy, Preview, Add to
      draft. **Add to draft** on the demo link → AI assistant drafts has it.
- [ ] 33.4 The person's conversation shows "Content shared…"; their plan step and next follow-up
      didn't change. **[Claude]** "Show QC Tester's share links and plan step" (`get_person`,
      `list_share_links`).
- [ ] 33.5 Company page → **Share** → for the company → open that link privately: "Welcome, QC
      Test Co team.". People list → tick 2 people → **Share content** → one link each.
      **[Claude]** "List today's share links" (`list_share_links`).
- [ ] 33.6 Share again with **Mark current plan step as done** ticked → the plan moves one step.
      **[Claude]** (`get_person`).

**C. View as the prospect: computer**

- [ ] 33.7 Open the demo link in a private window: "Hi QC, thanks for making time…", name filled
      in, Guided / Autoplay choice. **Not QC? Continue as a guest** clears the name. Start with
      the form empty → the error messages; a bad email / short mobile → their messages.
- [ ] 33.8 Fill the form with the person's own email and a mobile → Start. Guided: the ring sits on
      the button; ← → keys move; **Switch to Autoplay** stays on the same step, then **Switch to
      Guided**; the chapters list jumps; Fullscreen works (Chrome and Safari on a Mac).
- [ ] 33.9 Finish → end screen: Submit with nothing → three messages; **Other** → "Which tool?"
      required; question 4 is optional text; choose **Book a call** → "Thank you, QC." and Book a
      call opens your booking page. **Watch again** starts over.
- [ ] 33.10 Open the same link in your signed-in browser and with **Preview** (orange "Internal
      preview, not tracked"): numbers don't change (step 33.17). Preview → **Recording mode**:
      only the picture, playing by itself.
- [ ] 33.11 In a second private window (or another browser), open the demo link, stop at step 2,
      and close it. In a third, use a **new email** and the name of someone already in People.

**D. View as the prospect: phones (do these together)**

- [ ] 33.12 **iPhone, upright:** open the demo link: black bars above and below, callout under
      it, controls at the bottom, ring on the button and easy to tap. **Rotate** → "Turn your phone
      sideways…" → Close.
- [ ] 33.13 **iPhone, sideways:** the picture fills the screen; controls hide after 3 seconds (tap
      to bring back); the ring stays on the button. The mobile field's country list searches
      ("uni" → United Kingdom…).
- [ ] 33.14 **iPhone:** open the deck link → **View the deck** → "Page 1 of N", swipe, **Download**
      saves the file.
- [ ] 33.15 **Android Chrome** (if you have one): Rotate goes fullscreen and sideways by itself;
      the demo plays.
- [ ] 33.16 **WhatsApp / LinkedIn card:** paste a share link in a chat to yourself (not to a
      prospect): "{Asset title} · Lumor", the one-line description and the asset's picture.
      (Claude checked on 12 Dec that the title, description and picture tags are in the page
      WhatsApp reads; this is only the visual check. A pasted link is never counted.)

**E. What Sales Hub shows**

- [ ] 33.17 Asset → **Shares**: opens and viewers match what you did (signed-in and preview visits
      not counted), **Identified** = QC Tester, **Rating** with the next step. **Edit expiry** →
      another day → "Until {day}"; again → **No end date**. **[Claude]** "How is the demo link I
      sent QC Tester doing?" (`get_link_stats`: opens, viewers, identified, furthest step,
      rating, next step, expiry).
- [ ] 33.18 **Analytics:** the step funnel counts each viewer once at their furthest step (from
      C and D); the biggest drop is marked; completion rate = finished ÷ viewers. (Claude can't
      see the funnel.)
- [ ] 33.19 **Responses:** each answer with who, email, **mobile** (+91…), rating, tool, features,
      question 4 text, next step. **[Claude]** "End-screen answers today" (`list_end_responses`).
- [ ] 33.20 Content Library list: "N links · N opens · N% completed · N★"; the activity row
      switches 7 / 30 / 90 days.
- [ ] 33.21 Person page: **Content shared** card (opens, furthest step, completed, rating, next
      step). Company page: the same for the company and its people.
- [ ] 33.22 The person's conversation: **Opened**, **Completed**, the rating line, once each (not
      per step); the top still says it's **your** turn. **[Claude]** (`get_person` thread,
      `list_content_activity`).
- [ ] 33.23 The bell: one alert for first open, one for completed, one per answer, one for the new
      Demo lead; opening again sends nothing new. (Claude can't see the bell.)
- [ ] 33.24 **My tasks → Follow-ups → Content follow-ups:** "QC Tester chose Book a call on…" at
      the top; the plan step and follow-up date are unchanged; **Done** removes it. The step-2
      viewer shows "stopped at step 2 of 5" the next day. **[Claude]** "What's on my list
      today?" (`get_today` content_follow_ups) and that the plan didn't move (`get_person`).

**F. Demo leads**

- [ ] 33.25 **Content Library → Demo leads:** the new email from 33.11 with its mobile, marked
      **Possible duplicate**. **Promote** one (a new person, phone = the mobile); **Link** another
      to a person with no phone (phone filled); **Dismiss** a third. **[Claude]** "List my demo
      leads" (`list_demo_leads`), and it can do Promote / Link / Dismiss.

**G. Decks and links**

- [ ] 33.26 Deck asset → Shares: the download from 33.14 counts; Analytics shows pages reached and
      downloads. **[Claude]** (`list_content_activity`: deck download).
- [ ] 33.27 **Switch off** a link → it says "This link is no longer active…". Retire a test asset
      that has a link: the link still plays; the asset is gone from the Share panel.
      **[Claude]** (`list_share_links` shows it inactive).
- [ ] 33.28 Client logo: an asset made for QC Test Co → **Client logo → Upload logo** → its
      preview says "Lumor × {logo}".
- [ ] 33.29 Delete a test person who had a link: it works; the link says it's no longer active.

**H. YouTube (new in 2.24.0)**

- [ ] 33.30 Content Library → **YouTube** → **New playlist** (with a youtube.com/playlist link) →
      its page. **New video** twice (paste a YouTube link each, length "4:30"); a vimeo link is
      refused.
- [ ] 33.31 Videos list: change a status in the list (e.g. Published) → saved; the summary says
      "YouTube videos (1 published)".
- [ ] 33.32 Playlist page: **Add video** ×2 → move one up (drag, or the arrow) → **Save
      playlist** → reload: the order stayed. Reorder playlists on the tab → **Save order**.
- [ ] 33.33 **Delete** a video: it leaves its playlists. **[Claude]** "Show my YouTube register"
      (`list_youtube`) for 33.30–33.33.

**I. Update requests (new in 2.24.0)**

- [ ] 33.34 Asset page → **Update demo** → "What changed?" + a screenshot → **Send request**:
      "UR-001 sent"; **Update requested** badge on the page and in the Library list; the other
      Admins get a bell alert. The **Update requests** tab shows it with the screenshot.
- [ ] 33.35 Ask Claude to pick it up: "Rebuild DEMO-… for UR-001 and upload it" → it uploads a new
      version whose note names UR-001 and resolves it. The tab shows **Done · Version N**; the
      badge goes; the Versions tab links "UR-001"; whoever asked gets a bell alert.
      **[Claude]** (`list_update_requests`, `finish_asset_upload` → `update_requests_named`,
      `resolve_update_request`).
- [ ] 33.36 As an Admin on the tab: **In progress**, **Dismiss** (with a note), **Reopen** work. As a
      User: **Update demo** works; no In progress / Done / Dismiss buttons.

**J. Claude sync**

- [ ] 33.37 **[Claude]** "Sync the Content Library with demos.md, decks.md and youtube.md" → it
      reads `list_content_changes` (assets, versions, playlists, videos, requests, deletions) and
      writes back with `expected_updated_at`.
- [ ] 33.38 Conflict: open a video's **Edit** in the app and save a change; then ask Claude to
      change the same video from its older copy → it reports a conflict with the current record
      and saves nothing. Same for an asset (Edit details) and Settings → Content (a second tab
      saving over the first says "Someone saved these settings…").
- [ ] 33.39 Everything from before still works: My tasks, People, Companies, the conversation,
      plans, the bell, reports.

---

## Before the team starts (only you can do these)

1. **Put it online:** follow [deploy.md](deploy.md) (Turso database, Netlify site). About 30
   minutes. Then repeat a few checks above on the live address (1.1, 3.1, 4.1, 6.4).
2. **Email (recommended):** add `RESEND_API_KEY` and `EMAIL_FROM` in Netlify (deploy.md step 3) so
   invites and resets are emailed and new sign-ups confirm their email.
3. **AI:** add `OPENAI_API_KEY` in Netlify (a fresh key; see the note on keys in deploy.md). Check the files on **AI Resources** first, since the AI
   only uses what's written there, and set the calendar link.
4. **Passwords:** you, Arijeet and Prince each log in and **Change password** away from the shared
   starting password.
5. **Team:** sign-ups with @lumor.tech work straight away; invite anyone else from Settings →
   Users.
