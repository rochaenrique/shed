import { expect, test, type Page } from "@playwright/test";

// A fixed day (a Wednesday) at 10:00, so the example plan and "today" look the same every run
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

test("a typed name is saved, and survives a reload", async ({ page }) => {
  await open(page);
  const name = page.getByLabel("Plan name");
  await name.fill("E2E plan");
  await name.blur();
  // saves follow the pause in typing and the store's own debounce
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByLabel("Plan name")).toHaveValue("E2E plan");
});

test("undo and redo", async ({ page }) => {
  await open(page);
  const name = page.getByLabel("Plan name");
  const before = await name.inputValue();
  await name.fill("Changed");
  await name.blur();
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+z");
  await expect(name).toHaveValue(before);
  await page.keyboard.press("Control+Shift+z");
  await expect(name).toHaveValue("Changed");
});

test("Ctrl+K: the search box stays put while results change, and > runs a command", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const box = palette(page).getByLabel("Search tasks");
  await expect(box).toBeFocused();
  // the dialog slides in: measure once it has stopped
  await palette(page).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const y = async () => (await box.boundingBox())!.y;
  const first = await y();
  await box.fill("zzzz nothing matches");
  expect(await y()).toBeCloseTo(first, 0);
  await box.fill(">keyboard");
  await page.keyboard.press("Enter");
  // Keyboard shortcuts is a view, in a panel
  await expect(page.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible();
});

test("the palette's tree points at a search without hiding the rest", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+e");
  const tree = palette(page).getByRole("tree");
  await expect(tree).toBeVisible();
  const all = await tree.getByRole("treeitem").count();
  await palette(page).getByLabel("Find in the tree").fill("a");
  await expect(tree.getByRole("treeitem")).toHaveCount(all);
  await expect(palette(page).getByText(/\d+ of \d+/)).toBeVisible();
});

test("add a task from the palette and find it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("E2E check the brakes 30m");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+Enter");
  await palette(page).getByLabel("Search tasks").fill("brakes");
  await expect(palette(page).getByRole("button", { name: "E2E check the brakes", exact: true })).toBeVisible();
});

test("phone width: the app fits without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("F2 renames the task the palette points at", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill("physics");
  await expect(palette(page).locator("li", { hasText: /physics/i }).first()).toBeVisible();
  await page.keyboard.press("F2");
  // its name field (the row in Projects when it shows, else its panel), the name selected: typing replaces it
  const name = page.locator('[data-work-name]:focus, [data-task-name]:focus');
  await expect(name).toHaveValue("Physics");
  await page.keyboard.type("Renamed by F2");
  await expect(name).toHaveValue("Renamed by F2");
});

test("a long name in the task's panel shows whole: it wraps, below the panel's buttons", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill("physics");
  await page.keyboard.press("Enter");
  const name = page.locator("[data-task-name]");
  await expect(name).toBeVisible();
  const one = (await name.boundingBox())!.height;
  const long = "Prepare questions for the international office about the exchange, the courses and the rooms";
  await name.fill(long);
  await name.press("Enter");
  await expect(name).toHaveValue(long);
  expect((await name.boundingBox())!.height).toBeGreaterThan(one * 1.5);
  expect(await name.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth)).toBe(true);
  const close = (await page.getByRole("region", { name: /^Edit / }).getByRole("button", { name: "Close", exact: true }).boundingBox())!;
  expect((await name.boundingBox())!.y).toBeGreaterThanOrEqual(close.y + close.height - 1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});

test("single-letter keys work when no text box has focus (D: done, Delete)", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill("physics");
  await page.keyboard.press("Enter");
  const name = page.locator("[data-task-name]");
  await expect(name).toBeVisible();
  const task = await name.inputValue();
  // typed in a field, "d" is just a letter
  await name.press("End");
  await name.press("d");
  await expect(name).toHaveValue(`${task}d`);
  await name.press("Backspace");
  await name.blur();
  await page.keyboard.press("d");
  // done: the panel offers to reopen it
  await expect(page.getByRole("button", { name: "Reopen the task" })).toBeVisible();
  // Delete: a task with no parts goes at once, and Ctrl+Z brings it back
  await page.keyboard.press("Delete");
  await expect(page.locator("[data-task-name]")).toHaveCount(0);
  // (it's done, so the palette looks in All, not Open)
  const find = async () => {
    await page.keyboard.press("Control+k");
    await palette(page).getByRole("tab", { name: "All" }).click();
    await palette(page).getByLabel("Search tasks").fill(task);
  };
  await find();
  await expect(palette(page).getByText(/No tasks match/)).toBeVisible();
  await page.keyboard.press("Escape");
  // closed, so Ctrl+Z isn't the search box's own undo
  await expect(palette(page)).toBeHidden();
  await page.keyboard.press("Control+z");
  await find();
  await expect(palette(page).getByText(/No tasks match/)).toHaveCount(0);
});

