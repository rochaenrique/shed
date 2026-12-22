import { describe, expect, it } from "vitest";
import { blockOfTask, changeBlock, isBlockChange, lengthEffect, movedOn, nextObstacle, pushObstacle, readBlockLength, type BlockAt } from "./block-length";
import { toClock, toMinutes } from "./events";
import { emptyPlan } from "./examples";
import { blocksOf, dayHours, fixBlock } from "./fixed";
import { schedule, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { editRange } from "./slots";
import { createNodeSolver } from "./solver-node";
import { gridFromWeekday } from "./week-grid";

const D = "2026-12-07"; // Monday
const H = toMinutes;
const NOW = { date: D, minute: H("09:10") };
const solve = (p: PlanInput) => schedule(p, createNodeSolver());
const total = (s: Schedule, id: string) => s.days.reduce((x, d) => x + dayHours(s, id, d.date), 0);
const at = (date: string, start: string, end: string): BlockAt => ({ date, start: H(start), end: H(end) });
const first = (s: Schedule, id: string, date = D): BlockAt => ({ date, start: blocksOf(s, id, date)[0].start, end: blocksOf(s, id, date)[0].end });

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9); // 09:00-17:00
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.work = [
    { id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 10 }, deadline: "2026-12-11" },
    { id: "b", name: "Beta", color: "#222222", demand: { kind: "fixed", hours: 12 }, deadline: "2026-12-12" },
  ];
  patch(p);
  return p;
}
const event = (p: PlanInput, id: string, start: string, end: string, more = {}) => p.events.push({ id, title: id, category: "class", start, end, date: D, ...more } as PlanInput["events"][number]);

describe("reading a block's length", () => {
  const b = { start: H("14:00"), end: H("15:00") };
  it.each([
    ["+30m", 90, "change"],
    ["-15m", 45, "change"],
    ["−15m", 45, "change"],
    ["30m more", 90, "change"],
    ["15 min less", 45, "change"],
    ["1h30", 90, "length"],
    ["until 16:00", 120, "end"],
    ["till 15:30", 90, "end"],
    ["until midnight", 600, "end"],
  ])("%s", (text, minutes, how) => expect(readBlockLength(text, b)).toEqual({ ok: true, minutes, how }));
  it("says what's wrong", () => {
    for (const t of ["", "banana", "-1h", "until 13:00", "+20h"]) expect(readBlockLength(t, b).ok).toBe(false);
  });
  it("a change or an end is about the block, a plain length about the task", () => {
    expect(["+30m", "-15m", "until 15:00", "30m more"].every(isBlockChange)).toBe(true);
    expect(["1h30", "2h", "read more", "tomorrow"].some(isBlockChange)).toBe(false);
  });
});

