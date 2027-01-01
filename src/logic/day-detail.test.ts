import { beforeAll, expect, it } from "vitest";
import { schedule, type Schedule } from "@/core/schedule";
import { createNodeSolver } from "@/core/solver-node";
import { dayPlan } from "@/test/day-plan";
import { changeThatDay, dayDetail, logDayHours, loggedOn, readReplacement } from "./day-detail";
import { planIssues } from "./issues";

const DAY = "2026-12-08";
const plan = dayPlan();
let sched: Schedule;
beforeAll(async () => void (sched = await schedule(plan, createNodeSolver())));

it("a day: events and sessions in order, inside whole hours", () => {
  const d = dayDetail(plan, sched, DAY)!;
  expect(d.rows).toHaveLength(d.events.length + d.day.sessions.length);
  expect(d.rows.map((r) => r.at)).toEqual(d.rows.map((r) => r.at).sort((a, b) => a - b));
  expect(d.rows.every((r) => r.at >= d.from && r.at <= d.to)).toBe(true);
  expect(dayDetail(plan, sched, "2030-01-01")).toBeNull();
});

it("hours logged for the whole day", () => {
  const log = logDayHours("proposal", DAY, 1.5);
  expect(loggedOn(log, DAY)("proposal")).toBe(1.5);
  expect(loggedOn(log, "2026-12-09")("proposal")).toBeUndefined();
});

it("an event changed that day only: one change, and back as it was", () => {
  const d = dayPlan();
  d.eventChanges = [];
  const e = dayDetail(plan, sched, DAY)!.events[0];
  changeThatDay(d, e, { cancel: true });
  changeThatDay(d, e, readReplacement("exam:  Final "));
  expect(d.eventChanges).toMatchObject([{ eventId: e.eventId, date: DAY, category: "exam", title: "Final" }]);
  // under the day it was moved from, and still on the day it's on
  changeThatDay(d, { ...e, movedFrom: "2026-12-07" }, readReplacement("Party"));
  expect(d.eventChanges[1]).toMatchObject({ date: "2026-12-07", day: DAY, title: "Party" });
  changeThatDay(d, e, null);
  expect(d.eventChanges).toHaveLength(1);
});

it("issues: folded only under too much work", () => {
  const issues = [{ severity: "warning", message: "a", folded: true }, { severity: "info", message: "b" }] as unknown as Schedule["issues"];
  const says = (s: Partial<Schedule> | null, error: string | null = null) => {
    const { folded, issues: i } = planIssues(s as Schedule | null, error);
    return [folded.map((x) => x.message), i.map((x) => x.message)];
  };
  expect(says({ issues, overcommit: null }, "no")).toEqual([[], ["Could not schedule: no", "a", "b"]]);
  expect(says({ issues, overcommit: { total: 1 } as Schedule["overcommit"] })).toEqual([["a"], ["b"]]);
});
