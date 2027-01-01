import { expect, test, type Page } from "@playwright/test";
import { projectExample } from "../src/core/examples";
import { createTree } from "../src/core/history";
import { exportPlanJSON } from "../src/core/plan-file";

// The example plan starts the Monday after the first visit; the second visit is on that Monday, so there is a today
const FIRST = new Date("2026-12-04T10:00:00");
const MONDAY = new Date("2026-12-07T10:05:00");

async function open(page: Page) {
  await page.clock.install({ time: FIRST });
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.clock.setSystemTime(MONDAY);
  await page.reload();
  await page.getByRole("tablist", { name: "Layout" }).getByRole("tab", { name: "Today" }).click();
  // the plan with many tasks, one after another
  const plan = projectExample("2026-12-07");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "app.shed.json", mimeType: "application/json", buffer: Buffer.from(exportPlanJSON({ tree: createTree(plan), log: [] })) });
  const ok = page.getByRole("button", { name: "Open", exact: true });
  await ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {});
  await expect(page.locator('[aria-label="Agenda"] [data-block]').first()).toBeVisible();
  await settled(page);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning…/i, { timeout: 20_000 });
}
const today = (page: Page) => page.getByTestId("today-view");
const rows = (page: Page) => today(page).getByRole("list", { name: "The day's list" }).getByRole("listitem");
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

const timer = (page: Page) => today(page).getByTestId("timer");
const later = async (page: Page, minutes: number) => {
  await page.clock.runFor(1000);
  await page.clock.fastForward(minutes * 60_000);
  await page.clock.runFor(1100);
};