describe("a block made longer or shorter", () => {
  it("longer: the task keeps its size and its later blocks give the time", async () => {
    const p = plan();
    const s = await solve(p);
    const from = first(s, "a");
    const before = blocksOf(s, "a", D).reduce((x, y) => x + y.end - y.start, 0);
    changeBlock(p, s, { workId: "a", from, to: { ...from, end: from.end + 30 } }, NOW);
    const after = await solve(p);
    expect(total(after, "a")).toBeCloseTo(10);
    expect(first(after, "a")).toEqual({ ...from, end: from.end + 30 });
    const rest = (x: Schedule, len: number) => total(x, "a") - len / 60;
    expect(rest(after, from.end - from.start + 30)).toBeCloseTo(rest(s, from.end - from.start) - 0.5);
    expect(before).toBeGreaterThan(0);
  });

  it("shorter: what's cut off goes to a later day, not elsewhere that day", async () => {
    const p = plan((p) => {
      p.work[0].demand = { kind: "fixed", hours: 3 };
      p.locks.push({ workId: "a", date: D, hours: 1, start: "14:00" });
      p.locks.push({ workId: "a", date: "2026-12-08", hours: 2 });
    });
    const s = await solve(p);
    changeBlock(p, s, { workId: "a", from: at(D, "14:00", "15:00"), to: at(D, "14:00", "14:30") }, NOW);
    p.locks = p.locks.filter((l) => l.date === D);
    const after = await solve(p);
    expect(blocksOf(after, "a", D).map((x) => [toClock(x.start), toClock(x.end)])).toEqual([["14:00", "14:30"]]);
    expect(total(after, "a")).toBeCloseTo(3);
  });

  it("nothing left after it: the task grows by the difference", async () => {
    const p = plan((p) => {
      p.work[0].demand = { kind: "fixed", hours: 1 };
      p.locks.push({ workId: "a", date: D, hours: 1, start: "14:00" });
    });
    const s = await solve(p);
    const c = { workId: "a", from: at(D, "14:00", "15:00"), to: at(D, "14:00", "15:30") };
    expect(lengthEffect(p, s, "a", c.from, c.to, NOW).grows).toBe(0.5);
    changeBlock(p, s, c, NOW);
    expect(p.work[0].demand).toMatchObject({ hours: 1.5 });
    const after = await solve(p);
    expect(blocksOf(after, "a", D)).toMatchObject([{ start: H("14:00"), end: H("15:30") }]);
    expect(total(after, "a")).toBeCloseTo(1.5);
  });

  it("shorter on the day it's due: later that day, or the task gets smaller", async () => {
    const make = () => plan((p) => {
      Object.assign(p.work[0], { demand: { kind: "fixed", hours: 1 }, deadline: D });
      p.locks.push({ workId: "a", date: D, hours: 1, start: "14:00" });
    });
    const p = make();
    const s = await solve(p);
    const c = { workId: "a", from: at(D, "14:00", "15:00"), to: at(D, "14:00", "14:30") };
    expect(lengthEffect(p, s, "a", c.from, c.to, NOW).last).toEqual({ hours: 0.5, fits: 0.5, due: true });
    changeBlock(p, s, { ...c, rest: "today" }, NOW);
    const today = await solve(p);
    expect(total(today, "a")).toBeCloseTo(1);
    expect(blocksOf(today, "a", D)).toContainEqual(expect.objectContaining({ start: H("14:00"), end: H("14:30"), pinned: true }));
    const q = make();
    changeBlock(q, s, { ...c, rest: "drop" }, NOW);
    expect(q.work[0].demand).toMatchObject({ hours: 0.5 });
    expect(blocksOf(await solve(q), "a", D)).toMatchObject([{ start: H("14:00"), end: H("14:30") }]);
    // the last thing in the day: only what it leaves free, and nothing when that is taken
    const late = make();
    late.locks[0].start = "16:00";
    expect(lengthEffect(late, await solve(late), "a", at(D, "16:00", "17:00"), at(D, "16:00", "16:30"), { date: D, minute: H("16:20") }).last!.fits).toBe(0.5);
    late.locks.push({ workId: "b", date: D, hours: 0.5, start: "16:30" });
    expect(lengthEffect(late, await solve(late), "a", at(D, "16:00", "17:00"), at(D, "16:00", "16:30"), { date: D, minute: H("16:20") }).last!.fits).toBe(0);
  });

  it("a repeating task: only that occurrence", async () => {
    const p = plan((p) => (p.work = [{ id: "r", name: "Read", color: "#111111", demand: { kind: "fixed", hours: 1 }, deadline: "2026-12-13", repeat: { every: 1, unit: "day" } } as unknown as PlanInput["work"][number]]));
    const s = await solve(p);
    const id = s.buckets.find((b) => b.id.startsWith("r@") && !b.summed && dayHours(s, b.id, D) > 0)!.id;
    const from = first(s, id);
    changeBlock(p, s, { workId: id, from, to: { ...from, end: from.end + 30 } }, NOW);
    expect(p.lengths).toEqual([{ workId: id, hours: 1.5 }]);
    const after = await solve(p);
    expect(total(after, id)).toBeCloseTo(1.5);
    for (const b of after.buckets) if (b.id !== id && !b.summed) expect(b.demand).toBeCloseTo(1);
  });

  it("a task at a set time takes the new length, with no pin beside it", async () => {
    const p = plan((p) => Object.assign(p.work[0], { demand: { kind: "fixed", hours: 1 }, setTime: { date: D, start: "14:00" } }));
    const s = await solve(p);
    changeBlock(p, s, { workId: "a", from: at(D, "14:00", "15:00"), to: at(D, "14:15", "15:45") }, NOW);
    expect(p.work[0]).toMatchObject({ demand: { hours: 1.5 }, setTime: { start: "14:15" } });
    expect(p.locks).toEqual([]);
  });

  it("a block a time range made: the range's pin changes, no second one", async () => {
    const p = plan();
    const s = await solve(p);
    editRange(p, s, [], { id: "r", date: D, start: H("13:00"), end: H("15:00") }, { do: "only", workId: "b" });
    const s1 = await solve(p);
    changeBlock(p, s1, { workId: "b", from: at(D, "13:00", "15:00"), to: at(D, "13:00", "15:30") }, NOW);
    expect(p.locks.filter((l) => l.workId === "b" && l.start)).toEqual([{ workId: "b", date: D, hours: 2.5, start: "13:00", slot: "r" }]);
    expect(p.slots![0]).toMatchObject({ end: "15:30", tasks: [{ workId: "b", minutes: 150 }] });
  });

  it("today, a block that is over and wasn't checked in isn't time it still has", async () => {
    const p = plan((p) => p.locks.push({ workId: "a", date: D, hours: 1, start: "09:00" }, { workId: "a", date: D, hours: 1, start: "14:00" }));
    const s = await solve(p);
    const now = { date: D, minute: H("13:00") };
    const from = blockOfTask(s, "a", null, now)!;
    expect(from.start).toBeGreaterThanOrEqual(H("13:00"));
    fixBlock(p, s, { workId: "a", date: D, start: "14:00", hours: 0.5, from: { date: D, start: "14:00", end: "15:00" }, now: now.minute }, D);
    expect(p.locks.filter((l) => !l.start && l.date === D).every((l) => l.hours <= dayHours(s, "a", D) - 2 + 1e-6)).toBe(true);
  });
});

