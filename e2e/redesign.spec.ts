import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { seedScript } from "./seed";

// The redesign's list-first pages (D70 and on), production build, guest mode, the standard seed.
const PHONE = { width: 390, height: 844 };

test("Expenses: the first entries are on the first phone screen; filters open on request and are counted", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.setViewportSize(PHONE);
  await page.goto("/expenses");
  const first = page.getByTestId("row").first();
  await expect(first).toBeVisible();
  expect((await first.boundingBox())!.y).toBeLessThan(PHONE.height);
  await expect(page.getByTestId("period-select")).toBeHidden();
  const toggle = page.getByTestId("filters-toggle");
  await expect(toggle).toContainText("1"); // the current cycle, the default
  await toggle.click();
  await expect(page.getByTestId("period-select")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.getByTestId("more-figures").locator("summary").click();
  await expect(page.getByTestId("more-figures")).toContainText("Largest expense");
});

test("Bills: one summary line, filters behind a button, Mark paid in words", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/bills");
  await expect(page.getByTestId("bills-summary")).toContainText("₨ 2,000");
  await expect(page.getByTestId("bills-summary")).toContainText("1 overdue");
  await expect(page.getByRole("button", { name: /^Mark paid: Home power/ })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Bill type" })).toBeHidden();
});

test("Recurring: plain words, a status per payment, the monthly total, and Delete with Undo", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/recurring");
  await expect(page.getByRole("heading", { name: "Recurring payments" })).toBeVisible();
  await expect(page.getByTestId("recurring-total")).toContainText("₨ 3,000 a month");
  await expect(page.locator("main")).toContainText("every month on the 1st");
  await expect(page.locator("main")).not.toContainText("lead 0d");
  await expect(page.getByTestId("recurring-status")).toHaveText("To confirm");
  await page.getByTestId("delete-recurring").click();
  await expect(page.getByTestId("recurring-status")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("recurring-status")).toHaveCount(1);
});

test("Budget: a category without a budget is never shown as over; setting one moves it to the budget list", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/budget");
  await expect(page.getByTestId("budget-row")).toHaveCount(0);
  const food = page.getByTestId("no-budget-row").filter({ hasText: "Food" });
  await expect(food).toBeVisible();
  await food.getByRole("button", { name: /for Food$/ }).click();
  await page.getByLabel("Budget for Food").fill("5000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("budget-row").filter({ hasText: "Food" })).toContainText("of ₨ 5,000");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hisaab:settings")!).categoryBudgets)).toEqual({ "cat-food": 5000 });
});

test("Budget with no overall budget: a suggestion from the usual cycle can be used", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: `{ const s = JSON.parse(localStorage.getItem('hisaab:settings')); s.overallBudget = 0; localStorage.setItem('hisaab:settings', JSON.stringify(s)); }` }));
  await page.goto("/budget");
  await expect(page.getByTestId("overall-input")).toBeVisible();
  await page.getByTestId("overall-input").fill("12000");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByTestId("overall-budget")).toContainText("of ₨ 12,000");
});

test("Reports: Spending and Insights share one tab bar that marks the current one", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/spending");
  const tabs = page.getByTestId("reports-tabs");
  await expect(tabs.getByRole("link", { name: /Spending/ })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: /Insights/ }).click();
  await expect(page.locator("header .font-display")).toHaveText("Insights");
  await expect(page.getByTestId("reports-tabs").getByRole("link", { name: /Insights/ })).toHaveAttribute("aria-current", "page");
});

test("Settings: sections with jump links, the device password named as such, and the look chosen here", async ({ page, context }) => {
  await context.addInitScript(seedScript({ theme: "light" }));
  await page.goto("/settings");
  for (const h of ["You", "Preferences", "Data and backup"]) await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
  await expect(page.getByText("Device password", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Day your month starts")).toBeVisible();
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Data and backup" }).click();
  await expect(page).toHaveURL(/#set-data$/);
  await page.getByRole("group", { name: "Look" }).getByRole("button", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("Wealth: one Investments summary; deleting an asset or a vehicle can be undone; Delete is quiet everywhere", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/investments");
  await expect(page.getByTestId("portfolio-summary")).toContainText("Worth now");
  await expect(page.getByTestId("portfolio-realized")).toContainText("taken out");
  await page.goto("/assets");
  await page.getByRole("button", { name: "Delete Laptop" }).click();
  await expect(page.locator("main")).not.toContainText("Laptop");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("main")).toContainText("Laptop");
  for (const path of ["/assets", "/investments", "/lending", "/vehicles"]) {
    await page.goto(path);
    await expect(page.locator("main .bg-destructive")).toHaveCount(0);
  }
});

test("Get started on a brand-new device: currency, the day the month starts, sections; then the first expense", async ({ page, context }) => {
  await context.addInitScript(seedScript({ data: false }));
  await page.goto("/dashboard");
  const card = page.getByTestId("get-started");
  await expect(card).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  await card.getByRole("button", { name: "Rs", exact: true }).click();
  await card.getByTestId("gs-day").selectOption("25");
  await card.getByTestId("section-picker").getByLabel(/Vehicles/).uncheck();
  await card.getByTestId("gs-done").click();
  await expect(page.getByTestId("quick-add")).toBeVisible(); // straight to the first expense
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem("hisaab:settings")!));
  expect(s).toMatchObject({ currencySymbol: "Rs", cycleResetDay: 25, setupDone: true, hiddenSections: ["/vehicles"] });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("get-started")).toHaveCount(0);
  await expect(page.locator("aside").getByRole("link", { name: "Vehicles" })).toHaveCount(0);
  await page.goto("/vehicles"); // hidden only from the menu: the page still opens
  await expect(page.locator("header .font-display")).toHaveText("Vehicles");
});

test("a device with data never sees Get started; Settings can hide and show a section again", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/dashboard");
  await expect(page.getByTestId("get-started")).toHaveCount(0);
  await page.goto("/settings");
  const picker = page.getByTestId("section-picker");
  await picker.getByLabel(/Vault/).uncheck();
  await expect(page.locator("aside").getByRole("link", { name: "Vault" })).toHaveCount(0);
  await picker.getByLabel(/Vault/).check();
  await expect(page.locator("aside").getByRole("link", { name: "Vault" })).toHaveCount(1);
  expect(await page.evaluate(() => "hiddenSections" in JSON.parse(localStorage.getItem("hisaab:settings")!))).toBe(false);
});
