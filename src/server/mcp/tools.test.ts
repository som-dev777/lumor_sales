import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activity, auditLog, company, deskEntry, person, plan } from "@/lib/db/schema";
import { addDaysIst, todayIst } from "@/lib/time";
import { countCall, RATE_LIMIT_PER_MINUTE, type McpCaller } from "./context";
import { runTool, TOOLS, type ToolName } from "./server";
import { createMcpEnv, type McpEnv } from "./test-helpers";

let env: McpEnv;
let rep: McpCaller;
let other: McpCaller;
let admin: McpCaller;

const callerOf = (u: {
  id: string;
  role: "Admin" | "User";
  name: string;
  email: string;
}): McpCaller => ({
  actor: { id: u.id, role: u.role, active: true },
  name: u.name,
  email: u.email,
  clientId: "test-client",
  clientName: "Claude",
});

beforeEach(async () => {
  env = await createMcpEnv();
  rep = callerOf(await env.makeUser("asha@lumor.tech", "User", "Asha"));
  other = callerOf(await env.makeUser("ben@lumor.tech", "User", "Ben"));
  admin = callerOf(await env.makeUser("somnath@lumor.tech", "Admin", "Somnath"));
});
afterEach(() => env.t.cleanup());

type Body = Record<string, unknown>;
/** A list in a tool's JSON. */
const rows = (v: unknown) => v as Body[];
/** An id (or other text) in a tool's JSON. */
const str = (v: unknown) => v as string;

/** Runs a tool; returns its JSON and whether it was an error. */
async function call(caller: McpCaller, name: ToolName, args: Record<string, unknown> = {}) {
  const r = await runTool(env.t.db, caller, name, args);
  return {
    isError: Boolean(r.isError),
    body: JSON.parse(r.content[0].text) as Body,
  };
}

async function newPerson(caller = rep, extra: Record<string, unknown> = {}) {
  const r = await call(caller, "create_person", {
    full_name: "Priya Sharma",
    company: "Acme Research",
    linkedin_url: "https://www.linkedin.com/in/priya-sharma-1a2b",
    ...extra,
  });
  expect(r.isError, JSON.stringify(r.body)).toBe(false);
  return r.body.person_id as string;
}

describe("every tool rejects invalid input with a plain message", () => {
  const bad: Partial<Record<ToolName, Record<string, unknown>>> = {
    search_people: { stage: "Nope" },
    get_person: {},
    list_changes: { since: "yesterday" },
    search_companies: { limit: 0 },
    create_person: { full_name: "X" },
    update_person: {},
    save_research: { person_id: "p", research: { confidence: "Very" } },
    log_activity: { person_id: "p", kind: "waved" },
    save_draft: { person_id: "p", channel: "LinkedIn message", options: [] },
    mark_draft_sent: { person_id: "p", draft_id: "d", option_index: 7 },
    create_company: {},
    update_company: {},
    create_plan: { name: "P", plan_type: "Outreach", steps: [] },
    apply_plan: { plan_id: "x", person_ids: [] },
    import_outreach_desk: { people: [] },
    list_assets: { type: "video" },
    get_asset: {},
    upsert_asset: { type: "slides" },
    retire_asset: {},
    start_asset_upload: { asset_id: "DEMO-001", kind: "rar", file_name: "a", total_bytes: 1 },
    upload_asset_chunk: { upload_id: "u", index: -1, data_base64: "x" },
    finish_asset_upload: {},
    update_content_settings: { default_mode: "fast" },
  };
  for (const [name, args] of Object.entries(bad)) {
    it(name, async () => {
      const r = await call(rep, name as ToolName, args);
      expect(r.isError).toBe(true);
      expect(r.body.error).toMatch(/^Invalid input/);
      expect(r.body.error).not.toMatch(/at .*\.ts/); // no stack traces
    });
  }

  it("there are 33 tools, each with a description", () => {
    expect(Object.keys(TOOLS)).toHaveLength(33);
    for (const t of Object.values(TOOLS)) expect(t.description.length).toBeGreaterThan(20);
  });
});

