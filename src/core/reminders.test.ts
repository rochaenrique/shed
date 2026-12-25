import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { entry, viewLog, type LogEntry } from "./log";
import { doneToday, nextDue, remindersOn, reminderMinutes, reminderStreak, tickRef, toggleDoneToday, withoutReminders } from "./reminders";
import { occurrences, parseRepeat, repeatText } from "./repeat";
import { readStop, stopOf, stopText } from "./repeat-stop";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput, type Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { parseWorkText, workToText } from "./text-format";

const START = "2026-12-07"; // a Monday
const task = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 2 }, ...extra }) as Work;
const plan = (work: Work[]): PlanInput => ({ ...emptyPlan(START), work });
const on = (p: PlanInput, date: string, log: LogEntry[] = []) => remindersOn(p, date, viewLog(log)).map((r) => `${r.work.id}${r.late ? " (late)" : ""}`);

describe("weekday repeats", () => {
  it("reads and writes weekdays", () => {
    expect(parseRepeat("every mon, wed")).toEqual({ every: 7, window: 0, weekdays: [0, 2] });
    expect(parseRepeat("lunes y miércoles")).toEqual({ every: 7, window: 0, weekdays: [0, 2] });
    expect(parseRepeat("weekdays")).toMatchObject({ weekdays: [0, 1, 2, 3, 4] });
    expect(parseRepeat("every 10 days")).toEqual({ every: 10 });
    expect(repeatText({ every: 7, weekdays: [0, 2] })).toBe("every Mon, Wed");
    expect(repeatText({ every: 14, weekdays: [4] })).toBe("every Fri, every 2 weeks");
  });

  it("happens on those weekdays, every N weeks", () => {
    expect(occurrences({ every: 7, weekdays: [0, 2] }, START, "2026-12-16")).toEqual(["2026-12-07", "2026-12-09", "2026-12-14", "2026-12-16"]);
    expect(occurrences({ every: 14, weekdays: [0] }, START, "2026-12-31")).toEqual(["2026-12-07", "2026-12-21"]);
  });
});

describe("reminders in Today", () => {
  const aligners = task("aligners", { reminder: {}, repeat: { every: 10 }, start: "2026-12-05" });

  it("a repeating one is due on its day and stays until ticked or the next one", () => {
    const p = plan([aligners]);
    expect(on(p, "2026-12-05")).toEqual(["aligners"]);
    expect(on(p, "2026-12-08")).toEqual(["aligners (late)"]);
    expect(on(p, "2026-12-08", [entry({ kind: "tick", ref: tickRef("aligners"), date: "2026-12-06" })])).toEqual([]);
    expect(on(p, "2026-12-15")).toEqual(["aligners"]); // the next one
    expect(on(p, "2026-12-04")).toEqual([]); // before it starts
  });

  it("a one-off is due from its day until done; one that waits shows once that's done", () => {
    const p = plan([task("call", { reminder: {}, start: "2026-12-08" }), task("work"), task("tell", { reminder: {}, after: ["work"] })]);
    expect(on(p, "2026-12-07")).toEqual([]);
    expect(on(p, "2026-12-09")).toEqual(["call (late)"]);
    expect(on(p, "2026-12-09", [entry({ kind: "done", workId: "call", date: "2026-12-09" })])).toEqual([]);
    const done = [entry({ kind: "done", workId: "work", date: "2026-12-08" })];
    expect(on(p, "2026-12-07", done)).toEqual(["tell"]);
  });

  it("ticked ones come last, whatever their day or name", () => {
    const p = plan([task("a-late", { reminder: {}, start: "2026-12-07" }), task("b", { reminder: {}, start: "2026-12-08" }), task("c", { reminder: {}, start: "2026-12-08" })]);
    const log = [entry({ kind: "done", workId: "a-late", date: "2026-12-08" })];
    expect(remindersOn(p, "2026-12-08", viewLog(log), true).map((r) => [r.work.id, r.ticked])).toEqual([["b", false], ["c", false], ["a-late", true]]);
  });

  it("minutes come off the day only on its own days", () => {
    const work = [task("floss", { reminder: { minutes: 10 }, repeat: { every: 7, weekdays: [0] } })];
    expect(reminderMinutes(work, "2026-12-07", START)).toBe(10);
    expect(reminderMinutes(work, "2026-12-08", START)).toBe(0);
  });
});

