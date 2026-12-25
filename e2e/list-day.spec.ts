import { expect, test, type Page } from "@playwright/test";

// List days on a phone (DESIGN.md, "List days and the timer"): the example plan, which starts the Monday after it is made;
// then it's that week's Wednesday, 10:00
const MADE = new Date("2027-01-13T10:00:00");
const NOW = new Date("2027-01-20T10:00:00");
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function listDay(page: Page, hours = "8h") {
  await page.clock.install({ time: MADE });
  await page.goto("/");
  await expect(page.getByTestId("today-view")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.clock.setSystemTime(NOW);
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Today/ })).toBeVisible();
  await page.getByTestId("day-kind").tap();
  await page.getByRole("button", { name: /Make it a List day/ }).tap();
  await page.getByLabel("Hours", { exact: true }).fill(hours);
  await page.getByRole("button", { name: "Make it a list" }).tap();
  await expect(rows(page).first()).toBeVisible({ timeout: 20_000 });
}
const rows = (page: Page) => page.getByRole("list", { name: "The day's list" }).locator("[data-task]");
/** another task on it, the first that is offered */
async function addOne(page: Page) {
  const n = await rows(page).count();
  await page.getByRole("button", { name: "Add to today" }).tap();
  await page.getByRole("group", { name: "Add to the day" }).getByRole("button", { name: /Physics/ }).tap();
  await expect(rows(page)).toHaveCount(n + 1, { timeout: 20_000 });
}
const card = (page: Page) => page.getByTestId("timer");
/** nothing sticks out at the side */
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a day becomes a list with its hours; a tick logs the task, and it survives a reload", async ({ page }) => {
  await listDay(page);
  await addOne(page);
  await expect(page.getByRole("list", { name: "Agenda" })).toHaveCount(0);
  await expect(page.getByLabel("Day summary")).toContainText("about 8h");
  expect(await fits(page)).toBe(true);
  const first = await rows(page).first().getAttribute("data-task");
  await rows(page).first().getByRole("button", { name: /^Done:/ }).tap();
  await expect(page.getByLabel("Completed")).toContainText("Undo");
  await expect(rows(page).first()).not.toHaveAttribute("data-task", first!);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByLabel("Completed")).toContainText("Undo", { timeout: 20_000 });
  await page.getByTestId("day-kind").tap();
  await page.getByRole("button", { name: "Make it a Timeline day" }).tap();
  await expect(page.getByRole("list", { name: "Agenda" })).toBeVisible();
});

test("a task's actions show when it is tapped, one task at a time, large enough for a thumb", async ({ page }) => {
  await listDay(page);
  await addOne(page);
  await expect(page.getByLabel("Catch up")).toHaveCount(0);
  const bars = page.getByRole("toolbar", { name: /^Actions for/ });
  const more = page.getByRole("button", { name: /^What to do with/ });
  await more.first().tap();
  await expect(bars).toHaveCount(1);
  expect((await bars.getByRole("button", { name: /^Did:/ }).boundingBox())!.height).toBeGreaterThanOrEqual(40);
  expect(await fits(page)).toBe(true);
  await more.nth(1).tap();
  await expect(bars).toHaveCount(1);
  await more.nth(1).tap();
  await expect(bars).toHaveCount(0);
  // part of it, by a length
  await more.first().tap();
  await bars.getByRole("button", { name: /^Did:/ }).tap();
  await page.getByRole("form", { name: "How long" }).getByLabel("Time spent").fill("20m");
  await page.getByRole("button", { name: "Log 20m" }).tap();
  await expect(page.getByLabel("Completed")).toContainText("20m");
});

test("the timer: started on a task, in sight from other views, and its time logged where it went", async ({ page }) => {
  await listDay(page);
  await page.getByRole("button", { name: "Start", exact: true }).tap();
  await expect(card(page)).toBeVisible();
  await page.clock.fastForward("25:00");
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Review" }).tap();
  await expect(page.getByTestId("timer-strip")).toContainText("25");
  await page.getByTestId("timer-strip").getByRole("button", { name: "Stop the timer" }).tap();
  await page.getByTestId("timer-stopped").getByRole("button", { name: /^Log 25m/ }).tap();
  await expect(page.getByLabel("Completed")).toContainText("25m");
});

test("Focus shows the first of the list; the week lists the day over its hours", async ({ page }) => {
  await listDay(page);
  await page.getByRole("switch", { name: "Focus" }).tap();
  await expect(page.getByLabel("Do now")).toBeVisible();
  await page.getByRole("switch", { name: "Focus" }).tap();
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Plan" }).tap();
  await page.getByRole("tab", { name: "Calendar" }).click();
  await expect(page.getByTestId("week-lists")).toContainText("List day");
});
