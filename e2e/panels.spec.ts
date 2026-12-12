import { expect, test, type Page } from "@playwright/test";

// The window as panels (dock.ts): views in panels, the layouts, and the Selection view that shows
// what's picked anywhere. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const selection = (page: Page) => page.locator('section[data-panel]:has([role=tab][aria-selected=true]:text-is("Selection"))');

test("Today: a block's task opens in Selection, with the block, not over the page", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+1");
  const name = page.getByRole("list", { name: "Agenda" }).getByRole("button", { name: /Calculus/ }).first();
  await expect(name).toBeVisible({ timeout: 30000 });
  await name.click();
  const editor = selection(page).getByRole("region", { name: /^Edit Calculus/ });
  await expect(editor).toBeVisible();
  await expect(editor).toContainText("This block");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Esc: nothing selected
  await page.keyboard.press("Escape");
  await expect(selection(page)).toContainText("Nothing selected");
});

test("Setup: a day picked on Dates shows its details in Selection; the Routine's hours stay in Routine", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  const days = page.getByRole("grid", { name: "Days" });
  await expect(days.locator('[tabindex="0"]')).toHaveCount(1, { timeout: 30000 });
  await days.locator('[tabindex="0"]').click();
  await expect(selection(page).getByLabel("Details", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Routine" }).click();
  await expect(page.locator('[role=tabpanel]:not([hidden])').getByLabel("Week details", { exact: true })).toContainText("Your routine");
});

test("Plan: Alt+] goes along the panel's tabs; Alt+W closes one; the layout says it changed and resets", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByRole("tab", { name: "Week" }).click();
  await page.keyboard.press("Alt+]");
  await expect(page.getByRole("tab", { name: "Timeline" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+w");
  await expect(page.getByRole("tab", { name: "Timeline" })).toHaveCount(0);
  const plan = page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: /^Plan/ });
  await expect(plan).toHaveText("Plan*");
  await page.getByRole("button", { name: "Layout menu" }).click();
  await page.getByRole("menuitem", { name: "Reset this layout" }).click();
  await expect(page.getByRole("tab", { name: "Timeline" })).toHaveCount(1);
  await expect(plan).toHaveText("Plan");
});
