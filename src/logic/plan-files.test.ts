import { afterEach, describe, expect, it, vi } from "vitest";
import { editLive } from "@/core/archive";
import { commit, createTree } from "@/core/history";
import { dayFile, dayPlan } from "@/test/day-plan";
import { clearedPlan, exampleInPlace, exportName, openPlanText, planAsRead, versionNumber, wholePlanText } from "./plan-files";
import * as questions from "./questions";

afterEach(() => vi.restoreAllMocks());

describe("plan files", () => {
  it("the same plan merges, and says so", () => {
    const tell = vi.spyOn(questions, "tellIt").mockResolvedValue(undefined);
    const mine = dayFile();
    const theirs = { ...mine, tree: commit(mine.tree, { ...dayPlan(), name: "Further" }) };
    const replace = vi.fn();
    openPlanText(wholePlanText(theirs), mine, replace);
    expect(replace.mock.calls[0][0].head).toBe(theirs.tree.head);
    expect(tell.mock.calls[0][0]).toBe("Plan merged");
  });

  it("another plan replaces this one only when that is what they want", async () => {
    const ask = vi.spyOn(questions, "confirmIt").mockResolvedValue(false);
    const other = wholePlanText({ tree: createTree(dayPlan()), log: [] });
    const replace = vi.fn();
    openPlanText(other, dayFile(), replace);
    await Promise.resolve();
    expect(replace).not.toHaveBeenCalled();
    ask.mockResolvedValue(true);
    openPlanText(other, dayFile(), replace);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
  });

  it("a file that isn't a plan is told, and changes nothing", () => {
    const tell = vi.spyOn(questions, "tellIt").mockResolvedValue(undefined);
    const replace = vi.fn();
    openPlanText("{}", dayFile(), replace);
    expect(tell.mock.calls[0][0]).toBe("Can't open this file");
    expect(replace).not.toHaveBeenCalled();
  });

  it("an example and an empty plan take the place of all of it, archived work included", () => {
    const d = dayPlan();
    const gone = new Set([d.work[0].id]);
    expect(editLive(gone, clearedPlan("2026-12-07"))(d)?.work).toEqual([]);
    expect(editLive(gone, exampleInPlace("student", "2026-12-07") ?? clearedPlan("2026-12-07"))(d)?.work.some((w) => w.id === d.work[0].id)).toBe(false);
    expect(exampleInPlace("no such example", "2026-12-07")).toBeNull();
  });

  it("a file's name says its version, and its branch when it isn't main", () => {
    const one = createTree(dayPlan(), 1000);
    const two = commit(one, dayPlan(), { now: 2000 });
    expect([versionNumber(one), versionNumber(two)]).toEqual([1, 2]);
    expect(exportName("A/B: plan", two, ".shed")).toBe("A-B- plan v2.shed");
    expect(exportName("", { ...two, currentBranch: "lighter" })).toBe("plan (lighter) v2.shed.json");
  });

  it("a rolling end is computed from today, once", () => {
    const p = { ...dayPlan(), horizon: { ...dayPlan().horizon, rolling: true as const } };
    const read = planAsRead(p, "2026-12-08");
    expect(read.horizon.end).toBe("2028-12-08");
    expect(planAsRead(p, "2026-12-08")).toBe(read);
  });
});
