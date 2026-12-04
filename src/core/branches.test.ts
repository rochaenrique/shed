import { describe, expect, it } from "vitest";
import { branchLog, comparePlans, describeDiff, lineStats } from "./branches";
import { emptyPlan } from "./examples";
import { mergePlanFiles, OTHER_BRANCH } from "./handoff";
import * as H from "./history";
import { entry, viewLog, type LogEntry } from "./log";
import { exportPlanJSON, importPlanJSON } from "./plan-file";
import type { PlanInput, Work } from "./schema";

const START = "2026-12-07";
const p = (name: string, work: Work[] = []): PlanInput => ({ ...emptyPlan(START), name, work });
const task = (id: string, hours: number): Work => ({ ...emptyPlan(START).work[0], id, name: id, color: "#888", demand: { kind: "fixed", hours } }) as Work;
const accept = (branch: string | undefined, at: number): LogEntry => entry({ kind: "accept", from: START, alloc: [{ workId: "x", date: START, hours: at }], at, ...(branch && { branch }) });
const acceptedHours = (t: H.VersionTree, log: LogEntry[]) => viewLog(branchLog(t, log)).accepted?.alloc[0].hours ?? null;

describe("never editing off a branch", () => {
  it("an edit with no branch checked out starts one, made from main", () => {
    let t = H.createTree(p("a"), 0);
    t = H.commit(t, p("b"), { now: 10_000 });
    const b = t.head;
    t = H.checkout(t, H.headNode(t).parentId!); // an older version: on no branch
    expect(t.currentBranch).toBeNull();
    t = H.commit(t, p("c"), { now: 20_000 });
    expect(t.currentBranch).toBe(H.UNTITLED);
    expect(t.branches[H.UNTITLED]).toBe(t.head);
    expect(H.branchInfo(t, H.UNTITLED).from).toBe("main");
    expect(t.branches.main).toBe(b); // main kept its own line
  });

  it("undo and redo keep the checked-out branch", () => {
    let t = H.createTree(p("a"), 0);
    t = H.commit(t, p("b"), { now: 10_000 });
    t = H.undo(t);
    expect(t.currentBranch).toBe("main");
    t = H.commit(t, p("c"), { now: 20_000 });
    expect(t.currentBranch).toBe("main");
    expect(H.headNode(t).inputs.name).toBe("c");
  });

  it("an import stays on a branch: the checked-out one moves to the kept version", () => {
    const base = H.createTree(p("a"), 0);
    const copy = () => importPlanJSON(exportPlanJSON({ tree: base, log: [] })).tree;
    const laptop = H.commit(base, p("laptop"), { now: 10_000 });
    const phone = H.commit(copy(), p("phone"), { now: 20_000 });
    const r = mergePlanFiles({ tree: laptop, log: [] }, { tree: phone, log: [] }).file.tree;
    expect(r.currentBranch).toBe("main");
    expect(r.branches.main).toBe(r.head);
    expect(H.headNode(r).inputs.name).toBe("phone");
    // a second conflict doesn't overwrite the first "other device"
    const phone2 = H.commit(phone, p("phone 2"), { now: 30_000 });
    const laptop2 = H.commit(r, p("laptop 2"), { now: 40_000 });
    const r2 = mergePlanFiles({ tree: laptop2, log: [] }, { tree: phone2, log: [] }).file.tree;
    expect(r2.nodes[r2.branches[OTHER_BRANCH]].inputs.name).toBe("laptop");
    expect(r2.nodes[r2.branches[`${OTHER_BRANCH} 2`]].inputs.name).toBe("phone 2");
    expect(r2.currentBranch).toBe("main");
  });

  it("only going further on the other device fast-forwards the branch", () => {
    const base = H.createTree(p("a"), 0);
    const phone = H.commit(importPlanJSON(exportPlanJSON({ tree: base, log: [] })).tree, p("phone"), { now: 10_000 });
    const r = mergePlanFiles({ tree: base, log: [] }, { tree: phone, log: [] }).file.tree;
    expect(r.currentBranch).toBe("main");
    expect(r.branches.main).toBe(phone.head);
  });
});