describe("the planner and reminders", () => {
  it("never plans a reminder; a task waiting for one waits for its day", async () => {
    const p = plan([task("buy", { reminder: { minutes: 0 }, start: "2026-12-10" }), task("cook", { after: ["buy"], deadline: "2026-12-11" }), task("aligners", { reminder: {}, repeat: { every: 10 } })]);
    const s = await schedule(p, createNodeSolver(), []);
    expect(s.buckets.map((b) => b.id)).toEqual(["cook"]);
    expect(s.days.filter((d) => d.sessions.length).every((d) => d.date >= "2026-12-10")).toBe(true);
    // once ticked, no wait
    const w = withoutReminders(p, new Map([["buy", START]])).work.find((x) => x.id === "cook")!;
    expect(w.start).toBeUndefined();
    expect(w.after).toBeUndefined();
    expect(withoutReminders(p, undefined).work.find((x) => x.id === "cook")!.start).toBe("2026-12-10");
  });
});

describe("the daily checklist becomes reminders", () => {
  it("keeps the id (so ticks count), weekdays, minutes and dates", () => {
    const p = PlanInputSchema.parse({ ...plan([]), checklist: [{ id: "c1", title: "Check webmail", minutes: 5, weekdays: [0, 1, 2, 3, 4], from: "2026-12-01" }] });
    expect(p.checklist).toEqual([]);
    expect(p.work).toEqual([expect.objectContaining({ id: "c1", name: "Check webmail", reminder: { minutes: 5 }, repeat: { every: 7, window: 0, weekdays: [0, 1, 2, 3, 4] }, start: "2026-12-01" })]);
    const old = [entry({ kind: "tick", ref: "check:c1", date: START })];
    expect(on(p, START, old)).toEqual([]);
    expect(on(p, "2026-12-08", old)).toEqual(["c1"]);
  });
});

describe("adding a reminder in one line", () => {
  it("reads 'reminder' and repeats, never goes to the inbox", async () => {
    const { parseCapture, applyCapture, isInbox } = await import("./capture");
    const c = parseCapture("Change aligners every 10 days reminder", START)!;
    expect(c).toMatchObject({ name: "Change aligners", reminder: true, repeat: { every: 10 } });
    expect(isInbox(c)).toBe(false);
    const d = plan([]);
    const w = applyCapture(d, c, () => "al", "#888", undefined, { today: START });
    expect(w).toMatchObject({ reminder: {}, repeat: { every: 10 }, start: START });
    expect(w.status).toBeUndefined();
    expect(on(d, START)).toEqual(["al"]);
    const f = parseCapture("remind me to floss 2m every mon, thu", START)!;
    expect(f).toMatchObject({ name: "floss", reminder: true, hours: 2 / 60, repeat: { weekdays: [0, 3] } });
    expect(applyCapture(plan([]), f, () => "f", "#888").reminder).toEqual({ minutes: 2 });
    // a day is not a repeat
    expect(parseCapture("Call mum on fri", START)!.repeat).toBeUndefined();
  });
});

describe("finding reminders", () => {
  it("the search word 'reminder' finds them", async () => {
    const { taskRows, matches } = await import("./task-rows");
    const rows = taskRows(plan([task("a", { reminder: {}, repeat: { every: 10 } }), task("b")]), null, [], START, { generated: true });
    expect(rows.filter((r) => matches(r, "reminder", "words", START)).map((r) => r.w.id)).toEqual(["a"]);
  });
});

describe("tidying reminders on load", () => {
  it("drops a length left from a planned task, and an 'until' equal to the start of a repeat", () => {
    const p = PlanInputSchema.parse(plan([task("al", { reminder: {}, repeat: { every: 10 }, start: "2026-12-05", deadline: "2026-12-05", demand: { kind: "fixed", hours: 0.5 } })]));
    expect(p.work[0].demand).toEqual({ kind: "fixed", hours: 0 });
    expect(p.work[0].deadline).toBeUndefined();
    const keep = PlanInputSchema.parse(plan([task("x", { reminder: {}, repeat: { every: 10 }, start: "2026-12-05", deadline: "2027-01-05" })]));
    expect(keep.work[0].deadline).toBe("2027-01-05");
  });
});

