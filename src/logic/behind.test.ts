import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import { applyFix } from "@/core/overcommit";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { hoursText, makeRoom, ownHours, riskText, riskToday, weekHours } from "./behind";
import { headText, listView, type Switching } from "./list-day";

const D = "2026-12-09"; // Wednesday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
const did = (date: string, hours: number, workId = "report"): LogEntry => entry({ kind: "checkin", workId, date, hours, block: `s:${date}${workId}`, free: true, outcome: "partial" });
async function app(work: Work[], log: LogEntry[] = [], change: (p: PlanInput) => void = () => {}, now = 12 * 60) {
  const inputs = emptyPlan("2026-12-07");
  inputs.horizon.end = "2026-12-20";
  inputs.dayKind = "list";
  inputs.dayKinds = [{ id: "k", from: "2026-12-07", to: "2026-12-13", kind: "list", hours: 3 }];
  inputs.capacity.weekday = [3, 3, 3, 3, 3, 0, 0];
  inputs.work = work;
  inputs.replanFrom = D;
  change(inputs);
  const p = { inputs, log, today: D, now, sched: null as Schedule | null, update: (m: (d: PlanInput) => PlanInput | void) => void m(inputs), resolve: () => {}, ask: async () => null } satisfies Switching;
  const plan = async () => void (p.sched = await schedule(structuredClone(inputs), createNodeSolver(), log, { now: { date: D, minute: now } }));
  await plan();
  return { p, plan };
}

describe("a deadline at risk", () => {
  it("says what it needs of today, and today can get it", async () => {
    const { p, plan } = await app([w("report", 7, { deadline: "2026-12-10" })]);
    const r = riskToday(p)!;
    expect(riskText(r, D)).toBe("report is due Thu Dec 10: it needs 4h today, you have 3h");
    makeRoom(p, r);
    await plan();
    expect(riskToday(p)).toBeNull();
    expect(p.inputs.dayKinds!.find((k) => k.from === D)?.hours).toBe(4);
  });
  it("what was done today counts, on top of what's left", async () => {
    const { p } = await app([w("report", 7, { deadline: "2026-12-10" })], [did(D, 1)]);
    const r = riskToday(p)!;
    expect([r.have, r.needs]).toEqual([2, 3]);
    makeRoom(p, r);
    expect(p.inputs.dayKinds!.find((k) => k.from === D)?.hours).toBe(4);
  });
  it("nothing when all fits, when it was left for today, or on a Timeline day", async () => {
    expect(riskToday((await app([w("report", 6, { deadline: "2026-12-10" })])).p)).toBeNull();
    const { p } = await app([w("report", 7, { deadline: "2026-12-10" })]);
    expect(riskToday(p, { date: D, ids: ["report"] })).toBeNull();
    // a day later it is said again
    expect(riskToday(p, { date: "2026-12-08", ids: ["report"] })).not.toBeNull();
    p.inputs.dayKinds!.push({ id: "t", from: D, to: D, kind: "timeline" });
    expect(riskToday(p)).toBeNull();
  });
  it("a deadline further off isn't put on today alone", async () => {
    const { p } = await app([w("report", 26, { deadline: "2026-12-16" })]);
    expect(riskText(riskToday(p)!, D)).toBe("report is due Wed Dec 16: 2h of it don't fit before then");
  });
  it("hours that come from the week read the same here as over the list", async () => {
    const { p } = await app([w("report", 7, { deadline: "2026-12-10" })], [], (x) => {
      x.dayKinds = [];
      x.modifiers.buffer = 0.04;
    });
    expect(riskText(riskToday(p)!, D)).toMatch(/you have 2h45$/);
    expect(headText(listView(p.inputs, p.sched, [], D, p.now, "best")!)).toBe("2h45 left of about 2h45");
  });
  it("late in the evening today can't hold it", async () => {
    const { p } = await app([w("report", 12, { deadline: "2026-12-10" })], [], () => {}, 20 * 60);
    expect(riskToday(p)?.give).toBeNull();
  });
  it("the fix that adds hours to a day reaches hours you typed", async () => {
    const { p } = await app([]);
    applyFix(p.inputs, { kind: "addHours", dates: [D], hoursEach: 1.5 });
    expect(p.inputs.dayKinds!.find((k) => k.from <= D && k.to >= D && k.hours === 4.5)).toBeTruthy();
    expect(p.inputs.capacity.exceptions).toEqual([]);
  });
});

describe("keep me to my hours", () => {
  it("the week's List days up to yesterday, and only what today has beyond its hours", async () => {
    const { p } = await app([w("report", 30)]);
    const log = [did("2026-12-07", 3), did("2026-12-08", 1)];
    expect(weekHours(p.inputs, log, D)).toEqual({ done: 4, of: 6, days: 2 });
    expect(hoursText(weekHours(p.inputs, log, D)!)).toBe("4h of 6h, 2h behind");
    // today's own hours are still ahead: neither behind nor done
    expect(weekHours(p.inputs, [...log, did(D, 2)], D)!.done).toBe(4);
    expect(hoursText(weekHours(p.inputs, [...log, did(D, 5)], D)!)).toBe("6h of 6h, as you said");
  });
  it("a Timeline day isn't in it, and on a Monday there's nothing yet", async () => {
    const { p } = await app([w("report", 30)], [], (x) => x.dayKinds!.push({ id: "t", from: "2026-12-08", to: "2026-12-08", kind: "timeline" }));
    expect(weekHours(p.inputs, [did("2026-12-07", 3), did("2026-12-08", 1)], D)).toEqual({ done: 3, of: 3, days: 1 });
    expect(weekHours(p.inputs, [], "2026-12-07")).toBeNull();
    expect(ownHours({ ...p.inputs, dayKind: undefined, dayKinds: [] }, [], "2026-12-07", D, D)).toBeNull();
  });
});
