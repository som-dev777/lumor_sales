// Share links (F32 phase 3, D-072): tokens, settings from the asset's defaults, Ready assets
// only, one link per asset per target, the "Content shared" activity, Add to draft, the plan
// step only when asked, switching off, and what a stored link opens.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activity, auditLog, contentShareLink, deskEntry } from "@/lib/db/schema";
import { PermissionError, type Actor } from "@/lib/permissions";
import { addDaysIst, todayIst } from "@/lib/time";
import type { McpCaller } from "../mcp/context";
import { runTool, type ToolName } from "../mcp/server";
import { createMcpEnv, type McpEnv } from "../mcp/test-helpers";
import { buildToday } from "../today";
import { retireAsset } from "./assets";
import { ContentError } from "./errors";
import {
  addLinkToDraft,
  createShareLinks,
  deactivateShareLink,
  isShareToken,
  listShareLinks,
  makeToken,
  shareableAssets,
} from "./share";
import { readyAssets, sendTo, somePeople, useFolderStore } from "./share-fixtures";
import { viewerMetadata } from "@/lib/viewer-meta";
import { readLinkPreview, viewerData, viewerMeta, type ViewerData } from "./viewer";

let env: McpEnv;
let admin: Actor;
let rep: Actor;
let other: Actor;
let callers: Record<"rep" | "admin", McpCaller>;
let cleanupStore: () => void;
let assets: Awaited<ReturnType<typeof readyAssets>>;

const callerOf = (u: { id: string; role: "Admin" | "User"; name: string; email: string }) =>
  ({
    actor: { id: u.id, role: u.role, active: true },
    name: u.name,
    email: u.email,
    clientId: "test-client",
    clientName: "Claude",
  }) satisfies McpCaller;

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-for-content-previews-0123456789");
  env = await createMcpEnv();
  cleanupStore = useFolderStore();
  const a = await env.makeUser("somnath@lumor.tech", "Admin", "Somnath");
  const r = await env.makeUser("asha@lumor.tech", "User", "Asha");
  const o = await env.makeUser("ben@lumor.tech", "User", "Ben");
  callers = { admin: callerOf(a), rep: callerOf(r) };
  admin = callers.admin.actor;
  rep = callers.rep.actor;
  other = { id: o.id, role: "User", active: true };
  assets = await readyAssets(env.t.db, admin);
});
afterEach(() => {
  vi.unstubAllEnvs();
  cleanupStore();
  env.t.cleanup();
});

async function call(caller: McpCaller, name: ToolName, args: Record<string, unknown> = {}) {
  const r = await runTool(env.t.db, caller, name, args);
  return {
    isError: Boolean(r.isError),
    body: JSON.parse(r.content[0].text) as Record<string, unknown>,
  };
}

const ok = (d: Awaited<ReturnType<typeof viewerData>>): ViewerData => {
  if ("error" in d) throw new Error(`expected data, got ${d.error}`);
  return d;
};

describe("tokens", () => {
  it("are 10 characters from A–Z a–z 0–9, and don't repeat", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const t = makeToken();
      expect(t).toMatch(/^[A-Za-z0-9]{10}$/);
      expect(isShareToken(t)).toBe(true);
      seen.add(t);
    }
    expect(seen.size).toBe(2000);
    expect(isShareToken("p.abc.def")).toBe(false);
    expect(isShareToken("short")).toBe(false);
  });
});

