import { expect, test, type Page } from "@playwright/test";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function open(page: Page) {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await settled(page);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning(?! from today)/i, { timeout: 10_000 });
}
async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await expect(box.getByText(title, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
}

test("a finished task leaves the views after 30 days, and Restore brings it back", async ({ page }) => {
  await open(page);
  const task = page.locator("[data-panel] [data-task]").filter({ hasText: "Physics" });
  await task.first().locator("button:not([data-keylist-aside] button)").first().click();
  await page.getByRole("group", { name: "The task" }).getByRole("button", { name: /^Finish the task/ }).click();
  await settled(page);
  // 31 days on
  await page.clock.setSystemTime(new Date("2027-01-07T10:05:00"));
  await page.reload();
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await settled(page);
  await page.keyboard.press("Alt+2");
  const inTasks = page.locator("[data-work-name]");
  await expect(inTasks.filter({ hasText: "Calculus II" })).toBeVisible();
  await expect(inTasks.filter({ hasText: "Physics" })).toHaveCount(0);
  await expect(task).toHaveCount(0);
  await command(page, "Open Archived");
  const row = page.getByRole("listbox", { name: "Archived" }).getByRole("option", { name: /Physics/ });
  await expect(row).toContainText("finished Dec 7 2026");
  await row.click();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(row).toHaveCount(0);
  await command(page, "Show done: on");
  await expect(inTasks.filter({ hasText: "Physics" })).toBeVisible();
});