describe("people", () => {
  it("create_person: creates, finds duplicates, and repeats safely with client_ref", async () => {
    const created = await call(rep, "create_person", {
      full_name: "Priya Sharma",
      company: "Acme Research",
      linkedin_url: "https://www.linkedin.com/in/priya-sharma-1a2b/",
      current_tool: "Qualtrics",
      brief: "Head of CX research",
      client_ref: "cr-1",
    });
    expect(created.isError).toBe(false);
    expect(created.body.created).toBe(true);
    const id = created.body.person_id;

    const again = await call(rep, "create_person", {
      full_name: "Someone Else",
      company: "Other Co",
      email: "x@example.com",
      client_ref: "cr-1",
    });
    expect(again.body).toMatchObject({ person_id: id, duplicate: true });

    const sameProfile = await call(other, "create_person", {
      full_name: "P. Sharma",
      company: "Acme",
      linkedin_url: "https://linkedin.com/in/priya-sharma-1a2b",
    });
    expect(sameProfile.body).toMatchObject({
      person_id: id,
      existing: true,
      matched_on: "linkedin_url",
    });

    const sameName = await call(other, "create_person", {
      full_name: "priya sharma",
      company: "ACME RESEARCH",
      email: "priya@acme.example",
    });
    expect(sameName.body).toMatchObject({ person_id: id, matched_on: "name_and_company" });

    expect(await env.t.db.select().from(person)).toHaveLength(1);
    const [row] = await env.t.db.select().from(person);
    expect(row).toMatchObject({
      currentTool: "Qualtrics",
      brief: "Head of CX research",
      ownerId: rep.actor.id,
    });
    const audits = await env.t.db.select().from(auditLog).where(eq(auditLog.entityType, "Person"));
    expect(audits.every((a) => a.source === "mcp" && a.clientName === "Claude")).toBe(true);
  });

  it("create_person needs a LinkedIn profile or an email", async () => {
    const r = await call(rep, "create_person", { full_name: "No Contact", company: "Acme" });
    expect(r.isError).toBe(true);
    expect(r.body.error).toContain("LinkedIn profile or their email");
  });

  it("search_people: own people by default, filters, paging", async () => {
    await newPerson();
    await call(rep, "create_person", {
      full_name: "Ravi Kumar",
      company: "Beta Labs",
      email: "ravi@beta.example",
      current_tool: "SurveyMonkey",
    });
    await call(other, "create_person", {
      full_name: "Ben's Lead",
      company: "Gamma",
      email: "g@g.example",
    });

    const mine = await call(rep, "search_people", {});
    expect(rows(mine.body.people).map((p) => p.name)).toEqual(["Priya Sharma", "Ravi Kumar"]);
    const tool = await call(rep, "search_people", { query: "surveymonkey" });
    expect(rows(tool.body.people).map((p) => p.name)).toEqual(["Ravi Kumar"]);
    const anyone = await call(rep, "search_people", { owner: "anyone", limit: 2 });
    expect(anyone.body.total).toBe(3);
    expect(anyone.body.next_cursor).toBe("2");
    const page2 = await call(rep, "search_people", { owner: "anyone", limit: 2, cursor: "2" });
    expect(page2.body.people).toHaveLength(1);
    expect((await call(rep, "search_people", { no_research: true })).body.total).toBe(2);
    expect((await call(rep, "search_people", { replied: true })).body.total).toBe(0);
  });

  it("get_person: details, research, thread, next step", async () => {
    const id = await newPerson();
    await call(rep, "log_activity", { person_id: id, kind: "request_sent", text: "Hi Priya" });
    const r = await call(rep, "get_person", { person_id: id });
    expect(r.isError).toBe(false);
    expect(r.body).toMatchObject({ id, name: "Priya Sharma", stage: "Contacted", touches: 1 });
    expect(rows(r.body.thread).map((t) => t.kind)).toContain("Request sent");
    expect(r.body.link).toContain(`/people/${id}`);
    expect((await call(rep, "get_person", { person_id: "nope" })).body.error).toContain(
      "doesn't exist",
    );
  });

  it("update_person: partial changes through the app's rules; others' leads refused", async () => {
    const id = await newPerson();
    const r = await call(rep, "update_person", {
      person_id: id,
      title: "VP Research",
      stage: "Connected",
    });
    expect(r.isError).toBe(false);
    const [row] = await env.t.db.select().from(person).where(eq(person.id, id));
    expect(row).toMatchObject({
      title: "VP Research",
      stage: "Connected",
      fullName: "Priya Sharma",
    });
    // A manual stage change is logged, as in the app.
    const stage = await env.t.db
      .select()
      .from(activity)
      .where(and(eq(activity.personId, id), eq(activity.type, "Stage change")));
    expect(stage).toHaveLength(1);

    const denied = await call(other, "update_person", { person_id: id, title: "Hacked" });
    expect(denied.isError).toBe(true);
    expect(denied.body.error).toMatch(/^Not allowed/);
    const lost = await call(rep, "update_person", { person_id: id, stage: "Lost" });
    expect(lost.body.error).toContain("why this lead was lost");
    expect(
      (await call(admin, "update_person", { person_id: id, notes: "Admin note" })).isError,
    ).toBe(false);
  });

  it("save_research: stored, tool follows research, old research kept in the audit", async () => {
    const id = await newPerson();
    const first = await call(rep, "save_research", {
      person_id: id,
      research: {
        tool: "Qualtrics",
        confidence: "High",
        summary: "Runs a quarterly NPS",
        pain_points: [{ text: "Slow dashboards", source_url: "https://example.com/post" }],
        signals: [],
      },
    });
    expect(first.isError).toBe(false);
    expect(first.body.current_tool).toBe("Qualtrics");
    await call(rep, "save_research", {
      person_id: id,
      research: { tool: "Typeform", summary: "v2" },
    });
    const [row] = await env.t.db.select().from(person).where(eq(person.id, id));
    expect(row.research?.summary).toBe("v2");
    expect(row.currentTool).toBe("Typeform");
    const audits = await env.t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.recordId, id), eq(auditLog.action, "Updated")));
    const last = audits[audits.length - 1].changes as Record<
      string,
      { before: { summary?: string } }
    >;
    expect(last.research.before.summary).toBe("Runs a quarterly NPS");

    expect(
      (await call(other, "save_research", { person_id: id, research: {} })).body.error,
    ).toMatch(/^Not allowed/);
    const badUrl = await call(rep, "save_research", {
      person_id: id,
      research: { pain_points: [{ text: "x", source_url: "not a link" }] },
    });
    expect(badUrl.body.error).toContain("web address");
  });
});

