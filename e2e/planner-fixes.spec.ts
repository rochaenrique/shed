import { expect, test, type Page } from "@playwright/test";

// Bugs found by using the app (22 Dec 2026), in the parts only a browser shows: where things land and what has the keys.
async function open(page: Page) {
  await page.clock.install({ time: new Date("2027-01-13T10:00:00") });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}

test("Weekly routine: the first click opens the event, the first drag lands where it was drawn", async ({ page }) => {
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

  // nothing in the grid has had the keys yet: the click's own focus must not move what is under the mouse
  await page.waitForTimeout(700);
  await page.reload();
  await block.click();
  await expect(page.getByRole("tabpanel", { name: "Selection" }).getByLabel("Title")).toHaveValue("Gym");
  await expect(page.locator("[data-grid-cursor]")).toHaveCount(0);

  await page.reload();
  await expect(block).toHaveCount(1);
  // Saturday, 12:00 to 13:30: from the hours' own labels
  const at = async (hour: string) => (await grid.getByText(hour, { exact: true }).boundingBox())!;
  const sat = (await page.getByText("Sat", { exact: true }).last().boundingBox())!;
  const [a, b] = [await at("12:00"), await at("13:00")];
  const hour = b.y - a.y;
  // a label sits just under its line
  const top = a.y;
  await page.mouse.move(sat.x + sat.width / 2, top + hour * 0.25);
  await page.mouse.down();
  await page.mouse.move(sat.x + sat.width / 2, top + hour * 1.25, { steps: 5 });
  await page.mouse.up();
  await expect(form.getByText("12:00", { exact: true })).toBeVisible();
});

test("Tasks: marking a row done, with done hidden, gives the keys to the next row", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  const rows = page.locator('[aria-label="Projects"] button[data-work-name]');
  await expect(rows.first()).toBeVisible();
  const names = await rows.allInnerTexts();
  // a task whose next row is another one of its group
  const i = 1;
  await rows.nth(i).focus();
  await page.keyboard.press("d");
  await expect(rows).toHaveCount(names.length - 1);
  await expect(rows.nth(i)).toBeFocused();
  await expect(rows.nth(i)).toHaveText(names[i + 1]);
});

test("a pick in Browse… from a date field gives the keys back to the field", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  await page.getByRole("tab", { name: "Calendar", exact: true }).click();
  await page.getByPlaceholder(/Type a change/).fill("exam Jan 28 Final");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Done: /)).toBeVisible();
  await page.keyboard.press("Alt+2");
  const rows = page.locator('[aria-label="Projects"] button[data-work-name]');
  await rows.nth(1).focus();
  await page.keyboard.press("o");
  const deadline = page.getByRole("tabpanel", { name: "Selection" }).getByLabel("Deadline", { exact: true });
  await deadline.click();
  await page.keyboard.press("F4");
  const list = page.getByRole("listbox", { name: "Events and markers" });
  await expect(list.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(deadline).toBeFocused();
});
