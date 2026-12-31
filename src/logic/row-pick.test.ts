import { describe, expect, it } from "vitest";
import { NONE_PICKED, pickCursor, pickMore, pickOne, pickOnly, pickRun, pickToggle } from "./row-pick";

const rows = ["a", "b", "c", "d"];
describe("picking rows", () => {
  it("a run from where it started, both ways; it grows and shrinks", () => {
    const run = pickRun(pickOne("c"), rows, "a")!;
    expect(run).toEqual({ current: "a", ids: ["a", "b", "c"], anchor: "c" });
    expect(pickMore(run, rows, "a", 1)!.ids).toEqual(["b", "c"]);
    expect(pickRun(run, rows, "d")!.ids).toEqual(["c", "d"]);
    expect(pickMore(pickOne("d"), rows, "d", 1)).toBeNull();
    expect(pickRun(NONE_PICKED, rows, "x")).toBeNull();
  });
  it("one more, one less, and the cursor alone", () => {
    const two = pickToggle(pickOne("a"), "c");
    expect(two).toEqual({ current: "c", ids: ["a", "c"], anchor: "c" });
    expect(pickToggle(two, "c")).toEqual({ current: "a", ids: ["a"], anchor: "a" });
    expect(pickCursor(two, "d")).toEqual({ current: "d", ids: ["a", "c"], anchor: "c" });
    expect(pickOnly(two, ["a"])).toEqual({ current: "a", ids: ["a"], anchor: "a" });
  });
});