describe("log_activity: cadence, Do not contact, retries", () => {
  it("logs a message; a second the same day is refused with the rule and the next allowed date; override logs it", async () => {
    const id = await newPerson();
    const first = await call(rep, "log_activity", {
      person_id: id,
      kind: "sent",
      channel: "Email",
      subject: "Your NPS programme",
      text: "Hi Priya, a question about your NPS.",
    });
    expect(first.isError, JSON.stringify(first.body)).toBe(false);
    const [row] = await env.t.db
      .select()
      .from(activity)
      .where(eq(activity.id, str(first.body.activity_id)));
    expect(row).toMatchObject({ type: "Message sent", subject: "Your NPS programme" });

    const second = await call(rep, "log_activity", {
      person_id: id,
      kind: "sent",
      text: "Following up",
    });
    expect(second.isError).toBe(true);
    expect(second.body.refused).toBe("cadence");
    expect(second.body.error).toContain("Refused by the cadence rules");
    expect(rows(second.body.rules)[0].rule).toBe(2);
    expect(second.body.next_touch_allowed).toBe(addDaysIst(todayIst(), 3));

    const forced = await call(rep, "log_activity", {
      person_id: id,
      kind: "sent",
      text: "Following up",
      override: true,
    });
    expect(forced.isError).toBe(false);
    expect(forced.body.overridden).toBe(true);
    const overrides = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.recordId, str(forced.body.activity_id)));
    expect(JSON.stringify(overrides.map((a) => a.changes))).toContain("guardrailOverride");
  });

  it("Do not contact refuses every touch, even with override", async () => {
    const id = await newPerson();
    await call(rep, "update_person", {
      person_id: id,
      do_not_contact: true,
      dnc_reason: "Asked us to stop",
    });
    for (const kind of ["sent", "request_sent", "call"]) {
      const r = await call(rep, "log_activity", {
        person_id: id,
        kind,
        text: "Hello",
        override: true,
      });
      expect(r.isError, kind).toBe(true);
      expect(r.body.error).toMatch(/Do not contact/);
    }
    // A note is still fine.
    expect(
      (await call(rep, "log_activity", { person_id: id, kind: "note", text: "Called reception" }))
        .isError,
    ).toBe(false);
  });

  it("a repeat with the same client_ref returns the first entry", async () => {
    const id = await newPerson();
    const a = await call(rep, "log_activity", {
      person_id: id,
      kind: "reply",
      text: "Sounds good",
      client_ref: "r-1",
    });
    const b = await call(rep, "log_activity", {
      person_id: id,
      kind: "reply",
      text: "Sounds good",
      client_ref: "r-1",
    });
    expect(b.body).toMatchObject({ activity_id: a.body.activity_id, duplicate: true });
    const replies = await env.t.db
      .select()
      .from(activity)
      .where(and(eq(activity.personId, id), eq(activity.type, "Reply received")));
    expect(replies).toHaveLength(1);
  });

  it("backdated entries are history (no cadence check); the future is refused; others' leads refused", async () => {
    const id = await newPerson();
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
    expect(
      (
        await call(rep, "log_activity", {
          person_id: id,
          kind: "sent",
          text: "A",
          occurred_at: threeDaysAgo,
        })
      ).isError,
    ).toBe(false);
    expect(
      (
        await call(rep, "log_activity", {
          person_id: id,
          kind: "sent",
          text: "B",
          occurred_at: twoDaysAgo,
        })
      ).isError,
    ).toBe(false);
    const future = await call(rep, "log_activity", {
      person_id: id,
      kind: "sent",
      text: "C",
      occurred_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(future.body.error).toContain("future");
    const denied = await call(other, "log_activity", { person_id: id, kind: "sent", text: "Hi" });
    expect(denied.body.error).toMatch(/^Not allowed/);
  });

  it("other kinds: accepted, meeting booked (needs a date), lost (needs a reason)", async () => {
    const id = await newPerson();
    expect((await call(rep, "log_activity", { person_id: id, kind: "request_sent" })).isError).toBe(
      false,
    );
    expect((await call(rep, "log_activity", { person_id: id, kind: "accepted" })).isError).toBe(
      false,
    );
    expect(
      (await call(rep, "log_activity", { person_id: id, kind: "meeting_booked" })).body.error,
    ).toContain("meeting_date");
    const booked = await call(rep, "log_activity", {
      person_id: id,
      kind: "meeting_booked",
      meeting_date: addDaysIst(todayIst(), 5),
    });
    expect(booked.isError, JSON.stringify(booked.body)).toBe(false);
    const [row] = await env.t.db.select().from(person).where(eq(person.id, id));
    expect(row.stage).toBe("Meeting scheduled");
    expect((await call(rep, "log_activity", { person_id: id, kind: "lost" })).body.error).toContain(
      "lost_reason",
    );
  });
});

