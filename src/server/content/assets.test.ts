// Content Library assets (F32, D-069): permanent IDs, create / change / retire, the conflict
// check, the counts, Admin-only changes and the audit.
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withAuditOrigin } from "@/lib/audit";
import { auditLog, company, contentCounter } from "@/lib/db/schema";
import { createTestDb, insertTestUser } from "@/lib/db/test-db";
import { PermissionError, type Actor } from "@/lib/permissions";
import {
  createAsset,
  getAsset,
  librarySummary,
  listAssets,
  retireAsset,
  updateAsset,
} from "./assets";
import { formatCode, parseCode } from "./codes";
import { ContentError } from "./errors";

let t: Awaited<ReturnType<typeof createTestDb>>;
let admin: Actor;
let rep: Actor;
let acmeId: string;
beforeEach(async () => {
  t = await createTestDb();
  admin = {
    id: (await insertTestUser(t.db, { name: "Somnath", role: "Admin" })).id,
    role: "Admin",
    active: true,
  };
  rep = { id: (await insertTestUser(t.db, { name: "Asha" })).id, role: "User", active: true };
  const [c] = await t.db.insert(company).values({ name: "Acme", ownerId: admin.id }).returning();
  acmeId = c.id;
});
afterEach(() => t.cleanup());

const demo = (extra: Record<string, unknown> = {}) => ({
  type: "demo" as const,
  title: "From research question to findings",
  scope: "standard" as const,
  ...extra,
});

describe("asset IDs (PRD §3)", () => {
  it("count up per type, with at least 3 digits", async () => {
    const a = await createAsset(t.db, admin, demo());
    const b = await createAsset(t.db, admin, demo());
    const deck = await createAsset(t.db, admin, { ...demo(), type: "deck" });
    const tut = await createAsset(t.db, admin, { ...demo(), type: "tutorial" });
    expect([a.code, b.code, deck.code, tut.code]).toEqual([
      "DEMO-001",
      "DEMO-002",
      "DECK-001",
      "TUT-001",
    ]);
    expect(formatCode("DEMO", 1234)).toBe("DEMO-1234");
    expect(parseCode("demo-007")).toEqual({ prefix: "DEMO", n: 7 });
    expect(parseCode("DEMO-7")).toBeNull();
  });

  it("a supplied ID is used when free and of the right type; the count carries on after it", async () => {
    const zero = await createAsset(t.db, admin, demo({ code: "DEMO-000" }));
    const seven = await createAsset(t.db, admin, demo({ code: "demo-007" }));
    const next = await createAsset(t.db, admin, demo());
    expect([zero.code, seven.code, next.code]).toEqual(["DEMO-000", "DEMO-007", "DEMO-008"]);
    // A lower free number may still be supplied; the counter doesn't go back.
    const three = await createAsset(t.db, admin, demo({ code: "DEMO-003" }));
    expect(three.code).toBe("DEMO-003");
    expect((await createAsset(t.db, admin, demo())).code).toBe("DEMO-009");
    const [counter] = await t.db
      .select()
      .from(contentCounter)
      .where(eq(contentCounter.prefix, "DEMO"));
    expect(counter.last).toBe(9);
  });

  it("refuses a taken ID (even retired) or another type's prefix", async () => {
    const a = await createAsset(t.db, admin, demo({ code: "DEMO-005" }));
    await retireAsset(t.db, admin, a.code);
    await expect(createAsset(t.db, admin, demo({ code: "DEMO-005" }))).rejects.toThrow(
      "DEMO-005 is already taken. IDs are never reused.",
    );
    await expect(createAsset(t.db, admin, demo({ code: "DECK-001" }))).rejects.toThrow(
      "A demo's ID starts with DEMO-",
    );
    await expect(createAsset(t.db, admin, demo({ code: "DEMO-1" }))).rejects.toThrow();
  });
});

