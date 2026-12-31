import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { schedule } from "@/core/schedule";
import { createNodeSolver } from "@/core/solver-node";
import { stepsNow } from "./steps";
import { bite, fitSteps, pushEdge, shareOut, splitOf, splitSteps, squareOf, stepTimes, type Splitting } from "./steps-split";

const D = "2026-12-07";
const work = (extra: Partial<Work> = {}): Work => ({
  id: "r",
  name: "Review",
  color: "#888888",
  demand: { kind: "fixed", hours: 2 },
  steps: { items: [{ id: "a", name: "Definitions" }, { id: "s", name: "Slides", max: 100 }, { id: "b", name: "Mistakes" }] },
  ...extra,
});
const plan = (w: Work): PlanInput => ({ ...emptyPlan(D), work: [w] });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const at = (step: string, value: number, n: number): LogEntry => ({ ...entry({ kind: "step", workId: "r", step, value, date: D }), id: `m${n}`, at: n });
const did = (hours: number): LogEntry => ({ ...entry({ kind: "checkin", workId: "r", date: D, hours, block: "09:00" }), id: "c", at: 1 });

describe("time for each item", () => {
  const items = (w: Work) => stepsNow([w], [], "r")!.items;
  it("adds up against the task's length, and says when a unit gets too little", () => {
    const w = work();
    w.steps!.items.forEach((s, i) => (s.hours = [0.5, 1, 1][i]));
    const t = stepTimes(w, items(w));
    expect(t).toMatchObject({ sum: 150, whole: true, length: 120, make: 150, says: "Together 2h30, the task has 2h: 30m too much." });
    expect(t.items[1]).toMatchObject({ each: "36s each", tight: true });
    fitSteps(w, items(w));
    expect(w.steps!.items.map((s) => Math.round(s.hours! * 60))).toEqual([25, 50, 45]);
    fitSteps(w, items(w), true);
    expect(w.steps!.items.map((s) => Math.round(s.hours! * 60))).toEqual([40, 40, 40]);
  });
  it("what the length counts has its time from there", () => {
    const w = work({ demand: { kind: "derived", items: [{ id: "i", label: "Slides", units: 40, hoursPerUnit: 0.05 }], difficulty: 1, volume: 1 }, steps: { items: [{ id: "s", name: "Slides", max: 40, counted: true }] } });
    expect(stepTimes(w, items(w))).toMatchObject({ sum: 120, length: 120, items: [{ minutes: 120, each: "3m each", tight: false }] });
  });
});

describe("sharing out", () => {
  it.each([
    [120, [1, 1, 1], [40, 40, 40]],
    [125, [1, 1, 1], [45, 40, 40]],
    [7, [1, 1], [4, 3]],
    [60, [0, 1, 1], [5, 25, 30]],
    [123, [1, 1], [60, 63]],
  ])("%i minutes by %j", (total, weights, out) => expect(shareOut(total, weights)).toEqual(out));
  it("always comes to the total, and nobody gets nothing", () => {
    for (let total = 3; total < 400; total += 7)
      for (const w of [[1, 2, 3], [0, 0, 1], [5, 1, 1]]) {
        const s = shareOut(total, w);
        expect(sum(s)).toBe(total);
        expect(Math.min(...s)).toBeGreaterThan(0);
      }
  });
  it("an edge eats the next one's time and pushes on, never below a square", () => {
    expect(pushEdge([30, 30, 30], 1, 45, 5)).toEqual([45, 15, 30]);
    expect(pushEdge([30, 30, 30], 1, 70, 5)).toEqual([70, 5, 15]);
    expect(pushEdge([30, 30, 30], 1, 500, 5)).toEqual([80, 5, 5]);
    expect(pushEdge([30, 30, 30], 2, 0, 5)).toEqual([5, 5, 80]);
    let m = [30, 30, 30];
    for (let i = 0; i < 200; i++) m = bite(m, 5, [(i * 0.37) % 1, (i * 0.71) % 1, (i * 0.13) % 1]);
    expect([sum(m), Math.min(...m) >= 5]).toEqual([90, true]);
  });
  it("the squares grow with the time, so the board stays small", () => expect([120, 600, 700, 6000].map(squareOf)).toEqual([5, 5, 10, 60]));
});

describe("made subtasks", () => {
  const log = [did(0.5), at("a", 1, 2), at("s", 40, 3)];
  it("only those open, with the time left; what was worked stays the task's own, and a bar takes its mark along", async () => {
    const p = plan(work({ places: ["uni"], deadline: "2026-12-12" }));
    p.locks = [{ workId: "r", date: "2026-12-08", hours: 1, start: "10:00" }];
    const s = splitOf(p, log, "r", D) as Splitting;
    expect(s).toMatchObject({ left: 90, minutes: [45, 45], fixed: 1 });
    const marks = splitSteps(p, s, [60, 30], { inOrder: true, today: D });
    const [group, slides, last] = p.work;
    expect(group).toMatchObject({ id: "r", demand: { kind: "fixed", hours: 0.5 }, inOrder: true });
    expect([group.steps, group.places, p.locks]).toEqual([undefined, undefined, []]);
    expect(slides).toMatchObject({ name: "Slides", parent: "r", demand: { hours: 1 }, places: ["uni"], steps: { items: [{ id: "s", max: 100 }] } });
    expect(last).toMatchObject({ name: "Mistakes", demand: { hours: 0.5 } });
    expect(stepsNow(p.work, [...log, ...marks], slides.id)!.items[0].value).toBe(40);
    // the plan has the time that was left, no more and no less
    p.locks = [];
    p.places = [{ id: "uni", name: "uni", travel: 0 } as never];
    p.work.forEach((w) => delete w.places);
    const r = await schedule(p, createNodeSolver(), [...log, ...marks], { now: { date: D, minute: 0 } });
    const got = sum(r.buckets.flatMap((b, i) => (b.id === "r" ? [] : r.alloc[i])));
    expect(got).toBeCloseTo(1.5, 1);
  });
  it("starts from the time each was given, less how far it is", () => {
    const w = work();
    w.steps!.items.forEach((x, i) => (x.hours = [0.5, 1, 0.4][i]));
    expect((splitOf(plan(w), [at("s", 50, 1)], "r", D) as Splitting).minutes).toEqual([45, 40, 35]);
  });
  it("says why not", () => {
    expect(splitOf(plan(work({ steps: undefined })), [], "r", D)).toContain("no checklist");
    expect(splitOf(plan(work()), [at("a", 1, 1), at("b", 1, 2)], "r", D)).toContain("Only one");
    expect(splitOf(plan(work({ setTime: { date: D, start: "10:00" } })), [], "r", D)).toContain("set time");
  });
});
