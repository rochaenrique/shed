import { expect, test, type Locator, type Page } from "@playwright/test";
import { projectExample } from "../src/core/examples";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function open(page: Page, edit?: (plan: ReturnType<typeof projectExample>) => void) {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  // the plan with many tasks, one after another
  const plan = projectExample("2026-12-07");
  edit?.(plan);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(plan), log: [] })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await settled(page);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning…/i, { timeout: 20_000 });
}
const today = (page: Page) => page.getByTestId("today-view");
const rows = (page: Page) => today(page).getByRole("list", { name: "The day's list" }).getByRole("listitem");
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test("a day becomes a list, is worked through, and goes back to clock times", async ({ page }) => {
  // a whole day in one go
  test.slow();
  await open(page);
  // how far its blocks take their tasks, on the Timeline day it still is
  const blocks = today(page).locator('[aria-label="Agenda"]').getByTestId("row-progress");
  const percents = today(page).getByRole("button", { name: "How far tasks are as percentages" });
  await expect(blocks.first()).toContainText(/ of .+ left/);
  await percents.click();
  await expect(blocks.first()).toContainText(/^\d+% → \d+%/);
  await shot(page, "timeline-percent");
  await percents.click();
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await settled(page);
  await expect(today(page).getByLabel("Day summary")).toContainText("5h left of about 5h");
  await expect(rows(page).first()).toBeVisible();
  // no clock time in the list
  await expect(today(page).getByRole("list", { name: "The day's list" })).not.toContainText(/\d\d:\d\d/);
  // the first has a heading, and no colour of its own: a background says how far a task is
  await expect(today(page).getByTestId("day-first")).toContainText("First");
  const colour = (i: number) => rows(page).nth(i).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await colour(0)).toBe(await colour(1));
  await shot(page, "list-1");

  // half an hour of the first
  const name = (await rows(page).first().getAttribute("data-task"))!;
  await rows(page).first().getByRole("button", { name: /^Did:/ }).click();
  await shot(page, "list-2-did");
  await rows(page).first().getByRole("button", { name: /^30m/ }).click();
  await settled(page);
  await expect(today(page).getByLabel("Day summary")).toContainText("30m done · 4h30 left of about 5h");

  // how far it is: as time, and as percentages with the switch; the hover says the hours
  const how = today(page).locator(`[data-task="${name}"]`).getByTestId("row-progress");
  await expect(how).toHaveText(/^30m of .+ done$/);
  await today(page).getByRole("button", { name: "How far tasks are as percentages" }).click();
  await expect(how).toHaveText(/^\d+% → \d+%$/);
  await expect(how).toHaveAttribute("title", /^30m of .+ done\. Its time here, .+ takes it to .+ \(\+\d+%\)/);
  await shot(page, "list-7-percent");

  // the second row goes up by its key, that day only
  const second = (await rows(page).nth(1).getAttribute("data-task"))!;
  await rows(page).nth(1).getByRole("button").first().focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(rows(page).first()).toHaveAttribute("data-task", second);
  await expect(today(page).getByRole("button", { name: "Your order" })).toBeVisible();
  // and down again by dragging it: a row has no buttons for that
  await expect(rows(page).first().getByRole("button", { name: /^Move/ })).toHaveCount(0);
  await rows(page).first().dragTo(rows(page).nth(1));
  await expect(rows(page).nth(1)).toHaveAttribute("data-task", second);

  // another task makes room, and what moved can stay
  await today(page).getByRole("button", { name: "Add to today" }).click();
  await shot(page, "list-3-add");
  await page.keyboard.press("Enter");
  await settled(page);
  await shot(page, "list-4-moved");
  const keep = today(page).getByRole("button", { name: /^Keep (it|them) today too/ });
  if (await keep.count()) {
    await keep.click();
    await settled(page);
    await expect(today(page).getByLabel("Day summary")).toContainText(/over/);
  }

  // a tick, taken back
  await today(page).locator(`[data-task="${second}"]`).getByRole("button", { name: /^Done:/ }).click();
  await settled(page);
  await shot(page, "list-5-done");
  await today(page).getByLabel("Completed").getByRole("button", { name: /^Undo/ }).last().click();
  await settled(page);
  await expect(rows(page).filter({ has: page.locator(`xpath=self::*[@data-task="${second}"]`) })).toHaveCount(1);

  // back to clock times: what was logged stays
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a Timeline day" }).click();
  await settled(page);
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await expect(today(page).getByLabel("Day summary")).toContainText("30m done");
  await shot(page, "list-6-timeline");
  expect(name).toBeTruthy();
});

test("a row with a long name: the path above it with its colour, and its time over its buttons", async ({ page }) => {
  await open(page, (plan) => {
    for (const w of plan.work) if (w.parent) w.name = `${w.name}: ask for the reference letter and send the form with it, signed`;
  });
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await settled(page);
  const row = rows(page).first();
  const box = async (l: Locator) => (await l.boundingBox())!;
  const name = await box(row.getByTitle("Open the task"));
  const path = await box(row.locator("[title]").filter({ hasText: /^App/ }).first());
  const dot = await box(row.locator("span.rounded-full").first());
  expect(name.height).toBeGreaterThan(30); // it does wrap
  // the colour is on the path's line, not alone on one above it; the name starts below, at the left, with the width to itself
  expect(Math.abs(dot.y + dot.height / 2 - (path.y + path.height / 2))).toBeLessThan(3);
  expect(name.y).toBeGreaterThan(path.y + path.height - 1);
  expect(Math.abs(name.x - dot.x)).toBeLessThan(2);
  const buttons = await box(row.getByRole("toolbar"));
  expect(name.width).toBeGreaterThan(buttons.width);
  const hours = await box(row.getByText(/^~?\d+(h|m|h\d+)$/));
  expect(buttons.y).toBeGreaterThan(hours.y + hours.height - 4);
});
