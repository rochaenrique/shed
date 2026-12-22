import { describe, expect, it } from "vitest";
import { itemAt, itemsIn, offsetsOf } from "./windowed";

describe("windowing: which items a stretch of pixels holds", () => {
  const offs = offsetsOf(5, (i) => [10, 20, 30, 40, 50][i]);

  it("each item starts where the one before ends, the last offset is the end", () => {
    expect(offs).toEqual([0, 10, 30, 60, 100, 150]);
    expect(offsetsOf(0, () => 1)).toEqual([0]);
  });

  it("the item at a position, kept within the list", () => {
    expect([-5, 0, 9, 10, 59, 60, 149, 999].map((p) => itemAt(offs, p))).toEqual([0, 0, 0, 1, 2, 3, 4, 4]);
  });

  it("the items in a stretch: whole and partly in it, none past its end", () => {
    expect(itemsIn(offs, { from: 0, to: 10 })).toEqual([0, 1]);
    expect(itemsIn(offs, { from: 5, to: 61 })).toEqual([0, 4]);
    expect(itemsIn(offs, { from: 40, to: 60 })).toEqual([2, 3]);
    expect(itemsIn(offs, { from: 900, to: 1000 })).toEqual([4, 5]);
    expect(itemsIn([0], { from: 0, to: 100 })).toEqual([0, 0]);
  });
});
