import { describe, expect, it } from "vitest";
import { studentExample } from "./examples";
import { exceptionsToText, formatHours, parseExceptionsText, parseHours, parseStatsText, statsToText, parseWorkText, parseWeekText, workToText, weekToText } from "./text-format";
import { gridFromWeekday, gridToWeekday } from "./week-grid";

const palette = ["#111111", "#222222"];
let n = 0;
const newId = () => `new${++n}`;

describe("hours", () => {
  it("reads common forms", () => {
    expect(parseHours("7h")).toBe(7);
    expect(parseHours("7")).toBe(7);
    expect(parseHours("6h30")).toBe(6.5);
    expect(parseHours("1h05m")).toBeCloseTo(1 + 5 / 60);
    expect(parseHours("45m")).toBe(0.75);
    expect(parseHours("2.5h")).toBe(2.5);
    expect(parseHours("soon")).toBeNull();
  });
  it("formats exactly and parses back", () => {
    for (const h of [7, 6.5, 0.75, 2.4, 1 / 3, 0.25]) expect(parseHours(formatHours(h))).toBeCloseTo(h, 6);
  });
});

describe("typical week text", () => {
  it("round-trips hours per day", () => {
    const cap = { weekday: [7, 7, 6.5, 0, 4, 2, 0], exceptions: [], stats: [] };
    const res = parseWeekText(weekToText(cap));
    expect(res).toEqual({ ok: true, value: { weekday: cap.weekday } });
  });

  it("round-trips a calendar grid", () => {
    const grid = gridFromWeekday([4, 4, 4, 4, 4, 2, 0]);
    grid[0] = grid[0].slice(0, 26) + "00" + grid[0].slice(28); // lunch break Mon 13:00-14:00
    const res = parseWeekText(weekToText({ weekday: gridToWeekday(grid), weekGrid: grid, exceptions: [], stats: [] }));
    expect(res.ok && res.value.weekGrid).toEqual(grid);
  });

  it("accepts loose input: full names, colons, short times, comments, missing days", () => {
    const res = parseWeekText("# my week\nmonday: 9-12, 13:30-17\nTue 3h # light day\nsat off");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.weekday).toEqual([6.5, 3, 0, 0, 0, 0, 0]);
    expect(res.value.weekGrid![1]).toBe(gridFromWeekday([0, 3, 0, 0, 0, 0, 0])[1]); // hour-only day → 09:00 block
  });

  it("reports small, line-numbered errors", () => {
    const res = parseWeekText("Mon 7h\nMnday 3h\nTue 25h\nWed 9:15-10\nMon 2h\nThu 14-9");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toHaveLength(5);
    expect(res.errors[0]).toMatch(/^Line 2: "Mnday" is not a day/);
    expect(res.errors[1]).toMatch(/^Line 3: can't read "25h"/);
    expect(res.errors[2]).toMatch(/^Line 4: .*half hour/);
    expect(res.errors[3]).toMatch(/^Line 5: Mon appears twice/);
    expect(res.errors[4]).toMatch(/^Line 6: .*ends before it starts/);
  });
});

