import { expect, test, type Page } from "@playwright/test";

// A fixed day (a Wednesday) at 10:00, so the example plan and "today" look the same every run
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Mode" })).toBeVisible();
}
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

test("a typed name is saved, and survives a reload", async ({ page }) => {
  await open(page);
  const name = page.getByLabel("Plan name");
  await name.fill("E2E plan");
  await name.blur();
  // saves follow the pause in typing and the store's own debounce
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByLabel("Plan name")).toHaveValue("E2E plan");
});

test("undo and redo", async ({ page }) => {
  await open(page);
  const name = page.getByLabel("Plan name");
  const before = await name.inputValue();
  await name.fill("Changed");
  await name.blur();
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+z");
  await expect(name).toHaveValue(before);
  await page.keyboard.press("Control+Shift+z");
  await expect(name).toHaveValue("Changed");
});

test("Ctrl+K: the search box stays put while results change, and > runs a command", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const box = palette(page).getByLabel("Search tasks");
  await expect(box).toBeFocused();
  const y = async () => (await box.boundingBox())!.y;
  const first = await y();
  await box.fill("zzzz nothing matches");
  expect(await y()).toBe(first);
  await box.fill(">keyboard");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: /Keyboard shortcuts/ })).toBeVisible();
});

test("the palette's tree points at a search without hiding the rest", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+e");
  const tree = palette(page).getByRole("tree");
  await expect(tree).toBeVisible();
  const all = await tree.getByRole("treeitem").count();
  await palette(page).getByLabel("Find in the tree").fill("a");
  await expect(tree.getByRole("treeitem")).toHaveCount(all);
  await expect(palette(page).getByText(/\d+ of \d+/)).toBeVisible();
});

test("add a task from the palette and find it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("E2E check the brakes 30m");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+Enter");
  await palette(page).getByLabel("Search tasks").fill("brakes");
  await expect(palette(page).getByText("E2E check the brakes")).toBeVisible();
});

test("phone width: the app fits without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
