import { expect, test, type Page } from "@playwright/test";

// Settings: found from the palette, gone to with the keys on it, and narrowed by its own search.
const palette = (page: Page) => page.getByRole("dialog", { name: /Tasks and commands/ });
const at = (page: Page) => page.evaluate(() => document.activeElement?.closest<HTMLElement>("[data-setting]")?.dataset.setting);

test("a setting picked in the palette is gone to, with the keys on it; the view's search narrows it", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(">graph follows sel");
  await palette(page).locator("li", { hasText: "Graph follows selection" }).last().click();
  await expect(palette(page)).toHaveCount(0);
  const panel = page.getByRole("tabpanel", { name: "Settings", exact: true });
  await expect.poll(() => at(page)).toBe("graph-follow");
  // still there after the palette has handed the focus back
  await page.waitForTimeout(500);
  expect(await at(page)).toBe("graph-follow");
  await page.screenshot({ path: info.outputPath("gone-to.png") });
  await page.keyboard.press("Space");
  await expect(panel.getByRole("switch", { name: "Graph follows selection" })).not.toBeChecked();
  // Ctrl+F goes to its search
  await page.keyboard.press("Control+f");
  await expect(panel.getByLabel("Find a setting")).toBeFocused();
  await page.keyboard.type("deadline");
  await expect(panel.locator("[data-setting='ramp-up']")).toBeVisible();
  await expect(panel.locator("[data-setting='graph-follow']")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("search.png") });
  await page.keyboard.press("Escape");
  await expect(panel.locator("[data-setting='graph-follow']")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("all.png") });
});

test("Desktop settings: two columns, and it fits a small window", async ({ page }, info) => {
  // a shell that answers nothing: enough for the dialog
  await page.addInitScript(() => {
    let n = 0;
    Object.assign(window, {
      __TAURI_INTERNALS__: { invoke: async (cmd: string) => (cmd === "plugin:autostart|is_enabled" ? false : cmd === "solver_info" ? { available: false } : cmd === "set_hotkeys" ? [] : null), transformCallback: () => ++n, unregisterCallback() {}, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } } },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await palette(page).getByLabel("Search tasks").fill(">see-through small window");
  await palette(page).locator("li", { hasText: "See-through small window" }).last().click();
  const dialog = page.getByRole("dialog", { name: "Desktop settings" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => at(page)).toBe("small-window-see");
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("desktop.png") });
  expect((await dialog.boundingBox())!.width).toBeGreaterThan(700);
  await page.setViewportSize({ width: 560, height: 480 });
  await expect.poll(async () => ((b) => b.y >= 0 && b.y + b.height <= 480)((await dialog.boundingBox())!)).toBe(true);
  // the last one can be reached
  await dialog.getByLabel("Find a setting").fill("solver");
  await expect(dialog.getByLabel("Which solver plans")).toBeVisible();
  await page.screenshot({ path: info.outputPath("desktop-small.png") });
});
