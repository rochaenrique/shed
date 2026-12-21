import { describe, expect, it } from "vitest";
import { collapsedOf, MAX_PLANS, parseTreeStates, showDoneOf, withPlanState } from "./tree-state";

describe("the tree as left, per plan", () => {
  it("starts open and with done hidden", () => {
    expect(collapsedOf({}, "p")).toEqual([]);
    expect(showDoneOf({}, "p")).toBe(false);
  });

  it("keeps each plan's folded groups apart", () => {
    let s = withPlanState({}, "a", { collapsed: ["x", "y"] });
    s = withPlanState(s, "b", { collapsed: ["z"] });
    expect(collapsedOf(s, "a")).toEqual(["x", "y"]);
    expect(collapsedOf(s, "b")).toEqual(["z"]);
  });

  it("changing one thing keeps the other", () => {
    let s = withPlanState({}, "a", { collapsed: ["x"] });
    s = withPlanState(s, "a", { showDone: true });
    expect(s.a).toEqual({ collapsed: ["x"], showDone: true });
    s = withPlanState(s, "a", { collapsed: [] });
    expect(s.a).toEqual({ collapsed: [], showDone: true });
  });

  it("forgets a plan left at the defaults, and gives back the same object when nothing changes", () => {
    const s = withPlanState({}, "a", { collapsed: ["x"] });
    expect(withPlanState(s, "a", { collapsed: ["x"] })).toBe(s);
    expect(withPlanState(s, "a", { collapsed: [] })).toEqual({});
    expect(withPlanState({}, "a", { collapsed: [] })).toEqual({});
  });

  it("remembers a limited number of plans, the longest unused going first", () => {
    let s = {};
    for (let i = 0; i < MAX_PLANS + 5; i++) s = withPlanState(s, `p${i}`, { collapsed: ["x"] });
    expect(Object.keys(s)).toHaveLength(MAX_PLANS);
    expect(s).not.toHaveProperty("p0");
    expect(s).toHaveProperty(`p${MAX_PLANS + 4}`);
  });

  it("reads what was saved and drops what isn't right", () => {
    expect(parseTreeStates(null)).toEqual({});
    expect(parseTreeStates([1])).toEqual({});
    expect(parseTreeStates({ a: { collapsed: ["x", 3], showDone: true }, b: "no", c: { collapsed: [] } })).toEqual({ a: { collapsed: ["x"], showDone: true } });
  });
});
