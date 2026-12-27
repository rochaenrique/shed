import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PomodoroRun } from "@/core/pomodoro";
import { schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { newTimer } from "@/core/timer";
import { CAR_AWAY, CAR_STEPS } from "./car-steps";
import { setDevice } from "./device";
import { animatedNow, animationText, canAnimate, dayKey, progressOf, setAnimation, setStepSeen, shownOf, stepBack, stepSeen, type Now } from "./progress-animation";

const D = "2026-12-07"; // Monday
const at = (time: string) => new Date(`${D}T${time}:00`).getTime();
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
const did = (workId: string, hours: number, date = D, block = "day"): LogEntry => entry({ kind: "checkin", workId, date, hours, block, outcome: "done" });
const done = (workId: string, date = D): LogEntry => entry({ kind: "done", workId, date });
const plan = (...work: Work[]): PlanInput => {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
  p.work = work;
  return p;
};
const thesis = () => [w("thesis", 0, { animation: "car" }), w("read", 4, { parent: "thesis" }), w("write", 6, { parent: "thesis" })];

beforeEach(() => {
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
});
afterEach(() => vi.useRealTimers());

describe("how far a project is", () => {
  const of = (p: PlanInput, log: LogEntry[] = [], timed?: Map<string, number>) => progressOf(p, log, "thesis", timed);

  it("counts what is logged of its tasks' lengths, a done task whole", () => {
    const p = plan(...thesis(), w("other", 50));
    expect(of(p)).toEqual({ percent: 0, done: false, ready: false });
    expect(of(p, [did("read", 1), did("other", 9)]).percent).toBe(10);
    expect(of(p, [did("read", 1), done("read")]).percent).toBe(40);
    // more than its length on one task isn't work done on the others
    expect(of(p, [did("read", 9)]).percent).toBe(40);
  });
  it("adds the hours the timer has and the log doesn't", () => {
    expect(of(plan(...thesis()), [did("read", 1)], new Map([["write", 2]])).percent).toBe(30);
  });
  it("rounds down, so a step never shows before its hours are there", () => {
    const p = plan(w("thesis", 0), w("a", 20, { parent: "thesis" }));
    expect(of(p, [did("a", 8.99)]).percent).toBe(44);
    expect(of(p, [did("a", 9)]).percent).toBe(45);
  });
  it("is done only once the project itself is marked, not with its last task", () => {
    const p = plan(...thesis());
    expect(of(p, [done("read"), done("write")])).toEqual({ percent: 100, done: false, ready: true });
    expect(of(p, [did("read", 4), did("write", 6)])).toEqual({ percent: 100, done: false, ready: false });
    expect(of(p, [done("thesis")])).toEqual({ percent: 100, done: true, ready: false });
  });
  it("counts nested parts, a parent's own time, and a done group whole", () => {
    const p = plan(w("thesis", 0), w("part", 2, { parent: "thesis" }), w("a", 3, { parent: "part" }), w("b", 5, { parent: "thesis" }));
    expect(of(p, [did("part", 1)]).percent).toBe(10);
    // the project's own time: all of it logged is as good as ticked
    const own = plan(w("thesis", 2), w("a", 2, { parent: "thesis" }));
    expect(of(own, [did("thesis", 1), done("a")])).toMatchObject({ percent: 75, ready: false });
    expect(of(own, [did("thesis", 2), done("a")])).toMatchObject({ percent: 100, ready: true });
    expect(of(p, [done("part")]).percent).toBe(50);
  });
  it("leaves out what has no end or isn't planned", () => {
    const p = plan(
      ...thesis(),
      w("weekly", 1, { parent: "thesis", repeat: { every: 7 } as Work["repeat"] }),
      w("call", 0, { parent: "thesis", reminder: {} }),
      w("someday", 30, { parent: "thesis", status: "backlog" }),
      w("cut", 30, { parent: "thesis", status: "dropped" }),
      { ...w("run", 0, { parent: "thesis" }), demand: { kind: "rate", hours: 3, per: "week" } as Work["demand"] },
    );
    expect(of(p, [did("read", 1), did("weekly", 5)]).percent).toBe(10);
  });
  it("has nothing to say of a project without lengths", () => {
    expect(of(plan(w("thesis", 0))).percent).toBeNull();
    expect(of(plan(w("thesis", 0), w("call", 0, { parent: "thesis", reminder: {} }))).percent).toBeNull();
  });
});

describe("a project's picture", () => {
  const now = (inputs: PlanInput, log: LogEntry[] = [], run: PomodoroRun | null = null, time = "10:00"): Now => ({ inputs, sched: null, log, run, today: D, minute: 600, now: at(time) });
  const timer = (ids: string[], time = "09:00") => newTimer({ id: "r", ids, names: {}, style: "open", date: D, minute: 540, now: at(time) });

  it("is a project's own: not a task's, a reminder's or one that repeats", () => {
    const work = [...thesis(), w("alone", 3), w("rem", 0, { reminder: {} }), w("again", 0, { repeat: { every: 7 } as Work["repeat"] })];
    expect(work.filter((x) => canAnimate(work, x)).map((x) => x.id)).toEqual(["thesis"]);
    const p = plan(...thesis());
    setAnimation(p.work[0], null);
    expect(p.work[0]).not.toHaveProperty("animation");
    expect(shownOf(now(p), "thesis")).toBeNull();
    setAnimation(p.work[0], "car");
    expect(shownOf(now(p), "thesis")).toMatchObject({ name: "thesis", percent: 0, step: 0, working: false });
    // a plan from a newer app
    p.work[0].animation = "rocket";
    expect(shownOf(now(p), "thesis")).toBeNull();
  });
  it("counts the timer as it goes, and works while it runs", () => {
    const p = plan(...thesis());
    expect(shownOf(now(p, [], timer(["write"])), "thesis")).toMatchObject({ percent: 10, working: true });
    expect(shownOf(now(p, [], timer(["write"]), "10:30"), "thesis")).toMatchObject({ percent: 15, step: 1, working: true });
    const paused = { ...timer(["write"]), events: [...timer(["write"]).events, { kind: "pause" as const, at: at("09:30") }] };
    expect(shownOf(now(p, [], paused), "thesis")).toMatchObject({ percent: 5, working: false });
    expect(shownOf(now(plan(...thesis(), w("other", 3)), [], timer(["other"])), "thesis")).toMatchObject({ percent: 0, working: false });
  });
  it("counts a pomodoro's focus until it is logged", () => {
    const run: PomodoroRun = { id: "r", workId: "write", name: "write", block: null, filled: "", date: D, start: 540, startedAt: at("09:00"), way: "split", periods: [{ kind: "focus", minutes: 30 }, { kind: "rest", minutes: 10 }, { kind: "focus", minutes: 30 }], events: [] };
    const p = plan(...thesis());
    expect(shownOf(now(p, [], run, "09:15"), "thesis")).toMatchObject({ percent: 2, working: true });
    expect(shownOf(now(p, [], run, "09:35"), "thesis")).toMatchObject({ percent: 5, working: false });
    expect(shownOf(now(p, [], run, "12:00"), "thesis")).toMatchObject({ percent: 10, working: false });
    expect(shownOf(now(p, [did("write", 1)], { ...run, logged: { date: D, block: "x", minutes: 60 } }, "12:00"), "thesis")).toMatchObject({ percent: 10 });
    // left unlogged for a day: not counted any more
    expect(shownOf({ ...now(p, [], run), now: at("12:00") + 24 * 3_600_000 }, "thesis")).toMatchObject({ percent: 0 });
  });

  it("shows the project being worked on, else the day's next, else the one worked on last", async () => {
    const p = plan(...thesis(), w("trip", 0, { animation: "car" }), w("pack", 3, { parent: "trip", deadline: D, priority: 5 }), w("loose", 3));
    const pick = (o: Partial<Now>, only = false) => animatedNow({ ...now(p), ...o }, stepSeen, only);
    // nothing planned yet: the first there is
    expect(pick({})).toBe("thesis");
    expect(pick({ log: [did("read", 1, "2026-12-04"), did("pack", 1, "2026-12-05")] })).toBe("trip");
    p.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 4 }];
    const sched = await schedule(p, createNodeSolver(), [], { now: { date: D, minute: 600 } });
    expect(pick({ sched })).toBe("trip");
    expect(pick({ sched, run: timer(["write"]) })).toBe("thesis");
    // the timer is on work of no such project: Today still has one, Focus has none
    expect(pick({ sched, run: timer(["loose"]) })).toBe("trip");
    expect(pick({ sched, run: timer(["loose"]) }, true)).toBeNull();
    expect(animatedNow(now(plan(w("a", 3))), stepSeen)).toBeNull();
  });
  it("lets a project just marked done drive away first, once", () => {
    const p = plan(...thesis(), w("trip", 0, { animation: "car" }), w("pack", 3, { parent: "trip" }));
    const log = [done("trip")];
    expect(animatedNow(now(p, log, timer(["write"])), stepSeen)).toBe("trip");
    setStepSeen("trip", CAR_AWAY);
    expect(animatedNow(now(p, log, timer(["write"])), stepSeen)).toBe("thesis");
    // long ago: it isn't shown out of nowhere
    expect(animatedNow(now(p, [done("trip", "2026-11-20")]), () => -1)).toBe("thesis");
    // nothing else to show: it stays for the day, so the place doesn't close as the car leaves
    expect(animatedNow(now(p, [done("trip"), done("thesis", "2026-12-06")]), () => CAR_AWAY)).toBe("trip");
    expect(animatedNow(now(p, [done("trip", "2026-12-05"), done("thesis", "2026-12-06")]), () => CAR_AWAY)).toBeNull();
  });

  describe("of a List day", () => {
    const day = async (log: LogEntry[] = [], run: PomodoroRun | null = null, time = "10:00", hours = 4, work = [w("a", 6), w("b", 6)]) => {
      const p = plan(...work);
      p.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours }];
      return shownOf({ ...now(p, log, run, time), sched: await schedule(p, createNodeSolver(), log, { now: { date: D, minute: 600 } }) }, dayKey(D));
    };
    it("is the hours worked of the day's, whatever they went to and with no project", async () => {
      expect(await day()).toMatchObject({ project: dayKey(D), name: "Today", percent: 0, step: 0, done: false, working: false });
      expect(await day([did("a", 1), did("b", 1), did("a", 3, "2026-12-06")])).toMatchObject({ percent: 50, step: 3 });
    });
    it("counts the timer as it goes, and works while it runs", async () => {
      expect(await day([did("b", 1)], timer(["a"]))).toMatchObject({ percent: 50, working: true });
      const paused = { ...timer(["a"]), events: [...timer(["a"]).events, { kind: "pause" as const, at: at("09:30") }] };
      expect(await day([], paused)).toMatchObject({ percent: 12, working: false });
    });
    it("is done with its hours, or with nothing left on the list", async () => {
      expect(await day([did("a", 3.9)])).toMatchObject({ percent: 97, done: false, step: CAR_AWAY - 1 });
      const s = (await day([did("a", 4)]))!;
      expect(s).toMatchObject({ percent: 100, done: true, step: CAR_AWAY });
      expect(animationText(s)).toEqual({ at: "Done", next: "The day's hours are done: the car drives away." });
      expect(await day([did("a", 1), done("a")], null, "10:00", 4, [w("a", 1)])).toMatchObject({ done: true });
    });
    it("has none without hours, or on a Timeline day", async () => {
      expect(await day([], null, "10:00", 0)).toBeNull();
      expect(shownOf(now(plan(w("a", 3))), dayKey(D))).toBeNull();
    });
    it("keeps a week of what has played, and never a project's place", () => {
      setStepSeen("thesis", 3);
      for (let i = 1; i <= 28; i++) for (const m of ["01", "02", "03"]) setStepSeen(dayKey(`2027-${m}-${String(i).padStart(2, "0")}`), 2);
      expect([stepSeen("thesis"), stepSeen(dayKey("2027-03-22")), stepSeen(dayKey("2027-01-01"))]).toEqual([3, 2, -1]);
    });
  });

  it("says where it is and what comes next", () => {
    const text = (percent: number | null, more = {}) => animationText({ project: "p", name: "P", color: "#60a5fa", percent, done: false, ready: false, working: false, step: Math.max(0, CAR_STEPS.findLastIndex((s) => s.at <= (percent ?? 0))), ...more });
    expect(text(42)).toEqual({ at: "42% · Engine in", next: "Next at 45%: panels and wheels" });
    expect(text(97).next).toBe("The car drives away when you mark the project done");
    expect(text(100, { ready: true }).next).toMatch(/Mark the project done/);
    expect(text(null).next).toMatch(/length/);
    expect(text(100, { done: true }).at).toBe("Done");
  });
});

describe("the steps that have played", () => {
  it("are kept per project, and play again after going back", () => {
    expect(stepSeen("a")).toBe(-1);
    setStepSeen("a", 3);
    setStepSeen("b", 1);
    stepBack("a", 5);
    expect([stepSeen("a"), stepSeen("b")]).toEqual([3, 1]);
    stepBack("a", 2);
    expect([stepSeen("a"), stepSeen("b")]).toEqual([2, 1]);
  });
  it("don't pile up", () => {
    for (let i = 0; i < 100; i++) setStepSeen(`p${i}`, 1);
    expect(stepSeen("p0")).toBe(-1);
    expect(stepSeen("p99")).toBe(1);
    expect(stepSeen("p45")).toBe(1);
  });
});
