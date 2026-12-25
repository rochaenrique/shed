import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { toMinutes } from "./events";
import { entry } from "./log";
import { schedule, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { applySlot, editRange, moveInRange, placeRange, rangeSnapshot, rangeState, removeSlot, samePlan, restoreRange, shareRange, slotContents, slotFree, slotSuggestions, type RangeEdit } from "./slots";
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
  it("shares a range by how much each task needs; what you set stays, and nobody gets more than is left", () => {
    const t = (workId: string, left: number, weight: number, more = {}) => ({ workId, left, weight, min: 30, ...more });
    // twice as much a day to do: about twice the time
    expect(shareRange(180, [t("a", 600, 120), t("b", 600, 60)])).toEqual([120, 60]);
    expect(shareRange(180, [t("a", 600, 120, { minutes: 45 }), t("b", 600, 60)])).toEqual([45, 135]);
    // one hour left of a: b takes the rest; with b nearly done too, the rest is for shed to fill
    expect(shareRange(180, [t("a", 60, 120), t("b", 600, 60)])).toEqual([60, 120]);
    expect(shareRange(180, [t("a", 60, 120), t("b", 30, 60)])).toEqual([60, 30]);
    // too short for everyone's shortest session: everyone still gets some
    expect(shareRange(60, [t("a", 600, 120), t("b", 600, 60), t("c", 600, 60)]).every((m) => m >= 15)).toBe(true);
  });

  it("places the shares in order around what's busy, and one with a start of yours there", () => {
    expect(placeRange([[600, 660], [720, 840]], [{ workId: "a", minutes: 90 }, { workId: "b", minutes: 90 }])).toEqual([
      { workId: "a", start: 600, minutes: 60 },
      { workId: "a", start: 720, minutes: 30 },
      { workId: "b", start: 750, minutes: 90 },
    ]);
    expect(placeRange([[600, 780]], [{ workId: "a", minutes: 60 }, { workId: "b", minutes: 60, start: 600 }])).toEqual([
      { workId: "b", start: 600, minutes: 60 },
      { workId: "a", start: 660, minutes: 60 },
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

  it("clear: no work in the range", async () => {
    const p = plan();
    applySlot(p, { id: "x", date: D, start: "09:00", end: "11:00", kind: "clear" }, null);
    const s1 = await schedule(p, createNodeSolver());
    expect(sessionsIn(s1, D, H("09:00"), H("11:00"))).toEqual([]);

  });

  const R = { id: "r", date: D, start: H("09:00"), end: H("12:00") };
  const solve = (p: PlanInput) => schedule(p, createNodeSolver());
  const inR = (s: Schedule) => [...new Set(sessionsIn(s, D, R.start, R.end).map(([id]) => id as string))];
  const edit = async (p: PlanInput, s: Schedule, e: RangeEdit) => (editRange(p, s, [], R, e), solve(p));

  it("what's in the range starts on, and only looking changes nothing", async () => {
    const p = plan();
    const s0 = await solve(p);
    const before = JSON.stringify(p);
    const st = rangeState(p, s0, R);
    expect(st.on.map((t) => t.workId)).toEqual(slotContents(s0, D, R.start, R.end).map((x) => x.workId));
    expect(st.filled).toEqual([]);
    expect(JSON.stringify(p)).toBe(before);
  });

  it("only this one, then another on, off, and none on: the same edit each time, and the plan follows", async () => {
    // a full week (48h of work in 49h): the freed time must be used
    const p = plan((p) => (p.work[2].demand = { kind: "fixed", hours: 16 }));
    let s = await solve(p);
    s = await edit(p, s, { do: "only", workId: "c" });
    expect(inR(s)).toEqual(["c"]);
    s = await edit(p, s, { do: "on", workId: "b" });
    expect(inR(s).sort()).toEqual(["b", "c"]);
    s = await edit(p, s, { do: "minutes", workId: "b", minutes: 45 });
    expect(slotContents(s, D, R.start, R.end).find((x) => x.workId === "b")!.minutes).toBeCloseTo(45);
    expect(slotContents(s, D, R.start, R.end).find((x) => x.workId === "c")!.minutes).toBeCloseTo(135);
    s = await edit(p, s, { do: "off", workId: "b" });
    expect(inR(s)).toEqual(["c"]);
    s = await edit(p, s, { do: "off", workId: "c" });
    // none on: shed fills it with what wasn't switched off, and says so
    expect(inR(s)).toEqual(["a"]);
    expect(rangeState(p, s, R).on).toEqual([]);
    expect(rangeState(p, s, R).filled.map((x) => x.workId)).toEqual(["a"]);
  }, 20_000);

  it("no work here is one switch, and back restores what was chosen", async () => {
    const p = plan();
    let s = await solve(p);
    const untouched = JSON.stringify(p);
    s = await edit(p, s, { do: "none", on: true });
    expect(inR(s)).toEqual([]);
    s = await edit(p, s, { do: "none", on: false });
    expect(JSON.stringify(p)).toBe(untouched);
    s = await edit(p, s, { do: "only", workId: "c" });
    s = await edit(p, s, { do: "none", on: true });
    expect(inR(s)).toEqual([]);
    s = await edit(p, s, { do: "none", on: false });
    expect(inR(s)).toEqual(["c"]);
  }, 20_000);

  it("a block moved or made longer in the range stays the range's, and the others share the rest", async () => {
    const p = plan();
    let s = await solve(p);
    s = await edit(p, s, { do: "only", workId: "c" });
    s = await edit(p, s, { do: "on", workId: "b" });
    const c = p.locks.find((l) => l.slot === "r" && l.workId === "c" && l.start)!;
    const from = { start: H(c.start!), end: H(c.start!) + c.hours * 60 };
    expect(moveInRange(p, s, [], "r", { workId: "c", date: D, start: from.start, minutes: c.hours * 60 + 15, from })).toBe(true);
    const total = (id: string) => p.locks.filter((l) => l.slot === "r" && l.workId === id && l.start).reduce((x, l) => x + l.hours, 0);
    expect(total("c")).toBeCloseTo(c.hours + 0.25);
    expect(total("b") + total("c")).toBeCloseTo(3);
    // out of the range: it lets go
    expect(moveInRange(p, s, [], "r", { workId: "c", date: D, start: H("15:00"), minutes: 60, from })).toBe(false);
    expect(p.locks.some((l) => l.slot === "r" && l.workId === "c")).toBe(false);
    expect(p.slots![0].tasks!.map((t) => t.workId)).toEqual(["b"]);
  }, 20_000);

  it("restore takes back the range's changes and keeps an edit made elsewhere", async () => {
    const p = plan((p) => p.locks.push({ workId: "a", date: D, hours: 1, start: "09:00" }));
    const s = await solve(p);
    const was = structuredClone(p);
    const snap = structuredClone(rangeSnapshot(p, D));
    editRange(p, s, [], R, { do: "off", workId: "a" });
    expect(p.locks.some((l) => l.workId === "a" && l.start)).toBe(false);
    editRange(p, s, [], R, { do: "only", workId: "c" });
    p.work[1].name = "Renamed";
    restoreRange(p, "r", snap, ["a"]);
    expect(p.work[1].name).toBe("Renamed");
    expect(samePlan({ ...p, work: was.work }, was)).toBe(true);
  });

  it("a new range over an old one takes that time over, and Restore gives it back", async () => {
    const p = plan();
    const s = await solve(p);
    editRange(p, s, [], { id: "old", date: D, start: H("10:00"), end: H("15:00") }, { do: "only", workId: "a" });
    const was = structuredClone(p);
    const snap = structuredClone(rangeSnapshot(p, D));
    const s1 = await solve(p);
    editRange(p, s1, [], R, { do: "off", workId: "a" });
    expect(p.slots!.find((x) => x.id === "old")).toMatchObject({ start: "12:00", end: "15:00" });
    const s2 = await solve(p);
    expect(inR(s2)).not.toContain("a");
    restoreRange(p, "r", snap);
    expect(samePlan(p, was)).toBe(true);
  });

  it("a task at a set time is never put in a range, nor suggested for one", async () => {
    const p = plan((p) => {
      const c = p.work.find((w) => w.id === "c")!;
      c.setTime = { date: D, start: "16:00" };
    });
    const s0 = await schedule(p, createNodeSolver());
    const sug = slotSuggestions(p, s0, [], D, H("09:00"), H("10:00"));
    expect([...sug.day, ...sug.open].some((x) => x.workId === "c")).toBe(false);
    applySlot(p, { id: "f", date: D, start: "09:00", end: "10:00", kind: "focus", tasks: [{ workId: "c" }] }, s0);
    expect(p.locks.some((l) => l.slot === "f")).toBe(false);
  });

  it("suggestions: that day's tasks and every other open one, with what they wait for", async () => {
    const p = plan((p) => {
      p.work.push({ id: "w", name: "Waits", color: "#444444", demand: { kind: "fixed", hours: 2 }, after: ["a"] });
    });
    const s0 = await schedule(p, createNodeSolver());
    const sug = slotSuggestions(p, s0, [], D, H("09:00"), H("10:00"));
    const all = [...sug.day, ...sug.open];
    const inside = new Set(slotContents(s0, D, H("09:00"), H("10:00")).map((x) => x.workId));
    // what's there now is offered too, said so
    expect(inside.size).toBeGreaterThan(0);
    for (const id of inside) expect(all.find((x) => x.workId === id)?.why).toBe("here now");
    expect(all.find((x) => x.workId === "w")?.waits).toBe("Alpha");
    const done = slotSuggestions(p, s0, [entry({ kind: "done", workId: "a", date: D })], D, H("09:00"), H("10:00"));
    expect([...done.day, ...done.open].find((x) => x.workId === "w")?.waits).toBeUndefined();
  });
});
