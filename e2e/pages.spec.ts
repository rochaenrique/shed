import { expect, test, type Page } from "@playwright/test";

// Setup's pages (dock.ts): the Weekly routine and the Calendar, the list views, the plan text, Review from the status bar,
// and layouts saved before the split. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

/** Every error the page throws or logs; each test expects none. */
function watch(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}
async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });
async function command(page: Page, text: string, search = text) {
  await page.keyboard.press("Control+Shift+P");
  await palette(page).getByLabel("Search tasks").fill(`>${search}`);
  // the row of that name (the first row may be another that only mentions the words)
  await palette(page).locator("li").filter({ hasText: new RegExp(`^\\s*${text.replace(/[()]/g, "\\$&")}`) }).first().click();
  await expect(palette(page)).toHaveCount(0);
}
const shownPanels = (page: Page) => page.locator("[role=tabpanel]:not([hidden])");

test("every layout and view opens without an error", async ({ page }) => {
  const errors = watch(page);
  await open(page);
  for (const k of ["Alt+1", "Alt+2", "Alt+3", "Alt+4"]) {
    await page.keyboard.press(k);
    await page.waitForTimeout(200);
    const tabs = page.locator("[data-panel] [role=tablist] [role=tab]:visible");
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      await expect(shownPanels(page).first()).toBeVisible();
      await page.waitForTimeout(150);
    }
  }
  await page.keyboard.press("Alt+3");
  for (const [mode, shows] of [
    ["Open Weekly routine", "Week grid"],
    ["Open Calendar", "Days"],
  ]) {
    await command(page, mode);
    await expect(page.getByRole("grid", { name: shows })).toBeVisible();
  }
  for (const view of ["Open Focus", "Branches", "Keyboard shortcuts"]) await command(page, view);
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test("the Events list by keys: search, move, edit in Selection, delete and undo", async ({ page }) => {
  const errors = watch(page);
  await open(page);
  // the example with events in it
  await command(page, "Load example: Class weeks");
  await command(page, "Open Events");
  const search = page.getByRole("combobox", { name: "Search events" });
  await expect(search).toBeVisible();
  await search.focus();
  const options = shownPanels(page).getByRole("option");
  await expect(options.nth(1)).toBeVisible();
  const before = await options.count();
  expect(before).toBeGreaterThan(1);
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  const details = page.getByRole("complementary", { name: "Events: details" });
  await expect(details.getByLabel("Title")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(search).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(options).toHaveCount(before - 1);
  await shownPanels(page).getByRole("button", { name: "Undo" }).click();
  await expect(options).toHaveCount(before);
  expect(errors).toEqual([]);
});

test("palette: new marker, the plan text, the Weekly routine and the Calendar, jumps", async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await command(page, "New marker");
  await expect(page.getByRole("complementary", { name: "Markers and changes: details" }).getByLabel("Marker title")).toHaveValue("New marker");
  await command(page, "Plan as text");
  await expect(page.getByRole("textbox", { name: "Plan text" })).toContainText("New marker");
  await command(page, "Open Weekly routine");
  await expect(page.getByRole("grid", { name: "Week grid" })).toBeVisible();
  await command(page, "Open Calendar");
  await expect(page.getByRole("grid", { name: "Days" })).toBeVisible();
  for (const [jump, shows] of [
    ["Recurring", "Recurring as text"],
    ["Typical week", "Typical week as text"],
  ]) {
    await command(page, jump);
    await expect(page.getByLabel(shows)).toBeVisible();
  }
  for (const jump of ["Events", "Markers", "Known changes", "Cycles", "Horizon", "Approximate", "Places"]) await command(page, jump);
  // ">colour …" is the line that makes a rule, so the jump is found by another of its words
  await command(page, "Colour rules", "conditional highlight");
  expect(errors).toEqual([]);
});

test("the status bar's free hours open Review", async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByTestId("free").click({ timeout: 30_000 });
  await expect(page.getByTestId("review-view")).toBeVisible();
  expect(errors).toEqual([]);
});

test("layouts saved before the pages were split keep every tab, and gain the lists", async ({ page }) => {
  const errors = watch(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const panel = (id: string, tabs: string[], active: string) => ({ kind: "panel", id, tabs, active });
    const setup = { root: panel("main", ["routine", "dates", "places", "plan-settings"], "routine"), focus: "main" };
    const mine = { root: panel("main", ["dates", "today"], "dates"), focus: "main" };
    localStorage.setItem("shed.layouts", JSON.stringify({ current: "setup", layouts: [{ id: "setup", name: "Setup", layout: setup, saved: setup }, { id: "own-1", name: "Mine", layout: mine, saved: mine }] }));
  });
  await open(page);
  const tabs = page.getByRole("tablist", { name: "Views in this panel" }).first().getByRole("tab");
  await expect(tabs).toHaveText(["Weekly routine", "Calendar", "Events", "Markers & changes", "Routines", "Plan text", "Places", "Plan settings"]);
  // the Routine page was in front: the Weekly routine is
  await expect(page.getByRole("grid", { name: "Week grid" })).toBeVisible();
  await page.keyboard.press("Alt+2");
  await expect(tabs).toHaveText(["Calendar", "Markers & changes", "Plan text", "Today"]);
  expect(errors).toEqual([]);
});
