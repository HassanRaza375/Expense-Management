import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { seedScript } from "./seed";
import type { Page } from "@playwright/test";

// Category groups and merging, on the production build in guest mode. The seed adds Fuel and Bike work next to the default
// categories, three transport expenses dated today (so they are in the current cycle whatever the date), a recurring payment and a
// budget on Bike work. The rules themselves are tested in scripts/category-groups.test.mjs and category-store.test.mjs.
const TRANSPORT = `{
  const now = new Date().toISOString();
  const today = (() => { const x = new Date(); x.setHours(12, 0, 0, 0); return x.toISOString(); })();
  localStorage.setItem('hisaab:categories', JSON.stringify([
    { id: 'cat-food', name: 'Food', icon: '🍔', color: '#5FAE86', isDefault: false, order: 0, createdAt: now },
    { id: 'cat-travel', name: 'Travel', icon: '🚗', color: '#D6963A', isDefault: false, order: 1, createdAt: now },
    { id: 'cat-fuel', name: 'Fuel', icon: '⛽', color: '#4A9498', isDefault: false, order: 2, createdAt: now },
    { id: 'cat-bike', name: 'Bike work', icon: '🔧', color: '#2E6E72', isDefault: false, order: 3, createdAt: now },
    { id: 'cat-bills', name: 'Bills', icon: '🧾', color: '#8FA0AC', isDefault: false, order: 4, createdAt: now },
    { id: 'cat-other', name: 'Other', icon: '📎', color: '#8FA0AC', isDefault: true, order: 5, createdAt: now },
  ]));
  const list = JSON.parse(localStorage.getItem('hisaab:expenses'));
  list.push({ id: 'x1', date: today, amount: 2000, categoryId: 'cat-fuel', note: 'Fuel', source: 'manual', createdAt: today });
  list.push({ id: 'x2', date: today, amount: 1200, categoryId: 'cat-bike', note: 'Mobiloil', source: 'manual', createdAt: today });
  list.push({ id: 'x3', date: today, amount: 1500, categoryId: 'cat-travel', note: 'Petrol', source: 'manual', createdAt: today });
  localStorage.setItem('hisaab:expenses', JSON.stringify(list));
  localStorage.setItem('hisaab:recurring', JSON.stringify([{ id: 'r1', name: 'Bike service', categoryId: 'cat-bike', amountMode: 'fixed', amount: 1500, dueDay: 28, leadDays: 0, endDate: null, active: true, lastConfirmedCycle: null, createdAt: now }]));
  const s = JSON.parse(localStorage.getItem('hisaab:settings'));
  s.categoryBudgets = { 'cat-bike': 3000 };
  localStorage.setItem('hisaab:settings', JSON.stringify(s));
}`;

const stored = (page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(`hisaab:${k}`) ?? "null"), key);
const row = (page: Page, name: string) => page.locator(`[data-testid="category-row"][data-name="${name}"]`);

async function setGroup(page: Page, name: string, group: string) {
  await row(page, name).getByRole("button", { name: `Edit ${name}` }).click();
  const dialog = page.getByRole("dialog");
  // the dialog's own focus can land late and take typed text (CLAUDE.md): type, check every field held, and try again if not
  await expect(async () => {
    await dialog.getByTestId("group-input").fill(group);
    await expect(dialog.getByTestId("group-input")).toHaveValue(group, { timeout: 500 });
    await expect(dialog.getByLabel("Name")).toHaveValue(name, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await dialog.getByTestId("category-save").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("groups: Fuel, Bike work and Travel as Transport are added together on the Dashboard, Spending and Expenses; rename has Undo", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TRANSPORT }));
  await page.goto("/categories");
  await setGroup(page, "Fuel", "Transport");
  await setGroup(page, "Bike work", "transport "); // the same group whatever the case and spaces
  await setGroup(page, "Travel", "Transport");
  const section = page.getByTestId("group-section");
  await expect(section).toHaveCount(1);
  await expect(section).toContainText("3 categories");
  const cats = (await stored(page, "categories")) as Array<{ id: string; group?: string }>;
  expect(cats.filter((c) => c.group).map((c) => c.id).sort()).toEqual(["cat-bike", "cat-fuel", "cat-travel"]);
  expect(cats.find((c) => c.id === "cat-food")).not.toHaveProperty("group"); // a category without a group is stored as before

  // the Dashboard counts the group once, with its members named
  await page.goto("/dashboard");
  const transport = page.getByTestId("dashboard-category").filter({ hasText: "Travel, Fuel, Bike work" });
  await expect(transport).toContainText("₨ 4,700");
  await transport.click();
  await expect(page).toHaveURL(/\/expenses\?category=group(:|%3A)transport$/); // the router may or may not encode the colon
  await expect(page.getByTestId("category-select")).toContainText("All of Transport");
  await expect(page.getByTestId("row")).toHaveCount(3);

  // Spending shows groups first, and single categories on request
  await page.goto("/spending");
  await expect(page.getByTestId("view-groups")).toHaveAttribute("data-state", "active");
  await expect(page.getByTestId("category-list").getByRole("button", { name: /Transport/ })).toContainText("₨ 4,700");
  await page.getByTestId("view-categories").click();
  await expect(page.getByTestId("category-list").getByRole("button", { name: /Fuel/ })).toContainText("₨ 2,000");

  // rename the group, then undo it
  await page.goto("/categories");
  await page.getByTestId("group-rename").click();
  await page.getByTestId("group-name-input").fill("Getting around");
  await page.getByTestId("group-rename-save").click();
  await expect(page.getByTestId("group-section")).toContainText("Getting around");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("group-section")).not.toContainText("Getting around");
});

