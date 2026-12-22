import { expect, test, type Page } from "@playwright/test";

// A name is not a plan input (core/relabel.ts): renaming an event shows the new name without planning again.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}

test("renaming an event: the new name at once, and no solve starts", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  await page.getByRole("tab", { name: "Weekly routine", exact: true }).click();
  const grid = page.getByRole("grid", { name: "Week grid" });
  await grid.focus();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Enter");
  const form = page.getByLabel("New time");
  await form.getByText(/An event that only takes the time/).click();
  await form.getByLabel("Title").fill("Gym");
  await form.getByRole("button", { name: "Add" }).click();
  const block = page.locator("[data-event-block]", { hasText: "Gym" });
  await expect(block).toHaveCount(1);
  await block.click();
  // the plan for the added event is in: past the debounce (150 ms), or the status still shows the plan before it
  await page.waitForTimeout(400);
  const state = page.getByTestId("solve-state");
  await expect(state).toHaveText(/(planned|solved) in/, { timeout: 30_000 });
  await expect(page.getByTestId("refining")).toHaveCount(0, { timeout: 30_000 });
  const before = await state.textContent();
  await page.evaluate(() => {
    const w = window as unknown as { __states: string[] };
    w.__states = [];
    new MutationObserver(() => {
      const t = document.querySelector('[data-testid="solve-state"]')?.textContent ?? "";
      if (w.__states.at(-1) !== t) w.__states.push(t);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const title = page.getByRole("tabpanel", { name: "Selection" }).getByLabel("Title");
  await title.click();
  await title.press("End");
  await title.pressSequentially(" session", { delay: 60 });
  await expect(page.locator("[data-event-block]", { hasText: "Gym session" }).first()).toBeVisible();
  // let a debounce (150 ms) pass: a solve would have shown "solving…" and a new time
  await page.waitForTimeout(600);
  const states = await page.evaluate(() => (window as unknown as { __states: string[] }).__states);
  expect(states.filter((t) => /solving/.test(t))).toEqual([]);
  expect(await state.textContent()).toBe(before);
});
