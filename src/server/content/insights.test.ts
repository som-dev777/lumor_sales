// Content insights (F32 phase 4, D-075): the funnel agrees with the raw events, analytics,
// responses with the mobile, the Library's numbers, link stats with names and ratings.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contentShareLink, contentViewEvent, contentViewSession } from "@/lib/db/schema";
import { createTestDb, insertTestUser } from "@/lib/db/test-db";
import type { Actor } from "@/lib/permissions";
import {
  assetAnalytics,
  assetListStats,
  funnelOf,
  libraryActivity,
  listResponses,
} from "./insights";
import { createShareLinks, listShareLinks, setLinkExpiry, type MadeLink } from "./share";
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

const steps = (upTo: number) =>
  Array.from({ length: upTo }, (_, index) => ({ type: "step_view", data: { index } }));

describe("the step funnel", () => {
  it("counts viewers at or past each step and marks the biggest drop", () => {
    const f = funnelOf([5, 5, 2, 1, 4], 5);
    expect(f.steps.map((s) => s.viewers)).toEqual([5, 4, 3, 3, 2]);
    expect(f.biggestDropAt).toBe(2);
    expect(funnelOf([], 3).biggestDropAt).toBeNull();
  });

  it("matches the raw events: each viewer's furthest step across visits", async () => {
    const send = sendTo(t.db, link.token);
    const a = randomUUID();
    const b = randomUUID();
    const c = randomUUID();
    await send(a, [{ type: "open" }, ...steps(2)]);
    await send(b, [{ type: "open" }, ...steps(5), { type: "complete" }]);
    await send(c, [{ type: "open" }, ...steps(3)]);
    // A's second visit (a later batch after 30+ minutes is a new visit; here the same visit
    // continues): reaches step 4.
    await send(a, [{ type: "step_view", data: { index: 3 } }]);
    // An internal visit never counts.
    await send(randomUUID(), [{ type: "open" }, ...steps(5)], { signedIn: true });

    const got = (await assetAnalytics(t.db, assets.demo.id))!;

    // The same rule from the raw events.
    const rows = await t.db
      .select({ e: contentViewEvent, s: contentViewSession })
      .from(contentViewEvent)
      .innerJoin(contentViewSession, eq(contentViewSession.id, contentViewEvent.sessionId))
      .where(eq(contentViewSession.isInternal, false));
    const furthest = new Map<string, number>();
    for (const { e, s } of rows) {
      const p = e.payload as { index?: number } | null;
      const n =
        e.type === "step_view" && typeof p?.index === "number"
          ? p.index + 1
          : e.type === "complete"
            ? 5
            : 0;
      furthest.set(s.viewerId, Math.max(furthest.get(s.viewerId) ?? 0, n));
    }
    expect(got.funnel.steps.map((s) => s.viewers)).toEqual(
      [1, 2, 3, 4, 5].map((n) => [...furthest.values()].filter((f) => f >= n).length),
    );
    expect(got.funnel.steps.map((s) => s.viewers)).toEqual([3, 3, 3, 2, 1]);
    expect(got).toMatchObject({ viewers: 3, completedViewers: 1, links: 1, stepCount: 5 });
    expect(got.completionRate).toBeCloseTo(1 / 3);
  });
});

