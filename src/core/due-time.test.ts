import { beforeAll, describe, expect, it } from "vitest";
import { applyCapture, describeCapture, parseCapture } from "./capture";
import { compile } from "./compile";
import { addDays } from "./dates";
import { readDateRef, readFieldRef, resolveDateRefs, setDay } from "./date-ref";
import { autoDoneEntries } from "./done-when-over";
import { emptyPlan, EXAMPLES } from "./examples";
import { editResolved } from "./horizon";
import { layoutDay } from "./layout";
import { deadlineTimeOf } from "./markers";
import { buildModel } from "./model";
import { parsePlanText, planToText } from "./plan-text";
import { overdueWork } from "./review";
import { schedule, scheduleStaged, solveInput, type Schedule } from "./schedule";
import { PlanInputSchema, type PlanInput, type Work } from "./schema";
import type { LPSolver } from "./solver";
import { createNodeSolver } from "./solver-node";
import { taskRows } from "./task-rows";
import { freeTime } from "./free-time";

const MON = "2026-12-07";
const TUE = addDays(MON, 1);
let solver: LPSolver;
beforeAll(async () => void (solver = await createNodeSolver()));

const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id[0].toUpperCase() + id.slice(1), color: "#60a5fa", demand: { kind: "fixed", hours }, minSession: 0.5, ...extra });
/** Free 14:00–22:00 every day; an exam on Tuesday at 18:00 for two hours; `follow` is due at its start. */
function plan(work: Work[], patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(MON);
  p.horizon.end = addDays(MON, 6);
  const cells = Array.from({ length: 48 }, (_, i) => (i >= 28 && i < 44 ? "1" : "0")).join("");
  p.capacity.weekGrid = Array.from({ length: 7 }, () => cells) as PlanInput["capacity"]["weekGrid"];
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.events = [{ id: "exam", title: "Exam", category: "exam", start: "18:00", end: "20:00", date: TUE }];
  p.work = work;
  patch(p);
  return PlanInputSchema.parse(p);
}
const follow = { deadlineRef: { kind: "event" as const, id: "exam" } };
/** `id`'s sessions on `date`: [start, end] in hours. */
const on = (s: Schedule, id: string, date: string) => s.days.find((d) => d.date === date)!.sessions.filter((x) => s.buckets[x.bucketIndex].id === id).map((x) => [x.start, x.start + x.duration]);
const short = (s: Schedule, id: string) => s.buckets.find((b) => b.id === id)!.shortfall;
const room = (p: PlanInput) => compile(solveInput(p, [])).dueRooms?.find((r) => r.due);

