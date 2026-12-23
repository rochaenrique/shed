import { expect, test, type Page } from "@playwright/test";

// Keyboard-first views (TODO phase 8b): find in the view you're in, a panel's tabs by number, the Time range
// tab, and titles renamed only when asked. The example plan, on a fixed Wednesday at 10:00.
const NOW = new Date("2027-01-13T10:00:00");

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
}
const layout = (page: Page, name: string) => page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name, exact: true }).click();
const agenda = (page: Page) => page.getByRole("list", { name: "Agenda" });

test("Ctrl+F narrows Today: the match is marked and Down puts the keys on it, Esc clears it", async ({ page }) => {
  await open(page);
  await layout(page, "Today");
  await agenda(page).getByRole("button", { name: "Calculus II" }).first().focus();
  await page.keyboard.press("Control+f");
  const find = page.getByLabel("Find in this view");
  await expect(find).toBeFocused();
  await find.fill("phys");
  await expect(agenda(page).getByRole("button", { name: "Calculus II" })).toHaveCount(0);
  await expect(agenda(page).locator("[data-find-current]")).toContainText("Physics");
  await page.keyboard.press("ArrowDown");
  await expect(agenda(page).getByRole("button", { name: "Physics" }).first()).toBeFocused();
  await find.press("Escape");
  await expect(find).toHaveCount(0);
  await expect(agenda(page).getByRole("button", { name: "Calculus II" }).first()).toBeVisible();
});

test("Shift+Up in Today makes a time range in its own tab; a change applies at once, Esc closes it, keys kept", async ({ page }) => {
  await open(page);
  await layout(page, "Today");
  const physics = agenda(page).getByRole("button", { name: "Physics" }).first();
  await physics.focus();
  await page.keyboard.press("Shift+ArrowUp");
  const tab = page.getByRole("tab", { name: "Time range" });
  await expect(tab).toBeVisible();
  await expect(agenda(page).getByRole("button", { name: "Calculus II" }).first()).toBeFocused();
  const side = page.getByRole("complementary", { name: "Time range sidebar" });
  await side.getByRole("switch", { name: "No work here" }).click();
  await expect(side.getByLabel("Before and after")).toContainText("Calculus II");
  await page.keyboard.press("Escape");
  await expect(tab).toHaveCount(0);
});

test("Ctrl+1 to Ctrl+3 show the focused panel's tabs; Tasks' titles are renamed with F2", async ({ page }) => {
  await open(page);
  await layout(page, "Plan");
  await page.getByRole("tab", { name: "Week" }).click();
  for (const [key, name] of [["3", "Graph"], ["2", "Timeline"], ["1", "Week"]] as const) {
    await page.keyboard.press(`Control+${key}`);
    await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
  }
  const tasks = page.getByRole("tabpanel", { name: "Tasks" });
  await expect(tasks.getByLabel("Name")).toHaveCount(0);
  await tasks.locator("[data-work-name]", { hasText: "Physics" }).focus();
  await page.keyboard.press("F2");
  await tasks.getByLabel("Name").fill("Optics");
  await page.keyboard.press("Escape");
  await expect(tasks.locator("[data-work-name]", { hasText: "Optics" })).toBeFocused();
});

test("Ctrl+F in Tasks: typed at once, it goes to the match, the list stays whole, and Esc leaves the keys there", async ({ page }) => {
  await open(page);
  await layout(page, "Plan");
  const rows = page.getByRole("tabpanel", { name: "Tasks" }).locator("[data-work-name]");
  const all = await rows.count();
  expect(all).toBeGreaterThan(1);
  await rows.first().focus();
  await page.keyboard.press("Control+f");
  await page.keyboard.type("phys");
  const match = page.getByRole("tabpanel", { name: "Tasks" }).locator("[data-find-current]");
  await expect(match).toHaveText("Physics");
  await expect(rows).toHaveCount(all);
  await page.keyboard.press("Escape");
  await expect(match).toHaveCount(0);
  await expect(page.locator(":focus")).toHaveText("Physics");
});

test("Find in this view takes a view's search box, by key and from the palette, as rows or as text", async ({ page }) => {
  await open(page);
  await layout(page, "Setup");
  await page.getByRole("tab", { name: "Routines", exact: true }).click();
  const box = page.getByRole("combobox", { name: "Search routines" });
  await page.keyboard.press("Control+f");
  await page.keyboard.type("def");
  await expect(box).toHaveValue("def");
  await box.blur();
  const fromPalette = async () => {
    await page.keyboard.press("Control+Shift+P");
    const palette = page.getByRole("dialog", { name: /Tasks and commands/ });
    await palette.getByLabel("Search tasks").fill(">Find in this view");
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    // past the palette handing the focus back
    await page.waitForTimeout(400);
  };
  await fromPalette();
  await expect(box).toBeFocused();
  await layout(page, "Plan");
  await page.getByRole("tabpanel", { name: "Tasks" }).locator("[data-work-name]").first().focus();
  await fromPalette();
  await expect(page.getByLabel("Find in this view")).toBeFocused();
  // shown as text, a list goes back to its rows
  await layout(page, "Setup");
  await page.getByRole("tab", { name: "Events", exact: true }).click();
  await page.getByRole("tabpanel", { name: "Events" }).getByRole("button", { name: "Text", exact: true }).click();
  await page.keyboard.press("Control+f");
  await expect(page.getByRole("combobox", { name: "Search events" })).toBeFocused();
});