describe("assets", () => {
  it("only Admins create, change and retire; everyone reads", async () => {
    await expect(createAsset(t.db, rep, demo())).rejects.toThrow(PermissionError);
    const a = await createAsset(t.db, admin, demo());
    await expect(updateAsset(t.db, rep, a.code, { title: "Mine now" })).rejects.toThrow(
      "Only an Admin can change the Content Library.",
    );
    await expect(retireAsset(t.db, rep, a.code)).rejects.toThrow(PermissionError);
    expect((await listAssets(t.db, rep)).map((r) => r.code)).toEqual(["DEMO-001"]);
    expect((await getAsset(t.db, rep, "demo-001"))?.asset.title).toBe(a.title);
    await expect(listAssets(t.db, { ...rep, active: false })).rejects.toThrow(PermissionError);
  });

  it("client scope needs a company; based on a standard asset of the same type", async () => {
    await expect(createAsset(t.db, admin, demo({ scope: "client" }))).rejects.toThrow(
      "Choose the company this is made for.",
    );
    const std = await createAsset(t.db, admin, demo());
    const deck = await createAsset(t.db, admin, { ...demo(), type: "deck" });
    const hcg = await createAsset(
      t.db,
      admin,
      demo({
        scope: "client",
        companyId: acmeId,
        baseAssetCode: std.code,
        title: "DEMO-001 for Acme",
      }),
    );
    expect(hcg).toMatchObject({ scope: "client", companyName: "Acme", baseAssetCode: "DEMO-001" });
    await expect(
      createAsset(
        t.db,
        admin,
        demo({ scope: "client", companyId: acmeId, baseAssetCode: deck.code }),
      ),
    ).rejects.toThrow("is a deck, not a demo");
    await expect(
      createAsset(
        t.db,
        admin,
        demo({ scope: "client", companyId: acmeId, baseAssetCode: hcg.code }),
      ),
    ).rejects.toThrow("made for a client");
    // Standard scope drops the company.
    const back = await updateAsset(t.db, admin, hcg.code, { scope: "standard" });
    expect(back.companyId).toBeNull();
  });

  it("changes only what's sent; audited with before and after; 'via Claude' through MCP", async () => {
    const a = await createAsset(t.db, admin, demo({ tags: ["Onboarding", "onboarding", "AI"] }));
    expect(a.tags).toEqual(["onboarding", "ai"]);
    const b = await withAuditOrigin({ source: "mcp", clientName: "Claude" }, () =>
      updateAsset(t.db, admin, a.code, { title: "New title", estimatedMinutes: 4 }),
    );
    expect(b).toMatchObject({
      title: "New title",
      estimatedMinutes: 4,
      tags: ["onboarding", "ai"],
      updatedVia: "mcp",
      updatedByLabel: "Somnath via Claude",
    });
    const entries = await t.db.select().from(auditLog).where(eq(auditLog.recordId, a.id));
    expect(entries.map((e) => e.action)).toEqual(["Created", "Updated"]);
    expect(entries[1].changes).toMatchObject({
      title: { before: a.title, after: "New title" },
      estimatedMinutes: { before: null, after: 4 },
    });
    expect(entries[1].source).toBe("mcp");
    // Nothing changed → no audit entry.
    await updateAsset(t.db, admin, a.code, { title: "New title" });
    expect(await t.db.select().from(auditLog).where(eq(auditLog.recordId, a.id))).toHaveLength(2);
  });

  it("a save from an old copy is refused with the current record (conflict)", async () => {
    const a = await createAsset(t.db, admin, demo());
    const read = a.updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await updateAsset(t.db, admin, a.code, { title: "Changed in the app" }, read);
    const err = await updateAsset(t.db, admin, a.code, { title: "From Claude" }, read).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).details).toMatchObject({
      conflict: true,
      current: { code: "DEMO-001", title: "Changed in the app" },
    });
    expect((await getAsset(t.db, admin, a.code))?.asset.title).toBe("Changed in the app");
  });

  it("Ready needs a version; decks have no mode; PPTX download needs a PPTX", async () => {
    const a = await createAsset(t.db, admin, demo());
    await expect(updateAsset(t.db, admin, a.code, { status: "ready" })).rejects.toThrow(
      "Upload a first version of DEMO-001 before marking it Ready.",
    );
    const deck = await createAsset(t.db, admin, {
      ...demo(),
      type: "deck",
      defaultMode: "autoplay",
    });
    expect(deck.defaultMode).toBeNull();
    await expect(updateAsset(t.db, admin, deck.code, { deckDownload: "pptx" })).rejects.toThrow(
      "Upload a PPTX first",
    );
  });

  it("lists filter by type, scope, company, status, tag and words; counts leave retired out", async () => {
    await createAsset(t.db, admin, demo({ tags: ["ai"] }));
    await createAsset(t.db, admin, demo({ scope: "client", companyId: acmeId, title: "For Acme" }));
    const old = await createAsset(t.db, admin, demo({ title: "Old one" }));
    await createAsset(t.db, admin, { ...demo(), type: "deck", title: "Pitch deck" });
    await createAsset(t.db, admin, { ...demo(), type: "tutorial", title: "Quotas" });
    await retireAsset(t.db, admin, old.code);

    const codes = async (f: Parameters<typeof listAssets>[2]) =>
      (await listAssets(t.db, rep, f)).map((r) => r.code);
    expect(await codes({ type: "demo" })).toEqual(["DEMO-001", "DEMO-002"]);
    expect(await codes({ type: "demo", status: "all" })).toEqual([
      "DEMO-001",
      "DEMO-002",
      "DEMO-003",
    ]);
    expect(await codes({ status: "retired" })).toEqual(["DEMO-003"]);
    expect(await codes({ scope: "client" })).toEqual(["DEMO-002"]);
    expect(await codes({ companyId: acmeId })).toEqual(["DEMO-002"]);
    expect(await codes({ tag: "AI" })).toEqual(["DEMO-001"]);
    expect(await codes({ q: "acme" })).toEqual(["DEMO-002"]);
    expect(await codes({ q: "tut-001" })).toEqual(["TUT-001"]);

    expect(await librarySummary(t.db, rep)).toEqual({
      tutorials: { total: 1, standard: 1, client: 0 },
      demos: { total: 2, standard: 1, client: 1 },
      decks: { total: 1, standard: 1, client: 0 },
      youtubeVideos: 0,
      youtubePublished: 0,
      playlists: 0,
      playlistsLive: 0,
      drafts: 4,
      retired: 1,
    });
  });
});

describe("edits from the app's form", () => {
  it("saving a demo's form unchanged records nothing (deck-only fields are ignored)", async () => {
    const a = await createAsset(t.db, admin, demo());
    await updateAsset(t.db, admin, a.code, {
      title: a.title,
      scope: "standard",
      companyId: null,
      baseAssetCode: null,
      status: "draft",
      tags: [],
      defaultMode: null,
      defaultFormConfig: null,
      estimatedMinutes: null,
      notes: null,
      deckDownload: "pdf",
    });
    expect(await t.db.select().from(auditLog).where(eq(auditLog.recordId, a.id))).toHaveLength(1);
  });
});
