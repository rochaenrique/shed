import { describe, expect, it } from "vitest";
import { compileCapacity } from "./compile";
import { emptyPlan } from "./examples";
import { busyIntervals, occurrencesOn, toMinutes } from "./events";
import { eventChangesToText, eventsToText, holidaysToText, parseEventChangesText, parseEventsText, parseHolidaysText } from "./events-text";
import { layoutDay, type LayoutCell } from "./layout";
import { schedule } from "./schedule";
import { EventSchema, PlanInputSchema, type CalendarEvent, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { gridFromWeekday } from "./week-grid";

const START = "2026-12-07"; // Monday
let n = 0;
const newId = () => `id${++n}`;

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  patch(p);
  return p;
}
const calc: CalendarEvent = { id: "calc", title: "Calculus II", category: "class", start: "09:00", end: "10:30", weekdays: [0, 2], from: START, to: "2026-12-18" };

describe("event occurrences", () => {
  it("repeats on weekdays inside its dates", () => {
    const p = plan((p) => (p.events = [calc]));
    expect(occurrencesOn(p, "2026-12-07").map((o) => o.title)).toEqual(["Calculus II"]);
    expect(occurrencesOn(p, "2026-12-08")).toEqual([]);
    expect(occurrencesOn(p, "2026-12-16")).toHaveLength(1);
    expect(occurrencesOn(p, "2026-12-21")).toEqual([]);
  });

  it("applies cancel, move and replace on single dates, and holidays by category", () => {
    const p = plan((p) => {
      p.events = [calc];
      p.eventChanges = [
        { id: "c1", eventId: "calc", date: "2026-12-07", cancel: true },
        { id: "c2", eventId: "calc", date: "2026-12-09", start: "11:00", end: "12:00" },
        { id: "c3", eventId: "calc", date: "2026-12-16", title: "Calculus II exam", category: "exam" },
      ];
      p.holidays = [{ id: "h", from: "2026-12-14", to: "2026-12-18", categories: ["class"], label: "No classes" }];
    });
    expect(occurrencesOn(p, "2026-12-07")).toEqual([]);
    expect(occurrencesOn(p, "2026-12-07", true)[0].cancelled).toBe("change");
    expect(occurrencesOn(p, "2026-12-09")[0]).toMatchObject({ start: toMinutes("11:00"), end: toMinutes("12:00"), change: "moved" });
    // the holiday cancels the class, but the exam replacing it keeps the slot
    expect(occurrencesOn(p, "2026-12-14")).toEqual([]);
    expect(occurrencesOn(p, "2026-12-16")[0]).toMatchObject({ title: "Calculus II exam", category: "exam", change: "replaced" });
  });

  it("blocks buffers before and after, merged", () => {
    const occ = occurrencesOn(
      plan((p) => (p.events = [{ ...calc, before: 30, after: 15 }, { id: "b", title: "Lab", category: "class", start: "10:30", end: "11:00", weekdays: [0] }])),
      START,
    );
    expect(busyIntervals(occ)).toEqual([[8 * 60 + 30, 11 * 60]]); // calc ends 10:45 with its buffer, Lab runs to 11:00
  });
});