describe("making links", () => {
  it("one link per asset per person, settings from the asset's defaults, one Content shared each", async () => {
    const { priya, ravi, acme } = await somePeople(env.t.db, rep.id);
    const r = await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id, assets.deck.id],
      target: { kind: "people", personIds: [priya.id, ravi.id] },
    });
    expect(r.links).toHaveLength(4);
    const demoLink = r.links.find((l) => l.assetCode === "DEMO-000" && l.personId === priya.id)!;
    expect(demoLink.url).toMatch(/\/d\/[A-Za-z0-9]{10}$/);
    expect(demoLink.companyId).toBe(acme.id);
    const deckLink = r.links.find((l) => l.assetCode === "DECK-001")!;
    expect(deckLink.url).toMatch(/\/k\/[A-Za-z0-9]{10}$/);

    const rows = await env.t.db.select().from(contentShareLink);
    const demoRow = rows.find((x) => x.id === demoLink.id)!;
    expect(demoRow.mode).toBe("guided");
    expect(demoRow.formConfig).toEqual({
      name: "required",
      email: "required",
      company: "optional",
      // A setting saved before v2.22.2 has no mobile: optional (D-074).
      mobile: "optional",
    });
    expect(demoRow.pinnedVersion).toBeNull();
    expect(demoRow.createdBy).toBe(rep.id);
    expect(rows.find((x) => x.id === deckLink.id)!.mode).toBeNull();

    const shared = await env.t.db
      .select()
      .from(activity)
      .where(eq(activity.type, "Content shared"));
    expect(shared).toHaveLength(2);
    const forPriya = shared.find((a) => a.personId === priya.id)!;
    expect(forPriya.companyId).toBe(acme.id);
    expect(forPriya.content).toContain("DEMO-000 Test demo");
    expect(forPriya.content).toContain(demoLink.url);
    const audits = await env.t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "Share link"));
    expect(audits).toHaveLength(4);
  });

  it("keeps the panel's choices: mode, form, expiry, pin, note", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const day = addDaysIst(todayIst(), 3);
    const r = await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id],
      target: { kind: "people", personIds: [priya.id] },
      mode: "autoplay",
      form: { name: "optional", email: "off", company: "off" },
      expiresOn: day,
      pinVersion: true,
      note: "After the call",
    });
    const [row] = await env.t.db
      .select()
      .from(contentShareLink)
      .where(eq(contentShareLink.id, r.links[0].id));
    expect(row).toMatchObject({ mode: "autoplay", pinnedVersion: 1, note: "After the call" });
    expect(row.formConfig).toEqual({
      name: "optional",
      email: "off",
      company: "off",
      mobile: "optional",
    });
    expect(row.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("a company link and a public link log no activity", async () => {
    const { acme } = await somePeople(env.t.db, rep.id);
    await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id],
      target: { kind: "company", companyId: acme.id },
    });
    const pub = await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id],
      target: { kind: "public" },
    });
    expect(pub.links[0].isPublic).toBe(true);
    expect(
      await env.t.db.select().from(activity).where(eq(activity.type, "Content shared")),
    ).toHaveLength(0);
  });

  it("only Ready assets with a version; retired ones are left out of the picker", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    expect((await shareableAssets(env.t.db)).map((a) => a.code)).toEqual(["DECK-001", "DEMO-000"]);
    await retireAsset(env.t.db, admin, "DECK-001");
    expect((await shareableAssets(env.t.db)).map((a) => a.code)).toEqual(["DEMO-000"]);
    await expect(
      createShareLinks(env.t.db, rep, {
        assetIds: [assets.deck.id],
        target: { kind: "people", personIds: [priya.id] },
      }),
    ).rejects.toThrow(/only Ready items/);
  });

  it("refuses a past expiry date, nothing picked, and unknown people", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    await expect(
      createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "people", personIds: [priya.id] },
        expiresOn: addDaysIst(todayIst(), -1),
      }),
    ).rejects.toThrow(ContentError);
    await expect(
      createShareLinks(env.t.db, rep, { assetIds: [], target: { kind: "public" } }),
    ).rejects.toThrow(/at least one item/);
    await expect(
      createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "people", personIds: ["nobody"] },
      }),
    ).rejects.toThrow(/wasn't found/);
    expect(await env.t.db.select().from(contentShareLink)).toHaveLength(0);
  });

  it("a deactivated user can't share", async () => {
    await expect(
      createShareLinks(
        env.t.db,
        { ...rep, active: false },
        {
          assetIds: [assets.demo.id],
          target: { kind: "public" },
        },
      ),
    ).rejects.toThrow(PermissionError);
  });
});

