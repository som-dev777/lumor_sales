// v2.23.0 exit check (F32 phase 4, D-075, PRD §13 Phase 4 QC): after four signed-out viewers use a
// shared demo, the Shares tab names who viewed with the rating; Analytics' funnel matches the
// events sent; Responses show the mobile; the person's Content shared card has the numbers;
// My tasks shows "chose Book a call" under Content follow-ups and Done clears it without changing
// the person's plan or follow-up; Edit expiry sets a last day; the Library list has the numbers.
import { randomUUID } from "node:crypto";
import { zipSync } from "fflate";
import { type Locator, type Page } from "@playwright/test";
import { closeWindows, expect, test } from "./fixtures";
import { demo000Files } from "../scripts/content-fixture";
import { DEFAULT_ADMIN_EMAILS } from "../src/lib/auth-rules";

const ADMIN = { email: DEFAULT_ADMIN_EMAILS[0], password: "e2e-admin-password" };
const CODE = "DEMO-923";
const TITLE = "Insights test demo";
const PERSON = "Tara Insight";
const MOBILE = "+919812345678";
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

test.describe.configure({ mode: "serial" });

let admin: Page;
let personPage = "";
let token = "";
const shown = (locator: Locator) => locator.filter({ visible: true }).first();

function packageFor(code: string) {
  const files = demo000Files();
  const manifest = new TextDecoder()
    .decode(files["manifest.json"])
    .replace('"DEMO-000"', `"${code}"`);
  return Buffer.from(zipSync({ ...files, "manifest.json": new TextEncoder().encode(manifest) }));
}

let address = 0;
/** One signed-out viewer's events, straight to the tracking endpoint (as the page sends them). */
async function send(events: { type: string; data?: Record<string, unknown> }[]) {
  const res = await fetch("http://localhost:3100/api/content/events", {
    method: "POST",
    headers: {
      "content-type": "text/plain",
      "user-agent": CHROME,
      "x-forwarded-for": `10.23.0.${++address}`,
    },
    body: JSON.stringify({ token, viewer: randomUUID(), events }),
  });
  expect(res.status).toBe(204);
}
const steps = (upTo: number) =>
  Array.from({ length: upTo }, (_, index) => ({ type: "step_view", data: { index } }));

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
test.afterAll(closeWindows);

test("setup: a person, a Ready demo and a link shared with them", async () => {
  await admin.goto("/people");
  await shown(admin.getByRole("button", { name: "Add person" })).click();
  const add = admin.getByRole("dialog");
  await add.getByLabel("Full name").fill(PERSON);
  await add.getByLabel("LinkedIn profile link").fill("linkedin.com/in/tara-insight-v223");
  await add.getByLabel("Email (optional)").fill("tara@insightco.in");
  await add.getByLabel("Company").selectOption({ label: "+ Add a new company" });
  await add.getByLabel("New company name").fill("Insight Co");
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
  await up.getByLabel("Change note").fill("For the insights test");
  await up.getByRole("button", { name: "Upload" }).click();
  await expect(shown(admin.getByText(/Version 1 uploaded/))).toBeVisible();

  await admin.goto(personPage);
  await shown(admin.getByRole("button", { name: "Share", exact: true })).click();
  const panel = admin.getByRole("dialog");
  await panel.getByRole("button", { name: /^Demos/ }).click();
  await panel.getByRole("checkbox", { name: new RegExp(`${CODE} ${TITLE}`) }).check();
  await panel.getByRole("button", { name: "Create links" }).click();
  const field = panel.getByLabel(`${CODE} ${TITLE} · for ${PERSON}`);
  await expect(field).toBeVisible();
  token = (await field.inputValue()).split("/").pop() ?? "";
  expect(token).toMatch(/^[A-Za-z0-9]{10}$/);
  await panel.getByRole("button", { name: "Done" }).click();
});

test("four viewers use the link (one finishes, answers Book a call and gives a mobile)", async () => {
  await send([
    { type: "open" },
    { type: "form_submit", data: { name: PERSON, email: "tara@insightco.in", mobile: MOBILE } },
    ...steps(5),
    { type: "complete" },
    { type: "end_submit", data: { rating: 5, tool: "Typeform", next: "call" } },
  ]);
  await send([{ type: "open" }, ...steps(3)]);
  await send([{ type: "open" }, ...steps(1)]);
  await send([{ type: "open" }, ...steps(1)]);
});