describe("capacity with events", () => {
  it("without a week grid, an event takes its length off the day's hours", () => {
    const days = compileCapacity(plan((p) => (p.events = [{ ...calc, before: 30 }])));
    expect(days[0].concrete).toBe(4); // 6h − 2h (class + commute)
    expect(days[1].concrete).toBe(6);
    // the free time is laid out from 09:00, around the event
    expect(days[0].windows).toEqual([[10 * 60 + 30, 14 * 60 + 30]]);
  });

  it("work during it: from that time on the event takes no time, and the change reads back as text", () => {
    const p = plan((p) => {
      p.events = [{ ...calc, before: 30 }];
      p.eventChanges = [{ id: "f1", eventId: "calc", date: "2026-12-07", free: "09:30" }];
    });
    const days = compileCapacity(p);
    expect(days[0].concrete).toBe(5); // 6h − 1h (the commute and the first half hour)
    expect(days[0].windows[0][0]).toBe(9 * 60 + 30);
    expect(occurrencesOn(p, "2026-12-07")[0]).toMatchObject({ title: "Calculus II", freeFrom: 9 * 60 + 30 });
    const both = "2026-12-07 Calculus II: cancel\n2026-12-09 Calculus II: work from 09:45\n2026-12-14 Calculus II: 10:00-11:30 · work from 10:30";
    const r = parseEventChangesText(both, [], [calc], newId);
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.value.map((c) => c.free ?? null)).toEqual([null, "09:45", "10:30"]);
    expect(eventChangesToText(r.value, [calc])).toBe(both);
  });

  it("work during it at part capacity: only that share (or length) of the freed time counts", () => {
    const at = (c: Partial<PlanInput["eventChanges"][number]>) =>
      compileCapacity(
        plan((p) => {
          p.events = [{ ...calc, before: 30 }];
          p.eventChanges = [{ id: "f1", eventId: "calc", date: "2026-12-07", free: "09:30", ...c }];
        }),
      )[0];
    // 1h freed (09:30–10:30): all of it gives 5h, half of it 4h30, 30 minutes the same, 15 minutes 4h15
    expect(at({}).concrete).toBe(5);
    expect(at({ freeShare: 0.5 }).concrete).toBe(4.5);
    expect(at({ freeMinutes: 30 }).concrete).toBe(4.5);
    expect(at({ freeMinutes: 15 }).concrete).toBe(4.25);
    // only that much of it is open, from when the work starts: 30m of the hour is 09:30–10:00, never more
    expect(at({ freeShare: 0.5 }).windows[0]).toEqual([9 * 60 + 30, 10 * 60]);
    expect(at({ freeMinutes: 30 }).windows[0]).toEqual([9 * 60 + 30, 10 * 60]);
    expect(at({ freeMinutes: 15 }).windows[0]).toEqual([9 * 60 + 30, 9 * 60 + 45]);
    // as text: "work from 09:30 at 50%" / "at 30m", and back
    const text = "2026-12-07 Calculus II: work from 09:30 at 50%\n2026-12-09 Calculus II: work from 09:45 at 30m";
    const r = parseEventChangesText(text, [], [calc], newId);
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.value.map((c) => [c.freeShare ?? null, c.freeMinutes ?? null])).toEqual([[0.5, null], [null, 30]]);
    expect(eventChangesToText(r.value, [calc])).toBe(text);
    expect(parseEventChangesText("2026-12-07 Calculus II: work from 09:30 at 0%", [], [calc], newId).ok).toBe(false);
  });

  it("with a week grid, only the overlap with available time counts", () => {
    const days = compileCapacity(
      plan((p) => {
        p.capacity.weekGrid = gridFromWeekday([6, 6, 6, 6, 6, 6, 6], 10); // 10:00-16:00
        p.events = [calc]; // 09:00-10:30 overlaps 30 minutes
      }),
    );
    expect(days[0].concrete).toBe(5.5);
    expect(days[0].windows).toEqual([[10 * 60 + 30, 16 * 60]]);
  });

  it("dated changes apply after events", () => {
    const days = compileCapacity(
      plan((p) => {
        p.events = [calc];
        p.capacity.exceptions = [{ id: "x", from: START, to: START, op: "add", value: -1, label: "" }];
      }),
    );
    expect(days[0].concrete).toBe(3.5);
    expect(days[0].windows.reduce((s, [a, b]) => s + b - a, 0)).toBe(3.5 * 60);
  });
});

