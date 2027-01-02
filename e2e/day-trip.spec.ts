import { expect, test, type Page } from "@playwright/test";
import { createTree } from "../src/core/history";
import { emptyPlan } from "../src/core/examples";
import { exportPlanJSON } from "../src/core/plan-file";
import type { PlanInput } from "../src/core/schema";

// Monday: SO at uni 9-11 and IRM there 17-19, home an hour away, and work that needs uni
const MONDAY = "2026-12-07";
const EVERY = Array.from({ length: 7 }, () => 10);
const plan: PlanInput = {
  ...emptyPlan(MONDAY),
  name: "Uni days",
  capacity: { ...emptyPlan(MONDAY).capacity, weekday: EVERY, weekGrid: EVERY.map(() => "0".repeat(16) + "1".repeat(26) + "0".repeat(6)) },
  places: [{ name: "home", home: true }, { name: "uni" }],
  travel: [{ a: "uni", b: "home", minutes: 60 }],
  events: [
    { id: "so", title: "SO", category: "class", weekdays: [0], start: "09:00", end: "11:00", place: "uni" },
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0], start: "13:00", end: "13:45", place: "home", flex: { earlier: 60, later: 120 } },
  ],
  work: [
    { id: "lab", name: "Lab report", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: MONDAY, places: ["uni"] },
    { id: "essay", name: "Essay", color: "#f472b6", demand: { kind: "fixed", hours: 4 }, deadline: "2026-12-11" },
  ],
};

async function open(page: Page, p: PlanInput) {
  await page.clock.install({ time: new Date(`${MONDAY}T08:30:00`) });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(p), log: [] })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  await expect(page.locator('[aria-label="Agenda"] li', { hasText: "SO" }).first()).toBeVisible();
  await settled(page);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning/i, { timeout: 20_000 });
}
const row = (page: Page, text: string) => page.locator('[aria-label="Agenda"] li', { hasText: text });
const shot = (page: Page, name: string) => (process.env.SHOT ? page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) : undefined);

test("Leave at…: the trip home waits, work that needs uni goes before it, and its usual time brings it back", async ({ page }) => {
  await open(page, plan);
  const home = row(page, "Commute uni → home");
  await expect(home).toContainText("11:00–12:00");
  await shot(page, "before");
  await home.getByRole("button", { name: "Leave at…" }).click();
  const ask = page.getByRole("dialog");
  await expect(ask).toContainText("Leave uni, Dec 7 only");
  await shot(page, "ask");
  await ask.getByLabel("Leave at").fill("10:00");
  await expect(ask).toContainText("You're there until 11:00 that day.");
  await ask.getByLabel("Leave at").fill("18:00");
  await ask.getByRole("button", { name: "Set" }).click();
  await settled(page);
  await expect(home).toContainText("18:00–19:00");
  await expect(home).toContainText("usually 11:00");
  await expect(row(page, "Lunch")).toContainText("not at home");
  const starts = await row(page, "Lab report").allInnerTexts();
  expect(starts.length).toBeGreaterThan(0);
  for (const t of starts) expect(t.match(/\d\d:\d\d/)![0] >= "11:00" && t.match(/\d\d:\d\d/)![0] < "18:00").toBe(true);
  await shot(page, "after");
  await home.getByRole("button", { name: "Leave at…" }).click();
  await ask.getByLabel("Leave at").fill("11:00");
  await ask.getByRole("button", { name: "Set" }).click();
  await settled(page);
  await expect(home).toContainText("11:00–12:00");
  await expect(home).not.toContainText("usually");
});

test("Go home between two classes, and stay out again; the same from the palette", async ({ page }) => {
  await open(page, { ...plan, work: [plan.work[1]], events: [...plan.events, { id: "irm", title: "IRM", category: "class", weekdays: [0], start: "17:00", end: "19:00", place: "uni" }] });
  await expect(row(page, "Commute")).toHaveCount(2);
  await row(page, "09:00–11:00").getByRole("button", { name: "Go home" }).click();
  await settled(page);
  await expect(row(page, "Commute")).toHaveCount(4);
  await expect(row(page, "Lunch")).not.toContainText("not at home");
  await shot(page, "between");
  await row(page, "09:00–11:00").getByRole("button", { name: "Stay out" }).click();
  await settled(page);
  await expect(row(page, "Commute")).toHaveCount(2);
  await page.keyboard.press("Control+k");
  await page.keyboard.type(">leave uni at 20:00 today");
  await shot(page, "palette");
  await page.keyboard.press("Enter");
  await settled(page);
  await expect(row(page, "Commute uni → home")).toContainText("20:00–21:00");
});
