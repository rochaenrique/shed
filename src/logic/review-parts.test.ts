import { expect, it } from "vitest";
import { barAt, foldedParts, foldPart, isFolded, openPartOf, secondColumn } from "./review-parts";
import { setDevice } from "./device";

it("each piece of the bar fills as its part is gone down, all of them at the end", () => {
  const page = (scrolled: number) => barAt([0, 1000, 2000, 2200].map((top, i) => ({ top: top - scrolled, height: [1000, 1000, 200, 100][i] })), { scrolled, most: 1800, height: 500 });
  expect(page(0)).toEqual({ fill: [0, 0, 0, 0], at: 0 });
  expect(page(900)).toEqual({ fill: [1, expect.closeTo(0.15, 5), 0, 0], at: 1 });
  expect(page(1800)).toEqual({ fill: [1, 1, 1, 1], at: 3 });
  // nothing to scroll: all of it is in sight; a part a search left out is empty and never the one read
  expect(barAt([null, { top: 0, height: 100 }], { scrolled: 0, most: 0, height: 500 })).toEqual({ fill: [0, 1], at: 1 });
});

it("the second column begins where the two are most even, in order", () => {
  expect(secondColumn([100, 100, 100, 100])).toBe(2);
  expect(secondColumn([500, 100, 100, 100])).toBe(1);
  expect(secondColumn([100, 100, 500])).toBe(2);
  expect(secondColumn([100])).toBe(1);
  expect(secondColumn([])).toBe(0);
});

it("folded parts are kept on the device; going to a section opens its part", () => {
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send() {} });
  foldPart("habits");
  foldPart("decide");
  expect([...kept.values()]).toEqual(["decide habits"]);
  openPartOf("inbox");
  expect([isFolded(foldedParts(), "decide"), isFolded(foldedParts(), "habits")]).toEqual([false, true]);
  foldPart("habits");
  expect(kept.size).toBe(0);
  setDevice(null);
});
