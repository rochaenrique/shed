import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { mergePlanFiles, OTHER_BRANCH } from "./handoff";
import { commit, createTree, headNode } from "./history";
import { entry, viewLog } from "./log";
import { exportPlanJSON, importPlanJSON } from "./plan-file";

const START = "2026-12-07";
const tick = (ref: string, at: number) => entry({ kind: "tick", ref, date: START, at });

describe("file handoff", () => {
  const base = createTree(emptyPlan(START), 0);
  // the "phone" got a copy of the tree through a file
  const copy = () => importPlanJSON(exportPlanJSON({ tree: base, log: [] })).tree;

  it("takes the other device's plan when only it changed, and unions the logs", () => {
    const phone = commit(copy(), { ...emptyPlan(START), name: "from phone" }, { now: 10_000 });
    const r = mergePlanFiles({ tree: base, log: [tick("a", 1)] }, { tree: phone, log: [tick("b", 2)] });
    expect(headNode(r.file.tree).inputs.name).toBe("from phone");
    expect(r.conflict).toBe(false);
    expect(viewLog(r.file.log).ticks.size).toBe(2);
  });

  it("keeps this device's plan when only it changed", () => {
    const laptop = commit(base, { ...emptyPlan(START), name: "from laptop" }, { now: 10_000 });
    const r = mergePlanFiles({ tree: laptop, log: [] }, { tree: copy(), log: [] });
    expect(headNode(r.file.tree).inputs.name).toBe("from laptop");
  });

  it("on a conflict keeps the newer and the other as a branch; importing twice changes nothing", () => {
    const laptop = commit(base, { ...emptyPlan(START), name: "laptop" }, { now: 10_000 });
    const phone = commit(copy(), { ...emptyPlan(START), name: "phone" }, { now: 20_000 });
    const remote = { tree: phone, log: [tick("x", 5)] };
    const r = mergePlanFiles({ tree: laptop, log: [] }, remote);
    expect(r.conflict).toBe(true);
    expect(headNode(r.file.tree).inputs.name).toBe("phone");
    expect(r.file.tree.nodes[r.file.tree.branches[OTHER_BRANCH]].inputs.name).toBe("laptop");
    const again = mergePlanFiles(r.file, remote);
    expect(again.file.log).toEqual(r.file.log);
    expect(again.file.tree.head).toBe(r.file.tree.head);
    expect(again.conflict).toBe(false);
  });

  it("refuses a different plan", () => {
    expect(() => mergePlanFiles({ tree: base, log: [] }, { tree: createTree(emptyPlan(START), 0), log: [] })).toThrow(/different plan/);
  });
});
