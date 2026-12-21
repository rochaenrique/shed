import { readFileSync } from "node:fs";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";
import { expect, test, type Page } from "@playwright/test";

// A layout switch is instant: from the key or the click to the first paint of the new layout (its tab chosen and its
// panels shown) stays under a budget. The budget is generous (a CI machine is slow, and headless Chrome's frames are
// not a screen's: two frames, ~33 ms, are in every number); it is there to catch a switch that mounts every view
// again, renders the whole planner again or waits for a re-plan, which took 250-500 ms on the long plan.
const NOW = new Date("2027-01-13T10:00:00");
const BUDGET_MS = Number(process.env.LAYOUT_SWITCH_BUDGET_MS ?? 200);
// the long plan (266 task rows, weeks of events) costs more to show, and the whole suite runs beside it: now ~80 ms alone,
// ~150 ms under load; the lag it had was a median of 250 ms alone, worst 500
const LONG_BUDGET_MS = Number(process.env.LAYOUT_SWITCH_LONG_BUDGET_MS ?? 250);
const TABS = ["Today", "Plan", "Setup", "Review"];
const KEYS = ["Alt+1", "Alt+2", "Alt+3", "Alt+4"];

async function open(page: Page) {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layouts" })).toBeVisible();
  await expect(page.getByTestId("solve-state")).toHaveText(/(planned|solved) in/);
  // let the first plan, the fonts and the idle work settle
  await page.clock.resume();
  await page.waitForTimeout(1500);
}

/** Arms a timer for the next event of `type`: it stops at the first paint after the target tab is selected. */
async function arm(page: Page, type: "keydown" | "click", name: string) {
  await page.evaluate(
    ([type, name]) => {
      const w = window as unknown as { __switch?: Promise<number> };
      w.__switch = new Promise<number>((resolve) => {
        const on = (e: Event) => {
          if (type === "click" && !(e.target as HTMLElement).closest?.(`[role=tab][data-layout]`)) return;
          window.removeEventListener(type, on, true);
          const t0 = performance.now();
          const done = () => {
            const tab = [...document.querySelectorAll<HTMLElement>("[data-layout][role=tab]")].find((b) => b.textContent?.startsWith(name));
            // the tab is chosen and the panels are the layout's (not the one before)
            const shown = document.querySelector<HTMLElement>("[data-dock]")?.dataset.layout;
            if (tab?.getAttribute("aria-selected") === "true" && shown && shown === tab.dataset.layout) {
              // the frame after this one is the first that can show it
              requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t0)));
            } else requestAnimationFrame(done);
          };
          done();
        };
        window.addEventListener(type, on, true);
      });
    },
    [type, name] as const,
  );
}
const result = (page: Page) => page.evaluate(() => (window as unknown as { __switch: Promise<number> }).__switch);

async function round(page: Page, how: "key" | "click") {
  const ms: number[] = [];
  // Plan → Today → Plan → Setup → Review → Today … : every layout is entered more than once
  for (const i of [0, 1, 2, 3, 0, 1, 3, 2, 1, 0]) {
    await arm(page, how === "key" ? "keydown" : "click", TABS[i]);
    if (how === "key") await page.keyboard.press(KEYS[i]);
    else await page.getByRole("tab", { name: TABS[i], exact: false }).first().click();
    ms.push(await result(page));
    await page.waitForTimeout(150);
  }
  return ms;
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const report = (what: string, ms: number[]) => console.log(`layout switch by ${what}: median ${median(ms).toFixed(0)} ms, worst ${Math.max(...ms).toFixed(0)} ms, all ${ms.map((m) => m.toFixed(0)).join(" ")}`);

test("a layout switch by key paints within the budget (example plan)", async ({ page }) => {
  await open(page);
  const ms = await round(page, "key");
  report("key", ms);
  expect(median(ms)).toBeLessThan(BUDGET_MS);
  expect(Math.max(...ms)).toBeLessThan(BUDGET_MS * 3);
});

test("a layout switch by click paints within the budget (example plan)", async ({ page }) => {
  await open(page);
  const ms = await round(page, "click");
  report("click", ms);
  expect(median(ms)).toBeLessThan(BUDGET_MS);
  expect(Math.max(...ms)).toBeLessThan(BUDGET_MS * 3);
});

test("a layout switch never asks for a plan", async ({ page }) => {
  await open(page);
  // the plan from opening is done (a busy machine may still be refining it)
  await expect(page.getByTestId("refining")).toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __plans: number };
    w.__plans = 0;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="refining"]')) w.__plans++;
    }).observe(document.body, { subtree: true, childList: true });
  });
  for (const k of KEYS) {
    await page.keyboard.press(k);
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __plans: number }).__plans)).toBe(0);
  await expect(page.getByTestId("solve-state")).toHaveText(/(planned|solved) in/);
});

// the big plan (src/core/fixtures/long-run.json), through the app's own Import
test("a layout switch by key on the long plan", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "long-run.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(JSON.parse(readFileSync("src/core/fixtures/long-run.json", "utf8"))), log: [] })) });
  const ok = page.getByRole("button", { name: "Open" });
  if (await ok.isVisible({ timeout: 3000 }).catch(() => false)) await ok.click();
  await page.waitForFunction(() => /Long plan/.test(document.body.innerText) || [...document.querySelectorAll("input")].some((i) => /Long plan/.test(i.value)), null, { timeout: 30_000 });
  await page.waitForTimeout(4000);
  const ms = await round(page, "key");
  report("key (long plan)", ms);
  expect(median(ms)).toBeLessThan(LONG_BUDGET_MS);
  expect(Math.max(...ms)).toBeLessThan(LONG_BUDGET_MS * 3);
});
