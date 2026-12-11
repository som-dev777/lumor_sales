// My tasks: content follow-ups (F32 phase 4, D-075, PRD §8.5). Each rule's timing and order, one
// per link, Done, a later touch, 7 days, and plans, plan steps and follow-up dates never change.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activity, auditLog, person, planEnrolment } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions";
import type { McpCaller } from "../mcp/context";
import { runTool, type ToolName } from "../mcp/server";
import { createMcpEnv, type McpEnv } from "../mcp/test-helpers";
import { buildToday } from "../today";
import { ContentError } from "./errors";
import { createShareLinks, type MadeLink } from "./share";
import { readyAssets, sendTo, somePeople, useFolderStore } from "./share-fixtures";
import { contentFollowUps, dismissContentFollowUp, suggestionKey } from "./suggestions";

let env: McpEnv;
let cleanupStore: () => void;
let rep: Actor;
let other: Actor;
let repCaller: McpCaller;
let assets: Awaited<ReturnType<typeof readyAssets>>;

const HOUR = 60 * 60 * 1000;
/** 10 Dec 2026, 11:30 in India. */
const T0 = new Date("2026-12-10T06:00:00Z");
const after = (hours: number) => new Date(T0.getTime() + hours * HOUR);

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-for-content-previews-0123456789");
  env = await createMcpEnv();
  cleanupStore = useFolderStore();
  const a = await env.makeUser("somnath@lumor.tech", "Admin", "Somnath");
  const r = await env.makeUser("asha@lumor.tech", "User", "Asha");
  const o = await env.makeUser("ben@lumor.tech", "User", "Ben");
  repCaller = {
    actor: { id: r.id, role: "User", active: true },
    name: "Asha",
    email: r.email,
    clientId: "test-client",
    clientName: "Claude",
  } satisfies McpCaller;
  rep = repCaller.actor;
  other = { id: o.id, role: "User", active: true };
  assets = await readyAssets(env.t.db, { id: a.id, role: "Admin", active: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  cleanupStore();
  env.t.cleanup();
});

async function call(name: ToolName, args: Record<string, unknown> = {}) {
  const r = await runTool(env.t.db, repCaller, name, args);
  return JSON.parse(r.content[0].text) as Record<string, unknown>;
}

async function linkFor(personId: string, assetId = assets.demo.id): Promise<MadeLink> {
  return (
    await createShareLinks(env.t.db, rep, {
      assetIds: [assetId],
      target: { kind: "people", personIds: [personId] },
    })
  ).links[0];
}

const steps = (upTo: number) =>
  Array.from({ length: upTo }, (_, index) => ({ type: "step_view", data: { index } }));

/** One visit at `at`: open and walk to `upTo`, optionally finish and answer. */
async function visit(
  link: MadeLink,
  at: Date,
  upTo: number,
  extra: { type: string; data?: Record<string, unknown> }[] = [],
  viewer = randomUUID(),
) {
  await sendTo(env.t.db, link.token)(viewer, [{ type: "open" }, ...steps(upTo), ...extra], {
    now: at,
  });
  return viewer;
}

const rules = async (now: Date, who: Actor = rep) =>
  (await contentFollowUps(env.t.db, who, now)).map((f) => [f.rule, f.text]);

describe("the rules", () => {
  it("Book a call shows at once, high priority, and wins over completed on the same link", async () => {
    const { priya, ravi } = await somePeople(env.t.db, rep.id);
    const a = await linkFor(ravi.id);
    await visit(a, after(-30), 5, [{ type: "complete" }]); // yesterday: completed
    const b = await linkFor(priya.id);
    await visit(b, T0, 5, [
      { type: "complete" },
      { type: "end_submit", data: { rating: 4, next: "call" } },
    ]);
    const got = await contentFollowUps(env.t.db, rep, after(0.1));
    expect(got.map((f) => [f.rule, f.priority, f.text])).toEqual([
      ["book_call", "high", "Priya Raman chose Book a call on Test demo"],
      ["completed", "normal", "Ravi Kumar completed Test demo: follow up"],
    ]);
    expect(got[0].href).toBe(`/people/${priya.id}`);
    // Another rep sees none of mine.
    expect(await rules(after(1), other)).toEqual([]);
  });

  it("completed shows from the next day in India, with the rating", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const l = await linkFor(priya.id);
    await visit(l, T0, 5, [{ type: "complete" }, { type: "end_submit", data: { rating: 5 } }]);
    expect(await rules(after(12))).toEqual([]); // 23:30 IST, same day
    expect(await rules(after(13))).toEqual([
      ["completed", "Priya Raman completed Test demo, rated 5★: follow up"],
    ]);
  });

  it("stopped shows 24 hours after the last visit, unless someone finished", async () => {
    const { priya, ravi } = await somePeople(env.t.db, rep.id);
    const l = await linkFor(priya.id);
    await visit(l, T0, 2);
    expect(await rules(after(23))).toEqual([]);
    expect(await rules(after(25))).toEqual([
      ["stopped", "Priya Raman stopped at step 2 of 5 on Test demo: follow up"],
    ]);
    // Decks say page.
    const d = await linkFor(ravi.id, assets.deck.id);
    await sendTo(env.t.db, d.token)(randomUUID(), [{ type: "open" }], { now: T0 });
    const deck = await contentFollowUps(env.t.db, rep, after(25));
    const pages = deck.find((f) => f.personId === ravi.id);
    expect(pages ? pages.text : "").toMatch(/stopped at page 1 of \d+ on Lumor deck/);
    // Finishing later turns it into "completed".
    await visit(l, after(26), 5, [{ type: "complete" }]);
    const now = await rules(after(50));
    expect(now).toContainEqual(["completed", "Priya Raman completed Test demo: follow up"]);
    expect(now.filter(([r]) => r === "stopped")).toHaveLength(1); // only the deck
  });

  it("opened 3+ times by 2+ viewers names the person it was sent to", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const l = await linkFor(priya.id);
    const one = await visit(l, T0, 5);
    await visit(l, after(1), 5, [], one);
    expect(await rules(after(2))).toEqual([]); // 2 opens, 1 viewer
    await visit(l, after(2), 5); // a colleague
    expect(await rules(after(3))).toEqual([["many_opens", "Priya Raman opened Test demo 3 times"]]);
  });

  it("goes away after 7 days; internal visits and other reps' links make none", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const l = await linkFor(priya.id);
    await visit(l, T0, 5, [{ type: "end_submit", data: { next: "call" } }]);
    expect(await rules(after(24 * 6))).toHaveLength(1);
    expect(await rules(after(24 * 7 + 1))).toEqual([]);

    const l2 = await linkFor(priya.id);
    await sendTo(env.t.db, l2.token)(randomUUID(), [{ type: "open" }, ...steps(2)], {
      now: T0,
      signedIn: true,
    });
    // Only the first link's Book a call: the internal visit on the second makes nothing.
    expect(await rules(after(30))).toEqual([
      ["book_call", "Priya Raman chose Book a call on Test demo"],
    ]);
  });
});

