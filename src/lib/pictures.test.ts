import { describe, expect, it } from "vitest";
import { firstOf, type PicturePlace } from "./pictures";

const at = (place: PicturePlace, project: string, more: { waits?: boolean; seen?: boolean } = {}) => ({ place, project, seen: true, waits: false, ...more });
const first = (...places: ReturnType<typeof at>[]) => firstOf(places.map((p, i) => [i, p]));

describe("which picture plays", () => {
  it("is the largest in sight", () => {
    expect(first(at("pomodoro", "a"), at("focus", "a"), at("corner", "a"))).toBe(1);
    expect(first(at("project", "a", { seen: false }), at("focus", "a"))).toBe(1);
    expect(first(at("focus", "a", { seen: false }))).toBeNull();
  });
  it("is one with something logged to play before the others, one after the other", () => {
    // the day's in the corner, beside a project's panel
    expect(first(at("project", "a"), at("corner", "day", { waits: true }))).toBe(1);
    // the picked project's behind Focus, and the day's drive away after it
    expect(first(at("focus", "a", { waits: true }), at("corner", "day", { waits: true }))).toBe(0);
    expect(first(at("focus", "a"), at("corner", "day", { waits: true }))).toBe(1);
  });
  it("is always the large view, which covers the others", () => {
    expect(first(at("large", "a"), at("focus", "day", { waits: true }))).toBe(0);
  });
});
