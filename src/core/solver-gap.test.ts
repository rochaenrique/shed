import { describe, expect, it } from "vitest";
import { absGap } from "./model";
import { DEFAULT_ABS_GAP, runHighs } from "./solver";

describe("the solver's stopping gap", () => {
  it("has no relative gap unless asked: it would scale with unavoidable shortfall", () => {
    let seen: Record<string, unknown> = {};
    const fake = { solve: (_lp: string, o?: Record<string, unknown>) => ((seen = o ?? {}), { Status: "Optimal", ObjectiveValue: 0, Columns: {} }) };
    runHighs(fake, "");
    expect(seen.mip_rel_gap).toBe(0);
    expect(seen.mip_abs_gap).toBe(DEFAULT_ABS_GAP);
    runHighs(fake, "", { mipRelGap: 0.03, mipAbsGap: 45 });
    expect(seen).toMatchObject({ mip_rel_gap: 0.03, mip_abs_gap: 45 });
  });

  it("grows with the plan and stays under the cheapest quarter hour it could leave unpaid", () => {
    const big = 2000; // free cells: an 8-week plan
    expect(absGap([1000, 50, 500], big)).toBe(45); // shrink floor 50 → 45
    expect(absGap([1000], big)).toBe(45); // capped
    expect(absGap([20], big)).toBe(18); // a low-priority task's shortfall
    expect(absGap([5], big)).toBe(DEFAULT_ABS_GAP); // never tighter than the default
    expect(absGap([], big)).toBe(45);
    expect(absGap([0, 100], big)).toBe(45); // priority 0 costs nothing to leave
    expect(absGap([1000], 28)).toBe(DEFAULT_ABS_GAP); // a week of a few tasks: as before
    expect(absGap([1000], 544)).toBeCloseTo(22.7, 1); // three weeks
  });
});
