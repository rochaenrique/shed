import { describe, expect, it } from "vitest";
import { marksOf, readOccurrence, sameTarget, scopesOf, stepMark, targetExists, targetFor, targetsNamed, type MarkTarget } from "./block-marks";
import { addDays, dateRange } from "./dates";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";

const START = "2027-01-11"; // Monday
const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
function plan(): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2027-01-24";
  p.events = [{ id: "lec", title: "Lecture", category: "class", weekdays: [0], start: "09:00", end: "10:00", generates: [{ name: "Review", hours: 1, from: 0, to: 2 }] }];
  p.work = [
    { id: "calc", name: "Calculus", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "ps1", name: "Problem set", parent: "calc", color: "#ffffff", demand: fixed(3) },
    { id: "phys", name: "Physics", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "ps2", name: "Problem set", parent: "phys", color: "#ffffff", demand: fixed(2) },
    { id: "lab", name: "Lab", parent: "phys", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "lab1", name: "Report", parent: "lab", color: "#ffffff", demand: fixed(1) },
  ] as PlanInput["work"];
  return p;
}
type B = [id: string, day: number, start: number, hours: number];
/** A schedule with just these blocks. */
function sched(blocks: B[], more: Partial<Schedule> = {}, buckets?: unknown[], days = 14): Schedule {
  const ids = buckets ? buckets.map((b) => (b as { id: string }).id) : [...new Set(blocks.map((b) => b[0]))];
  return {
    buckets: buckets ?? ids.map((id) => ({ id, name: id })),
    days: dateRange(START, addDays(START, days - 1)).map((date, i) => ({
      date,
      capacity: 8,
      allocated: 0,
      sessions: blocks.filter((b) => b[1] === i).map(([id, , start, duration]) => ({ bucketIndex: ids.indexOf(id), start, duration })),
    })),
    alloc: ids.map(() => []),
    stats: {},
    ...more,
  } as unknown as Schedule;
}
const at = (m: { workId: string; date: string; start: number }[]) => m.map((b) => `${b.workId} ${b.date.slice(8)} ${b.start / 60}`);

describe("every block of a task", () => {
  it("only the chosen one's of two that share a name, back-to-back blocks as one, in time order", () => {
    const p = plan();
    const s = sched([["ps1", 2, 9, 1], ["ps2", 2, 11, 2], ["ps1", 2, 10, 1], ["ps1", 0, 14, 1]]);
    const m = marksOf(p, s, { kind: "task", id: "ps1" });
    expect(at(m.blocks)).toEqual(["ps1 11 14", "ps1 13 9"]);
    expect(m.blocks[1].end).toBe(11 * 60);
    expect(m.hours).toBe(3);
    expect([...m.days]).toEqual([["2027-01-11", 1], ["2027-01-13", 2]]);
    expect(m.ids.has("ps2")).toBe(false);
  });

  it("a task with its parts, at every depth; a project offered from inside it", () => {
    const p = plan();
    const s = sched([["ps1", 0, 9, 1], ["ps2", 1, 9, 2], ["lab1", 3, 9, 1]]);
    expect(at(marksOf(p, s, { kind: "tree", id: "phys" }).blocks)).toEqual(["ps2 12 9", "lab1 14 9"]);
    expect(scopesOf(p, s, "lab1").map((x) => x.key)).toEqual(["task", "project"]);
    expect(scopesOf(p, s, "lab1").at(-1)!.target).toEqual({ kind: "tree", id: "phys" });
    // a group is its parts, not a task without a block
    expect(targetFor(p, s, "lab")).toEqual({ kind: "tree", id: "lab" });
  });

  it("an occurrence is itself, every repeat a wider set, and everything its event makes", () => {
    const p = plan();
    const made = generatedWork(p).filter((w) => readOccurrence(w.id)?.head === "lec" && w.id.includes("#")).map((w) => w.id);
    expect(made.length).toBe(2);
    const s = sched([[made[0], 0, 12, 1], [made[1], 7, 12, 1], ["ps1", 1, 9, 1]]);
    expect(at(marksOf(p, s, targetFor(p, s, made[1])).blocks)).toEqual([`${made[1]} 18 12`]);
    const series = scopesOf(p, s, made[1]).find((x) => x.key === "series")!.target;
    expect(marksOf(p, s, series).blocks.map((b) => b.workId)).toEqual(made);
    expect(sameTarget(series, { kind: "series", id: made[0] })).toBe(true);
    expect(marksOf(p, s, { kind: "event", id: "lec" }).hours).toBe(2);
  });

  it("weeks planned as amounts count as hours, one stop each; of a summed task only the part that's asked for", () => {
    const p = plan();
    const made = generatedWork(p).filter((w) => w.id.startsWith("lec@") && w.id.includes("#")).map((w) => w.id);
    const summed = { id: "lec@~2027-01-18#0", name: "Review", summed: { series: "lec", ids: [made[1]], windows: [], group: false } };
    const s = sched([["ps1", 0, 9, 1], ["ps1", 7, 9, 2], ["ps1", 9, 9, 1], [summed.id, 8, 9, 1]], { stats: { coarse: { nearEnd: "2027-01-17", farCells: [{ from: "2027-01-18", to: "2027-01-24" }] } } } as unknown as Partial<Schedule>, [{ id: "ps1" }, summed]);
    const m = marksOf(p, s, { kind: "task", id: "ps1" });
    expect(m.blocks).toHaveLength(1);
    expect(m.far).toEqual([{ from: "2027-01-18", to: "2027-01-24", hours: 3 }]);
    expect(m.stops).toHaveLength(2);
    expect(m.hours).toBe(4);
    expect([...m.days.keys()]).toEqual(["2027-01-11"]);
    expect(marksOf(p, s, { kind: "task", id: made[1] }).hours).toBe(1);
    expect(marksOf(p, s, { kind: "task", id: made[0] }).hours).toBe(0);
  });

  it("next and previous go over the days and stop at the ends", () => {
    const m = marksOf(plan(), sched([["ps1", 0, 9, 1], ["ps1", 0, 14, 1], ["ps1", 5, 9, 1]]), { kind: "task", id: "ps1" });
    const next = stepMark(m.stops, m.stops[1], 1)!;
    expect(next.date).toBe("2027-01-16");
    expect(stepMark(m.stops, next, 1)).toBeNull();
    expect(stepMark(m.stops, m.stops[0], -1)).toBeNull();
    // from a moment that is no block
    expect(stepMark(m.stops, { date: "2027-01-11", start: 12 * 60 }, 1)).toBe(m.stops[1]);
    expect(stepMark(m.stops, { date: "2027-01-11", start: 12 * 60 }, -1)).toBe(m.stops[0]);
  });

  it("Find's exact answers: tasks sharing a name apart, and wider sets; none without time", () => {
    const p = plan();
    const s = sched([["ps1", 0, 9, 1], ["ps2", 1, 9, 2]]);
    const named = (q: string) => targetsNamed(p, s, (n) => n.toLowerCase().includes(q));
    expect(named("problem").same).toEqual([{ kind: "task", id: "ps1" }, { kind: "task", id: "ps2" }]);
    expect(named("phys").wide).toEqual([{ kind: "tree", id: "phys" }]);
    expect(named("lab").wide).toEqual([]);
    expect(named("report").same).toEqual([]);
  });

  it("is gone once its task is", () => {
    const p = plan();
    const t: MarkTarget = { kind: "task", id: "ps1" };
    expect(targetExists(p, null, t)).toBe(true);
    expect(targetExists({ ...p, work: p.work.filter((w) => w.id !== "ps1") }, null, t)).toBe(false);
  });
});
