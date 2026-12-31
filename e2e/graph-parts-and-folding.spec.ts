import { expect, test, type Page } from "@playwright/test";

// Arrows in the Graph that wait for only part of the other, and folding groups in Tasks by key. The App release example, on a fixed Wednesday.
const NOW = new Date("2027-01-13T10:00:00");

const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });
async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(`>${text}`);
  await expect(palette(page).locator("li", { hasText: text }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}
async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await command(page, "Load example: App release");
  await page.keyboard.press("Alt+2");
  await expect(row(page, "Release build")).toBeVisible();
}
const row = (page: Page, name: string) => page.locator("[data-work-name]").filter({ hasText: name });

test("an arrow that waits for only part says how much, and a click on it picks the arrow", async ({ page }, info) => {
  await open(page);
  await row(page, "Release build").click();
  await command(page, "The task waits for only part of the other");
  const ask = page.getByRole("dialog", { name: /Waits for only/ });
  await ask.getByRole("textbox").fill("50%");
  await ask.getByRole("textbox").press("Enter");
  await page.getByRole("tab", { name: "Graph" }).click();
  const graph = page.getByRole("application", { name: "Graph of work" });
  const label = graph.getByText("50%", { exact: true });
  await expect(label).toBeVisible({ timeout: 30000 });
  await expect(label).toHaveAttribute("title", /Release build waits for 50% \(.+\) of Stabilize/);
  await expect(page.getByText("waits for only part of it")).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("graph.png") });
  await label.click();
  await expect(graph.getByRole("button", { name: "Remove this link" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("picked.png") });
  // its × takes the clicks, not the arrow under it
  await graph.getByRole("button", { name: "Remove this link" }).click();
  await expect(label).toHaveCount(0);
});

test("the first click on an arrow picks it, with the graph not focused before", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Graph" }).click();
  const arrow = page.locator('[data-id="after:stab>build"] .react-flow__edge-interaction');
  await expect(arrow).toBeAttached({ timeout: 30000 });
  await page.waitForTimeout(600);
  const at = await arrow.evaluate((el) => {
    const p = el as SVGPathElement;
    const q = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()!);
    return { x: q.x, y: q.y };
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole("button", { name: "Remove this link" })).toBeVisible();
});

test("C folds the task's group and opens it again, Shift+C every group", async ({ page }, info) => {
  await open(page);
  await row(page, "Stabilize").focus();
  const all = await page.locator("[data-work-name]").count();
  await page.keyboard.press("c");
  const one = await page.locator("[data-work-name]").count();
  expect(one).toBeLessThan(all);
  await expect(row(page, "Stabilize")).toBeFocused();
  await page.keyboard.press("c");
  await expect(page.locator("[data-work-name]")).toHaveCount(all);
  await page.keyboard.press("Shift+C");
  expect(await page.locator("[data-work-name]").count()).toBeLessThan(one);
  await page.screenshot({ path: info.outputPath("folded.png") });
  await page.keyboard.press("Shift+C");
  await expect(page.locator("[data-work-name]")).toHaveCount(all);
});

test("what a task waits for is a table: several rows picked, one amount for all of them, one Undo", async ({ page }, info) => {
  await open(page);
  await row(page, "Release build").click();
  await command(page, "Waits for: pick every row");
  const table = page.getByRole("table", { name: "Waits for" });
  await expect(table).toBeVisible();
  // more to wait for, from the shared picker
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const picker = page.getByRole("dialog", { name: /waits for…/ });
  for (const name of ["Login", "Offline mode"]) {
    await picker.getByLabel("Search tasks").fill(name);
    await page.waitForTimeout(200);
    await page.keyboard.press("Enter");
  }
  await picker.getByRole("button", { name: "Done" }).click();
  const rows = table.getByRole("row");
  const n = await rows.count();
  expect(n).toBeGreaterThan(2);
  await rows.first().locator("[data-row-pick]").click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("5");
  await page.keyboard.type("0%");
  await page.screenshot({ path: info.outputPath("typing.png") });
  await page.keyboard.press("Enter");
  await expect(table.getByRole("button", { name: /How much of .*\(50%\)/ })).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("table.png") });
  await page.keyboard.press("Control+z");
  await expect(table.getByRole("button", { name: /How much of .*\(50%\)/ })).toHaveCount(0);
  await expect(rows).toHaveCount(n);
  await command(page, "Waits for: stop waiting for the picked ones");
  await expect(rows).toHaveCount(n - 2);
});