describe("drafts", () => {
  it("save_draft then mark_draft_sent logs the option, linked to the draft; repeats are safe", async () => {
    const id = await newPerson();
    const d = await call(rep, "save_draft", {
      person_id: id,
      channel: "LinkedIn message",
      options: [
        { label: "Short", text: "Hi Priya, quick question about your NPS." },
        { label: "Warm", text: "Hi Priya, loved your post on CX." },
      ],
      tip: "Lead with the post",
      client_ref: "d-1",
    });
    expect(d.isError, JSON.stringify(d.body)).toBe(false);
    expect(
      (
        await call(rep, "save_draft", {
          person_id: id,
          channel: "Email",
          options: [{ label: "x", text: "y" }],
          client_ref: "d-1",
        })
      ).body,
    ).toMatchObject({ draft_id: d.body.draft_id, duplicate: true });
    expect(await env.t.db.select().from(deskEntry)).toHaveLength(1);

    const sent = await call(rep, "mark_draft_sent", {
      person_id: id,
      draft_id: d.body.draft_id,
      option_index: 1,
      client_ref: "s-1",
    });
    expect(sent.isError, JSON.stringify(sent.body)).toBe(false);
    const [row] = await env.t.db
      .select()
      .from(activity)
      .where(eq(activity.id, str(sent.body.activity_id)));
    expect(row).toMatchObject({
      fromDraftId: d.body.draft_id,
      optionIndex: 1,
      type: "Message sent",
    });
    const again = await call(rep, "mark_draft_sent", {
      person_id: id,
      draft_id: d.body.draft_id,
      option_index: 1,
      client_ref: "s-1",
    });
    expect(again.body).toMatchObject({ activity_id: row.id, duplicate: true });

    // A second send the same day breaks the cadence rules.
    const too = await call(rep, "mark_draft_sent", {
      person_id: id,
      draft_id: d.body.draft_id,
      option_index: 0,
    });
    expect(too.body.refused).toBe("cadence");
    const forced = await call(rep, "mark_draft_sent", {
      person_id: id,
      draft_id: d.body.draft_id,
      option_index: 0,
      override: true,
    });
    expect(forced.isError, JSON.stringify(forced.body)).toBe(false);
    const audits = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.recordId, str(forced.body.activity_id)));
    expect(JSON.stringify(audits.map((a) => a.changes))).toContain("guardrailOverride");
  });

  it("drafts on someone else's lead are refused; placeholders must be filled", async () => {
    const id = await newPerson();
    expect(
      (
        await call(other, "save_draft", {
          person_id: id,
          channel: "Email",
          options: [{ label: "a", text: "b" }],
        })
      ).body.error,
    ).toMatch(/^Not allowed/);
    const d = await call(rep, "save_draft", {
      person_id: id,
      channel: "LinkedIn message",
      options: [{ label: "a", text: "Hi {first_name}" }],
    });
    const sent = await call(rep, "mark_draft_sent", {
      person_id: id,
      draft_id: d.body.draft_id,
      option_index: 0,
    });
    expect(sent.body.error).toContain("Fill in {first_name}");
  });
});

