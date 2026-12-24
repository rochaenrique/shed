import { expect, it } from "vitest";
import type { LogEntry } from "@/core/log";
import type { ReviewRange } from "@/core/review";
import { dayPlan } from "@/test/day-plan";
import { isDone, reviewLists, triage } from "./review";
import { askedRange, fromDay, reviewDates, toDay } from "./review-range";

const TODAY = "2026-12-09";
const plan = dayPlan();
const week: ReviewRange = { from: "2026-12-07", to: "2026-12-13" };

it("names its dates, and which of the ones a press away they are", () => {
  const names = (r: ReviewRange) => {
    const d = reviewDates(r, TODAY, plan.horizon);
    return [d.title, d.unit, d.preset?.key, d.when];
  };
  expect(names(week)).toEqual(["Week of Dec 7 – Dec 13", "week", "this-week", "this week"]);
  expect(names(askedRange("next", week, plan))).toEqual(["Week of Dec 14 – Dec 20", "week", undefined, "in that week"]);
  expect(names({ from: "2026-10-01", to: "2026-10-31" })).toEqual(["Oct 2026", "month", undefined, "in Oct 2026"]);
  expect(names({ from: "2026-12-07", to: "2026-12-08" })).toEqual(["Dec 7 – Dec 8", "2 days", undefined, "in these days"]);
});

it("the first and last day never cross", () => {
  expect(fromDay(week, "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-13" });
  expect(fromDay(week, "2026-12-20")).toEqual({ from: "2026-12-20", to: "2026-12-20" });
  expect(toDay(week, "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-01" });
});

it("adds up every area, those with none too", () => {
  const log: LogEntry[] = [
    { id: "a", at: 1, kind: "checkin", workId: "proposal", date: "2026-12-08", hours: 2, block: "day" },
    { id: "b", at: 2, kind: "checkin", workId: "plants@2026-12-07", date: "2026-12-07", hours: 0.5, block: "day" },
    { id: "c", at: 3, kind: "done", workId: "proposal", date: "2026-12-08" },
  ];
  const r = reviewLists(plan, null, log, week, TODAY, false);
  expect(r.generated.actual).toBe(0.5);
  expect(r.total).toEqual({ planned: 0, actual: 2.5 });
  expect(r.maxH).toBe(2);
  expect([isDone(log, "proposal"), isDone(log, "letters")]).toEqual([true, false]);
});

it("triage: planned has no status of its own", () => {
  const d = dayPlan();
  triage(d, "letters", "backlog");
  expect(d.work.find((w) => w.id === "letters")!.status).toBe("backlog");
  triage(d, "letters", "next");
  expect(d.work.find((w) => w.id === "letters")).not.toHaveProperty("status");
});
