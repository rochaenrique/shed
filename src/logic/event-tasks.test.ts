import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { singleEventTasks } from "./event-tasks";

const makes = (id: string, name: string, dueOffset: number) => ({ id, name, hours: 1, from: -5, to: dueOffset });
it("the tasks of single events outside a project, the first due first", () => {
  const trip = { id: "trip", title: "Trip", category: "travel", start: "10:00", end: "12:00", date: "2026-12-16", generates: [makes("a", "Check in", -1), makes("b", "Pack", -2)] };
  const plan = { ...emptyPlan("2026-12-07"), events: [trip, { ...trip, id: "weekly", date: undefined, weekdays: [0] }, { ...trip, id: "plain", generates: undefined }] } as unknown as PlanInput;
  const made = singleEventTasks(plan);
  expect(made.map((m) => m.event.id)).toEqual(["trip"]);
  expect(made[0].tasks.map((w) => w.deadline)).toEqual(["2026-12-14", "2026-12-15"]);
  expect(singleEventTasks({ ...plan, events: [] })).toEqual([]);
});
