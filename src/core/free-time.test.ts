import { describe, expect, it } from "vitest";
import { coarseFor } from "./coarse";
import { addDays } from "./dates";
import { EXAMPLES, emptyPlan } from "./examples";
import { freeCheck, timeOffDays } from "./free-check";
import { doneOn, freeAsks, freeTime } from "./free-time";
import { viewLog, type LogEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const MON = "2026-12-21";
const solver = createNodeSolver();
const at = (minute = 0) => ({ date: MON, minute });

/** 4h a day, Mon to the Sunday in two weeks; no events */
function plan(work: object[]): PlanInput {
  const p = emptyPlan(MON);
  p.horizon = { start: MON, end: "2027-01-03" };
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.events = [];
  p.work = work.map((w, i) => ({ id: `t${i}`, name: `T${i}`, color: "#111111", ...w })) as PlanInput["work"];
  return p;
}
const fixed = (hours: number) => ({ kind: "fixed", hours });

async function both(p: PlanInput, log: LogEntry[] = [], minute = 0) {
  const now = at(minute);
  const s = await schedule(p, solver, log, { now });
  const done = doneOn(viewLog(log).actuals, MON);
  const first = freeTime(p, s, done, now);
  const check = await freeCheck(p, solver, log, s, MON, freeAsks(first), { now });
  return { s, first, check: check!, checked: freeTime(p, s, done, now, check) };
}

describe("free time", () => {
  it("today: what can be taken off with every deadline still met, not what the plan left empty", async () => {
    // 10h due Wed, 12h there are: 2h can go; the plan's end is far
    const { first, checked } = await both(plan([{ demand: fixed(10), deadline: "2026-12-23" }]));
    for (const f of [first, checked]) {
      expect(f.today).toEqual({ free: 2, of: 4 });
      expect(f.critical).toMatchObject({ date: "2026-12-23", free: 2, have: 12 });
    }
    expect([first.checked, checked.checked]).toEqual([false, true]);
  });

  it("the critical deadline is the one with the fullest time before it, not the next one", async () => {
    const { checked } = await both(plan([{ demand: fixed(0.5), deadline: "2026-12-22" }, { demand: fixed(24), deadline: "2026-12-28" }]));
    expect(checked.rooms.map((r) => [r.date, r.free])).toEqual([["2026-12-22", 7.5], ["2026-12-28", 7.5]]);
    expect(checked.critical!.date).toBe("2026-12-28");
  });

  it("work with no amount gives way, and takes none of the free time", async () => {
    const { s, checked } = await both(plan([{ demand: { kind: "share", weight: 1 } }, { demand: fixed(4), deadline: "2026-12-22" }]));
    expect(s.days[0].allocated).toBeCloseTo(4);
    expect(checked.today).toEqual({ free: 4, of: 4 });
  });

  it("a weekly goal is kept, whether the plan holds each week or only the total", async () => {
    for (const each of [true, false]) {
      const { first, check, checked } = await both(plan([{ demand: { kind: "rate", hours: 26, per: "week", each } }]));
      // 28h this week, 26h of them the goal's
      expect(first.today!.free).toBe(2);
      expect(checked.today!.free).toBe(2);
      expect(check.off.find((o) => o.key === "today")!.misses).toEqual([{ workId: "t0", kind: "goal", hours: 2 }]);
    }
  });

  it("a daily limit: the solver says less than the estimate, and is believed", async () => {
    // at most 2h a day: 6h by Wed needs 2h of each day, though 12h are there
    const p = plan([{ demand: fixed(6), deadline: "2026-12-23", maxPerDay: 2 }]);
    const { first, check, checked } = await both(p);
    expect(first.today!.free).toBe(4);
    expect(checked.today).toEqual({ free: 2, of: 4 });
    // the answer before an edit only lowers the estimate, and doesn't count as checked
    const s = await schedule(p, solver, [], { now: at() });
    expect(freeTime(p, s, new Map(), at(), check, false)).toMatchObject({ today: { free: 2 }, checked: false });
  });

  it("today counts from now, and what is done today is neither to do nor there to take", async () => {
    const p = plan([{ demand: fixed(10), deadline: "2026-12-23" }]);
    const log = [{ id: "c", at: 1, kind: "checkin", workId: "t0", date: MON, hours: 1, block: "day" }] as LogEntry[];
    const { checked } = await both(p, log);
    // 3h left of today, 11h until Wed for the 9h left
    expect(checked.today).toEqual({ free: 2, of: 3 });
    expect(checked.critical).toMatchObject({ have: 11, free: 2 });
    const s = await schedule(p, solver, [], { now: at() });
    s.days[0].windows = [[540, 780]];
    // at 12:00, an hour of the 9:00-13:00 is left: 9h until Wed for 10h
    expect(freeTime(p, s, new Map(), at(720)).today).toEqual({ free: 0, of: 1 });
  });

  it("a day off: fits, or what wouldn't get its time; what you fixed there is said apart", async () => {
    const p = plan([{ demand: fixed(10), deadline: "2026-12-23" }, { demand: fixed(1) }]);
    p.locks = [{ workId: "t1", date: "2026-12-26", hours: 1 }] as PlanInput["locks"];
    const { check } = await both(p);
    expect(check.off.map((o) => [o.key, o.misses])).toEqual([
      ["today", [{ workId: "t0", kind: "short", hours: 2 }]],
      ["tomorrow", [{ workId: "t0", kind: "short", hours: 2 }]],
      ["weekend", [{ workId: "t1", kind: "fixed", hours: 1 }]],
    ]);
  });

  it("the weekend is what is left of this one on a Saturday, the next one on a Sunday", () => {
    const of = (d: string) => timeOffDays(d).find((x) => x.key === "weekend")!.dates;
    expect(of("2026-12-23")).toEqual(["2026-12-26", "2026-12-27"]);
    expect(of("2026-12-26")).toEqual(["2026-12-26", "2026-12-27"]);
    expect(of("2026-12-27")).toEqual(["2027-01-02", "2027-01-03"]);
  });

  it("a plan that hasn't started has no today, and one with no deadline no critical one", async () => {
    const p = plan([{ demand: fixed(3) }]);
    const s = await schedule(p, solver, [], { now: at() });
    expect(freeTime(p, s, new Map(), { date: addDays(MON, -3), minute: 0 })).toMatchObject({ today: null, critical: null });
  });
});

describe("the solver's answer, against plans with the time really taken off", () => {
  // (Too much work has nothing free: it is short already)
  it.each(EXAMPLES.filter((e) => e.id !== "overload").map((e) => [e.id, e.make] as const))("%s", async (_, make) => {
    const p = make(MON);
    const { s, check, checked } = await both(p);
    const short = (x: typeof s) => x.buckets.reduce((t, b) => t + b.shortfall, 0);
    const less = async (hours: number) => {
      const q = structuredClone(p);
      q.capacity.exceptions.push({ id: "off", from: MON, to: MON, op: "add", value: -hours, label: "" });
      return short(await schedule(q, solver, [], { now: at() }));
    };
    // what it calls free today can go with nothing short
    expect(await less(checked.today!.free * 0.98)).toBeLessThanOrEqual(short(s) + 0.01);
    expect(check.off.length).toBe(3);
    // (three whole solves)
  }, 30_000);

  it("far days planned by week answer too", async () => {
    const p = plan([{ demand: fixed(10), deadline: "2026-12-23" }, { demand: fixed(60), deadline: "2027-03-20" }]);
    p.horizon.end = "2027-04-30";
    const coarse = coarseFor({ ...p, coarse: "always" }, MON)!;
    const s = await schedule(p, solver, [], { now: at(), coarse });
    const check = await freeCheck(p, solver, [], s, MON, freeAsks(freeTime(p, s, new Map(), at())), { now: at(), coarse });
    const f = freeTime(p, s, new Map(), at(), check);
    expect(f.today).toEqual({ free: 2, of: 4 });
    expect(f.rooms.find((r) => r.date === "2027-03-20")).toMatchObject({ checked: true, free: 290 });
  });
});
