// v2.22.0 exit check (F32 phase 3, D-072, PRD §13 Phase 3 QC): a rep shares a demo from a
// person's page and copies the link; a signed-out browser opens it → counted; the rep's own
// signed-in visit and the link's Preview → not counted; a second browser → two viewers; a link
// previewer (LinkedInBot) → not counted; a person's email → no lead; an unknown email → a Demo
// lead; a name-only match → a possible duplicate, never merged; Promote makes the person.
import { zipSync } from "fflate";
import { type Browser, type Locator, type Page } from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";
import { demo000Files } from "../scripts/content-fixture";
import { DEFAULT_ADMIN_EMAILS } from "../src/lib/auth-rules";

// The first default Admin, seeded by the test server with the test password.
const ADMIN = { email: DEFAULT_ADMIN_EMAILS[0], password: "e2e-admin-password" };
const CODE = "DEMO-922";
const TITLE = "Share test demo";
// A real browser's user agent: the headless test browser calls itself HeadlessChrome, which the
// tracker treats as a robot (as it should).
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

test.describe.configure({ mode: "serial" });

let admin: Page;
let personPage = "";
let link = "";
let previewLink = "";
const shown = (locator: Locator) => locator.filter({ visible: true }).first();

function packageFor(code: string) {
  const files = demo000Files();
  const manifest = new TextDecoder()
    .decode(files["manifest.json"])
    .replace('"DEMO-000"', `"${code}"`);
  return Buffer.from(zipSync({ ...files, "manifest.json": new TextEncoder().encode(manifest) }));
}

/** A signed-out browser. */
async function visitor(browser: Browser, userAgent = CHROME) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent });
  return context.newPage();
}

/** Opens the link and stays on the welcome screen long enough to count as an open (2 s). */
async function open(p: Page, url: string) {
  await p.goto(url);
  await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
  await p.waitForTimeout(3000);
}

