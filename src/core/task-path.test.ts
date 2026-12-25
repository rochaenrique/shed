import { describe, expect, it } from "vitest";
import type { Work } from "./schema";
import { groupPath, pathText, projectPath, truncateMiddle } from "./task-path";

const w = (id: string, name: string, parent?: string): Work => ({ id, name, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
// SO > Section 5 > Problems > Exercise 3; SO > Notes; Loose
const work: Work[] = [w("so", "SO"), w("s5", "Section 5", "so"), w("pr", "Problems", "s5"), w("ex", "Exercise 3", "pr"), w("notes", "Notes", "so"), w("loose", "Loose")];

describe("a task's path", () => {
  it("is the project, then the groups down to the one it sits in", () => {
    expect(projectPath(work, "ex")).toEqual(["SO", "Section 5", "Problems"]);
    expect(projectPath(work, "notes")).toEqual(["SO"]);
    expect(groupPath(work, "ex")).toEqual(["SO", "Section 5", "Problems"]);
  });

  it("is empty for a project and for a loose task", () => {
    expect(projectPath(work, "so")).toEqual([]);
    expect(projectPath(work, "loose")).toEqual([]);
    expect(projectPath(work, "nobody")).toEqual([]);
  });

  it("leaves out the work an event makes and a repeat's dated group (the name has the date)", () => {
    const gen = [w("gen:ev", "Class"), w("gen:ev#1", "Prep", "gen:ev")];
    expect(projectPath(gen, "gen:ev#1")).toEqual([]);
    const rep = [w("p", "SO"), w("g", "Review ↻ W50", "p"), w("t", "Session", "g")];
    expect(projectPath(rep, "t")).toEqual(["SO"]);
    // the plain group path keeps every name (search reads them all)
    expect(groupPath(rep, "t")).toEqual(["SO", "Review ↻ W50"]);
  });

  it("survives a loop in the parents", () => {
    const loop = [w("a", "A", "b"), w("b", "B", "a")];
    expect(groupPath(loop, "a").length).toBeLessThanOrEqual(2);
    expect(projectPath(loop, "a").length).toBeLessThanOrEqual(2);
  });
});

describe("a path as one line", () => {
  it("joins the whole path with › when it fits", () => {
    expect(pathText(["SO", "Section 5", "Problems"])).toBe("SO › Section 5 › Problems");
    expect(pathText(["SO"])).toBe("SO");
    expect(pathText([])).toBe("");
  });

  it("collapses the middle groups when it is long", () => {
    expect(pathText(["Operating systems", "Section 5: memory", "Problems", "Hard ones"], 40)).toBe("Operating systems › … › Hard ones");
  });

  it("cuts the names in the middle when even that is too long, each keeping both its ends", () => {
    const t = pathText(["A very long project name indeed", "An equally long group name"], 24);
    expect(t.length).toBeLessThanOrEqual(24);
    expect(t).toMatch(/^A.*….* › .*name$/);
    const u = pathText(["Operating systems and networks", "Section 5", "Problems", "The hard ones"], 40);
    expect(u.length).toBeLessThanOrEqual(40);
    expect(u).toContain(" › … › ");
    expect(u.endsWith("The hard ones")).toBe(true);
    expect(u.startsWith("Operating")).toBe(true);
  });

  it("truncateMiddle keeps both ends", () => {
    expect(truncateMiddle("abcdefghij", 5)).toBe("ab…ij");
    expect(truncateMiddle("short", 10)).toBe("short");
    expect(truncateMiddle("abcdef", 1)).toBe("…");
  });
});
