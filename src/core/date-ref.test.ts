import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { readDateRef, readFieldRef, refDate, refText, refWriter, resolveDateRefs, setDay, suggestRefs, type RefContext } from "./date-ref";
import { emptyPlan } from "./examples";
import { deadlineOf } from "./markers";
import { parsePlanText, planToText } from "./plan-text";
import { overdueWork } from "./review";
import { schedule } from "./schedule";
import { PlanInputSchema, type DateRef, type PlanInput, type Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { taskRows } from "./task-rows";
import { editResolved } from "./horizon";
import { EXAMPLES } from "./examples";

const START = "2026-12-07"; // Monday
const TODAY = "2026-12-08";
let n = 0;
const newId = () => `r${++n}`;
const task = (id: string, name: string, extra: Partial<Work> = {}): Work => ({ id, name, color: "#60a5fa", demand: { kind: "fixed", hours: 2 }, ...extra });

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2027-01-31";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.markers = [
    { id: "exam", date: "2026-12-20", title: "Calculus exam", kind: "exam" },
    { id: "mock", date: "2026-12-15", title: "Mock test", kind: "other" },
    { id: "ex2", date: "2026-12-22", title: "Calculus exam retake", kind: "exam" },
  ];
  p.events = [
    { id: "lab", title: "Lab", category: "class", start: "10:00", end: "12:00", weekdays: [0], from: "2026-12-07" },
    { id: "final", title: "Physics final", category: "exam", start: "18:00", end: "20:00", date: "2026-12-18" },
    { id: "mock-ev", title: "Mock test", category: "", start: "10:00", end: "11:00", date: "2026-12-16" },
  ];
  p.work = [
    task("essay", "Essay", { deadline: "2026-12-30" }),
    task("calc", "Calculus"),
    task("calc/mid", "Midterm", { parent: "calc", deadline: "2026-12-24", start: "2026-12-10" }),
    task("phys/mid", "Midterm", { deadline: "2026-12-26" }),
    task("nodate", "Someday"),
  ];
  patch(p);
  return p;
}
const ctx = (p: PlanInput, extra: Partial<RefContext> = {}): RefContext => ({ input: p, today: TODAY, ...extra });
const read = (t: string, p = plan(), extra: Partial<RefContext> = {}) => readDateRef(t, ctx(p, extra));
const refOfText = (t: string, p = plan()) => {
  const r = read(t, p);
  return r.ok ? r.ref : r.error;
};