test("Ctrl+F fades what doesn't match in the Weekly routine, the Calendar, the Timeline and the Graph", async ({ page }) => {
  await open(page);
  const command = async (text: string) => {
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: /Tasks and commands/ });
    await palette.getByLabel("Search tasks").fill(`>${text}`);
    await expect(palette.locator("li", { hasText: text }).first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
  };
  const find = page.getByLabel("Find in this view");
  await command("Load example: Class weeks");
  for (const [view, text] of [["Weekly routine", "calc"], ["Calendar", "calc"], ["Timeline", "essay"], ["Graph", "essay"]]) {
    await command(`Open ${view}`);
    const panel = page.getByRole("tabpanel", { name: view });
    await expect(panel).toBeVisible();
    // the graph's own code is loaded on its first showing
    if (view === "Graph") await expect(panel.locator(".react-flow__node").first()).toBeVisible();
    await page.keyboard.press("Control+f");
    await expect(find).toBeFocused();
    await page.keyboard.type(text);
    await expect(panel.locator(".opacity-15, [style*='opacity: 0.15']").first()).toBeVisible();
    // from match to match, the keys staying in the box; then onto it
    await expect(panel.locator("[data-find-current]")).toBeInViewport();
    await expect(panel.getByTestId("find-count")).toHaveText(/^\d+ of \d+$/);
    const was = await panel.getByTestId("find-count").textContent();
    if (!was!.endsWith(" of 1")) {
      await page.keyboard.press("Control+f");
      await expect(panel.getByTestId("find-count")).not.toHaveText(was!);
      await page.keyboard.press("Shift+F3");
    }
    await expect(panel.getByTestId("find-count")).toHaveText(was!);
    await expect(find).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(find).not.toBeFocused();
    if (view === "Graph") await expect(panel.locator(".react-flow__node.ring-2")).toContainText("History essay");
    else await expect(panel.locator("[data-found]:focus")).toHaveCount(1);
    await page.keyboard.press("Control+f");
    await page.keyboard.press("Escape");
    await expect(find).toHaveCount(0);
    await expect(panel.locator(".opacity-15, [style*='opacity: 0.15']")).toHaveCount(0);
  }
});

test("Find in Tasks with the Emacs keys: Ctrl+S on, Ctrl+R back, the whole list staying and a folded group opening", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("shed.textKeys", "emacs"));
  await page.reload();
  await layout(page, "Plan");
  const tasks = page.getByRole("tabpanel", { name: "Tasks" });
  const rows = tasks.locator("[data-work-name]");
  // the second under the first, folded away
  const all = await rows.count();
  await rows.nth(1).focus();
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await tasks.getByRole("button", { name: "Collapse" }).click();
  const folded = all - 1;
  await expect(rows).toHaveCount(folded);
  await rows.first().focus();
  await page.keyboard.press("Control+s");
  const find = page.getByLabel("Find in this view");
  await expect(find).toBeFocused();
  await page.keyboard.type("i");
  const count = tasks.getByTestId("find-count");
  await expect(count).toHaveText(/^1 of \d+$/);
  const total = Number((await count.textContent())!.split(" of ")[1]);
  expect(total).toBeGreaterThan(2);
  for (let i = 1; i <= total; i++) {
    await expect(count).toHaveText(`${i} of ${total}`);
    await expect(tasks.locator("[data-find-current]")).toBeInViewport();
    // whole but for what is folded; the hidden one shows when it is the match
    await expect(rows).toHaveCount((await tasks.locator("[data-find-current]").textContent()) === "Physics" ? all : folded);
    await page.keyboard.press("Control+s");
  }
  await expect(count).toHaveText(`1 of ${total}`);
  await page.keyboard.press("Control+r");
  await expect(count).toHaveText(`${total} of ${total}`);
  await expect(find).toBeFocused();
  const name = await tasks.locator("[data-find-current]").getAttribute("data-work-name");
  await page.keyboard.press("Escape");
  await expect(page.locator(":focus")).toHaveAttribute("data-work-name", name!);
});

test("a field of the selected tasks from the palette: several at once, one Undo; and typed in a task's actions", async ({ page }) => {
  await open(page);
  await layout(page, "Plan");
  const rows = page.getByRole("tabpanel", { name: "Tasks" }).locator("[data-work-name]");
  await rows.first().focus();
  await page.keyboard.press("Shift+ArrowDown");
  const palette = page.getByRole("dialog", { name: /Tasks and commands/ });
  const priorityOf = async (name: string) => {
    await page.keyboard.press("Control+k");
    await palette.getByLabel("Search tasks").fill(name);
    await page.keyboard.press("Tab");
    await expect(palette).toContainText(`Actions · ${name}`);
    await page.keyboard.type("priority 1");
    const meta = await palette.locator("li", { hasText: "Priority: ×1" }).first().textContent();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    return meta?.match(/now ([\d.]+)/)?.[1] ?? null;
  };
  const before = [await priorityOf("Calculus II"), await priorityOf("Physics")];
  await rows.first().focus();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+k");
  await palette.getByLabel("Search tasks").fill(">Priority of the task");
  await page.keyboard.press("Enter");
  const ask = page.getByRole("dialog", { name: "Priority of 2 tasks" });
  await expect(ask).toBeVisible();
  // past the palette handing the focus back: the box keeps the keys
  await page.waitForTimeout(400);
  await expect(ask.getByLabel("Priority", { exact: true })).toBeFocused();
  await ask.getByLabel("Priority", { exact: true }).fill("9");
  await expect(ask).toContainText("0.2 to 3");
  await ask.getByLabel("Priority", { exact: true }).fill("2.5");
  await page.keyboard.press("Enter");
  await expect(ask).toHaveCount(0);
  expect([await priorityOf("Calculus II"), await priorityOf("Physics")]).toEqual(["2.5", "2.5"]);
  await page.keyboard.press("Control+z");
  expect([await priorityOf("Calculus II"), await priorityOf("Physics")]).toEqual(before);
});