describe("done for today (Selection's button, the palette's command)", () => {
  const merge = (log: LogEntry[], add: LogEntry[]) => [...log, ...add];
  it("ticks a repeating one for the day, and takes it back; it's due again on its next day", () => {
    const daily = task("floss", { reminder: {}, repeat: { every: 1 }, demand: { kind: "fixed", hours: 0 } });
    const p = plan([daily]);
    let log = merge([], toggleDoneToday([], daily, "2026-12-08"));
    expect(doneToday(daily, "2026-12-08", viewLog(log))).toBe(true);
    expect(on(p, "2026-12-08", log)).toEqual([]);
    expect(on(p, "2026-12-09", log)).toEqual(["floss"]);
    log = merge(log, toggleDoneToday(log, daily, "2026-12-08"));
    expect(doneToday(daily, "2026-12-08", viewLog(log))).toBe(false);
    expect(on(p, "2026-12-08", log)).toEqual(["floss"]);
  });

  it("marks a one-off done, and reopens it", () => {
    const once = task("call", { reminder: {}, demand: { kind: "fixed", hours: 0 } });
    let log = toggleDoneToday([], once, "2026-12-08");
    expect(viewLog(log).done.has("call")).toBe(true);
    log = merge(log, toggleDoneToday(log, once, "2026-12-08"));
    expect(doneToday(once, "2026-12-08", viewLog(log))).toBe(false);
  });
});

