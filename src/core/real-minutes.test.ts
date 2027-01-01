import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { entry, viewLog, type LogEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { dayOverview, shareMinutes } from "./today";

const solver = createNodeSolver();
const D = "2026-12-07"; // Monday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#fff", demand: { kind: "fixed", hours }, ...extra });
function plan(work: Work[]): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [3, 3, 3, 3, 3, 3, 3];
  p.work = work;
  p.replanFrom = D;
  return p;
}
const tick = (workId: string, minutes: number, block: string, extra: Partial<Extract<LogEntry, { kind: "checkin" }>> = {}): LogEntry =>
  entry({ kind: "checkin", workId, date: D, hours: minutes / 60, block, outcome: "partial", ...extra });
const now = { date: D, minute: 9 * 60 };

describe("check-ins in real minutes", () => {
  it("5 minutes are 5 minutes, and a row of several blocks shares odd ones without losing any", () => {
    expect(viewLog([tick("a", 5, "09:00")]).actuals[0].hours * 60).toBeCloseTo(5);
    const parts = shareMinutes([{ start: 540, end: 570 }, { start: 570, end: 600 }], 37);
    expect(parts.map((p) => Math.round(p.hours * 60))).toEqual([30, 7]);
  });

  // ticked early (no time held on the day), and at a time that is over
  for (const [name, log, minute] of [
    ["ticked early", [tick("a", 7, "s1", { free: true }), tick("b", 22, "s2", { free: true }), tick("c", 5, "s3", { free: true })], 9 * 60],
    ["at a time", [tick("a", 7, "09:00"), tick("b", 22, "09:15")], 9 * 60 + 40],
  ] as const)
    it(`${name}: what's left is planned in quarter hours, inside the day, and nothing is lost`, async () => {
      const s = await schedule(plan([w("a", 2, { deadline: "2026-12-08" }), w("b", 4), w("c", 1)]), solver, [...log], { now: { date: D, minute } });
      const day = s.days[0];
      const planned = day.sessions.filter((x) => !x.done);
      expect(planned.length).toBeGreaterThan(0);
      for (const x of planned) {
        expect((x.duration * 4) % 1).toBeCloseTo(0);
        expect((x.start * 4) % 1).toBeCloseTo(0);
        expect(x.outside).toBeUndefined();
      }
      // together, not each: a last quarter of one makes up for the few minutes another lacks
      const worked = log.reduce((t, e) => t + (e.kind === "checkin" ? e.hours : 0), 0);
      const more = s.buckets.reduce((t, b) => t + b.allocated, 0) - worked - (7 - worked);
      expect(more).toBeGreaterThan(-1e-6);
      expect(more).toBeLessThan(0.25);
      for (const b of s.buckets) expect(b.shortfall).toBeLessThan(0.25);
      const o = dayOverview(plan([]), s, [...log], D, minute, D);
      expect(Math.round(o.done * 60)).toBe(log.reduce((t, e) => t + Math.round((e.kind === "checkin" ? e.hours : 0) * 60), 0));
    });

  // each task's odd minutes round up to a quarter: several could be more than the day has, and no plan was possible
  for (const kind of ["timeline", "list"] as const)
    for (const [left, minute] of [["no time left", 11 * 60], ["an hour left", 10 * 60]] as const)
      it(`odd minutes on several tasks, ${left} of a ${kind === "list" ? "List" : "Timeline"} day: there's a plan, and it gives all that's left`, async () => {
        const done = left === "no time left" ? 1 : 2;
        const p: PlanInput = { ...plan([w("a", 3), w("b", 3), w("c", 3)]), ...(kind === "list" && { dayKinds: [{ id: "k", from: D, to: D, kind: "list" as const, hours: done }] }) };
        const log = [tick("a", 25, "s1", { free: true }), tick("b", 20, "s2", { free: true }), tick("c", 15, "s3", { free: true })];
        const s = await schedule(p, solver, log, { now: { date: D, minute } });
        expect(s.status).not.toBe("failed");
        // (under a quarter hour is rounding, and isn't said)
        for (const b of s.buckets) expect(b.shortfall).toBeLessThan(0.25);
        if (kind === "list") expect(s.days[0].list!.reduce((h, x) => h + x.hours - x.done, 0)).toBeGreaterThanOrEqual(done - 1 - 1e-6);
      });

  it("a task finished after 8 minutes isn't short of anything", async () => {
    const log = [tick("a", 8, "09:00"), entry({ kind: "done", workId: "a", date: D })];
    const s = await schedule(plan([w("a", 2), w("b", 1)]), solver, log, { now });
    expect(s.buckets[0]).toMatchObject({ shortfall: 0 });
    expect(s.buckets[0].demand * 60).toBeCloseTo(8);
  });
});
