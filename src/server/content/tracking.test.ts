// Tracking and Demo leads (F32 phase 3, PRD §7, D-072): what counts (an open, viewers, visits,
// active time, furthest step, completed), what never counts (robots, signed-in reps, previews),
// refused batches (switched off, expired, too big, too many), and matching the form to people.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  auditLog,
  contentDemoLead,
  contentEndResponse,
  contentFormSubmission,
  contentShareLink,
  contentViewEvent,
  contentViewer,
  contentViewSession,
  person,
} from "@/lib/db/schema";
import { createTestDb, insertTestUser } from "@/lib/db/test-db";
import type { Actor } from "@/lib/permissions";
import { dismissDemoLead, linkDemoLead, listDemoLeads, promoteDemoLead } from "./leads";
import { createShareLinks, statsFor, type MadeLink } from "./share";
import { readyAssets, somePeople, useFolderStore } from "./share-fixtures";
import {
  deviceOf,
  isBot,
  MAX_BATCH_EVENTS,
  RATE_PER_LINK,
  recordBatch,
  SESSION_GAP_MS,
  type BatchContext,
} from "./tracking";

const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

let t: Awaited<ReturnType<typeof createTestDb>>;
let admin: Actor;
let rep: Actor;
let cleanupStore: () => void;
let people: Awaited<ReturnType<typeof somePeople>>;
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
  const assets = await readyAssets(t.db, admin);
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

let addressSeq = 0;
const ctx = (over: Partial<BatchContext> = {}): BatchContext => ({
  userAgent: CHROME,
  address: `10.0.0.${++addressSeq}`,
  signedIn: false,
  referrer: null,
  ...over,
});
type Ev = { type: string; data?: Record<string, unknown> };
const send = (
  viewer: string,
  events: Ev[],
  c: Partial<BatchContext> = {},
  token = link.token,
  pv?: string,
) => recordBatch(t.db, { token, viewer, pv, events }, ctx(c));
const stats = async () => (await statsFor(t.db, [link.id])).get(link.id);
const sessions = () => t.db.select().from(contentViewSession);

describe("what counts", () => {
  it("an open needs the page's open event; then viewers, steps and completion count", async () => {
    const v = randomUUID();
    expect(await send(v, [{ type: "start", data: { mode: "guided" } }])).toEqual({ status: 204 });
    expect(await stats()).toBeUndefined(); // stored, but no open yet

    await send(v, [{ type: "open" }, { type: "step_view", data: { index: 2 } }]);
    expect(await stats()).toMatchObject({ opens: 1, viewers: 1, maxStep: 3, completed: false });

    await send(v, [{ type: "step_view", data: { index: 99 } }, { type: "complete" }]);
    expect(await stats()).toMatchObject({ maxStep: 5, stepCount: 5, completed: true });
    const [s] = await sessions();
    expect(s).toMatchObject({ mode: "guided", device: "desktop", opened: true });
  });

  it("the same browser within 30 minutes is one visit; later, a second; another browser, a second viewer", async () => {
    const v = randomUUID();
    const now = Date.now();
    await send(v, [{ type: "open" }], { now: new Date(now) });
    await send(v, [{ type: "open" }], { now: new Date(now + 10 * 60_000) });
    expect(await stats()).toMatchObject({ opens: 1, viewers: 1 });
    await send(v, [{ type: "open" }], { now: new Date(now + 10 * 60_000 + SESSION_GAP_MS + 1000) });
    expect(await stats()).toMatchObject({ opens: 2, viewers: 1 });
    await send(randomUUID(), [{ type: "open" }], { userAgent: IPHONE });
    expect(await stats()).toMatchObject({ opens: 3, viewers: 2 });
    expect((await sessions()).map((s) => s.device).sort()).toEqual([
      "desktop",
      "desktop",
      "mobile",
    ]);
  });

  it("heartbeats add 15 seconds each, never more than the time since the visit began", async () => {
    const v = randomUUID();
    const start = Date.now();
    await send(v, [{ type: "open" }], { now: new Date(start) });
    await send(v, [{ type: "heartbeat" }], { now: new Date(start + 15_000) });
    await send(v, [{ type: "heartbeat" }], { now: new Date(start + 30_000) });
    expect((await stats())!.activeSeconds).toBe(30);
    // A burst of heartbeats can't invent time.
    await send(
      v,
      Array.from({ length: 20 }, () => ({ type: "heartbeat" })),
      { now: new Date(start + 31_000) },
    );
    expect((await stats())!.activeSeconds).toBeLessThanOrEqual(46);
  });

  it("end-screen answers are stored", async () => {
    const v = randomUUID();
    await send(v, [
      { type: "open" },
      {
        type: "end_submit",
        data: { rating: 4, tool: "Qualtrics", features: ["Panels"], next: "call" },
      },
    ]);
    const [a] = await t.db.select().from(contentEndResponse);
    expect(a).toMatchObject({
      rating: 4,
      mainTool: "Qualtrics",
      nextStep: "call",
      linkId: link.id,
    });
    expect(a.features).toEqual(["Panels"]);
  });

  it("question 4 is free text (v2.22.2); answers from an older page with checkboxes still store", async () => {
    await send(randomUUID(), [
      { type: "open" },
      {
        type: "end_submit",
        data: { rating: 5, tool: "Typeform", features: ["Panels"], otherText: "Excel for cuts" },
      },
    ]);
    await send(randomUUID(), [
      { type: "open" },
      {
        type: "end_submit",
        data: { rating: 3, tool: "Typeform", features: ["Panels"], otherTools: ["In-house tools"] },
      },
    ]);
    const rows = await t.db.select().from(contentEndResponse);
    expect(rows.find((r) => r.rating === 5)).toMatchObject({
      otherToolsText: "Excel for cuts",
      otherTools: [],
    });
    expect(rows.find((r) => r.rating === 3)!.otherTools).toEqual(["In-house tools"]);
  });
});