test("exit check: Shares names who viewed with the rating; Edit expiry sets a last day", async () => {
  await admin.goto(`/library/${CODE}?tab=links`);
  await expect(admin.getByRole("link", { name: "Shares (1)" })).toBeVisible();
  const row = shown(admin.getByRole("table", { name: "Share links" }))
    .getByRole("row")
    .filter({ hasText: PERSON });
  await expect(row.getByRole("cell").nth(2)).toHaveText("4");
  await expect(row.getByRole("cell").nth(3)).toHaveText("4");
  await expect(row.getByRole("cell").nth(4)).toHaveText(PERSON);
  await expect(row).toContainText("5★");
  await expect(row).toContainText("Book a call");

  const lastDay = new Date(Date.now() + 7 * 864e5).toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });
  await row.getByRole("button", { name: /^Edit expiry/ }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Last day").fill(lastDay);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(shown(admin.getByText("Expiry changed."))).toBeVisible();
  const [y, m, d] = lastDay.split("-").map(Number);
  const shownDay = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  await expect(row).toContainText(`Until ${shownDay}`);
  await admin.screenshot({ path: "test-results/v223-shares.png" });
});

test("exit check: Analytics' funnel matches the events sent", async () => {
  await admin.goto(`/library/${CODE}?tab=analytics`);
  // Furthest steps sent: 5, 3, 1, 1 → reached step 1: 4, 2: 2, 3: 2, 4: 1, 5: 1.
  const funnel = admin.getByRole("region", { name: "Step funnel" });
  await expect(funnel.getByRole("listitem")).toHaveCount(5);
  const counts = await funnel.getByRole("listitem").allInnerTexts();
  expect(counts.map((t) => t.replace(/\s+/g, " ").trim())).toEqual([
    "Step 1 4",
    "Step 2 · biggest drop 2 (−2)",
    "Step 3 2",
    "Step 4 1 (−1)",
    "Step 5 1",
  ]);
  const totals = shown(admin.getByLabel("Totals"));
  await expect(totals).toContainText("25%");
  await expect(totals).toContainText("5★");
  await admin.screenshot({ path: "test-results/v223-analytics.png", fullPage: true });
});

test("exit check: Responses show the mobile number", async () => {
  await admin.goto(`/library/${CODE}?tab=responses`);
  const row = admin.getByRole("table", { name: "Responses" }).getByRole("row").nth(1);
  await expect(row).toContainText(PERSON);
  await expect(row.getByRole("link", { name: MOBILE })).toHaveAttribute("href", `tel:${MOBILE}`);
  await expect(row).toContainText("Book a call");
  await expect(row).toContainText("Typeform");
});

test("exit check: the person's Content shared card and timeline", async () => {
  await admin.goto(personPage);
  const card = admin.getByRole("region", { name: "Content shared" });
  await expect(card).toContainText(`${CODE} · ${TITLE}`);
  await expect(card).toContainText("4 opens · 4 viewers · step 5 of 5 · Completed · 5★");
  await expect(card).toContainText("Next: Book a call");
  // The timeline entry is an event, not a reply from them (no "It's your turn").
  await expect(shown(admin.getByText(`Completed ${CODE} ${TITLE}`))).toBeVisible();
  await expect(admin.getByText(/replied on .* It's your turn/)).toHaveCount(0);
});

test("exit check: My tasks suggests the call; Done clears it; the plan and follow-up don't move", async () => {
  await admin.goto(personPage);
  const nextUp = admin.getByRole("group", { name: "Plan and next follow-up" });
  await expect(nextUp).toBeVisible();
  const before = await nextUp.innerText();

  await admin.goto("/");
  await admin.getByRole("tab", { name: /Follow-ups/ }).click();
  const section = admin.getByRole("region", { name: "Content follow-ups" });
  const item = section.getByRole("listitem", {
    name: `${PERSON} chose Book a call on ${TITLE}`,
  });
  await expect(item).toBeVisible();
  await admin.screenshot({ path: "test-results/v223-my-tasks.png" });
  await item.getByRole("button", { name: /^Done/ }).click();
  await expect(item).toHaveCount(0);

  await admin.goto(personPage);
  const after = admin.getByRole("group", { name: "Plan and next follow-up" });
  await expect(after).toBeVisible();
  expect(await after.innerText()).toBe(before);
});

test("exit check: the Library list has the asset's numbers and the activity row", async () => {
  await admin.goto("/library?tab=demos&range=7");
  await expect(admin.getByRole("link", { name: "7 days" })).toHaveAttribute("aria-current", "page");
  await expect(admin.getByRole("region", { name: "Library activity" })).toContainText(
    "Unique viewers",
  );
  await expect(admin.getByRole("link", { name: `${CODE} ${TITLE}` })).toContainText(
    "1 link · 4 opens · 100% completed · 5★",
  );
});
