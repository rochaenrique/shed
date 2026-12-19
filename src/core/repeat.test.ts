import { describe, expect, it } from "vitest";
import { applyCapture, parseCapture } from "./capture";
import { compile } from "./compile";
import { applyEdit } from "./schedule-edits";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { parseRepeat, pickDayPrompts, pinOccurrence, repeatDates, repeatText } from "./repeat";
import type { PlanInput, Work } from "./schema";
import { parseWorkText, workToText } from "./text-format";
import { addDays } from "./dates";
import { entry } from "./log";
import { overdueWork } from "./review";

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
    expect(occ[0].name).toBe("Water the plants ↻ Tue Dec 1");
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

describe("repeating groups", () => {
  // a mentoring week: prep → session → plan the next one, in order, every week from Mon Dec 7
  function mentoring(): PlanInput {
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-27";
    p.work = [
      { id: "m", name: "Mentoring", color: "#a78bfa", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, start: "2026-12-07", inOrder: true },
      { id: "prep", parent: "m", name: "Prep material", color: "#a78bfa", demand: { kind: "fixed", hours: 0.75 } },
      { id: "session", parent: "m", name: "Session", color: "#a78bfa", demand: { kind: "fixed", hours: 1 } },
      { id: "next", parent: "m", name: "Plan next session", color: "#a78bfa", demand: { kind: "fixed", hours: 0.25 }, after: ["session"] },
    ];
    return p;
  }

  it("copies the whole group each week, with its order and links inside the week", () => {
    const g = generatedWork(mentoring());
    expect(g.filter((w) => w.parent === "m").map((w) => `${w.id} ${w.start} ${w.deadline} ${w.inOrder ?? false}`)).toEqual([
      "m@2026-12-07 2026-12-07 2026-12-13 true",
      "m@2026-12-14 2026-12-14 2026-12-20 true",
      "m@2026-12-21 2026-12-21 2026-12-27 true",
    ]);
    const week2 = g.filter((w) => w.parent === "m@2026-12-14");
    expect(week2.map((w) => `${w.id} ${w.name}`)).toEqual([
      "prep@2026-12-14 Prep material ↻ Mon Dec 14",
      "session@2026-12-14 Session ↻ Mon Dec 14",
      "next@2026-12-14 Plan next session ↻ Mon Dec 14",
    ]);
    expect(week2[2].after).toEqual(["session@2026-12-14"]);
  });

  it("plans each week's parts inside that week, and never the template's own parts", () => {
    const c = compile({ ...mentoring(), actuals: [] });
    const b = (id: string) => c.buckets.find((x) => x.bucket.id === id);
    expect(Math.abs(b("prep")?.demand ?? 0)).toBe(0);
    expect(b("session@2026-12-14")).toMatchObject({ from: "2026-12-14", to: "2026-12-20" });
    expect(b("session@2026-12-14")!.demand).toBeCloseTo(1);
    // in order: prep before the session before planning, each week
    const idx = (id: string) => b(id)!.index;
    expect(c.deps).toEqual(expect.arrayContaining([{ pred: idx("prep@2026-12-14"), succ: idx("session@2026-12-14") }, { pred: idx("session@2026-12-14"), succ: idx("next@2026-12-14") }]));
  });

  // a week left undone holds up every later one unless the weeks may overlap
  it("each week waits for the one before, unless overlap is on", () => {
    const weekWaits = (p: PlanInput) => {
      const c = compile({ ...p, actuals: [] });
      const idx = (id: string) => c.buckets.find((x) => x.bucket.id === id)!.index;
      return c.deps.some((d) => d.pred === idx("next@2026-12-07") && d.succ === idx("prep@2026-12-14"));
    };
    expect(weekWaits(mentoring())).toBe(true);
    const p = mentoring();
    p.work[0].overlap = true;
    expect(weekWaits(p)).toBe(false);
    // the parts inside a week still go in order
    const c = compile({ ...p, actuals: [] });
    const idx = (id: string) => c.buckets.find((x) => x.bucket.id === id)!.index;
    expect(c.deps).toEqual(expect.arrayContaining([{ pred: idx("prep@2026-12-14"), succ: idx("session@2026-12-14") }]));
  });

  it("reads and prints overlap", () => {
    const p = mentoring();
    p.work[0].overlap = true;
    const text = workToText(p.work);
    expect(text).toContain("overlap: yes");
    let n = 0;
    const back = parseWorkText(text, [], ["#000000"], () => `w${n++}`);
    expect(back.ok && back.value.find((w) => w.name === "Mentoring")?.overlap).toBe(true);
    // only a repeating group with its parts in order can overlap
    const bad = parseWorkText("A\n  time: 1h\n  overlap: yes", [], ["#000000"], () => "a");
    expect(bad.ok ? [] : bad.errors).toEqual([expect.stringMatching(/^Line 3: overlap only applies to a repeating group with its parts in order/)]);
  });
});