describe("day layout at clock times", () => {
  const cell = (bucketIndex: number, hours: number, extra: Partial<LayoutCell> = {}): LayoutCell => ({ bucketIndex, hours, minSession: 0.5, mixing: 0.5, deadlineRank: bucketIndex, ...extra });

  it("places sessions inside the free windows, in one piece each at medium mixing", () => {
    const s = layoutDay([cell(0, 2), cell(1, 1.5)], [[9 * 60, 10 * 60 + 30], [12 * 60, 16 * 60]]);
    for (const x of s) {
      const inside = [[9, 10.5], [12, 16]].some(([a, b]) => x.start >= a && x.start + x.duration <= b);
      expect(inside).toBe(true);
    }
    expect(s.filter((x) => x.bucketIndex === 0)).toHaveLength(1);
    expect(s.filter((x) => x.bucketIndex === 1)).toHaveLength(1);
  });

  it("keeps a sitting whole and splits only above its max", () => {
    const t = layoutDay([cell(0, 3, { sitting: { min: 1.5, max: 1.5 }, mixing: 1 }), cell(1, 1, { mixing: 1 })], [[9 * 60, 18 * 60]]);
    const a = t.filter((x) => x.bucketIndex === 0);
    expect(a.every((x) => x.duration >= 1.5)).toBe(true);
    expect(a.reduce((s, x) => s + x.duration, 0)).toBe(3);
  });

  it("honours a time-of-day preference when there is room", () => {
    const s = layoutDay([cell(0, 2), cell(1, 1, { when: [18 * 60, 24 * 60] })], [[9 * 60, 12 * 60], [18 * 60, 22 * 60]]);
    expect(s.find((x) => x.bucketIndex === 1)!.start).toBeGreaterThanOrEqual(18);
  });

  it("puts timed pins at their time and lays the rest around them", () => {
    const s = layoutDay([cell(0, 2, { pins: [{ start: 60, hours: 0.75 }] }), cell(1, 2)], [[60, 150], [9 * 60, 12 * 60]]);
    expect(s[0]).toMatchObject({ bucketIndex: 0, start: 1, duration: 0.75, pinned: true });
    expect(s.filter((x) => !x.pinned).every((x) => x.start >= 1.75)).toBe(true);
  });

  it("puts prerequisites first", () => {
    const s = layoutDay([cell(0, 1, { deadlineRank: 5 }), cell(1, 1, { deadlineRank: 0, preds: [0] })], [[9 * 60, 12 * 60]]);
    expect(s.find((x) => x.bucketIndex === 0)!.start).toBeLessThan(s.find((x) => x.bucketIndex === 1)!.start);
  });

  it("marks time that doesn't fit the windows as outside", () => {
    const s = layoutDay([cell(0, 3)], [[9 * 60, 11 * 60]]);
    expect(s.some((x) => x.outside)).toBe(true);
    expect(s.reduce((a, x) => a + x.duration, 0)).toBe(3);
  });
});

describe("events end to end", () => {
  it("never plans work during an event", async () => {
    const p = plan((p) => {
      p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 8); // 08:00-16:00
      p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
      p.events = [{ ...calc, start: "10:00", end: "12:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }];
      p.work = [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 40 } }];
    });
    const s = await schedule(p, createNodeSolver());
    for (const d of s.days.filter((d) => d.date <= "2026-12-18")) for (const x of d.sessions) expect(x.start >= 12 || x.start + x.duration <= 10).toBe(true);
    expect(s.days[0].capacity).toBe(6);
  });

  it("work 30m during lunch on a full day: never more than those 30m inside lunch", async () => {
    const p = plan((p) => {
      p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 8); // 08:00-16:00
      p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
      p.events = [{ id: "lunch", title: "Lunch", category: "", start: "12:00", end: "13:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }];
      p.eventChanges = [{ id: "f1", eventId: "lunch", date: START, free: "12:00", freeMinutes: 30 }];
      p.work = [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 80 } }];
    });
    const s = await schedule(p, createNodeSolver());
    const inLunch = s.days[0].sessions.reduce((m, x) => m + Math.max(0, Math.min(13, x.start + x.duration) - Math.max(12, x.start)), 0);
    expect(inLunch).toBeLessThanOrEqual(0.5);
  });
});

