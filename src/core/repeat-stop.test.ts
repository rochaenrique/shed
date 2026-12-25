import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { repeatDates, repeatedWork } from "./repeat";
import { readStop, seriesOf, setStop, stopOf, stopText, upcoming } from "./repeat-stop";
import { PlanInputSchema, type PlanInput, type Work } from "./schema";

const START = "2026-12-07"; // Monday
const task = (o: Partial<Work> = {}): Work => ({ id: "t", name: "Water plants", color: "#fff", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 }, start: START, ...o });
const plan = (...work: Work[]): PlanInput => {
  const p = emptyPlan(START);
  p.horizon.end = "2027-06-30";
  p.work = work;
  return p;
};
const days: Record<string, string> = { "jan 14": "2027-01-14", "jan 11": "2027-01-11", "dec 21": "2026-12-21", "dec 1": "2026-12-01", exam: "2027-01-20" };
const read = (t: string, w = task(), today = "2026-12-22", here?: string) => readStop(t, w, { planStart: START, today, readDay: (x) => days[x] ?? null, here });
const last = (t: string, w = task(), today?: string, here?: string) => {
  const r = read(t, w, today, here);
  return r.ok ? (r.stop ? `${r.stop.last} #${r.stop.n}` : "never") : `! ${r.error}`;
};
/** the dates it really happens on once it's set */
const happens = (t: string, w = task()) => {
  const p = plan(structuredClone(w));
  const r = read(t, w);
  if (!r.ok) throw new Error(r.error);
  setStop(p, w.id, r.stop);
  return repeatDates(p.work[0], p.horizon);
};

