// The viewer pages' data (F32 phase 2, D-070): signed preview links, which version opens, what a
// public page may know (first name only), "Book a call", the files a link may serve, and the
// client logo.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demo000Files, placeholderPng, samplePdf } from "../../../scripts/content-fixture";
import {
  auditLog,
  calendarProfile,
  company,
  contentSettings,
  meetingType,
  person,
} from "@/lib/db/schema";
import { createTestDb, insertTestUser } from "@/lib/db/test-db";
import { PermissionError, type Actor } from "@/lib/permissions";
import { folderStore, setFileStore } from "@/lib/storage";
import { createAsset, findAsset, retireAsset } from "./assets";
import { ContentError } from "./errors";
import { logoKind, setCompanyLogo } from "./logo";
import { uploadWhole } from "./upload";
import {
  PREVIEW_TTL_MS,
  readPreview,
  repBookingUrl,
  signPreview,
  viewerData,
  viewerFile,
  type ViewerData,
} from "./viewer";

let t: Awaited<ReturnType<typeof createTestDb>>;
let dir: string;
let admin: Actor;
let rep: Actor;
let acmeId: string;
beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-for-content-previews-0123456789");
  t = await createTestDb();
  dir = mkdtempSync(join(tmpdir(), "lumor-viewer-"));
  setFileStore(folderStore(dir));
  admin = {
    id: (await insertTestUser(t.db, { name: "Somnath", role: "Admin" })).id,
    role: "Admin",
    active: true,
  };
  rep = { id: (await insertTestUser(t.db, { name: "Asha" })).id, role: "User", active: true };
  const [c] = await t.db.insert(company).values({ name: "Acme", ownerId: admin.id }).returning();
  acmeId = c.id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  setFileStore(null);
  rmSync(dir, { recursive: true, force: true });
  t.cleanup();
});

async function demo000() {
  await createAsset(t.db, admin, {
    type: "demo",
    code: "DEMO-000",
    title: "Test demo",
    scope: "standard",
  });
  await uploadWhole(t.db, admin, {
    asset: "DEMO-000",
    kind: "package",
    fileName: "DEMO-000_v1.zip",
    changeNote: "First version",
    bytes: zipSync(demo000Files()),
  });
  return (await findAsset(t.db, "DEMO-000"))!;
}

const ok = (d: Awaited<ReturnType<typeof viewerData>>): ViewerData => {
  if ("error" in d) throw new Error(`expected data, got ${d.error}`);
  return d;
};

describe("preview links", () => {
  it("are signed: the same payload comes back; a changed token or signature is refused", () => {
    const token = signPreview({ a: "asset-1", u: "user-1", m: "autoplay" });
    expect(token.startsWith("p.")).toBe(true);
    expect(readPreview(token)).toMatchObject({ a: "asset-1", u: "user-1", m: "autoplay" });
    const [p, body, sig] = token.split(".");
    const other = Buffer.from(
      JSON.stringify({ a: "asset-2", u: "user-1", e: Date.now() + 9e9 }),
    ).toString("base64url");
    expect(readPreview(`${p}.${other}.${sig}`)).toBeNull();
    expect(readPreview(`${p}.${body}.${sig.slice(0, -2)}xx`)).toBeNull();
    expect(readPreview("abc123defg")).toBeNull();
    expect(readPreview("")).toBeNull();
  });

  it("last 3 days", () => {
    const now = Date.UTC(2026, 11, 8);
    const token = signPreview({ a: "a", u: "u" }, now);
    expect(readPreview(token, now + PREVIEW_TTL_MS - 1000)).not.toBeNull();
    expect(readPreview(token, now + PREVIEW_TTL_MS + 1000)).toBeNull();
  });

  it("can't be signed without the app's secret", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(() => signPreview({ a: "a", u: "u" })).toThrow(/BETTER_AUTH_SECRET/);
  });
});

