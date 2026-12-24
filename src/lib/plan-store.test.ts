import { describe, expect, it } from "vitest";
import { studentExample } from "@/core/examples";
import * as H from "@/core/history";
import { entry } from "@/core/log";
import { importPlanJSON } from "@/core/plan-file";
import { inDesktopApp, planFileName, planFileText, readPlanFile } from "./plan-store";

describe("plan files (desktop app)", () => {
  const tree = H.createTree(studentExample("2026-12-07"), 1);
  const log = [entry({ kind: "checkin", workId: tree.nodes[tree.head].inputs.work[0].id, date: "2026-12-07", hours: 1, block: "day", outcome: "done" })];

  it("round-trips a plan, and a saved file imports like an export", () => {
    const text = planFileText({ tree, log });
    expect(readPlanFile(text)).toEqual({ tree, log });
    expect(importPlanJSON(text).tree.planId).toBe(tree.planId);
    expect(readPlanFile(text)).not.toHaveProperty("exportedAt");
  });

  it("names files by plan id, and isn't the desktop app in tests", () => {
    expect(planFileName("abc")).toBe("abc.shed.json");
    expect(inDesktopApp()).toBe(false);
  });

  it("rejects what isn't a plan", () => {
    expect(() => readPlanFile("{}")).toThrow();
  });
});

describe("edits from outside the app (the MCP server)", () => {
  it("keeps both: the outside version and the app's own check-in", async () => {
    const { mergeOutside, OUTSIDE_BRANCH } = await import("@/logic/session");
    const base = { tree: H.createTree(studentExample("2026-12-07"), 1), log: [] };
    const inputs = H.headNode(base.tree).inputs;
    // outside: a new version (a task added)
    const outside = { tree: H.commit(base.tree, { ...inputs, work: [...inputs.work, { ...inputs.work[0], id: "new", name: "From Claude" }] }, { now: 2 }), log: [] };
    // the app meanwhile: a check-in only
    const app = { tree: base.tree, log: [entry({ kind: "checkin", workId: inputs.work[0].id, date: "2026-12-07", hours: 1, block: "day" })] };
    const m = mergeOutside(app, outside);
    expect(H.headNode(m.tree).inputs.work.some((w) => w.id === "new")).toBe(true);
    expect(m.log).toHaveLength(1);
    // both changed the plan: the app's newer edit stays current, the outside one is a branch
    const mine = { tree: H.commit(base.tree, { ...inputs, name: "Renamed here" }, { now: 3 }), log: [] };
    const both = mergeOutside(mine, outside);
    expect(H.headNode(both.tree).inputs.name).toBe("Renamed here");
    expect(both.tree.branches[OUTSIDE_BRANCH]).toBe(outside.tree.head);
  });
});
