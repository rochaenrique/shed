import { expect, test, type Page } from "@playwright/test";
import { pick } from "./pick";

// Far days by week (coarse.ts, Plan settings → Horizon): the setting, a long end, a summed far task's
// block and what can be done to it. The Semester example (weekly classes that make prep and review),
// on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(`>${text}`);
  await expect(palette(page).locator("li", { hasText: text }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

test("far days by week: set from the palette, shown in Plan settings", async ({ page }) => {
  await open(page);
  await command(page, "Open Plan settings");
  const select = page.getByLabel("Far days by week");
  await expect(select).toHaveValue("auto");
  await command(page, "Far days by week: always");
  await expect(select).toHaveValue("always");
  await expect(page.getByTestId("far-days-state")).toHaveText(/On for this plan/);
  await command(page, "Far days by week: off");
  await expect(select).toHaveValue("off");
  await select.selectOption("auto");
  await expect(select).toHaveValue("auto");
});

test("a long end: far weeks are rough, a summed task's block acts on one occurrence", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await command(page, "Load example: Semester");
  await command(page, "Open Plan settings");
  // months out: Auto turns far days by week on
  await pick(page, page.getByLabel("Horizon end"), "2027-05-30");
  const move = page.getByRole("button", { name: "Move the end" });
  if (await move.isVisible()) await move.click();
  await expect(page.getByTestId("far-days-state")).toHaveText(/On for this plan/);
  await command(page, "Open Week");
  const week = page.getByRole("button", { name: "Next week" });
  for (let i = 0; i < 10; i++) await week.click();
  // far days' blocks: rough, and some are a week's occurrences summed
  const summed = page.locator("[data-rough]", { hasText: / · (once|\d+ times), / }).first();
  await expect(summed).toBeVisible({ timeout: 30_000 });
  await summed.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("summed-note")).toContainText(/occurrences?, ~/);
  const actions = page.getByRole("group", { name: "This block" });
  await expect(actions.getByRole("button", { name: /^Finish the one due/ })).toBeVisible();
  const remove = actions.getByRole("button", { name: /^Remove the one due/ });
  const n = Number((await page.getByTestId("summed-note").textContent())!.match(/(\d+) occurrence/)![1]);
  await remove.click();
  // that one is gone from the summed task; the rest are still summed (or the block went with it)
  await expect
    .poll(async () => {
      const t = await page.getByTestId("summed-note").textContent({ timeout: 1000 }).catch(() => null);
      return t === null ? n - 1 : Number(t.match(/(\d+) occurrence/)?.[1] ?? n);
    }, { timeout: 30_000 })
    .toBe(n - 1);
});
