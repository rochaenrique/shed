import { expect, test, type Page } from "@playwright/test";

// "Show every block of a task" (DESIGN §8.4): B outlines the current task's blocks in every view; it stays while
// others are selected, . goes on to the next one, Esc turns it off. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");
const layout = (page: Page, name: string) => page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name, exact: true }).click();

test("B shows every block of the task, in Today and in the Week; . goes to the next, Esc turns it off", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await layout(page, "Today");
  const agenda = page.getByRole("list", { name: "Agenda" });
  await agenda.getByRole("button", { name: "Physics" }).first().focus();
  await page.keyboard.press("b");
  const bar = page.getByTestId("mark-bar");
  await expect(bar).toContainText("Physics");
  await expect(page.getByTestId("mark-count")).toContainText(/\d+ blocks?, /);
  const marked = agenda.locator("[data-row][data-marked]");
  const tasks = () => marked.evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLElement).dataset.task))]);
  await expect(marked.first()).toBeVisible();
  const mine = await tasks();
  expect(mine).toHaveLength(1);
  // another task selected: it stays on this one
  await agenda.getByRole("button", { name: "Calculus II" }).first().click();
  await expect(bar).toContainText("Physics");
  expect(await tasks()).toEqual(mine);
  // the next block, and the one after: another day in the end, the same task
  const day = () => marked.first().getAttribute("data-date");
  const first = await day();
  const today = await marked.count();
  await agenda.getByRole("button", { name: "Physics" }).first().focus();
  for (let i = 0; i < today; i++) await page.keyboard.press(".");
  await expect.poll(day).not.toBe(first);
  expect(await tasks()).toEqual(mine);
  // the same marking in the Week
  await layout(page, "Plan");
  await page.getByRole("tab", { name: "Week", exact: true }).click();
  const blocks = page.locator("[data-block-key][data-marked]");
  await expect(blocks.first()).toBeVisible();
  expect(await blocks.evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLElement).dataset.task))])).toEqual(mine);
  // the click opened Calculus II in Selection: the first Esc closes that, the next turns the marking off
  await page.getByRole("button", { name: "Next block" }).focus();
  await page.keyboard.press("Escape");
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(blocks).toHaveCount(0);
});
