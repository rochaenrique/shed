import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { toMinutes } from "./events";
import { entry } from "./log";
import { schedule, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { applySlot, divide, freeSlot, otherTimes, removeSlot, slotContents, slotFree, slotSuggestions, swapSlots } from "./slots";
import { createNodeSolver } from "./solver-node";
import { gridFromWeekday } from "./week-grid";

const D = "2026-12-07"; // Monday
const H = (hhmm: string) => toMinutes(hhmm);

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9); // 09:00-17:00
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.events = [{ id: "sd", title: "SD", category: "class", start: "12:00", end: "13:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }];
  p.work = [
    { id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 20 }, deadline: "2026-12-11" },
    { id: "b", name: "Beta", color: "#222222", demand: { kind: "fixed", hours: 12 }, deadline: "2026-12-12" },
    { id: "c", name: "Gamma", color: "#333333", demand: { kind: "fixed", hours: 6 }, deadline: "2026-12-13" },
  ];
  patch(p);
  return p;
}
const sessionsIn = (s: Schedule, date: string, a: number, b: number) =>
  s.days.find((d) => d.date === date)!.sessions.filter((x) => x.start * 60 < b && (x.start + x.duration) * 60 > a).map((x) => [s.buckets[x.bucketIndex].id, x.start * 60, (x.start + x.duration) * 60]);

describe("slots", () => {
  it("divide free time in order: even shares, the last takes the rest", () => {
    expect(divide([[600, 660], [720, 840]], [{ workId: "a" }, { workId: "b" }])).toEqual([
      { workId: "a", start: 600, minutes: 60 },
      { workId: "a", start: 720, minutes: 30 },
      { workId: "b", start: 750, minutes: 90 },
    ]);
    expect(divide([[600, 720]], [{ workId: "a", minutes: 30 }, { workId: "b" }]).map((x) => [x.workId, x.minutes])).toEqual([
      ["a", 30],
      ["b", 90],
    ]);
  });

  it("focus: the range's free time goes to one task, around the class, grouped and removable", async () => {
    const p = plan();
    const s0 = await schedule(p, createNodeSolver());
    expect(slotFree(p, D, H("11:00"), H("15:00"))).toEqual([
      [H("11:00"), H("12:00")],
      [H("13:00"), H("15:00")],
    ]);
    applySlot(p, { id: "s1", date: D, start: "11:00", end: "15:00", kind: "focus", tasks: [{ workId: "c" }] }, s0);
    expect(p.locks.filter((l) => l.slot === "s1" && l.start).map((l) => [l.start, l.hours])).toEqual([
      ["11:00", 1],
      ["13:00", 2],
    ]);
    const s1 = await schedule(p, createNodeSolver());
    expect(sessionsIn(s1, D, H("11:00"), H("15:00")).every(([id]) => id === "c")).toBe(true);
    removeSlot(p, "s1");
    expect(p.locks.some((l) => l.slot === "s1")).toBe(false);
    expect(p.slots).toBeUndefined();
  });

  it("clear: no work in the range; free: what was there is skipped and the time refilled", async () => {
    const p = plan();
    applySlot(p, { id: "x", date: D, start: "09:00", end: "11:00", kind: "clear" }, null);
    const s1 = await schedule(p, createNodeSolver());
    expect(sessionsIn(s1, D, H("09:00"), H("11:00"))).toEqual([]);

    const q = plan();
    const s0 = await schedule(q, createNodeSolver());
    const before = slotContents(s0, D, H("09:00"), H("11:00"));
    expect(before.length).toBeGreaterThan(0);
    applySlot(q, freeSlot("f", D, H("09:00"), H("11:00"), s0), s0);
    const s2 = await schedule(q, createNodeSolver());
    const after = sessionsIn(s2, D, H("09:00"), H("11:00"));
    expect(after.length).toBeGreaterThan(0); // refilled
    expect(after.some(([id]) => before.some((x) => x.workId === id))).toBe(false);
  });

  it("swap: what's in one range goes to the other, and back", async () => {
    const p = plan();
    const s0 = await schedule(p, createNodeSolver());
    const A = { date: D, start: H("09:00"), end: H("10:00") };
    const B = { date: "2026-12-08", start: H("09:00"), end: H("10:00") };
    const [ca, cb] = [slotContents(s0, A.date, A.start, A.end), slotContents(s0, B.date, B.start, B.end)];
    let n = 0;
    swapSlots(p, s0, A, B, () => `w${++n}`);
    expect(p.slots?.map((s) => [s.date, s.tasks?.map((t) => t.workId)])).toEqual([
      [B.date, ca.map((x) => x.workId)],
      [A.date, cb.map((x) => x.workId)],
    ]);
  });

  it("suggestions: that day's tasks and every other open one, with what they wait for", async () => {
    const p = plan((p) => {
      p.work.push({ id: "w", name: "Waits", color: "#444444", demand: { kind: "fixed", hours: 2 }, after: ["a"] });
    });
    const s0 = await schedule(p, createNodeSolver());
    const sug = slotSuggestions(p, s0, [], D, H("09:00"), H("10:00"));
    const all = [...sug.day, ...sug.open];
    const inside = new Set(slotContents(s0, D, H("09:00"), H("10:00")).map((x) => x.workId));
    expect(all.some((x) => inside.has(x.workId))).toBe(false);
    expect(all.find((x) => x.workId === "w")?.waits).toBe("Alpha");
    const done = slotSuggestions(p, s0, [entry({ kind: "done", workId: "a", date: D })], D, H("09:00"), H("10:00"));
    expect([...done.day, ...done.open].find((x) => x.workId === "w")?.waits).toBeUndefined();
  });

  it("other times for a task: idle time later, or a block to swap with", async () => {
    const p = plan();
    const s0 = await schedule(p, createNodeSolver());
    const opts = otherTimes(p, s0, "c", 60, D, H("10:00"));
    expect(opts.length).toBeGreaterThan(0);
    expect(opts.every((o) => o.date >= D && o.end - o.start === 60)).toBe(true);
  });
});
