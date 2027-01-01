import { expect, test, type Page } from "@playwright/test";
import { projectExample } from "../src/core/examples";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function open(page: Page, edit: (plan: ReturnType<typeof projectExample>) => void) {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  const plan = projectExample("2026-12-07");
  edit(plan);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(plan), log: [] })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  await expect(today(page).getByTestId("day-kind")).toBeVisible();
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning…/i, { timeout: 20_000 });
}
const today = (page: Page) => page.getByTestId("today-view");
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test("several tasks of a List day are picked and edited together", async ({ page }) => {
  await open(page, (p) => {
    p.dayKind = "list";
    for (const name of ["Call the bank", "Water the plants", "Post the letter"]) p.work.push({ id: name, name, color: "#888888", deadline: "2026-12-07", demand: { kind: "fixed", hours: 0.5 } });
  });
  const rows = today(page).getByRole("list", { name: "The day's list" }).getByRole("listitem");
  const bar = page.getByRole("toolbar", { name: "The picked tasks" });
  await expect(rows.nth(2)).toBeVisible();
  const name = (i: number) => rows.nth(i).locator("[data-row-name] button");
  await name(0).focus();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(bar).toContainText("2 picked");
  await expect(name(1)).toBeFocused();
  // one more with Ctrl: nothing opens
  await name(2).click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("3 picked");
  await shot(page, "list-day-picked");
  await bar.getByRole("button", { name: "Priority…" }).click();
  await expect(page.getByRole("dialog")).toContainText("Priority of 3 tasks");
  await page.keyboard.press("Escape");
  // a button of one row is that row's alone
  await expect(bar).toContainText("3 picked");
  await name(1).focus();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
});

test("an exam with no work says so, and takes a task there is", async ({ page }) => {
  await open(page, (p) => void p.markers.push({ id: "x", date: "2026-12-18", title: "Calculus final", kind: "exam" }));
  const note = today(page).getByRole("group", { name: "Exam with no work" });
  await expect(note).toContainText("Calculus final is in 11 days (Dec 18), with no work linked to it.");
  await shot(page, "exam-note");
  await note.getByRole("button", { name: "Link work…" }).click();
  const dialog = page.getByRole("dialog", { name: "Work for Calculus final" });
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await shot(page, "exam-dialog");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toContainText("Linked: ");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(note).toHaveCount(0);
});

test("several events are given one category", async ({ page }) => {
  await open(page, (p) => {
    for (const [i, title] of ["Lab", "Lunch", "Seminar"].entries()) p.events.push({ id: `ev${i}`, title, category: i === 1 ? "meal" : "class", weekdays: [i], start: "12:00", end: "13:00" });
  });
  await page.keyboard.press("Control+k");
  await page.keyboard.type(">Open Events");
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Events" });
  await expect(list.getByRole("option").first()).toBeVisible();
  await page.waitForTimeout(600);
  await list.getByRole("option", { name: /Lab/ }).click();
  await list.getByRole("option", { name: /Seminar/ }).click({ modifiers: ["Shift"] });
  const details = page.getByRole("complementary", { name: "Events: details" });
  await expect(details).toContainText("3 picked");
  await shot(page, "events-picked");
  await details.getByLabel("Category").fill("uni");
  await page.keyboard.press("Enter");
  await expect(list.getByRole("option", { name: /uni · Mon|uni · Tue|uni · Wed/ })).toHaveCount(3);
});
