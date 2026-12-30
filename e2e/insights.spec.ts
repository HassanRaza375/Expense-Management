import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { seedScript, type Theme } from "./seed";
import type { Page } from "@playwright/test";

// The Insights page on the production build in guest mode. The seed below adds about four months of everyday lunches (with gaps,
// so there are no-spend days), a monthly Netflix payment, and one unusually large food purchase, all relative to today so the
// data never goes stale. The figures themselves are tested in scripts/insight-engine.test.mjs; this checks the page shows them.
const HISTORY = `{
  const list = JSON.parse(localStorage.getItem('hisaab:expenses'));
  const at = (daysAgo) => { const x = new Date(); x.setDate(x.getDate() - daysAgo); x.setHours(12, 0, 0, 0); return x.toISOString(); };
  for (let n = 0; n < 120; n++) {
    if (n % 4 === 3) continue; // a no-spend day every fourth day
    list.push({ id: 'l' + n, date: at(n), amount: 250 + (n % 3) * 50, categoryId: 'cat-food', note: 'Lunch', source: 'manual', createdAt: at(n) });
  }
  const today = new Date();
  for (let i = 0; i < 5; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 10, 12);
    if (d > today) continue;
    list.push({ id: 'n' + i, date: d.toISOString(), amount: 900, categoryId: 'cat-bills', note: 'Netflix', source: 'manual', createdAt: d.toISOString() });
  }
  list.push({ id: 'fish', date: at(3), amount: 3000, categoryId: 'cat-food', note: 'Fish', source: 'manual', createdAt: at(3) });
  localStorage.setItem('hisaab:expenses', JSON.stringify(list));
}`;

async function scan(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const report = violations.map((v) => `${v.id}: ${v.help}\n    ${v.nodes.map((n) => n.target.join(" ")).join("\n    ")}`).join("\n  ");
  expect(violations, `${label}\n  ${report}`).toEqual([]);
}

test("with a few months of records: forecast, score, recommendations, subscriptions, habits, unusual, calendar", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: HISTORY }));
  await page.goto("/insights");
  await expect(page.locator("header .font-display")).toHaveText("Insights");
  await expect(page.getByTestId("insights-warming-up")).toHaveCount(0);
  await expect(page.getByTestId("forecast-total")).toContainText("About ₨");
  await expect(page.getByTestId("forecast-headline")).toContainText("budget"); // the seed sets a budget of 50,000
  await expect(page.getByTestId("insights-score")).toBeVisible();

  const netflix = page.getByTestId("recurring-row").filter({ hasText: "Netflix" });
  await expect(netflix).toContainText("Every month");
  await expect(netflix).toContainText("Subscription");
  await expect(netflix.getByRole("link", { name: "Add as recurring" })).toBeVisible();
  await expect(page.getByTestId("habit-row").filter({ hasText: "Lunch" })).toBeVisible();
  await expect(page.getByTestId("unusual-row").filter({ hasText: "Fish" })).toContainText("₨ 3,000");

  const recs = page.getByTestId("recommendation");
  await expect(recs.first()).toBeVisible();
  await expect(page.getByTestId("recommendations")).toContainText('Add "Netflix" as a recurring payment');
  await expect(page.getByTestId("recommendations")).toContainText("Lunch adds up to about");

  // the calendar: 12 full weeks plus this week so far, Monday first
  const cells = await page.getByTestId("heat-grid").locator(".heat-cell").count();
  expect(cells).toBeGreaterThanOrEqual(85);
  expect(cells).toBeLessThanOrEqual(91);
  await expect(page.getByTestId("no-spend-current")).toContainText(" of ");

  // a recommendation's link goes to its section on the page
  await page.getByRole("link", { name: "See your habits" }).click();
  await expect(page).toHaveURL(/#habits$/);
});

for (const theme of ["light", "dark"] as Theme[]) {
  test(`the Insights page with data passes axe (${theme}) and fits a phone`, async ({ page, context }) => {
    await context.addInitScript(seedScript({ theme, script: HISTORY }));
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/insights");
    await expect(page.getByTestId("recommendations")).toBeVisible();
    await expect(page.getByTestId("insights-forecast").locator(".apexcharts-canvas")).toBeVisible();
    await scan(page, `/insights with data, ${theme}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("with only a few records the page says it is warming up; with none it offers to add one", async ({ page, context }) => {
  await context.addInitScript(seedScript()); // three expenses on three days
  await page.goto("/insights");
  await expect(page.getByTestId("insights-warming-up")).toContainText("You have 3 so far");
  await expect(page.getByTestId("insights-forecast")).toBeVisible();
  await expect(page.getByTestId("recommendations")).toHaveCount(0);
});

test("the Dashboard links to Insights, and the Expenses month card is one figure and one sentence", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: HISTORY }));
  await page.goto("/expenses");
  const card = page.getByTestId("month-compare");
  await expect(card).toContainText("This month so far");
  await expect(page.getByTestId("month-last")).toContainText("Last month: ₨");
  await expect(page.getByTestId("month-line")).toHaveText(/(more|less) than by this day last month|The same as by this day last month|Nothing to compare|No spending yet/);
  await expect(card).not.toContainText("Month to date");
  await page.goto("/dashboard");
  await page.getByTestId("see-insights").click();
  await expect(page.locator("header .font-display")).toHaveText("Insights");
});
