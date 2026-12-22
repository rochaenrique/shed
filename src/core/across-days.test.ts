import { describe, expect, it } from "vitest";
import { compileCapacity } from "./compile";
import { findEvents } from "./event-query";
import { busyIntervals, changeNote, layDay, occurrenceLabel, occurrencesOn, originOf, rangeLabel, setEndDay, setTimes, toClock, workingLabel, type Occurrence } from "./events";
import { eventChangesToText, eventsToText, parseEventChangesText, parseEventsText } from "./events-text";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { planToIcs } from "./ics";
import { elsewhere } from "./places";
import { parsePlanText, planToText } from "./plan-text";
import { parseScheduleCommand } from "./schedule-command";
import { applyEdit, describeEdit, moveDayProblem, scheduleDays } from "./schedule-edits";
import { schedule } from "./schedule";
import { PlanInputSchema, type CalendarEvent, type PlanInput } from "./schema";
import { parseSeriesText, seriesToText } from "./series-text";
import { createNodeSolver } from "./solver-node";

// a night flight (TODO, the smaller things, step 8): one event, one part per day on compile
const START = "2026-12-07"; // Monday
let n = 0;
const newId = () => `id${++n}`;
const flight: CalendarEvent = { id: "fl", title: "Flight", category: "travel", date: "2026-12-11", start: "22:00", end: "05:00", endDay: 1 };
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  p.events = [structuredClone(flight)];
  patch(p);
  return p;
}
const times = (os: Occurrence[]) => os.map((o) => `${o.title} ${toClock(o.start)}-${toClock(o.end)}`);
const on = (p: PlanInput, d: string) => times(occurrencesOn(p, d));

