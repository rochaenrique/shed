import { expect, test, type Page } from "@playwright/test";

// The letters a search matched light up: in the palette and with Find in every view that has names. An example plan, on a fixed Wednesday.
const NOW = new Date("2027-01-13T10:00:00");
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });
async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(`>${text}`);
  await expect(palette(page).locator("li", { hasText: text }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

test("the palette and Find in each view light up the letters that match", async ({ page }, info) => {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await command(page, "Load example: Class weeks");
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill("calc");
  await expect(palette(page).locator("mark", { hasText: /^calc$/i }).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("palette.png") });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);
  for (const [view, text] of [["Today", "a"], ["Tasks", "ess"], ["Week", "ess"], ["Weekly routine", "calc"], ["Calendar", "calc"], ["Timeline", "essay"], ["Graph", "essay"]]) {
    await command(page, `Open ${view}`);
    const panel = page.getByRole("tabpanel", { name: view, exact: true });
    await expect(panel).toBeVisible();
    if (view === "Graph") await expect(panel.locator(".react-flow__node").first()).toBeVisible();
    await page.keyboard.press("Control+f");
    await expect(page.getByLabel("Find in this view")).toBeFocused();
    await page.keyboard.type(text);
    await expect(panel.locator("mark", { hasText: new RegExp(`^${text}$`, "i") }).first()).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`${view}.png`) });
    await page.keyboard.press("Escape");
    await expect(panel.locator("mark")).toHaveCount(0);
  }
});
