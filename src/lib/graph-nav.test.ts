import { describe, expect, it } from "vitest";
import { nearestInDirection, type NavBox } from "./graph-nav";

const box = (id: string, x: number, y: number): NavBox => ({ id, x, y, width: 100, height: 40 });
// a  b  c
// d     e
const boxes = [box("a", 0, 0), box("b", 200, 0), box("c", 400, 0), box("d", 0, 100), box("e", 400, 120)];

describe("moving between graph nodes by arrows", () => {
  it("follows the row and the column first", () => {
    expect(nearestInDirection(boxes, "a", "right")).toBe("b");
    expect(nearestInDirection(boxes, "b", "right")).toBe("c");
    expect(nearestInDirection(boxes, "a", "down")).toBe("d");
    expect(nearestInDirection(boxes, "c", "down")).toBe("e");
  });
  it("goes sideways when nothing lies straight that way, and stops at the edge", () => {
    expect(nearestInDirection(boxes, "d", "right")).toBe("e");
    expect(nearestInDirection(boxes, "a", "left")).toBe(null);
    expect(nearestInDirection(boxes, "a", "up")).toBe(null);
  });
  it("with no node yet, starts at the first", () => {
    expect(nearestInDirection(boxes, "zz", "down")).toBe("a");
  });
});