describe("pick the day", () => {
  // Mentoring every week from Mon Dec 7: prep, then the session (its day is picked each week)
  function mentoring(): PlanInput {
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-27";
    p.work = [
      { id: "m", name: "Mentoring", color: "#a78bfa", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, start: "2026-12-07", inOrder: true },
      { id: "prep", parent: "m", name: "Prep material", color: "#a78bfa", demand: { kind: "fixed", hours: 0.75 } },
      { id: "session", parent: "m", name: "Session", color: "#a78bfa", demand: { kind: "fixed", hours: 1 }, pickDay: { ahead: 3 } },
    ];
    return p;
  }

  it("asks a few days before each week, until it is pinned", () => {
    const p = mentoring();
    // Thu Dec 3 is 4 days before Dec 7: too early; Fri Dec 4 asks for the week of Dec 7
    expect(pickDayPrompts(p, "2026-12-03")).toEqual([]);
    expect(pickDayPrompts(p, "2026-12-04")).toEqual([{ workId: "session@2026-12-07", name: "Session", group: "Mentoring ↻ Mon Dec 7", from: "2026-12-07", to: "2026-12-13", hours: 1 }]);
    // Fri Dec 11: this week's is still open, and next week's starts being asked
    expect(pickDayPrompts(p, "2026-12-11").map((x) => x.workId)).toEqual(["session@2026-12-07", "session@2026-12-14"]);
    pinOccurrence(p, "session@2026-12-07", "2026-12-10", "17:00", 1);
    expect(pickDayPrompts(p, "2026-12-11").map((x) => x.workId)).toEqual(["session@2026-12-14"]);
  });

  it("the picked day pins the session; the prep goes before it", () => {
    const p = mentoring();
    pinOccurrence(p, "session@2026-12-07", "2026-12-10", "17:00", 1);
    pinOccurrence(p, "session@2026-12-07", "2026-12-09", "18:00", 1);
    expect(p.locks).toEqual([{ workId: "session@2026-12-07", date: "2026-12-09", hours: 1, start: "18:00" }]);
    const c = compile({ ...p, actuals: [] });
    const b = (id: string) => c.buckets.find((x) => x.bucket.id === id)!;
    expect(c.deps).toContainEqual({ pred: b("prep@2026-12-07").index, succ: b("session@2026-12-07").index });
  });

  it("is a key in the work text, and its copies don't carry it", () => {
    const text = workToText(mentoring().work);
    expect(text).toContain("pick day: 3 days ahead");
    const r = parseWorkText(text, [], ["#000000"], (path) => (path ? path.join("/") : "x"));
    expect(r.ok && r.value.find((w) => w.name === "Session")?.pickDay).toEqual({ ahead: 3 });
    expect(generatedWork(mentoring()).find((w) => w.id === "session@2026-12-07")?.pickDay).toBeUndefined();
  });
});

describe("an unpicked day waits", () => {
  it("is held at the end of its week until picked, and never today while later days remain", () => {
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-13";
    p.work = [
      { id: "m", name: "Mentoring", color: "#a78bfa", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, start: "2026-11-30", inOrder: true },
      { id: "prep", parent: "m", name: "Prep", color: "#a78bfa", demand: { kind: "fixed", hours: 0.75 } },
      { id: "session", parent: "m", name: "Session", color: "#a78bfa", demand: { kind: "fixed", hours: 1 }, pickDay: { ahead: 3 } },
    ];
    const c = compile({ ...p, actuals: [], now: { date: "2026-12-02", minute: 9 * 60 } });
    const b = (id: string) => c.buckets.find((x) => x.bucket.id === id)!;
    // week of Nov 30 – Dec 6: the session waits for Dec 5–6; the prep can still go any day
    expect(b("session@2026-11-30").from).toBe("2026-12-05");
    expect(b("prep@2026-11-30").from).toBe("2026-12-01");
    // picked: pinned where you said
    pinOccurrence(p, "session@2026-11-30", "2026-12-03", "17:00", 1);
    const c2 = compile({ ...p, actuals: [], now: { date: "2026-12-02", minute: 9 * 60 } });
    expect(c2.buckets.find((x) => x.bucket.id === "session@2026-11-30")!.from).toBe("2026-12-01");
  });
});

describe("removing one generated task", () => {
  it("a removed occurrence isn't made, a removed group takes its parts, and it can come back", () => {
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-20";
    p.work = [
      plants,
      { id: "m", name: "Mentoring", color: "#a78bfa", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, start: "2026-12-07" },
      { id: "prep", parent: "m", name: "Prep", color: "#a78bfa", demand: { kind: "fixed", hours: 0.5 } },
    ];
    p.dismissed = ["plants@2026-12-11", "m@2026-12-14"];
    const ids = generatedWork(p).map((w) => w.id);
    expect(ids).not.toContain("plants@2026-12-11");
    expect(ids).toContain("plants@2026-12-01");
    expect(ids).not.toContain("m@2026-12-14");
    expect(ids).not.toContain("prep@2026-12-14");
    expect(ids).toContain("prep@2026-12-07");
    applyEdit(p, { kind: "restore-tasks", ids: ["plants@2026-12-11"] }, () => "x");
    expect(generatedWork(p).map((w) => w.id)).toContain("plants@2026-12-11");
    expect(p.dismissed).toEqual(["m@2026-12-14"]);
  });
});

describe("overdue occurrences", () => {
  it("a past occurrence not done is overdue (not the template); done, fully logged or removed ones aren't", () => {
    const p = plan({ ...plants, repeat: { every: 1, window: 0 } });
    const today = addDays(START, 3);
    const ids = overdueWork(p, [], today).map((w) => w.id);
    expect(ids).toEqual([`plants@${START}`, `plants@${addDays(START, 1)}`, `plants@${addDays(START, 2)}`]);
    p.dismissed = [`plants@${START}`];
    const log = [entry({ kind: "done", workId: `plants@${addDays(START, 1)}`, date: today }), entry({ kind: "checkin", workId: `plants@${addDays(START, 2)}`, date: addDays(START, 2), hours: 0.5, block: "day", outcome: "done" })];
    expect(overdueWork(p, log, today)).toEqual([]);
  });
});
