import { expect, test } from "@playwright/test";
import { projectExample } from "../src/core/examples";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";

test("Review's search leaves a section, or only the rows with a task, and a command brings the rest back", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T10:00:00") });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeAttached();
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(projectExample("2026-12-07")), log: [] })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  const command = async (text: string) => {
    await page.keyboard.press("Control+k");
    await page.getByLabel("Search tasks").fill(`>${text}`);
    await page.keyboard.press("Enter");
  };
  await command("Review: the summary");
  const view = page.getByTestId("review-view");
  const box = view.getByLabel("Find in this view");
  const stages = view.locator('[data-catchup="stages"]');
  await expect(stages.getByText("Hours you set")).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press("Control+f");
  await expect(box).toBeFocused();
  await box.fill("heatmap");
  await expect(view.locator("[data-review-section]:visible")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(view.locator('[data-catchup="load"]:focus, [data-catchup="load"] :focus')).toHaveCount(1);

  // only the rows with the task: no total, no bar of the whole section
  await box.fill("Audit existing");
  await expect(stages.getByTitle("Open the task").first()).toBeVisible();
  await expect(stages.getByText("Hours you set")).toBeHidden();
  await expect(view.locator("[data-find-current]")).toBeInViewport();

  await command("Review: coming up");
  await expect(box).toHaveValue("");
  await expect(view.locator('[data-catchup="next"]')).toBeInViewport();
  await expect(stages.getByText("Hours you set")).toBeVisible();
});
