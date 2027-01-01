import { expect, test } from "@playwright/test";
import { projectExample } from "../src/core/examples";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";

test("Review lists what nobody touched, readable on a narrow screen, and Archive takes one off", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date("2026-12-07T10:05:00") });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeAttached();
  const plan = projectExample("2026-12-07");
  plan.work.push({ id: "bike", name: "Sell the old bike", color: "#4488cc", demand: { kind: "fixed", hours: 1 } });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(plan, new Date("2026-11-10T10:00:00").getTime()), log: [] })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search tasks").fill(">Review: going stale");
  await page.keyboard.press("Enter");
  const list = page.locator('[data-catchup="stale"]');
  await expect(list).toBeInViewport();
  const row = list.locator("[data-row-of]", { hasText: "Sell the old bike" });
  await expect(row).toContainText("untouched for 27 days");
  // the name on a line or two, not a letter on each
  expect((await row.boundingBox())!.height).toBeLessThan(90);
  await row.getByRole("button", { name: "Archive" }).click();
  await expect(row).toHaveCount(0);
});
