import { expect, test, type Page } from "@playwright/test";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function open(page: Page, tab: "Today" | "Week" = "Today") {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  if (tab === "Today") await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await settled(page);
}
/** The plan is final: nothing solving or being refined. */
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning/i, { timeout: 20_000 });
}
/** The day's rows as shown: task and times. */
const day = (page: Page) =>
  page.locator('[aria-label="Agenda"] > li[data-row], [aria-label="Agenda"] [data-slot-selected] > li[data-row]').evaluateAll((xs) => xs.map((x) => `${x.getAttribute("data-task") ?? "event"} ${x.querySelector(".tabular-nums")?.textContent}`));
const blocks = (page: Page) => page.locator('[aria-label="Agenda"] li[data-block]').filter({ has: page.getByRole("button", { name: /^Done:/ }) });

async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await expect(box.getByText(title, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
}
const start = (key: string) => Number(key.split("|")[1]);

test("a later block 15m less from Selection, then Undo brings back the same day", async ({ page }) => {
  await open(page);
  const before = await day(page);
  const b = blocks(page).last();
  const key = (await b.getAttribute("data-block"))!;
  await b.locator("button:not([data-keylist-aside] button)").first().click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: /^This block −15m/ }).click();
  await expect(page.getByTestId("block-note")).toContainText("15m shorter");
  await settled(page);
  expect(await day(page)).not.toEqual(before);
  await expect(page.locator(`[data-block="${key}"]`)).toBeVisible();
  await page.getByTestId("block-note").getByRole("button", { name: "Undo" }).click();
  await settled(page);
  expect(await day(page)).toEqual(before);
});

test("$ -15m changes the picked block; Time… reads an end", async ({ page }) => {
  await open(page);
  const b = blocks(page).last();
  const key = (await b.getAttribute("data-block"))!;
  await b.locator("button:not([data-keylist-aside] button)").first().click();
  await page.keyboard.press("Control+k");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill("$-15m");
  await expect(box.getByText(/^This block: until .*15m shorter/)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("block-note")).toContainText("15m shorter");
  await settled(page);
  await page.getByRole("toolbar", { name: "Task actions" }).getByRole("button", { name: /^Time…/ }).click();
  const at = start(key);
  const end = `${String(Math.floor((at + 30) / 60)).padStart(2, "0")}:${String((at + 30) % 60).padStart(2, "0")}`;
  await page.getByLabel("Length", { exact: true }).fill(`until ${end}`);
  await expect(page.getByTestId("block-time-preview")).toContainText(`–${end}, 30m`);
});

test("dragging a block's bottom edge in Today changes its length", async ({ page }) => {
  await open(page);
  const b = blocks(page).last();
  await b.hover();
  const h = b.locator("[data-resize]");
  const at = (await h.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2, at.y - 10, { steps: 4 });
  await expect(h).toContainText("until");
  await page.mouse.up();
  await expect(page.getByTestId("block-note")).toContainText("shorter");
});

for (const later of [false, true])
  test(`the time range ${later ? "on a later day" : "today"}: opening changes nothing; each press is undone exactly; Restore too`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    if (later) {
      await page.getByRole("button", { name: "Next day" }).click();
      await settled(page);
    }
    const before = await day(page);
    const b = blocks(page).last();
    await b.hover();
    await b.getByRole("button", { name: /^Select .* for the time range$/ }).click();
    const side = page.getByRole("complementary", { name: "Time range sidebar" });
    await expect(side.getByRole("list", { name: "In this range" }).getByRole("switch").first()).toBeChecked();
    expect(await day(page)).toEqual(before);
    const undo = side.getByRole("button", { name: "Undo" });

    // no work here, and back by Undo
    await side.getByRole("switch", { name: "No work here" }).click();
    await settled(page);
    expect(await day(page)).not.toEqual(before);
    await undo.click();
    await settled(page);
    expect(await day(page)).toEqual(before);

    // the task there switched off: it has no block in the range; and back
    const on = side.getByRole("list", { name: "In this range" }).getByRole("listitem").first();
    const task = await on.getAttribute("data-range-task");
    await on.getByRole("switch").click();
    await settled(page);
    await expect(page.locator(`[data-slot-selected] [data-task="${task}"]`)).toHaveCount(0);
    await undo.click();
    await settled(page);
    expect(await day(page)).toEqual(before);

    // another task alone (a name), then a second one, then Restore
    await side.getByPlaceholder("Find a task to put here").focus();
    await page.keyboard.press("Enter");
    await settled(page);
    await side.getByRole("list", { name: "In this range" }).getByRole("switch").first().waitFor();
    await side.getByRole("switch", { name: "No work here" }).click();
    await settled(page);
    await side.getByRole("button", { name: "Restore" }).click();
    await settled(page);
    expect(await day(page)).toEqual(before);
  });

test("the current block 30 minutes more, by command", async ({ page }) => {
  await open(page);
  await command(page, "Current block: 30 minutes more");
  // it runs into something, and asks; or there was room, and says so
  await expect(page.getByTestId("block-note").or(page.locator('[data-slot="dialog-content"]'))).toBeVisible();
});