describe("companies", () => {
  it("create (or find), search, update; others' companies refused", async () => {
    const c = await call(rep, "create_company", {
      name: "Delta Insights",
      city: "Pune",
      client_ref: "c-1",
    });
    expect(c.body.created).toBe(true);
    expect((await call(rep, "create_company", { name: "delta insights " })).body).toMatchObject({
      company_id: c.body.company_id,
      existing: true,
    });
    expect(
      (await call(rep, "create_company", { name: "Other", client_ref: "c-1" })).body.duplicate,
    ).toBe(true);
    expect(await env.t.db.select().from(company)).toHaveLength(1);

    const s = await call(rep, "search_companies", { query: "delta" });
    expect(rows(s.body.companies).map((x) => x.name)).toEqual(["Delta Insights"]);

    const u = await call(rep, "update_company", {
      company_id: c.body.company_id,
      status: "Engaged",
    });
    expect(u.isError, JSON.stringify(u.body)).toBe(false);
    const [row] = await env.t.db.select().from(company);
    expect(row).toMatchObject({ status: "Engaged", city: "Pune", name: "Delta Insights" });
    expect(
      (await call(other, "update_company", { company_id: row.id, city: "Goa" })).body.error,
    ).toMatch(/^Not allowed/);
  });
});

describe("plans", () => {
  const steps = [
    { channels: [{ channel: "LinkedIn connection request" }], wait_days: 2 },
    { channels: [{ channel: "LinkedIn message" }], wait_days: 4, template_purpose: "Message 1" },
    { channels: [{ channel: "LinkedIn message" }], wait_days: 6, template_purpose: "Follow-up 1" },
  ];

  it("create_plan, list_plans, apply_plan (enrol and switch); guardrail blocks are explained", async () => {
    const p1 = await call(rep, "create_plan", {
      name: "Claude plan",
      plan_type: "Outreach",
      steps,
      client_ref: "p-1",
    });
    expect(p1.isError, JSON.stringify(p1.body)).toBe(false);
    expect(
      (
        await call(rep, "create_plan", {
          name: "Again",
          plan_type: "Outreach",
          steps,
          client_ref: "p-1",
        })
      ).body.duplicate,
    ).toBe(true);

    const list = await call(rep, "list_plans", {});
    expect(rows(list.body.plans).map((p) => p.name)).toContain("Claude plan");
    // Someone else's Personal plan isn't usable.
    expect(rows((await call(other, "list_plans", {})).body.plans).map((p) => p.name)).not.toContain(
      "Claude plan",
    );

    const a = await newPerson();
    const b = await newPerson(rep, {
      full_name: "Ravi Kumar",
      company: "Beta",
      linkedin_url: "https://www.linkedin.com/in/ravi-kumar",
    });
    const applied = await call(rep, "apply_plan", { plan_id: p1.body.plan_id, person_ids: [a, b] });
    expect(applied.isError, JSON.stringify(applied.body)).toBe(false);
    expect(applied.body.enrolled_names).toHaveLength(2);

    const p2 = await call(rep, "create_plan", { name: "Second", plan_type: "Outreach", steps });
    const switched = await call(rep, "apply_plan", { plan_id: p2.body.plan_id, person_ids: [a] });
    expect(switched.body.switched_person_ids).toEqual([a]);

    const tooFast = await call(rep, "create_plan", {
      name: "Too fast",
      plan_type: "Outreach",
      steps: [
        { channels: [{ channel: "LinkedIn connection request" }], wait_days: 2 },
        { channels: [{ channel: "LinkedIn message" }], wait_days: 1 },
        { channels: [{ channel: "LinkedIn message" }], wait_days: 1 },
      ],
    });
    expect(tooFast.isError).toBe(true);
    expect(await env.t.db.select().from(plan).where(eq(plan.name, "Too fast"))).toHaveLength(0);

    const denied = await call(other, "apply_plan", { plan_id: p1.body.plan_id, person_ids: [b] });
    expect(denied.body.error).toMatch(/^Not allowed/);
  });
});