describe("Done and later touches", () => {
  it("Done hides it for me only, is audited, and refuses an unknown key", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const l = await linkFor(priya.id);
    await visit(l, T0, 5, [{ type: "end_submit", data: { next: "call" } }]);
    const [f] = await contentFollowUps(env.t.db, rep, after(1));
    expect(f.key).toBe(suggestionKey("book_call", l.id));
    await dismissContentFollowUp(env.t.db, rep, f.key);
    await dismissContentFollowUp(env.t.db, rep, f.key); // twice is fine
    expect(await rules(after(1))).toEqual([]);
    const audits = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "Content follow-up"));
    expect(audits).toHaveLength(1);
    await expect(dismissContentFollowUp(env.t.db, rep, "nope:x")).rejects.toThrow(ContentError);
  });

  it("a touch logged after the event hides it; a content entry doesn't", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const l = await linkFor(priya.id);
    await visit(l, T0, 2);
    // The first-open timeline entry ("Content opened") is not a touch.
    expect(await rules(after(25))).toHaveLength(1);
    // A message sent before the visit doesn't count; one after does.
    const base = {
      personId: priya.id,
      userId: rep.id,
      type: "Message sent" as const,
      createdBy: rep.id,
      updatedBy: rep.id,
    };
    await env.t.db.insert(activity).values({ ...base, occurredAt: after(-5) });
    expect(await rules(after(25))).toHaveLength(1);
    await env.t.db.insert(activity).values({ ...base, occurredAt: after(24.5) });
    expect(await rules(after(25))).toEqual([]);
  });
});

describe("plans never change", () => {
  it("visits, suggestions and Done leave the plan step, enrolment, follow-up date and My tasks alone", async () => {
    const made = await call("create_person", {
      full_name: "Priya Sharma",
      company: "Acme Plans",
      linkedin_url: "https://www.linkedin.com/in/priya-sharma-suggest",
    });
    const personId = made.person_id as string;
    const plan = await call("create_plan", {
      name: "Suggest plan",
      plan_type: "Outreach",
      steps: [
        { channels: [{ channel: "LinkedIn connection request" }], wait_days: 2 },
        { channels: [{ channel: "LinkedIn message" }], wait_days: 4, script: "Hi" },
      ],
    });
    await call("apply_plan", { plan_id: plan.plan_id, person_ids: [personId] });
    const snapshot = async () => ({
      enrolments: await env.t.db
        .select()
        .from(planEnrolment)
        .where(eq(planEnrolment.personId, personId)),
      person: (await env.t.db.select().from(person).where(eq(person.id, personId)))[0],
      tasks: (await buildToday(env.t.db, rep)).tasks.filter((t) => t.personId === personId),
    });
    const before = await snapshot();

    const l = await linkFor(personId);
    const now = new Date();
    await visit(l, new Date(now.getTime() - 30 * HOUR), 2);
    await visit(l, new Date(now.getTime() - 2 * HOUR), 5, [
      { type: "complete" },
      { type: "end_submit", data: { rating: 5, next: "call" } },
    ]);
    const [f] = await contentFollowUps(env.t.db, rep, now);
    expect(f.rule).toBe("book_call");
    await dismissContentFollowUp(env.t.db, rep, f.key);

    const later = await snapshot();
    expect(later.enrolments).toEqual(before.enrolments);
    expect(later.person.nextActionDate).toEqual(before.person.nextActionDate);
    expect(later.person.updatedAt).toEqual(before.person.updatedAt);
    expect(later.tasks.map((t) => [t.kind, t.section])).toEqual(
      before.tasks.map((t) => [t.kind, t.section]),
    );
  });
});
