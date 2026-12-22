import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { emptyPlan } from "./examples";
import { schedule, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import type { LPSolver } from "./solver";
import { createNodeSolver } from "./solver-node";

const MON = "2026-12-07";
let solver: LPSolver;
beforeAll(async () => void (solver = await createNodeSolver()));

/** Free 09:00–09:30, 10:00–10:30, … on `gappy` days (half hours between events), 09:00–12:00 on the rest. */
function plan(gappy: number[], fn: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(MON);
  p.horizon.end = addDays(MON, 4);
  const cells = (from: number, to: number) => Array.from({ length: 48 }, (_, i) => (i >= from * 2 && i < to * 2 ? "1" : "0")).join("");
  p.capacity.weekGrid = Array.from({ length: 7 }, () => cells(9, 12)) as PlanInput["capacity"]["weekGrid"];
  p.capacity.weekday = [3, 3, 3, 3, 3, 3, 3];
  p.events = [9, 10, 11].map((h) => ({ id: `e${h}`, title: `Class ${h}`, category: "class", weekdays: gappy, start: `${String(h).padStart(2, "0")}:30`, end: `${h + 1}:00` })) as PlanInput["events"];
  p.work = [{ id: "a", name: "Essay", color: "#111111", minSession: 1, demand: { kind: "fixed", hours: 1 } }];
  fn(p);
  return p;
}
const outside = (s: Schedule) => s.days.flatMap((d) => d.sessions.filter((x) => x.outside).map(() => d.date));
const hoursOf = (s: Schedule, id: string) => Object.fromEntries(s.alloc[s.buckets.findIndex((b) => b.id === id)].flatMap((h, i) => (h > 0 ? [[s.days[i].date, h]] : [])));

describe("work never runs past the day's free time", () => {
  // whichever day the solver picks, only one has a gap an hour long
  it.each([0, 1, 2, 3, 4])("a sitting no gap of its day holds goes to the day with room (day %i)", async (k) => {
    const s = await schedule(plan([0, 1, 2, 3, 4].filter((d) => d !== k)), solver);
    expect(outside(s)).toEqual([]);
    expect(hoursOf(s, "a")).toEqual({ [addDays(MON, k)]: 1 });
    expect(s.buckets[0].shortfall).toBe(0);
    expect(s.days.reduce((t, d) => t + d.allocated, 0)).toBe(1);
  });

  it("with no day that holds it before its deadline, it isn't planned, and says it's short", async () => {
    const s = await schedule(plan([0, 1], (p) => void (p.work[0].deadline = addDays(MON, 1))), solver);
    expect(outside(s)).toEqual([]);
    expect(hoursOf(s, "a")).toEqual({});
    expect(s.buckets[0].shortfall).toBe(1);
    expect(s.issues.some((i) => /Essay/.test(i.message))).toBe(true);
  });

  it("what waits for it still comes after it", async () => {
    const s = await schedule(
      plan([0, 1], (p) => void p.work.push({ id: "b", name: "Hand in", color: "#222222", minSession: 0.5, after: ["a"], demand: { kind: "fixed", hours: 0.5 } })),
      solver,
    );
    expect(outside(s)).toEqual([]);
    const days = (id: string) => Object.keys(hoursOf(s, id));
    if (days("a").length && days("b").length) expect(days("b")[0] >= days("a").at(-1)!).toBe(true);
    // never both planned the wrong way round, never late in the evening
    expect(s.days.every((d) => d.sessions.every((x) => x.start + x.duration <= 12))).toBe(true);
  });

  it("hours you put on the day yourself stay there", async () => {
    const s = await schedule(plan([0], (p) => void p.locks.push({ workId: "a", date: MON, hours: 1 })), solver);
    expect(hoursOf(s, "a")).toEqual({ [MON]: 1 });
  });
});