describe("event text", () => {
  const horizon = { start: START, end: "2026-12-20" };
  it("round-trips events, changes and holidays", () => {
    const evText = "Mon, Wed 09:00-10:30 class: Calculus II, 2026-12-07..2026-12-18, before 30m, after 15m\nMon-Fri 08:00-08:45 commute: Bus\n2026-12-12 19:00-23:00 Dinner";
    const ev = parseEventsText(evText, [], newId);
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    expect(ev.value[0]).toMatchObject({ title: "Calculus II", category: "class", weekdays: [0, 2], before: 30, after: 15, from: START, to: "2026-12-18" });
    expect(ev.value[2]).toMatchObject({ date: "2026-12-12", title: "Dinner", category: "" });
    expect(eventsToText(ev.value, horizon)).toBe(evText);

    const chText = "2026-12-07 Calculus II: cancel\n2026-12-09 Calculus II: 11:00-12:00\n2026-12-16 Calculus II: replace with exam: Final";
    const ch = parseEventChangesText(chText, [], ev.value, newId);
    expect(ch.ok).toBe(true);
    if (!ch.ok) return;
    expect(eventChangesToText(ch.value, ev.value)).toBe(chText);

    const hText = "2026-12-22..2027-01-07 no class, commute: Christmas";
    const h = parseHolidaysText(hText, [], newId);
    expect(h.ok && h.value[0]).toMatchObject({ categories: ["class", "commute"], label: "Christmas" });
    expect(h.ok && holidaysToText(h.value)).toBe(hText);
  });

  it("round-trips a marker, and an event without one stays without the field", () => {
    const text = "Mon, Fri 18:00-18:10 sport: Stretch, marker, before 10m\nTue 09:00-10:00 class: Lab";
    const r = parseEventsText(text, [], newId);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0].marker).toBe(true);
    expect("marker" in r.value[1]).toBe(false);
    expect(eventsToText(r.value, horizon)).toBe(text);
    expect(EventSchema.parse(r.value[0]).marker).toBe(true);
    expect(EventSchema.parse({ ...r.value[1] }).marker).toBeUndefined();
  });

  it("explains mistakes by line", () => {
    const r = parseEventsText("Mon 10:00-09:00 Backwards\nsomeday 09:00-10:00 X", [], newId);
    expect(!r.ok && r.errors).toEqual([expect.stringMatching(/^Line 1: .*ends before/), expect.stringMatching(/^Line 2: /)]);
    const c = parseEventChangesText("2026-12-07 Nothing: cancel", [], [], newId);
    expect(!c.ok && c.errors[0]).toMatch(/no event called/);
  });

  it("finds the event that happens that day when two share a name and time", () => {
    const evs = [
      { id: "tue", title: "SO", category: "class", start: "09:00", end: "11:00", weekdays: [1] },
      { id: "fri", title: "SO", category: "class", start: "09:00", end: "11:00", weekdays: [4] },
    ];
    // 2026-12-18 is a Friday
    const r = parseEventChangesText("2026-12-18 SO @09:00: replace with exam: SO test 09:00-10:00\n2026-12-15 SO: cancel", [], evs, newId);
    expect(r.ok && r.value.map((c) => c.eventId)).toEqual(["fri", "tue"]);
    expect(r.ok && r.value[0]).toMatchObject({ title: "SO test", category: "exam", end: "10:00" });
    const wrong = parseEventChangesText("2026-12-16 SO: cancel", [], evs, newId);
    expect(!wrong.ok && wrong.errors[0]).toMatch(/doesn't happen on 2026-12-16 \(Wed\)/);
  });
});

describe("day layout without a week grid", () => {
  const cell = (bucketIndex: number, hours: number, extra: Partial<LayoutCell> = {}): LayoutCell => ({ bucketIndex, hours, minSession: 0.5, mixing: 0.5, deadlineRank: bucketIndex, ...extra });
  it("lets an evening preference and an early pin use time outside the guessed day", () => {
    const s = layoutDay([cell(0, 2), cell(1, 1.5, { when: [18 * 60, 24 * 60] }), cell(2, 0.75, { pins: [{ start: 7 * 60 + 30, hours: 0.75 }] })], [[9 * 60, 13 * 60 + 15]], { soft: true, busy: [[11 * 60, 12 * 60]] });
    expect(s.find((x) => x.bucketIndex === 1)!.start).toBe(18);
    expect(s.find((x) => x.bucketIndex === 2)).toMatchObject({ start: 7.5, pinned: true });
    expect(s.some((x) => x.outside)).toBe(false);
  });
});

