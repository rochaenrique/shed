import { describe, expect, it } from "vitest";
import type { LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { dayPlan } from "@/test/day-plan";
import { demandAs, roundedUp, setInRange, setRanged } from "./demand";
import { answerQuestion, openQuestion } from "./questions";
import { unfix } from "./task-edits";
import { splitByProject } from "./task-projects";
import { stopWaitingFor, waitChoices, waitedFor } from "./waits-for";
import { clearSessionRules, hasSessionRules, heldAndLogged, setRepeatWindow, setSitting, unfixAll } from "./work-details";

const task = (more: Partial<Work> = {}): Work => ({ id: "t", name: "Notes (SO, IRM)", color: "#888", demand: { kind: "fixed", hours: 4 }, ...more });
const TODAY = "2026-12-08";

describe("a task's details", () => {
  it("keeps at least ≤ plan ≤ at most whichever changes", () => {
    const b = task();
    setRanged(b, true);
    expect(b.demand).toEqual({ kind: "fixed", hours: 4, min: 2, max: 8 });
    setInRange(b, "min", 9);
    expect(b.demand).toEqual({ kind: "fixed", hours: 9, min: 9, max: 9 });
    setInRange(b, "hours", 3);
    expect(b.demand).toEqual({ kind: "fixed", hours: 3, min: 3, max: 9 });
    // below "at least": the number just typed holds, and the others come down to it
    setInRange(b, "min", 9);
    setInRange(b, "max", 3);
    expect(b.demand).toEqual({ kind: "fixed", hours: 3, min: 3, max: 3 });
    setRanged(b, false);
    expect(b.demand).toEqual({ kind: "fixed", hours: 3 });
  });

  it("carries the hours over to another kind of time, and says what 15-minute slots make of them", () => {
    expect(demandAs("fixed", { kind: "derived", items: [{ id: "i", label: "Topics", units: 3, hoursPerUnit: 2 }], difficulty: 1, volume: 1 })).toEqual({ kind: "fixed", hours: 6 });
    // spare time has no hours to carry: a start, and none for a group
    expect(demandAs("fixed", { kind: "share", weight: 1 })).toEqual({ kind: "fixed", hours: 10 });
    expect(demandAs("fixed", { kind: "share", weight: 1 }, true)).toEqual({ kind: "fixed", hours: 0 });
    expect(roundedUp({ kind: "fixed", hours: 1.1 })).toBe(1.25);
    expect(roundedUp({ kind: "fixed", hours: 1.25 })).toBeNull();
  });

  it("changes its repeat's window and its session rules", () => {
    const b = task({ repeat: { every: 3 }, sitting: { min: 1, max: 2 }, when: "morning" });
    setRepeatWindow(b, "within");
    expect(b.repeat).toEqual({ every: 3, window: 2 });
    setRepeatWindow(b, "next");
    expect(b.repeat).toEqual({ every: 3 });
    setSitting(b, "min", 3);
    expect(b.sitting).toEqual({ min: 3, max: 3 });
    setSitting(b, "max", 1);
    expect(b.sitting).toEqual({ min: 1, max: 1 });
    clearSessionRules(b);
    expect(hasSessionRules(b)).toBe(false);
  });

  it("lists its fixed blocks and its logged time, and lets go of them, but not of a range's", () => {
    const d: PlanInput = {
      ...dayPlan(),
      locks: [
        { workId: "t", date: "2026-12-10", hours: 1, start: "10:00" },
        { workId: "t", date: TODAY, hours: 0 },
        { workId: "t", date: "2026-12-09", hours: 1, start: "09:00", slot: "r" },
        { workId: "t", date: TODAY, hours: 1, start: "12:00" },
      ],
      slots: [{ id: "r", date: "2026-12-09", start: "09:00", end: "10:00", kind: "focus", tasks: [{ workId: "t" }] }],
    };
    const log: LogEntry[] = [{ id: "c", at: 1, kind: "checkin", workId: "t", date: "2026-12-07", hours: 2, block: "day" }];
    const { pins, logged } = heldAndLogged(d.locks, log, "t");
    expect(pins.map((p) => p.i)).toEqual([0, 2, 3]);
    expect(logged.map((a) => a.hours)).toEqual([2]);
    unfix(d, d.locks[3], TODAY);
    expect(d.replanFrom).toBe(TODAY);
    unfixAll(d, "t");
    expect(d.locks.map((l) => l.slot)).toEqual(["r"]);
    unfix(d, d.locks[0], TODAY);
    expect(d.locks).toEqual([]);
    expect(d.slots).toBeUndefined();
  });

  it("offers to wait for tasks and whole projects, never for what would make a loop", () => {
    const plan = dayPlan();
    const letters = plan.work.find((x) => x.id === "letters")!;
    expect(waitedFor(plan.work, letters)).toMatchObject([{ id: "taxes" }]);
    const ids = (w: Work) => waitChoices(plan, w, [], TODAY).map((r) => r.w.id);
    // letters waits for taxes: it can be taken back there, and taxes can't wait for letters
    expect(ids(letters)).toContain("taxes");
    expect(ids(letters)).not.toContain("letters");
    expect(ids(letters)).not.toContain("admin");
    expect(ids(plan.work.find((x) => x.id === "taxes")!)).not.toContain("letters");
    expect(ids(plan.work.find((x) => x.id === "proposal")!)).toContain("admin");
    const b = structuredClone(letters);
    stopWaitingFor(b, "taxes");
    expect("after" in b).toBe(false);
  });

  it("splits a task over the projects in its name, once it's confirmed", async () => {
    const d: PlanInput = { ...dayPlan(), work: [task()] };
    let asked = "";
    const split = () => splitByProject(d.work[0], { inputs: structuredClone(d), log: [], ask: async (o) => ((asked = o.fields[0].value), [o.fields[0].value]), update: (m) => void m(d), record: () => {} });
    let going = split();
    await Promise.resolve();
    await Promise.resolve();
    expect(asked).toBe("SO, IRM");
    expect(openQuestion()?.message).toBe("SO: 2h\nIRM: 2h");
    answerQuestion(false);
    await going;
    expect(d.work).toHaveLength(1);
    going = split();
    await Promise.resolve();
    await Promise.resolve();
    answerQuestion(true);
    await going;
    expect(d.work.filter((x) => x.name === "Notes").map((x) => x.demand)).toEqual([{ kind: "fixed", hours: 2 }, { kind: "fixed", hours: 2 }]);
  });
});
