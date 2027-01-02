import { describe, expect, it } from "vitest";
import { planToIcs } from "@/core/ics";
import type { PlanInput } from "@/core/schema";
import { dayPlan } from "@/test/day-plan";
import { addCalendar, type CalendarImport, IMPORT_DEFAULTS, type ImportOptions, importText, pickRow, readCalendar, roomsIn, rowsAs, zoneFor } from "./calendar-import";

/** The days of the plan: 7 to 20 Dec 2026; today is Wednesday the 9th. */
const today = "2026-12-09";
const cal = (...events: string[][]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Term", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const timed = (uid: string, title: string, day: string, from: string, to: string, ...more: string[]) => [`UID:${uid}`, `SUMMARY:${title}`, `DTSTART:${day}T${from}00`, `DTEND:${day}T${to}00`, ...more];
const whole = (uid: string, title: string, from: string, to: string, ...more: string[]) => [`UID:${uid}`, `SUMMARY:${title}`, `DTSTART;VALUE=DATE:${from}`, `DTEND;VALUE=DATE:${to}`, ...more];
const ALGEBRA = timed("alg", "Algebra", "20261207", "1000", "1130", "RRULE:FREQ=WEEKLY;BYDAY=MO,TH", "LOCATION:B12", "CATEGORIES:Class");

const read = (text: string, p: PlanInput) => readCalendar(text, p, today, "Europe/Madrid");
const add = (p: PlanInput, r: CalendarImport, opts: Partial<ImportOptions> = {}) => {
  const d = structuredClone(p);
  addCalendar(d, r.rows, { ...IMPORT_DEFAULTS, ...opts }, today);
  return d;
};
const states = (r: CalendarImport) => r.rows.map((x) => [x.title, x.group, x.state, x.include, ...(x.note ? [x.note] : [])]);
const mine = (p: PlanInput) => p.events.filter((e) => e.id.startsWith("ics-"));

describe("what is found", () => {
  const text = cal(
    ALGEBRA,
    timed("call", "Call", "20261211", "1500", "1530"),
    timed("old", "Old call", "20261208", "1500", "1530"),
    timed("late", "Next term", "20270115", "1500", "1530"),
    timed("free", "Open door", "20261211", "1700", "1800", "TRANSP:TRANSPARENT"),
    timed("no", "Dropped", "20261211", "1900", "2000", "STATUS:CANCELLED"),
    whole("trip", "Trip", "20261212", "20261214", "TRANSP:TRANSPARENT"),
  );
  it("grouped, with what is over or free not picked", () => {
    const r = read(text, dayPlan());
    expect(states(r)).toEqual([
      ["Algebra", "weekly", "new", true],
      ["Old call", "past", "new", false, "over"],
      ["Call", "once", "new", true],
      ["Open door", "once", "new", false, "you're free during it, says the calendar"],
      ["Trip", "days", "new", true],
      ["Next term", "past", "new", false, "after the plan's end"],
    ]);
    expect(r.problems).toEqual([{ what: "Dropped", why: "cancelled in the calendar" }]);
    expect(r.rows.map((x) => x.when)).toEqual(["Mon, Thu 10:00–11:30, from Dec 7", "Tue Dec 8 15:00–15:30", "Fri Dec 11 15:00–15:30", "Fri Dec 11 17:00–18:00", "Dec 12 – Dec 13", "Fri Jan 15, 2027 15:00–15:30"]);
    expect(r.rows[0].times).toBe(4);
    expect(importText(r.rows)).toBe("Add 2 events and 1 marker");
  });
  it("added with the calendar's category (as the plan spells it), a room after the name, whole days as a marker or days off", () => {
    const p = dayPlan();
    const r = read(text, p);
    expect(roomsIn(r.rows, p)).toEqual(["B12"]);
    const d = add(p, r);
    expect(mine(d).map((e) => [e.title, e.category, e.place])).toEqual([["Algebra (B12)", "class", undefined], ["Call", "", undefined]]);
    expect(d.markers.at(-1)).toMatchObject({ date: "2026-12-12", title: "Trip (until Dec 13)" });
    const trip = r.rows.find((x) => x.title === "Trip")!;
    const off = add(p, { ...r, rows: rowsAs(r.rows, [trip.id], "off") });
    expect(off.markers).toEqual(p.markers);
    expect(off.capacity.exceptions.at(-1)).toMatchObject({ from: "2026-12-12", to: "2026-12-13", op: "set", value: 0, label: "Trip" });
  });
  it("a place of the plan is the place; one category and one project for all", () => {
    const p = { ...dayPlan(), places: [{ name: "b12" }] };
    const d = add(p, read(text, p), { category: "class", project: "admin" });
    expect(mine(d).map((e) => [e.title, e.category, e.place, e.projectId])).toEqual([["Algebra", "class", "b12", "admin"], ["Call", "class", undefined, "admin"]]);
  });
});

describe("the same calendar again", () => {
  const first = add(dayPlan(), read(cal(ALGEBRA, timed("call", "Call", "20261211", "1500", "1530"), whole("trip", "Trip", "20261212", "20261213")), dayPlan()));
  it("nothing new: nothing to add", () => {
    const r = read(cal(ALGEBRA, timed("call", "Call", "20261211", "1500", "1530"), whole("trip", "Trip", "20261212", "20261213")), first);
    expect(r.rows.map((x) => x.state)).toEqual(["there", "there", "there"]);
    expect(importText(pickRow(r.rows, r.rows.map((x) => x.id), true))).toBe("Nothing picked");
  });
  it("updates what changed and keeps what you set", () => {
    const own = structuredClone(first);
    const [algebra, call] = mine(own);
    call.category = "family";
    call.before = 15;
    own.eventChanges.push({ id: "mine", eventId: algebra.id, date: "2026-12-10", start: "12:00", end: "13:00" });
    const r = read(cal([...ALGEBRA, "EXDATE:20261210T100000,20261214T100000"], timed("call", "Call", "20261212", "1600", "1630"), whole("trip", "Trip", "20261212", "20261213", "STATUS:CANCELLED")), own);
    expect(r.rows.map((x) => [x.title, x.state, x.note])).toEqual([["Algebra", "changed", "1 date changed"], ["Call", "changed", "was Fri Dec 11 15:00–15:30"], ["Trip", "gone", undefined]]);
    expect(importText(r.rows)).toBe("Update 2, remove 1");
    const d = add(own, r);
    expect(d.events).toHaveLength(own.events.length);
    expect(mine(d)[1]).toEqual({ ...call, date: "2026-12-12", start: "16:00", end: "16:30" });
    // the date you changed yourself stays yours
    expect(d.eventChanges.filter((c) => c.eventId === algebra.id).map((c) => [c.id === "mine", c.date, !!c.cancel])).toEqual([[true, "2026-12-10", false], [false, "2026-12-14", true]]);
    expect(d.markers).toEqual(dayPlan().markers);
    expect(read(cal([...ALGEBRA, "EXDATE:20261210T100000,20261214T100000"], timed("call", "Call", "20261212", "1600", "1630")), d).rows.map((x) => x.state)).toEqual(["there", "there"]);
  });
  it("read for the calendar's own zone once, it is the next time too", () => {
    const text = cal([...timed("z", "Lecture", "", "", "").slice(0, 2), "DTSTART;TZID=Europe/Berlin:20261211T100000", "DTEND;TZID=Europe/Berlin:20261211T110000"]);
    const r = readCalendar(text, dayPlan(), today, "America/Sao_Paulo");
    expect([r.zones, r.rows[0].when]).toEqual([["Europe/Berlin"], "Fri Dec 11 06:00–07:00"]);
    const d = add(dayPlan(), readCalendar(text, dayPlan(), today, "Europe/Berlin"));
    expect(mine(d)[0].start).toBe("10:00");
    expect([zoneFor(text, d, today, "America/Sao_Paulo"), zoneFor(text, dayPlan(), today, "America/Sao_Paulo")]).toEqual(["Europe/Berlin", "America/Sao_Paulo"]);
  });
  it("a changed date in another room is read once", () => {
    const text = cal(ALGEBRA, [...timed("alg", "Algebra", "20261214", "1000", "1130", "LOCATION:C3"), "RECURRENCE-ID:20261214T100000"]);
    const d = add(dayPlan(), read(text, dayPlan()));
    expect(d.eventChanges.at(-1)).toMatchObject({ date: "2026-12-14", title: "Algebra (C3)" });
    expect(read(text, d).rows[0].state).toBe("there");
  });
  it("dates written one by one, later as a series: the single ones go", () => {
    const at = (d: string) => timed(d, "Lab", d, "0900", "1000");
    const p = { ...dayPlan(), horizon: { start: "2026-12-07", end: "2027-01-31" } };
    const two = add(p, read(cal(at("20261211"), at("20261218")), p));
    expect(mine(two)).toHaveLength(2);
    const r = read(cal(at("20261211"), at("20261218"), at("20261225")), two);
    expect(r.rows.map((x) => x.state)).toEqual(["changed"]);
    expect(mine(add(two, r)).map((e) => [e.weekdays, e.from, e.to])).toEqual([[[4], "2026-12-11", "2026-12-25"]]);
  });
});

describe("what the plan has by another way", () => {
  it("an event typed by hand isn't added twice", () => {
    const p = dayPlan();
    p.events.push({ id: "hand", title: "algebra", category: "class", weekdays: [0, 3], start: "10:00", end: "11:30" });
    expect(states(read(cal(ALGEBRA), p))).toEqual([["Algebra", "weekly", "same", false, "the plan has one like it"]]);
  });
  it("shed's own file brings nothing back", () => {
    const p = dayPlan();
    const sched = null;
    const text = planToIcs(p, sched, [{ id: "a", at: 1, kind: "accept", from: p.horizon.start, to: p.horizon.end, alloc: [{ workId: "proposal", date: "2026-12-10", hours: 1 }] }]);
    const r = read(text, p);
    expect(r.rows.length).toBeGreaterThan(2);
    expect(r.rows.filter((x) => x.include)).toEqual([]);
    expect(add(p, r)).toEqual(p);
  });
});
