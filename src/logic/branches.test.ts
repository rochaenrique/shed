import { describe, expect, it } from "vitest";
import { commit, createTree, headNode } from "@/core/history";
import type { Schedule } from "@/core/schedule";
import { dayPlan } from "@/test/day-plan";
import { agoText, asDeleted, branchAt, branchFrom, branchHere, branchNames, branchRows, bringBack, comparisonRequest, copyName, deleteBranch, linesWithoutBranch, mainStats, movedDays, movedName, switchTo, takeWaiting, versionsBehind, waitingBranches, weekDiffers } from "./branches";

const named = (name: string) => ({ ...dayPlan(), name });
/** main, and "lighter" one version further, where you are. */
const two = () => {
  const main = createTree(dayPlan(), 1000);
  const p = dayPlan();
  p.work.push({ id: "x", name: "Extra", color: "#fff", demand: { kind: "fixed", hours: 2 } });
  return commit(branchHere(main, "lighter"), p, { now: 2000 });
};

describe("branches", () => {
  it("main first; each against where you are", () => {
    const t = two();
    const names = branchNames({ b: "", main: "", a: "" });
    expect(names).toEqual(["main", "b", "a"]);
    const rows = branchRows(t, branchNames(t.branches), headNode(t).inputs);
    expect(rows.map((r) => [r.name, r.stats.ahead, r.stats.behind, r.diff?.removed])).toEqual([["main", 0, 1, ["Extra"]], ["lighter", 0, 0, undefined]]);
    expect(mainStats(t)?.behind).toBe(1);
  });

  it("from the one you're on you switch to the new one; a copy of another leaves you where you are", () => {
    const t = two();
    expect(branchFrom(t, "n", "lighter").currentBranch).toBe("n");
    const copy = branchFrom(t, copyName(t, "main"), "main");
    expect([copy.currentBranch, copy.branches["main copy"]]).toEqual(["lighter", t.branches.main]);
    expect(copyName(copy, "main")).toBe("main copy 2");
    // from a version in the history
    expect(branchAt(t, "old", t.branches.main, "lighter", true)).toMatchObject({ currentBranch: "old", head: t.branches.main });
    expect(branchAt(t, "old", t.branches.main, "lighter", false).currentBranch).toBe("lighter");
  });

  it("a deleted one comes back where it was", () => {
    const t = switchTo(two(), "main");
    const was = asDeleted(t, "lighter");
    const back = bringBack(deleteBranch(t, "lighter"), was);
    expect(back.branches).toEqual(t.branches);
    expect(back.branchInfo?.lighter).toEqual(t.branchInfo?.lighter);
    expect(linesWithoutBranch(deleteBranch(t, "lighter")).map((l) => l.tip)).toEqual([t.branches.lighter]);
  });

  it("the versions behind, newest first", () => {
    expect(versionsBehind(two(), 40).map((v) => [v.change, v.tips])).toEqual([["1 task added, +2h of tasks", ["lighter"]], ["Start", ["main"]]]);
  });

  it("what waits from another device: taken when it only went further", () => {
    const main = createTree(named("a"), 1000);
    const theirs = commit({ ...main, currentBranch: null }, named("b"), { now: 2000 });
    const t = { ...main, nodes: theirs.nodes, branches: { ...main.branches, "main · Phone": theirs.head, "notes · mine": main.head }, branchInfo: { ...main.branchInfo, "main · Phone": { id: "main@phone", createdAt: 2000 } } };
    expect(waitingBranches(t)).toEqual([{ name: "main · Phone", of: "main", device: "Phone", ahead: true }]);
    const taken = takeWaiting(t, "main · Phone");
    expect([taken.head, Object.keys(taken.branches)]).toEqual([theirs.head, ["main", "notes · mine"]]);
    const mine = commit(t, named("c"), { now: 3000 });
    expect(waitingBranches(mine)[0].ahead).toBe(false);
    expect(takeWaiting(mine, "main · Phone")).toBe(mine);
  });
});

describe("side by side", () => {
  it("asks for the other plan as of now, far days by week when it is long", () => {
    const p = dayPlan();
    const at = new Date(2026, 11, 8, 10, 0);
    const r = comparisonRequest(p, [], "2026-12-08", at);
    expect(r.now?.date).toBe("2026-12-08");
    expect(r).not.toHaveProperty("coarse");
    expect(comparisonRequest({ ...p, horizon: { ...p.horizon, end: "2027-12-01" } }, [], "2026-12-08", at).coarse).toBeDefined();
  });

  it("says what differs", () => {
    expect([weekDiffers({ mine: 2, theirs: 4 }), weekDiffers({ mine: 4, theirs: 3.5 }), weekDiffers({ mine: 4, theirs: 4.2 })]).toEqual(["+2h", "−30m", null]);
    const c = { workId: "x", name: "Extra", less: [{ date: "2026-12-08", hours: 1 }], more: [{ date: "2026-12-10", hours: 1.5 }] };
    expect(movedDays(c)).toBe("−1h Dec 8, +1h30 Dec 10");
    expect(movedName(null, c)).toBe("Extra");
    expect(movedName({ buckets: [{ id: "x", label: "Trip › Extra" }] } as unknown as Schedule, c)).toBe("Trip › Extra");
  });

  it("how long ago", () => {
    const now = Date.now();
    expect([agoText(now), agoText(now - 5 * 60_000), agoText(now - 3 * 3_600_000)]).toEqual(["just now", "5 min ago", "3 h ago"]);
    const old = new Date(2026, 0, 2, 14, 5).getTime();
    expect(agoText(old).length).toBeLessThan(agoText(old, true).length);
  });
});
