import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { emptyPlan } from "./examples";
import { buildModel, sessionCaps } from "./model";
import { schedule, solveInput } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const START = "2026-12-07"; // a Monday
const solver = createNodeSolver();
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours }, ...extra }) as Work;
const plan = (...work: Work[]): PlanInput => ({ ...emptyPlan(START), work });
const hours = (s: Awaited<ReturnType<typeof schedule>>, id: string) => s.alloc[s.buckets.findIndex((b) => b.id === id)];

describe("a prerequisite with pinned hours still to come", () => {
  // "a" is all pinned on Friday; "b" (essential) is due Wednesday and waits for it
  const late = () => {
    const p = plan(task("a", 2), task("b", 1, { after: ["a"], deadline: "2026-12-09", essential: true }));
    p.locks = [{ workId: "a", date: "2026-12-11", hours: 2 }];
    return p;
  };

  it("isn't given extra time early so that what waits for it fits before its deadline", async () => {
    const s = await schedule(late(), solver);
    const a = hours(s, "a");
    expect(a.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(a.reduce((x, h) => x + h, 0)).toBe(2);
    expect(hours(s, "b").reduce((x, h) => x + h, 0)).toBe(0);
  });

  it("leaves what waits for it short, and says why", async () => {
    const s = await schedule(late(), solver);
    expect(s.buckets.find((b) => b.id === "b")!.shortfall).toBe(1);
    expect(s.issues.some((i) => i.severity === "error" && i.message.includes("waits on a"))).toBe(true);
  });

  it("is done only once the pinned hour has happened, with the rest of it planned before", async () => {
    const p = plan(task("a", 4), task("b", 2, { after: ["a"] }));
    p.locks = [{ workId: "a", date: "2026-12-11", hours: 1 }];
    const s = await schedule(p, solver);
    expect(hours(s, "a").reduce((x, h) => x + h, 0)).toBe(4);
    const b = s.buckets.find((x) => x.id === "b")!;
    expect(b.shortfall).toBe(0);
    expect(b.startDay).toBeGreaterThanOrEqual(4);
    expect(s.buckets.find((x) => x.id === "a")!.doneDay).toBe(4);
  });

  it("waits for the last pin even where the pins are more than the estimate", async () => {
    const p = plan(task("a", 1), task("b", 1, { after: ["a"] }));
    p.locks = [
      { workId: "a", date: "2026-12-08", hours: 1 },
      { workId: "a", date: "2026-12-11", hours: 1 },
    ];
    const s = await schedule(p, solver);
    expect(s.buckets.find((x) => x.id === "a")!.doneDay).toBe(4);
    expect(s.buckets.find((x) => x.id === "b")!.startDay).toBeGreaterThanOrEqual(4);
  });
});

describe("a session switch's big-M", () => {
  const big = (p: PlanInput, b: number) => [...buildModel(compile(solveInput(p, []))).lp.matchAll(new RegExp(`mx_${b}_\\d+: x_${b}_\\d+ - ([\\d.]+) `, "g"))].map((m) => Number(m[1]));

  it("is what the task still needs, not the whole day", () => {
    const p = plan(task("a", 1.5));
    expect(new Set(big(p, 0))).toEqual(new Set([6]));
    p.locks = [{ workId: "a", date: "2026-12-11", hours: 1 }];
    // half an hour left: never under the shortest session (45m)
    expect(new Set(big(p, 0))).toEqual(new Set([3]));
  });

  it("stays the day's room for work others wait for", () => {
    expect(Math.max(...big(plan(task("a", 1), task("b", 1, { after: ["a"] })), 0))).toBe(16);
  });

  it("still holds the review hours where pins elsewhere cover the estimate", async () => {
    const p = plan(task("a", 2, { deadline: "2026-12-11" }));
    p.modifiers.review = { enabled: true, days: 2, extra: 0.5 };
    p.locks = [{ workId: "a", date: "2026-12-07", hours: 3 }];
    expect(sessionCaps(compile(solveInput(p, [])))[0]).toBe(4);
    const s = await schedule(p, solver);
    expect(hours(s, "a")[3] + hours(s, "a")[4]).toBeGreaterThanOrEqual(1);
  });
});
