import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { dayHours, fixBlock, fixedBlocksOf, isFixed, unfixBlock } from "./fixed";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { gridFromWeekday } from "./week-grid";

const D = "2026-12-07"; // Monday
const D2 = "2026-12-08";

function plan(): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9);
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.work = [
    { id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 30 }, deadline: "2026-12-11" },
    { id: "b", name: "Beta", color: "#222222", demand: { kind: "fixed", hours: 12 }, deadline: "2026-12-12" },
  ];
  return p;
}

describe("fixed blocks", () => {
  it("moving one block keeps the task's other time that day (Move in Today used to lose it)", async () => {
    const p = plan();
    const s0 = await schedule(p, createNodeSolver());
    const had = dayHours(s0, "a", D);
    expect(had).toBeGreaterThan(1);
    const block = s0.days[0].sessions.find((x) => s0.buckets[x.bucketIndex].id === "a")!;
    const from = `${String(Math.floor(block.start)).padStart(2, "0")}:${String(Math.round((block.start % 1) * 60)).padStart(2, "0")}`;
    fixBlock(p, s0, { workId: "a", date: D, start: "15:00", hours: 1, from: { date: D, start: from } }, D);
    const s1 = await schedule(p, createNodeSolver());
    expect(dayHours(s1, "a", D)).toBeCloseTo(had, 5);
    expect(s1.days[0].sessions.some((x) => s1.buckets[x.bucketIndex].id === "a" && x.start === 15 && x.pinned)).toBe(true);
    expect(p.replanFrom).toBe(D);
  });

  it("two blocks fixed end to end are laid out as one, and move and unfix as one", async () => {
    const p = plan();
    fixBlock(p, null, { workId: "a", date: D, start: "09:00", hours: 1 });
    fixBlock(p, null, { workId: "a", date: D, start: "10:00", hours: 2 });
    const s = await schedule(p, createNodeSolver());
    // the layout's one block, with two pins underneath
    expect(s.days[0].sessions.find((x) => x.pinned)).toMatchObject({ start: 9, duration: 3 });
    for (const end of ["12:00", undefined]) {
      const q = structuredClone(p);
      fixBlock(q, s, { workId: "a", date: D2, start: "09:00", hours: 3, from: { date: D, start: "09:00", end } });
      expect(q.locks.filter((l) => l.start)).toEqual([{ workId: "a", date: D2, start: "09:00", hours: 3 }]);
    }
    expect(isFixed(p.locks, "a", D, 540, 720)).toBe(true);
    unfixBlock(p, "a", D, "09:00", undefined, "12:00");
    expect(p.locks).toEqual([]);
  });

  it("moving a block to another day takes its time from the first day to the second", async () => {
    const p = plan();
    const s0 = await schedule(p, createNodeSolver());
    const [h1, h2] = [dayHours(s0, "a", D), dayHours(s0, "a", D2)];
    fixBlock(p, s0, { workId: "a", date: D2, start: "09:00", hours: 1, from: { date: D, start: "09:00" } });
    const s1 = await schedule(p, createNodeSolver());
    expect(dayHours(s1, "a", D)).toBeCloseTo(h1 - 1, 5);
    expect(dayHours(s1, "a", D2)).toBeCloseTo(h2 + 1, 5);
  });

  it("moving a block that's over (not checked in) keeps the task's other time later that day", async () => {
    const p = plan();
    p.locks.push({ workId: "a", date: D, hours: 1, start: "09:00" }, { workId: "a", date: D, hours: 1, start: "14:00" }, { workId: "a", date: D, hours: 0 });
    const s = await schedule(p, createNodeSolver());
    fixBlock(p, s, { workId: "a", date: D, start: "16:00", hours: 1, from: { date: D, start: "09:00", end: "10:00" }, now: 13 * 60 }, D);
    expect(p.locks.filter((l) => l.start).map((l) => l.start).sort()).toEqual(["14:00", "16:00"]);
    expect(p.locks.filter((l) => l.date === D).reduce((x, l) => x + l.hours, 0)).toBeCloseTo(2);
  });

  it("listed: timed blocks and held hours, not the 0h bookkeeping; unfix lets the planner decide that day again", async () => {
    const p = plan();
    const s0 = await schedule(p, createNodeSolver());
    fixBlock(p, s0, { workId: "b", date: D2, start: "10:00", hours: 1, from: { date: D, start: "09:00" } });
    expect(p.locks.some((l) => l.workId === "b" && l.hours === 0)).toBe(dayHours(s0, "b", D) <= 1);
    expect(fixedBlocksOf(p.locks, "b").every((l) => l.start || l.hours > 0)).toBe(true);
    unfixBlock(p, "b", D2);
    expect(p.locks.some((l) => l.workId === "b" && l.date === D2)).toBe(false);
  });

  it("a task at a set time: fixing a block moves its set time", async () => {
    const p = plan();
    p.work[1].setTime = { date: D, start: "10:00" };
    const s0 = await schedule(p, createNodeSolver());
    fixBlock(p, s0, { workId: "b", date: D2, start: "14:00", hours: 1 });
    expect(p.work[1].setTime).toEqual({ date: D2, start: "14:00" });
    expect(p.locks.some((l) => l.workId === "b")).toBe(false);
  });
});
