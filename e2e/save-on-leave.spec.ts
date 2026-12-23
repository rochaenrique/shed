import { expect, test, type Page } from "@playwright/test";

// An edit made just before the page goes (a reload, the tab closed) is saved, not lost in the pause before a save
async function open(page: Page) {
  await page.clock.setFixedTime(new Date("2026-12-07T10:05:00"));
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.keyboard.press("Alt+2");
  await expect(names(page).filter({ hasText: "Physics" })).toBeVisible();
  // the first save is done
  await page.waitForTimeout(1000);
}
const names = (page: Page) => page.locator("[data-work-name]");

test("a task added right before a reload is kept", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: /Tasks and commands/ });
  await palette.getByLabel("Search tasks").fill("Zebra 1h");
  await expect(palette).toContainText("Enter adds it");
  await page.keyboard.press("Enter");
  await page.reload();
  await expect(names(page).filter({ hasText: "Zebra" })).toBeVisible();
});

test("a name still being typed at a reload is kept", async ({ page }) => {
  await open(page);
  await names(page).filter({ hasText: "Physics" }).click();
  await page.keyboard.press("o");
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("Physics retake");
  await page.reload();
  await expect(names(page).filter({ hasText: "Physics retake" })).toBeVisible();
});