describe("reading a date", () => {
  it("plain dates read as they do in the date fields (no reference)", () => {
    for (const [t, d] of [
      ["2026-12-20", "2026-12-20"],
      ["tomorrow", "2026-12-09"],
      ["fri", "2026-12-11"],
    ] as const) {
      const r = read(t);
      expect(r.ok && r.date, t).toBe(d);
      expect(r.ok && r.ref).toBeFalsy();
    }
  });
  it("a plain date with arithmetic stays a plain date", () => {
    const a = read("2026-12-20 - 2 days");
    expect(a.ok && a.date).toBe("2026-12-18");
    const b = read("tomorrow + 1 week");
    expect(b.ok && b.date).toBe("2026-12-16");
    const c = read("2026-12-20 + 2w");
    expect(c.ok && c.date).toBe("2027-01-03");
  });

  it("a marker by its name, exactly or by a unique start", () => {
        expect(refOfText("calculus exam")).toEqual({ kind: "marker", id: "exam" });
    expect(refOfText("CALCULUS EXAM")).toEqual({ kind: "marker", id: "exam" });
    expect(refOfText("the day before calculus exam")).toEqual({ kind: "marker", id: "exam", days: -1 });
    expect(refOfText("the day before physics")).toEqual({ kind: "event", id: "final", days: -1 });
  });

  it("the offsets: before, after, weeks, plus and minus", () => {
    expect(refOfText("the day after Physics final")).toEqual({ kind: "event", id: "final", days: 1 });
    expect(refOfText("day before Physics final")).toEqual({ kind: "event", id: "final", days: -1 });
    expect(refOfText("2 days before Physics final")).toEqual({ kind: "event", id: "final", days: -2 });
    expect(refOfText("3d after Physics final")).toEqual({ kind: "event", id: "final", days: 3 });
    expect(refOfText("a week before Physics final")).toEqual({ kind: "event", id: "final", days: -7 });
    expect(refOfText("2 weeks after Physics final")).toEqual({ kind: "event", id: "final", days: 14 });
    expect(refOfText("Physics final + 1 week")).toEqual({ kind: "event", id: "final", days: 7 });
    expect(refOfText("Physics final - 2 days")).toEqual({ kind: "event", id: "final", days: -2 });
    expect(refOfText("Physics final-2d")).toEqual({ kind: "event", id: "final", days: -2 });
    expect(refOfText("Physics final + 2")).toEqual({ kind: "event", id: "final", days: 2 });
    expect(refOfText("(Physics final + 1 week) - 1 day")).toEqual({ kind: "event", id: "final", days: 6 });
    expect(refOfText("the day before Physics final + 1 week")).toEqual({ kind: "event", id: "final", days: 6 });
    expect(refOfText("Physics final + 1 day - 1 day")).toEqual({ kind: "event", id: "final" });
  });

  it("a task's end and start", () => {
    expect(refOfText("Essay")).toEqual({ kind: "task", id: "essay" });
    expect(refOfText("Essay's deadline")).toEqual({ kind: "task", id: "essay" });
    expect(refOfText("Essay due")).toEqual({ kind: "task", id: "essay" });
    expect(refOfText("end of Essay")).toEqual({ kind: "task", id: "essay" });
    expect(refOfText("the last day of Essay")).toEqual({ kind: "task", id: "essay" });
    expect(refOfText("start of Essay")).toEqual({ kind: "task", id: "essay", edge: "start" });
    expect(refOfText("Essay's start")).toEqual({ kind: "task", id: "essay", edge: "start" });
    expect(refOfText("first day of Essay")).toEqual({ kind: "task", id: "essay", edge: "start" });
    expect(refOfText("Essay + 1 week")).toEqual({ kind: "task", id: "essay", days: 7 });
    expect(refOfText("the day before end of Essay")).toEqual({ kind: "task", id: "essay", days: -1 });
    expect(refOfText("Exam's deadline", plan())).toMatch(/Nothing is called|could be|exam/i);
    expect(refOfText("Calculus exam's deadline")).toEqual({ kind: "marker", id: "exam" });
    expect(refOfText("Calculus exam due")).toEqual({ kind: "marker", id: "exam" });
  });

  it("an occurrence of an event", () => {
    expect(refOfText("Lab on 2026-12-14")).toEqual({ kind: "event", id: "lab", on: "2026-12-14" });
    expect(refOfText("the day before Lab on 2026-12-14")).toEqual({ kind: "event", id: "lab", on: "2026-12-14", days: -1 });
    expect(refOfText("Lab")).toEqual({ kind: "event", id: "lab" });
  });

  it("this event, only where one is open", () => {
    const r = readDateRef("the day before this event", ctx(plan(), { self: { id: "final" } }));
    expect(r.ok && r.ref).toEqual({ kind: "event", id: "final", days: -1 });
    const on = readDateRef("this event", ctx(plan(), { self: { id: "lab", on: "2026-12-14" } }));
    expect(on.ok && on.ref).toEqual({ kind: "event", id: "lab", on: "2026-12-14" });
    const none = read("this event");
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.error).toMatch(/where an event is open/);
  });

  it("a name two things answer to is an error naming them, never a guess", () => {
    const a = read("Mock test");
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error).toMatch(/marker and a?\s?event|marker .* event/);
    expect(refOfText("marker Mock test")).toEqual({ kind: "marker", id: "mock" });
    expect(refOfText("event Mock test")).toEqual({ kind: "event", id: "mock-ev" });
    expect(refOfText("the day before event Mock test")).toEqual({ kind: "event", id: "mock-ev", days: -1 });
    const b = read("Midterm");
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error).toMatch(/2 tasks are called "Midterm"/);
    expect(refOfText("Calculus/Midterm")).toEqual({ kind: "task", id: "calc/mid" });
    expect(refOfText("task@phys/mid")).toEqual({ kind: "task", id: "phys/mid" });
    const c = read("the day before calculus exam r");
    expect(c.ok && c.ref).toEqual({ kind: "marker", id: "ex2", days: -1 });
    const d = read("the day before Calc");
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error).toMatch(/could be/);
  });

  it("a missing name says so (and a bare unknown word is just not a day)", () => {
    const a = read("the day before Nothing here");
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error).toMatch(/Nothing is called "Nothing here"/);
    const b = read("blah");
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error).toBe("Not a day yet.");
  });

  it("bad input never throws", () => {
    for (const t of ["", " ", "+", "-", "the day before", "before Exam", "end of", "Exam +", "(", ")", "Exam + + 1", "Exam * 2", "Exam + Exam", "Exam - tomorrow", "2 days", "1 week", "the day before the day before Exam", "Lab on", "Lab on nonsense", "this", "x".repeat(500), "((((((((((Exam))))))))))", "\u0000", "Essay + 99999 days"]) {
      const r = read(t);
      expect(typeof r.ok, t).toBe("boolean");
    }
    expect(read("Exam * 2").ok).toBe(false);
    expect(read("2 days").ok).toBe(false);
  });
});