describe("what a link shows", () => {
  it("a demo: the player's steps and screens, the mode and form from the asset or Settings", async () => {
    const a = await demo000();
    const token = signPreview({ a: a.id, u: admin.id });
    const d = ok(await viewerData(t.db, token));
    expect(d).toMatchObject({
      type: "demo",
      title: "Test demo",
      version: 1,
      internal: true,
      mode: "guided",
      form: { name: "required", email: "required", company: "optional", mobile: "optional" },
      firstName: null,
      companyName: null,
      hasLogo: false,
      deck: null,
    });
    expect(d.player!.steps).toHaveLength(5);
    expect(d.player!.chapters).toHaveLength(2);
    expect(d.player!.screens.s01).toBe(`/d/${token}/f/package/screens/s01.html`);
    expect(d.featureOptions.length).toBeGreaterThan(5);
    expect(d.toolOptions).toContain("Typeform");
    // The link's own choices win.
    const own = ok(
      await viewerData(
        t.db,
        signPreview({
          a: a.id,
          u: admin.id,
          m: "autoplay",
          f: { name: "off", email: "optional", company: "off" },
        }),
      ),
    );
    expect(own.mode).toBe("autoplay");
    expect(own.form).toEqual({
      name: "off",
      email: "optional",
      company: "off",
      mobile: "optional",
    });
  });

  it("a person: only their first name; never their email", async () => {
    const a = await demo000();
    const [p] = await t.db
      .insert(person)
      .values({
        fullName: "Priya Raman Iyer",
        email: "priya@acme.com",
        companyId: acmeId,
        ownerId: admin.id,
      })
      .returning();
    const d = ok(await viewerData(t.db, signPreview({ a: a.id, u: admin.id, p: p.id })));
    expect(d.firstName).toBe("Priya");
    expect(d.companyName).toBeNull();
    expect(JSON.stringify(d)).not.toContain("priya@acme.com");
    expect(JSON.stringify(d)).not.toContain("Iyer");
  });

  it("a company: its name, for “Welcome, Acme team.”", async () => {
    const a = await demo000();
    const d = ok(await viewerData(t.db, signPreview({ a: a.id, u: admin.id, c: acmeId })));
    expect(d).toMatchObject({ firstName: null, companyName: "Acme" });
  });

  it("no upload yet → not ready; an unknown asset → inactive; a retired asset still opens", async () => {
    const draft = await createAsset(t.db, admin, {
      type: "demo",
      title: "Empty demo",
      scope: "standard",
    });
    expect(await viewerData(t.db, signPreview({ a: draft.id, u: admin.id }))).toEqual({
      error: "not-ready",
    });
    expect(await viewerData(t.db, signPreview({ a: "nope", u: admin.id }))).toEqual({
      error: "inactive",
    });
    expect(await viewerData(t.db, "p.bad.token")).toEqual({ error: "inactive" });
    const a = await demo000();
    await retireAsset(t.db, admin, "DEMO-000");
    expect(ok(await viewerData(t.db, signPreview({ a: a.id, u: admin.id }))).version).toBe(1);
    expect(await viewerData(t.db, signPreview({ a: a.id, u: admin.id, v: 7 }))).toEqual({
      error: "not-ready",
    });
  });

  it("a deck: the PDF to view and the file to download (PDF unless PPTX is chosen and uploaded)", async () => {
    await createAsset(t.db, admin, { type: "deck", title: "Sample deck", scope: "standard" });
    await uploadWhole(t.db, admin, {
      asset: "DECK-001",
      kind: "pdf",
      fileName: "deck.pdf",
      changeNote: "v1",
      bytes: new Uint8Array(samplePdf(3)),
    });
    const a = (await findAsset(t.db, "DECK-001"))!;
    const token = signPreview({ a: a.id, u: admin.id });
    const d = ok(await viewerData(t.db, token));
    expect(d.player).toBeNull();
    expect(d.deck).toEqual({
      pdfUrl: `/d/${token}/f/deck.pdf`,
      downloadUrl: `/d/${token}/f/deck.pdf?download=1`,
      downloadName: "Sample-deck.pdf",
      pageCount: 3,
    });
    expect(d.minutes).toBe(1);
  });
});

describe("Book a call", () => {
  it("the rep's own booking link (an event named demo first), else Settings, else none", async () => {
    const a = await demo000();
    const token = () => signPreview({ a: a.id, u: rep.id });
    expect(ok(await viewerData(t.db, token())).bookingUrl).toBeNull();
    await t.db
      .update(contentSettings)
      .set({ bookingUrl: "https://lumor.tech/book" })
      .where(eq(contentSettings.id, 1));
    expect(ok(await viewerData(t.db, token())).bookingUrl).toBe("https://lumor.tech/book");

    await t.db.insert(calendarProfile).values({
      userId: rep.id,
      slug: "asha",
      weeklyHours: {} as never,
      createdBy: rep.id,
    });
    await t.db.insert(meetingType).values([
      { ownerId: rep.id, name: "Intro chat", slug: "intro", durationMin: 15, createdBy: rep.id },
      { ownerId: rep.id, name: "Product demo", slug: "demo", durationMin: 30, createdBy: rep.id },
    ]);
    expect(await repBookingUrl(t.db, rep.id)).toMatch(/\/book\/asha\/demo$/);
    expect(ok(await viewerData(t.db, token())).bookingUrl).toMatch(/\/book\/asha\/demo$/);
  });
});