describe("what a stored link opens", () => {
  it("the asset for the person's first name, tracked, not internal; a preview code makes it internal", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const [l] = (
      await createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "people", personIds: [priya.id] },
      })
    ).links;
    const d = ok(await viewerData(env.t.db, l.token));
    expect(d).toMatchObject({
      tracked: true,
      internal: false,
      firstName: "Priya",
      title: "Test demo",
    });
    const pv = new URL(l.previewUrl).searchParams.get("pv");
    expect(readLinkPreview(l.token, pv)).toBe(true);
    expect(readLinkPreview("Zz9Zz9Zz9Z", pv)).toBe(false);
    expect(readLinkPreview(l.token, `${pv}x`)).toBe(false);
  });

  it("switched off or expired: no longer active; retired: still works on its last version", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const [l] = (
      await createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "people", personIds: [priya.id] },
        expiresOn: todayIst(),
      })
    ).links;
    await retireAsset(env.t.db, admin, "DEMO-000");
    expect(ok(await viewerData(env.t.db, l.token)).version).toBe(1);

    await env.t.db
      .update(contentShareLink)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(contentShareLink.id, l.id));
    expect(await viewerData(env.t.db, l.token)).toEqual({ error: "inactive" });

    await env.t.db
      .update(contentShareLink)
      .set({ expiresAt: null })
      .where(eq(contentShareLink.id, l.id));
    await deactivateShareLink(env.t.db, rep, l.token);
    expect(await viewerData(env.t.db, l.token)).toEqual({ error: "inactive" });
  });

  it("only its maker or an Admin switches a link off", async () => {
    const [l] = (
      await createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "public" },
      })
    ).links;
    await expect(deactivateShareLink(env.t.db, other, l.id)).rejects.toThrow(PermissionError);
    const row = await deactivateShareLink(env.t.db, admin, l.id);
    expect(row.isActive).toBe(false);
    const [audit] = await env.t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.recordId, l.id), eq(auditLog.action, "Deactivated")));
    expect(audit.userId).toBe(admin.id);
  });

  it("lists links with zero counts before anyone opens them", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id],
      target: { kind: "people", personIds: [priya.id] },
    });
    const [l] = await listShareLinks(env.t.db, { personId: priya.id });
    expect(l).toMatchObject({ assetCode: "DEMO-000", createdByName: "Asha", isActive: true });
    expect(l.stats).toMatchObject({ opens: 0, viewers: 0, completed: false });
  });
});

describe("Add to draft", () => {
  it("starts a new Outreach Desk draft with the link; a link without a person can't", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const [l] = (
      await createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "people", personIds: [priya.id] },
      })
    ).links;
    await addLinkToDraft(env.t.db, rep, l.id);
    const [draft] = await env.t.db.select().from(deskEntry).where(eq(deskEntry.personId, priya.id));
    expect(draft.kind).toBe("draft");
    expect(JSON.stringify(draft.options)).toContain(l.url);
    expect(JSON.stringify(draft.options)).toContain("Hi Priya");

    const [pub] = (
      await createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "public" },
      })
    ).links;
    await expect(addLinkToDraft(env.t.db, rep, pub.id)).rejects.toThrow(/made for a person/);
  });
});

describe("plans (only the tick moves a step)", () => {
  // Plans skip weekends: run on a Wednesday so step 1 is due "today" whatever day it really is.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T06:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  async function personOnPlan() {
    const made = await call(callers.rep, "create_person", {
      full_name: "Priya Sharma",
      company: "Acme Plans",
      linkedin_url: "https://www.linkedin.com/in/priya-sharma-share",
    });
    const plan = await call(callers.rep, "create_plan", {
      name: "Share plan",
      plan_type: "Outreach",
      steps: [
        { channels: [{ channel: "LinkedIn connection request" }], wait_days: 2 },
        { channels: [{ channel: "LinkedIn message" }], wait_days: 4, script: "Hi" },
      ],
    });
    const personId = made.body.person_id as string;
    await call(callers.rep, "apply_plan", { plan_id: plan.body.plan_id, person_ids: [personId] });
    return personId;
  }
  const stepOf = async (personId: string) =>
    (
      (await call(callers.rep, "get_person", { person_id: personId })).body.plan as Record<
        string,
        unknown
      >
    ).step;

  it("sharing leaves the plan and My tasks alone; Mark current plan step as done completes it", async () => {
    const personId = await personOnPlan();
    const before = await stepOf(personId);
    expect(before).toBe(1);
    const taskBefore = (await buildToday(env.t.db, rep)).tasks.find((t) => t.personId === personId);
    expect(taskBefore).toBeDefined();

    const plain = await call(callers.rep, "create_share_links", {
      asset_ids: ["DEMO-000"],
      person_ids: [personId],
    });
    expect(plain.isError, JSON.stringify(plain.body)).toBe(false);
    expect(String(plain.body.note)).toMatch(/Each person got a Content shared entry/);
    expect(await stepOf(personId)).toEqual(before);
    expect(
      (await buildToday(env.t.db, rep)).tasks.find((t) => t.personId === personId),
    ).toBeDefined();

    const ticked = await call(callers.rep, "create_share_links", {
      asset_ids: ["DECK-001"],
      person_ids: [personId],
      mark_plan_step_done: true,
    });
    expect(ticked.body.plan_steps_done).toEqual([personId]);
    expect(await stepOf(personId)).toBe(2);
  });

  it("a person without a plan: links made, the problem reported", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const r = await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id],
      target: { kind: "people", personIds: [priya.id] },
      markStepDone: true,
    });
    expect(r.links).toHaveLength(1);
    expect(r.stepProblems).toHaveLength(1);
    expect(r.stepProblems[0].name).toBe("Priya Raman");
  });
});

