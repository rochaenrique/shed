import { describe, expect, it } from "vitest";
import type { Work } from "@/core/schema";
import { dayPlan } from "@/test/day-plan";
import { findInWork, graphOf, linkCount, linkTo, mayWait, unlink, validEnds } from "./work-graph";

const t = (id: string, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#fff", demand: { kind: "fixed", hours: 1 }, ...more });
const work = (): Work[] => [t("course"), t("exam", { parent: "course", after: ["notes"] }), t("notes", { parent: "course" }), t("trip"), t("spare", { demand: { kind: "share", weight: 1 } as Work["demand"] })];

describe("the graph of work", () => {
  it("links that can be made: no loop, not to its own group, not twice, and nothing waits for spare time", () => {
    expect([...validEnds(work(), "notes", "source")]).toEqual(["trip", "spare"]);
    expect([...validEnds(work(), "exam", "source")]).toEqual(["trip", "spare"]);
    expect([...validEnds(work(), "trip", "target")]).toEqual(["course", "exam", "notes"]);
    expect([mayWait(work(), "notes", "exam"), mayWait(work(), "trip", "exam"), mayWait(work(), "trip", "spare")]).toEqual([false, true, false]);
  });

  it("a link made is made once, and one removed leaves nothing behind", () => {
    const d = { ...dayPlan(), work: work() };
    linkTo(d, "trip", "exam");
    linkTo(d, "trip", "exam");
    expect(linkCount(d.work)).toBe(2);
    unlink(d, [{ from: "exam", to: "trip" }]);
    expect(d.work.find((w) => w.id === "trip")).not.toHaveProperty("after");
    unlink(d, [{ from: "trip", to: "notes" }]);
    expect(linkCount(d.work)).toBe(1);
  });

  it("a search finds by the group's name too, and keeps the groups around a match", () => {
    expect(findInWork(work(), "")).toBeNull();
    const f = findInWork(work(), "course exam")!;
    expect([[...f.found], [...f.kept]]).toEqual([["exam"], ["exam", "course"]]);
  });

  it("before a plan every node is being solved; a folded group is one node", () => {
    const g = graphOf(work(), null, new Set(["course"]), true);
    expect(g.nodes.map((n) => [n.id, n.kind, n.status])).toEqual([["course", "item", "unsolved"], ["trip", "item", "unsolved"], ["spare", "item", "unsolved"]]);
  });
});
