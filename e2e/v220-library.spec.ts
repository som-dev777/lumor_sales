// v2.20.0 exit check (F32 Phase 1, D-069): the Content Library. An Admin opens Content Library,
// creates DEMO-000 and uploads the test package (version 1, Ready, 5 steps); the broken package
// shows its error list; a deck takes the sample PDF; the counts are right. A User sees the
// library and the asset but no Admin buttons.
import { readFileSync } from "node:fs";
import { type Browser, type Locator, type Page } from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";

const ADMIN = { email: "somnath@lumor.tech", password: "e2e-admin-password" };
const REP = { name: "Lena Library", email: "lena@lumor.tech", password: "rep-password-220" };

test.describe.configure({ mode: "serial" });

let admin: Page;
let rep: Page;

const shown = (locator: Locator) => locator.filter({ visible: true }).first();
/** The asset page's header card (earlier pages stay in the page, hidden). */
const header = (page: Page, code: string) =>
  page.getByRole("region", { name: new RegExp(`^${code} `) });
const file = (name: string) => ({
  name,
  mimeType: name.endsWith(".pdf") ? "application/pdf" : "application/zip",
  buffer: readFileSync(`public/content-fixtures/${name}`),
});

async function newPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  return context.newPage();
}

test.beforeAll(async ({ browser }) => {
  admin = await newPage(browser);
  await admin.goto("/login");
  await shown(admin.getByLabel("Email")).fill(ADMIN.email);
  await shown(admin.getByLabel("Password")).fill(ADMIN.password);
  await admin.getByRole("button", { name: "Log in" }).click();
  await expect(admin).toHaveURL("/");

  rep = await newPage(browser);
  await rep.goto("/signup");
  await shown(rep.getByLabel("Full name")).fill(REP.name);
  await shown(rep.getByLabel("Work email")).fill(REP.email);
  await shown(rep.getByLabel("Password", { exact: true })).fill(REP.password);
  await shown(rep.getByLabel("Confirm password")).fill(REP.password);
  await rep.getByRole("button", { name: "Create account" }).click();
  await expect(rep).toHaveURL("/");
});