describe("clock windows and a time zone per date (TODO 30)", () => {
  it("reads and prints them as a dated change", async () => {
    const { parseExceptionsText, exceptionsToText } = await import("./text-format");
    const t = "2026-11-30 = 10:00-11:00, 21:00-23:00 @America/Sao_Paulo Plane";
    const r = parseExceptionsText(t, [], () => "x");
    expect(r.ok && r.value[0]).toMatchObject({ op: "windows", windows: ["10:00-11:00", "21:00-23:00"], tz: "America/Sao_Paulo", label: "Plane" });
    expect(r.ok && exceptionsToText(r.value)).toBe(t);
    expect(parseExceptionsText("2026-11-30 = 10:00-11:00 @Mars/Base", [], () => "x").ok).toBe(false);
    // plain hours still work
    expect(parseExceptionsText("2026-11-30 = 2h", [], () => "x")).toMatchObject({ ok: true, value: [{ op: "set", value: 2 }] });
  });

  it("make the day's free time exactly those windows, and the layout uses them", async () => {
    const p = plan((p) => {
      p.capacity.exceptions = [{ id: "plane", from: START, to: START, op: "windows", value: 0, label: "Plane", windows: ["21:00-23:00"], tz: "America/Sao_Paulo" }];
      p.work = [{ id: "fc", name: "Flashcards", color: "#ffffff", deadline: START, demand: { kind: "fixed", hours: 1.5 } }];
    });
    const days = compileCapacity(p);
    expect(days[0]).toMatchObject({ concrete: 2, windows: [[21 * 60, 23 * 60]] });
    const s = await schedule(p, createNodeSolver());
    expect(s.days[0].tz).toBe("America/Sao_Paulo");
    expect(s.days[0].sessions[0]).toMatchObject({ start: 21, duration: 1.5 });
    const { planToIcs } = await import("./ics");
    expect(planToIcs(p, s, [], { events: false, blocks: true, markers: false, alarmMinutes: null, now: new Date(0) })).toContain("DTSTART;TZID=America/Sao_Paulo:20261207T210000");
  });
});

describe("routines that follow others (a shower after each ride)", () => {
  const ride: CalendarEvent = { id: "ride", title: "Bike ride", category: "sport", start: "18:00", end: "19:30", weekdays: [0, 5] };
  const ride2: CalendarEvent = { id: "ride2", title: "Bike commute", category: "sport", start: "08:00", end: "08:45", weekdays: [5] };
  const school: CalendarEvent = { id: "sd", title: "SD", category: "class", start: "14:00", end: "18:30", weekdays: [1] };
  const shower: CalendarEvent = { id: "sh", title: "Shower", category: "routine", start: "21:00", end: "21:20", weekdays: [0, 1, 2, 3, 4, 5, 6], flex: { earlier: 180, later: 120 }, follows: { match: "bike" }, prefersAfter: "class" };
  const at = (p: PlanInput, date: string) => occurrencesOn(p, date).filter((o) => o.eventId === "sh").map((o) => [toClockT(o.start), toClockT(o.end), o.followsTitle ?? null]);
  const toClockT = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  it("after each ride; after school when there's none; else at its own time", () => {
    const p = plan((p) => (p.events = [ride, ride2, school, shower]));
    expect(at(p, "2026-12-07")).toEqual([["19:30", "19:50", "Bike ride"]]); // Mon: ride
    expect(at(p, "2026-12-08")).toEqual([["18:30", "18:50", null]]); // Tue: right after school
    expect(at(p, "2026-12-09")).toEqual([["21:00", "21:20", null]]); // Wed: its own time
    expect(at(p, "2026-12-12")).toEqual([
      ["08:45", "09:05", "Bike commute"],
      ["19:30", "19:50", "Bike ride"],
    ]); // Sat: two rides, two showers
  });

  it("a cancelled or replaced ride (even one still called bike): the shower goes back to its own time", () => {
    const p = plan((p) => {
      p.events = [ride, shower];
      p.eventChanges = [{ id: "c1", eventId: "ride", date: "2026-12-07", cancel: true }];
    });
    expect(at(p, "2026-12-07")).toEqual([["21:00", "21:20", null]]);
    p.eventChanges = [{ id: "c2", eventId: "ride", date: "2026-12-07", title: "Bike repair", start: "17:00", end: "18:00" }];
    expect(at(p, "2026-12-07")).toEqual([["21:00", "21:20", null]]);
  });

  it("its time fixed that day (dinner took its place): it stays where you put it", () => {
    const p = plan((p) => {
      p.events = [ride, shower, { ...shower, id: "sh2", follows: { match: "bike", only: true }, start: "00:00", end: "00:20", flex: undefined, prefersAfter: undefined }];
      p.eventChanges = [
        { id: "c1", eventId: "sh", date: "2026-12-07", start: "21:30", end: "21:50" },
        { id: "c2", eventId: "sh2", date: "2026-12-07", start: "22:00", end: "22:20" },
      ];
    });
    const day = occurrencesOn(p, "2026-12-07").filter((o) => o.eventId.startsWith("sh"));
    expect(day.map((o) => [o.eventId, toClockT(o.start), o.followsTitle ?? null, o.change])).toEqual([
      ["sh", "21:30", null, "moved"],
      ["sh2", "22:00", null, "moved"],
    ]);
  });

  it("only after them, when written with a length; a gap; the time after a ride is kept for it", () => {
    const p = plan((p) => (p.events = [ride, { ...shower, flex: undefined, prefersAfter: undefined, start: "00:00", end: "00:20", follows: { match: "bike", gap: 10, only: true } }]));
    expect(at(p, "2026-12-07")).toEqual([["19:40", "20:00", "Bike ride"]]);
    expect(at(p, "2026-12-09")).toEqual([]);
  });

  it("reads and prints both forms", () => {
    const text = "daily 20m routine: Shower, follows bike +10m\ndaily 21:00-21:20 routine: Shower, flex -3h +2h, follows bike, prefer after class";
    const r = parseEventsText(text, [], newId);
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.value[0]).toMatchObject({ start: "00:00", end: "00:20", follows: { match: "bike", gap: 10, only: true } });
    expect(r.value[1]).toMatchObject({ start: "21:00", follows: { match: "bike" }, prefersAfter: "class" });
    expect(eventsToText(r.value, plan().horizon)).toBe(text);
  });
});

