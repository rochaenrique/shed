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
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning/i, { timeout: 20_000 });
}

test("Skip: something else takes the block's time, Today says when the task comes, and Undo brings it back", async ({ page }) => {
  await open(page);
  const rows = page.locator('[aria-label="Agenda"] li[data-block]');
  const first = rows.first();
  await expect(first).toContainText("Calculus II");
  await first.locator("[data-task-name], button").filter({ hasText: "Calculus II" }).first().click();
  await page.getByRole("toolbar", { name: "Task actions" }).getByRole("button", { name: "Skip" }).click();
  await settled(page);
  await expect(rows.first()).toContainText("Physics");
  const skipped = page.getByRole("region", { name: "Skipped" });
  await expect(skipped).toContainText(/Calculus II.*was 09:00–13:00 · next /);
  await expect(page.locator('[data-testid="behind"]')).toHaveCount(0);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  await skipped.getByRole("button", { name: "Undo" }).click();
  await settled(page);
  await expect(skipped).toHaveCount(0);
  await expect(rows.first()).toContainText("Calculus II");
});
