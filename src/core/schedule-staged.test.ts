import { describe, expect, it, vi } from "vitest";
import { emptyPlan, overloadExample, studentExample } from "./examples";
import { movedHours, PlanMemo, refineMargin, refineWins, schedule, scheduleStaged, startPlan } from "./schedule";
import { PlanInputSchema } from "./schema";
import { createNodeSolver } from "./solver-node";
import type { LPSolver } from "./solver";

/** Plan now, refine in the background (schedule.ts scheduleStaged; planning/speed/README.md §6). */
const solver = createNodeSolver();
const NOW = { date: "2026-12-07", minute: 9 * 60 };
const counting = (): LPSolver & { calls: number } => {
  const s = { name: "count", calls: 0, solve: (lp: string, o?: object) => (s.calls++, solver.solve(lp, o)) };
  return s;
};

describe("refineWins: when the solver's plan replaces the one on screen", () => {
  it("less unpaid work always wins; more never does", () => {
    expect(refineWins({ unpaid: 2000, objective: 2100 }, { unpaid: 1000, objective: 9999 }, 8)).toBe(true);
    expect(refineWins({ unpaid: 1000, objective: 1100 }, { unpaid: 2000, objective: 2010 }, 8)).toBe(false);
  });
  it("the same unpaid work: only a clear gain, over twice the stop gap and the price of the hours it moves", () => {
    expect(refineMargin(45)).toBe(90);
    expect(refineWins({ unpaid: 0, objective: 500 }, { unpaid: 0, objective: 420 }, 45)).toBe(false);
    expect(refineWins({ unpaid: 0, objective: 500 }, { unpaid: 0, objective: 400 }, 45)).toBe(true);
    // 20 hours moved: 160 units (2 a quarter hour, as moving an accepted plan costs)
    expect(refineMargin(8, 20)).toBe(160);
    expect(refineWins({ unpaid: 0, objective: 500 }, { unpaid: 0, objective: 400 }, 8, 20)).toBe(false);
    expect(refineWins({ unpaid: 0, objective: 500 }, { unpaid: 0, objective: 300 }, 8, 20)).toBe(true);
  });
});

describe("scheduleStaged", () => {
  it("plans at once a task that repeats every few days in a plan with far days by week (it crashed, and nothing was planned)", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const input = PlanInputSchema.parse({ ...emptyPlan("2026-12-07"), horizon: { start: "2026-12-07", end: "2027-05-06" }, work: [{ id: "h", name: "Habit", color: "#4488cc", demand: { kind: "fixed", hours: 0.5 }, repeat: { every: 4 } }] });
    const st = await scheduleStaged(input, solver, [], { now: { date: "2026-12-09", minute: 600 }, coarse: { near: "deadline" } });
    expect(st.instant).toBe(true);
    expect(st.first.status).toBe("ok");
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  }, 60_000);

  it("shows the heuristic's plan first, with no solver call, then refines", async () => {
    const s = counting();
    const st = await scheduleStaged(studentExample(NOW.date), s, [], { now: NOW });
    expect(st.instant).toBe(true);
    expect(st.first.solverStatus).toBe("Instant");
    expect(st.first.status).toBe("ok");
    expect(s.calls).toBe(0);
    const r = await st.refine();
    expect(s.calls).toBeGreaterThan(0);
    expect(r.detail.solver?.status).toBe("Optimal");
    // the swap follows the rule, and a swapped plan is the solver's
    expect(r.detail.swapped).toBe(refineWins(r.detail.heuristic, r.detail.solver!, 8, r.detail.moved));
    if (r.sched) expect(r.sched.solverStatus).toBe("Optimal");
  }, 60_000);

  it("the instant plan leaves no more work short than the solver's on these examples", async () => {
    for (const make of [studentExample, overloadExample]) {
      const input = make(NOW.date);
      const st = await scheduleStaged(input, solver, [], { now: NOW });
      const full = await schedule(input, solver, [], { now: NOW });
      const short = (x: typeof full) => x.buckets.reduce((a, b) => a + b.shortfall, 0);
      expect(short(st.first)).toBeCloseTo(short(full), 5);
    }
  }, 60_000);

  it("starts from the plan on screen: after an edit it moves no more hours than a fresh solve does", async () => {
    const input = PlanInputSchema.parse(studentExample(NOW.date));
    // two hours more on one task (planning/speed/README.md §5's first edit)
    const edited = { ...input, work: input.work.map((w, i) => (i === 0 && w.demand?.kind === "fixed" ? { ...w, demand: { ...w.demand, hours: w.demand.hours + 2 } } : w)) };
    const before = (await scheduleStaged(input, solver, [], { now: NOW })).first;
    const after = (await scheduleStaged(edited, solver, [], { now: NOW, start: startPlan(before) })).first;
    const mipBefore = await schedule(input, solver, [], { now: NOW });
    const mipAfter = await schedule(edited, solver, [], { now: NOW });
    expect(movedHours(before, after)).toBeLessThanOrEqual(movedHours(mipBefore, mipAfter));
  }, 60_000);

  it("a model decided before comes back at once, as decided (a rename): no heuristic, no solver", async () => {
    const memo = new PlanMemo();
    const input = PlanInputSchema.parse(studentExample(NOW.date));
    const st = await scheduleStaged(input, solver, [], { now: NOW, memo });
    const r = await st.refine();
    const shown = r.sched ?? st.first;
    const s = counting();
    const renamed = { ...input, work: input.work.map((w, i) => (i === 0 ? { ...w, name: "Renamed" } : w)) };
    const again = await scheduleStaged(renamed, s, [], { now: NOW, memo });
    expect(again.instant).toBe(false);
    expect(s.calls).toBe(0);
    expect(again.first.alloc).toEqual(shown.alloc);
  }, 60_000);
});
