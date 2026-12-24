import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { Work } from "@/core/schema";
import { fromDone, giveNoLength, lengthSays, lengthText, typedPercent, usualLength } from "./length";

const D = "2026-12-07";
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
const took = (workId: string, hours: number): LogEntry[] => [entry({ kind: "checkin", workId, date: D, hours, block: `s:${workId}`, free: true, outcome: "done" }), entry({ kind: "done", workId, date: D })];
const plan = (work: Work[]) => ({ ...emptyPlan(D), work });

describe("what tasks like it took, only offered", () => {
  const project = [w("p", 0), w("a", 2, { parent: "p" }), w("b", 1, { parent: "p" }), w("c", 4, { parent: "p" }), w("new", 2, { parent: "p" }), w("else", 2)];
  const log = [...took("a", 3), ...took("b", 1.5), ...took("c", 6)];
  it("against their lengths, for one with hours", () => {
    expect(usualLength(plan(project), log, project[4])).toEqual({ hours: 3, why: "3 finished tasks of p took 150% of their length" });
  });
  it("in the middle, for one without", () => {
    const x = { ...project[4] };
    giveNoLength(x);
    expect(usualLength(plan(project), log, x)?.hours).toBe(3);
  });
  it("nothing from two, from another project, or when they were about right", () => {
    expect(usualLength(plan(project), log.slice(0, 4), project[4])).toBeNull();
    expect(usualLength(plan(project), log, project[5])).toBeNull();
    expect(usualLength(plan(project), [...took("a", 2), ...took("b", 1), ...took("c", 4)], project[4])).toBeNull();
  });
});

it("40% done with 2h logged: 3h, 3h45 or 4h30 more", () => {
  expect(fromDone(2, 40).map((x) => [x.label, x.left, x.total])).toEqual([["Same pace", 3, 5], ["A bit slower", 3.75, 5.75], ["Much slower", 4.5, 6.5]]);
  expect(typedPercent("40% slower", 2)).toEqual({ left: 3.75, total: 5.75 });
  expect(typedPercent("40%", 0)).toContain("Nothing is logged");
  expect(typedPercent("half", 2)).toContain("like 40%");
});

it("says how its length is known", () => {
  const p = plan([w("a", 1, { noLength: true }), w("b", 12, { workDays: 2 }), w("c", 2)]);
  expect(p.work.map((x) => lengthText(x, x.demand.kind === "fixed" ? x.demand.hours : 0))).toEqual(["~1h, no length", "2 work days, 12h", "2h"]);
  expect(p.work.map((x) => lengthSays(x, p, null, []).way)).toEqual(["none", "days", "hours"]);
});
