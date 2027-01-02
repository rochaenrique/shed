import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { viewLog, type LogEntry } from "@/core/log";
import { headNode } from "@/core/history";
import { aDay, DAY_AT } from "@/test/a-day";
import { VIEWS } from "./dock";

beforeEach(() => void vi.useFakeTimers({ now: new Date(DAY_AT), toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

it("goes through a morning by commands and reads every view, with no page", { timeout: 30_000 }, async () => {
  expect(typeof document).toBe("undefined");
  const { steps, views, ended, saved } = await aDay();
  expect(Object.keys(views)).toEqual(VIEWS.map((v) => v.id));
  expect({ steps, views }).toMatchInlineSnapshot(`
    {
      "steps": [
        "view-plan",
        "  0 log entries, 1 versions, 45h planned",
        "block-done (History essay 630–720)",
        "  1 log entries, 2 versions, 45h planned",
        "block-longer (Calculus midterm prep 630–735)",
        "  Calculus midterm prep: 10:30–12:45, 30m longer.",
        "  1 log entries, 3 versions, 45h planned",
        "block-skip (Calculus midterm prep 630–765)",
        "  2 log entries, 4 versions, 45h planned",
        "task-add-part",
        "  asks the screen: reveal",
        "  asks the screen: rename",
        "  2 log entries, 5 versions, 45h planned",
        "undo-plan",
        "  2 log entries, 5 versions, 45h planned",
        "redo-plan",
        "  2 log entries, 5 versions, 45h planned",
        "task-done",
        "  3 log entries, 5 versions, 35h planned",
        "far-days-off",
        "  3 log entries, 6 versions, 35h planned",
        "replan",
        "  3 log entries, 6 versions, 35h planned",
        "view-review",
        "  3 log entries, 6 versions, 35h planned",
        "showing: review, review, selection",
        "the status bar: 0 to look at, 0 overdue",
      ],
      "views": {
        "archived": "Nothing yet. A task or project comes here 30 days after all of it is finished (Settings).",
        "branches": "main",
        "calendar": "2026-12-07 1, 2026-12-08 1, 2026-12-09 1, 2026-12-10 2, 2026-12-11 1, 2026-12-12 0, 2026-12-13 0",
        "events": "5 events",
        "focus": "nothing left to do",
        "graph": "6 tasks, 0 links",
        "keys": "520 actions with keys",
        "markers": "0 markers, 1 changes, 1 days off",
        "places": "0 places, 0 ways between them",
        "plan-settings": "ends 2026-12-27, 4 things to say of it",
        "pomodoro": "no block",
        "range": "240 minutes free, 0 tasks here, 4 others",
        "review": "1h30 logged, 1h30 planned, 2 deadlines ahead",
        "routine": "4 events; 7 days",
        "routines": "1 routines",
        "selection": "Calculus midterm prep: ",
        "tasks": "6 rows, 2 done; 4 with a next block",
        "text": "73 lines",
        "timeline": "4 deadlines, 0 finishes",
        "today": "1 rows, 0m planned, 1h30 done; 0 overdue; History essay 1h30 of 12h · 10h30 left · due Dec 25; Part 1 finished · 0m in all",
        "week": "7 days, 5 blocks",
      },
    }
  `);
  // checked in, skipped and finished are in the log; what was changed in the plan is a version
  expect(viewLog(ended.log).checkins.size).toBeGreaterThan(0);
  expect(viewLog(ended.log).done.size).toBe(1);
  // what was saved on leaving is what it ended with (a file keeps the log in order of time)
  const byId = (l: LogEntry[]) => new Map(l.map((e) => [e.id, e]));
  expect(byId(saved.log)).toEqual(byId(ended.log));
  expect(headNode(saved.tree).inputs).toEqual(headNode(ended.tree).inputs);
});

it("the same as a List day: switched, timed from task to task, and back to clock times and again with nothing lost", { timeout: 30_000 }, async () => {
  const { steps, views, ended } = await aDay("list", (m) => void vi.setSystemTime(Date.now() + m * 60_000));
  expect({ steps, today: views.today, week: views.week, review: views.review }).toMatchInlineSnapshot(`
    {
      "review": "45m logged, 1h15 planned, 3 deadlines ahead",
      "steps": [
        "day-list",
        "  asks: How long will you work today, from now? 1h45",
        "  0 log entries, 2 versions, 24h15 planned",
        "  the list: 1h15 left of about 1h15: Cookout · Say who brings what 30m, Cookout · Buy food and drinks 15m, Cookout · Get the yard ready 30m",
        "timer-start",
        "  0 log entries, 2 versions, 24h15 planned",
        "  the list: 1h15 left of about 1h15: Cookout · Say who brings what 30m, Cookout · Buy food and drinks 15m, Cookout · Get the yard ready 30m",
        "+25m: Say who brings what · 25m",
        "timer-2",
        "  0 log entries, 2 versions, 24h15 planned",
        "  the list: 25m done · 50m left of about 1h15: Cookout · Say who brings what 30m, Cookout · Buy food and drinks 15m, Cookout · Get the yard ready 30m",
        "+20m: Buy food and drinks · 45m",
        "timer-unsure",
        "  0 log entries, 2 versions, 24h15 planned",
        "  the list: 45m done · 30m left of about 1h15: Cookout · Say who brings what 30m, Cookout · Buy food and drinks 15m, Cookout · Get the yard ready 30m",
        "+5m: Not sure yet · 50m",
        "timer-stop",
        "  0 log entries, 2 versions, 24h15 planned",
        "  the list: 50m done · 25m left of about 1h15: Cookout · Say who brings what 30m, Cookout · Buy food and drinks 15m, Cookout · Get the yard ready 30m",
        "timer-log",
        "  3 log entries, 2 versions, 24h15 planned",
        "  the list: 50m done · 25m left of about 1h15: Cookout · Say who brings what 15m, Cookout · Buy food and drinks 15m",
        "day-keep-on",
        "  3 log entries, 3 versions, 24h15 planned",
        "  the list: 50m done · 25m left of about 1h15: Cookout · Say who brings what 15m, Cookout · Buy food and drinks 15m",
        "day-timeline",
        "  3 log entries, 4 versions, 24h15 planned",
        "day-usual",
        "  3 log entries, 5 versions, 24h15 planned",
        "day-list",
        "  asks: How long will you work today, from now? 1h",
        "  3 log entries, 6 versions, 24h15 planned",
        "  the list: 50m done · 30m left of about 1h15: Cookout · Say who brings what 15m, Cookout · Buy food and drinks 15m",
        "view-review",
        "  3 log entries, 6 versions, 24h15 planned",
        "  the list: 50m done · 30m left of about 1h15: Cookout · Say who brings what 15m, Cookout · Buy food and drinks 15m",
        "showing: review, review, selection",
        "the status bar: 3 to look at, 0 overdue",
      ],
      "today": "50m done · 30m left of about 1h15; Cookout · Say who brings what 15m, Cookout · Buy food and drinks 15m",
      "week": "7 days, 8 blocks",
    }
  `);
  const logged = [...viewLog(ended.log).checkins.values()];
  // 25m on the first, 20m on the second, 5m on nothing in particular
  expect(logged.map((c) => Math.round(c.hours * 60)).sort((a, b) => a - b)).toEqual([5, 20, 25]);
});