describe("due at a time of day: the plan", () => {
  it("an exam at 18:00 with free time until 22:00: nothing due then is after 18:00, and the hours after aren't room", async () => {
    // 8h on Monday and 4h on Tuesday before 18:00: 12h fit, a 13th doesn't, though two more hours are free that evening
    const fits = await schedule(plan([task("study", 12, follow)]), solver);
    expect(short(fits, "study")).toBe(0);
    expect(on(fits, "study", TUE)).toEqual([[14, 18]]);
    const over = await schedule(plan([task("study", 13, follow)]), solver);
    expect(short(over, "study")).toBe(1);
    expect(Math.max(...on(over, "study", TUE).map(([, e]) => e))).toBeLessThanOrEqual(18);
    expect(over.issues.some((i) => /By Dec 8 18:00 you need 13h but only have 12h/.test(i.message))).toBe(true);
    expect(over.overcommit).toMatchObject({ byWhen: TUE, byTime: "18:00" });
  });

  it("in compile: the day's room is what is free before the time", () => {
    const p = plan([task("study", 5, follow)]);
    expect(room(p)).toMatchObject({ minute: 18 * 60, room: 4, due: [0] });
    expect(compile(solveInput(p, [])).ceiling.get("0:1")).toBe(4);
  });

  it("moving the exam to 16:00 moves the limit; to another day, the day", async () => {
    const early = plan([task("study", 12, follow)], (p) => void Object.assign(p.events[0], { start: "16:00", end: "18:00" }));
    expect(room(early)).toMatchObject({ minute: 16 * 60, room: 2 });
    const s = await schedule(early, solver);
    expect(short(s, "study")).toBe(2);
    expect(on(s, "study", TUE)).toEqual([[14, 16]]);
    // one occurrence changed, by day and time
    const moved = plan([task("study", 5, follow)], (p) => void p.eventChanges.push({ id: "c", eventId: "exam", date: TUE, day: addDays(TUE, 1), start: "15:00", end: "17:00" }));
    expect(resolveDateRefs(moved, MON).input.work[0]).toMatchObject({ deadline: addDays(TUE, 1), deadlineTime: "15:00" });
  });

  it("several due the same day at different times share the hours before each", async () => {
    // all of it must be on Tuesday: 1h by 15:00 and 3h by 18:00 fill 14:00–18:00; 1h more by 18:00 doesn't fit
    const from = { start: TUE, deadline: TUE };
    const work = (last: number) => [task("late", 3, { ...from, deadlineTime: "18:00" }), task("early", 1, { ...from, deadlineTime: "15:00" }), task("other", last, { ...from, deadlineTime: "18:00" }), task("free", 2, from)];
    const s = await schedule(plan(work(0)), solver);
    expect([on(s, "early", TUE), on(s, "late", TUE)]).toEqual([[[14, 15]], [[15, 18]]]);
    // what has no time that day goes after the exam
    expect(on(s, "free", TUE)).toEqual([[20, 22]]);
    expect(s.buckets.every((b) => b.shortfall === 0)).toBe(true);
    const over = await schedule(plan(work(1)), solver);
    expect(over.buckets.reduce((t, b) => t + b.shortfall, 0)).toBe(1);
    for (const id of ["early", "late", "other"]) for (const [, e] of on(over, id, TUE)) expect(e).toBeLessThanOrEqual(18);
    // the plan's row, not only each one's own limit
    const model = buildModel(compile(solveInput(plan(work(1)), [])));
    expect(model.ir.rows.filter((r) => r.name.startsWith("ic_d")).length).toBeGreaterThan(0);
  });

  it("the instant plan keeps to it too", async () => {
    const st = await scheduleStaged(plan([task("study", 13, follow), task("extra", 2, { deadline: TUE, deadlineTime: "16:00" })]), solver);
    expect(st.instant).toBe(true);
    for (const s of [st.first, (await st.refine()).sched ?? st.first]) for (const [id, t] of [["study", 18], ["extra", 16]] as const) for (const [, e] of on(s, id, TUE)) expect(e).toBeLessThanOrEqual(t);
  });

  it("what it waits for that day is before it, so before the time", async () => {
    const s = await schedule(plan([task("read", 2, { start: TUE }), task("write", 2, { start: TUE, after: ["read"], ...follow })]), solver);
    expect([on(s, "read", TUE), on(s, "write", TUE)]).toEqual([[[14, 16]], [[16, 18]]]);
  });

  it("an earlier planned finish or an untimed deadline plans as before", async () => {
    const early = compile(solveInput(plan([task("study", 4, { ...follow, finishEarly: 1 })]), []));
    expect(early.dueRooms).toBeUndefined();
    expect(early.buckets[0].dueAt).toBeUndefined();
    const before = resolveDateRefs(plan([task("study", 4, { deadlineRef: { kind: "event", id: "exam", days: -1 } })]), MON).input.work[0];
    expect(before).toMatchObject({ deadline: MON });
    expect(before.deadlineTime).toBeUndefined();
  });

  it("a block or a time you fixed after it stays, with a warning", async () => {
    const late = await schedule(plan([task("study", 2, follow)], (p) => void p.locks.push({ workId: "study", date: TUE, hours: 1, start: "20:30" })), solver);
    expect(on(late, "study", TUE)).toContainEqual([20.5, 21.5]);
    expect(late.issues.map((i) => i.message)).toContainEqual(expect.stringMatching(/Study is fixed Tue Dec 8 20:30 for 1h, past its deadline, 18:00 that day/));
    const day = await schedule(plan([task("study", 5, follow)], (p) => void p.locks.push({ workId: "study", date: TUE, hours: 5 })), solver);
    expect(on(day, "study", TUE).reduce((t, [a, b]) => t + b - a, 0)).toBe(5);
    expect(day.days[1].sessions.some((x) => x.outside)).toBe(false);
    expect(day.issues.map((i) => i.message)).toContainEqual(expect.stringMatching(/Study has 5h fixed Tue Dec 8, but only 4h of work time is left before its deadline, 18:00/));
    const set = compile(solveInput(plan([task("call", 1, { deadline: TUE, deadlineTime: "16:00", setTime: { date: TUE, start: "17:00" } })]), []));
    expect(set.warnings).toContainEqual(expect.stringMatching(/Call is set for Tue Dec 8 17:00, past its deadline, 16:00/));
  });

  it("far off, planned by the week: the day's hours after the time don't count there either", async () => {
    const far = addDays(MON, 7 * 10 + 1);
    const p = plan([task("study", 12, { start: addDays(far, -1), deadline: far, deadlineTime: "18:00" }), task("more", 1, { start: addDays(far, -1), deadline: far, deadlineTime: "18:00" })], (x) => {
      x.horizon.end = addDays(MON, 7 * 14 - 1);
      x.events = [];
    });
    const s = await schedule(p, solver, [], { now: { date: MON, minute: 0 }, coarse: { near: "deadline" } });
    expect(s.stats.coarse!.nearEnd < far).toBe(true);
    expect(s.buckets.reduce((t, b) => t + b.shortfall, 0)).toBe(1);
  });

  it("explains it: at the event's start, or the time typed", async () => {
    const s = await schedule(plan([task("study", 2, follow), task("form", 1, { deadline: TUE, deadlineTime: "16:00" })]), solver);
    expect(s.explanation.find((l) => l.startsWith("Study"))).toContain("Due at Exam's start, Tue Dec 8 18:00.");
    expect(s.explanation.find((l) => l.startsWith("Form"))).toContain("Due Tue Dec 8 16:00.");
  });

  it("the room before a tight deadline is what is free before its time", async () => {
    const p = plan([task("study", 11, follow)]);
    const at = { date: MON, minute: 0 };
    expect(freeTime(p, await schedule(p, solver), new Map(), at).critical).toMatchObject({ date: TUE, time: "18:00", free: 1 });
    const q = plan([task("study", 11, { deadline: TUE })]);
    const day = freeTime(q, await schedule(q, solver), new Map(), at).critical!;
    expect([day.date, day.time, day.free]).toEqual([TUE, undefined, 3]);
  });
});