describe("Claude's tools", () => {
  it("create_share_links needs exactly one target; list and deactivate work; unknown IDs are explained", async () => {
    const { acme } = await somePeople(env.t.db, rep.id);
    const both = await call(callers.rep, "create_share_links", {
      asset_ids: ["DEMO-000"],
      company_id: acme.id,
      public: true,
    });
    expect(both.isError).toBe(true);
    expect(String(both.body.error)).toMatch(/exactly one/);

    const missing = await call(callers.rep, "create_share_links", {
      asset_ids: ["DEMO-999"],
      public: true,
    });
    expect(missing.isError).toBe(true);
    expect(String(missing.body.error)).toMatch(/isn't in the Content Library/);

    const made = await call(callers.rep, "create_share_links", {
      asset_ids: ["DEMO-000"],
      company_id: acme.id,
    });
    const links = made.body.links as { token: string; preview_url: string }[];
    expect(links[0].preview_url).toContain("?pv=");
    // The note matches the target: only people's links log an entry.
    expect(String(made.body.note)).toMatch(/company link: no Content shared entry/);
    expect(String(made.body.note)).not.toMatch(/Each person/);
    const open = await call(callers.rep, "create_share_links", {
      asset_ids: ["DEMO-000"],
      public: true,
    });
    expect(String(open.body.note)).toMatch(/public link for anyone: no Content shared entry/);

    const listed = await call(callers.admin, "list_share_links", { asset_id: "DEMO-000" });
    expect((listed.body.links as unknown[]).length).toBe(2);

    const off = await call(callers.admin, "deactivate_share_link", { link: links[0].token });
    expect(off.body.active).toBe(false);
    const [audit] = await env.t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "Share link"), eq(auditLog.action, "Deactivated")));
    expect(audit.source).toBe("mcp");
  });
});

describe("Claude's phase 4 tools (D-075)", () => {
  it("get_link_stats, list_content_activity, list_end_responses (with mobile), get_person, get_today and list_changes", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const started = new Date(Date.now() - 1000).toISOString();
    const made = await call(callers.rep, "create_share_links", {
      asset_ids: ["DEMO-000"],
      person_ids: [priya.id],
    });
    const [l] = made.body.links as { token: string; link_id: string }[];
    await sendTo(env.t.db, l.token)(randomUUID(), [
      { type: "open" },
      {
        type: "form_submit",
        data: { name: "Priya R", email: "priya@acme.com", mobile: "+919876543210" },
      },
      ...Array.from({ length: 5 }, (_, index) => ({ type: "step_view", data: { index } })),
      { type: "complete" },
      { type: "end_submit", data: { rating: 5, next: "call" } },
    ]);

    const stats = await call(callers.rep, "get_link_stats", { link: l.token });
    expect(stats.body).toMatchObject({
      opens: 1,
      viewers: 1,
      completed: true,
      rating: 5,
      next_step: "call",
      identified: ["Priya Raman"],
    });
    expect((stats.body.responses as { mobile: string }[])[0].mobile).toBe("+919876543210");
    const unknown = await call(callers.rep, "get_link_stats", { link: "Zzzzzzzzzz" });
    expect(unknown.isError).toBe(true);

    const did = await call(callers.rep, "list_content_activity", { since: started });
    expect((did.body.activity as { what: string }[]).map((a) => a.what)).toEqual(
      expect.arrayContaining(["first_open", "form", "completed", "response"]),
    );
    const answers = await call(callers.rep, "list_end_responses", { asset_id: "DEMO-000" });
    expect(answers.body.responses).toEqual([
      expect.objectContaining({
        person: "Priya Raman",
        mobile: "+919876543210",
        next_step: "Book a call",
      }),
    ]);

    const person = await call(callers.rep, "get_person", { person_id: priya.id });
    expect(person.body.content_shared).toEqual([
      expect.objectContaining({ asset_id: "DEMO-000", opens: 1, completed: true, rating: 5 }),
    ]);
    const today = await call(callers.rep, "get_today");
    expect(today.body.content_follow_ups).toEqual([
      expect.objectContaining({ rule: "book_call", priority: "high", person_id: priya.id }),
    ]);
    const changes = await call(callers.rep, "list_changes", { since: started });
    expect(changes.body.share_links).toEqual([
      expect.objectContaining({ token: l.token, asset_id: "DEMO-000" }),
    ]);
    expect((changes.body.content_activity as unknown[]).length).toBeGreaterThanOrEqual(4);
  });
});