describe("managing branches", () => {
  const made = () => {
    let t = H.createTree(p("a"), 0);
    t = H.createBranch(t, "alt", t.head, 5_000);
    t = H.commit(t, p("alt edit"), { now: 10_000 });
    t = H.checkout(t, "main");
    return t;
  };

  it("rename keeps the id, the tip and the checked-out state", () => {
    let t = H.checkout(made(), "alt");
    const id = H.branchInfo(t, "alt").id;
    t = H.renameBranch(t, "alt", "lighter week");
    expect(t.currentBranch).toBe("lighter week");
    expect(H.branchInfo(t, "lighter week").id).toBe(id);
    expect(t.branches.alt).toBeUndefined();
    expect(() => H.renameBranch(t, "lighter week", "main")).toThrow(/exists/);
  });

  it("delete removes only the name; restore puts it back", () => {
    let t = made();
    const tip = t.branches.alt;
    const info = H.branchInfo(t, "alt");
    t = H.deleteBranch(t, "alt");
    expect(t.branches.alt).toBeUndefined();
    expect(t.nodes[tip]).toBeDefined();
    t = H.restoreBranch(t, "alt", tip, info);
    expect(t.branches.alt).toBe(tip);
    expect(t.currentBranch).toBe("main");
  });

  it("make main swaps the names; each line keeps its id", () => {
    let t = made();
    const mainId = H.branchInfo(t, "main").id;
    const altId = H.branchInfo(t, "alt").id;
    const altTip = t.branches.alt;
    t = H.makeMain(t, "alt");
    expect(t.branches.main).toBe(altTip);
    expect(H.branchInfo(t, "main").id).toBe(altId);
    expect(H.branchInfo(t, "alt").id).toBe(mainId);
    expect(t.currentBranch).toBe("alt"); // still on the same line, now named alt
  });

  it("move main here: a plan on no branch gets main back", () => {
    let t = H.createTree(p("a"), 0);
    t = H.commit(t, p("b"), { now: 10_000 });
    const tip = t.head;
    // a plan saved off any branch (as older versions could leave it)
    t = { ...t, branches: { main: H.headNode(t).parentId! }, currentBranch: null };
    t = H.moveBranch(t, "main");
    expect(t.branches.main).toBe(tip);
    expect(t.currentBranch).toBe("main");
  });

  it("switching after each change lands on the branch's tip", () => {
    let t = made();
    t = H.renameBranch(t, "alt", "b");
    t = H.checkout(t, "b");
    expect(H.headNode(t).inputs.name).toBe("alt edit");
    t = H.makeMain(t, "b");
    t = H.checkout(t, "b");
    expect(H.headNode(t).inputs.name).toBe("a");
  });

  it("line stats: versions on each side since they split", () => {
    let t = made();
    t = H.commit(t, p("main 1"), { now: 20_000 });
    t = H.commit(t, p("main 2"), { now: 30_000 });
    expect(lineStats(t, "alt")).toMatchObject({ ahead: 1, behind: 2, editedAt: 10_000 });
    expect(lineStats(t, "main")).toMatchObject({ ahead: 0, behind: 0 });
  });

  it("older saved branches without ids still work", () => {
    const t = { ...made(), branchInfo: undefined };
    expect(H.branchInfo(t, "main").id).toBe("main");
    expect(H.branchInfo(t, "alt")).toMatchObject({ id: "alt", from: "main" });
    // ids survive an export and import
    const tree = made();
    const back = importPlanJSON(exportPlanJSON({ tree, log: [] })).tree;
    expect(H.branchInfo(back, "alt")).toEqual(H.branchInfo(tree, "alt"));
  });
});

describe("accepted plans per branch", () => {
  it("a branch sees its own accepts, not another's", () => {
    let t = H.createTree(p("a"), 0);
    t = H.createBranch(t, "alt", t.head, 5_000);
    const alt = H.branchInfo(t, "alt").id;
    const log = [accept("main", 1_000), accept(alt, 6_000), accept("main", 7_000)];
    expect(acceptedHours(t, log)).toBe(6_000);
    expect(acceptedHours(H.checkout(t, "main"), log)).toBe(7_000);
  });

  it("a new branch starts from what its source had accepted when it was made", () => {
    let t = H.createTree(p("a"), 0);
    t = H.createBranch(t, "alt", t.head, 5_000);
    const log = [accept("main", 1_000), accept("main", 7_000)];
    expect(acceptedHours(t, log)).toBe(1_000); // not main's later one
    expect(acceptedHours(H.checkout(t, "main"), log)).toBe(7_000);
  });

  it("accepts from before branches had their own belong to main; they follow main's line through a rename", () => {
    let t = H.createTree(p("a"), 0);
    t = H.renameBranch(t, "main", "old");
    expect(acceptedHours(t, [accept(undefined, 3_000)])).toBe(3_000);
  });

  it("removing a branch's own accept falls back to its starting one", () => {
    let t = H.createTree(p("a"), 0);
    t = H.createBranch(t, "alt", t.head, 5_000);
    const own = accept(H.branchInfo(t, "alt").id, 6_000);
    const log = [accept("main", 1_000), own, entry({ kind: "remove", target: own.id, at: 8_000 })];
    expect(acceptedHours(t, log)).toBe(1_000);
  });

  it("the rest of the log is shared", () => {
    let t = H.createTree(p("a"), 0);
    t = H.createBranch(t, "alt");
    const log = [entry({ kind: "tick", ref: "r", date: START })];
    expect(branchLog(t, log)).toEqual(log);
  });
});