describe("due at a time of day: the day's layout", () => {
  const cell = (bucketIndex: number, hours: number, extra = {}) => ({ bucketIndex, hours, minSession: 0.5, mixing: 0, deadlineRank: bucketIndex, ...extra });
  it("puts what is due first in the time before it, and never after", () => {
    const s = layoutDay([cell(0, 3), cell(1, 2, { before: 12 * 60 })], [[9 * 60, 15 * 60]]);
    expect(s).toEqual([{ bucketIndex: 1, start: 9, duration: 2 }, { bucketIndex: 0, start: 11, duration: 3 }]);
  });
  it("drops the accepted plan's place for it when that is after the time", () => {
    const s = layoutDay([cell(0, 1, { before: 12 * 60, pins: [{ start: 13 * 60, hours: 1, soft: true }] })], [[9 * 60, 15 * 60]]);
    expect(s).toEqual([{ bucketIndex: 0, start: 9, duration: 1 }]);
  });
});

describe("due at a time of day: overdue", () => {
  const p = plan([task("form", 1, { deadline: TUE, deadlineTime: "18:00", doneWhenOver: true }), task("essay", 1, { deadline: TUE })]);
  const late = (date: string, minute?: number) => overdueWork(p, [], date, minute).map((w) => w.id);
  it("on the day itself once its time has passed; without a time, the next day", () => {
    expect(late(TUE, 17 * 60)).toEqual([]);
    expect(late(TUE, 18 * 60)).toEqual(["form"]);
    expect(late(TUE)).toEqual([]);
    expect(late(addDays(TUE, 1), 0)).toEqual(["form", "essay"]);
  });
  it("a part takes its group's time, and its row says it", () => {
    const g = plan([task("g", 0, { deadline: TUE, deadlineTime: "18:00" }), task("a", 1, { parent: "g" })]);
    expect(overdueWork(g, [], TUE, 19 * 60).map((w) => w.id)).toEqual(["a"]);
    expect(taskRows(g, null, [], TUE, { minute: 19 * 60 }).find((r) => r.w.id === "a")).toMatchObject({ deadline: TUE, deadlineTime: "18:00", overdue: true });
  });
  it("done once it's over: at its time", () => {
    expect(autoDoneEntries(p, [], { date: TUE, minute: 17 * 60 })).toEqual([]);
    expect(autoDoneEntries(p, [], { date: TUE, minute: 18 * 60 })).toHaveLength(1);
  });
});