test("Ctrl+Shift+P opens straight into commands", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+Shift+P");
  await expect(palette(page).getByLabel("Search tasks")).toHaveValue(">");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await expect(palette(page).getByLabel("Search tasks")).toHaveValue("");
});

test("Today's time range: a selected block opens the sidebar, No work here applies at once and the range stays", async ({ page }) => {
  await open(page);
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  // the example plan starts after the pinned date, so Today shows its first day: select a block there
  // each block has its own select box (shown on hover)
  await page.getByRole("list", { name: "Agenda" }).locator("li").first().hover();
  await page.getByRole("button", { name: /^Select .* for the time range$/ }).first().click();
  const side = page.getByRole("complementary", { name: "Time range sidebar" });
  await expect(side).toBeVisible();
  await side.getByRole("switch", { name: "No work here" }).click();
  // nothing to confirm, and still open
  await expect(side.getByRole("list", { name: "In this range" })).toContainText("No work is planned here");
  await side.getByRole("button", { name: "Close the time range" }).click();
  // the Time range tab goes with the range; the range stays grouped under the agenda, so it can be taken back
  await expect(page.getByRole("tab", { name: "Time range" })).toHaveCount(0);
  await page.getByTestId("today-more").locator("summary").click();
  await expect(page.getByRole("button", { name: /Take back the time range/ })).toBeVisible();
});

test("Emacs keys in a text box: kill, yank, the box's own undo, Alt+X for commands", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("shed.textKeys", "emacs"));
  await open(page);
  await page.keyboard.press("Control+k");
  const box = palette(page).getByLabel("Search tasks");
  await box.fill("calculus physics");
  // Ctrl+A to the start, Alt+D kills the first word, Ctrl+E to the end, Ctrl+Y puts it back
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Alt+d");
  await expect(box).toHaveValue(" physics");
  await page.keyboard.press("Control+e");
  await page.keyboard.press("Control+y");
  await expect(box).toHaveValue(" physicscalculus");
  // the browser's own undo inside the box takes the yank back
  await page.keyboard.press("Control+z");
  await expect(box).toHaveValue(" physics");
  // Ctrl+K kills the line here, it doesn't close or reopen the palette
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+k");
  await expect(box).toHaveValue("");
  await expect(palette(page)).toBeVisible();
  // Alt+X opens commands from a text box
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
  await page.keyboard.press("Alt+x");
  await expect(palette(page).getByLabel("Search tasks")).toHaveValue(">");
});

test("Alt+1–4 switch the layout; F6 moves focus between the panels", async ({ page }) => {
  await open(page);
  const tab = (name: string) => page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name });
  await page.keyboard.press("Alt+3");
  await expect(tab("Setup")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+1");
  await expect(tab("Today")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+2");
  await expect(tab("Plan")).toHaveAttribute("aria-selected", "true");
  const area = () => page.evaluate(() => document.activeElement?.closest("[data-area]")?.getAttribute("data-area") ?? null);
  await page.keyboard.press("F6");
  const first = await area();
  await page.keyboard.press("F6");
  const second = await area();
  expect(first).not.toBeNull();
  expect(second).not.toBe(first);
  await page.keyboard.press("Shift+F6");
  expect(await area()).toBe(first);
});

test("the timeline by keys: one Tab stop, Shift+Right a range, Space paints it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByRole("tab", { name: "Timeline" }).click();
  const days = page.getByRole("grid", { name: "Timeline days" });
  // one day takes Tab, the rest are reached by arrows
  // (the days come with the first solve, slow on a busy machine)
  await expect(days.locator('button[tabindex="0"]')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole("button", { name: "Paint days" }).click();
  await page.getByRole("button", { name: "0h", exact: true }).click();
  await days.locator('button[tabindex="0"]').focus();
  const first = await days.locator('button[tabindex="0"]').getAttribute("data-day-index");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(days.locator(".ring-sky-400\\/80")).toHaveCount(3);
  await page.keyboard.press("Space");
  // the three days read 0 hours of capacity now
  for (let i = Number(first); i < Number(first) + 3; i++) await expect(days.locator(`[data-day-index="${i}"]`)).toHaveAttribute("aria-label", /planned of 0m/);
});

test("Calendar dates by keys: one Tab stop, Shift+arrows a range, Enter picks it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  const days = page.getByRole("grid", { name: "Days" });
  await expect(days.locator('[tabindex="0"]')).toHaveCount(1, { timeout: 30000 });
  await days.locator('[tabindex="0"]').focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("These days").getByText("3 days. What's different?")).toBeVisible();
  // Esc with no range goes on as before; a plain Enter picks one day
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("These days")).toHaveCount(0);
});

