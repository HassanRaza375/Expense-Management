import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { test as plain, type Page } from "@playwright/test";
import { addUser, fakeServer, newDevice } from "./accountMocks";
import { PAGES, seedScript, type Theme } from "./seed";
import { EMAIL, PASSWORD, closeAll, signIn, waitSynced } from "./syncHelpers";

// Accessibility (axe-core, WCAG 2.0/2.1 A and AA rules, including colour contrast) on every route: the 22 pages in both themes, and the account and admin pages.
// A violation fails the test with its rule, the elements and the fix, so nothing is waived here: a rule is only ever switched off with a reason written next to it.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const DISABLED_RULES: string[] = []; // none

async function scan(page: Page, label: string) {
  // let colour transitions finish (a button scanned mid-transition right after a click reads as low contrast); endless ones, like a loader, are not waited for
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).disableRules(DISABLED_RULES).analyze();
  const report = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.map((n) => n.target.join(" ") + "  <- " + n.html.slice(0, 160)).join("\n    ")}`).join("\n  ");
  expect(violations, `${label}\n  ${report}`).toEqual([]);
}

for (const theme of ["light", "dark"] as Theme[]) {
  test.describe(`axe, ${theme} theme`, () => {
    test.beforeEach(async ({ context }) => {
      await context.addInitScript(seedScript({ theme }));
    });
    for (const [path, title] of PAGES) {
      test(`${path} (${title})`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("header .font-display")).toHaveText(title);
        await expect(page.locator("main")).not.toBeEmpty();
        await scan(page, `${path} in the ${theme} theme`);
      });
    }
  });
}

test.describe("axe, a phone", () => {
  test.use({ viewport: { width: 375, height: 800 } });
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(seedScript({ theme: "light" }));
  });
  for (const [path] of PAGES) {
    test(`${path} at 375px`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).not.toBeEmpty();
      await scan(page, `${path} at 375px`);
    });
  }
});

plain.describe("axe, the account and admin pages", () => {
  for (const theme of ["light", "dark"] as Theme[]) {
    plain(`account (signed out, then signed in) and settings, ${theme}`, async ({ browser }) => {
      const server = fakeServer();
      addUser(server, EMAIL);
      const A = await newDevice(browser, server, { initScript: seedScript({ theme, data: false }) });
      await A.page.goto("/account");
      await expect(A.page.getByTestId("auth-submit")).toBeVisible();
      await scan(A.page, `/account signed out, ${theme}`);
      await signIn(A.page);
      await waitSynced(A.page);
      await scan(A.page, `/account signed in, ${theme}`);
      await A.page.goto("/settings");
      await expect(A.page.getByTestId("account-card")).toBeVisible();
      await scan(A.page, `/settings with an account, ${theme}`);
      expect(A.problems).toEqual([]);
      await closeAll(A);
    });

    plain(`the first start (welcome, create account, without an account, the device password) and the unlock screen, ${theme}`, async ({ browser }) => {
      const server = fakeServer();
      const A = await newDevice(browser, server, { initScript: seedScript({ theme, data: false, unlocked: false }) });
      await A.page.goto("/dashboard");
      await expect(A.page.getByTestId("welcome")).toBeVisible();
      await scan(A.page, `welcome (sign in), ${theme}`);
      await A.page.getByTestId("welcome-mode-sign-up").click();
      await scan(A.page, `welcome (create account), ${theme}`);
      await A.page.getByTestId("welcome-guest").click();
      await expect(A.page.getByTestId("device-reason")).toBeVisible();
      await scan(A.page, `device password without an account, ${theme}`);
      await A.page.getByTestId("back-to-sign-in").click();
      await A.page.getByTestId("welcome-mode-sign-up").click();
      await A.page.getByLabel("Name").fill("New Person");
      await A.page.getByLabel("Email").fill("new@example.test");
      await A.page.getByLabel("Choose a password").fill(PASSWORD);
      await A.page.getByTestId("welcome-submit").click();
      await expect(A.page.getByTestId("lock-lock")).toBeVisible();
      await scan(A.page, `device password after signing in, ${theme}`);
      await A.page.getByLabel("Device password").fill("1234");
      await A.page.getByLabel("Confirm password").fill("1234");
      await A.page.getByTestId("lock-submit").click();
      await expect(A.page.locator("header .font-display")).toHaveText("Dashboard");
      await A.page.evaluate(() => sessionStorage.removeItem("hisaab:session-unlocked"));
      await A.page.reload();
      await expect(A.page.getByTestId("lock-unlock")).toBeVisible();
      await A.page.getByRole("button", { name: "Forgot password?" }).click();
      await scan(A.page, `unlock, ${theme}`);
      expect(A.problems).toEqual([]);
      await closeAll(A);
    });

    plain(`the admin pages, ${theme}`, async ({ browser }) => {
      const server = fakeServer();
      const reader = addUser(server, EMAIL);
      addUser(server, "boss@example.test", PASSWORD, "Boss", "superadmin");
      const A = await newDevice(browser, server, { initScript: seedScript({ theme, data: false }), allow: [/Failed to load resource/] });
      await signIn(A.page, "boss@example.test");
      await waitSynced(A.page);
      for (const path of ["/admin", "/admin/users", `/admin/users/${reader.id}`, "/admin/expenses", "/admin/investments", "/admin/income", "/admin/storage", "/admin/audit"]) {
        await A.page.goto(path);
        await expect(A.page.locator("[data-testid^=admin-]").first()).toBeVisible();
        await expect(A.page.getByTestId("admin-loading")).toHaveCount(0); // scan the page, not its loading skeleton
        await scan(A.page, `${path}, ${theme}`);
      }
      expect(A.problems).toEqual([]);
      await closeAll(A);
    });
  }
});