describe("due at a time of day: written and typed", () => {
  const ctx = (p: PlanInput, today = MON) => ({ input: p, today, due: true });
  const lab = (p: PlanInput) => ((p.horizon.end = addDays(MON, 27)), void p.events.push({ id: "lab", title: "Lab", category: "class", start: "14:00", end: "16:00", weekdays: [1] }));

  it("the plan's text loads back the same", () => {
    const p = editResolved(plan([task("form", 1, { deadline: TUE, deadlineTime: "18:00" }), task("study", 1, follow)]), MON, () => {});
    const text = planToText(p);
    expect(text).toContain(`deadline: ${TUE} 18:00`);
    expect(text).toContain("deadline: Exam");
    let n = 0;
    const opts = { base: p, palette: ["#60a5fa"], newId: () => `n${++n}` };
    const back = parsePlanText(text, opts);
    expect(back.ok && back.value.work).toEqual(p.work);
    const bad = parsePlanText(text.replace(`deadline: ${TUE} 18:00`, `deadline: ${TUE} 25:00`), opts);
    expect(!bad.ok && bad.errors.join()).toContain(`"25:00" isn't a time`);
  });

  it("reads 18:00 and 6pm after a day for a deadline, not for a start", () => {
    const p = plan([task("form", 1)]);
    for (const [t, date, time] of [["fri 18:00", addDays(MON, 4), "18:00"], ["Dec 12 6pm", "2026-12-12", "18:00"], ["2027-01-12 9:30", "2027-01-12", "09:30"], ["next week 12:00", addDays(MON, 13), "12:00"], ["18:00", MON, "18:00"]])
      expect(readDateRef(t, ctx(p)), t).toMatchObject({ ok: true, date, time });
    expect(readDateRef("fri 18:00", { input: p, today: MON }).ok).toBe(false);
    expect(readDateRef("fri", ctx(p))).not.toHaveProperty("time");
    expect(readDateRef("exam 12:00", ctx(p))).toMatchObject({ ok: false, error: expect.stringContaining("at its start") });
  });

  it("an event's own day is at its start, the next one of a repeating event; shifted, a whole day", () => {
    const p = plan([task("form", 1)], lab);
    const at = (t: string, today = MON) => readFieldRef(t, ctx(p, today), { id: "form", field: "deadline" });
    expect(at("Lab")).toMatchObject({ date: TUE, time: "14:00" });
    expect(at("next lab")).toMatchObject({ date: TUE, time: "14:00", ref: { kind: "event", id: "lab" } });
    expect(at("Lab on 2026-12-15")).toMatchObject({ date: "2026-12-15", time: "14:00" });
    for (const t of ["the day before Lab", "Lab + 1 week"]) expect(at(t), t).not.toHaveProperty("time");
    // cancelled: the next one, and it says so
    const w = { ...task("form", 1), deadlineRef: { kind: "event" as const, id: "lab", on: TUE } };
    const c = resolveDateRefs(plan([w], (x) => (lab(x), void x.eventChanges.push({ id: "c", eventId: "lab", date: TUE, cancel: true }))), MON);
    expect(c.input.work[0]).toMatchObject({ deadline: "2026-12-15", deadlineTime: "14:00" });
    expect(c.warnings.join()).toMatch(/cancelled, so it follows the next one/);
  });

  it("a plain day drops the time; a marker's time is read from the marker", () => {
    const w = task("form", 1);
    setDay(w, "deadline", TUE, undefined, "18:00");
    expect(w.deadlineTime).toBe("18:00");
    setDay(w, "deadline", TUE);
    expect(w).not.toHaveProperty("deadlineTime");
    const p = plan([w], (x) => void x.markers.push({ id: "m", title: "Hand-in", date: TUE, time: "17:00", kind: "deadline" }));
    setDay(p.work[0], "deadline", TUE, { kind: "marker", id: "m" }, "17:00");
    expect(p.work[0]).not.toHaveProperty("deadlineTime");
    expect(deadlineTimeOf(p, p.work[0])).toBe("17:00");
    expect(room(p)).toMatchObject({ minute: 17 * 60 });
  });

  it("quick add: due fri 18:00, by fri at 6pm, due Lab, due next Lab", () => {
    const p = plan([], lab);
    const read = (line: string, nowMinute = 9 * 60, today = MON) => parseCapture(line, today, p.work, { plan: p, nowMinute })!;
    const add = (line: string) => applyCapture(p, read(line), () => `t${p.work.length}`, "#ffffff", undefined, { today: MON, nowMinute: 9 * 60 });
    for (const line of ["Report 3h due Fri 18:00", "Report 3h due fri 6pm", "Report due fri 6 pm 3h", "Report 3h by fri at 18:00"]) {
      const w = add(line);
      expect(w, line).toMatchObject({ name: "Report", demand: { hours: 3 }, deadline: addDays(MON, 4), deadlineTime: "18:00" });
      expect(w.setTime, line).toBeUndefined();
    }
    for (const line of ["Prep 1h due Lab", "Prep due next lab 1h", "Prep 1h by Lab"]) expect(add(line), line).toMatchObject({ name: "Prep", demand: { hours: 1 }, deadline: TUE, deadlineTime: "14:00", deadlineRef: { kind: "event", id: "lab", on: TUE } });
    expect(describeCapture(read("Prep 1h due Lab"))).toContain(`due ${TUE} 14:00, at Lab's start`);
    expect(describeCapture(read("Report 3h due Fri 18:00"))).toContain("due 2026-12-11 18:00");
    // today's Lab has started: the next one
    expect(read("Prep 1h due Lab", 15 * 60, TUE).due).toMatchObject({ date: "2026-12-15" });
    // one moved to Wednesday is followed there, by its usual day
    p.eventChanges = [{ id: "mv", eventId: "lab", date: TUE, day: addDays(TUE, 1) }];
    const moved = add("Prep 1h due Lab");
    expect(moved).toMatchObject({ deadline: addDays(TUE, 1), deadlineTime: "14:00", deadlineRef: { kind: "event", id: "lab", on: TUE } });
    expect(resolveDateRefs({ ...p, work: [moved] }, MON)).toMatchObject({ warnings: [], input: { work: [{ deadline: addDays(TUE, 1) }] } });
    p.eventChanges = [];
    // a time still is a set time without due or by, and one that has gone is tomorrow's
    expect(read("Call 30m Fri 18:00")).toMatchObject({ time: "18:00", date: addDays(MON, 4) });
    expect(read("Call 30m by 8:00")).toMatchObject({ by: "08:00", date: TUE });
    expect(read("Book by Orwell 2h")).toMatchObject({ name: "Book by Orwell" });
  });
});

describe("plans without a deadline time", () => {
  it("have none of it in the compiled plan or the model", () => {
    for (const ex of EXAMPLES) {
      const p = ex.make(MON);
      const c = compile(solveInput(p, []));
      expect(buildModel(c).lp.includes("ic_d"), ex.id).toBe(false);
    }
  });
});