describe("viewer page metadata (D-073)", () => {
  // Everything a link-preview card or the browser tab can show, as one string.
  const shown = (m: ReturnType<typeof viewerMetadata>) => JSON.stringify(m).toLowerCase();

  it("titles the page after the asset, never the app; decks and walkthroughs read differently", async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const r = await createShareLinks(env.t.db, rep, {
      assetIds: [assets.demo.id, assets.deck.id],
      target: { kind: "people", personIds: [priya.id] },
    });
    const [demoLink, deckLink] = r.links;
    const demo = viewerMetadata(await viewerMeta(env.t.db, demoLink.token), demoLink.token);
    const deck = viewerMetadata(await viewerMeta(env.t.db, deckLink.token), deckLink.token);

    expect(demo.title).toEqual({ absolute: `${assets.demo.title} · Lumor` });
    expect(demo.description).toBe("A short walkthrough of Lumor, the AI-native research platform.");
    expect(demo.openGraph).toMatchObject({
      siteName: "Lumor",
      title: `${assets.demo.title} · Lumor`,
      description: "A short walkthrough of Lumor, the AI-native research platform.",
    });
    expect(demo.twitter).toMatchObject({ card: "summary_large_image" });
    expect(deck.description).toBe("A deck from the Lumor team.");
    for (const m of [demo, deck]) {
      expect(shown(m)).not.toContain("sales hub");
      expect(shown(m)).not.toContain("prospecting");
      // Nobody's name: the card is the same whoever the link is for.
      expect(shown(m)).not.toContain("priya");
    }
  });

  it("uses the thumbnail when there is one, else the Lumor image (1600×900)", () => {
    const withThumb = viewerMetadata(
      { title: "T", type: "demo", hasThumbnail: true },
      "abcDEF1234",
    );
    const without = viewerMetadata({ title: "T", type: "demo", hasThumbnail: false }, "abcDEF1234");
    const img = (m: ReturnType<typeof viewerMetadata>) =>
      (m.openGraph?.images as { url: string; width: number; height: number }[])[0];
    expect(img(withThumb)).toMatchObject({
      url: "/d/abcDEF1234/f/thumbnail",
      width: 1600,
      height: 900,
    });
    expect(img(without).url).toBe("/lumor-share.png");
    expect(withThumb.metadataBase).toBeInstanceOf(URL);
  });

  it('a switched-off or unknown link shows only "Lumor"', async () => {
    const { priya } = await somePeople(env.t.db, rep.id);
    const [l] = (
      await createShareLinks(env.t.db, rep, {
        assetIds: [assets.demo.id],
        target: { kind: "people", personIds: [priya.id] },
      })
    ).links;
    await deactivateShareLink(env.t.db, rep, l.token);
    for (const token of [l.token, "zzzzzzzzzz"]) {
      const meta = await viewerMeta(env.t.db, token);
      expect(meta).toBeNull();
      const m = viewerMetadata(meta, token);
      expect(m.title).toEqual({ absolute: "Lumor" });
      expect(shown(m)).not.toContain(assets.demo.title.toLowerCase());
      expect(shown(m)).not.toContain("sales hub");
    }
  });
});