describe("what a longer block runs into", () => {
  it("shed's own blocks make room; a flexible event moves within its range, a class stops first", async () => {
    const p = plan((p) => {
      event(p, "Lunch", "13:00", "13:30", { flex: { earlier: 0, later: 60 } });
      event(p, "Class", "15:00", "16:00");
    });
    const s = await solve(p);
    expect(nextObstacle(p, s, "a", D, H("10:00"), H("12:30"))).toBeNull();
    const lunch = nextObstacle(p, s, "a", D, H("13:00"), H("13:30"))!;
    expect(lunch).toMatchObject({ kind: "event", title: "Lunch", stop: H("13:00"), flexible: true });
    expect(lunch.stuck).toBeUndefined();
    pushObstacle(p, D, lunch, H("13:30"));
    expect(p.eventChanges).toMatchObject([{ eventId: "Lunch", start: "13:30", end: "14:00" }]);
    expect(nextObstacle(p, s, "a", D, H("13:00"), H("13:30"))).toBeNull();
    expect(nextObstacle(p, s, "a", D, H("14:30"), H("15:30"))).toMatchObject({ title: "Class", flexible: false });
  });

  it("says why something can't be pushed: no room in its range, or something else there", async () => {
    const p = plan((p) => {
      event(p, "Lunch", "13:00", "13:30", { flex: { earlier: 0, later: 15 } });
      event(p, "Gym", "16:00", "16:30");
      event(p, "Class", "16:30", "17:30");
    });
    const s = await solve(p);
    expect(nextObstacle(p, s, "a", D, H("13:00"), H("13:30"))!.stuck).toBe("it can't start later than 13:15");
    expect(nextObstacle(p, s, "a", D, H("16:00"), H("16:15"))!.stuck).toBe("it would run into Class at 16:30");
  });

  it("a block you fixed moves too, and a range or time kept free is asked about", async () => {
    const p = plan((p) => {
      p.locks.push({ workId: "b", date: D, hours: 1, start: "11:00" });
      p.slots = [{ id: "c", date: D, start: "15:00", end: "16:00", kind: "clear" }];
    });
    const s = await solve(p);
    const o = nextObstacle(p, s, "a", D, H("10:00"), H("11:30"))!;
    expect(o).toMatchObject({ kind: "fixed", id: "b", title: "Beta", flexible: true });
    pushObstacle(p, D, o, H("11:30"));
    expect(p.locks[0].start).toBe("11:30");
    expect(nextObstacle(p, s, "a", D, H("14:00"), H("15:30"))).toMatchObject({ kind: "cleared", stop: H("15:00") });
    expect(nextObstacle(p, s, "a", D, H("14:00"), H("15:30"), new Set(["cleared|c"]))).toBeNull();
  });
});

describe("which block, and what moved", () => {
  it("the marked one, else the one on now, else the next", async () => {
    const p = plan((p) => {
      p.work[0].demand = { kind: "fixed", hours: 2 };
      p.locks.push({ workId: "a", date: D, hours: 1, start: "09:00" }, { workId: "a", date: "2026-12-08", hours: 1, start: "10:00" });
    });
    const s = await solve(p);
    const wed = at("2026-12-08", "10:00", "11:00");
    expect(blockOfTask(s, "a", wed, NOW)).toEqual(wed);
    expect(blockOfTask(s, "a", null, NOW)).toEqual(at(D, "09:00", "10:00"));
    expect(blockOfTask(s, "a", null, { date: D, minute: H("12:00") })).toEqual(wed);
    expect(blockOfTask(s, "zz", null, NOW)).toBeNull();
  });
  it("says where the other work went", async () => {
    const p = plan((p) => p.locks.push({ workId: "b", date: D, hours: 1, start: "11:00" }));
    const s = await solve(p);
    p.locks[0].start = "15:00";
    p.locks.push({ workId: "a", date: D, hours: 6, start: "09:00" }, { workId: "b", date: D, hours: 0 });
    const m = movedOn(s, await solve(p), D, "a");
    expect(m).toHaveLength(1);
    expect(m[0].name).toBe("Beta");
  });
});
