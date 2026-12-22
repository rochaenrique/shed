import { expect, test, type Page } from "@playwright/test";

// Keyboard-first views (TODO phase 8b): find in the view you're in, a panel's tabs by number, the Time range
// tab, and titles renamed only when asked. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const layout = (page: Page, name: string) => page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name, exact: true }).click();
const agenda = (page: Page) => page.getByRole("list", { name: "Agenda" });

test("Ctrl+F narrows Today: Enter goes to the first match, Esc clears it", async ({ page }) => {
  await open(page);
  await layout(page, "Today");
  await agenda(page).getByRole("button", { name: "Calculus II" }).first().focus();
  await page.keyboard.press("Control+f");
  const find = page.getByLabel("Find in this view");
  await expect(find).toBeFocused();
  await find.fill("phys");
  await expect(agenda(page).getByRole("button", { name: "Calculus II" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(agenda(page).getByRole("button", { name: "Physics" }).first()).toBeFocused();
  await find.press("Escape");
  await expect(find).toHaveCount(0);
  await expect(agenda(page).getByRole("button", { name: "Calculus II" }).first()).toBeVisible();
});

test("Shift+Up in Today makes a time range in its own tab; Esc drops the preview, then the range, keys kept", async ({ page }) => {
  await open(page);
  await layout(page, "Today");
  const physics = agenda(page).getByRole("button", { name: "Physics" }).first();
  await physics.focus();
  await page.keyboard.press("Shift+ArrowUp");
  const tab = page.getByRole("tab", { name: "Time range" });
  await expect(tab).toBeVisible();
  await expect(agenda(page).getByRole("button", { name: "Calculus II" }).first()).toBeFocused();
  const side = page.getByRole("complementary", { name: "Time range sidebar" });
  await side.getByRole("button", { name: "Clear" }).click();
  await expect(side.getByLabel("Before and after")).toContainText("Calculus II");
  await page.keyboard.press("Escape");
  await expect(side.getByLabel("Slot preview")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tab).toHaveCount(0);
});

test("Ctrl+1 to Ctrl+3 show the focused panel's tabs; Tasks' titles are renamed with F2", async ({ page }) => {
  await open(page);
  await layout(page, "Plan");
  await page.getByRole("tab", { name: "Week" }).click();
  for (const [key, name] of [["3", "Graph"], ["2", "Timeline"], ["1", "Week"]] as const) {
    await page.keyboard.press(`Control+${key}`);
    await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
  }
  const tasks = page.getByRole("tabpanel", { name: "Tasks" });
  await expect(tasks.getByLabel("Name")).toHaveCount(0);
  await tasks.locator("[data-work-name]", { hasText: "Physics" }).focus();
  await page.keyboard.press("F2");
  await tasks.getByLabel("Name").fill("Optics");
  await page.keyboard.press("Escape");
  await expect(tasks.locator("[data-work-name]", { hasText: "Optics" })).toBeFocused();
});
