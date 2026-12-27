import { beforeEach, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, removeEntries, type LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { AWAY_AT } from "./car-steps";
import { dayGoalText } from "./day-goal";
import { setDevice } from "./device";
import { nowFor } from "./garage-view";
import { noteLogged } from "./logged-here";
import { dayKey, pickProject, playsFrom, setMoves, setPlaysFrom, shownOf } from "./progress-animation";
import { sawLog, type Here } from "./progress-play";

const D = "2026-12-07";
const DAY = dayKey(D);
const T = new Date(`${D}T12:00:00`).getTime();
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
const work = [w("thesis", 0, { animation: "car" }), w("read", 4, { parent: "thesis" }), w("write", 6, { parent: "thesis" }), w("loose", 9)];
const plan: PlanInput = { ...emptyPlan(D), work };
/** The day's blocks: [task, from, hours]. */
const day = (...blocks: [string, number, number][]): Schedule =>
  ({ stats: {}, buckets: work.map((x) => ({ id: x.id, name: x.id, color: x.color, mode: "fixed", demand: 1 })), alloc: work.map(() => [0]), days: [{ date: D, sessions: blocks.map(([id, start, duration]) => ({ bucketIndex: work.findIndex((x) => x.id === id), start, duration })) }] }) as unknown as Schedule;
const five = day(["read", 9, 2], ["write", 11, 2], ["loose", 14, 1]);
const did = (workId: string, hours: number, block: string, outcome: "done" | "partial" | "skipped" = "done"): LogEntry => entry({ kind: "checkin", workId, date: D, hours, block, outcome });

let here: Here;
const see = (next: Partial<Here>) => {
  const was = here;
  here = { ...here, ...next };
  return sawLog(was, here, T);
};
/** Pressed here, as the session has it. */
const press = (...e: LogEntry[]) => (noteLogged(e), see({ log: [...here.log, ...e] }));
const at = (id = DAY) => shownOf(nowFor(here.inputs, here.sched, here.log, T), id);

beforeEach(() => {
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
  setMoves(true);
  here = { inputs: plan, sched: five, log: [] };
  sawLog(null, here, T);
});

describe("how far a Timeline day is", () => {
  it("is the hours done of those it set out to do", () => {
    expect(at()).toMatchObject({ name: "Today", percent: 0, done: false });
    press(did("read", 2, "09:00"));
    expect(at()!.percent).toBe(40);
    press(did("loose", 1, "14:00"));
    expect(at()!.percent).toBe(60);
  });
  it("follows the plan until the first work is logged; from then on, more work is overtime", () => {
    see({ sched: day(["read", 9, 2], ["write", 11, 2]) });
    expect(dayGoalText()).toBe("");
    press(did("read", 2, "09:00"));
    expect(at()!.percent).toBe(50);
    // re-planned: three hours more
    see({ sched: day(["read", 9, 2], ["write", 13, 2], ["loose", 15, 3]) });
    expect(at()!.percent).toBe(50);
    press(did("write", 2, "13:00"));
    expect(at()).toMatchObject({ percent: 100, done: true });
    press(did("loose", 1, "15:00"));
    expect(at()!.done).toBe(true);
  });
  it("counts a task finished early for all of its time", () => {
    press(did("write", 0.5, "11:00"), entry({ kind: "done", workId: "write", date: D }));
    expect(at()!.percent).toBe(40);
  });
  it("is done with everything on it ticked, also when that was less, and stays so", () => {
    press(did("read", 2, "09:00"));
    // the afternoon was taken off the day
    see({ sched: day(["read", 9, 2], ["write", 11, 2]) });
    expect(at()!.percent).toBe(40);
    const last = did("write", 2, "11:00");
    press(last);
    expect(at()).toMatchObject({ percent: 100, done: true });
    see({ sched: day(["read", 9, 2], ["write", 11, 2], ["loose", 18, 2]) });
    expect(at()!.done).toBe(true);
    // undone: from then on it is only its hours again
    see({ log: here.log.filter((e) => e !== last) });
    expect(at()).toMatchObject({ percent: 40, done: false });
    press(did("write", 1, "11:00", "partial"));
    press(did("write", 1, "13:00"));
    expect(at()).toMatchObject({ percent: 80, done: false });
  });
  it("is done with the last block ticked before it was over, which the plan drops only later", () => {
    press(did("read", 2, "09:00"));
    see({ sched: day(["read", 9, 2], ["write", 11, 2]) });
    press({ ...did("write", 2, "11:00"), free: true } as LogEntry);
    expect(at()!.done).toBe(true);
  });
  it("isn't done because blocks went away by themselves: missed, taken off and put back, or on a List day meanwhile", () => {
    press(did("read", 2, "09:00"));
    see({ sched: day(["read", 9, 2]) });
    expect(at()).toMatchObject({ percent: 40, done: false });
    see({ sched: five });
    expect(at()).toMatchObject({ percent: 40, done: false });
    see({ inputs: { ...plan, dayKinds: [{ id: "k", from: D, to: D, kind: "list", hours: 4 }] }, sched: day() });
    see({ inputs: plan, sched: five });
    expect(at()).toMatchObject({ percent: 40, done: false });
  });
  it("has a goal once there is something on the day, whatever was logged or ticked before", () => {
    see({ sched: day() });
    press(entry({ kind: "done", workId: "loose", date: D }));
    expect([at(), dayGoalText()]).toEqual([null, ""]);
    see({ sched: day(["read", 9, 2], ["write", 11, 2]) });
    expect(at()!.percent).toBe(0);
    // nothing of the day has begun: it goes on following the plan
    see({ sched: day(["read", 9, 1], ["write", 11, 1]) });
    press(did("read", 1, "09:00"));
    expect(at()!.percent).toBe(50);
  });
  it("counts a block ticked on another device once", () => {
    see({ log: [{ ...did("read", 2, "09:00"), free: true } as LogEntry] });
    see({ sched: day(["write", 11, 2], ["loose", 14, 1]) });
    expect(at()!.percent).toBe(40);
  });
  it("isn't done by skipping, or by doing part of it", () => {
    press(did("read", 2, "09:00"), did("write", 0, "11:00", "skipped"), did("loose", 1, "14:00"));
    expect(at()).toMatchObject({ percent: 60, done: false });
    see({ log: [] });
    // (a skip changes the plan in the same moment)
    const skip = did("read", 0, "09:00", "skipped");
    noteLogged([skip]);
    see({ log: [skip], inputs: { ...plan }, sched: five });
    see({ sched: day(["write", 11, 2], ["loose", 14, 1]) });
    press(did("write", 2, "11:00"), did("loose", 1, "14:00"));
    expect(at()).toMatchObject({ percent: 60, done: false });
    here = { inputs: plan, sched: day(["read", 9, 2]), log: [did("read", 0.5, "09:00", "partial")] };
    expect(at()!.done).toBe(false);
  });
  it("has no picture with nothing to do, whatever is logged", () => {
    see({ sched: day() });
    expect(at()).toBeNull();
    press(did("loose", 1, "14:00"));
    expect(at()).toBeNull();
  });
  it("takes another plan's day as it is", () => {
    press(did("read", 2, "09:00"));
    const other: PlanInput = { ...plan, work: [w("x", 4)] };
    const sched = { ...day(), buckets: [{ id: "x", name: "x", color: "#fff", mode: "fixed", demand: 4 }], alloc: [[0]], days: [{ date: D, sessions: [{ bucketIndex: 0, start: 9, duration: 1 }, { bucketIndex: 0, start: 15, duration: 3 }] }] } as unknown as Schedule;
    see({ inputs: other, sched, log: [did("x", 1, "09:00")] });
    expect(at()!.percent).toBe(25);
  });
});

describe("what a log plays", () => {
  it("is nothing any more when the plan put the picture back to where it was", () => {
    press(did("read", 2, "09:00"));
    setPlaysFrom("thesis", 15);
    // a long task is added to the project before it played
    see({ inputs: { ...plan, work: [...work, w("print", 40, { parent: "thesis" })] } });
    expect([at("thesis")!.percent, playsFrom("thesis"), playsFrom(DAY)]).toEqual([4, null, 0]);
  });
  it("is nothing when another plan was open and this one is back", () => {
    press(did("read", 2, "09:00"));
    setPlaysFrom(DAY, null);
    const [mine, goal] = [here, dayGoalText()];
    expect(see({ inputs: { ...plan, work: [w("x", 4)] }, sched: null, log: [] })).toEqual([]);
    expect(see(mine)).toEqual([]);
    expect([playsFrom(DAY), dayGoalText(), at()!.percent]).toEqual([null, goal, 40]);
  });
  it("is the day's story from where it was, once; more of it before it played goes on from there", () => {
    expect(press(did("read", 2, "09:00"))).toEqual([DAY]);
    expect(playsFrom(DAY)).toBe(0);
    press(did("loose", 1, "14:00"));
    expect(playsFrom(DAY)).toBe(0);
    setPlaysFrom(DAY, null);
    press(did("write", 1, "11:00", "partial"));
    expect(playsFrom(DAY)).toBe(60);
  });
  it("is kept for its project too, which shows only when it was picked", () => {
    expect(press(did("read", 1, "09:00", "partial"))).toEqual([DAY]);
    expect(playsFrom("thesis")).toBe(0);
    pickProject("thesis");
    expect(press(did("write", 1, "11:00", "partial"))).toEqual(["thesis"]);
    // of another project: nothing of the picked one moved
    expect(press(did("loose", 1, "14:00"))).toEqual([]);
    // the log that finishes the day shows that as well, after it
    expect(press(did("write", 2, "15:00"))).toEqual(["thesis", DAY]);
    expect(at()!.done).toBe(true);
  });
  it("is nothing for a skip, an undo, or what came from elsewhere", () => {
    expect(press(did("read", 0, "09:00", "skipped"))).toEqual([]);
    expect(see({ log: [...here.log, did("write", 2, "11:00")] })).toEqual([]);
    expect(playsFrom(DAY)).toBeNull();
    const mine = did("loose", 1, "14:00");
    expect(press(mine)).toEqual([DAY]);
    // undone before it played
    expect(press(...removeEntries(here.log, (e) => e.id === mine.id))).toEqual([]);
    expect(playsFrom(DAY)).toBeNull();
  });
  it("lets the car drive away when the day or the project is done", () => {
    press(did("read", 2, "09:00"), did("write", 2, "11:00"));
    setPlaysFrom(DAY, null);
    press(did("loose", 1, "14:00"));
    expect([playsFrom(DAY), at()!.done]).toEqual([80, true]);
    setPlaysFrom("thesis", null);
    press(entry({ kind: "done", workId: "thesis", date: D }));
    expect(playsFrom("thesis")).toBe(40);
    expect(AWAY_AT).toBeGreaterThan(100);
  });
  it("is nothing while the picture moves as you work", () => {
    setMoves(false);
    expect(press(did("read", 2, "09:00"))).toEqual([]);
    expect(playsFrom(DAY)).toBeNull();
    expect(at()!.percent).toBe(40);
  });
});
