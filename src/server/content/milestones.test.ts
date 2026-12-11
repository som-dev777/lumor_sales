// What viewers do reaches the CRM once (F32 phase 4, D-075): timeline entries on the person,
// bell alerts for the rep, never for internal visits or robots, never touching plans.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activity,
  auditLog,
  contentMilestone,
  contentShareLink,
  notification,
  person,
} from "@/lib/db/schema";
import { createTestDb, insertTestUser } from "@/lib/db/test-db";
import type { Actor } from "@/lib/permissions";
import { todayIst } from "@/lib/time";
import { situationOf } from "@/server/conversation";
import { deletePerson } from "@/server/leads/people";
import { createShareLinks, type MadeLink } from "./share";
import { readyAssets, sendTo, somePeople, useFolderStore } from "./share-fixtures";

let t: Awaited<ReturnType<typeof createTestDb>>;
let admin: Actor;
let rep: Actor;
let cleanupStore: () => void;
let people: Awaited<ReturnType<typeof somePeople>>;
let assets: Awaited<ReturnType<typeof readyAssets>>;
let link: MadeLink;

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-for-content-previews-0123456789");
  t = await createTestDb();
  cleanupStore = useFolderStore();
  admin = {
    id: (await insertTestUser(t.db, { name: "Somnath", role: "Admin" })).id,
    role: "Admin",
    active: true,
  };
  rep = { id: (await insertTestUser(t.db, { name: "Asha" })).id, role: "User", active: true };
  assets = await readyAssets(t.db, admin);
  people = await somePeople(t.db, rep.id);
  [link] = (
    await createShareLinks(t.db, rep, {
      assetIds: [assets.demo.id],
      target: { kind: "people", personIds: [people.priya.id] },
    })
  ).links;
});
afterEach(() => {
  vi.unstubAllEnvs();
  cleanupStore();
  t.cleanup();
});

const entries = (personId: string) =>
  t.db
    .select()
    .from(activity)
    .where(and(eq(activity.personId, personId)))
    .then((rows) => rows.filter((r) => r.type !== "Content shared"));
const alerts = (userId: string) =>
  t.db.select().from(notification).where(eq(notification.userId, userId));