describe("known changes text", () => {
  const ex = [
    { id: "a", from: "2026-12-08", to: "2026-12-10", op: "set" as const, value: 0, label: "Trip" },
    { id: "b", from: "2026-12-21", to: "2026-12-21", op: "set" as const, value: 2, label: "Exam day" },
    { id: "c", from: "2026-12-24", to: "2026-12-24", op: "add" as const, value: -2.5, label: "Family dinner" },
    { id: "d", from: "2026-12-31", to: "2026-12-31", op: "mul" as const, value: 0.5, label: "" },
    { id: "e", from: "2027-01-02", to: "2027-01-02", op: "add" as const, value: 1, label: "" },
  ];

  it("prints readable lines and round-trips exactly", () => {
    const text = exceptionsToText(ex);
    expect(text.split("\n")).toEqual(["2026-12-08..2026-12-10 off Trip", "2026-12-21 = 2h Exam day", "2026-12-24 -2h30 Family dinner", "2026-12-31 x0.5", "2027-01-02 +1h"]);
    expect(parseExceptionsText(text, ex, newId)).toEqual({ ok: true, value: ex });
  });

  it("accepts loose spacing, 'to' ranges and comments; new lines get new ids", () => {
    const res = parseExceptionsText("2026-12-08 to 2026-12-09  = 3h   Visit # cousins\n2026-12-12 - 1h\n", [ex[0]], newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // new dates, hours and label: a new change (ids follow content, not position)
    expect(res.value[0]).toMatchObject({ from: "2026-12-08", to: "2026-12-09", op: "set", value: 3, label: "Visit" });
    expect(res.value[0].id).toMatch(/^new/);
    // the same label on new dates keeps its id
    const moved = parseExceptionsText("2026-12-09..2026-12-11 off Trip\n", [ex[0]], newId);
    expect(moved.ok && moved.value[0].id).toBe("a");
    expect(res.value[1]).toMatchObject({ op: "add", value: -1, label: "" });
    expect(res.value[1].id).toMatch(/^new/);
  });

  it("reports small errors", () => {
    const res = parseExceptionsText("12/24 off\n2026-12-10..2026-12-08 off\n2026-12-24 soon\n2026-12-24 = 30h", [], newId);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      expect.stringMatching(/^Line 1: dates must look like/),
      expect.stringMatching(/^Line 2: the range ends before it starts/),
      expect.stringMatching(/^Line 3: expected "<date>/),
      expect.stringMatching(/^Line 4: can't read "= 30h"/),
    ]);
  });
});

describe("approximate rules text", () => {
  const horizon = { start: "2026-12-07", end: "2026-12-21" };
  const stats = [
    { id: "a", kind: "occurrences" as const, count: 3, hoursEach: 2, from: horizon.start, to: horizon.end, label: "Family dinners" },
    { id: "b", kind: "fraction" as const, fullFraction: 0.8, reducedHours: 3, from: horizon.start, to: horizon.end, label: "" },
    { id: "c", kind: "occurrences" as const, count: 2, hoursEach: 1.5, from: "2026-12-14", to: "2026-12-20", label: "Gym" },
  ];

  it("prints readable lines and round-trips exactly", () => {
    const text = statsToText(stats, horizon);
    expect(text.split("\n")).toEqual(["3 x 2h Family dinners", "80% full, rest 3h", "2026-12-14..2026-12-20 2 x 1h30 Gym"]);
    expect(parseStatsText(text, stats, horizon, newId)).toEqual({ ok: true, value: stats });
  });

  it("accepts loose forms; new lines get new ids", () => {
    const res = parseStatsText("3x2h dinners # roughly\n75 % of days are full, else 2h30", [], horizon, newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value[0]).toMatchObject({ kind: "occurrences", count: 3, hoursEach: 2, label: "dinners" });
    expect(res.value[1]).toMatchObject({ kind: "fraction", fullFraction: 0.75, reducedHours: 2.5, from: horizon.start, to: horizon.end });
    expect(res.value[0].id).toMatch(/^new/);
  });

  it("reports small errors", () => {
    const res = parseStatsText("3 dinners\n3 x lots\n120% full, rest 3h\n12/24 2 x 1h\n2026-12-10..2026-12-08 1 x 1h", [], horizon, newId);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      expect.stringMatching(/^Line 1: expected "3 x 2h/),
      expect.stringMatching(/^Line 2: can't read "lots"/),
      expect.stringMatching(/^Line 3: 120% is more than 100%/),
      expect.stringMatching(/^Line 4: dates must look like/),
      expect.stringMatching(/^Line 5: the range ends before it starts/),
    ]);
  });
});

describe("work text", () => {
  it("round-trips the example subjects exactly", () => {
    const buckets = studentExample("2026-12-07").work;
    const res = parseWorkText(workToText(buckets), buckets, palette, newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // derived item ids are regenerated; compare everything else
    const strip = (bs: typeof buckets) => bs.map((b) => ({ ...b, demand: b.demand.kind === "derived" ? { ...b.demand, items: b.demand.items.map(({ units, label, hoursPerUnit }) => ({ units, label, hoursPerUnit })) } : b.demand }));
    expect(strip(res.value)).toEqual(strip(buckets));
  });

  it("reads and writes range estimates", () => {
    const res = parseWorkText(["Review", "  time: 30m-2h, plan 1h", "Prep", "  time: 1h-2h", "Bad", "  time: 2h-1h"].join("\n"), [], palette, newId);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([expect.stringMatching(/^Line 6: a range needs min ≤ plan ≤ max/)]);
    const ok = parseWorkText(["Review", "  time: 30m-2h, plan 1h", "Prep", "  time: 1h-2h"].join("\n"), [], palette, newId);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value.map((w) => w.demand)).toEqual([
      { kind: "fixed", hours: 1, min: 0.5, max: 2 },
      { kind: "fixed", hours: 1.5, min: 1, max: 2 },
    ]);
    expect(workToText(ok.value)).toContain("  time: 30m-2h, plan 1h");
  });

  it("reads and writes essential", () => {
    const res = parseWorkText(["Life", "  essential: yes", "  Meals", "    time: 6h", "    essential: no"].join("\n"), [], palette, newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.map((w) => w.essential)).toEqual([true, false]);
    expect(workToText(res.value)).toContain("  essential: yes");
    expect(parseWorkText(["A", "  time: 1h", "  essential: maybe"].join("\n"), [], palette, newId).ok).toBe(false);
  });

  it("reads and writes finish early", () => {
    const res = parseWorkText(["Exam", "  time: 10h", "  deadline: 2026-12-21", "  finish early: 2d", "Quiz", "  time: 1h", "  finish early: 3 days"].join("\n"), [], palette, newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.map((w) => w.finishEarly)).toEqual([2, 3]);
    expect(workToText(res.value)).toContain("  finish early: 2d");
    const bad = parseWorkText(["Exam", "  time: 10h", "  finish early: soon"].join("\n"), [], palette, newId);
    expect(bad.ok).toBe(false);
  });

  it("parses every time form and keeps ids by name", () => {
    const existing = [{ id: "keep", name: "Gym", color: "#abcdef", priority: 1, demand: { kind: "fixed" as const, hours: 1 } }];
    const text = ["Exam", "  time: 40h", "  deadline: 2026-12-21", "", "gym", "  time: 3h/week", "Reading", "  time: share 2", "Chores", "  time: leftover Tue, Sat", "Math", "  time: 10 exercises x 45m + 2 mocks x 2h", "  difficulty: 1.5"].join("\n");
    const res = parseWorkText(text, existing, palette, newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const [exam, gym, reading, chores, math] = res.value;
    expect(exam.demand).toEqual({ kind: "fixed", hours: 40 });
    expect(exam.deadline).toBe("2026-12-21");
    expect(gym).toMatchObject({ id: "keep", color: "#abcdef", demand: { kind: "rate", hours: 3, per: "week" } });
    expect(reading.demand).toEqual({ kind: "share", weight: 2 });
    expect(chores.demand).toEqual({ kind: "fill", weekdays: [1, 5] });
    expect(math.demand).toMatchObject({ kind: "derived", difficulty: 1.5, volume: 1, items: [{ units: 10, label: "exercises", hoursPerUnit: 0.75 }, { units: 2, label: "mocks", hoursPerUnit: 2 }] });
  });

  it("nests parts by indentation and round-trips a tree", () => {
    const text = [
      "Estabilizar",
      "  deadline: 2026-12-21",
      "  Gizmo",
      "    time: 1h",
      "  Paleta UX",
      "    time: 3h",
      "    Atalhos",
      "      time: 30m",
      "  priority: 2",
      "Build",
      "  time: 6h",
    ].join("\n");
    const res = parseWorkText(text, [], palette, newId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const [est, gizmo, paleta, atalhos, build] = res.value;
    expect(est).toMatchObject({ name: "Estabilizar", demand: { kind: "fixed", hours: 0 }, deadline: "2026-12-21", priority: 2 });
    expect(est.parent).toBeUndefined();
    expect(gizmo.parent).toBe(est.id);
    expect(paleta.parent).toBe(est.id);
    expect(atalhos).toMatchObject({ parent: paleta.id, color: paleta.color }); // parts take the parent's colour
    expect(build.parent).toBeUndefined();
    expect(gizmo.color).toBe(est.color);
    expect(build.color).not.toBe(est.color);

    const again = parseWorkText(workToText(res.value), res.value, palette, newId);
    expect(again).toEqual({ ok: true, value: res.value });
    // parents print no time line unless they have own time
    expect(workToText(res.value).split("\n")[1]).toBe("  deadline: 2026-12-21");
  });

  it("keeps ids when parts move between parents, and reports duplicate siblings", () => {
    const first = parseWorkText("A\n  X\n    time: 1h\nB\n  time: 2h", [], palette, newId);
    if (!first.ok) throw new Error(first.errors.join());
    const x = first.value[1];
    const moved = parseWorkText("A\n  time: 1h\nB\n  X\n    time: 1h", first.value, palette, newId);
    expect(moved.ok && moved.value.find((w) => w.name === "X")).toMatchObject({ id: x.id, parent: first.value[2].id });

    const dup = parseWorkText("A\n  X\n    time: 1h\n  x\n    time: 1h", [], palette, newId);
    expect(dup.ok ? [] : dup.errors).toEqual([expect.stringMatching(/^Line 4: two items in A are called "x"/)]);
  });

  it("reads after: and in order:, and prints them back", () => {
    const text = [
      "Audit",
      "  time: 6h",
      "Stabilize",
      "  after: Audit",
      "  in order: yes",
      "  Login",
      "    time: 4h",
      "  Search",
      "    time: 5h",
      "Clients",
      "  Login",
      "    time: 4h",
      "    after: Stabilize/Login, audit",
    ].join("\n");
    const res = parseWorkText(text, [], palette, newId);
    if (!res.ok) throw new Error(res.errors.join("\n"));
    const [audit, stab, login] = res.value;
    const clientLogin = res.value[5];
    expect(stab).toMatchObject({ after: [audit.id], inOrder: true });
    expect(clientLogin.after).toEqual([login.id, audit.id]);
    const printed = workToText(res.value);
    expect(printed).toContain("    after: Stabilize/Login, Audit");
    expect(parseWorkText(printed, res.value, palette, newId)).toEqual({ ok: true, value: res.value });
  });

  it("reports unknown, ambiguous, nested and looping links", () => {
    const errs = (t: string) => {
      const r = parseWorkText(t, [], palette, newId);
      return r.ok ? [] : r.errors;
    };
    expect(errs("A\n  time: 1h\n  after: Nope")).toEqual([expect.stringMatching(/^Line 3: nothing is called "Nope"/)]);
    expect(errs("P\n  X\n    time: 1h\nQ\n  X\n    time: 1h\nR\n  time: 1h\n  after: X")).toEqual([expect.stringMatching(/^Line 9: more than one item is called "X"; write it as Parent\/X/)]);
    expect(errs("P\n  X\n    time: 1h\n    after: P")).toEqual([expect.stringMatching(/^Line 4: X can’t wait for P: one is part of the other/)]);
    expect(errs("A\n  time: 1h\n  after: B\nB\n  time: 1h\n  after: A")).toEqual([expect.stringMatching(/wait for each other/)]);
    expect(errs("A\n  time: 1h\n  in order: yes")).toEqual([expect.stringMatching(/^Line 3: in order only applies to an item with parts/)]);
  });

  it("keeps the id of a subject renamed in place", () => {
    const existing = [
      { id: "a", name: "Calculus II", color: "#111111", priority: 1, demand: { kind: "fixed" as const, hours: 1 } },
      { id: "b", name: "Physics", color: "#222222", priority: 1, demand: { kind: "fixed" as const, hours: 1 } },
    ];
    const res = parseWorkText("Calculus I\n  time: 1h\nPhysics\n  time: 1h", existing, palette, newId);
    expect(res.ok && res.value.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("reports small errors", () => {
    const res = parseWorkText(["  time: 3h", "A", "  dedline: 2026-01-01", "B", "  time: lots", "C", "  time: 5h", "  difficulty: 2", "  deadline: tomorrow", "D"].join("\n"), [], palette, newId);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      expect.stringMatching(/^Line 1: start with a name/),
      expect.stringMatching(/^Line 3: unknown key "dedline"/),
      expect.stringMatching(/^Line 2: A needs a "time:" line/),
      expect.stringMatching(/^Line 5: can't read "lots"/),
      expect.stringMatching(/^Line 8: difficulty only applies/),
      expect.stringMatching(/^Line 9: deadline must be a date/),
      expect.stringMatching(/^Line 10: D needs a "time:" line/),
    ]);
  });
});

describe("work text: when and sitting", () => {
  it("reads and prints time-of-day preferences and sittings", () => {
    let k = 0;
    const r = parseWorkText("Tutoring\n  time: 3h\n  when: evening\n  sitting: 1h30\nPrep\n  time: 2h\n  when: 18-22\n  sitting: 1h-3h", [], ["#ffffff"], () => `x${++k}`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]).toMatchObject({ when: "evening", sitting: { min: 1.5, max: 1.5 } });
    expect(r.value[1]).toMatchObject({ when: "18:00-22:00", sitting: { min: 1, max: 3 } });
    const again = parseWorkText(workToText(r.value), r.value, ["#ffffff"], () => "y");
    expect(again.ok && again.value).toEqual(r.value);
  });

  it("rejects bad values", () => {
    const r = parseWorkText("A\n  time: 1h\n  when: lunchtime\n  sitting: 3h-1h", [], ["#ffffff"], () => "z");
    expect(!r.ok && r.errors).toEqual([expect.stringMatching(/when is morning/), expect.stringMatching(/sitting is a length/)]);
  });
});
describe("work text: weekly totals and unit ranges", () => it("weekly and unit ranges round trip", () => {
  const t = "Bike\n  time: 12h-14h/week each week\n  prefer: Mon 3h, Thu 2h, Sat 5h, Sun off\n  color: #ffffff\n\nExam\n  time: 10 topics x 1h-2h + 3 papers x 3h\n  color: #ffffff";
  const r = parseWorkText(t, [], ["#ffffff"], () => Math.random().toString(36).slice(2));
  if (!r.ok) throw new Error(r.errors.join("; "));
  expect(r.value[0].demand).toEqual({ kind: "rate", hours: 13, per: "week", each: true, min: 12, max: 14 });
  expect(r.value[0].prefer).toEqual([{ weekday: 0, hours: 3 }, { weekday: 3, hours: 2 }, { weekday: 5, hours: 5 }, { weekday: 6, hours: 0 }]);
  expect(r.value[1].demand).toMatchObject({ kind: "derived", items: [{ hoursPerUnit: 1.5, minPerUnit: 1, maxPerUnit: 2 }, { hoursPerUnit: 3 }] });
  expect(workToText(r.value)).toBe(t);
}));
describe("work text: a project's progress animation", () => {
  const read = (t: string) => parseWorkText(t, [], ["#ffffff"], () => "x");
  it("goes there and back, one from a newer app too", () => {
    for (const word of ["car", "space-ship"]) {
      const t = `Thesis\n  time: 3h\n  animation: ${word}\n  color: #ffffff`;
      const r = read(t);
      expect(r.ok && r.value[0].animation).toBe(word);
      expect(r.ok && workToText(r.value)).toBe(t);
    }
    const none = read("Thesis\n  time: 3h\n  animation: none");
    expect(none.ok && none.value[0]).not.toHaveProperty("animation");
  });
  it("is one word", () => {
    const r = read("Thesis\n  time: 3h\n  animation: two cars");
    expect(!r.ok && r.errors).toEqual([expect.stringMatching(/animation takes one word/)]);
  });
});