test("I have 30m, then the timer: switch, both, a finish, a reload, and Stop adds up", async ({ page }) => {
  // a whole day in one go
  test.slow();
  await open(page);
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await settled(page);

  // H, a length, Enter: the timer is on for the one it offers first
  await page.keyboard.press("h");
  await expect(page.getByLabel("Time I have")).toBeFocused();
  await shot(page, "timer-1-have");
  await page.keyboard.press("Enter");
  await expect(timer(page)).toBeVisible();
  await expect(page.getByRole("group", { name: "I have" })).toHaveCount(0);
  await later(page, 10);
  await expect(timer(page).getByRole("timer")).toBeVisible();
  // the time left of its part first; a press turns it into the time worked, then the day's
  await expect(timer(page).getByTestId("timer-says")).toContainText(/^left today · 10m worked · 4h50 left of the day/);
  await timer(page).getByRole("timer").getByRole("button").click();
  await expect(timer(page).getByRole("timer")).toContainText(/^10:/);
  await timer(page).getByRole("timer").getByRole("button").click();
  await expect(timer(page).getByRole("timer")).toContainText(/^4:(50:00|49:)/);
  await shot(page, "timer-2-day");
  await timer(page).getByRole("timer").getByRole("button").click();
  await timer(page).getByRole("timer").getByRole("button").click();
  await expect(timer(page).getByTestId("timer-says")).toContainText(/^left today/);
  await expect(today(page).getByLabel("Day summary")).toContainText("10m done");
  await shot(page, "timer-2-going");

  // the numbers switch; with Shift both are on
  await page.keyboard.press("2");
  await page.keyboard.press("Shift+Digit1");
  await expect(timer(page).getByRole("radio", { name: "Share the time" })).toBeVisible();
  await later(page, 20);
  await shot(page, "timer-3-two");

  // elsewhere, a line of it; a reload doesn't stop it
  await page.keyboard.press("Alt+2");
  await expect(page.getByTestId("timer-strip")).toBeVisible();
  await shot(page, "timer-4-strip");
  await page.reload();
  await expect(page.getByTestId("timer-strip")).toBeVisible();
  await page.keyboard.press("Alt+1");
  await expect(timer(page)).toBeVisible();

  // S stops and asks; Enter logs
  await page.keyboard.press("s");
  const asks = today(page).getByTestId("timer-stopped");
  await expect(asks).toBeVisible();
  await expect(asks.getByRole("listitem")).toHaveCount(2);
  await shot(page, "timer-5-stopped");
  await expect(asks.getByRole("button", { name: /^Log 30m/ })).toBeFocused();

  // one taken off comes back by "Another task…": the app's task list, the day's own first; Enter picks, and the keys are in its time
  await asks.locator("[data-timer-share]").last().getByRole("button", { name: /^Not on / }).click();
  await expect(asks.getByRole("listitem")).toHaveCount(1);
  await asks.getByRole("button", { name: "Another task…" }).click();
  const pick = page.getByRole("dialog", { name: "Which other task did the time go to?" });
  await expect(pick.getByLabel("Search tasks")).toBeFocused();
  await expect(pick.getByRole("listbox").getByText("Today's list")).toBeVisible();
  await shot(page, "timer-5b-another");
  await page.keyboard.press("Escape");
  await expect(pick).toHaveCount(0);
  await expect(asks.getByRole("button", { name: "Another task…" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pick.getByLabel("Search tasks")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pick).toHaveCount(0);
  await expect(asks.getByRole("listitem")).toHaveCount(2);
  const time = asks.locator("[data-timer-share]").last().getByRole("textbox");
  await expect(time).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("10m");
  await page.keyboard.press("Tab");
  await expect(time).toHaveValue("10m");
  await shot(page, "timer-5c-added");
  // a long path doesn't squeeze the name: it stays on one line
  await page.keyboard.press("Escape");
  await asks.getByRole("button", { name: "Another task…" }).click();
  await page.keyboard.type("saving and loading");
  await page.keyboard.press("Enter");
  const long = asks.locator("[data-timer-share]").last();
  await expect(long).toContainText("Saving and loading");
  await shot(page, "timer-5d-long");
  expect((await long.getByText("Saving and loading", { exact: true }).boundingBox())!.height).toBeLessThan(30);
  await long.getByRole("button", { name: /^Not on / }).click();
  await expect(asks.getByRole("listitem")).toHaveCount(2);
  await asks.getByRole("button", { name: /^Log 30m/ }).focus();
  await page.keyboard.press("Enter");
  await settled(page);
  await expect(asks).toHaveCount(0);
  await expect(today(page).getByLabel("Day summary")).toContainText("30m done");
  await expect(today(page).getByLabel("Completed").getByRole("listitem")).toHaveCount(2);
  await shot(page, "timer-6-logged");
});

test("Pomodoro on a List day is the timer with rests", async ({ page }) => {
  await open(page);
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await settled(page);
  await page.getByRole("tab", { name: "Pomodoro" }).click();
  const view = page.getByTestId("pomodoro-view");
  await shot(page, "timer-7-pomodoro");
  await view.getByRole("button", { name: "Start", exact: true }).click();
  await expect(view.getByRole("timer")).toContainText(/2[45]:\d\dFocus 1 of 4/);
  await later(page, 26);
  await expect(view.getByRole("timer")).toHaveAttribute("data-phase", "rest");
  await later(page, 5);
  await expect(view.getByRole("timer")).toContainText("Focus 2 of 4");
  // rests don't count
  await expect(view.getByTestId("timer-worked")).toHaveText(/^26:/);
  await shot(page, "timer-8-rests");
  // too much rest is said, with a way out; and off, the timer goes on
  await view.getByRole("textbox", { name: "Rest, minutes" }).fill("20m");
  await page.keyboard.press("Enter");
  await expect(view.getByRole("alert")).toContainText("Too much rest");
  await view.getByRole("alert").getByRole("button", { name: "Use 25 · 5" }).click();
  await expect(view.getByRole("alert")).toHaveCount(0);
  await view.getByRole("button", { name: "Pomodoro off" }).click();
  await expect(view.getByTestId("timer-says")).toContainText("26m worked");
});

test("a pomodoro on a timer that's on, by key: the time so far counts for its first focus, or not", async ({ page }) => {
  await open(page);
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await settled(page);
  await today(page).getByRole("button", { name: "Start", exact: true }).click();
  await later(page, 15);
  await page.keyboard.press("t");
  const face = timer(page).getByRole("timer");
  await expect(face).toContainText(/^9:\d\dFocus 1 of 4/);
  await timer(page).getByRole("switch", { name: /Count the 15m before it/ }).click();
  await expect(face).toContainText(/^2[45]:\d\d/);
  await expect(timer(page).getByTestId("timer-worked")).toHaveText(/^15:/);
  // from any layout: what's left, and off again
  await page.keyboard.press("Alt+2");
  const chip = page.getByTestId("pomodoro-chip");
  await expect(chip).toContainText(/2[45]:\d\d focus 1 of 4/);
  await chip.getByRole("button", { name: "Stop the pomodoro" }).click();
  await expect(chip).toHaveText("Pomodoro");
  await expect(page.getByTestId("timer-strip")).toContainText("15m");
});

test("on a Timeline day, to try out: Start is there with the switch on, and Stop checks the block in", async ({ page }) => {
  await open(page);
  await expect(today(page).getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Pomodoro" }).click();
  await page.getByRole("switch", { name: "Timer on Timeline days too" }).click();
  await shot(page, "timer-9-switch");
  await page.keyboard.press("Alt+1");
  await shot(page, "timer-10-start");
  await today(page).getByRole("button", { name: "Start", exact: true }).click();
  await expect(timer(page)).toBeVisible();
  await later(page, 20);
  await shot(page, "timer-11-timeline");
  // the numbers, as on a List day
  await page.keyboard.press("2");
  await later(page, 10);
  await page.keyboard.press("s");
  const asks = today(page).getByTestId("timer-stopped");
  await expect(asks.getByRole("listitem")).toHaveCount(2);
  await shot(page, "timer-12-stopped");
  await page.keyboard.press("Enter");
  await settled(page);
  await expect(asks).toHaveCount(0);
  // as long as what was logged, to the minute
  await expect(today(page)).not.toContainText("20m of 15m");
  await shot(page, "timer-13-logged");
  // one Undo brings the question back
  await page.keyboard.press("Control+z");
  await expect(asks).toBeVisible();
});

test("Log time: the task is picked from the list, then how long", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type(">log time on something");
  await page.keyboard.press("Enter");
  const pick = page.getByRole("dialog", { name: "Which task did you work on?" });
  await expect(pick.getByLabel("Search tasks")).toBeFocused();
  await expect(pick.getByRole("listbox").getByText("Today's plan")).toBeVisible();
  await shot(page, "log-1-pick");
  await page.keyboard.type("saving and loading");
  await page.keyboard.press("Enter");
  await expect(pick).toHaveCount(0);
  const form = today(page).getByLabel("Log time", { exact: true });
  await expect(form.getByLabel("How long")).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("45m");
  await shot(page, "log-2-form");
  await form.getByRole("button", { name: "Log", exact: true }).click();
  await settled(page);
  await expect(form).toHaveCount(0);
  await expect(today(page).getByLabel("Completed")).toContainText("Saving and loading");
  await shot(page, "log-3-logged");
});

test("the timer set right while it runs: minutes, when it began, a break; Undo; and Stop asks about the same time", async ({ page }) => {
  test.slow();
  await open(page);
  await today(page).getByTestId("day-kind").click();
  await today(page).getByRole("button", { name: "Make it a List day…" }).click();
  await page.getByLabel("Hours", { exact: true }).fill("5h");
  await page.keyboard.press("Enter");
  await settled(page);
  await page.keyboard.press("h");
  await page.keyboard.press("Enter");
  await expect(timer(page)).toBeVisible();
  const time = timer(page).getByTestId("timer-says");
  // just started: it may have begun earlier, in one press, which Undo takes back; then the offer goes by itself
  const earlier = timer(page).getByRole("group", { name: "Began earlier?" });
  await shot(page, "timer-5-began");
  await earlier.getByRole("button", { name: "10m ago" }).click();
  await expect(time).toContainText("· 10m worked");
  await expect(earlier).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(time).toContainText("· 0m worked");
  await expect(time).toContainText("· Ends at 10:35");
  await later(page, 30);
  await expect(earlier).toHaveCount(0);
  await expect(time).toContainText("· 30m worked");

  // its button opens it, with the keys in its field
  const right = timer(page).getByRole("button", { name: "Set it right" });
  await right.click();
  const form = timer(page).getByRole("form", { name: "Set the timer right" });
  await expect(form.getByLabel("Began")).toBeFocused();
  await form.getByRole("button", { name: "10m", exact: true }).click();
  await expect(form.getByRole("status")).toContainText(/^Began at 10:25\. 30m → 10m: /);
  await form.getByLabel("Began").fill("");
  await form.getByLabel("Began").pressSequentially("9:50");
  await expect(form.getByRole("status")).toContainText(/^Began at 09:50\. 30m → 45m: 15m more for /);
  await shot(page, "timer-6-fix");
  await expect(time).toContainText("· 30m worked");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  await expect(time).toContainText("· 45m worked");
  await expect(today(page).getByLabel("Day summary")).toContainText("45m done");

  // Undo takes it back; the quick ones are a press
  await page.keyboard.press("Control+z");
  await expect(time).toContainText("· 30m worked");
  await right.click();
  await form.getByRole("button", { name: "+15m" }).click();
  await expect(time).toContainText("· 45m worked");
  await form.getByRole("radio", { name: "I had a break" }).click();
  await expect(form.getByLabel("From")).toBeFocused();
  await page.keyboard.type("10:10");
  await page.keyboard.press("Tab");
  await page.keyboard.type("10:20");
  await shot(page, "timer-7-break");
  await page.keyboard.press("Enter");
  await expect(time).toContainText("· 35m worked");
  await page.keyboard.press("s");
  await expect(today(page).getByTestId("timer-stopped").getByRole("button", { name: /^Log 35m/ })).toBeFocused();
});