describe("what never counts", () => {
  it("robots and link previews: nothing stored", async () => {
    for (const ua of [
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "WhatsApp/2.23.20.0",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "facebookexternalhit/1.1",
      "Twitterbot/1.0",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "",
    ]) {
      expect(isBot(ua)).toBe(true);
      expect(await send(randomUUID(), [{ type: "open" }], { userAgent: ua })).toEqual({
        status: 204,
        reason: "bot",
      });
    }
    expect(isBot(CHROME)).toBe(false);
    expect(isBot(IPHONE)).toBe(false);
    expect(await sessions()).toHaveLength(0);
  });

  it("a signed-in rep's visit and a preview are stored as internal and left out of the counts", async () => {
    await send(randomUUID(), [{ type: "open" }, { type: "complete" }], { signedIn: true });
    const pv = new URL(link.previewUrl).searchParams.get("pv")!;
    await send(randomUUID(), [{ type: "open" }], {}, link.token, pv);
    const all = await sessions();
    expect(all).toHaveLength(2);
    expect(all.every((s) => s.isInternal)).toBe(true);
    expect(await stats()).toBeUndefined();
    // A wrong preview code is just a visit.
    await send(randomUUID(), [{ type: "open" }], {}, link.token, `${pv}x`);
    expect(await stats()).toMatchObject({ opens: 1 });
  });

  it("devices", () => {
    expect(deviceOf(IPHONE)).toBe("mobile");
    expect(deviceOf("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14; SM-X200) Safari/537.36")).toBe("tablet");
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36")).toBe(
      "mobile",
    );
    expect(deviceOf(CHROME)).toBe("desktop");
  });
});

describe("refused batches", () => {
  it("a switched-off, expired, preview or unknown link", async () => {
    const v = randomUUID();
    expect((await send(v, [{ type: "open" }], {}, "Zz9Zz9Zz9Z")).status).toBe(404);
    expect((await send(v, [{ type: "open" }], {}, "p.abc.def")).status).toBe(404);
    await t.db
      .update(contentShareLink)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(contentShareLink.id, link.id));
    expect((await send(v, [{ type: "open" }])).status).toBe(404);
    await t.db
      .update(contentShareLink)
      .set({ expiresAt: null, isActive: false })
      .where(eq(contentShareLink.id, link.id));
    expect((await send(v, [{ type: "open" }])).status).toBe(404);
    expect(await sessions()).toHaveLength(0);
  });

  it("bad, too many or too big events", async () => {
    expect((await send("not-a-uuid", [{ type: "open" }])).status).toBe(400);
    expect((await send(randomUUID(), [{ type: "launch" }])).status).toBe(400);
    expect((await send(randomUUID(), [])).status).toBe(400);
    const many = Array.from({ length: MAX_BATCH_EVENTS + 1 }, () => ({ type: "heartbeat" }));
    expect((await send(randomUUID(), many)).status).toBe(400);
    expect(
      (await send(randomUUID(), [{ type: "step_view", data: { pad: "x".repeat(5000) } }])).status,
    ).toBe(413);
  });

  it("at most 120 batches per link per address in 10 minutes", async () => {
    const v = randomUUID();
    const now = new Date();
    for (let i = 0; i < RATE_PER_LINK; i++) {
      expect((await send(v, [{ type: "heartbeat" }], { address: "10.9.9.9", now })).status).toBe(
        204,
      );
    }
    expect((await send(v, [{ type: "heartbeat" }], { address: "10.9.9.9", now })).status).toBe(429);
    // Another network address is unaffected.
    expect((await send(v, [{ type: "heartbeat" }], { address: "10.9.9.8", now })).status).toBe(204);
  });
});