async function upload(page: Page, name: string, note: string) {
  await page.getByRole("button", { name: "Upload new version" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("File", { exact: true }).setInputFiles(file(name));
  if (note) await dialog.getByLabel("Change note").fill(note);
  await dialog.getByRole("button", { name: "Upload" }).click();
  return dialog;
}

test("an Admin creates DEMO-000 and uploads the test package", async () => {
  await shown(admin.getByRole("link", { name: "Content Library" })).click();
  await expect(admin).toHaveURL(/\/library$/);
  await expect(admin.getByRole("heading", { name: "Content Library" })).toBeVisible();
  await expect(admin.getByText("Nothing here yet")).toBeVisible();

  await admin.getByRole("button", { name: "New asset" }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByLabel("Type")).toHaveValue("demo");
  await dialog.getByLabel("ID (optional)").fill("DEMO-000");
  await dialog.getByLabel("Title").fill("Test demo");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/library\/DEMO-000$/);
  await expect(admin.getByRole("heading", { name: "Test demo" })).toBeVisible();
  await expect(header(admin, "DEMO-000").getByText("Draft", { exact: true })).toBeVisible();

  // The broken package: refused, with every problem listed; nothing saved.
  const broken = await upload(admin, "DEMO-000_broken.zip", "Broken on purpose");
  await expect(broken.getByText("The file was refused: 4 problems.")).toBeVisible();
  const problems = broken.getByRole("list", { name: "Problems" }).getByRole("listitem");
  await expect(problems).toHaveCount(4);
  await expect(problems.first()).toContainText("asset_id is DEMO-999");
  await broken.getByRole("button", { name: "Cancel" }).click();

  // The valid package: version 1, Ready, 5 steps in 2 chapters.
  await upload(admin, "DEMO-000_v1.zip", "First version");
  await expect(admin.getByText("Version 1 uploaded and marked Ready.").last()).toBeVisible();
  await expect(header(admin, "DEMO-000").getByText("Ready", { exact: true })).toBeVisible();
  await expect(admin.getByText("Chapters and steps (version 1, 5 steps)")).toBeVisible();
  await expect(admin.getByText("Build a survey with AI")).toBeVisible();
  await expect(admin.getByRole("img", { name: "DEMO-000 thumbnail" })).toBeVisible();

  await admin.getByRole("link", { name: /^Versions/ }).click();
  const row = admin.getByRole("table", { name: "Versions" }).getByRole("row").nth(1);
  await expect(row).toContainText("v1 (current)");
  await expect(row).toContainText("First version");
});

test("a deck takes the sample PDF; the next demo gets DEMO-001; the counts are right", async () => {
  await admin.goto("/library?tab=decks");
  await admin.getByRole("button", { name: "New asset" }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByLabel("Type")).toHaveValue("deck");
  await dialog.getByLabel("Title").fill("Sample deck");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/library\/DECK-001$/);
  await upload(admin, "sample-deck.pdf", "First version");
  await expect(admin.getByText("Version 1 uploaded and marked Ready.").last()).toBeVisible();
  await expect(admin.getByText("PDF, 2 pages.")).toBeVisible();

  await admin.goto("/library?tab=demos");
  await admin.getByRole("button", { name: "New asset" }).click();
  await admin.getByRole("dialog").getByLabel("Title").fill("Second demo");
  await admin.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/library\/DEMO-001$/);

  await admin.goto("/library?tab=demos");
  const counts = admin.getByRole("region", { name: "Library counts" });
  await expect(counts).toContainText("2Demos (2 standard · 0 client)");
  await expect(counts).toContainText("1Decks (1 standard · 0 client)");
  await expect(counts).toContainText("0Tutorials");
  const list = admin.getByRole("list", { name: "Assets" }).getByRole("listitem");
  await expect(list).toHaveCount(2);
  await expect(list.first()).toContainText("DEMO-000");
  await expect(list.first()).toContainText("v1 · 5 steps");
});

test("a User sees the library and the asset, without the Admin buttons", async () => {
  await rep.goto("/library");
  await expect(rep.getByRole("list", { name: "Assets" }).getByRole("listitem")).toHaveCount(2);
  await expect(rep.getByRole("button", { name: "New asset" })).toHaveCount(0);
  await rep.getByRole("link", { name: /DEMO-000 Test demo/ }).click();
  await expect(rep.getByRole("heading", { name: "Test demo" })).toBeVisible();
  for (const name of ["Upload new version", "Edit details", "Retire"]) {
    await expect(rep.getByRole("button", { name })).toHaveCount(0);
  }
  // The thumbnail is served to signed-in users.
  await expect(rep.getByRole("img", { name: "DEMO-000 thumbnail" })).toBeVisible();
  await rep.goto("/settings/content");
  await expect(
    shown(rep.getByRole("region", { name: "Content settings" })).getByText(
      "SurveyMonkey, Typeform, Google Forms, Qualtrics",
    ),
  ).toBeVisible();
  await expect(rep.getByRole("button", { name: "Save settings" })).toHaveCount(0);
});

test("an Admin retires DEMO-001: it leaves the list and the counts", async () => {
  await admin.goto("/library/DEMO-001");
  await admin.getByRole("button", { name: "Retire" }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Retire" }).click();
  await expect(header(admin, "DEMO-001").getByText("Retired", { exact: true })).toBeVisible();
  await admin.goto("/library?tab=demos");
  await expect(admin.getByRole("region", { name: "Library counts" })).toContainText(
    "1Demos (1 standard · 0 client)",
  );
  await expect(admin.getByRole("list", { name: "Assets" }).getByRole("listitem")).toHaveCount(1);
});

test.afterAll(closeWindows);
