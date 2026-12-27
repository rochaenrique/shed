import { describe, expect, it } from "vitest";
import { addDays } from "@/core/dates";
import { carLook, dayColour, LIVERIES, RIMS, WALLS } from "./car-look";

describe("how a project's car looks", () => {
  it("is in the project's own colour, and is always the same for the same project", () => {
    expect(carLook("a1b2c3d", "#60a5fa")).toEqual(carLook("a1b2c3d", "#60a5fa"));
    // another colour paints it again: its stripes, its rims and what hangs on the wall stay
    expect(carLook("a1b2c3d", "#f472b6")).toEqual({ ...carLook("a1b2c3d", "#60a5fa"), colour: "#f472b6" });
  });
  it("differs between projects, those of one colour too", () => {
    const looks = Array.from({ length: 400 }, (_, i) => carLook(`p${i}`, "#60a5fa"));
    const kinds = new Set(looks.map((l) => `${l.livery} ${l.rims} ${l.wall}`));
    expect(kinds.size).toBeGreaterThan(LIVERIES.length * RIMS.length * WALLS.length * 0.9);
    for (const w of LIVERIES) expect(looks.filter((l) => l.livery === w).length).toBeGreaterThan(30);
  });
  it("gives a List day another colour than the day before", () => {
    for (let i = 0; i < 20; i++) expect(dayColour(addDays("2026-12-27", i))).not.toBe(dayColour(addDays("2026-12-27", i + 1)));
  });
});