describe("comparing two plans", () => {
  it("counts tasks added, removed and changed, and the hours", () => {
    const a = p("a", [task("keep", 2), task("gone", 1), task("edit", 1)]);
    const b = p("b", [task("keep", 2), { ...task("edit", 3) }, task("new", 2)]);
    const d = comparePlans(a, b);
    expect(d).toMatchObject({ added: ["new"], removed: ["gone"], changed: ["edit"], events: 0, hours: 3, other: false });
    expect(describeDiff(d)).toBe("1 task added, 1 removed, 1 changed, +3h of tasks");
    expect(describeDiff(comparePlans(a, { ...a, name: "renamed" }))).toBe("the same plan");
  });
});

describe("v2: comparing, taking a task, history", () => {
  it("compares two solved plans: weeks, tasks, what moved", async () => {
    const { comparePlansSolved } = await import("./branches");
    const { schedule } = await import("./schedule");
    const { createNodeSolver } = await import("./solver-node");
    const mine = p("mine", [task("a", 4), task("b", 2)]);
    const theirs = p("theirs", [task("a", 6), task("c", 1)]);
    const sm = await schedule(mine, createNodeSolver(), []);
    const st = await schedule(theirs, createNodeSolver(), []);
    const c = comparePlansSolved(sm, st, START);
    const total = (k: "mine" | "theirs") => c.weeks.reduce((s, w) => s + w[k], 0);
    expect(total("mine")).toBeCloseTo(6);
    expect(total("theirs")).toBeCloseTo(7);
    expect(c.tasks.find((x) => x.id === "a")).toMatchObject({ mine: 4, theirs: 6 });
    expect(c.tasks.find((x) => x.id === "b")).toMatchObject({ mine: 2, theirs: null });
    expect(c.tasks.find((x) => x.id === "c")).toMatchObject({ mine: null, theirs: 1 });
  });

  it("lists tasks with other settings there, and takes one", async () => {
    const { taskDiffs, takeTask } = await import("./branches");
    const mine = p("mine", [task("a", 4), task("b", 2)]);
    const theirs = p("theirs", [task("a", 6), { ...task("b", 2), after: ["zz"] }, task("c", 1)]);
    theirs.locks = [{ workId: "a", date: START, hours: 1, start: "09:00" }];
    expect(taskDiffs(mine, theirs)).toEqual([
      { id: "a", name: "a", kind: "changed", fields: ["length", "fixed blocks"] },
      { id: "b", name: "b", kind: "changed", fields: ["waits for"] },
      { id: "c", name: "c", kind: "added", fields: [] },
    ]);
    const d = structuredClone(mine);
    takeTask(d, theirs, "a");
    takeTask(d, theirs, "b");
    takeTask(d, theirs, "c");
    expect(d.work.find((w) => w.id === "a")!.demand).toEqual({ kind: "fixed", hours: 6 });
    expect(d.locks).toEqual(theirs.locks);
    expect(d.work.find((w) => w.id === "b")!.after).toBeUndefined(); // "zz" isn't in this plan
    expect(d.work.map((w) => w.id)).toEqual(["a", "b", "c"]);
  });

  it("history: the line's versions with what changed, forks and lines no branch has", async () => {
    const { lineHistory, unnamedLines } = await import("./branches");
    let t = H.createTree(p("a"), 0);
    t = H.commit(t, p("a", [task("x", 1)]), { now: 10_000 });
    t = H.commit(t, p("a", [task("x", 1), task("y", 2)]), { now: 20_000 });
    t = H.undo(t);
    t = H.commit(t, p("a", [task("x", 3)]), { now: 30_000 }); // the "y" version is now off any branch
    const h = lineHistory(t);
    expect(h.map((v) => v.change)).toEqual(["1 changed, +2h of tasks", "1 task added, +1h of tasks", "Start"]);
    expect(h[0].tips).toEqual(["main"]);
    expect(h[1].forks).toBe(1);
    const lost = unnamedLines(t);
    expect(lost).toHaveLength(1);
    expect(t.nodes[lost[0].tip].inputs.work.map((w) => w.id)).toEqual(["x", "y"]);
    expect(lost[0].versions).toBe(1);
  });
});