describe("timeline entries and alerts", () => {
  it("the first open: one entry on the person, one alert for the rep, however often it's opened", async () => {
    const send = sendTo(t.db, link.token);
    const v = randomUUID();
    await send(v, [{ type: "open" }]);
    await send(v, [{ type: "open" }]);
    await send(randomUUID(), [{ type: "open" }]);
    const rows = await entries(people.priya.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "Content opened",
      direction: null,
      userId: rep.id,
      companyId: people.acme.id,
      content: "Opened DEMO-000 Test demo",
    });
    const bell = await alerts(rep.id);
    expect(bell).toHaveLength(1);
    expect(bell[0]).toMatchObject({
      kind: "content",
      title: "Priya Raman opened DEMO-000 Test demo",
      link: `/people/${people.priya.id}`,
    });
    // Audited as a system action.
    const [audit] = await t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "Activity"), eq(auditLog.recordId, rows[0].id)));
    expect(audit.userId).toBeNull();
  });

  it("completed once; each end-screen answer is an entry and an alert; no entry per step", async () => {
    const send = sendTo(t.db, link.token);
    const v = randomUUID();
    await send(v, [
      { type: "open" },
      ...[0, 1, 2, 3, 4].map((index) => ({ type: "step_view", data: { index } })),
      { type: "complete" },
      {
        type: "end_submit",
        data: { rating: 4, tool: "Typeform", features: ["Quotas"], next: "call" },
      },
    ]);
    await send(v, [
      { type: "complete" },
      { type: "end_submit", data: { rating: 5, next: "trial" } },
    ]);
    const rows = await entries(people.priya.id);
    expect(rows.map((r) => r.type).sort()).toEqual([
      "Content completed",
      "Content opened",
      "Content response",
      "Content response",
    ]);
    expect(rows.find((r) => r.content?.startsWith("Rated 4"))!.content).toBe(
      "Rated 4★ · Next: Book a call · Main tool: Typeform on DEMO-000 Test demo",
    );
    const titles = (await alerts(rep.id)).map((n) => n.title);
    expect(titles.filter((x) => x.includes("completed"))).toHaveLength(1);
    expect(titles.filter((x) => x.includes("answered"))).toHaveLength(2);
    expect((await alerts(rep.id)).find((n) => n.title.includes("answered"))!.body).toMatch(
      /Rated [45]★ · Next:/,
    );
  });

  it("a deck download: once per link", async () => {
    const [deckLink] = (
      await createShareLinks(t.db, rep, {
        assetIds: [assets.deck.id],
        target: { kind: "people", personIds: [people.ravi.id] },
      })
    ).links;
    const send = sendTo(t.db, deckLink.token);
    await send(randomUUID(), [{ type: "open" }, { type: "download", data: { format: "pdf" } }]);
    await send(randomUUID(), [{ type: "open" }, { type: "download", data: { format: "pdf" } }]);
    expect(
      (await entries(people.ravi.id)).filter((r) => r.type === "Content downloaded"),
    ).toHaveLength(1);
    expect((await alerts(rep.id)).filter((n) => n.title.includes("downloaded"))).toHaveLength(1);
  });

  it("internal visits and robots: no milestone, entry or alert", async () => {
    const send = sendTo(t.db, link.token);
    await send(randomUUID(), [{ type: "open" }, { type: "complete" }], { signedIn: true });
    await send(randomUUID(), [{ type: "open" }], { userAgent: "LinkedInBot/1.0" });
    expect(await t.db.select().from(contentMilestone)).toHaveLength(0);
    expect(await entries(people.priya.id)).toHaveLength(0);
    expect(await alerts(rep.id)).toHaveLength(0);
  });

  it("a public link: an unknown viewer alerts without an entry; a form naming a person gives them the entries; a new email alerts as a lead", async () => {
    const [open] = (
      await createShareLinks(t.db, rep, { assetIds: [assets.demo.id], target: { kind: "public" } })
    ).links;
    const send = sendTo(t.db, open.token);
    const v = randomUUID();
    await send(v, [{ type: "open" }]);
    expect((await alerts(rep.id)).map((n) => n.title)).toEqual([
      "Someone opened DEMO-000 Test demo",
    ]);
    await send(v, [{ type: "form_submit", data: { name: "Ravi", email: "ravi@acme.com" } }]);
    expect((await entries(people.ravi.id)).map((r) => r.type).sort()).toEqual([
      "Content form",
      "Content opened",
    ]);
    // Still one open alert for the link.
    expect((await alerts(rep.id)).filter((n) => n.title.includes("opened"))).toHaveLength(1);

    await send(randomUUID(), [
      { type: "open" },
      { type: "form_submit", data: { name: "Meera Shah", email: "meera@newco.in" } },
    ]);
    const lead = (await alerts(rep.id)).find((n) => n.title.startsWith("New Demo lead"));
    expect(lead).toMatchObject({ title: "New Demo lead: Meera Shah", link: "/library/leads" });
  });

  it("the person's owner hears too when someone else made the link", async () => {
    const other: Actor = {
      id: (await insertTestUser(t.db, { name: "Ravi rep" })).id,
      role: "User",
      active: true,
    };
    await t.db.update(person).set({ ownerId: other.id }).where(eq(person.id, people.priya.id));
    await sendTo(t.db, link.token)(randomUUID(), [{ type: "open" }]);
    expect(await alerts(rep.id)).toHaveLength(1);
    expect(await alerts(other.id)).toHaveLength(1);
  });

  it("never touches the person's follow-up, stage or plan fields", async () => {
    await t.db
      .update(person)
      .set({ nextAction: "Call back", nextActionDate: "2026-12-20", stage: "Contacted" })
      .where(eq(person.id, people.priya.id));
    const [before] = await t.db.select().from(person).where(eq(person.id, people.priya.id));
    await sendTo(t.db, link.token)(randomUUID(), [
      { type: "open" },
      { type: "complete" },
      { type: "end_submit", data: { rating: 5, next: "call" } },
    ]);
    const [after] = await t.db.select().from(person).where(eq(person.id, people.priya.id));
    expect(after).toEqual(before);
  });

  it("entries are events, never replies: the conversation doesn't turn to 'their turn'", async () => {
    const before = await situationOf(t.db, people.priya.id, todayIst());
    await sendTo(t.db, link.token)(randomUUID(), [
      { type: "open" },
      { type: "complete" },
      { type: "end_submit", data: { rating: 5, next: "call" } },
    ]);
    const after = await situationOf(t.db, people.priya.id, todayIst());
    expect(after.kind).toBe(before.kind);
    expect(after.kind).not.toBe("reply");
  });
});

describe("deleting a person with content history", () => {
  it("works: their links are switched off and the history stays, unlinked", async () => {
    await sendTo(t.db, link.token)(randomUUID(), [{ type: "open" }]);
    await deletePerson(t.db, admin, people.priya.id);
    const [row] = await t.db
      .select()
      .from(contentShareLink)
      .where(eq(contentShareLink.id, link.id));
    expect(row).toMatchObject({ personId: null, isActive: false, companyId: people.acme.id });
    const [m] = await t.db.select().from(contentMilestone);
    expect(m.personId).toBeNull();
  });
});
