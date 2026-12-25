import { describe, expect, it } from "vitest";
import { parseCapture, applyCapture, describeCapture } from "./capture";
import { emptyPlan } from "./examples";
import { entry, type LogEntry } from "./log";
import { parsePlanText, planToText } from "./plan-text";
import { remindersOn } from "./reminders";
import { guessed, keepFor, leftAt, noLengthHours, readPercent, setNoLength, setWorkDays, workDaysHours } from "./rough-length";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { readField, typedField } from "./task-fields";

const D = "2026-12-07"; // Monday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
function plan(work: Work[], change: (p: PlanInput) => void = () => {}) {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 3, 0, 0];
  p.work = work;
  change(p);
  return p;
}
const did = (workId: string, hours: number, date = D): LogEntry => entry({ kind: "checkin", workId, date, hours, block: `s:${workId}${hours}${date}`, free: true, outcome: "partial" });
const solve = (p: PlanInput, log: LogEntry[] = [], date = D) => schedule(p, createNodeSolver(), log, { now: { date, minute: 8 * 60 } });
const hoursOf = async (p: PlanInput, id: string, log: LogEntry[] = []) => (await solve(p, log)).buckets.find((b) => b.id === id)!.demand;

describe("no length", () => {
  it("an hour, and another once that is used up", () => {
    expect([0, 0.5, 0.75, 1, 1.4, 3].map((h) => noLengthHours(h, 1))).toEqual([1, 1, 1, 2, 2.5, 4]);
  });
  it("stays in the plan until it's ticked", async () => {
    const p = plan([w("fix", 1, { noLength: true })]);
    expect(await hoursOf(p, "fix")).toBe(1);
    const log = [did("fix", 1)];
    expect(await hoursOf(p, "fix", log)).toBe(2);
    const s = await solve(p, [...log, entry({ kind: "done", workId: "fix", date: D })]);
    const i = s.buckets.findIndex((b) => b.id === "fix");
    expect(s.alloc[i].reduce((a, h) => a + h, 0)).toBe(1);
  });
  it("what waits for it hangs on a guess, all the way down", () => {
    const p = plan([w("a", 1, { noLength: true }), w("b", 1, { after: ["a"] }), w("c", 1, { after: ["b"] }), w("d", 1)]);
    expect([...guessed(p, [])]).toEqual(["b", "c"]);
    expect([...guessed(p, [entry({ kind: "done", workId: "a", date: D })])]).toEqual([]);
  });
});

describe("full work days", () => {
  it("as many hours as that many of your days, before its deadline", async () => {
    // Mon to Thu have 6h, Friday 3h
    expect(await hoursOf(plan([w("a", 1, { workDays: 2, deadline: "2026-12-10" })]), "a")).toBe(12);
    // with Friday in it the days are shorter: (18 + 3) / 4 without today, twice
    expect(await hoursOf(plan([w("a", 1, { workDays: 2, deadline: "2026-12-11" })]), "a")).toBe(10.5);
  });
  it("follows the days when they change", async () => {
    const p = plan([w("a", 1, { workDays: 2, deadline: "2026-12-10" })], (x) => (x.capacity.weekday = [4, 4, 4, 4, 4, 0, 0]));
    expect(await hoursOf(p, "a")).toBe(8);
  });
  it("days off don't count, and no day at all says nothing", () => {
    expect(workDaysHours(1, {}, [{ date: D, capacity: 0 }, { date: "2026-12-08", capacity: 5 }], D)).toBe(5);
    expect(workDaysHours(1, {}, [])).toBeNull();
  });
});

describe("keep it for some days", () => {
  it("on each of them, no time planned, and gone after the last", async () => {
    const p = plan([w("dough", 2)]);
    keepFor(p.work[0], 3, D);
    const on = (date: string) => remindersOn(p, date, { done: new Map(), ticks: new Set() }).map((r) => [r.work.id, r.late]);
    expect(on(D)).toEqual([["dough", false]]);
    expect(on("2026-12-09")).toEqual([["dough", false]]);
    expect(on("2026-12-10")).toEqual([]);
    expect((await solve(p)).buckets).toEqual([]);
  });
});

describe("from what's done", () => {
  it("the same pace, a quarter more, half more", () => {
    expect([1, 1.25, 1.5].map((x) => leftAt(2, 40, x))).toEqual([3, 3.75, 4.5]);
    expect(leftAt(0, 40)).toBeNull();
    expect(leftAt(2, 100)).toBeNull();
  });
  it("typed", () => {
    expect(readPercent("40%")).toMatchObject({ percent: 40, pace: { key: "same" } });
    expect(readPercent("40% done, a bit slower")).toMatchObject({ pace: { key: "slower" } });
    expect(readPercent("40 much slower")).toMatchObject({ pace: { key: "much" } });
    expect([readPercent("100%"), readPercent("0%"), readPercent("soon")]).toEqual([null, null, null]);
  });
});

describe("typed and written", () => {
  it("as a length", () => {
    const p = plan([w("a", 2)]);
    const set = (text: string) => {
      const r = readField("length", text, { input: p, today: D }, "a");
      if (!r.ok) throw new Error(r.error);
      r.apply(p.work[0]);
      return r.said;
    };
    expect(set("no length")).toBe("no length");
    expect(p.work[0]).toMatchObject({ noLength: true, demand: { hours: 1 } });
    expect(set("2 full work days")).toBe("2 work days");
    expect(p.work[0].noLength).toBeUndefined();
    expect(p.work[0].workDays).toBe(2);
    set("3h");
    expect(p.work[0]).toEqual(w("a", 3));
    expect(typedField("2 work days")).toEqual({ field: "length", value: "2 work days" });
  });
  it("in a line that adds a task", () => {
    const p = plan([]);
    const add = (line: string) => {
      const c = parseCapture(line, D, p.work)!;
      return { said: describeCapture(c), w: applyCapture(p, c, () => `t${p.work.length}`, "#ffffff", undefined, { today: D }) };
    };
    expect(add("Fix the export no length").w).toMatchObject({ name: "Fix the export", noLength: true, demand: { hours: 1 } });
    expect(add("Write chapter 2 work days due 2026-12-10").w).toMatchObject({ name: "Write chapter", workDays: 2, deadline: "2026-12-10", demand: { hours: 12 } });
    const kept = add("Feed the starter keep for 5 days");
    expect(kept.w).toMatchObject({ name: "Feed the starter", reminder: { ends: true }, start: D, deadline: "2026-12-11" });
    expect(kept.said).toContain("kept for 5 days, then gone");
    // not a line that only looks like it
    expect(add("Keep notes 2h").w).toMatchObject({ name: "Keep notes", demand: { hours: 2 } });
  });
  it("in the plan's text, there and back", () => {
    const p = plan([w("a", 1), w("b", 1), w("c", 0), w("d", 1.5)]);
    setNoLength(p.work[0]);
    setWorkDays(p.work[1], 2, 12);
    keepFor(p.work[2], 5, D);
    p.work[3].noLength = true;
    const text = planToText(p);
    expect(text).toContain("time: no length\n");
    expect(text).toContain("time: 2 work days, now 12h");
    expect(text).toContain("reminder: yes, then gone");
    const back = parsePlanText(text, { base: p, palette: ["#fff"], newId: () => "n" });
    expect(back.ok && back.value.work).toEqual(p.work);
  });
});
