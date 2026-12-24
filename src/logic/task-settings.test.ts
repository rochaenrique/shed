import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput, Work } from "@/core/schema";
import { dueBefore, deadlineNotes, knowTheDay, onlyWhile, reminderSettings, setHowOften, setOnCommute, setReminder, setTimeRange, setWhen, toggleOnlyWhile, togglePlace, whenOf, whereItCanBe } from "./task-settings";

const TODAY = "2026-12-08";
const task = (o: Partial<Work> = {}): Work => ({ id: "t", name: "Essay", color: "#888", demand: { kind: "fixed", hours: 2 }, ...o });
const plan = (o: Partial<PlanInput> = {}): PlanInput => ({ ...emptyPlan(TODAY), horizon: { start: TODAY, end: "2027-02-28" }, work: [task()], ...o });

describe("when a task happens", () => {
  it("planned, at a set time (its deadline's day), or picked later, keeping what is known", () => {
    const w = task({ deadline: "2026-12-11" });
    expect(whenOf(w)).toBe("plan");
    setWhen(w, "set", TODAY);
    expect(w.setTime).toEqual({ date: "2026-12-11", start: "17:00" });
    expect(whenOf(w)).toBe("set");
    setWhen(w, "later", TODAY);
    expect(w.setTime).toEqual({ date: "2026-12-11" });
    expect(whenOf(w)).toBe("later");
    knowTheDay(w, false, TODAY);
    expect(w.setTime).toEqual({});
    setWhen(w, "plan", TODAY);
    expect("setTime" in w).toBe(false);
  });

  it("a range of time is also the task's length", () => {
    const w = task({ setTime: { date: TODAY, start: "17:00" } });
    setTimeRange(w, { start: 600, end: 680 });
    expect(w.setTime).toEqual({ date: TODAY, start: "10:00" });
    expect(w.demand).toEqual({ kind: "fixed", hours: 1.33 });
  });
});

describe("where, and on which days", () => {
  it("a place or a commute more or less; the last one gone leaves none", () => {
    const p = plan({ places: [{ name: "Home", home: true }, { name: "Uni" }], commuteWork: [{ from: "Home", to: "Uni", minutes: 30 }] } as unknown as Partial<PlanInput>);
    const w = p.work[0];
    expect(whereItCanBe(w, plan())).toBeNull();
    togglePlace(w, "Uni", p);
    setOnCommute(w, { from: "Home", to: "Uni" }, true);
    const at = whereItCanBe(w, p)!;
    expect(at.places.map((x) => [x.name, x.on])).toEqual([["Home", false], ["Uni", true]]);
    expect(at.commutes).toEqual([{ from: "Home", to: "Uni", on: true, time: "30m" }]);
    expect(at.notes).toEqual(["At Uni, and on the way Home → Uni.", "Commutes are added for its set time or fixed blocks."]);
    togglePlace(w, "Uni", p);
    setOnCommute(w, { from: "Home", to: "Uni" }, false);
    expect("places" in w || "commutes" in w).toBe(false);
  });

  it("a routine more starts from what the project says", () => {
    const p = plan({ routines: [{ id: "brazil", name: "Brazil" }], work: [task({ id: "p", where: ["Brazil"] }), task({ parent: "p" })] });
    const w = p.work[1];
    const it = onlyWhile(w, p);
    expect(it.says).toBe("Only on Brazil days (from its project).");
    expect(it.routines.map((r) => r.on)).toEqual([false, true]);
    toggleOnlyWhile(w, it.routines[0].name, it.from);
    expect(w.where).toEqual(["Brazil", it.routines[0].name]);
  });
});

it("a deadline the day before the project's exam: offered until it follows it", () => {
  const p = plan({ markers: [{ id: "x", date: "2026-12-20", title: "Calculus exam", kind: "exam", projectId: "p" }], work: [task({ id: "p", name: "Calculus" }), task({ parent: "p" })] });
  const w = p.work[1];
  const { beforeExam, follows } = deadlineNotes(w, p, TODAY);
  expect(beforeExam!.label).toBe("Due before Calculus exam · Dec 20");
  expect(follows).toBeNull();
  dueBefore(w, beforeExam!);
  expect(w.deadline).toBe("2026-12-19");
  expect(deadlineNotes(w, p, TODAY)).toMatchObject({ beforeExam: null, follows: "the day before Calculus exam" });
});

describe("a reminder", () => {
  it("takes the due date as its day and drops what only planning uses; back, it has an hour again", () => {
    const w = task({ deadline: "2026-12-11", status: "inbox", setTime: {} });
    setReminder(w, true, TODAY);
    expect(w).toEqual({ id: "t", name: "Essay", color: "#888", demand: { kind: "fixed", hours: 0 }, reminder: {}, start: "2026-12-11" });
    setReminder(w, false, TODAY);
    expect(w.reminder).toBeUndefined();
    expect(w.demand).toEqual({ kind: "fixed", hours: 1 });
  });

  it("how often it comes, and when the next one is", () => {
    const w = task({ reminder: {}, demand: { kind: "fixed", hours: 0 } });
    const says = () => reminderSettings(w, plan({ work: [w] }), TODAY, new Set());
    expect(says()).toMatchObject({ how: "once", next: null });
    setHowOften(w, "weekdays", TODAY);
    expect(w).toMatchObject({ repeat: { every: 7, window: 0, weekdays: [1] }, start: TODAY });
    expect(says()).toMatchObject({ how: "weekdays", next: "next today" });
    setHowOften(w, "days", TODAY);
    expect(w.repeat).toEqual({ every: 7 });
  });
});
