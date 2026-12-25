import { describe, expect, it } from "vitest";
import { withProjectColors } from "./colors";
import type { Work } from "./schema";
import { flattenWork } from "./work";

const w = (id: string, color: string, parent?: string): Work => ({ id, name: id, color, ...(parent && { parent }), demand: { kind: "fixed", hours: 1 } });

describe("project colours", () => {
  const work = [w("p", "#111111"), w("a", "#222222", "p"), w("b", "#333333", "a"), w("loose", "#444444")];
  it("shows everything inside a project in the project's colour; a loose task keeps its own", () => {
    expect(withProjectColors(work).map((x) => x.color)).toEqual(["#111111", "#111111", "#111111", "#444444"]);
    expect(flattenWork(work).map((x) => x.color)).toEqual(["#111111", "#111111", "#111111", "#444444"]);
  });
  it("keeps the same objects, so views don't redraw", () => {
    const once = withProjectColors(work);
    expect(withProjectColors(work)).toBe(once);
    expect(once[0]).toBe(work[0]);
    expect(withProjectColors([...work])[1]).toBe(once[1]);
    const same = [w("p", "#111111"), w("a", "#111111", "p")];
    expect(withProjectColors(same)).toBe(same);
  });
  it("follows a move to another project", () => {
    const two = [w("p", "#111111"), w("q", "#999999"), w("a", "#111111", "q")];
    expect(withProjectColors(two)[2].color).toBe("#999999");
  });
});
