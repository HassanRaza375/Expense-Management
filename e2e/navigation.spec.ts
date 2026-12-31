import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { seedScript } from "./seed";
import type { Page } from "@playwright/test";

// Phase 1 of the redesign (D69): the phone's bottom bar, the grouped menu, and Add expense from anywhere (the sheet, the header
// button, the N key). Production build, guest mode. The seed has "Lunch" (Food) yesterday; this adds two "Tea" entries so there is a
// frequent pick.
const TEA = `{
  const list = JSON.parse(localStorage.getItem('hisaab:expenses'));
  const at = (n) => { const x = new Date(); x.setDate(x.getDate() - n); x.setHours(12, 0, 0, 0); return x.toISOString(); };
  list.push({ id: 't1', date: at(3), amount: 100, categoryId: 'cat-other', note: 'Tea', source: 'manual', createdAt: at(3) });
  list.push({ id: 't2', date: at(4), amount: 100, categoryId: 'cat-other', note: 'tea', source: 'manual', createdAt: at(4) });
  localStorage.setItem('hisaab:expenses', JSON.stringify(list));
}`;
const PHONE = { width: 390, height: 844 };
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("hisaab:expenses") ?? "[]") as Array<{ id: string; amount: number; categoryId: string; note: string; source: string; date: string }>);
async function scan(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

test("phone: the bottom bar goes to the daily pages, marks where you are, and More opens the grouped menu", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.setViewportSize(PHONE);
  await page.goto("/dashboard");
  const bar = page.getByTestId("bottom-nav");
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  await bar.getByRole("link", { name: "Expenses" }).click();
  await expect(page).toHaveURL(/\/expenses$/);
  await expect(bar.getByRole("link", { name: "Expenses" })).toHaveAttribute("aria-current", "page");
  await page.goto("/insights");
  await expect(bar.getByRole("link", { name: "Reports" })).toHaveAttribute("aria-current", "page");
  await bar.getByTestId("bottom-more").click();
  const menu = page.locator("aside");
  for (const group of ["Track", "Understand", "Wealth", "Setup"]) await expect(menu.getByText(group, { exact: true })).toBeVisible();
  await scan(page, "the open menu on a phone");
  await menu.getByRole("link", { name: "Budget" }).click();
  await expect(page.locator("header .font-display")).toHaveText("Budget");
  // the last thing on a page is never hidden behind the bar
  await page.goto("/settings");
  await expect(page.getByText("Danger zone")).toBeVisible(); // the page has drawn (it loads on its own)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastCard = page.locator("main > *").last();
  const barTop = (await bar.boundingBox())!.y;
  const cardBottom = (await lastCard.boundingBox())!;
  expect(cardBottom.y + cardBottom.height).toBeLessThanOrEqual(barTop);
});

test("phone: Add expense from any page, with the category suggested from an earlier note; Undo takes it back", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TEA }));
  await page.setViewportSize(PHONE);
  await page.goto("/net-worth");
  await page.getByTestId("bottom-add").click();
  const sheet = page.getByTestId("quick-add");
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId("qa-amount")).toBeFocused();
  await scan(page, "the quick add sheet on a phone");
  // nothing to save without an amount
  await page.getByTestId("qa-save").click();
  await expect(page.getByTestId("qa-error")).toContainText("Enter an amount");
  await page.getByTestId("qa-amount").fill("450");
  await page.getByTestId("qa-note").fill("lunch");
  await expect(page.getByTestId("qa-suggested")).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Food/ })).toHaveAttribute("aria-pressed", "true");
  const before = (await stored(page)).length;
  await page.getByTestId("qa-save").click();
  await expect(sheet).toHaveCount(0);
  const added = (await stored(page)).at(-1)!;
  expect((await stored(page)).length).toBe(before + 1);
  expect(added).toMatchObject({ amount: 450, categoryId: "cat-food", note: "lunch", source: "manual" });
  expect(await page.evaluate((d) => new Date(d).getHours(), added.date)).toBe(12); // local noon, as the Expenses form saves it
  await expect(page.getByText("Added ₨ 450 · lunch")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await stored(page)).length).toBe(before);
});

test("a frequent purchase is one tap; Save & add another keeps the sheet open; More options opens the full form", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TEA }));
  await page.setViewportSize(PHONE);
  await page.goto("/dashboard");
  await page.getByTestId("bottom-add").click();
  const pick = page.getByTestId("qa-pick").filter({ hasText: "Tea" });
  await expect(pick).toContainText("₨ 100");
  await pick.click();
  await expect(page.getByTestId("qa-amount")).toHaveValue("100");
  await expect(page.getByTestId("qa-note")).toHaveValue("Tea");
  await page.getByTestId("qa-save-another").click();
  await expect(page.getByTestId("quick-add")).toBeVisible();
  await expect(page.getByTestId("qa-amount")).toHaveValue("");
  expect((await stored(page)).filter((e) => e.note === "Tea").length).toBe(2);
  await page.getByTestId("qa-full-form").click();
  await expect(page).toHaveURL(/\/expenses\?add=1$/);
  await expect(page.locator("#expense-amount")).toBeVisible();
});

test("desktop: no bottom bar; the header button and the N key open the sheet, but N while typing does not", async ({ page, context }) => {
  await context.addInitScript(seedScript());
  await page.goto("/expenses");
  await expect(page.getByTestId("bottom-nav")).toBeHidden();
  await expect(page.getByTestId("header-add")).toHaveCount(0); // the Expenses page has its own Add button
  await page.goto("/dashboard");
  await page.getByTestId("header-add").click();
  await expect(page.getByTestId("quick-add")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("quick-add")).toHaveCount(0);
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("n");
  await expect(page.getByTestId("quick-add")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("quick-add")).toHaveCount(0);
  await page.goto("/expenses");
  await page.getByTestId("search").pressSequentially("n");
  await expect(page.getByTestId("search")).toHaveValue("n");
  await expect(page.getByTestId("quick-add")).toHaveCount(0);
});
