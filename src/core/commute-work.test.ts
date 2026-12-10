import { describe, expect, it } from "vitest";
import { compileCapacity } from "./compile";
import { layDay, workingLabel } from "./events";
import { emptyPlan } from "./examples";
import { parsePlacesText, placesToText } from "./places";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { parseWorkText, workToText } from "./text-format";

const solver = createNodeSolver();
const THU = "2026-12-03";

// a class at uni 09:00–15:00: the commute there 08:00–09:00, back 15:00–16:00; you work 17:00–19:00
function plan(work: Work[] = []): PlanInput {
  const p = emptyPlan(THU);
  p.horizon.end = THU;
  p.places = [{ name: "home", home: true }, { name: "uni" }];
  p.travel = [{ a: "uni", b: "home", minutes: 60 }];
  p.commuteWork = [{ from: "uni", to: "home", minutes: 30 }];
  p.events = [{ id: "c", title: "Class", category: "class", weekdays: [3], start: "09:00", end: "15:00", place: "uni" }];
  p.capacity.exceptions = [{ id: "w", from: THU, to: THU, op: "windows", value: 0, windows: ["17:00-19:00"], label: "" }];
  p.modifiers.minSession = 0.25;
  p.work = work;
  return p;
}
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#fff", demand: { kind: "fixed", hours }, deadline: THU, ...extra });
const ON_THE_WAY = { commutes: [{ from: "uni", to: "home" }] };

async function day(p: PlanInput) {
  const s = await schedule(p, solver);
  const d = s.days[0];
  const of = (id: string) => {
    const b = s.buckets.findIndex((x) => x.id === id);
    return { hours: s.alloc[b][0], sessions: d.sessions.filter((x) => x.bucketIndex === b).map((x) => [x.start * 60, (x.start + x.duration) * 60]) };
  };
  return { s, d, of };
}

describe("work on a commute", () => {
  it("the trip home gives 30m of work at its start, counted in the day", () => {
    const [d] = compileCapacity(plan());
    expect(d.concrete).toBe(2.5);
    expect(d.commutePools).toEqual([{ from: "uni", to: "home", span: [15 * 60, 15 * 60 + 30], hours: 0.5 }]);
    // the other way has none
    expect(d.commutePools?.some((x) => x.from === "home")).toBe(false);
    const back = layDay(plan(), THU).commutes.find((c) => c.commute?.from === "uni")!;
    expect(workingLabel(back)).toBe("working 30m");
  });

  it("only tasks allowed on that commute get it", async () => {
    // B can't be done on the way: 2h at most, though the day has 2h30
    const { of } = await day(plan([task("B", 4)]));
    expect(of("B").hours).toBe(2);
    expect(of("B").sessions.every(([a]) => a >= 17 * 60)).toBe(true);
  });

  it("an allowed task takes the trip's 30m; the rest of the day is for everything", async () => {
    const { of } = await day(plan([task("A", 4, ON_THE_WAY), task("B", 4)]));
    expect(of("A").hours + of("B").hours).toBe(2.5);
    expect(of("A").sessions).toContainEqual([15 * 60, 15 * 60 + 30]);
    // B is never on the train
    expect(of("B").sessions.every(([a, b]) => b <= 15 * 60 || a >= 15 * 60 + 30)).toBe(true);
  });

  it("only that direction: a task allowed home → uni doesn't get the trip back", async () => {
    const { of } = await day(plan([task("A", 4, { commutes: [{ from: "home", to: "uni" }] })]));
    expect(of("A").hours).toBe(2);
  });

  it("a task whose sessions can't be shorter than the time on the train doesn't get it", async () => {
    const { of } = await day(plan([task("A", 4, { ...ON_THE_WAY, minSession: 1 })]));
    expect(of("A").hours).toBe(2);
  });

  it("a task at home can still be done on a commute it's allowed on", async () => {
    const { of } = await day(plan([task("A", 4, { ...ON_THE_WAY, places: ["home"] })]));
    expect(of("A").hours).toBe(2.5);
    expect(of("A").sessions).toContainEqual([15 * 60, 15 * 60 + 30]);
  });
});

describe("commutes in text", () => {
  it("Places: one way, both ways, and on a travel line", () => {
    const one = parsePlacesText(["home (home)", "uni", "uni - home: 1h", "uni -> home: work 30m"].join("\n"));
    expect(one.ok && one.value.commuteWork).toEqual([{ from: "uni", to: "home", minutes: 30 }]);
    const both = parsePlacesText(["home (home)", "uni", "uni - home: 1h, work 45m"].join("\n"));
    expect(both.ok && both.value.commuteWork).toEqual([
      { from: "uni", to: "home", minutes: 45 },
      { from: "home", to: "uni", minutes: 45 },
    ]);
    expect(both.ok && both.value.travel).toEqual([{ a: "uni", b: "home", minutes: 60 }]);
    if (!one.ok || !both.ok) return;
    expect(placesToText(one.value)).toContain("uni -> home: work 30m");
    expect(placesToText(both.value)).toContain("uni - home: work 45m");
    expect(parsePlacesText(placesToText(both.value))).toEqual(both);
    const bad = parsePlacesText(["home (home)", "uni -> gym: work 30m"].join("\n"));
    expect(bad.ok).toBe(false);
  });

  it("a task's at: takes commutes like places", () => {
    let n = 0;
    const res = parseWorkText(["Flashcards", "  time: 2h", "  at: home or uni - home", "Reading", "  time: 1h", "  at: uni -> home"].join("\n"), [], ["#fff"], () => `w${++n}`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value[0].places).toEqual(["home"]);
    expect(res.value[0].commutes).toEqual([
      { from: "uni", to: "home" },
      { from: "home", to: "uni" },
    ]);
    expect(res.value[1].places).toBeUndefined();
    expect(res.value[1].commutes).toEqual([{ from: "uni", to: "home" }]);
    const text = workToText(res.value);
    expect(text).toContain("  at: home or uni - home");
    expect(text).toContain("  at: uni -> home");
  });
});
