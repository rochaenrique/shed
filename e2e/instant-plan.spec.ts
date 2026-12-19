import { expect, test, type Page } from "@playwright/test";
import { pick } from "./pick";

// Instant plan (planning/speed/README.md §6; Plan settings → Horizon): a change shows a quick plan at once, the
// solver refines it behind ("refining…" in the status bar), and its plan replaces the quick one only when it wins.
const NOW = new Date("2027-01-13T10:00:00");
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(`>${text}`);
  await expect(palette(page).locator("li", { hasText: text }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}
/** from now on: whether "refining…" ever showed, and every solve-state text seen */
async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __refining: boolean; __states: string[] };
    w.__refining = false;
    // the text on screen before the change comes first; what the change brings follows
    w.__states = [document.querySelector('[data-testid="solve-state"]')?.textContent ?? ""];
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="refining"]')) w.__refining = true;
      const t = document.querySelector('[data-testid="solve-state"]')?.textContent ?? "";
      if (t && w.__states.at(-1) !== t) w.__states.push(t);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
const seen = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __refining: boolean; __states: string[] };
    return { refining: w.__refining, states: w.__states };
  });

test("instant plan: a quick plan, refining…, then the final one; off waits for the solver", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await command(page, "Load example: Semester");
  await expect(page.getByTestId("solve-state")).toHaveText(/(planned|solved) in/);
  await expect(page.getByTestId("refining")).toHaveCount(0, { timeout: 30_000 });
  // on by default, in Plan settings
  await command(page, "Open Plan settings");
  const box = page.getByLabel("Instant plan");
  await expect(box).toBeChecked();
  // a change: the quick plan first ("planned in"), "refining…" while the solver works, then it goes
  await watch(page);
  await pick(page, page.getByLabel("Horizon end"), "2027-03-28");
  const move = page.getByRole("button", { name: "Move the end" });
  if (await move.isVisible()) await move.click();
  await expect.poll(async () => (await seen(page)).refining, { timeout: 30_000 }).toBe(true);
  await expect(page.getByTestId("refining")).toHaveCount(0, { timeout: 30_000 });
  const on = await seen(page);
  expect(on.states.slice(1).some((t) => /^planned in/.test(t))).toBe(true);
  // the final plan: the solver's ("solved in") when it won, else the quick one stays ("planned in")
  await expect(page.getByTestId("solve-state")).toHaveText(/^(planned|solved) in/);

  // off, from the palette: a change waits for the solver, nothing refines
  await command(page, "Instant plan: off");
  await expect(box).not.toBeChecked();
  await watch(page);
  await pick(page, page.getByLabel("Horizon end"), "2027-03-21");
  await expect(page.getByTestId("solve-state")).toHaveText(/^solved in/, { timeout: 30_000 });
  const off = await seen(page);
  expect(off.refining).toBe(false);
  expect(off.states.slice(1).some((t) => /^planned in/.test(t))).toBe(false);
  await command(page, "Instant plan: on");
  await expect(box).toBeChecked();
});
