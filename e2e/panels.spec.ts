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
  await expect(editor.getByTestId("selected-state")).toContainText(/\d\d:\d\d–\d\d:\d\d/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Esc: nothing selected
  await page.keyboard.press("Escape");
  await expect(selection(page)).toContainText("Nothing selected");
});

test("Setup: a day picked on the Calendar shows its details in Selection; the Weekly routine is a tab beside it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  const days = page.getByRole("grid", { name: "Days" });
  await expect(days.locator('[tabindex="0"]')).toHaveCount(1, { timeout: 30000 });
  await days.locator('[tabindex="0"]').click();
  await expect(selection(page).getByLabel("Details", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Weekly routine", exact: true }).click();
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
  await page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Layout" }).click();
  await page.getByRole("menu", { name: "Layout" }).getByRole("menuitem", { name: /^Restore/ }).click();
  await expect(page.getByRole("tab", { name: "Timeline" })).toHaveCount(1);
  await expect(plan).toHaveText("Plan");
});

test("Pin keeps a task open in its own tab while Selection follows the next click", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+1");
  const agenda = page.getByRole("list", { name: "Agenda" });
  await agenda.getByRole("button", { name: /Calculus/ }).first().click();
  // the row keeps only ✓; the block's other actions are in Selection
  await expect(agenda.getByRole("button", { name: /^Skip: / })).toHaveCount(0);
  await expect(selection(page).getByRole("toolbar", { name: "Task actions" }).getByRole("button", { name: "Skip" })).toBeVisible();
  await selection(page).getByRole("button", { name: "Pin" }).click();
  const pinTab = page.getByRole("tab", { name: /^Pin: Calculus/ });
  await expect(pinTab).toBeVisible();
  await agenda.getByRole("button", { name: /Physics/ }).first().click();
  await expect(selection(page).getByRole("region", { name: /^Edit Physics/ })).toBeVisible();
  await expect(page.locator(`[role=tabpanel]:not([hidden])`).getByRole("region", { name: /^Edit Calculus/ })).toBeVisible();
});

test("the File menu holds import, export and the examples; the status bar accepts the plan", async ({ page }) => {
  await open(page);
  await page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "File" }).click();
  const menu = page.getByRole("menu", { name: "File" });
  await expect(menu.getByRole("menuitem", { name: /^Export/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // the status bar (no panel since the moving keys: no data-area)
  const status = page.locator("footer").filter({ has: page.locator('[data-tour="issues"]') });
  await expect(status).toContainText("not accepted yet");
  await status.getByRole("button", { name: "Accept this plan" }).click();
  await expect(status).toContainText("accepted today");
});
