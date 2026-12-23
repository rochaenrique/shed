import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";

// From a key to the screen, on the long made-up plan: not slower than before. Alone, after the pictures (times.spec
// runs in one worker, but the others may still be busy: `npm run pictures` runs it apart).
const FILE = "pictures/saved/times.json";
/** Slower than this is more than the noise between two runs. */
const worse = (was: number) => was * 1.3 + 12;

/** ms from the key to the frame that shows what it did, the middle of `n`. */
async function time(page: Page, keys: (i: number) => string, n: number) {
  const all: number[] = [];
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => {
      (window as unknown as { __t: Promise<number> }).__t = new Promise((ok) =>
        window.addEventListener("keydown", function on(e) {
          if (["Alt", "Control", "Shift"].includes(e.key)) return;
          window.removeEventListener("keydown", on, true);
          const t0 = performance.now();
          requestAnimationFrame(() => setTimeout(() => ok(performance.now() - t0)));
        }, true),
      );
    });
    await page.keyboard.press(keys(i));
    all.push(await page.evaluate(() => (window as unknown as { __t: Promise<number> }).__t));
    await page.waitForTimeout(350);
  }
  return Math.round(all.sort((a, b) => a - b)[Math.floor(n / 2)] * 10) / 10;
}

test("from a key to the screen", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await page.addInitScript(() => localStorage.setItem("shed.tutorialPrompt", "dismissed"));
  await page.clock.install({ time: new Date("2027-01-13T10:00:00") });
  await page.goto("/");
  await expect(page.getByTestId("solve-state")).toHaveText(/(planned|solved) in/);
  await page.clock.resume();
  const plan = JSON.parse(readFileSync("src/core/fixtures/long-run.json", "utf8"));
  await page.locator('input[type="file"]').first().setInputFiles({ name: "long.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(plan), log: [] })) });
  const ok = page.getByRole("button", { name: "Open" });
  if (await ok.isVisible({ timeout: 3000 }).catch(() => false)) await ok.click();
  await page.waitForTimeout(2000);
  await page.keyboard.press("Alt+4");
  await page.waitForTimeout(500);
  await page.keyboard.press("Alt+1");
  await page.waitForTimeout(500);
  await page.keyboard.press("Alt+2");
  await expect(page.locator("footer")).not.toContainText(/refining|solving/i, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const rows = page.locator('[aria-label="Projects"] [data-work-name]');
  await rows.first().focus();
  const now: Record<string, number> = {
    "next row in Tasks": await time(page, () => "ArrowDown", 21),
    "layout switch": await time(page, (i) => ["Alt+1", "Alt+2", "Alt+3", "Alt+4"][i % 4], 21),
  };
  await page.keyboard.press("Alt+2");
  await page.waitForTimeout(500);
  await rows.nth(3).focus();
  // finish a task, and take it back
  now["an edit (finish a task, and back)"] = await time(page, () => "d", 11);
  const was: Record<string, number> | null = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : null;
  for (const [k, ms] of Object.entries(now)) console.log(`${k}: ${ms} ms${was?.[k] ? ` (was ${was[k]})` : ""}`);
  if (!was) return writeFileSync(FILE, JSON.stringify(now, null, 2));
  for (const [k, ms] of Object.entries(now)) expect.soft(ms, k).toBeLessThan(worse(was[k] ?? Infinity));
});