describe("keeping up: get_today and list_changes", () => {
  it("get_today lists the rep's tasks", async () => {
    const id = await newPerson(rep, {
      next_action: "Send Message 1",
      next_action_date: todayIst(),
    });
    const r = await call(rep, "get_today", {});
    expect(r.isError, JSON.stringify(r.body)).toBe(false);
    expect(r.body.today).toBe(todayIst());
    expect(rows(r.body.tasks).map((t) => t.person_id)).toContain(id);
    expect((await call(other, "get_today", {})).body.tasks).toHaveLength(0);
  });

  it("list_changes returns what changed after a time, with paging and deletions", async () => {
    const since = new Date(Date.now() - 1000).toISOString();
    const id = await newPerson();
    await call(rep, "log_activity", { person_id: id, kind: "note", text: "First note" });
    await call(rep, "log_activity", { person_id: id, kind: "note", text: "Second note" });
    await call(rep, "save_draft", {
      person_id: id,
      channel: "Email",
      options: [{ label: "a", text: "b" }],
    });
    const r = await call(rep, "list_changes", { since });
    expect(rows(r.body.people).map((p) => p.id)).toContain(id);
    expect(rows(r.body.activities).some((a) => a.text === "First note")).toBe(true);
    expect(r.body.desk_entries).toHaveLength(1);
    expect(r.body.more).toBe(false);
    // Another rep doesn't see Asha's drafts.
    expect((await call(other, "list_changes", { since })).body.desk_entries).toHaveLength(0);

    const later = await call(rep, "list_changes", { since: r.body.next_since });
    expect(later.body.people).toHaveLength(0);

    const paged = await call(rep, "list_changes", { since, limit: 1 });
    expect(paged.body.more).toBe(true);
    expect(paged.body.activities).toHaveLength(1);
  });
});

