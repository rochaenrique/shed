import { beforeEach, expect, it, vi } from "vitest";
import { scheduleStaged } from "@/core/schedule";
import { dayPlan } from "@/test/day-plan";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { COMMANDS } from "./commands";
import { currentLayoutId, resetLayoutsForTest } from "./layouts";
import { carriesOut, carryOut, type Running, type Screen } from "./run-command";
import { selectTask } from "./selection";
import { askedSetting, settingReached } from "./settings";
import { shows } from "./views";

// The commands alone: no page, no React. What each does in the whole app is in commands-1..4.test.tsx.

/** A screen that only notes what it's asked. */
const asked: string[] = [];
const screen = new Proxy({} as Screen, { get: (_, name: string) => (...a: unknown[]) => (asked.push([name, ...a.map((x) => JSON.stringify(x))].join(" ")), false) });

let app: Running;
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-09T10:05:00") });
  asked.length = 0;
  resetLayoutsForTest();
  selectTask("reviews");
  const inputs = dayPlan();
  const sched = (await scheduleStaged(inputs, null as never, [], { now: { date: "2026-12-09", minute: 605 } })).first;
  app = {
    inputs,
    sched,
    log: [],
    update: (m) => {
      const d = structuredClone(app.inputs!);
      app.inputs = (m(d) as PlanInput | void) ?? d;
    },
    record: (e: LogEntry[]) => void (app.log = [...app.log, ...e]),
    resolve: () => {},
    undo: () => void asked.push("undid"),
    redo: () => {},
    editing: null,
    blockTime: { change: async () => false, by: async () => false, open: () => {}, say: (t) => void asked.push(t) },
    blockActions: () => [],
    ask: async () => ["none"],
    screen,
  };
});

it("carries out every command, but those that live where a plan file, the desktop app or a view's own state is", () => {
  expect(COMMANDS.map((c) => c.id).filter((id) => !carriesOut(id))).toMatchInlineSnapshot(`
    [
      "routine-marker",
      "graph-relayout",
      "branches",
      "import",
      "export",
      "ics",
      "notion",
      "plan-clear",
      "example-finals",
      "example-release",
      "example-overload",
      "example-classes",
      "example-daily",
      "example-holiday",
      "example-markers",
      "example-routines",
      "example-semester",
      "settings",
      "assistants-allow",
      "assistants-read-only",
      "window-hide",
      "quit",
      "small-window-hide",
      "small-window-usual",
      "ics-in",
    ]
  `);
});

it("changes the plan and the log with no page", () => {
  carryOut("task-done", app);
  expect(app.log).toMatchObject([{ kind: "done", workId: "reviews" }]);
  carryOut("task-add-part", app);
  const made = app.inputs!.work.find((w) => w.parent === "reviews")!;
  expect(asked).toEqual([`reveal "${made.id}"`, `rename "${made.id}"`]);
  carryOut("far-days-off", app);
  expect(app.inputs!.coarse).toBe("off");
});

it("asks the screen for what only a page can do, and goes to the view first", () => {
  carryOut("undo", app);
  carryOut("view-review", app);
  carryOut("today-log-time", app);
  expect(currentLayoutId()).toBe("today");
  expect(asked).toEqual(['undoText "undo"', "undid", 'askToday "today-log-time"']);
});

it("goes to a setting: its view shows, and it is asked for there", () => {
  carryOut("setting-buffer", app);
  expect(shows("plan-settings")).toBe(true);
  expect(askedSetting()).toMatchObject({ where: "settings", id: "buffer" });
  // one with a place of its own is that place's command
  carryOut("setting-keys", app);
  expect(askedSetting()).toMatchObject({ id: "buffer" });
  settingReached(askedSetting()!);
  expect(askedSetting()).toBeNull();
});
