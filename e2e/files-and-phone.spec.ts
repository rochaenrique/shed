import { expect, test, type Page } from "@playwright/test";

const NOW = new Date("2027-01-13T10:00:00");
async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });
async function run(page: Page, command: string) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(`>${command}`);
  await page.keyboard.press("Enter");
}

test("a plan exported and imported again is the same plan, with its name", async ({ page, browser }) => {
  await open(page);
  const name = page.getByLabel("Plan name");
  await name.fill("There and back");
  await name.blur();
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("E2E pack the boxes 45m");
  await page.keyboard.press("Enter");
  // add mode goes on; Esc leaves it
  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);
  const saving = page.waitForEvent("download");
  await run(page, "export the plan");
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/\.shed\.json$/);

  // another browser, with nothing of it
  const other = await (await browser.newContext()).newPage();
  await open(other);
  await expect(other.getByLabel("Plan name")).not.toHaveValue("There and back");
  const choosing = other.waitForEvent("filechooser");
  await run(other, "import a plan");
  await (await choosing).setFiles(await file.path());
  // it's another plan: asked before it takes the place of the one open
  await other.getByRole("button", { name: "Open", exact: true }).click();
  await expect(other.getByLabel("Plan name")).toHaveValue("There and back");
  await other.keyboard.press("Control+k");
  await palette(other).getByLabel("Search tasks").fill("pack the boxes");
  await expect(palette(other).getByText("E2E pack the boxes")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test("a time range opens within the screen, and its buttons can be reached", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: /New time range/ }).click();
    const sheet = page.locator("[data-slot-sheet]");
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    expect(box.y + box.height).toBeLessThanOrEqual(845);
    for (const b of await sheet.getByRole("button").all()) {
      if (!(await b.isVisible())) continue;
      const r = (await b.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(391);
    }
  });
  test("a task opened from Today fits, with no sideways scrolling", async ({ page }) => {
    await open(page);
    await page.getByRole("list", { name: "Agenda" }).getByRole("button", { name: /Calculus/ }).first().click();
    // one panel at a time: what is selected is in its tab
    await page.getByRole("tab", { name: "Selection" }).click();
    const editor = page.getByRole("region", { name: /^Edit Calculus/ });
    await expect(editor).toBeVisible();
    const box = (await editor.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
  test("adding a task: the options stay inside the box, which scrolls", async ({ page }) => {
    await open(page);
    await page.keyboard.press("Control+k");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.type("Call the bank 30m due fri");
    const button = palette(page).getByRole("button", { name: "Tomorrow" });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(36);
    const [inner, shown] = await palette(page).evaluate((el) => [getComputedStyle(el).overflowY, el.getBoundingClientRect().bottom <= window.innerHeight] as const);
    expect(inner).toBe("auto");
    expect(shown).toBe(true);
  });
});
