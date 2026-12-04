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
