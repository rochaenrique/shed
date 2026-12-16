import { expect, test, type Page } from "@playwright/test";
import { pick } from "./pick";

// The features of "Before more days" (TODO.md): routines and their settings, study plans, spread,
// review by routine, the plan's end. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

/** Setup → Dates, the days grid ready for keys. */
async function dates(page: Page) {
  await page.keyboard.press("Alt+3");
  const days = page.getByRole("grid", { name: "Days" });
  await expect(days.locator('[tabindex="0"]')).toHaveCount(1, { timeout: 30000 });
  await days.locator('[tabindex="0"]').focus();
  return days;
}

/** Next Wed–Fri (Jan 20–22) follow a new routine called `name`. */
async function newRoutine(page: Page, name: string) {
  const days = await dates(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  const panel = page.getByLabel("These days");
  await panel.getByLabel("Follows routine").selectOption("new");
  await panel.getByLabel("New routine's name").fill(name);
  await panel.getByRole("button", { name: "Review the change" }).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(days.locator(`[data-routine-band="${name}"]`)).toHaveCount(3);
}

/** A task's panel, from the palette. */
async function openTask(page: Page, search: string, name: RegExp) {
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(search);
  await expect(palette(page).locator("li", { hasText: name }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

test("routines list by keys: one Tab stop, arrows move, Alt+arrows reorder; Default renamed", async ({ page }) => {
  await open(page);
  await newRoutine(page, "Trip");
  await newRoutine(page, "Family");
  await page.getByRole("tab", { name: "Routine" }).click();
  const tabs = page.getByRole("tablist", { name: "Routines" });
  await expect(tabs.getByRole("tab")).toHaveText([/^Default/, /^Trip/, /^Family/]);
  await expect(tabs.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await tabs.getByRole("tab", { name: /^Default/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: /^Trip/ })).toBeFocused();
  await expect(tabs.getByRole("tab", { name: /^Trip/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tabs.getByRole("tab", { name: /^Family/ })).toBeFocused();
  // Family before Trip; Default stays first
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(tabs.getByRole("tab")).toHaveText([/^Default/, /^Family/, /^Trip/]);
  await expect(tabs.getByRole("tab", { name: /^Family/ })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: /^Default/ })).toBeFocused();
  // the Default routine's own settings: a name
  const name = page.getByLabel("Default routine name");
  await name.fill("Madrid");
  await name.blur();
  await expect(tabs.getByRole("tab").first()).toHaveText(/^Madrid/);
});

// fixme: a known bug (TODO.md, "Routine: a range's edit leaves a second card"): after a picked time the Routine view shows the routine's card twice
test.fixme("a range's dates and travel times are edited in place", async ({ page }) => {
  await open(page);
  await newRoutine(page, "Trip");
  await page.getByRole("tab", { name: "Routine" }).click();
  await page.getByRole("tablist", { name: "Routines" }).getByRole("tab", { name: /^Trip/ }).click();
  await page.getByRole("button", { name: /^Edit Jan 20/ }).click();
  const range = page.getByRole("group", { name: /^Range / });
  await pick(page, range.getByLabel("Arrive"), "17:00");
  await pick(page, range.getByLabel("Range to"), "2027-01-24");
  await expect(page.getByRole("button", { name: /^Edit Jan 20 – Jan 24/ })).toBeVisible();
  await expect(page.getByText("from 17:00").first()).toBeVisible();
  // the new days follow it on Dates too
  await page.getByRole("tab", { name: "Dates" }).click();
  await expect(page.getByRole("grid", { name: "Days" }).locator('[data-routine-band="Trip"]')).toHaveCount(5);
});

test("an event every 2 days: chosen in its editor, drawn on every day of the Routine grid", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  await page.getByRole("tab", { name: "Routine" }).click();
  // add a gym time on Monday by keys: the grid's cursor, a range down, Enter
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
  const id = await block.getAttribute("data-event-block");
  await block.click();
  // its editor is in Selection (the Routine view also lists events, each with its own Repeats)
  const editor = page.getByRole("tabpanel", { name: "Selection" });
  await editor.getByLabel("Repeats").selectOption("every");
  await expect(editor.getByLabel("Every how many days")).toHaveValue("2");
  await expect(page.locator(`[data-event-block="${id}"]`)).toHaveCount(7);
  await expect(page.locator(`[data-event-block="${id}"]`).first()).toContainText("every 2 days");
});

test("a task only while a routine: Only while in its panel (core tests check the planning)", async ({ page }) => {
  await open(page);
  await newRoutine(page, "Trip");
  await openTask(page, "physics", /physics/i);
  const only = page.getByRole("group", { name: "Only while" });
  await expect(only.getByRole("button")).toHaveText(["Default", "Trip"]);
  await only.getByRole("button", { name: "Default" }).click();
  await expect(only.getByRole("button", { name: "Default" })).toHaveAttribute("aria-pressed", "true");
  await expect(only).toContainText("Only on Default days.");
});

test("a study plan for an exam makes its parts, reviews spread every 2 days", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("E2E Exam ALP 30m");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await openTask(page, "E2E Exam ALP", /E2E Exam ALP/);
  await page.getByText("Study plan for an exam").click();
  const form = page.getByRole("group", { name: "Study plan" });
  await form.getByLabel("Sections").fill("2");
  await pick(page, form.getByLabel("Exam date"), "2027-01-29");
  await expect(form).toContainText(/Its own 30m is replaced by the parts/);
  await form.getByRole("button", { name: "Add the parts" }).click();
  await openTask(page, "Flashcards review: section 2", /Flashcards review: section 2/);
  await page.getByText(/More settings/).click();
  await page.getByRole("button", { name: "Session rules" }).click();
  await expect(page.locator('input[aria-label="Spread"]')).toHaveValue("2");
});

test("the plan's end: suggested ends, and moving it later asks first", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+3");
  await page.getByRole("tab", { name: "Plan settings" }).click();
  const end = page.getByLabel("Horizon end");
  const was = await end.textContent();
  // an earlier end moves at once; the tasks due after it are offered as ends
  await pick(page, end, "2027-01-15");
  await expect(end).toHaveText("Jan 15");
  const ends = page.getByRole("group", { name: "Suggested ends" });
  await expect(ends.getByRole("button").first()).toBeVisible();
  await ends.getByRole("button").last().click();
  await expect(page.getByText(/Moving the end from/)).toBeVisible();
  await page.getByRole("button", { name: "Move the end" }).click();
  await expect(page.getByText(/Moving the end from/)).toHaveCount(0);
  await expect(end).not.toHaveText("Jan 15");
  expect(was).toBeTruthy();
});

test("Review gives a week with a routine its own pace", async ({ page }) => {
  await open(page);
  await newRoutine(page, "Trip");
  await page.keyboard.press("Alt+4");
  await page.getByRole("button", { name: "Next week" }).click();
  const by = page.getByRole("list", { name: "Hours by routine" });
  await expect(by.getByRole("listitem")).toHaveCount(2);
  await expect(by).toContainText(/Trip\s*3 days/);
});

test("a day's hours for its routine from now on: every such weekday", async ({ page }) => {
  await open(page);
  const days = await dates(page);
  // next Wednesday (the plan starts after today)
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByLabel("Hours this day").fill("1h");
  await page.getByRole("button", { name: "Every Wed of Default" }).click();
  await expect(page.getByText("Every Wed of Default: 1h")).toBeVisible();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("status")).toContainText("Done: Every Wed of Default: 1h.");
  // every Wednesday now (Jan 27 is a dated 0h change in the example, which still wins): Feb 3 too
  await expect(days.getByRole("gridcell", { name: /Feb.* 3\b.*1h free/ })).toHaveCount(1);
  await expect(days.getByRole("gridcell", { name: /Feb.* 4\b.*7h free/ })).toHaveCount(1);
});