describe("an occurrence moved to another day (the big ride on Sunday this week)", () => {
  // Sat 12 → Sun 13 Dec
  const SAT = "2026-12-12";
  const SUN = "2026-12-13";
  const ride: CalendarEvent = { id: "ride", title: "Big ride", category: "sport", start: "08:00", end: "12:00", weekdays: [5] };
  const moved = (patch: Partial<PlanInput["eventChanges"][number]> = {}) =>
    plan((p) => {
      p.events = [ride];
      p.eventChanges = [{ id: "m", eventId: "ride", date: SAT, day: SUN, ...patch }];
    });
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  it("happens on the new day at its time, and not on its own (shown there as moved away)", () => {
    const p = moved();
    expect(occurrencesOn(p, SAT)).toEqual([]);
    expect(occurrencesOn(p, SAT, true)).toMatchObject([{ eventId: "ride", cancelled: "change", movedTo: SUN }]);
    expect(occurrencesOn(p, SUN)).toMatchObject([{ eventId: "ride", date: SUN, start: toMinutes("08:00"), end: toMinutes("12:00"), change: "moved", movedFrom: SAT }]);
    // the next week is as usual
    expect(occurrencesOn(p, "2026-12-19")).toHaveLength(1);
    expect(occurrencesOn(p, "2026-12-20")).toEqual([]);
  });

  it("with a new time too; a cancel wins over the move", () => {
    expect(occurrencesOn(moved({ start: "15:00", end: "19:00" }), SUN).map((o) => `${clock(o.start)}-${clock(o.end)}`)).toEqual(["15:00-19:00"]);
    const c = moved({ cancel: true });
    expect(occurrencesOn(c, SUN)).toEqual([]);
    expect(occurrencesOn(c, SAT, true)[0]).toMatchObject({ cancelled: "change" });
    expect(occurrencesOn(c, SAT, true)[0].movedTo).toBeUndefined();
  });

  it("the planner sees it there: Saturday's time comes back, Sunday's goes", async () => {
    const before = compileCapacity(plan((p) => (p.events = [ride])));
    const after = compileCapacity(moved());
    const hours = (days: typeof after, d: string) => days.find((x) => x.date === d)!.concrete;
    expect([hours(before, SAT), hours(before, SUN)]).toEqual([2, 6]);
    expect([hours(after, SAT), hours(after, SUN)]).toEqual([6, 2]);
    const p = moved();
    p.horizon = { start: SAT, end: SUN };
    p.work = [{ id: "t", name: "Write", color: "#336699", demand: { kind: "fixed", hours: 7 }, deadline: SUN }];
    const s = await schedule(p, createNodeSolver());
    const sun = s.days.find((d) => d.date === SUN)!;
    expect(sun.sessions.length).toBeGreaterThan(0);
    // nothing is planned during the ride on Sunday; Saturday morning is free for work
    for (const x of sun.sessions) expect(x.start >= 12 || x.start + x.duration <= 8).toBe(true);
    expect(s.days.find((d) => d.date === SAT)!.sessions.some((x) => x.start < 12)).toBe(true);
  });

  it("conflicts as a time change: it stays where it was put, and routines move around it", () => {
    const gym: CalendarEvent = { id: "gym", title: "Gym", category: "sport", start: "18:00", end: "19:00", weekdays: [5], flex: { earlier: 60, later: 60 } };
    const lunch: CalendarEvent = { id: "lunch", title: "Lunch", category: "meal", start: "12:00", end: "12:45", weekdays: [0, 1, 2, 3, 4, 5, 6], flex: { earlier: 0, later: 180 } };
    const dinner: CalendarEvent = { id: "dinner", title: "Dinner out", category: "social", start: "18:00", end: "19:30", weekdays: [6] };
    const p = plan((p) => {
      p.events = [ride, gym, lunch, dinner];
      p.eventChanges = [
        { id: "m1", eventId: "ride", date: SAT, day: SUN, start: "11:00", end: "13:00" },
        { id: "m2", eventId: "gym", date: SAT, day: SUN },
      ];
    });
    const sun = occurrencesOn(p, SUN).map((o) => `${o.title} ${clock(o.start)}`);
    // lunch waits for the ride; the gym stays at 18:00 over dinner (as a fixed time would), it doesn't flex
    expect(sun).toEqual(["Big ride 11:00", "Lunch 13:00", "Dinner out 18:00", "Gym 18:00"]);
    expect(occurrencesOn(p, SAT).map((o) => `${o.title} ${clock(o.start)}`)).toEqual(["Lunch 12:00"]);
  });

  it("what follows it goes along (a shower after the ride)", () => {
    const shower: CalendarEvent = { id: "sh", title: "Shower", category: "routine", start: "00:00", end: "00:20", weekdays: [0, 1, 2, 3, 4, 5, 6], follows: { match: "ride", only: true } };
    const p = moved();
    p.events.push(shower);
    expect(occurrencesOn(p, SAT)).toEqual([]);
    expect(occurrencesOn(p, SUN).map((o) => `${o.title} ${clock(o.start)}`)).toEqual(["Big ride 08:00", "Shower 12:00"]);
  });

  it("reads and prints as text, and plans without it still load", () => {
    const changes = [
      { id: "a", eventId: "ride", date: SAT, day: SUN },
      { id: "b", eventId: "ride", date: "2026-12-19", day: "2026-12-18", start: "15:00", end: "19:00" },
    ];
    const text = eventChangesToText(changes, [ride]);
    expect(text).toBe("2026-12-12 Big ride: move to 2026-12-13\n2026-12-19 Big ride: move to 2026-12-18 15:00-19:00");
    const r = parseEventChangesText(text, changes, [ride], newId);
    expect(r.ok && r.value).toEqual(changes);
    expect(parseEventChangesText("2026-12-12 Big ride: move to Sunday", [], [ride], newId).ok).toBe(false);
    // the field is optional: an older plan's changes parse as before
    const old = PlanInputSchema.parse(JSON.parse(JSON.stringify(plan((p) => ((p.events = [ride]), (p.eventChanges = [{ id: "c", eventId: "ride", date: SAT, cancel: true }]))))));
    expect(old.eventChanges).toEqual([{ id: "c", eventId: "ride", date: SAT, cancel: true }]);
    expect(PlanInputSchema.parse(JSON.parse(JSON.stringify(moved()))).eventChanges[0].day).toBe(SUN);
  });
});
