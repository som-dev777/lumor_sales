// v2.21.0 exit check (F32 phase 2, D-070): the public player and deck viewer, opened with preview
// links. A person's link greets them by first name; "Continue as a guest"; the form's rules;
// Guided (hotspot, keys) and Autoplay; switching mode mid-demo keeps the step; chapters; the end
// screen's required questions and "Other"; thank-you; a phone held upright (letterbox, Rotate,
// 44 px targets) and sideways (hotspots on target); recording mode; the deck viewer and Download;
// a bad link. No console errors.
import { zipSync } from "fflate";
import { readFileSync } from "node:fs";
import {
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";
import { demo000Files } from "../scripts/content-fixture";

const ADMIN = { email: "somnath@lumor.tech", password: "e2e-admin-password" };
const CODE = "DEMO-921";

test.describe.configure({ mode: "serial" });

let admin: Page;
const shown = (locator: Locator) => locator.filter({ visible: true }).first();
const errors: string[] = [];

/** A logged-out browser (a viewer), collecting console errors. */
async function viewer(browser: Browser, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`${page.url()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
  return page;
}

function packageFor(code: string) {
  const files = demo000Files();
  const manifest = new TextDecoder()
    .decode(files["manifest.json"])
    .replace('"DEMO-000"', `"${code}"`);
  return Buffer.from(zipSync({ ...files, "manifest.json": new TextEncoder().encode(manifest) }));
}

async function upload(page: Page, name: string, buffer: Buffer, mimeType: string) {
  await page.getByRole("button", { name: "Upload new version" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("File", { exact: true }).setInputFiles({ name, mimeType, buffer });
  await dialog.getByLabel("Change note").fill("For the player test");
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(shown(page.getByText(/Version 1 uploaded/))).toBeVisible();
}

/** Preview dialog → a link. */
async function previewLink(
  page: Page,
  opts: { as?: string; target?: string; form?: [string, string, string, string] } = {},
) {
  await shown(page.getByRole("button", { name: "Preview" })).click();
  const dialog = page.getByRole("dialog");
  if (opts.as) await dialog.getByLabel("Preview as").selectOption({ label: opts.as });
  if (opts.target) {
    const which = opts.as === "A person" ? "Which person" : "Which company";
    await expect(dialog.getByLabel(which).locator("option", { hasText: opts.target })).toHaveCount(
      1,
    );
    await dialog.getByLabel(which).selectOption({ label: opts.target });
  }
  if (opts.form) {
    const fs = dialog.getByRole("group", { name: "Form" });
    await fs.getByLabel("Name").selectOption({ label: opts.form[0] });
    await fs.getByLabel("Email").selectOption({ label: opts.form[1] });
    await fs.getByLabel("Company").selectOption({ label: opts.form[2] });
    await fs.getByLabel("Mobile number").selectOption({ label: opts.form[3] });
  }
  await dialog.getByRole("button", { name: "Make preview link" }).click();
  const url = await dialog.getByLabel("Preview link (open it on your phone too)").inputValue();
  expect(url).toMatch(/\/(d|k)\/p\.[\w-]+\.[\w-]+$/);
  await page.keyboard.press("Escape");
  return url;
}

const step = (p: Page) => p.getByTestId("player");

/**
 * The hotspot sits over the button it points at. The screen is scaled to fill the frame (its
 * iframe's box = the frame's box), and the hotspot's centre = the button's canvas position × the
 * scale. (Playwright measures inside an iframe without its CSS scale, so it's checked this way.)
 */
async function expectOnTarget(
  p: Page,
  screen: string,
  canvas: { x: number; y: number; w: number; h: number },
) {
  let hot = { x: 0, y: 0, width: 0, height: 0 };
  // Retried briefly: after the window changes size the player measures again.
  await expect(async () => {
    const frame = (await p.getByTestId("frame").boundingBox())!;
    const shot = (await p.locator(`iframe[data-screen="${screen}"]`).boundingBox())!;
    expect(Math.abs(shot.width - frame.width)).toBeLessThan(1.5);
    expect(Math.abs(shot.height - frame.height)).toBeLessThan(1.5);
    expect(Math.abs(shot.x - frame.x)).toBeLessThan(1.5);
    const s = frame.width / 1440;
    hot = (await p.getByTestId("hotspot").boundingBox())!;
    expect(
      Math.abs(hot.x + hot.width / 2 - (frame.x + (canvas.x + canvas.w / 2) * s)),
    ).toBeLessThan(1.5);
    expect(
      Math.abs(hot.y + hot.height / 2 - (frame.y + (canvas.y + canvas.h / 2) * s)),
    ).toBeLessThan(1.5);
  }).toPass({ timeout: 3000 });
  return { hot };
}

/** DEMO-000's first screen: the "Start with AI" button (and the first step's hotspot). */
const CTA = { x: 1180, y: 36, w: 220, h: 52 };

let personUrl = "";
let anyoneUrl = "";
let deckUrl = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  admin = await context.newPage();
  await admin.goto("/login");
  await shown(admin.getByLabel("Email")).fill(ADMIN.email);
  await shown(admin.getByLabel("Password")).fill(ADMIN.password);
  await admin.getByRole("button", { name: "Log in" }).click();
  await expect(admin).toHaveURL("/");
});

test("an Admin makes preview links: as a person, as anyone without a form, and a deck as a company", async () => {
  await admin.goto("/people");
  await shown(admin.getByRole("button", { name: "Add person" })).click();
  const add = admin.getByRole("dialog");
  await add.getByLabel("Full name").fill("Priya Preview");
  await add.getByLabel("LinkedIn profile link").fill("linkedin.com/in/priya-preview-v221");
  await add.getByLabel("Company").selectOption({ label: "+ Add a new company" });
  await add.getByLabel("New company name").fill("Preview Co");
  await add.getByRole("button", { name: "Add person" }).click();
  await expect(admin).toHaveURL(/\/people\/[0-9a-f-]{36}$/);

  await admin.goto("/library");
  await admin.getByRole("button", { name: "New asset" }).click();
  let dialog = admin.getByRole("dialog");
  await dialog.getByLabel("ID (optional)").fill(CODE);
  await dialog.getByLabel("Title").fill("Player test demo");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(new RegExp(`/library/${CODE}$`));
  await upload(admin, `${CODE}_v1.zip`, packageFor(CODE), "application/zip");

  personUrl = await previewLink(admin, { as: "A person", target: "Priya Preview · Preview Co" });
  anyoneUrl = await previewLink(admin, {
    as: "Anyone (no name)",
    form: ["Off", "Off", "Off", "Off"],
  });

  await admin.goto("/library?tab=decks");
  await admin.getByRole("button", { name: "New asset" }).click();
  dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Type").selectOption("deck");
  await dialog.getByLabel("Title").fill("Viewer test deck");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/library\/DECK-\d+$/);
  await upload(
    admin,
    "sample-deck.pdf",
    readFileSync("public/content-fixtures/sample-deck.pdf"),
    "application/pdf",
  );
  deckUrl = await previewLink(admin, { as: "A company", target: "Preview Co" });
});

test("exit check: a person's demo from welcome to thank-you on a computer", async ({ browser }) => {
  const p = await viewer(browser);
  await p.goto(personUrl);
  await expect(p).toHaveURL(personUrl); // public: no login
  await expect(p.getByText("Internal preview, not tracked")).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "Hi Priya, thanks for making time to explore Lumor." }),
  ).toBeVisible();
  await expect(p.getByText(/^In about 2 minutes, see how your team goes/)).toBeVisible();
  await expect(p.getByLabel("Name")).toHaveValue("Priya");
  await expect(p.getByLabel("Email")).toHaveValue("");
  await expect(p.getByText("We'll use this to follow up about Lumor.")).toBeVisible();
  await expect(p.getByRole("radio", { name: /Guided/ })).toBeChecked();

  await p.getByRole("button", { name: "Not Priya? Continue as a guest" }).click();
  await expect(p.getByRole("heading", { name: "Welcome to Lumor." })).toBeVisible();
  await expect(
    p.getByText("Take a 2-minute walkthrough of the research platform customized to your team."),
  ).toBeVisible();
  await expect(p.getByLabel("Name")).toHaveValue("");

  await p.getByRole("button", { name: "Start the walkthrough" }).click();
  await expect(p.getByText("Please enter your name.")).toBeVisible();
  await expect(p.getByText("Please enter your email.")).toBeVisible();
  await p.getByLabel("Name").fill("Pat Viewer");
  await p.getByLabel("Email").fill("not-an-email");
  await p.getByRole("button", { name: "Start the walkthrough" }).click();
  await expect(p.getByText("Please enter a valid email address.")).toBeVisible();
  await p.getByLabel("Email").fill("pat@example.com");
  await p.getByRole("button", { name: "Start the walkthrough" }).click();

  // Guided.
  await expect(step(p)).toHaveAttribute("data-step", "1");
  await expect(p.getByText("Step 1 of 5")).toBeVisible();
  await expect(p.getByTestId("callout")).toContainText("Start with AI");
  await expectOnTarget(p, "s01", CTA);
  await p.screenshot({ path: "test-results/v221-desktop-step1.png" });
  await p.getByTestId("hotspot").click();
  await expect(step(p)).toHaveAttribute("data-step", "2");
  await p.keyboard.press("ArrowRight");
  await expect(step(p)).toHaveAttribute("data-step", "3");
  await expect(p.getByTestId("hotspot")).toHaveCount(0);
  await p.keyboard.press("ArrowLeft");
  await expect(step(p)).toHaveAttribute("data-step", "2");

  // Autoplay from the same step, then back to Guided on the step it reached.
  await p.getByRole("button", { name: "Switch to Autoplay" }).click();
  await expect(step(p)).toHaveAttribute("data-mode", "autoplay");
  await expect(step(p)).toHaveAttribute("data-step", "2");
  await expect(step(p)).toHaveAttribute("data-step", "3", { timeout: 9000 });
  await p.getByRole("button", { name: "Switch to Guided" }).click();
  await expect(step(p)).toHaveAttribute("data-mode", "guided");
  await expect(step(p)).toHaveAttribute("data-step", "3");

  // Chapters, then Finish.
  await p.getByLabel("Chapters").selectOption({ label: "See the findings" });
  await expect(step(p)).toHaveAttribute("data-step", "4");
  await p.getByRole("button", { name: "Next", exact: true }).last().click();
  await expect(step(p)).toHaveAttribute("data-step", "5");
  await p.getByRole("button", { name: "Finish" }).last().click();

  // End screen.
  await expect(p.getByRole("heading", { name: "Thanks for exploring Lumor." })).toBeVisible();
  await p.getByRole("button", { name: "Submit" }).click();
  await expect(p.getByText("Please choose a rating.")).toBeVisible();
  await expect(p.getByText("Please choose your main survey tool.")).toBeVisible();
  await expect(p.getByText("Please choose at least one.")).toBeVisible();
  await p.getByRole("radio", { name: "4 stars" }).check();
  const q2 = p.getByRole("group", { name: /main survey tool/ });
  // Question 4 is free text, optional (v2.22.2): no checkboxes.
  const q4 = p.getByRole("textbox", { name: /other tools or processes/ });
  await expect(q4).toBeVisible();
  await expect(p.getByRole("checkbox", { name: "Excel / Google Sheets" })).toHaveCount(0);
  await q2.getByRole("radio", { name: "Typeform" }).check();
  await expect(p.getByLabel("Which tool?")).toHaveCount(0);
  await q2.getByRole("radio", { name: "Other" }).check();
  await q4.fill("Excel for analysis");
  await p.screenshot({ path: "test-results/v2222-q4.png", fullPage: true });
  await p
    .getByRole("group", { name: /help your team most/ })
    .getByRole("checkbox", { name: "Quotas" })
    .check();
  await p.getByRole("button", { name: "Submit" }).click();
  await expect(p.getByText("Please tell us which tool.")).toBeVisible();
  await p.getByLabel("Which tool?").fill("Alchemer");
  await p.getByRole("radio", { name: "Book a call" }).check();
  await p.getByRole("button", { name: "Submit" }).click();

  await expect(p.getByRole("heading", { name: "Thank you, Pat." })).toBeVisible();
  await expect(
    p.getByRole("link", { name: "Book a call" }).or(p.getByText("We'll reach out shortly.")),
  ).toBeVisible();
  await p.getByRole("button", { name: "Watch again" }).click();
  await expect(step(p)).toHaveAttribute("data-step", "1");
  await p.context().close();
});

test("exit check: on a phone, upright (letterbox, Rotate, 44 px) and sideways (on target)", async ({
  browser,
}) => {
  const p = await viewer(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await p.goto(anyoneUrl);
  await expect(p.getByRole("heading", { name: "Welcome to Lumor." })).toBeVisible();
  await expect(p.getByLabel("Name")).toHaveCount(0);
  await expect(p.getByText("We'll use this to follow up about Lumor.")).toHaveCount(0);
  await p.getByRole("button", { name: "Start the walkthrough" }).tap();

  await expect(step(p)).toHaveAttribute("data-step", "1");
  await p.frameLocator('iframe[data-screen="s01"]').locator(".cta").waitFor();
  await p.screenshot({ path: "test-results/v221-phone-upright.png" });
  const frame = await p.getByTestId("frame").boundingBox();
  expect(frame!.width).toBeGreaterThan(385);
  expect(Math.abs(frame!.height - (frame!.width * 9) / 16)).toBeLessThan(2);
  // The callout sits under the frame on a small screen; the hotspot is at least 44×44.
  const callout = await p.getByTestId("callout").boundingBox();
  expect(callout!.y).toBeGreaterThanOrEqual(frame!.y + frame!.height - 1);
  const { hot } = await expectOnTarget(p, "s01", CTA);
  expect(hot.height).toBeGreaterThanOrEqual(43.9);
  expect(hot.width).toBeGreaterThanOrEqual(43.9);

  await p.getByRole("button", { name: "Rotate" }).tap();
  const sideways = p.getByRole("dialog", { name: "Turn your phone sideways for the best view" });
  if (await sideways.isVisible()) await sideways.getByRole("button", { name: "Close" }).tap();

  await p.setViewportSize({ width: 844, height: 390 });
  await expect(step(p)).toHaveAttribute("data-step", "1");
  // Sideways: no top bar over the frame; the controls float over its bottom.
  await expect(p.getByLabel("Chapters")).toHaveCount(0);
  await expect(p.getByText("Step 1 of 5")).toBeVisible();
  await expectOnTarget(p, "s01", CTA);
  await p.screenshot({ path: "test-results/v221-phone-sideways.png" });
  await p.getByTestId("hotspot").tap();
  await expect(step(p)).toHaveAttribute("data-step", "2");
  await p.context().close();
});

test("exit check: recording mode plays the frame alone", async ({ browser }) => {
  const p = await viewer(browser, { viewport: { width: 1440, height: 810 } });
  await p.goto(`${personUrl}?record=1`);
  await expect(step(p)).toHaveAttribute("data-mode", "autoplay");
  await expect(p.getByText("Internal preview, not tracked")).toHaveCount(0);
  await expect(p.getByRole("navigation", { name: "Player controls" })).toHaveCount(0);
  await expect(p.getByRole("heading", { name: /Hi Priya/ })).toHaveCount(0);
  await expect(step(p)).toHaveAttribute("data-step", "2", { timeout: 9000 });
  await p.context().close();
});

test("exit check: the deck viewer, as a company, with Download", async ({ browser }) => {
  const p = await viewer(browser);
  await p.goto(deckUrl);
  await expect(p.getByRole("heading", { name: "Welcome, Preview Co team." })).toBeVisible();
  await expect(p.getByText("Here's the deck we put together for you.")).toBeVisible();
  await expect(p.getByLabel("Company")).toHaveValue("Preview Co");
  await p.getByLabel("Name").fill("Pat Viewer");
  await p.getByLabel("Email").fill("pat@example.com");
  await p.getByRole("button", { name: "View the deck" }).click();
  await expect(p.getByText("Page 1 of 2")).toBeVisible({ timeout: 15000 });
  await p.getByRole("button", { name: "Next page" }).click();
  await expect(p.getByText("Page 2 of 2")).toBeVisible();
  await p.keyboard.press("ArrowLeft");
  await expect(p.getByText("Page 1 of 2")).toBeVisible();
  const href = await p.getByRole("link", { name: "Download" }).getAttribute("href");
  expect(href).toMatch(/\/f\/deck\.pdf\?download=1$/);
  const res = await p.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toContain("attachment");
  expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");
  // A deck link opened as /d/ moves to /k/.
  await p.goto(deckUrl.replace("/k/", "/d/"));
  await expect(p).toHaveURL(/\/k\/p\./);
  await p.context().close();
});

test("exit check: a bad link says it's no longer active; files stay with their link", async ({
  browser,
}) => {
  const p = await viewer(browser);
  await p.goto("/d/p.not-a.real-link");
  await expect(
    p.getByText("This link is no longer active. Reach out to the Lumor team for a fresh one."),
  ).toBeVisible();
  await expect(p.getByRole("link", { name: "Visit lumor.tech" })).toBeVisible();
  const token = new URL(personUrl).pathname.split("/")[2];
  expect((await p.request.get(`/d/${token}/f/package/screens/s01.html`)).status()).toBe(200);
  const html = await p.request.get(`/d/${token}/f/package/screens/s01.html`);
  expect(html.headers()["content-security-policy"]).toContain("sandbox allow-scripts");
  expect((await p.request.get(`/d/${token}/f/package/screens/nope.html`)).status()).toBe(404);
  expect((await p.request.get(`/d/p.not-a.real-link/f/deck.pdf`)).status()).toBe(404);
  await p.context().close();
  expect(errors.filter((e) => !e.includes("/d/p.not-a.real-link"))).toEqual([]);
});

test.afterAll(closeWindows);