describe("import_outreach_desk (Admin only)", () => {
  const exportData = {
    people: [
      {
        external_ref: "od-1",
        full_name: "Meera Iyer",
        company: "Zeta Analytics",
        linkedin_url: "https://www.linkedin.com/in/meera-iyer",
        current_tool: "QuestionPro",
        research: { tool: "QuestionPro", confidence: "Medium", summary: "Runs CSAT" },
        brief: "CX lead",
        thread: [
          { ref: "m1", at: "2026-11-20T05:00:00Z", from: "request", text: "Hi Meera" },
          {
            ref: "m2",
            at: "2026-11-22T05:00:00Z",
            from: "me",
            channel: "LinkedIn",
            text: "Thanks for connecting",
          },
          {
            ref: "m3",
            at: "2026-11-23T05:00:00Z",
            from: "them",
            channel: "LinkedIn",
            text: "Tell me more",
          },
        ],
      },
      {
        external_ref: "od-2",
        full_name: "No Contact",
        company: "Nowhere",
      },
    ],
  };

  it("imports people and threads once; running again adds nothing", async () => {
    const r = await call(admin, "import_outreach_desk", exportData);
    expect(r.isError, JSON.stringify(r.body)).toBe(false);
    expect(r.body.created).toHaveLength(1);
    expect(rows(r.body.skipped)[0]).toMatchObject({ external_ref: "od-2" });
    expect(r.body.entries_added).toBe(3);

    const again = await call(admin, "import_outreach_desk", exportData);
    expect(again.body.created).toHaveLength(0);
    expect(again.body.updated).toHaveLength(1);
    expect(again.body.entries_added).toBe(0);
    expect(again.body.entries_skipped).toBe(3);

    const [p] = await env.t.db.select().from(person);
    expect(p).toMatchObject({
      externalRef: "od-1",
      currentTool: "QuestionPro",
      brief: "CX lead",
      stage: "Replied",
    });
    expect(await env.t.db.select().from(activity).where(eq(activity.personId, p.id))).toHaveLength(
      3,
    );
  });

  it("links a person already in Sales Hub instead of duplicating them", async () => {
    const id = await newPerson(rep, {
      full_name: "Meera Iyer",
      company: "Zeta Analytics",
      linkedin_url: "https://linkedin.com/in/meera-iyer",
    });
    const r = await call(admin, "import_outreach_desk", { people: [exportData.people[0]] });
    expect(r.body.updated).toEqual([{ external_ref: "od-1", person_id: id }]);
    expect(await env.t.db.select().from(person)).toHaveLength(1);
  });

  it("is refused for a non-Admin", async () => {
    const r = await call(rep, "import_outreach_desk", exportData);
    expect(r.isError).toBe(true);
    expect(r.body.error).toMatch(/^Not allowed/);
    expect(await env.t.db.select().from(person)).toHaveLength(0);
  });
});

describe("rate limit", () => {
  it("allows 60 calls a minute per user, then refuses", async () => {
    const now = new Date("2026-12-03T10:00:30Z");
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) await countCall(env.t.db, rep.actor.id, now);
    await expect(countCall(env.t.db, rep.actor.id, now)).rejects.toThrow(/Too many calls/);
    // Another user, and the next minute, are fine.
    await countCall(env.t.db, other.actor.id, now);
    await countCall(env.t.db, rep.actor.id, new Date("2026-12-03T10:01:01Z"));
  });

  it("a refused call says so as a tool error", async () => {
    const now = new Date();
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) await countCall(env.t.db, rep.actor.id, now);
    const r = await call(rep, "search_people", {});
    expect(r.isError).toBe(true);
    expect(r.body.error).toContain("Too many calls");
  });
});