test("the Plan calendar by keys: Tab to a block, Alt+Down moves its outline, Enter places it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByRole("tab", { name: "Week" }).click();
  const block = page.getByTestId("week-view").locator('[data-block-key][tabindex="0"]');
  await expect(block).toHaveCount(1, { timeout: 30000 });
  await block.focus();
  const label = (await block.getAttribute("aria-label"))!;
  const [, name, h, m] = label.match(/^(.*) (\d\d):(\d\d)$/)!;
  // four steps of 15 minutes: an hour later
  for (let i = 0; i < 4; i++) await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Enter");
  const later = `${String(Number(h) + 1).padStart(2, "0")}:${m}`;
  await expect(page.getByTestId("week-view").getByRole("button", { name: `${name} ${later}`, exact: true })).toBeVisible({ timeout: 30000 });
});

/** Adds tasks from the palette's add mode, one line each ("Brakes 1h #Alpha" makes the project too; names unlike each other, so no "like…" suggestion takes the Enter), then closes it. */
async function addTasks(page: Page, lines: string[]) {
  await page.keyboard.press("Control+k");
  for (const line of lines) {
    await page.keyboard.press("Control+Enter");
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
    // a project that exists already: the first Enter picks it from the suggestions, the second adds
    const box = palette(page).getByLabel("Search tasks");
    await expect.poll(() => box.inputValue()).not.toContain("#");
    if ((await box.inputValue()) !== "") await page.keyboard.press("Enter");
    await expect(palette(page).getByText(/^Added/)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
}
/** Tasks rows, top to bottom, by name. */
const outline = (page: Page) => page.getByLabel("Projects", { exact: true }).locator("[data-work-name]");
const outlineNames = (page: Page) => outline(page).evaluateAll((els) => els.map((el) => el.textContent ?? ""));
const outlineRow = async (page: Page, name: string) => outline(page).nth((await outlineNames(page)).indexOf(name));

test("Alt+Down on a project's last task carries it into the next project", async ({ page }) => {
  await open(page);
  await addTasks(page, ["Brakes 1h #Alpha", "Tyres 1h #Alpha", "Lamps 1h #Beta"]);
  await page.keyboard.press("Alt+2");
  await expect.poll(() => outlineNames(page)).toEqual(expect.arrayContaining(["Alpha", "Beta"]));
  expect((await outlineNames(page)).slice(0, 5)).toEqual(["Alpha", "Brakes", "Tyres", "Beta", "Lamps"]);
  await (await outlineRow(page, "Tyres")).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(async () => (await outlineNames(page)).slice(0, 5)).toEqual(["Alpha", "Brakes", "Beta", "Tyres", "Lamps"]);
  // the row says where it went
  await expect(page.getByLabel("Projects", { exact: true }).getByText("→ Beta")).toBeVisible();
});

test("two selected tasks (Alt+Shift+Down) move together, and one Undo brings them back", async ({ page }) => {
  await open(page);
  await addTasks(page, ["Brakes 1h #Alpha", "Tyres 1h #Alpha", "Lamps 1h #Beta"]);
  await page.keyboard.press("Alt+2");
  await expect.poll(async () => (await outlineNames(page)).slice(0, 5)).toEqual(["Alpha", "Brakes", "Tyres", "Beta", "Lamps"]);
  await (await outlineRow(page, "Brakes")).focus();
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect(page.getByLabel("Projects", { exact: true }).locator("[data-selected]")).toHaveCount(2);
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(async () => (await outlineNames(page)).slice(0, 5)).toEqual(["Alpha", "Beta", "Brakes", "Tyres", "Lamps"]);
  // one step: outside a text box, Ctrl+Z undoes the whole move
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await outlineNames(page)).slice(0, 5)).toEqual(["Alpha", "Brakes", "Tyres", "Beta", "Lamps"]);
});

test("select days on Dates and make them follow a new routine: a band, and Routine lists it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  const days = page.getByRole("grid", { name: "Days" });
  await expect(days.locator('[tabindex="0"]')).toHaveCount(1, { timeout: 30000 });
  await days.locator('[tabindex="0"]').focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  const panel = page.getByLabel("These days");
  await panel.getByLabel("Follows routine").selectOption("new");
  await panel.getByLabel("New routine's name").fill("Trip");
  await panel.getByRole("button", { name: "Review the change" }).click();
  await expect(page.getByText(/follow a new routine, Trip/)).toBeVisible();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(days.locator('[data-routine-band="Trip"]')).toHaveCount(3);
  await page.getByRole("tab", { name: "Weekly routine", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Routines" }).getByRole("tab")).toHaveText([/^Default/, /^Trip/]);
});
