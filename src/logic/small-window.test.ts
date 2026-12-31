import { beforeEach, expect, it } from "vitest";
import { setDevice } from "./device";
import { NOW_SIZE, smallLayout, smallWindowSize } from "./small-window";

beforeEach(() => {
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => true, narrow: () => false, send: () => {} });
});

it("the size it was dragged to is kept, within its limits, until its usual one is asked for", () => {
  expect(smallWindowSize.get()).toBeNull();
  smallWindowSize.set(400.4, 120);
  expect(smallWindowSize.get()).toEqual([400, 120]);
  smallWindowSize.set(5000, 20 * 3);
  expect(smallWindowSize.get()).toEqual([640, 60]);
  // a window put away says 0 × 0
  smallWindowSize.set(0, 0);
  expect(smallWindowSize.get()).toEqual([640, 60]);
  smallWindowSize.usual();
  expect(smallWindowSize.get()).toBeNull();
});

it("shows more as it grows: the number alone, as usual, then each on a row of its own with what's next", () => {
  const at = (w: number, h: number) => smallLayout(w, h, 7);
  expect(at(...NOW_SIZE.least)).toMatchObject({ shape: "number", name: false });
  expect(at(...NOW_SIZE.usual)).toMatchObject({ shape: "row", name: true, lines: 1, next: false });
  expect(at(...NOW_SIZE.most)).toMatchObject({ shape: "tall", lines: 2, next: true });
  expect(at(...NOW_SIZE.most).number).toBeGreaterThan(3 * at(...NOW_SIZE.usual).number);
});

it("at every size the rows fit, and the number is never taller or wider than its place", () => {
  for (const letters of [4, 5, 7, 8])
    for (let w = NOW_SIZE.least[0]; w <= NOW_SIZE.most[0]; w += 8)
      for (let h = NOW_SIZE.least[1]; h <= NOW_SIZE.most[1]; h += 4) {
        const l = smallLayout(w, h, letters);
        const rows = 12 + (l.name ? 24 : 0) + l.lines * 16 + (l.next ? 18 : 0) + (l.shape === "tall" ? 26 : 0);
        expect(rows + Math.max(l.number * 1.15, l.shape === "row" ? 24 : 0), `${w} × ${h}, ${letters} letters: ${JSON.stringify(l)}`).toBeLessThanOrEqual(h + 1);
        expect(l.number * 0.6 * letters, `${w} × ${h}, ${letters} letters: ${JSON.stringify(l)}`).toBeLessThanOrEqual(w - 20);
      }
});
