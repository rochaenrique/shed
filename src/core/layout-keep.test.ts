import { describe, expect, it } from "vitest";
import { layoutDay, outsideMinutes, type LayoutCell } from "./layout";

const cell = (bucketIndex: number, hours: number, extra: Partial<LayoutCell> = {}): LayoutCell => ({ bucketIndex, hours, minSession: 1, mixing: 0.5, deadlineRank: bucketIndex, ...extra });
const at = (h: number, m = 0) => h * 60 + m;

describe("the accepted day is kept only if that isn't worse", () => {
  // Thu 10 Dec 2026: free 15:00–15:30 and 19:00–23:00 with Dinner 20:00–20:45. The accepted plan had SD at 21:30
  // (its hours unchanged, 2h15, so the block was kept); RC 1h15 and the rest of SD, each at least 1h a sitting,
  // fit none of the holes it left, and 2h30 went past 23:00.
  const windows: [number, number][] = [
    [at(15), at(15, 30)],
    [at(19), at(20)],
    [at(20, 45), at(23)],
  ];
  const sd = cell(0, 2.25, { pins: [{ start: at(21, 30), hours: 1, soft: true }] });
  const rc = cell(1, 1.25);

  it("lays the day out again when keeping the block pushes work outside free time", () => {
    const s = layoutDay([sd, rc], windows);
    expect(outsideMinutes(s)).toBeLessThanOrEqual(15 + 1e-6);
    // SD and RC both land in the evening, not past 23:00
    expect(s.filter((x) => !x.outside).reduce((h, x) => h + x.duration, 0)).toBeGreaterThanOrEqual(3.25 - 1e-6);
  });

  it("keeps the accepted block when the day fits with it", () => {
    const s = layoutDay([cell(0, 1, { pins: [{ start: at(21, 30), hours: 1, soft: true }] }), cell(1, 1)], windows);
    expect(outsideMinutes(s)).toBe(0);
    expect(s.find((x) => x.bucketIndex === 0)?.start).toBe(21.5);
  });

  it("keeps the accepted block on a tie (as much outside either way)", () => {
    // more work than free time whichever way it's laid out: the day doesn't move
    const s = layoutDay([cell(0, 2, { pins: [{ start: at(21), hours: 2, soft: true }] }), cell(1, 4)], [[at(21), at(23)]]);
    expect(s.find((x) => x.bucketIndex === 0 && !x.outside)?.start).toBe(21);
  });
});

describe("work past midnight reads as such", () => {
  it("keeps its real length instead of 24:00–24:00", async () => {
    const { rangeLabel } = await import("./events");
    expect(rangeLabel(21 * 60, 22 * 60)).toBe("21:00–22:00");
    expect(rangeLabel(23 * 60 + 30, 24 * 60 + 45)).toBe("23:30–00:45 next day");
    expect(rangeLabel(24 * 60 + 15, 25 * 60)).toBe("00:15–01:00 next day");
  });
});

describe("when today's plan may change (modifiers.today)", () => {
  const windows: [number, number][] = [
    [at(15), at(15, 30)],
    [at(19), at(20)],
    [at(20, 45), at(23)],
  ];
  const cells = () => [cell(0, 2.25, { pins: [{ start: at(21, 30), hours: 1, soft: true }] }), cell(1, 1.25)];

  it("keep: the accepted block stays even when that's worse (never on its own, or ask)", () => {
    const s = layoutDay(cells(), windows, { accepted: "keep" });
    expect(s.some((x) => x.bucketIndex === 0 && x.start === 21.5)).toBe(true);
    expect(outsideMinutes(s)).toBeGreaterThan(60);
  });

  it("drop: laid out as if nothing was accepted (always, or before the day starts)", () => {
    const fits = layoutDay([cell(0, 1, { pins: [{ start: at(21, 30), hours: 1, soft: true }] })], windows, { accepted: "drop" });
    // nothing holds it at 21:30: it goes to the first window it fits
    expect(fits[0].start).toBe(19);
  });

  it("better (the default): the same as the layout with less outside", () => {
    expect(outsideMinutes(layoutDay(cells(), windows, { accepted: "better" }))).toBeLessThanOrEqual(15 + 1e-6);
  });
});
