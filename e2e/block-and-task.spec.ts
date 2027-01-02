import { expect, test, type Page } from "@playwright/test";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function open(page: Page) {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await settled(page);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning/i, { timeout: 20_000 });
}
async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await expect(box.getByText(title, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
}
/** what Selection says of the block picked: "Planned today 09:00–13:00 · 4h" */
const thisBlock = (page: Page) => page.getByTestId("selected-state");

test("Today: the block picked is the one ticked, Selection follows it, and again says it's done", async ({ page }) => {
  await open(page);
  const open_ = page.locator('[aria-label="Agenda"] li[data-block]').filter({ has: page.getByRole("button", { name: /^Done:/ }) });
  const count = await open_.count();
  expect(count).toBeGreaterThan(1);
  // Selection open on the first, then the keys go down to a later one: Selection goes with them
  await open_.first().locator("button:not([data-keylist-aside] button)").first().click();
  await expect(thisBlock(page)).toBeVisible();
  const was = await thisBlock(page).textContent();
  await open_.last().locator("button:not([data-keylist-aside] button)").first().focus();
  await expect(thisBlock(page)).not.toHaveText(was!);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  const which = (await thisBlock(page).textContent())!.match(/\d\d:\d\d–\d\d:\d\d/)![0];
  await command(page, "Current block: done");
  await expect(thisBlock(page)).toHaveText(new RegExp(`^Done .*${which}`));
  await settled(page);
  await expect(open_.first()).toBeVisible();
  await command(page, "Current block: done");
  await expect(page.getByTestId("block-note")).toContainText(`${which} is already done`);
  await expect(thisBlock(page)).toHaveText(new RegExp(`^Done .*${which}`));
});

test("Week: the block the keys are on is the one ticked, not the one on now", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByRole("tab", { name: "Week" }).click();
  const block = page.getByTestId("week-view").locator("[data-block-key]").last();
  await block.focus();
  const at = (await block.getAttribute("aria-label"))!.match(/\d\d:\d\d$/)![0];
  await command(page, "Current block: done");
  await settled(page);
  await command(page, "Current block: done");
  await expect(page.getByTestId("block-note")).toContainText(new RegExp(`${at}–.*is already done`));
});