describe("events across days", () => {
  it("is one part per day, with where the whole of it starts and ends", () => {
    const p = plan((p) => Object.assign(p.events[0], { before: 60, after: 30 }));
    expect([on(p, "2026-12-10"), on(p, "2026-12-11"), on(p, "2026-12-12"), on(p, "2026-12-13")]).toEqual([[], ["Flight 22:00-24:00"], ["Flight 00:00-05:00"], []]);
    // the hour before is on the first day, the half hour after on the last
    expect(busyIntervals(occurrencesOn(p, "2026-12-11"))).toEqual([[21 * 60, 24 * 60]]);
    expect(busyIntervals(occurrencesOn(p, "2026-12-12"))).toEqual([[0, 5 * 60 + 30]]);
    expect(occurrenceLabel(occurrencesOn(p, "2026-12-11")[0])).toBe("22:00–05:00 next day");
    expect(occurrenceLabel(occurrencesOn(p, "2026-12-12")[0])).toBe("until 05:00, since Fri Dec 11 22:00");
  });

  it("takes whole days in between, and ending at 00:00 is the day before", () => {
    const p = plan((p) => Object.assign(p.events[0], { endDay: 3 }));
    expect(["11", "12", "13", "14", "15"].map((d) => on(p, `2026-12-${d}`))).toEqual([["Flight 22:00-24:00"], ["Flight 00:00-24:00"], ["Flight 00:00-24:00"], ["Flight 00:00-05:00"], []]);
    p.events[0] = { ...flight, end: "00:00" };
    expect([on(p, "2026-12-11"), on(p, "2026-12-12")]).toEqual([["Flight 22:00-24:00"], []]);
    expect(occurrencesOn(p, "2026-12-11")[0].span).toBeUndefined();
  });

  it("takes its time off both days, also when it started before the plan", () => {
    const grid = (p: PlanInput) => (p.capacity.weekGrid = Array.from({ length: 7 }, () => "1".repeat(48)));
    const hours = (p: PlanInput, d: string) => compileCapacity(p).find((c) => c.date === d)!.concrete;
    const [bare, p] = [plan((p) => (grid(p), (p.events = []))), plan(grid)];
    expect(hours(bare, "2026-12-11") - hours(p, "2026-12-11")).toBe(2);
    expect(hours(bare, "2026-12-12") - hours(p, "2026-12-12")).toBe(5);
    p.events[0].date = "2026-12-06";
    expect(hours(bare, START) - hours(p, START)).toBe(5);
  });

  it("one occurrence for the calendar file, the search and what it makes", async () => {
    const p = plan((p) => (p.events[0].generates = [{ name: "Unpack", hours: 1, from: 0, to: 1, edge: "end" }, { name: "Pack", hours: 1, from: -1, to: -1, edge: "start" }]));
    const ics = planToIcs(p, null, [], { events: true, blocks: false, markers: false, alarmMinutes: null });
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("DTSTART:20261211T220000");
    expect(ics).toContain("DTEND:20261212T050000");
    const hits = findEvents("flight", p, START).hits;
    expect(hits.map((h) => [h.date, h.start, h.end])).toEqual([["2026-12-11", 22 * 60, 29 * 60]]);
    const made = generatedWork(p).filter((w) => w.id.includes("@"));
    expect(made.map((w) => [w.name.split(" ·")[0], w.start, w.deadline, w.notBefore ?? null])).toEqual([
      ["Unpack", "2026-12-12", "2026-12-13", { date: "2026-12-12", minute: 5 * 60 }],
      ["Pack", "2026-12-10", "2026-12-10", null],
    ]);
    const s = await schedule(p, createNodeSolver());
    // nothing is planned during it, on either day
    for (const d of s.days) for (const x of d.sessions) for (const [a, b] of busyIntervals(occurrencesOn(p, d.date))) expect(x.start * 60 >= b || (x.start + x.duration) * 60 <= a).toBe(true);
  });

  it("changes made on either day are the one event's", () => {
    const p = plan();
    expect(originOf(p, "fl", "2026-12-12")).toBe("2026-12-11");
    applyEdit(p, { kind: "time", eventId: "fl", date: "2026-12-12", start: "23:00", end: "06:30", scope: "one" }, newId);
    expect(p.eventChanges).toMatchObject([{ date: "2026-12-11", start: "23:00", end: "06:30" }]);
    expect([on(p, "2026-12-11"), on(p, "2026-12-12")]).toEqual([["Flight 23:00-24:00"], ["Flight 00:00-06:30"]]);
    expect(changeNote(p.events, occurrencesOn(p, "2026-12-12")[0])?.detail).toBe("Moved this day: usually 22:00–05:00 +1 day");
    // an end after its start is the same day
    applyEdit(p, { kind: "time", eventId: "fl", date: "2026-12-12", start: "10:00", end: "12:00", scope: "one" }, newId);
    expect([on(p, "2026-12-11"), on(p, "2026-12-12")]).toEqual([["Flight 10:00-12:00"], []]);
    applyEdit(p, { kind: "restore", eventId: "fl", date: "2026-12-11" }, newId);
    // another day, asked from the day it lands: both parts go
    expect(moveDayProblem(p, "fl", "2026-12-12", "2026-12-15")).toBeNull();
    applyEdit(p, { kind: "day", eventId: "fl", date: "2026-12-12", to: "2026-12-15" }, newId);
    expect(["11", "12", "15", "16"].map((d) => on(p, `2026-12-${d}`))).toEqual([[], [], ["Flight 22:00-24:00"], ["Flight 00:00-05:00"]]);
    expect(originOf(p, "fl", "2026-12-16")).toBe("2026-12-11");
    applyEdit(p, { kind: "cancel", eventId: "fl", date: "2026-12-16", scope: "one" }, newId);
    expect(["11", "12", "15", "16"].flatMap((d) => on(p, `2026-12-${d}`))).toEqual([]);
  });

  it("a holiday on the day it starts takes it off both days; one on the day it ends doesn't", () => {
    const h = (d: string) => plan((p) => (p.holidays = [{ id: "h", from: d, to: d, categories: ["travel"], label: "" }]));
    expect([on(h("2026-12-11"), "2026-12-11"), on(h("2026-12-11"), "2026-12-12")]).toEqual([[], []]);
    expect([on(h("2026-12-12"), "2026-12-11"), on(h("2026-12-12"), "2026-12-12")]).toEqual([["Flight 22:00-24:00"], ["Flight 00:00-05:00"]]);
  });

  it("work during it goes on to the next day", () => {
    const p = plan((p) => (p.eventChanges = [{ id: "c", eventId: "fl", date: "2026-12-11", free: "22:00", freeMinutes: 180 }]));
    expect(["2026-12-11", "2026-12-12"].map((d) => workingLabel(occurrencesOn(p, d)[0]))).toEqual(["working 2h", "working 1h"]);
    p.eventChanges = [{ id: "c", eventId: "fl", date: "2026-12-11", free: "02:00", freeDay: 1 }];
    expect(["2026-12-11", "2026-12-12"].map((d) => workingLabel(occurrencesOn(p, d)[0]))).toEqual([null, "working from 02:00"]);
  });

  it("a change made from its later day is told by the day it starts; working during it by the day itself", () => {
    const p = plan(() => {});
    const later = { eventId: "fl", date: "2026-12-12" };
    expect(describeEdit(p, { kind: "cancel", ...later, scope: "one" })).toBe("Cancel Flight on Fri Dec 11");
    expect(describeEdit(p, { kind: "free", ...later })).toBe("Work during Flight on Sat Dec 12");
    // moved to another day first: the day it starts on now
    p.eventChanges = [{ id: "c", eventId: "fl", date: "2026-12-11", day: "2026-12-14" }];
    expect(describeEdit(p, { kind: "cancel", eventId: "fl", date: "2026-12-15", scope: "one" })).toBe("Cancel Flight on Mon Dec 14");
  });

  it("a trip of several days keeps its days when a time changes; a test in its slot is one day", () => {
    const trip = () => plan((p) => Object.assign(p.events[0], { title: "Trip", start: "18:00", end: "17:00", endDay: 2 }));
    const days = ["11", "12", "13"];
    const p = trip();
    applyEdit(p, { kind: "time", eventId: "fl", date: "2026-12-11", start: "16:00", end: "17:00", scope: "one" }, newId);
    expect(days.flatMap((d) => on(p, `2026-12-${d}`))).toEqual(["Trip 16:00-24:00", "Trip 00:00-24:00", "Trip 00:00-17:00"]);
    applyEdit(p, { kind: "replace", eventId: "fl", date: "2026-12-12", title: "Test", category: "exam", start: "18:00", end: "19:00" }, newId);
    expect(days.flatMap((d) => on(p, `2026-12-${d}`))).toEqual(["Test 18:00-19:00"]);
    const text = eventChangesToText(p.eventChanges, p.events);
    expect(text).toBe("2026-12-11 Trip: replace with exam: Test 18:00-19:00+0");
    const back = parseEventChangesText(text, p.eventChanges, p.events, newId);
    expect(back.ok && JSON.parse(JSON.stringify(back.value))).toEqual([{ id: expect.any(String), eventId: "fl", date: "2026-12-11", title: "Test", category: "exam", end: "19:00", endDay: 0 }]);
    // the editor: the end date first, then the end's time
    const e = { ...flight, start: "19:00", end: "23:00", endDay: undefined } as CalendarEvent;
    setEndDay(e, 1);
    setTimes(e, { end: "05:00" });
    expect(e.endDay).toBe(1);
  });

  it("work during it: from its start when that moves later, and only from the day it's asked on", () => {
    const p = plan((p) => (p.eventChanges = [{ id: "c", eventId: "fl", date: "2026-12-11", start: "23:00", end: "06:00", free: "22:00" }]));
    expect(["2026-12-11", "2026-12-12"].map((d) => workingLabel(occurrencesOn(p, d)[0]))).toEqual(["working during it", "working during it"]);
    const conf = plan((p) => Object.assign(p.events[0], { start: "08:00", end: "18:00", endDay: 2 }));
    applyEdit(conf, { kind: "free", eventId: "fl", date: "2026-12-13", from: "10:00", minutes: 30 }, newId);
    expect(["11", "12", "13"].map((d) => workingLabel(occurrencesOn(conf, `2026-12-${d}`)[0]))).toEqual([null, null, "working 30m from 10:00"]);
    const text = eventChangesToText(conf.eventChanges, conf.events);
    expect(text).toBe("2026-12-11 Flight: work from 10:00+2 at 30m");
    const back = parseEventChangesText(text, conf.eventChanges, conf.events, newId);
    expect(back.ok && back.value[0]).toMatchObject({ free: "10:00", freeDay: 2, freeMinutes: 30 });
  });

  it("the command box takes any of its days, and new hours past midnight", () => {
    const p = plan();
    const edit = (t: string) => {
      const r = parseScheduleCommand(t, p, START);
      return r.ok ? r.edits[0] : r.error;
    };
    expect(edit("cancel Flight Dec 12")).toMatchObject({ kind: "cancel", date: "2026-12-12" });
    expect(edit("move Flight Dec 12 to Dec 14 23:00-06:00")).toMatchObject({ kind: "day", to: "2026-12-14", start: "23:00", end: "06:00" });
    expect(edit("Flight Dec 11 23:00-06:00")).toMatchObject({ kind: "time", start: "23:00", end: "06:00" });
    expect(edit("work during Flight Dec 12")).toMatchObject({ kind: "free", date: "2026-12-12" });
    expect(edit("Dec 14 22:00-05:00 +2 Ferry")).toMatchObject({ kind: "event", title: "Ferry", endDay: 2 });
    expect(typeof edit("Dec 14 10-9 Talk")).toBe("string");
  });

  it("one already going on is in the search and the calendar file, whole", () => {
    const p = plan((p) => Object.assign(p.events[0], { date: "2026-12-06", endDay: 2 }));
    expect(findEvents("flight", p, START).hits.map((h) => [h.date, h.start, h.end])).toEqual([["2026-12-06", 22 * 60, 53 * 60]]);
    expect(rangeLabel(22 * 60, 53 * 60)).toBe("22:00–05:00 +2 days");
    const ics = planToIcs(p, null, [], { events: true, blocks: false, markers: false, alarmMinutes: null });
    expect(ics).toContain("DTSTART:20261206T220000");
    expect(ics).toContain("DTEND:20261208T050000");
  });

  it("ordinary plans read as before: a title of \"+1 dinner\", home tasks before the first trip", () => {
    const e = { id: "d", title: "+1 dinner", category: "", date: "2026-12-12", start: "19:00", end: "23:00" };
    expect(parseEventsText(eventsToText([e], plan().horizon), [e], newId)).toEqual({ ok: true, value: [e] });
    const where = { places: [{ name: "home", home: true }, { name: "uni" }, { name: "gym" }], travel: [{ a: "uni", b: "gym", minutes: 10 }] };
    expect(elsewhere(where, [{ start: 720, end: 730, commute: { from: "uni", to: "gym" } }], ["home"])[0]).toEqual([720, 730]);
  });

  // (the shower is where the flight lands, so the way home waits for it)
  it("you travel there on the first day and home on the last; what follows it comes after it ends", () => {
    const p = plan((p) => {
      p.places = [{ name: "home", home: true }, { name: "airport" }];
      p.travel = [{ a: "home", b: "airport", minutes: 60 }];
      p.events[0].place = "airport";
      p.events.push({ id: "sh", title: "Shower", category: "", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "00:20", follows: { match: "flight", only: true } });
    });
    const trips = (d: string) => layDay(p, d).commutes.map((c) => `${c.commute!.from}>${c.commute!.to} ${toClock(c.start)}-${toClock(c.end)}`);
    expect([trips("2026-12-11"), trips("2026-12-12"), trips("2026-12-13")]).toEqual([["home>airport 21:00-22:00"], ["airport>home 05:20-06:20"], []]);
    expect([on(p, "2026-12-11"), on(p, "2026-12-12")]).toEqual([["Flight 22:00-24:00"], ["Flight 00:00-05:00", "Shower 05:00-05:20"]]);
  });

  it("reads and writes as text, and says how when the end is before the start", () => {
    const p = plan();
    const text = eventsToText(p.events, p.horizon);
    expect(text).toBe("2026-12-11 22:00-05:00+1 travel: Flight");
    expect(parseEventsText(text, p.events, newId)).toEqual({ ok: true, value: p.events });
    const whole = parsePlanText(planToText(p), { newId, base: p, palette: ["#888888"] });
    expect(whole.ok && whole.value.events).toEqual(p.events);
    const bad = (t: string) => {
      const r = parseEventsText(t, [], newId);
      return r.ok ? "" : r.errors[0];
    };
    expect(bad("2026-12-11 22:00-05:00 Flight")).toContain("write 22:00-05:00+1");
    expect(bad("Mon 22:00-05:00+1 Flight")).toContain("one date");
    expect(bad("2026-12-11 22:00-05:00+40 Flight")).toContain("14 days");
    const ch = [{ id: "c", eventId: "fl", date: "2026-12-11", start: "23:00", end: "06:00" }];
    expect(parseEventChangesText(eventChangesToText(ch, p.events), ch, p.events, newId)).toEqual({ ok: true, value: ch });
    // a project's own events (Classes)
    const own = { ...p, events: [{ ...flight, project: "Trip", title: "Trip" }] };
    const back = parseSeriesText(seriesToText(own), own, newId);
    expect(back.ok && back.value.events).toEqual(own.events);
  });

  it("the command box and the calendar's days know it", () => {
    const p = plan();
    const r = parseScheduleCommand("Dec 14 23:00-06:00 Bus", p, START);
    expect(r).toMatchObject({ ok: true, edits: [{ kind: "event", date: "2026-12-14", start: "23:00", end: "06:00", endDay: 1, title: "Bus" }] });
    const [a, b] = scheduleDays(p, "2026-12-11", "2026-12-12").map((d) => d.occurrences[0]);
    expect([a.at, b.at, b.start, b.end, b.across?.on]).toEqual(["22:00", "until 05:00", "22:00", "05:00", "2026-12-11"]);
  });

  it("the editor: an end before the start is the next day, only for one date", () => {
    const e = { ...flight, start: "19:00", end: "23:00", endDay: undefined } as CalendarEvent;
    setTimes(e, { end: "05:00" });
    expect(e).toMatchObject({ start: "19:00", end: "05:00", endDay: 1 });
    setTimes(e, { end: "21:00" });
    expect([e.end, e.endDay]).toEqual(["21:00", undefined]);
    setTimes(e, { start: "22:00" });
    expect(e.start).toBe("19:00");
    setEndDay(e, 2);
    expect(e.endDay).toBe(2);
    setTimes(e, { end: "05:00" });
    setEndDay(e, 0);
    expect(e.end > e.start && e.endDay === undefined).toBe(true);
    const weekly = { ...e, date: undefined, weekdays: [0] } as CalendarEvent;
    setTimes(weekly, { end: "05:00" });
    expect(weekly.end).toBe(e.end);
    expect(PlanInputSchema.safeParse(plan()).success).toBe(true);
    expect(PlanInputSchema.safeParse(plan((p) => (p.events = [{ ...flight, date: undefined, weekdays: [0] }]))).success).toBe(false);
  });
});