/** The link's row on the asset's Share links tab: opens and viewers, retried until they show. */
async function expectCounts(opens: number, viewers: number) {
  await expect(async () => {
    await admin.goto(`/library/${CODE}?tab=links`);
    const row = shown(admin.getByRole("table", { name: "Share links" }))
      .getByRole("row")
      .filter({ hasText: "Sana Share" });
    await expect(row.getByRole("cell").nth(2)).toHaveText(String(opens), { timeout: 1000 });
    await expect(row.getByRole("cell").nth(3)).toHaveText(String(viewers), { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

/** Fills the welcome form and starts the demo. */
async function fillAndStart(p: Page, name: string, email: string) {
  await p.getByLabel("Name").fill(name);
  await p.getByLabel("Email").fill(email);
  await p.getByRole("button", { name: /Start/ }).click();
  await expect(p.getByTestId("player")).toBeVisible();
  // The form entry is sent at once; give it a moment before the page closes.
  await p.waitForTimeout(1000);
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent: CHROME,
  });
  admin = await context.newPage();
  await admin.goto("/login");
  await shown(admin.getByLabel("Email")).fill(ADMIN.email);
  await shown(admin.getByLabel("Password")).fill(ADMIN.password);
  await admin.getByRole("button", { name: "Log in" }).click();
  await expect(admin).toHaveURL("/");
});

test("setup: a person and a Ready demo", async () => {
  await admin.goto("/people");
  await shown(admin.getByRole("button", { name: "Add person" })).click();
  const add = admin.getByRole("dialog");
  await add.getByLabel("Full name").fill("Sana Share");
  await add.getByLabel("LinkedIn profile link").fill("linkedin.com/in/sana-share-v222");
  await add.getByLabel("Email (optional)").fill("sana@shareco.in");
  await add.getByLabel("Company").selectOption({ label: "+ Add a new company" });
  await add.getByLabel("New company name").fill("Share Co");
  await add.getByRole("button", { name: "Add person" }).click();
  await expect(admin).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
  personPage = new URL(admin.url()).pathname;

  await admin.goto("/library");
  await admin.getByRole("button", { name: "New asset" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("ID (optional)").fill(CODE);
  await dialog.getByLabel("Title").fill(TITLE);
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(new RegExp(`/library/${CODE}$`));
  await admin.getByRole("button", { name: "Upload new version" }).click();
  const up = admin.getByRole("dialog");
  await up.getByLabel("File", { exact: true }).setInputFiles({
    name: `${CODE}_v1.zip`,
    mimeType: "application/zip",
    buffer: packageFor(CODE),
  });
  await up.getByLabel("Change note").fill("For the share test");
  await up.getByRole("button", { name: "Upload" }).click();
  await expect(shown(admin.getByText(/Version 1 uploaded/))).toBeVisible();
});

test("exit check: a rep shares the demo from the person's page and copies the link", async () => {
  await admin.goto(personPage);
  await shown(admin.getByRole("button", { name: "Share", exact: true })).click();
  const panel = admin.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Share content with Sana Share" })).toBeVisible();
  await panel.getByRole("button", { name: /^Demos/ }).click();
  await panel.getByRole("checkbox", { name: new RegExp(`${CODE} ${TITLE}`) }).check();
  await expect(
    panel.getByRole("checkbox", { name: "Mark current plan step as done" }),
  ).not.toBeChecked();
  await admin.screenshot({ path: "test-results/v222-share-panel.png" });
  await panel.getByRole("button", { name: "Create links" }).click();

  const field = panel.getByLabel(`${CODE} ${TITLE} · for Sana Share`);
  await expect(field).toBeVisible();
  link = await field.inputValue();
  expect(link).toMatch(/\/d\/[A-Za-z0-9]{10}$/);
  previewLink = (await panel.getByRole("link", { name: "Preview" }).getAttribute("href")) ?? "";
  expect(previewLink).toContain("?pv=");
  await expect(panel.getByRole("button", { name: "Add to draft" })).toBeVisible();
  await admin.screenshot({ path: "test-results/v222-links.png" });
  await panel.getByRole("button", { name: "Done" }).click();

  // The person's history shows what was sent.
  await admin.goto(personPage);
  // The timeline entry and (phase 4) the Content shared card.
  await expect(shown(admin.getByText("Content shared"))).toBeVisible();
  await expect(admin.getByRole("region", { name: "Content shared" })).toContainText(CODE);
  await expectCounts(0, 0);
});

test("exit check: a signed-out browser opening the link is counted", async ({ browser }) => {
  const p = await visitor(browser);
  await open(p, link);
  await expect(p.getByText("Internal preview, not tracked")).toHaveCount(0);
  await expect(p.getByRole("heading", { level: 1 })).toContainText("Sana");
  // Their own email: they're the person, so no Demo lead.
  await fillAndStart(p, "Sana Share", "sana@shareco.in");
  await p.context().close();
  await expectCounts(1, 1);
});

test("exit check: the rep's own visit and the Preview are not counted", async ({ browser }) => {
  // Signed in to Sales Hub.
  await open(admin, link);
  await expect(admin.getByText("Internal preview, not tracked")).toBeVisible();
  // The link's Preview, in a signed-out browser (like a phone).
  const p = await visitor(browser);
  await open(p, previewLink);
  await expect(p.getByText("Internal preview, not tracked")).toBeVisible();
  await p.context().close();
  await expectCounts(1, 1);
});

test("exit check: a link previewer (LinkedInBot) is not counted", async ({ browser }) => {
  const p = await visitor(
    browser,
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; +http://www.linkedin.com)",
  );
  await open(p, link);
  await p.context().close();
  await expectCounts(1, 1);
});

/** The page's raw HTML as a link previewer gets it (no JavaScript, signed out). */
async function htmlOf(url: string, userAgent: string) {
  const res = await fetch(new URL(url, "http://localhost:3100"), {
    headers: { "user-agent": userAgent },
  });
  return res.text();
}

const LINKEDIN = "LinkedInBot/1.0 (compatible; Mozilla/5.0; +http://www.linkedin.com)";
const WHATSAPP = "WhatsApp/2.23.20.0";

test("v2.22.1: the viewer page's own preview card, never the app's (D-073)", async () => {
  for (const ua of [LINKEDIN, WHATSAPP, CHROME]) {
    const html = await htmlOf(link, ua);
    expect(html.toLowerCase()).not.toContain("sales hub");
    expect(html.toLowerCase()).not.toContain("prospecting");
    expect(html).toContain(`<title>${TITLE} · Lumor</title>`);
    expect(html).toContain(`<meta property="og:title" content="${TITLE} · Lumor"/>`);
    expect(html).toContain(
      '<meta property="og:description" content="A short walkthrough of Lumor, the AI-native research platform."/>',
    );
    expect(html).toContain('<meta property="og:site_name" content="Lumor"/>');
    expect(html).toMatch(
      /<meta property="og:image" content="http[^"]+\/d\/[A-Za-z0-9]{10}\/f\/thumbnail"\/>/,
    );
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
  }
});

test("exit check: a second browser is a second viewer; an unknown email becomes a Demo lead", async ({
  browser,
}) => {
  const p = await visitor(browser);
  await open(p, link);
  await p.getByRole("button", { name: /Not Sana\? Continue as a guest/ }).click();
  await fillAndStart(p, "Meera Shah", "meera@newco.in");
  await p.context().close();
  await expectCounts(2, 2);

  // Same name as a person, another email: a possible duplicate, never merged.
  const q = await visitor(browser);
  await open(q, link);
  await q.getByRole("button", { name: /Not Sana\? Continue as a guest/ }).click();
  await fillAndStart(q, "Sana Share", "sana.personal@gmail.com");
  await q.context().close();

  await admin.goto("/library/leads");
  const table = shown(admin.getByRole("table", { name: "Demo leads" }));
  const meera = table.getByRole("row").filter({ hasText: "meera@newco.in" });
  await expect(meera).toContainText(CODE);
  const dupe = table.getByRole("row").filter({ hasText: "sana.personal@gmail.com" });
  await expect(dupe).toContainText("Possible duplicate: Sana Share");
  await expect(table.getByRole("row").filter({ hasText: "sana@shareco.in" })).toHaveCount(0);
  await admin.screenshot({ path: "test-results/v222-leads.png", fullPage: true });
});

test("v2.22.2: the mobile number: country from the browser, searchable list, checked, shown on the lead", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: CHROME,
    locale: "en-GB",
  });
  const p = await context.newPage();
  await open(p, link);
  await p.getByRole("button", { name: /Not Sana\? Continue as a guest/ }).click();
  // The browser says en-GB → United Kingdom first.
  const country = p.getByRole("button", { name: /^Country:/ });
  await expect(country).toHaveAccessibleName("Country: United Kingdom +44");
  await country.click();
  await p.getByRole("combobox", { name: "Search countries" }).fill("indi");
  await p.screenshot({ path: "test-results/v2222-country.png" });
  await p.getByRole("option", { name: /^India/ }).click();
  await expect(country).toHaveAccessibleName("Country: India +91");

  await p.getByLabel("Name").fill("Mona Mobile");
  await p.getByLabel("Email").fill("mona@newco.in");
  const company = p.getByLabel("Company");
  if (await company.count()) await company.fill("NewCo");
  const mobile = p.getByRole("textbox", { name: /Mobile number/ });
  await mobile.fill("12345");
  await p.getByRole("button", { name: /Start/ }).click();
  await expect(p.getByText("Please enter a valid mobile number for India.")).toBeVisible();
  await p.screenshot({ path: "test-results/v2222-mobile.png" });
  await mobile.fill("98765 43210");
  await p.getByRole("button", { name: /Start/ }).click();
  await expect(p.getByTestId("player")).toBeVisible();
  await p.waitForTimeout(1000);
  await context.close();

  await expect(async () => {
    await admin.goto("/library/leads");
    await expect(
      admin.getByRole("row").filter({ hasText: "mona@newco.in" }).getByText("+91 98765 43210"),
    ).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});

test("exit check: Promote makes the Demo lead a person", async () => {
  await admin.goto("/library/leads");
  const row = shown(admin.getByRole("table", { name: "Demo leads" }))
    .getByRole("row")
    .filter({ hasText: "meera@newco.in" });
  await row.getByRole("button", { name: "Promote" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Company").fill("NewCo Research");
  await dialog.getByRole("button", { name: "Add to People" }).click();
  await expect(admin).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
  await expect(shown(admin.getByRole("heading", { name: "Meera Shah" }))).toBeVisible();

  await admin.goto("/library/leads?status=promoted");
  await expect(
    shown(admin.getByRole("table", { name: "Demo leads" }))
      .getByRole("row")
      .filter({ hasText: "meera@newco.in" }),
  ).toContainText("Promoted: Meera Shah");
});

test("exit check: a switched-off link says so", async ({ browser }) => {
  await admin.goto(`/library/${CODE}?tab=links`);
  const row = shown(admin.getByRole("table", { name: "Share links" }))
    .getByRole("row")
    .filter({ hasText: "Sana Share" });
  await row.getByRole("button", { name: /Switch off the link/ }).click();
  await admin
    .getByRole("alertdialog")
    .or(admin.getByRole("dialog"))
    .getByRole("button", { name: "Switch off" })
    .click();
  await expect(row).toContainText("Switched off");
  const p = await visitor(browser);
  await p.goto(link);
  await expect(p.getByText(/no longer active/i)).toBeVisible();
  await p.context().close();
  // Its card says only "Lumor": no asset details, never the app.
  const html = await htmlOf(link, LINKEDIN);
  expect(html).toContain("<title>Lumor</title>");
  expect(html).not.toContain(TITLE);
  expect(html.toLowerCase()).not.toContain("sales hub");
  expect(html.toLowerCase()).not.toContain("prospecting");
});

test.afterAll(closeWindows);
