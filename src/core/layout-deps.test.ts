import { describe, expect, it } from "vitest";
import { layoutDay, type LayoutCell } from "./layout";

const cell = (bucketIndex: number, hours: number, extra: Partial<LayoutCell> = {}): LayoutCell => ({ bucketIndex, hours, minSession: 0.5, mixing: 0.5, deadlineRank: bucketIndex, ...extra });
const startOf = (s: ReturnType<typeof layoutDay>, i: number) => Math.min(...s.filter((x) => x.bucketIndex === i).map((x) => x.start));
const endOf = (s: ReturnType<typeof layoutDay>, i: number) => Math.max(...s.filter((x) => x.bucketIndex === i).map((x) => x.start + x.duration));

describe("what waits for another task comes after it in the day", () => {
  const windows: [number, number][] = [[14 * 60, 16 * 60], [18 * 60, 24 * 60]];

  it("even when the accepted plan had it first (the accepted plan's times don't beat the order)", () => {
    // 0 waits for nothing; 1 and 2 wait for 0. The accepted plan had 1 at 14:00, 2 at 18:00 and 0 at 20:00.
    const s = layoutDay(
      [
        cell(0, 1, { pins: [{ start: 20 * 60, hours: 1, soft: true }] }),
        cell(1, 1, { preds: [0], pins: [{ start: 14 * 60, hours: 1, soft: true }] }),
        cell(2, 1, { preds: [0], pins: [{ start: 18 * 60, hours: 1, soft: true }] }),
      ],
      windows,
    );
    expect(startOf(s, 1)).toBeGreaterThanOrEqual(endOf(s, 0));
    expect(startOf(s, 2)).toBeGreaterThanOrEqual(endOf(s, 0));
    // the chain is laid out again from the start, not after the prerequisite's late accepted time
    expect(startOf(s, 0)).toBe(14);
    expect(s.some((x) => x.outside)).toBe(false);
  });

  it("an accepted plan that already has the order is kept as it was", () => {
    const s = layoutDay(
      [cell(0, 1, { pins: [{ start: 15 * 60, hours: 1, soft: true }] }), cell(1, 1, { preds: [0], pins: [{ start: 19 * 60, hours: 1, soft: true }] })],
      windows,
    );
    expect(startOf(s, 0)).toBe(15);
    expect(startOf(s, 1)).toBe(19);
  });

  it("a prerequisite with time today that wasn't in the accepted plan moves what waits for it after", () => {
    const s = layoutDay([cell(0, 1), cell(1, 1, { preds: [0], pins: [{ start: 14 * 60, hours: 1, soft: true }] })], windows);
    expect(startOf(s, 1)).toBeGreaterThanOrEqual(endOf(s, 0));
  });
});
