import { expect, test, type Page } from "@playwright/test";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await expect(box.getByText(title, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
}

test("Today's reminders: a ticked one leaves the list, Show completed keeps it at the end, kept after a reload", async ({ page }) => {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  const today = () => page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await today();
  for (const name of ["Floss", "Mail", "Water"]) {
    await page.keyboard.press("Control+k");
    const box = page.getByRole("dialog", { name: /Tasks and commands/ });
    await box.getByLabel("Search tasks").fill(`${name} every day reminder`);
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
  }
  const list = page.getByRole("list", { name: "Checklist" });
  await expect(list.getByRole("checkbox")).toHaveCount(3);
  await list.getByRole("checkbox", { name: "Tick: Floss" }).click();
  await expect(list.getByRole("listitem")).toHaveText(["Mail", "Water"]);
  const toggle = page.getByRole("switch", { name: "Show completed reminders" });
  await expect(toggle).toHaveText("Show completed (1): off");
  await toggle.click();
  await expect(list.getByRole("listitem")).toHaveText(["Mail", "Water", "Floss"]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.waitForTimeout(1500); // the plan and the log are saved a moment later
  await page.reload();
  await today();
  await expect(list.getByRole("listitem")).toHaveText(["Mail", "Water", "Floss"]);
  await command(page, "Show completed reminders: off");
  await expect(list.getByRole("listitem")).toHaveText(["Mail", "Water"]);
});
