import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { toMinutes } from "./events";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { entry, type LogEntry } from "./log";
import { skipBlock, skipChanges, skipEntries } from "./skip";
import { applySlot } from "./slots";
import { createNodeSolver } from "./solver-node";
import { dayOverview, missedFromAccepted } from "./today";

const solver = createNodeSolver();
const D = "2026-12-07"; // Monday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#fff", demand: { kind: "fixed", hours }, ...extra });
function plan(work: Work[]): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4]; // 09:00 to 13:00
  p.work = work;
  return p;
}
const now = { date: D, minute: 9 * 60 + 5 };
const day = (s: Awaited<ReturnType<typeof schedule>>, i = 0) => s.days[i].sessions.map((x) => ({ id: s.buckets[x.bucketIndex].id, start: Math.round(x.start * 60), end: Math.round((x.start + x.duration) * 60) }));
/** Skips a task's first block today, as the app does, and plans again. */
async function skip(p: PlanInput, workId: string, log: LogEntry[] = []) {
  const s = await schedule(p, solver, log, { now });
  const b = day(s).find((x) => x.id === workId)!;
  const next = structuredClone(p);
  const more = [...log, ...skipEntries(p, workId, D, [b])];
  skipBlock(next, s, log, workId, D, [b], D);
  return { s: await schedule(next, solver, more, { now }), b, p: next, log: more };
}

describe("skip: not now, later, something else", () => {
  it("the task leaves the time its block had, other work takes it, and none of its hours are lost", async () => {
    const r = await skip(plan([w("a", 2, { deadline: "2026-12-08" }), w("b", 6)]), "a");
    expect(day(r.s).filter((x) => x.id === "a" && x.start < r.b.end && x.end > r.b.start)).toEqual([]);
    expect(day(r.s).some((x) => x.id === "b" && x.start < r.b.end)).toBe(true);
    const a = r.s.buckets.findIndex((x) => x.id === "a");
    expect(r.s.alloc[a].reduce((t, h) => t + h, 0)).toBeCloseTo(2);
    // Today says it was skipped and when it comes; the day isn't "behind"
    const o = dayOverview(r.p, r.s, r.log, D, now.minute, D);
    expect(o.skipped).toMatchObject([{ workId: "a", start: r.b.start, end: r.b.end }]);
    expect(o.skipped[0].next).not.toBeNull();
    expect(o.behind).toBeNull();
  });

  it("a block you fixed there is let go; one in a time range leaves the range", async () => {
    const p = plan([w("a", 2), w("b", 6)]);
    p.locks = [{ workId: "a", date: D, hours: 1, start: "10:00" }];
    const fixed = structuredClone(p);
    skipBlock(fixed, null, [], "a", D, [{ start: 600, end: 660 }], D);
    expect(fixed.locks).toEqual([]);
    expect(fixed.replanFrom).toBe(D);

    const s = await schedule(plan([w("a", 2), w("b", 6)]), solver, [], { now });
    const ranged = plan([w("a", 2), w("b", 6)]);
    applySlot(ranged, { id: "r", date: D, start: "10:00", end: "12:00", kind: "split", tasks: [{ workId: "a" }, { workId: "b" }] }, s, []);
    const at = toMinutes(ranged.locks.find((l) => l.workId === "a")!.start!);
    skipBlock(ranged, s, [], "a", D, [{ start: at, end: at + 60 }], D);
    expect(ranged.slots![0].skip).toMatchObject([{ workId: "a" }]);
    expect(ranged.locks.some((l) => l.workId === "a")).toBe(false);
  });

  it("a task at a set time can't go later: it is only logged as skipped", () => {
    const p = plan([w("m", 1, { setTime: { date: D, start: "10:00" } })]);
    const b = [{ start: 600, end: 660 }];
    expect(skipEntries(p, "m", D, b)).toMatchObject([{ outcome: "skipped", hours: 0 }]);
    expect(skipEntries(p, "m", D, b)[0]).not.toHaveProperty("until");
    expect(skipChanges(p, "m", D, b, D)).toBe(false);
  });

  it("the next day it isn't asked about again", () => {
    const p = plan([w("a", 2)]);
    const accept = entry({ kind: "accept", from: D, alloc: [{ workId: "a", date: D, hours: 2, start: "09:00" }] });
    expect(missedFromAccepted(p, null, [accept], "2026-12-08")).toHaveLength(1);
    expect(missedFromAccepted(p, null, [accept, ...skipEntries(p, "a", D, [{ start: 540, end: 660 }])], "2026-12-08")).toEqual([]);
  });
});
