import { describe, expect, it } from "vitest";
import { carLook, type CarLook } from "@/logic/car-look";
import { PALETTE } from "@/logic/ids";
import { dress, paintOf, roomOf } from "./looks";
import { MAT } from "./mesh";

const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const of = (look: CarLook, name: string) => dress(look).colours.slice(MAT[name] * 4, MAT[name] * 4 + 3);

describe("a project's garage", () => {
  it("has another car and other walls for each colour new projects take", () => {
    for (const [i, a] of PALETTE.entries())
      for (const b of PALETTE.slice(i + 1)) {
        expect(far(paintOf(a), paintOf(b)), `${a} ${b}`).toBeGreaterThan(0.12);
        expect(roomOf(a), `${a} ${b}`).not.toBe(roomOf(b));
      }
  });
  it("paints the car, not the garage, for two of nearly one colour, and hangs one thing on the wall", () => {
    const [a, b] = [carLook("x", "#60a5fa"), carLook("x", "#3b82f6")];
    expect(of(a, "body")).not.toEqual(of(b, "body"));
    expect(of(a, "wall")).toEqual(of(b, "wall"));
    expect(Object.entries(dress(a).show).filter(([, v]) => v)).toEqual([[`wall:${a.wall}`, 1]]);
  });
  it("takes grey, or a text that is no colour, for a grey car in the first garage", () => {
    for (const c of ["#808080", "blue"]) {
      expect(roomOf(c)).toBeNull();
      expect(paintOf(c).every((v) => v > 0.3 && v < 0.7)).toBe(true);
    }
  });
});