describe("where a repeating task stops", () => {
  it("counted: the nth, n times, n more from today", () => {
    for (const t of ["after 5", "5 times", "5x", "the 5th", "5th", "after the 5th one", "stop after 5 times", "the fifth", "fifth one", "at the 5th iteration"]) expect([t, last(t)]).toEqual([t, "2027-01-04 #5"]);
    // Dec 7, 14, 21 are past on the 22nd: 5 more ends with the 8th
    expect(last("5 more")).toBe("2027-01-25 #8");
    // one that is today still counts as to come
    expect(last("1 more", task(), "2026-12-21")).toBe("2026-12-21 #3");
  });

  it("by day: the one on it, the last before it, n after it", () => {
    for (const t of ["at jan 11", "jan 11", "Jan 11", "on jan 11", "with the one on jan 11", "the one that starts on jan 11", "until jan 11", "the iteration that starts at jan 11"]) expect([t, last(t)]).toEqual([t, "2027-01-11 #6"]);
    // no occurrence that day: the last one before it, and it says so
    const r = read("jan 14");
    expect(r.ok && r.stop).toMatchObject({ last: "2027-01-11", moved: true });
    expect(last("before jan 11")).toBe("2027-01-04 #5");
    for (const t of ["2 after jan 11", "2 after the one on jan 11", "2 times after jan 11", "2 iterations after the iteration at jan 11"]) expect([t, last(t)]).toEqual([t, "2027-01-25 #8"]);
    expect(last("exam")).toBe("2027-01-18 #7");
    expect(last("after this one", task(), undefined, "2027-01-04")).toBe("2027-01-04 #5");
    expect(last("2 after this", task(), undefined, "2027-01-04")).toBe("2027-01-18 #7");
    expect(last("before this", task(), undefined, "2027-01-04")).toBe("2026-12-28 #4");
  });

  it("never, and what can't be", () => {
    expect(last("never")).toBe("never");
    for (const t of ["", "after 0", "0 more", "after 5000", "before dec 1", "whenever", "after this"]) expect([t, last(t).startsWith("!")]).toEqual([t, true]);
    expect(read("before dec 1")).toMatchObject({ ok: false, error: expect.stringContaining("leaves none") });
  });

  it("then happens exactly that many times, in every pattern", () => {
    const patterns: Partial<Work>[] = [
      { repeat: { every: 7 } },
      { repeat: { every: 1 } },
      { repeat: { every: 3, window: 0 } },
      // a window longer than the gap: the next one mustn't slip in
      { repeat: { every: 2, window: 10 } },
      { repeat: { every: 7, window: 0, weekdays: [0, 2, 4] } },
      { repeat: { every: 14, weekdays: [1, 3], window: 1 } },
      // no start: from the plan's
      { repeat: { every: 10 }, start: undefined },
    ];
    for (const o of patterns)
      for (const n of [1, 2, 5, 9]) {
        const w = task(o);
        const got = happens(`after ${n}`, w);
        expect([o, n, got.length]).toEqual([o, n, n]);
        expect(got).toEqual(repeatDates(w, plan().horizon).slice(0, n));
        expect(stopOf({ ...w, deadline: (read(`after ${n}`, w) as { stop: { deadline: string } }).stop.deadline }, START)).toEqual({ last: got[n - 1], n });
      }
  });

  it("the last one keeps its whole window", () => {
    const p = plan(task());
    const r = read("after 2");
    if (r.ok) setStop(p, "t", r.stop);
    expect(repeatedWork(p).map((w) => [w.start, w.deadline])).toEqual([
      ["2026-12-07", "2026-12-13"],
      ["2026-12-14", "2026-12-20"],
    ]);
  });

  it("drops what was fixed or removed after it, parts too, and nothing else", () => {
    const p = plan(task(), task({ id: "part", name: "Part", parent: "t", repeat: undefined, start: undefined }), task({ id: "other" }));
    const lock = (workId: string) => ({ workId, date: workId.slice(-10), hours: 1 });
    p.locks = [lock("t@2026-12-14"), lock("t@2026-12-28"), lock("part@2026-12-28"), lock("other@2026-12-28")];
    p.dismissed = ["t@2026-12-07", "part@2027-01-04", "other@2027-01-04"];
    const r = read("at dec 21");
    if (r.ok) setStop(p, "t", r.stop);
    expect(p.locks.map((l) => l.workId)).toEqual(["t@2026-12-14", "other@2026-12-28"]);
    expect(p.dismissed).toEqual(["t@2026-12-07", "other@2027-01-04"]);
    expect(PlanInputSchema.safeParse(p).success).toBe(true);
    // a deadline that followed something is a plain date now; "never" takes it off
    p.work[0].deadlineRef = { kind: "task", id: "other" };
    setStop(p, "t", null);
    expect([p.work[0].deadline, p.work[0].deadlineRef]).toEqual([undefined, undefined]);
  });

  it("a daily reminder for one day is a reminder for once", () => {
    const p = plan(task({ reminder: {}, demand: { kind: "fixed", hours: 0 }, repeat: { every: 1 } }));
    const r = read("after 1", p.work[0]);
    if (r.ok) setStop(p, "t", r.stop);
    const back = PlanInputSchema.parse(p).work[0];
    expect([back.repeat, back.deadline, back.start]).toEqual([undefined, undefined, START]);
  });

  it("finds an occurrence's series, lists the next ones, says it in words", () => {
    const work = [task(), task({ id: "part", parent: "t", repeat: undefined })];
    expect(seriesOf(work, "part@2026-12-14")).toMatchObject({ template: { id: "t" }, date: "2026-12-14" });
    expect(seriesOf(work, "t")).toBeNull();
    expect(upcoming(task(), START, "2026-12-22", 2)).toEqual([
      { date: "2026-12-28", n: 4 },
      { date: "2027-01-04", n: 5 },
    ]);
    expect(stopText({ last: "2027-01-04", n: 5 })).toBe("last one Mon Jan 4 (5 times)");
    expect(stopOf(task({ deadline: "2026-12-01" }), START)).toEqual({ last: null, n: 0 });
  });
});
