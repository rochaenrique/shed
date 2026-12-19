import { expect, test, type Page } from "@playwright/test";

// The keyboard phase's leftovers (TODO phase 7): Vim in text boxes, the calendar's time range by keys,
// the graph by keys. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });

test("Vim in a text box: starts typing, Esc to normal, dw, u, . and a second Esc closes the palette", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("shed.textKeys", "vim"));
  await open(page);
  await page.keyboard.press("Control+k");
  const box = palette(page).getByLabel("Search tasks");
  await page.keyboard.type("calculus physics");
  await expect(box).toHaveValue("calculus physics");
  await expect(page.getByTestId("text-mode")).toHaveText("INSERT");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("text-mode")).toHaveText("NORMAL");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("0");
  await page.keyboard.type("dw");
  await expect(box).toHaveValue("physics");
  // the box's own undo
  await page.keyboard.press("u");
  await expect(box).toHaveValue("calculus physics");
  // cw, typed text, Esc; then . repeats it on the next word
  await page.keyboard.press("0");
  await page.keyboard.type("cwmath");
  await page.keyboard.press("Escape");
  await expect(box).toHaveValue("math physics");
  await page.keyboard.type("w.");
  await expect(box).toHaveValue("math math");
  // nothing pending: Esc is the app's again
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});

test("the Plan calendar: Shift+Down from a block makes a time range, Enter opens it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByRole("tab", { name: "Week" }).click();
  const block = page.getByTestId("week-view").locator('[data-block-key][tabindex="0"]');
  await expect(block).toHaveCount(1, { timeout: 30000 });
  await block.focus();
  const [, h, m] = (await block.getAttribute("aria-label"))!.match(/(\d\d):(\d\d)$/)!;
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowDown");
  const end = `${String(Number(h) + 1).padStart(2, "0")}:${m}`;
  await expect(page.getByTestId("key-range")).toHaveText(`${h}:${m}–${end}`);
  await page.keyboard.press("Enter");
  const range = page.getByLabel("Time range", { exact: true });
  await expect(range).toBeVisible();
  await expect(range.getByLabel("Range start")).toHaveText(`${h}:${m}`);
  await expect(range.getByLabel("Range end")).toHaveText(end);
});

test("the graph by keys: one Tab stop, arrows between items, L links, Esc stops", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+2");
  await page.getByRole("tab", { name: "Graph" }).click();
  const graph = page.getByRole("application", { name: "Graph of work" });
  await expect(graph.locator(".react-flow__node").first()).toBeVisible({ timeout: 30000 });
  await graph.focus();
  const live = page.locator("p[aria-live]").filter({ hasNotText: /^$/ }).last();
  await expect(page.getByText(/^Arrows move · Enter opens/)).toBeVisible();
  const first = await live.textContent();
  // some arrow leads somewhere else
  let moved = false;
  for (const k of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
    await page.keyboard.press(k);
    if ((await live.textContent()) !== first) {
      moved = true;
      break;
    }
  }
  expect(moved).toBe(true);
  // a link: L, then an item that may wait, Enter
  const edges = await graph.locator(".react-flow__edge").count();
  await page.keyboard.press("l");
  await expect(page.getByText(/^Linking from/)).toBeVisible();
  let linked = false;
  for (const k of ["ArrowRight", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
    await page.keyboard.press(k);
    if ((await live.textContent())?.includes("can wait")) {
      await page.keyboard.press("Enter");
      linked = true;
      break;
    }
  }
  if (linked) await expect(graph.locator(".react-flow__edge")).toHaveCount(edges + 1);
  else {
    await page.keyboard.press("Escape");
    await expect(page.getByText(/^Arrows move · Enter opens/)).toBeVisible();
  }
});

test("lists by keys: Up and Down move between Today's rows", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Alt+1");
  const agenda = page.getByRole("list", { name: "Agenda" });
  const first = agenda.getByRole("button").first();
  await expect(first).toBeVisible({ timeout: 30000 });
  await first.focus();
  const rowOf = () => page.evaluate(() => [...document.querySelectorAll('[aria-label="Agenda"] > *')].findIndex((r) => r.contains(document.activeElement)));
  const start = await rowOf();
  await page.keyboard.press("ArrowDown");
  await expect.poll(rowOf).toBeGreaterThan(start);
  await page.keyboard.press("ArrowUp");
  await expect.poll(rowOf).toBe(start);
});

// One way to move everywhere (14 Dec 2026): the moving keys (Next row…) reach every panel, without Tab.
test("the moving keys: Focus from nothing focused, Today's agenda, the Projects outline", async ({ page }) => {
  await open(page);
  // a day inside the example plan (it starts the Monday after), mid-morning
  await page.clock.setSystemTime(new Date("2027-01-19T10:00:00"));
  await page.clock.runFor(61_000);
  // the re-plan from now settled (Instant plan: the solver's verdict is in), so rows don't change under the keys
  await expect(page.getByTestId("solve-state")).toHaveText(/in \d+ ms/, { timeout: 30_000 });
  await expect(page.getByTestId("refining")).toHaveCount(0, { timeout: 30_000 });
  const focused = () => page.evaluate(() => (document.activeElement?.textContent ?? "").trim().slice(0, 40) + "|" + (document.activeElement?.getAttribute("aria-label") ?? ""));
  // Focus in this panel, then nothing focused: Down starts in the panel
  await page.keyboard.press("Control+Shift+p");
  await page.keyboard.type("Open Focus");
  await palette(page).getByText("Open Focus", { exact: true }).click();
  await expect(palette(page)).toBeHidden();
  await expect(page.getByRole("region", { name: "Focus", exact: true })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // nothing focused: Down starts in the panel's list, at what's on now; then the next row
  await page.keyboard.press("ArrowDown");
  expect(await focused()).toMatch(/^09:00–\d\d:\d\dCalculus II/);
  await page.keyboard.press("ArrowDown");
  expect(await focused()).toMatch(/^\d\d:\d\d–\d\d:\d\dPhysics/);
  // up, out of the list and into the card above (the day's bar has nothing to press): its buttons by Left and Right
  const path: string[] = [];
  for (let i = 0; i < 4 && !(await focused()).startsWith("Done"); i++) {
    await page.keyboard.press("ArrowUp");
    path.push(await focused());
  }
  expect(path, path.join(" → ")).toContain("Done|");
  await page.keyboard.press("ArrowRight");
  expect(await focused()).toMatch(/Partly/);
  // and down again, back into the list
  await page.keyboard.press("ArrowDown");
  expect(await focused()).toMatch(/^09:00–\d\d:\d\dCalculus II/);
  // Today, beside it: from nothing focused, Down lands in the agenda at what's on now, then on down the day
  await page.getByRole("tablist", { name: "Views in this panel" }).first().getByRole("tab", { name: "Today", exact: true }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ArrowDown");
  const today = [await focused()];
  await page.keyboard.press("ArrowDown");
  today.push(await focused());
  await page.keyboard.press("ArrowUp");
  today.push(await focused());
  expect(today[0], today.join(" → ")).toMatch(/Calculus II/);
  expect(today[1], today.join(" → ")).toMatch(/Physics/);
  expect(today[2]).toBe(today[0]);
  // the Projects outline: Down from a name goes to the next task's name
  await page.keyboard.press("Control+Shift+p");
  await page.keyboard.type("Open Tasks");
  await palette(page).getByText("Open Tasks", { exact: true }).click();
  await expect(palette(page)).toBeHidden();
  const names = page.locator("input[data-work-name]");
  await expect(names.first()).toBeVisible();
  await names.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(names.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(names.first()).toBeFocused();
});