describe("files a link may serve", () => {
  it("only its version's package files, deck files, thumbnail and logo", async () => {
    const a = await demo000();
    const token = signPreview({ a: a.id, u: admin.id });
    expect(await viewerFile(t.db, token, "package/screens/s01.html")).toBe(
      "content/DEMO-000/v1/package/screens/s01.html",
    );
    expect(await viewerFile(t.db, token, "package/manifest.json")).toBe(
      "content/DEMO-000/v1/package/manifest.json",
    );
    expect(await viewerFile(t.db, token, "thumbnail")).toBe(
      "content/DEMO-000/v1/package/thumbnail.png",
    );
    expect(await viewerFile(t.db, token, "package/screens/nope.html")).toBeNull();
    expect(await viewerFile(t.db, token, "package/../../DEMO-001/v1/package/x.html")).toBeNull();
    expect(await viewerFile(t.db, token, "package.zip")).toBeNull();
    expect(await viewerFile(t.db, token, "deck.pdf")).toBeNull();
    expect(await viewerFile(t.db, token, "logo")).toBeNull();
    expect(await viewerFile(t.db, "p.forged.token", "package/screens/s01.html")).toBeNull();
  });
});

describe("client logo", () => {
  const png = () => new Uint8Array(placeholderPng(200, 60));

  it("knows PNG, JPG and SVG by their first bytes", () => {
    expect(logoKind(png())).toBe("png");
    expect(logoKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(logoKind(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="x"/>'))).toBe("svg");
    expect(logoKind(new TextEncoder().encode("<html>"))).toBeNull();
  });

  it("is set once on the company, shown on its client assets, audited; Admin only", async () => {
    await demo000();
    await createAsset(t.db, admin, {
      type: "demo",
      title: "Acme demo",
      scope: "client",
      companyId: acmeId,
    });
    await uploadWhole(t.db, admin, {
      asset: "DEMO-001",
      kind: "package",
      fileName: "DEMO-001_v1.zip",
      changeNote: "v1",
      bytes: zipSync({
        ...demo000Files(),
        "manifest.json": new TextEncoder().encode(
          new TextDecoder().decode(demo000Files()["manifest.json"]).replace("DEMO-000", "DEMO-001"),
        ),
      }),
    });
    await expect(
      setCompanyLogo(t.db, rep, "DEMO-001", { name: "a.png", bytes: png() }),
    ).rejects.toThrow(PermissionError);
    await expect(
      setCompanyLogo(t.db, admin, "DEMO-000", { name: "a.png", bytes: png() }),
    ).rejects.toThrow(/made for a company/);
    await expect(
      setCompanyLogo(t.db, admin, "DEMO-001", {
        name: "a.gif",
        bytes: new Uint8Array([0x47, 0x49, 0x46]),
      }),
    ).rejects.toThrow(ContentError);

    const r = await setCompanyLogo(t.db, admin, "DEMO-001", { name: "acme.png", bytes: png() });
    expect(r.logoPath).toMatch(new RegExp(`^logos/company/${acmeId}/[0-9a-f]+\\.png$`));
    const a = (await findAsset(t.db, "DEMO-001"))!;
    const token = signPreview({ a: a.id, u: admin.id });
    expect(ok(await viewerData(t.db, token)).hasLogo).toBe(true);
    expect(await viewerFile(t.db, token, "logo")).toBe(r.logoPath);
    // A standard asset never shows a company's logo.
    const std = (await findAsset(t.db, "DEMO-000"))!;
    expect(ok(await viewerData(t.db, signPreview({ a: std.id, u: admin.id }))).hasLogo).toBe(false);

    const audit = await t.db.select().from(auditLog).where(eq(auditLog.recordId, acmeId));
    expect(audit.map((x) => x.entityType)).toContain("Company");

    await setCompanyLogo(t.db, admin, "DEMO-001", null);
    const [co] = await t.db.select().from(company).where(eq(company.id, acmeId));
    expect(co.logoPath).toBeNull();
    expect(ok(await viewerData(t.db, token)).hasLogo).toBe(false);
  });
});
