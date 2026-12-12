import { expect, test, type Page } from "@playwright/test";

// The keyboard phase's leftovers (TODO phase 7): Vim in text boxes, the calendar's time range by keys,
// the graph by keys. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Mode" })).toBeVisible();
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
  await page.getByRole("tab", { name: "Calendar" }).click();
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
  await expect(range.getByLabel("Range start")).toHaveValue(`${h}:${m}`);
  await expect(range.getByLabel("Range end")).toHaveValue(end);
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
