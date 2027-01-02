import { expect, test, type Page } from "@playwright/test";
import { projectExample } from "../src/core/examples";
import { createTree } from "../src/core/history";
import { entry } from "../src/core/log";
import { exportPlanJSON } from "../src/core/plan-file";

/** The example with a project of 46 hours, 22 of them done; opened on its first day. */
async function open(page: Page) {
  await page.clock.install({ time: new Date("2026-12-07T10:05:00") });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  const log = [["audit", 6], ["login", 4], ["search", 5], ["offline", 6], ["settings", 1]].map(([workId, hours]) => entry({ kind: "checkin", workId: String(workId), date: "2026-12-04", hours: Number(hours), block: "day", outcome: "done" }));
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(projectExample("2026-12-07")), log })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
}
/** Drawn by its worker; a machine with no graphics (CI) may have no WebGL 2, and then it says so. */
const drawn = (page: Page, place: string) => (process.env.CI ? page.locator('[data-testid="garage"][data-drawn], [data-testid="garage-failed"]').first() : page.locator(`[data-testid="garage"][data-place="${place}"][data-drawn]`));
/** A project's picture, in its panel. */
async function pick(page: Page, name: string) {
  await page.getByRole("button", { name: /^Picture:/ }).click();
  await page.getByRole("radiogroup", { name: "Progress animation" }).getByRole("radio", { name, exact: true }).click();
}
test("a project gets a car, which shows in its panel and behind Focus, large, and off", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  const here = page.getByTestId("today-view").getByTestId("progress-animation");
  await expect(here).toHaveCount(0);

  await page.keyboard.press("Control+k");
  await page.getByLabel("Search tasks").fill(">project of Audit");
  await page.getByText("Open the task's project: Audit").click({ timeout: 10_000 });
  await pick(page, "Car");
  await expect(drawn(page, "project")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  // the day's list has none: it is behind Focus
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await expect(here).toHaveCount(0);
  // Focus has the day's own, until the project is picked
  await page.getByRole("tab", { name: "Focus" }).click();
  await expect(drawn(page, "focus")).toBeVisible({ timeout: 30_000 });
  await expect(here).toContainText("Today· 0% · Bare shell");
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search tasks").fill(">project of Audit");
  await page.getByText("Open the task's project: Audit").click({ timeout: 10_000 });
  await page.getByRole("button", { name: "Show it in Focus" }).click();
  await expect(page.getByRole("button", { name: "Show the day in Focus again" })).toBeVisible();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await expect(drawn(page, "focus")).toBeVisible({ timeout: 30_000 });
  await expect(here).toContainText("47% · Panels and wheels");

  await here.getByRole("button", { name: "Open it large" }).click();
  const large = page.getByTestId("garage-large");
  await expect(large).toBeVisible();
  await expect(drawn(page, "large")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(large).toHaveCount(0);

  // a command opens it walking
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("shed:menu", { detail: "garage-walk" })));
  if (process.env.CI) await expect(large).toBeVisible();
  else await expect(large.getByRole("button", { name: "Stop walking" })).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  if (!process.env.CI) await expect(large.getByRole("button", { name: "Walk around" })).toBeVisible();
  if (await large.count()) await page.keyboard.press("Escape");
  await expect(large).toHaveCount(0);

  // it dims under what is used, and Focus can be without it
  const used = page.locator("[data-used]");
  await page.getByRole("region", { name: "Focus", exact: true }).getByRole("button", { name: "Done" }).hover();
  await expect(used).toHaveCount(1);
  await page.mouse.move(5, 5);
  await page.clock.runFor(5000);
  await expect(used).toHaveCount(0);
  await page.getByRole("button", { name: "Picture behind Focus" }).click();
  await expect(page.getByTestId("today-view").getByTestId("garage")).toHaveCount(0);
  await expect(here).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Focus", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
test("a List day has a car of its own hours behind Focus, with no project asked for one", async ({ page }) => {
  test.slow();
  await open(page);
  const today = page.getByTestId("today-view");
  await today.getByTestId("day-kind").click();
  await today.getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await expect(today.getByRole("list", { name: "The day's list" })).toBeVisible();
  await page.getByRole("tab", { name: "Focus" }).click();
  await expect(drawn(page, "focus")).toBeVisible({ timeout: 30_000 });
  const here = today.getByTestId("progress-animation");
  await expect(here).toContainText("Today· 0% · Bare shell");
  const card = today.getByRole("region", { name: "Do now" });
  // an hour and a half of the five
  await card.getByRole("button", { name: "Did…" }).click();
  await page.getByLabel("Time spent").fill("1h30");
  await page.keyboard.press("Enter");
  await expect(here).toContainText("30% · Engine in");
  await here.getByRole("button", { name: "Open it large" }).click();
  await expect(page.getByTestId("garage-large")).toContainText("30% · Engine in");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("garage-large")).toHaveCount(0);
  // what was logged plays first, and nothing dims it; then using the card does
  await expect(async () => {
    await card.getByRole("button", { name: "Done" }).hover();
    await card.getByRole("button", { name: "Not now" }).hover();
    await expect(page.locator("[data-used]")).toHaveCount(1, { timeout: 500 });
  }).toPass({ timeout: 40_000 });
  await page.getByRole("button", { name: "Picture behind Focus" }).click();
  await expect(today.getByTestId("garage")).toHaveCount(0);
  await expect(card).toBeVisible();
});
test("what is logged plays in the corner when no picture is in sight, and goes by itself", async ({ page }) => {
  test.slow();
  await open(page);
  const corner = page.getByTestId("progress-corner");
  const log = () => page.evaluate(() => window.dispatchEvent(new CustomEvent("shed:menu", { detail: "block-done" })));
  await expect(corner).toHaveCount(0);
  await log();
  if (!process.env.CI) {
    await expect(corner).toBeVisible();
    await expect(corner).toContainText("Today· ");
    await expect(corner.locator('[data-testid="garage"][data-drawn]')).toBeVisible({ timeout: 30_000 });
  }
  // the page's clock is the test's own
  await expect(async () => {
    await page.clock.runFor(1000);
    await expect(corner).toHaveCount(0, { timeout: 100 });
  }).toPass({ timeout: 40_000 });

  // off: a log moves the day on and nothing comes up
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("shed:menu", { detail: "animation-corner-off" })));
  await log();
  await page.waitForTimeout(500);
  await expect(corner).toHaveCount(0);
});

test("a project can have any of the drawings, and the day one of its own", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search tasks").fill(">project of Audit");
  await page.getByText("Open the task's project: Audit").click({ timeout: 10_000 });
  for (const [name, id] of [["Man in the clock", "man"], ["Moon over the lake", "moon"], ["Sundial", "sundial"], ["Samaúma", "samauma"], ["Fig", "fig"]]) {
    await pick(page, name);
    await expect(page.locator(`[data-testid="drawing"][data-drawing="${id}"][data-drawn]`)).toBeVisible({ timeout: 30_000 });
  }
  await page.getByRole("button", { name: "Open it large" }).click();
  const large = page.getByTestId("drawing-large");
  await expect(large.locator("[data-drawn]")).toBeVisible({ timeout: 30_000 });
  await expect(large).toContainText("47%");
  await page.keyboard.press("Escape");
  await expect(large).toHaveCount(0);

  // the day's own, by a command
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("shed:menu", { detail: "animation-day-moon" })));
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await page.getByRole("tab", { name: "Focus" }).click();
  await expect(page.locator('[data-testid="drawing"][data-place="focus"][data-drawing="moon"][data-drawn]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("today-view").getByTestId("progress-animation")).toContainText("Today· 0%");
  expect(errors).toEqual([]);
});