describe("who viewed: the form", () => {
  const form = (data: Record<string, unknown>) => [{ type: "open" }, { type: "form_submit", data }];

  it("an email that matches a person attaches the viewer and the visit to them", async () => {
    const v = randomUUID();
    await send(v, form({ name: "Ravi", email: " RAVI@acme.com ", company: "Acme" }));
    const [viewer] = await t.db.select().from(contentViewer).where(eq(contentViewer.id, v));
    expect(viewer).toMatchObject({ personId: people.ravi.id, email: "ravi@acme.com" });
    expect((await sessions())[0].personId).toBe(people.ravi.id);
    expect(await t.db.select().from(contentDemoLead)).toHaveLength(0);
  });

  it("an unknown email makes a Demo lead; the same email again updates it", async () => {
    const v = randomUUID();
    await send(v, form({ name: "Meera Shah", email: "meera@newco.in", company: "NewCo" }));
    await send(v, form({ name: "Meera S", email: "meera@newco.in", company: "NewCo Pvt" }));
    const leads = await t.db.select().from(contentDemoLead);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({
      name: "Meera S",
      company: "NewCo Pvt",
      status: "new",
      possibleDuplicateId: null,
    });
    const [audit] = await t.db.select().from(auditLog).where(eq(auditLog.entityType, "Demo lead"));
    expect(audit.userId).toBeNull();
  });

  it("a name that matches a person but another email: marked a possible duplicate, never merged", async () => {
    await send(randomUUID(), form({ name: "priya raman", email: "priya.r@gmail.com" }));
    const [lead] = await t.db.select().from(contentDemoLead);
    expect(lead.possibleDuplicateId).toBe(people.priya.id);
    expect(lead.personId).toBeNull();
    const [p] = await t.db.select().from(person).where(eq(person.id, people.priya.id));
    expect(p.email).toBe("priya@acme.com");
  });

  it("the mobile number is stored in E.164 on the entry and the lead; a bad one is dropped", async () => {
    await send(
      randomUUID(),
      form({ name: "Meera Shah", email: "meera@newco.in", mobile: "+919876543210" }),
    );
    await send(randomUUID(), form({ name: "Bad", email: "bad@newco.in", mobile: "+9112" }));
    const subs = await t.db.select().from(contentFormSubmission);
    expect(subs.find((s) => s.email === "meera@newco.in")!.mobile).toBe("+919876543210");
    expect(subs.find((s) => s.email === "bad@newco.in")!.mobile).toBeNull();
    const leads = await t.db.select().from(contentDemoLead);
    expect(leads.find((l) => l.email === "meera@newco.in")!.mobile).toBe("+919876543210");
    // The number isn't copied into the event log.
    const events = await t.db.select().from(contentViewEvent);
    expect(JSON.stringify(events)).not.toContain("9876543210");
  });

  it("a mobile number never matches anyone: same number, other email → still a Demo lead", async () => {
    await t.db.update(person).set({ phone: "+919876543210" }).where(eq(person.id, people.ravi.id));
    const v = randomUUID();
    await send(v, form({ name: "R K", email: "rk@other.in", mobile: "+919876543210" }));
    const [viewer] = await t.db.select().from(contentViewer).where(eq(contentViewer.id, v));
    expect(viewer.personId).toBeNull();
    expect(await t.db.select().from(contentDemoLead)).toHaveLength(1);
  });

  it("internal visits make no lead and attach no one", async () => {
    await send(randomUUID(), form({ name: "Test", email: "ravi@acme.com" }), { signedIn: true });
    await send(randomUUID(), form({ name: "Test", email: "test@lumor.tech" }), { signedIn: true });
    expect(await t.db.select().from(contentDemoLead)).toHaveLength(0);
    expect((await sessions()).every((s) => s.personId === null)).toBe(true);
  });
});