describe("counted from when it's done", () => {
  const aligners = task("aligners", { reminder: { minutes: 5 }, repeat: { every: 10, fromDone: true }, start: "2026-12-08" });
  const bill = task("bill", { reminder: {}, repeat: { every: 10 }, start: "2026-12-08" });
  const p = plan([aligners, bill]);
  const tick = (w: Work, date: string) => toggleDoneToday([], w, date);

  it("the next one is N days after the tick, late or early; one on its dates doesn't move", () => {
    // 3 days late
    const late = [...tick(aligners, "2026-12-11"), ...tick(bill, "2026-12-11")];
    expect(on(p, "2026-12-11", late)).toEqual([]);
    expect(on(p, "2026-12-18", late)).toEqual(["bill"]);
    expect(on(p, "2026-12-20", late)).toEqual(["bill (late)"]);
    expect(on(p, "2026-12-21", late)).toEqual(["bill (late)", "aligners"]);
    // 2 days early: the one it was for doesn't come
    const early = tick(aligners, "2026-12-06");
    expect(on(plan([aligners]), "2026-12-08", early)).toEqual([]);
    expect(on(plan([aligners]), "2026-12-15", early)).toEqual([]);
    expect(on(plan([aligners]), "2026-12-16", early)).toEqual(["aligners"]);
  });

  it("one never ticked stays due from its day, however long, with none added on top", () => {
    expect(remindersOn(plan([aligners]), "2027-01-20", viewLog([])).map((r) => [r.due, r.late])).toEqual([["2026-12-08", true]]);
    expect(nextDue(aligners, "2027-01-20", START, new Set())).toBe("2026-12-08");
  });

  it("un-ticking puts it back; a day gone by shows as it was then", () => {
    let log = tick(aligners, "2026-12-11");
    expect(nextDue(aligners, "2026-12-11", START, viewLog(log).ticks)).toBe("2026-12-21");
    expect(on(plan([aligners]), "2026-12-10", log)).toEqual(["aligners (late)"]);
    expect(remindersOn(plan([aligners]), "2026-12-11", viewLog(log), true).map((r) => [r.due, r.ticked])).toEqual([["2026-12-08", true]]);
    log = [...log, ...toggleDoneToday(log, aligners, "2026-12-11")];
    expect(nextDue(aligners, "2026-12-11", START, viewLog(log).ticks)).toBe("2026-12-08");
    expect(on(plan([aligners]), "2026-12-11", log)).toEqual(["aligners (late)"]);
  });

  it("a start moved past the next one wins, and its last day ends it", () => {
    const log = tick(aligners, "2026-12-08");
    expect(nextDue({ ...aligners, start: "2027-01-10" }, "2026-12-09", START, viewLog(log).ticks)).toBe("2027-01-10");
    expect(nextDue({ ...aligners, deadline: "2026-12-17" }, "2026-12-09", START, viewLog(log).ticks)).toBeUndefined();
    expect(on(plan([{ ...aligners, deadline: "2026-12-17" }]), "2026-12-18", log)).toEqual([]);
  });

  it("its minutes come off the day it was ticked and the days it comes next, from today when it's late", () => {
    const off = (log: LogEntry[], today: string) => ["08", "09", "11", "18", "19", "21", "31"].filter((d) => reminderMinutes([aligners], `2026-12-${d}`, START, viewLog(log).ticks, today) > 0);
    expect(off([], START)).toEqual(["08", "18"]);
    // late: counted today, and from there
    expect(off([], "2026-12-11")).toEqual(["11", "21", "31"]);
    // ticking it on that day changes no day's hours
    expect(off(tick(aligners, "2026-12-11"), "2026-12-11")).toEqual(["11", "21", "31"]);
    expect(off(tick(aligners, "2026-12-09"), "2026-12-11")).toEqual(["09", "19"]);
  });

  it("the plan's days have it off where it now falls", async () => {
    const one = plan([aligners, task("work")]);
    const hours = async (log: LogEntry[]) => {
      const s = await schedule(one, createNodeSolver(), log, { now: { date: "2026-12-11", minute: 0 } });
      return ["2026-12-18", "2026-12-19", "2026-12-21"].map((d) => s.days.find((x) => x.date === d)!.capacity);
    };
    const [a18, a19, a21] = await hours(tick(aligners, "2026-12-09"));
    const [b18, b19, b21] = await hours(tick(aligners, "2026-12-11"));
    expect(a18).toBeCloseTo(b18);
    expect(b19 - a19).toBeCloseTo(5 / 60);
    expect(a21 - b21).toBeCloseTo(5 / 60);
  });

  it("the streak goes on while it's ticked before another would have come", () => {
    const of = (days: string[], today: string) => reminderStreak(aligners, "2026-12-01", today, START, viewLog(days.flatMap((d) => tick(aligners, d))));
    expect(of(["2026-12-09", "2026-12-20"], "2026-12-22")).toEqual({ due: 2, ticked: 2, streak: 2 });
    // due again and waiting
    expect(of(["2026-12-09"], "2026-12-25")).toEqual({ due: 2, ticked: 1, streak: 0 });
    // 11 days late: a new streak
    expect(of(["2026-12-09", "2026-12-30"], "2026-12-31")).toEqual({ due: 2, ticked: 2, streak: 1 });
  });

  it("is read and written as text, in English and Spanish, and only on a reminder every N days", () => {
    const r = { every: 10, fromDone: true };
    expect(repeatText(r)).toBe("every 10 days, from when it's done");
    for (const t of [repeatText(r), "every 10 days from done", "every 10 days, from when it’s ticked", "every 10 days after it's done", "cada 10 días desde que lo hago", "cada 10 dias, desde que esté hecho"]) expect(parseRepeat(t)).toEqual(r);
    expect(parseRepeat("every mon, thu from done")).toMatch(/Weekdays stay/);
    const both = [aligners, bill].map((w) => ({ ...w, color: "#888888" }));
    const back = parseWorkText(workToText(both), both, ["#888888"], () => "n");
    expect(back).toMatchObject({ ok: true, value: [{ id: "aligners", repeat: r }, { id: "bill", repeat: { every: 10 } }] });
    expect(parseWorkText("Water\n  time: 1h\n  repeat: every 10 days, from when it's done", [], ["#888"], () => "n")).toMatchObject({ ok: false, errors: [expect.stringMatching(/only a reminder/)] });
  });

  it("quick add: 'every 10 days from done' is a reminder; made a task, it stays on its dates", async () => {
    const { parseCapture, applyCapture, describeCapture } = await import("./capture");
    for (const t of ["Change aligners every 10 days from done", "Change aligners every 10 days from when it's done reminder", "Change aligners cada 10 días desde que lo hago"])
      expect(parseCapture(t, START), t).toMatchObject({ name: "Change aligners", reminder: true, repeat: { every: 10, fromDone: true } });
    const c = parseCapture("Change aligners every 10 days from done", START)!;
    expect(describeCapture(c)).toContain("from when it's done");
    expect(applyCapture(plan([]), c, () => "al", "#888", undefined, { today: START }).repeat).toEqual({ every: 10, fromDone: true });
    expect(applyCapture(plan([]), { ...c, reminder: false }, () => "al", "#888", undefined, { today: START }).repeat).toEqual({ every: 10 });
    expect(parseCapture("Change aligners every 10 days reminder", START)!.repeat).toEqual({ every: 10 });
  });

  it("stops on a day, not after a number of times", () => {
    const ctx = { planStart: START, today: START, readDay: () => "2027-01-14" };
    expect(readStop("at Jan 14", aligners, ctx)).toMatchObject({ ok: true, stop: { deadline: "2027-01-14" } });
    expect(readStop("after 5", aligners, ctx)).toMatchObject({ ok: false });
    expect(stopText(stopOf({ ...aligners, deadline: "2027-01-14" }, START))).toBe("none due after Thu Jan 14");
  });
});
