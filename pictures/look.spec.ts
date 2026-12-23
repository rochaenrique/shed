import { expect, test, type Page } from "@playwright/test";
import { EXAMPLES } from "../src/core/examples";

// Every layout with every example plan, on the same Wednesday: the same pixels as before.
async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await page.waitForTimeout(250);
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning(?! from today)/i, { timeout: 30_000 });
}

for (const x of EXAMPLES)
  test(x.label, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 950 });
    await page.addInitScript(() => localStorage.setItem("shed.tutorialPrompt", "dismissed"));
    await page.clock.setFixedTime(new Date("2026-12-09T10:05:00"));
    await page.goto("/");
    await expect(page.getByTestId("solve-state")).toHaveText(/(planned|solved) in/);
    await command(page, `Load example: ${x.label}`);
    // the examples start the Monday after: a Wednesday inside the plan
    await page.waitForTimeout(1000);
    await page.clock.setFixedTime(new Date("2026-12-16T10:05:00"));
    await page.reload();
    await settled(page);
    // how long the plan took isn't the same twice, nor as wide
    await page.addStyleTag({ content: "[data-testid=solve-state] { display: none !important }" });
    for (const [i, name] of ["today", "plan", "setup", "review"].entries()) {
      await page.keyboard.press(`Alt+${i + 1}`);
      await settled(page);
      await expect.soft(page).toHaveScreenshot(`${x.id}-${name}.png`);
    }
  });