describe("resolving", () => {
  const dateOf = (p: PlanInput, ref: DateRef) => {
    const r = refDate(p, ref, TODAY);
    return "date" in r ? r.date : r.error;
  };
  it("marker, event, task and offsets", () => {
    const p = plan();
    expect(dateOf(p, { kind: "marker", id: "exam", days: -1 })).toBe("2026-12-19");
    expect(dateOf(p, { kind: "event", id: "final" })).toBe("2026-12-18");
    expect(dateOf(p, { kind: "task", id: "essay", days: 7 })).toBe("2027-01-06");
    expect(dateOf(p, { kind: "task", id: "calc/mid", edge: "start" })).toBe("2026-12-10");
  });
  it("a task with no deadline says so; one inherits its parent's", () => {
    expect(dateOf(plan(), { kind: "task", id: "nodate" })).toMatch(/"Someday" has no deadline/);
    const p = plan((q) => void (q.work.find((w) => w.id === "calc")!.deadline = "2026-12-23"));
    expect(dateOf(p, { kind: "task", id: "calc" })).toBe("2026-12-23");
  });
  it("a repeating event gives its next occurrence from today, or the one asked for; a cancelled one gives the next, with a warning", () => {
    const p = plan();
    expect(dateOf(p, { kind: "event", id: "lab" })).toBe("2026-12-14"); // today is Tue 8: next Monday
    expect(dateOf(p, { kind: "event", id: "lab", on: "2026-12-21" })).toBe("2026-12-21");
    p.eventChanges = [{ id: "c1", eventId: "lab", date: "2026-12-14", cancel: true }];
    expect(dateOf(p, { kind: "event", id: "lab" })).toBe("2026-12-21");
    const r = refDate(p, { kind: "event", id: "lab", on: "2026-12-14" }, TODAY);
    expect("date" in r && r.date).toBe("2026-12-21");
  });
  it("an occurrence asked for must be one; a one-off is followed to its new day", () => {
    const p = plan();
    expect(refDate(p, { kind: "event", id: "lab", on: "2026-12-16" }, TODAY)).toEqual({ error: `"Lab" doesn't happen on Dec 16.` });
    p.events[1].date = "2026-12-19";
    expect(dateOf(p, { kind: "event", id: "final", on: "2026-12-18" })).toBe("2026-12-19");
  });
  it("the next one is not on a holiday, nor on a day another routine covers or pauses it", () => {
    const p = plan();
    p.holidays = [{ id: "h", from: "2026-12-14", to: "2026-12-20", categories: ["class"], label: "Break" }];
    expect(dateOf(p, { kind: "event", id: "lab" })).toBe("2026-12-21");
    // replaced on a holiday, it still happens
    p.eventChanges = [{ id: "c1", eventId: "lab", date: "2026-12-14", title: "Lab test" }];
    expect(dateOf(p, { kind: "event", id: "lab" })).toBe("2026-12-14");
    const q = plan();
    q.routines = [{ id: "trip", name: "Trip", pauses: ["class"] }];
    q.ranges = [{ id: "r", routine: "trip", from: "2026-12-12", to: "2026-12-22" }];
    expect(dateOf(q, { kind: "event", id: "lab" })).toBe("2026-12-28");
    q.events[0].routine = "trip";
    q.routines[0].pauses = [];
    expect(dateOf(q, { kind: "event", id: "lab" })).toBe("2026-12-14");
    expect(refDate(q, { kind: "event", id: "lab" }, "2026-12-22")).toHaveProperty("error");
  });
  it("a moved occurrence is where it moved to", () => {
    const p = plan();
    p.eventChanges = [{ id: "c1", eventId: "lab", date: "2026-12-14", day: "2026-12-16" }];
    expect(dateOf(p, { kind: "event", id: "lab" })).toBe("2026-12-16");
  });

  it("fills deadline and start, and the same object back when nothing follows", () => {
    const p = plan();
    expect(resolveDateRefs(p, TODAY).input).toBe(p);
    p.work.push(task("a", "A", { deadlineRef: { kind: "marker", id: "exam", days: -1 }, startRef: { kind: "task", id: "essay", edge: "end", days: -10 } }));
    const r = resolveDateRefs(p, TODAY);
    const a = r.input.work.find((w) => w.id === "a")!;
    expect(a.deadline).toBe("2026-12-19");
    expect(a.start).toBe("2026-12-20");
    expect(r.warnings).toEqual([]);
  });

  it("follows the target when it moves, a renamed target too", () => {
    const p = plan((q) => void q.work.push(task("a", "A", { deadlineRef: { kind: "marker", id: "exam", days: -1 } })));
    const move = (to: string) => ({ ...p, markers: p.markers.map((m) => (m.id === "exam" ? { ...m, date: to } : m)) });
    expect(resolveDateRefs(move("2026-12-27"), TODAY).input.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-26");
    const renamed = { ...p, markers: p.markers.map((m) => (m.id === "exam" ? { ...m, title: "Final exam" } : m)) };
    expect(resolveDateRefs(renamed, TODAY).input.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-19");
    expect(refText({ kind: "marker", id: "exam", days: -1 }, renamed)).toBe("the day before Final exam");
  });

  it("a gone target keeps the last date and warns", () => {
    const p = plan((q) => void q.work.push(task("a", "A", { deadline: "2026-12-19", deadlineRef: { kind: "marker", id: "exam", days: -1 } })));
    p.markers = p.markers.filter((m) => m.id !== "exam");
    const r = resolveDateRefs(p, TODAY);
    expect(r.input.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-19");
    expect(r.warnings.join("\n")).toMatch(/"A": its deadline can't follow .*: that marker is gone\. It keeps Dec 19\./);
  });

  it("a circle is found and reported; each keeps its last date", () => {
    const p = plan((q) => {
      q.work.push(
        task("a", "A", { deadline: "2026-12-11", deadlineRef: { kind: "task", id: "b", days: 1 } }),
        task("b", "B", { deadline: "2026-12-12", deadlineRef: { kind: "task", id: "a", days: 1 } }),
        task("s", "Self", { deadline: "2026-12-13", deadlineRef: { kind: "task", id: "s" } }),
      );
    });
    const r = resolveDateRefs(p, TODAY);
    expect(r.problems.map((x) => x.id).sort()).toEqual(["a", "b", "s"]);
    expect(r.warnings.join("\n")).toMatch(/circular: "A" → "B" → "A"/);
    expect(r.input.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-11");
  });

  it("a child may follow its parent, but a parent can't follow its own child", () => {
    const ok = plan((q) => {
      q.work.find((w) => w.id === "calc")!.deadline = "2026-12-23";
      q.work.push(task("k", "Kid", { parent: "calc", deadlineRef: { kind: "task", id: "calc", days: -2 } }));
    });
    expect(resolveDateRefs(ok, TODAY).input.work.find((w) => w.id === "k")!.deadline).toBe("2026-12-21");
    const bad = plan((q) => {
      q.work.push(task("par", "Par", { deadlineRef: { kind: "task", id: "kid2" } }), task("kid2", "Kid2", { parent: "par" }));
    });
    expect(resolveDateRefs(bad, TODAY).problems.length).toBeGreaterThan(0);
  });

  it("reading a field's reference checks it would resolve and would not make a circle", () => {
    const p = plan((q) => void q.work.push(task("a", "A", { deadline: "2026-12-11", deadlineRef: { kind: "task", id: "b" } }), task("b", "B", { deadline: "2026-12-12" })));
    const bad = readFieldRef("the day before A", { input: p, today: TODAY }, { id: "b", field: "deadline" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/Circular/);
    const self = readFieldRef("Essay", { input: p, today: TODAY }, { id: "essay", field: "deadline" });
    expect(self.ok).toBe(false);
    const good = readFieldRef("the day before Calculus exam", { input: p, today: TODAY }, { id: "b", field: "deadline" });
    expect(good.ok && good.date).toBe("2026-12-19");
    const none = readFieldRef("Someday", { input: p, today: TODAY }, { id: "b", field: "deadline" });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.error).toMatch(/no deadline/);
  });

  it("deadlineOf reads a reference", () => {
    const p = plan((q) => void q.work.push(task("a", "A", { deadline: "2026-01-01", deadlineRef: { kind: "marker", id: "exam", days: -1 } })));
    expect(deadlineOf(p, p.work.find((w) => w.id === "a")!)).toBe("2026-12-19");
  });

  it("the older deadlineMarker reads as the same reference", () => {
    const p = plan((q) => void q.work.push(task("a", "A", { deadline: "2026-12-01", deadlineMarker: "exam" })));
    const r = resolveDateRefs(p, TODAY);
    expect(r.input.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-20");
    const ref = resolveDateRefs({ ...p, work: p.work.map((w) => (w.id === "a" ? { ...w, deadlineMarker: undefined, deadlineRef: { kind: "marker" as const, id: "exam" } } : w)) }, TODAY);
    expect(ref.input.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-20");
  });
});

describe("the deadline shown", () => {
  it("one that follows a repeating event is the next one's, in the task rows and in what's overdue", () => {
    const p = plan((x) => {
      x.work = [task("hw", "Homework", { deadlineRef: { kind: "event", id: "lab", days: -1 } })];
    });
    // Tuesday: this week's lab (Monday) is over, the next is Dec 14
    expect(taskRows(p, null, [], TODAY).find((r) => r.w.id === "hw")!.deadline).toBe("2026-12-13");
    expect(overdueWork(p, [], TODAY)).toEqual([]);
  });
});

describe("setting a day", () => {
  it("a plain date drops any reference; a plain marker stays the older deadlineMarker", () => {
    const w = task("a", "A", { deadlineRef: { kind: "task", id: "essay" }, deadline: "2026-12-30" });
    setDay(w, "deadline", "2026-12-12");
    expect(w).toMatchObject({ deadline: "2026-12-12" });
    expect(w.deadlineRef).toBeUndefined();
    setDay(w, "deadline", "2026-12-20", { kind: "marker", id: "exam" });
    expect(w.deadlineMarker).toBe("exam");
    expect(w.deadlineRef).toBeUndefined();
    setDay(w, "deadline", "2026-12-19", { kind: "marker", id: "exam", days: -1 });
    expect(w.deadlineMarker).toBeUndefined();
    expect(w.deadlineRef).toEqual({ kind: "marker", id: "exam", days: -1 });
    setDay(w, "start", "2026-12-05", { kind: "task", id: "essay", edge: "start" });
    expect(w.startRef).toBeTruthy();
    setDay(w, "start", undefined);
    expect(w.startRef).toBeUndefined();
    expect(w.start).toBeUndefined();
  });
  it("an edit through editResolved keeps a following date in step", () => {
    const p = plan((q) => void q.work.push(task("a", "A", { deadline: "2026-12-19", deadlineRef: { kind: "marker", id: "exam", days: -1 } })));
    const next = editResolved(p, TODAY, (d) => void (d.markers.find((m) => m.id === "exam")!.date = "2026-12-28"));
    expect(next.work.find((w) => w.id === "a")!.deadline).toBe("2026-12-27");
  });
});

describe("as text", () => {
  const forms: [DateRef, string][] = [
    [{ kind: "marker", id: "exam", days: -1 }, "the day before Calculus exam"],
    [{ kind: "marker", id: "exam", days: 1 }, "the day after Calculus exam"],
    [{ kind: "marker", id: "exam", days: -3 }, "3 days before Calculus exam"],
    [{ kind: "marker", id: "exam", days: 7 }, "a week after Calculus exam"],
    [{ kind: "marker", id: "exam", days: -14 }, "2 weeks before Calculus exam"],
    [{ kind: "event", id: "final", days: -1 }, "the day before Physics final"],
    [{ kind: "event", id: "lab", on: "2026-12-14" }, "Lab on 2026-12-14"],
    [{ kind: "task", id: "essay" }, "end of Essay"],
    [{ kind: "task", id: "essay", edge: "start", days: 2 }, "2 days after start of Essay"],
    [{ kind: "marker", id: "mock" }, "marker Mock test"],
    [{ kind: "event", id: "mock-ev", days: -1 }, "the day before event Mock test"],
    [{ kind: "task", id: "calc/mid" }, "end of Calculus/Midterm"],
    [{ kind: "task", id: "phys/mid", days: 1 }, "the day after end of task@phys/mid"],
  ];
  it.each(forms)("%j", (ref, text) => {
    const p = plan();
    // ("Calculus/Midterm": two tasks are called Midterm, so it is written with its path)
    const w = refWriter(p);
    const written = w(ref);
    expect(written).toBe(text);
    // reading it back gives the same reference
    const back = read(written, p);
    expect(back.ok && back.ref, written).toEqual(ref.days === undefined && ref.kind !== "task" ? ref : ref);
  });
  it("two events with the same name are written by id and read back", () => {
    const p = plan((q) => void q.events.push({ id: "lab2", title: "Lab", category: "", start: "14:00", end: "15:00", weekdays: [2] }));
    const t = refText({ kind: "event", id: "lab2", days: -1 }, p);
    expect(t).toBe("the day before event@lab2");
    const back = read(t, p);
    expect(back.ok && back.ref).toEqual({ kind: "event", id: "lab2", days: -1 });
    const amb = read("Lab", p);
    expect(amb.ok).toBe(false);
  });
});

describe("suggestions while typing", () => {
  it("names after a keyword, or after two letters at the start", () => {
    const p = plan();
    expect(suggestRefs("the day before calc", p).map((s) => s.label)).toEqual(["Calculus", "Calculus exam", "Calculus exam retake"]);
    expect(suggestRefs("the day before calc", p)[1].text).toBe("the day before Calculus exam");
    expect(suggestRefs("end of ess", p).map((s) => s.text)).toEqual(["end of Essay"]);
    expect(suggestRefs("phys", p).map((s) => s.label)).toEqual(["Physics final"]);
    expect(suggestRefs("p", p)).toEqual([]);
    expect(suggestRefs("the day before ", p)).toEqual([]);
    expect(suggestRefs("Physics final", p)).toEqual([]);
    expect(suggestRefs("", p)).toEqual([]);
  });
});

describe("in the plan text", () => {
  const TEXT_PALETTE = ["#60a5fa"];
  function withRefs() {
    return PlanInputSchema.parse(
      plan((q) => {
        q.work = [
          task("ess", "Essay draft", { deadline: "2026-12-19", deadlineRef: { kind: "marker", id: "exam", days: -1 } }),
          task("rev", "Review", { start: "2026-12-21", startRef: { kind: "marker", id: "exam", days: 1 }, deadline: "2026-12-27", deadlineRef: { kind: "task", id: "ess", days: 8 } }),
          task("mk", "Plain marker", { deadlineMarker: "exam", deadline: "2026-12-20" }),
          task("ev", "Prep", { deadline: "2026-12-17", deadlineRef: { kind: "event", id: "final", days: -1 } }),
        ];
      }),
    );
  }
  it("round-trips, with the same ids and the same stored plan", () => {
    const p = withRefs();
    const text = planToText(p);
    expect(text).toMatch(/deadline: the day before Calculus exam/);
    expect(text).toMatch(/start: the day after Calculus exam/);
    expect(text).toMatch(/deadline: 8 days after end of Essay draft/);
    expect(text).toMatch(/deadline: @Calculus exam/); // a plain marker keeps its older text
    expect(text).toMatch(/deadline: the day before Physics final/);
    const back = parsePlanText(text, { base: p, palette: TEXT_PALETTE, newId });
    expect(back.ok, !back.ok ? back.errors.join("; ") : "").toBe(true);
    if (!back.ok) return;
    expect(planToText(back.value)).toBe(text);
    expect(back.value.work).toEqual(p.work);
    // without the original plan the ids come from the names (by content)
    const fresh = parsePlanText(text.replace(/^\s*id: .*\n/gm, ""), { palette: TEXT_PALETTE, newId });
    expect(fresh.ok && fresh.value.work.map((w) => w.id)).toEqual(["essay-draft", "review", "plain-marker", "prep"]);
    expect(fresh.ok && fresh.value.work.find((w) => w.id === "review")!.deadlineRef).toEqual({ kind: "task", id: "essay-draft", days: 8 });
  });
  it("a task whose target was deleted is written with the date it keeps, so the plan's text still loads", () => {
    const p = editResolved(plan((d) => {
      d.work[0].deadlineRef = { kind: "event", id: "final", days: -1 };
      d.work[1].startRef = { kind: "event", id: "lab", on: "2026-12-14" };
    }), TODAY, () => {});
    const gone = editResolved(p, TODAY, (d) => void ((d.events = d.events.filter((e) => e.id !== "final")), (d.events[0].weekdays = [2])));
    expect(refText(gone.work[0].deadlineRef!, gone)).toBe("the day before a deleted event");
    const text = planToText(gone);
    expect(text).toContain("deadline: 2026-12-17");
    expect(text).toContain("start: 2026-12-14");
    const back = parsePlanText(text, { base: gone, palette: ["#60a5fa"], newId });
    expect(back.ok, back.ok ? "" : back.errors.join("; ")).toBe(true);
    if (back.ok) expect(planToText(back.value)).toBe(text);
  });
  it("follows a renamed target (the text is written from the names)", () => {
    const p = withRefs();
    const renamed = { ...p, markers: p.markers.map((m) => (m.id === "exam" ? { ...m, title: "Final exam" } : m)) };
    expect(planToText(renamed)).toMatch(/deadline: the day before Final exam/);
  });
  it("reports a missing target, a circle and an unreadable date, each on its line", () => {
    const text = planToText(withRefs());
    const bad = (from: string, to: string) => {
      const r = parsePlanText(text.replace(from, to), { palette: TEXT_PALETTE, newId });
      return r.ok ? "ok" : r.errors.join(" | ");
    };
    expect(bad("deadline: the day before Calculus exam", "deadline: the day before Nope")).toMatch(/Line \d+: Nothing is called "Nope"/);
    expect(bad("deadline: the day before Calculus exam", "deadline: soon")).toMatch(/Line \d+: deadline must be a date like 2026-12-21, or follow one/);
    expect(bad("deadline: the day before Calculus exam", "deadline: the day before end of Review")).toMatch(/ircular/);
    expect(bad("deadline: the day before Calculus exam", "deadline: the day before this event")).toMatch(/where an event is open/);
    expect(bad("deadline: the day before Calculus exam", "deadline: 2026-12-19 - 1 day")).toBe("ok");
  });
});

describe("compile and the schedule", () => {
  it("compile reads the date a reference gives, and warns about one it can't", () => {
    const p = plan((q) => {
      q.work = [task("ess", "Essay draft", { deadlineRef: { kind: "marker", id: "exam", days: -1 } }), task("lost", "Lost", { deadline: "2026-12-25", deadlineRef: { kind: "marker", id: "gone" } })];
    });
    const c = compile({ ...p, actuals: [], now: { date: TODAY, minute: 540 } });
    expect(c.buckets.find((b) => b.bucket.id === "ess")!.to).toBe("2026-12-19");
    expect(c.warnings.join("\n")).toMatch(/"Lost": its deadline can't follow .*that marker is gone/);
    expect(c.buckets.find((b) => b.bucket.id === "lost")!.to).toBe("2026-12-25");
  });
  it("moving the target moves the date the plan uses", () => {
    const base = plan((q) => void (q.work = [task("ess", "Essay draft", { deadlineRef: { kind: "marker", id: "exam", days: -1 } })]));
    const to = (d: string) => compile({ ...base, actuals: [], markers: base.markers.map((m) => (m.id === "exam" ? { ...m, date: d } : m)), now: { date: TODAY, minute: 540 } }).buckets[0].to;
    expect(to("2026-12-20")).toBe("2026-12-19");
    expect(to("2026-12-30")).toBe("2026-12-29");
  });
  it("a plain deadlineMarker and the same written as a reference give the same schedule", async () => {
    const solver = createNodeSolver();
    const mk = (use: "marker" | "ref") =>
      plan((q) => void (q.work = [task("ess", "Essay draft", use === "marker" ? { deadlineMarker: "exam" } : { deadlineRef: { kind: "marker", id: "exam" } }), task("o", "Other", { deadline: "2026-12-30" })]));
    const strip = (s: unknown) => JSON.stringify(s, (k, v) => (/solveMs|^ms$|Ms$/.test(k) ? 0 : v));
    const a = await schedule(mk("marker"), solver, [], { now: { date: TODAY, minute: 540 } });
    const b = await schedule(mk("ref"), solver, [], { now: { date: TODAY, minute: 540 } });
    expect(strip(b)).toBe(strip(a));
  });
});

describe("existing plans are unchanged", () => {
  it("every example compiles the same when its marker deadlines are written as references (and with none, compile adds nothing)", () => {
    for (const ex of EXAMPLES) {
      const p = { ...ex.make(START), actuals: [], now: { date: START, minute: 540 } };
      const asRefs = { ...p, work: p.work.map(({ deadlineMarker, ...w }) => (deadlineMarker ? { ...w, deadlineRef: { kind: "marker" as const, id: deadlineMarker } } : w)) };
      const strip = (c: ReturnType<typeof compile>) => JSON.stringify(c, (k, v) => (k === "deadlineMarker" || k === "deadlineRef" ? undefined : v));
      expect(strip(compile(asRefs)), ex.id).toBe(strip(compile(p)));
      expect(compile(p).warnings.filter((w) => /can't follow/.test(w)), ex.id).toEqual([]);
    }
  });
});
