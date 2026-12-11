// Shared set-up for every browser test (D-071). Import `test` and `expect` from here, not from
// "@playwright/test".
//
// 1. `page.goto` waits until React has taken over the page ("hydrated"). Before that, a click on
//    a button does nothing, so a test that clicks straight after opening a page could lose the
//    click on a busy machine and then wait the full 60 seconds (the intermittent "add lead" and
//    "calendar booking" timeouts).
// 2. `closeWindows` closes the windows a file opened. Each test file runs `test.afterAll(closeWindows)`:
//    windows left open keep checking for new tasks and notifications every minute, and about 50
//    of them used to pile up over a full run.
import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

const PATCHED = Symbol("hydration-aware goto");

/** True once React has hydrated a Next.js page (or at once for a page that isn't one). */
function isHydrated() {
  const w = window as unknown as { __next_f?: unknown };
  if (!w.__next_f || !document.body) return true;
  return Object.keys(document.body).some((key) => key.startsWith("__reactFiber"));
}

function patchPage(page: Page) {
  const p = page as Page & { [PATCHED]?: true };
  if (p[PATCHED]) return;
  p[PATCHED] = true;
  const goto = page.goto.bind(page);
  page.goto = async (url, options) => {
    const response = await goto(url, options);
    if (response?.headers()["content-type"]?.includes("text/html")) {
      await page.waitForFunction(isHydrated, undefined, { timeout: 30_000 });
    }
    return response;
  };
}

function patchContext(context: BrowserContext) {
  context.pages().forEach(patchPage);
  context.on("page", patchPage);
  const newPage = context.newPage.bind(context);
  context.newPage = async () => {
    const page = await newPage();
    patchPage(page);
    return page;
  };
}

export const test = base.extend<object, { browser: Browser }>({
  browser: [
    async ({ browser }, use) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        patchContext(context);
        return context;
      };
      const newPage = browser.newPage.bind(browser);
      browser.newPage = async (options) => {
        const page = await newPage(options);
        patchPage(page);
        return page;
      };
      await use(browser);
    },
    { scope: "worker" },
  ],
});

/** Closes every window still open, so it stops polling the test server. */
export async function closeWindows({ browser }: { browser: Browser }) {
  for (const context of browser.contexts()) await context.close();
}

export { expect };