describe("answers", () => {
  it("analytics: ratings, tools, features, next steps, modes and devices", async () => {
    const send = sendTo(t.db, link.token);
    await send(randomUUID(), [
      { type: "open" },
      { type: "start", data: { mode: "guided" } },
      {
        type: "end_submit",
        data: { rating: 5, tool: "Typeform", features: ["Quotas", "Panels"], next: "call" },
      },
    ]);
    await send(randomUUID(), [
      { type: "open" },
      { type: "start", data: { mode: "autoplay" } },
      {
        type: "end_submit",
        data: {
          rating: 3,
          tool: "Other",
          toolOther: "Alchemer",
          features: ["Quotas"],
          next: "exploring",
        },
      },
    ]);
    const a = (await assetAnalytics(t.db, assets.demo.id))!;
    expect(a.averageRating).toBe(4);
    expect(a.ratings.find((r) => r.stars === 5)!.count).toBe(1);
    expect(a.tools).toEqual([
      { label: "Other: Alchemer", count: 1 },
      { label: "Typeform", count: 1 },
    ]);
    expect(a.features[0]).toEqual({ label: "Quotas", count: 2 });
    expect(a.nextSteps.find((n) => n.step === "call")!.count).toBe(1);
    expect(a.modes.map((m) => m.label).sort()).toEqual(["Autoplay", "Guided"]);
    expect(a.devices).toEqual([{ label: "Computer", count: 2 }]);
  });

  it("responses show who, the email and the mobile from that visit's form (else the viewer's latest)", async () => {
    const [open] = (
      await createShareLinks(t.db, rep, { assetIds: [assets.demo.id], target: { kind: "public" } })
    ).links;
    const send = sendTo(t.db, open.token);
    const v = randomUUID();
    await send(v, [
      { type: "open" },
      {
        type: "form_submit",
        data: {
          name: "Meera Shah",
          email: "meera@newco.in",
          company: "NewCo",
          mobile: "+919876543210",
        },
      },
      {
        type: "end_submit",
        data: { rating: 4, tool: "Typeform", features: ["Quotas"], otherText: "Excel" },
      },
    ]);
    await sendTo(t.db, link.token)(randomUUID(), [
      { type: "open" },
      { type: "end_submit", data: { rating: 2, next: "trial" } },
    ]);
    const rows = await listResponses(t.db, { assetId: assets.demo.id });
    expect(rows).toHaveLength(2);
    const meera = rows.find((r) => r.formName === "Meera Shah")!;
    expect(meera).toMatchObject({
      email: "meera@newco.in",
      mobile: "+919876543210",
      company: "NewCo",
      rating: 4,
      otherText: "Excel",
      linkFor: "Anyone (public)",
    });
    const priya = rows.find((r) => r.personName === "Priya Raman")!;
    expect(priya).toMatchObject({ email: "priya@acme.com", mobile: null, nextStep: "trial" });
    expect(await listResponses(t.db, { personId: people.priya.id })).toHaveLength(1);
  });
});

describe("the Library and the links", () => {
  it("list columns and the activity row", async () => {
    const send = sendTo(t.db, link.token);
    await send(randomUUID(), [
      { type: "open" },
      { type: "complete" },
      { type: "end_submit", data: { rating: 4 } },
    ]);
    await send(randomUUID(), [{ type: "open" }], { signedIn: true });
    const stats = (await assetListStats(t.db, [assets.demo.id, assets.deck.id])).get(
      assets.demo.id,
    )!;
    expect(stats).toEqual({ links: 1, opens: 1, completion: 1, averageRating: 4 });
    const row = await libraryActivity(t.db, new Date(Date.now() - 30 * 864e5));
    expect(row).toMatchObject({
      linksCreated: 1,
      opens: 1,
      viewers: 1,
      completions: 1,
      averageRating: 4,
    });
  });

  it("link stats name who viewed and the latest rating; the company card finds its people's links", async () => {
    // Identified = someone who filled in the form (PRD §7.1); the email matched Priya.
    await sendTo(t.db, link.token)(randomUUID(), [
      { type: "open" },
      { type: "form_submit", data: { name: "P", email: "priya@acme.com" } },
      { type: "end_submit", data: { rating: 5, next: "call" } },
    ]);
    const [l] = await listShareLinks(t.db, { assetId: assets.demo.id });
    expect(l.stats).toMatchObject({ identified: ["Priya Raman"], rating: 5, nextStep: "call" });
    expect(await listShareLinks(t.db, { aboutCompanyId: people.acme.id })).toHaveLength(1);
  });

  it("Edit expiry: the maker or an Admin, not a past day; audited", async () => {
    await setLinkExpiry(t.db, rep, link.token, "2099-01-31");
    const [row] = await t.db
      .select()
      .from(contentShareLink)
      .where(eq(contentShareLink.id, link.id));
    expect(row.expiresAt).not.toBeNull();
    await expect(setLinkExpiry(t.db, rep, link.token, "2020-01-01")).rejects.toThrow(/passed/);
    const other: Actor = {
      id: (await insertTestUser(t.db, { name: "Other" })).id,
      role: "User",
      active: true,
    };
    await expect(setLinkExpiry(t.db, other, link.token, null)).rejects.toThrow();
    await setLinkExpiry(t.db, admin, link.token, null);
    const [cleared] = await t.db
      .select()
      .from(contentShareLink)
      .where(eq(contentShareLink.id, link.id));
    expect(cleared.expiresAt).toBeNull();
  });
});
