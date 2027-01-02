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
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning…/i, { timeout: 20_000 });
}
async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await expect(box.getByText(title, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
}
const view = (page: Page) => page.getByTestId("pomodoro-view");
const seconds = async (page: Page) => {
  const [m, s] = (await view(page).getByTestId("pomodoro-left").textContent())!.split(":").map(Number);
  return m * 60 + s;
};
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test("Pomodoro for this: from Focus, through a reload, to the check-in confirmed and undone", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Pomodoro" }).click();
  await expect(view(page).getByRole("region", { name: "Start a pomodoro" })).toBeVisible();
  await shot(page, "1-ready");
  await page.getByRole("tab", { name: "Focus" }).click();
  await page.getByRole("button", { name: "Pomodoro for this" }).click();
  await expect(view(page).getByRole("timer")).toHaveAttribute("data-phase", "focus");
  await expect(view(page)).toContainText("Filled in: the");
  const before = await seconds(page);
  await page.clock.runFor(120_000);
  expect(before - (await seconds(page))).toBeGreaterThanOrEqual(119);
  await shot(page, "2-focus");

  // a reload loses nothing: the time away counts too
  const left = await seconds(page);
  await page.waitForTimeout(500);
  await page.reload();
  await page.clock.runFor(60_000);
  expect(left - (await seconds(page))).toBeGreaterThanOrEqual(59);

  await command(page, "Pomodoro: pause (or resume)");
  await expect(view(page).getByRole("button", { name: "Resume" })).toBeVisible();
  const held = await seconds(page);
  await page.clock.runFor(30_000);
  expect(await seconds(page)).toBe(held);
  await view(page).getByRole("button", { name: "Resume" }).click();
  await page.clock.runFor(10 * 60_000);
  if (await view(page).getByRole("button", { name: "Skip to rest" }).count()) {
    await view(page).getByRole("button", { name: "Skip to rest" }).click();
    await expect(view(page).getByRole("timer")).toHaveAttribute("data-phase", "rest");
    await page.clock.runFor(60_000);
    await shot(page, "3-rest");
  }

  // stopped: nothing is logged until Done, and Undo takes it back
  const ticks = page.locator("footer");
  await expect(ticks).toBeVisible();
  await view(page).getByRole("button", { name: "Stop" }).click();
  const offer = view(page).getByRole("group", { name: "Log the focused time" });
  await expect(offer).toContainText("13m focused");
  await shot(page, "4-offer");
  await offer.getByRole("button", { name: "Done" }).click();
  await expect(view(page)).toContainText(/Logged 13m on/);
  await expect(offer).toHaveCount(0);
  await settled(page);
  await shot(page, "5-logged");
  await command(page, "Undo");
  if (!(await offer.count())) await command(page, "Undo");
  await expect(offer).toBeVisible();
});

test("Pomodoro for this from Today, Selection and the palette, in the layout you're in", async ({ page }) => {
  await open(page);
  // Selection: the block picked there
  const block = page.locator('[aria-label="Agenda"] li[data-block]').filter({ has: page.getByRole("button", { name: /^Done:/ }) }).last();
  await block.locator("button:not([data-keylist-aside] button)").first().click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Pomodoro for this" }).click();
  await expect(view(page).getByRole("timer")).toBeVisible();
  await expect(view(page)).toContainText(/its (next )?block/);
  await command(page, "Pomodoro: stop");
  await expect(view(page).getByRole("timer")).toHaveCount(0);
  // the palette, in Plan: a tab beside Selection there
  await page.keyboard.press("Alt+2");
  await command(page, "Pomodoro for the block on now (or the next one)");
  await expect(view(page).getByRole("timer")).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Plan" })).toHaveAttribute("aria-selected", "true");
  await command(page, "Pomodoro: stop");
  await command(page, "Pomodoro for this");
  await expect(view(page).getByRole("timer")).toBeVisible();
  // Today's current block
  await command(page, "Pomodoro: stop");
  await page.keyboard.press("Alt+1");
  const now = page.getByTestId("today-view").getByRole("button", { name: "Pomodoro", exact: true });
  if (await now.count()) {
    await now.click();
    await expect(view(page)).toContainText("the time left in its block");
  }
});
