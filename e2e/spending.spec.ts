import { test, expect } from "./fixtures";
import { seedScript } from "./seed";

// The calmer Dashboard and the Spending page, on the production build in guest mode (nothing reaches a server).
// The seed has Food 900 (yesterday), 120 (2 days ago) and 300 (40 days ago) and a fixed recurring Rent of 3,000; this test adds
// Travel 450 dated today, so the current cycle always has something in it whatever day the test runs.
const TODAY_TRAVEL = `{
  const list = JSON.parse(localStorage.getItem('hisaab:expenses'));
  list.push({ id: 'e4', date: noon(0), amount: 450, categoryId: 'cat-travel', note: 'Taxi', source: 'manual', createdAt: noon(0) });
  localStorage.setItem('hisaab:expenses', JSON.stringify(list));
}`;

test("the dashboard shows the cycle, where the money went and recent entries; a category opens its expenses", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TODAY_TRAVEL }));
  await page.goto("/dashboard");
  await expect(page.getByTestId("cycle-summary")).toContainText("Spent this cycle");
  await expect(page.getByTestId("cycle-remaining")).toBeVisible(); // the seed sets a budget of 50,000
  await expect(page.getByTestId("dashboard-recent")).toContainText("Taxi");
  await expect(page.getByTestId("money-overview")).toBeVisible();
  await expect(page.getByTestId("dashboard-net-worth")).toContainText("Net worth");
  // the seeded unpaid bill is in "Needs attention"
  await expect(page.getByTestId("needs-attention")).toContainText("1 bill to pay");

  const travel = page.getByTestId("dashboard-category").filter({ hasText: "Travel" });
  await expect(travel).toContainText("₨ 450");
  await travel.click();
  await expect(page).toHaveURL(/\/expenses\?category=cat-travel$/);
  await expect(page.getByTestId("category-select")).toContainText("Travel");
  await expect(page.getByTestId("row")).toHaveCount(1);
  await expect(page.getByTestId("row")).toContainText("Taxi");
});

test("the Spending page: totals, leaving out one-off payments, one category over time, recurring cost", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TODAY_TRAVEL }));
  await page.goto("/spending");
  await expect(page.locator("header .font-display")).toHaveText("Spending");
  await expect(page.getByTestId("spending-total")).toHaveText("₨ 1,770"); // 900 + 120 + 300 + 450, all inside 6 months

  // the largest category is chosen for the trend; picking another one from the list follows it
  await expect(page.getByTestId("trend-total")).toHaveText("₨ 1,320");
  await page.getByTestId("category-list").getByRole("button", { name: /Travel/ }).click();
  await expect(page.getByTestId("trend-total")).toHaveText("₨ 450");
  await expect(page.getByTestId("trend-category")).toHaveValue("cat-travel");

  // payments above 800 are one-offs: the 900 leaves, and the note says so
  await page.getByTestId("one-off-threshold").fill("800");
  await expect(page.getByTestId("spending-total")).toHaveText("₨ 870");
  await expect(page.getByTestId("one-off-note")).toContainText("Leaving out 1 payment above ₨ 800");
  await page.getByTestId("one-off-threshold").fill("");
  await expect(page.getByTestId("spending-total")).toHaveText("₨ 1,770");

  await expect(page.getByTestId("recurring-cost")).toContainText("₨ 3,000");
  await expect(page.getByTestId("recurring-cost")).toContainText("₨ 36,000");
});

test("the Spending page with no expenses says so and offers to add one", async ({ page, context }) => {
  await context.addInitScript(seedScript({ data: false }));
  await page.goto("/spending");
  await expect(page.getByTestId("spending")).toContainText("No spending to show yet");
});
