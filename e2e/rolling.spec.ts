import { expect, test, type Page } from "@playwright/test";

// A rolling end (core/horizon.ts): switched from the palette through "Moving the end", kept across a
// reload and a new day, and back to a date. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(`>${text}`);
  await expect(palette(page).locator("li", { hasText: text }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

test("plan end: rolling from the palette, kept, and back to a date", async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await command(page, "Load example: Semester");
  await command(page, "Plan end: rolling");
  const rolling = page.getByRole("checkbox", { name: "Rolling end" });
  const review = page.getByRole("group", { name: "Moving the end" });
  await expect(review).toContainText("Making the end rolling");
  // the keyboard is on its button
  await expect(review.getByRole("button", { name: "Make it rolling" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(review).toHaveCount(0);
  await expect(rolling).toBeChecked();
  const end = page.getByLabel("Horizon end");
  await expect(end).toContainText("2029");
  // saved as rolling, not as a date
  await page.waitForTimeout(1000);
  await page.reload();
  await command(page, "Open Plan settings");
  await expect(rolling).toBeChecked();
  // the views cope with two years
  await command(page, "Open Timeline");
  const days = page.getByRole("grid", { name: "Timeline days" });
  await expect(days.locator('[data-day-index][aria-label^="2027-01-18"]')).toBeVisible({ timeout: 30_000 });
  // only what's in and near sight is drawn; a month far off is one step away
  expect(await days.locator("[data-day-index]").count()).toBeLessThan(150);
  await page.locator('[data-tour="timeline"]').getByLabel("Month", { exact: true }).selectOption("2028-11-01");
  await expect(days.locator('[data-day-index][aria-label^="2028-11-01"]')).toBeInViewport();
  await page.keyboard.press("Control+f");
  await page.getByLabel("Find in this view").fill("prep");
  await expect(days.locator("[data-find-current]")).toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await expect(days.locator("[data-found]:focus")).toBeInViewport();
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", /^2027-01-/);
  await page.keyboard.press("Control+f");
  await page.keyboard.press("Escape");
  await command(page, "Open Calendar");
  const cal = page.getByTestId("calendar-days");
  await expect(cal.locator('[data-day-cell="2027-01-13"]')).toBeInViewport();
  await command(page, "Next month");
  await expect(cal.locator('[data-day-cell="2027-02-01"]')).toBeInViewport();
  await cal.locator('[tabindex="0"]').focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("PageDown");
  await expect(page.locator(":focus")).toHaveAttribute("data-day-cell", /^2028-0[12]-/);
  // Find starts at the first match from today on, drawn or not: from a year away, the plan's first one
  await page.keyboard.press("Control+f");
  await page.getByLabel("Find in this view").fill("IPS");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toContainText("IPS");
  await expect(cal.locator('[data-day-cell="2027-01-20"]').locator(":focus")).toBeInViewport();
  await page.keyboard.press("Control+f");
  await page.keyboard.press("Escape");
  await command(page, "Back to today");
  await expect(cal.locator('[data-day-cell="2027-01-13"]')).toBeInViewport();
  await command(page, "Plan end: fixed date");
  await expect(rolling).not.toBeChecked();
});
