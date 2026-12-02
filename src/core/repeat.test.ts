import { describe, expect, it } from "vitest";
import { applyCapture, parseCapture } from "./capture";
import { compile } from "./compile";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { parseRepeat, repeatDates, repeatText } from "./repeat";
import type { PlanInput, Work } from "./schema";
import { parseWorkText, workToText } from "./text-format";

const START = "2026-12-01";
const plants: Work = { id: "plants", name: "Water the plants", color: "#34d399", demand: { kind: "fixed", hours: 0.5 }, repeat: { every: 10 }, when: "21:00-24:00" };

function plan(w: Work = plants): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-31";
  p.work = [w];
  return p;
}

describe("repeat", () => {
  it.each([
    ["every 10 days", { every: 10 }],
    ["every day", { every: 1 }],
    ["every 2 weeks", { every: 14 }],
    ["every week, on the day", { every: 7, window: 0 }],
    ["every 3 days, within 1 day", { every: 3, window: 1 }],
  ])("reads and prints %s", (text, r) => {
    expect(parseRepeat(text)).toEqual(r);
    expect(repeatText(r)).toBe(text);
  });

  it("reads short and Spanish forms, and explains mistakes", () => {
    expect(parseRepeat("every 2w")).toEqual({ every: 14 });
    expect(parseRepeat("cada 10 días")).toEqual({ every: 10 });
    expect(parseRepeat("sometimes")).toMatch(/should look like/);
    expect(parseRepeat("every 400 days")).toMatch(/1 to 365/);
  });

  it("happens every N days from its start until its deadline or the plan's end", () => {
    expect(repeatDates(plants, { start: START, end: "2026-12-31" })).toEqual(["2026-12-01", "2026-12-11", "2026-12-21", "2026-12-31"]);
    expect(repeatDates({ ...plants, start: "2026-12-05", deadline: "2026-12-20" }, { start: START, end: "2026-12-31" })).toEqual(["2026-12-05", "2026-12-15"]);
  });

  it("each occurrence is a task inside the template, due before the next one", () => {
    const occ = generatedWork(plan()).filter((w) => w.parent === "plants");
    expect(occ.map((w) => `${w.id} ${w.start} ${w.deadline}`)).toEqual([
      "plants@2026-12-01 2026-12-01 2026-12-10",
      "plants@2026-12-11 2026-12-11 2026-12-20",
      "plants@2026-12-21 2026-12-21 2026-12-30",
      "plants@2026-12-31 2026-12-31 2026-12-31",
    ]);
    expect(occ[0].name).toBe("Water the plants Tue Dec 1");
    const onTheDay = generatedWork(plan({ ...plants, repeat: { every: 10, window: 0 } })).filter((w) => w.parent === "plants");
    expect(onTheDay[1]).toMatchObject({ start: "2026-12-11", deadline: "2026-12-11" });
  });

  it("the planner plans the occurrences, not the template", () => {
    const c = compile({ ...plan(), actuals: [] });
    const names = c.buckets.map((b) => b.bucket.id);
    expect(names.filter((id) => id.startsWith("plants@"))).toHaveLength(4);
    expect(names).not.toContain("plants");
    // each occurrence inherits the evening-at-night time
    expect(c.buckets.find((b) => b.bucket.id === "plants@2026-12-11")?.demand).toBeCloseTo(0.5);
  });

  it("is a key in the work text", () => {
    const text = workToText([{ ...plants, repeat: { every: 10, window: 2 } }]);
    expect(text).toContain("repeat: every 10 days, within 2 days");
    const r = parseWorkText(text, [], ["#000000"], () => "plants");
    expect(r.ok && r.value[0].repeat).toEqual({ every: 10, window: 2 });
  });

  it("quick capture: “Water the plants 30m every 10 days at night”", () => {
    const c = parseCapture("Water the plants 30m every 10 days at night", START)!;
    expect(c).toMatchObject({ name: "Water the plants", hours: 0.5, repeat: { every: 10 }, when: "21:00-24:00" });
    const p = plan();
    p.work = [];
    const w = applyCapture(p, { ...c, date: "2026-12-03" }, () => "w1", "#111111");
    expect(w).toMatchObject({ repeat: { every: 10 }, start: "2026-12-03", when: "21:00-24:00" });
    expect(w.deadline).toBeUndefined();
    expect(w.status).toBeUndefined();
  });
});
