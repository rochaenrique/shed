import { expect, test, type Page } from "@playwright/test";

const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning…/i, { timeout: 20_000 });
}
/** A command by its name, from the palette. */
async function command(page: Page, name: string) {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(`>${name}`);
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
}

test("someone new says how many hours a day, adds tasks and gets a list, with no routine asked for", async ({ page }) => {
  test.slow();
  await page.clock.install({ time: new Date("2026-12-07T10:05:00") });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, "hours-0-first");
  await command(page, "New plan: just hours");
  await page.getByLabel("Hours a day", { exact: true }).fill("2h");
  await shot(page, "hours-1-ask");
  await page.keyboard.press("Enter");
  await settled(page);
  await shot(page, "hours-2-empty");
  const today = page.getByTestId("today-view");
  await expect(today.getByTestId("day-kind")).toContainText("List day");
  // the first from the empty day, the others from "Add to today"
  await today.getByRole("button", { name: "Add the first one" }).click();
  for (const line of ["Write the letter 1h", "Fix the bike 3h", "Call the bank"]) {
    const box = today.getByLabel("Task to add");
    if (!(await box.count())) await today.getByRole("button", { name: "Add to today" }).click();
    await box.fill(line);
    await shot(page, `hours-add-${line.slice(0, 4)}`);
    await box.press("Enter");
    await settled(page);
  }
  await shot(page, "hours-3-list");
  const rows = today.getByRole("list", { name: "The day's list" }).getByRole("listitem");
  for (const name of ["Write the letter", "Fix the bike", "Call the bank"]) await expect(rows.filter({ hasText: name })).toHaveCount(1);
  await expect(today.getByLabel("Day summary")).toContainText("2h left of about 2h");
  await expect(today).not.toContainText(/\d\d:\d\d–/);
});

test("the Holiday example: an event takes nothing of a day's hours, until it's told to", async ({ page }) => {
  test.slow();
  await page.clock.install({ time: new Date("2026-12-07T10:05:00") });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await command(page, "Load example: Holiday");
  await settled(page);
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  const today = page.getByTestId("today-view");
  await expect(today.getByLabel("Day summary")).toContainText("left of about 3h");
  await shot(page, "holiday-1");
  for (let i = 0; i < 3; i++) await today.getByRole("button", { name: "Next day" }).click();
  await settled(page);
  await expect(today.getByLabel("Day summary")).toContainText("about 3h");
  await shot(page, "holiday-2");
  await today.getByRole("button", { name: "Takes time from the day…" }).click();
  await page.getByLabel("Takes", { exact: true }).fill("30m");
  await page.keyboard.press("Enter");
  await settled(page);
  await expect(today).toContainText("takes 30m of the day");
  await expect(today.getByLabel("Day summary")).toContainText("about 2h30");
  await shot(page, "holiday-3");
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Setup" }).click();
  await page.waitForTimeout(800);
  await command(page, "Open Calendar");
  await page.waitForTimeout(800);
  await shot(page, "holiday-4-calendar");
  await command(page, "Open Week");
  await page.waitForTimeout(800);
  await shot(page, "holiday-5-week");
});
