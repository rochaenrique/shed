import { afterEach, beforeAll, expect, it } from "vitest";
import { pomodoroRun } from "@/logic/pomodoro";
import { closeApp, loadApp, openApp, pass, pick, run } from "@/test/app";
import { dayFile } from "@/test/day-plan";

/** T from anywhere, in the whole app at 10:05: what it is on. The next block today is Grant proposal's, 11:00–13:15. */
beforeAll(loadApp, 120_000);
afterEach(closeApp);

const on = () => pomodoroRun()?.workId;

it("no block is on now: T starts on the selected task, not on the next block", async () => {
  await openApp(dayFile());
  await pick("letters");
  await run("pomodoro-toggle");
  expect(on()).toBe("letters");
}, 30_000);

it("nothing is selected: T starts on the next block; pressed again, it is off", async () => {
  await openApp(dayFile());
  await run("pomodoro-toggle");
  expect(on()).toBe("proposal");
  await run("pomodoro-toggle");
  await run("pomodoro-discard");
  expect(pomodoroRun()).toBeNull();
}, 30_000);

it("a block is on now: T starts on it, whatever is selected", async () => {
  await openApp(dayFile());
  await pass(60 * 60_000, 60_000);
  await pick("letters");
  await run("pomodoro-toggle");
  expect(on()).toBe("proposal");
}, 30_000);