test("merge Bike work into Fuel: a safety snapshot first, everything moves, Undo brings it all back", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TRANSPORT }));
  await page.goto("/categories");
  await row(page, "Bike work").getByTestId("merge-button").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("merge-target").selectOption("cat-fuel");
  const summary = dialog.getByTestId("merge-summary");
  await expect(summary).toContainText("1 expense moves to Fuel");
  await expect(summary).toContainText("1 recurring payment moves too");
  await expect(summary).toContainText("Its budget of ₨ 3,000 is added to Fuel's: ₨ 3,000 in all");
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await dialog.getByTestId("merge-confirm").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, "Bike work")).toHaveCount(0);

  const expenses = (await stored(page, "expenses")) as Array<{ id: string; categoryId: string }>;
  expect(expenses.find((e) => e.id === "x2")!.categoryId).toBe("cat-fuel");
  expect(((await stored(page, "recurring")) as Array<{ categoryId: string }>)[0]!.categoryId).toBe("cat-fuel");
  expect(((await stored(page, "settings")) as { categoryBudgets: unknown }).categoryBudgets).toEqual({ "cat-fuel": 3000 });
  // the snapshot was written to the app's own backup store, and it still holds Bike work
  const snapshot = await page.evaluate(
    () =>
      new Promise<{ reason: string; hadBike: boolean } | null>((resolve) => {
        const req = indexedDB.open("hisaab-backups");
        req.onsuccess = () => {
          const all = req.result.transaction("snapshots").objectStore("snapshots").getAll();
          all.onsuccess = () => {
            const s = (all.result as Array<{ id: string; reason: string; backup: { data: { categories: Array<{ id: string }> } } }>).sort((a, b) => Number(b.id) - Number(a.id))[0];
            req.result.close();
            resolve(s ? { reason: s.reason, hadBike: s.backup.data.categories.some((c) => c.id === "cat-bike") } : null);
          };
        };
        req.onerror = () => resolve(null);
      }),
  );
  expect(snapshot).toEqual({ reason: 'Before merging "Bike work" into "Fuel"', hadBike: true });

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Bike work")).toHaveCount(1);
  await expect(row(page, "Bike work")).toContainText("1 entry · 1 recurring");
  expect(((await stored(page, "expenses")) as Array<{ id: string; categoryId: string }>).find((e) => e.id === "x2")!.categoryId).toBe("cat-bike");
  expect(((await stored(page, "settings")) as { categoryBudgets: unknown }).categoryBudgets).toEqual({ "cat-bike": 3000 });
});

test("delete: an unused category goes at once with Undo; one in use goes through the move dialog; Other cannot go", async ({ page, context }) => {
  await context.addInitScript(seedScript({ script: TRANSPORT }));
  await page.goto("/categories");
  await row(page, "Bills").getByTestId("delete-button").click();
  await expect(row(page, "Bills")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Bills")).toHaveCount(1);

  await row(page, "Travel").getByTestId("delete-button").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText('"Travel" is in use');
  await dialog.getByTestId("merge-target").selectOption("cat-fuel");
  await dialog.getByRole("button", { name: "Move and delete" }).click();
  await expect(row(page, "Travel")).toHaveCount(0);
  expect(((await stored(page, "expenses")) as Array<{ id: string; categoryId: string }>).find((e) => e.id === "x3")!.categoryId).toBe("cat-fuel");

  await expect(row(page, "Other").getByTestId("delete-button")).toBeDisabled();
  await expect(row(page, "Other").getByTestId("merge-button")).toBeDisabled();
});