describe("Demo leads", () => {
  async function lead(
    email = "meera@newco.in",
    name = "Meera Shah",
    company = "Acme",
    mobile?: string,
  ) {
    const v = randomUUID();
    await send(v, [
      { type: "open" },
      { type: "form_submit", data: { name, email, company, mobile } },
    ]);
    const [l] = (await listDemoLeads(t.db)).filter((x) => x.email === email);
    return { lead: l, viewer: v };
  }

  it("lists new leads with the asset and a suggested company (never applied by itself)", async () => {
    const { lead: l } = await lead();
    expect(l).toMatchObject({
      assetCode: "DEMO-000",
      status: "new",
      suggestedCompany: { name: "Acme" },
    });
  });

  it("Promote makes the person (their email, the company chosen) and attaches the visits", async () => {
    const { lead: l, viewer } = await lead();
    const p = await promoteDemoLead(t.db, rep, l.id, { companyName: "NewCo" });
    expect(p).toMatchObject({ fullName: "Meera Shah", email: "meera@newco.in", ownerId: rep.id });
    const [v] = await t.db.select().from(contentViewer).where(eq(contentViewer.id, viewer));
    expect(v.personId).toBe(p.id);
    const [after] = await t.db.select().from(contentDemoLead).where(eq(contentDemoLead.id, l.id));
    expect(after).toMatchObject({ status: "promoted", personId: p.id, resolvedBy: rep.id });
    await expect(dismissDemoLead(t.db, rep, l.id)).rejects.toThrow(/already handled/);
  });

  it("Link attaches to an existing person; Dismiss closes it; both audited", async () => {
    const one = await lead("one@x.io", "One");
    const two = await lead("two@x.io", "Two");
    await linkDemoLead(t.db, rep, one.lead.id, people.ravi.id);
    await dismissDemoLead(t.db, rep, two.lead.id);
    const all = await listDemoLeads(t.db, { status: "all" });
    expect(all.find((x) => x.id === one.lead.id)).toMatchObject({
      status: "linked",
      person: { name: "Ravi Kumar" },
    });
    expect(all.find((x) => x.id === two.lead.id)!.status).toBe("dismissed");
    const audits = await t.db.select().from(auditLog).where(eq(auditLog.entityType, "Demo lead"));
    expect(audits.filter((a) => a.action === "Updated")).toHaveLength(2);
  });

  it("the mobile: shown on the lead, the new person's phone on Promote; on Link only an empty phone is filled", async () => {
    const a = await lead("a@x.io", "Asha", "NewCo", "+447911123456");
    expect(a.lead.mobile).toBe("+447911123456");
    const p = await promoteDemoLead(t.db, rep, a.lead.id, { companyName: "NewCo" });
    expect(p.phone).toBe("+447911123456");

    // Link: Ravi has no phone → filled (and audited); Priya has one → kept.
    const b = await lead("b@x.io", "B", "Acme", "+919812345678");
    await linkDemoLead(t.db, rep, b.lead.id, people.ravi.id);
    const [ravi] = await t.db.select().from(person).where(eq(person.id, people.ravi.id));
    expect(ravi.phone).toBe("+919812345678");
    const phoneAudit = (
      await t.db.select().from(auditLog).where(eq(auditLog.recordId, people.ravi.id))
    ).find((x) => JSON.stringify(x.changes).includes("+919812345678"));
    expect(phoneAudit).toBeDefined();

    await t.db
      .update(person)
      .set({ phone: "+91 90000 00000" })
      .where(eq(person.id, people.priya.id));
    const c = await lead("c@x.io", "C", "Acme", "+919811111111");
    await linkDemoLead(t.db, rep, c.lead.id, people.priya.id);
    const [priya] = await t.db.select().from(person).where(eq(person.id, people.priya.id));
    expect(priya.phone).toBe("+91 90000 00000");
  });

  it("Promote refuses an email that's already a person (no duplicates)", async () => {
    const { lead: l } = await lead();
    await t.db.update(person).set({ email: "meera@newco.in" }).where(eq(person.id, people.ravi.id));
    await expect(promoteDemoLead(t.db, rep, l.id, { companyName: "NewCo" })).rejects.toThrow();
  });
});
