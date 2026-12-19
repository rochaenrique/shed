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
  await expect(page.getByText(/^Drawn to /)).toBeVisible({ timeout: 30_000 });
  await command(page, "Plan end: fixed date");
  await expect(rolling).not.toBeChecked();
});
