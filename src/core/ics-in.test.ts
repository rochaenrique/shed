import { describe, expect, it } from "vitest";
import { icsInPlan, type IcsFound, type IcsPlace } from "./ics-in";
import { readIcs } from "./ics-read";
import { zoneNamed } from "./ics-zones";

/** Reading other calendars' files. The calendars are made up, in the forms Google, Outlook, Apple and a university's timetable write. */

const at: IcsPlace = { horizon: { start: "2026-10-01", end: "2026-12-31" }, zone: "Europe/Madrid" };
const cal = (...lines: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...lines, "END:VCALENDAR", ""].join("\r\n");
const ev = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
const read = (text: string, place = at) => icsInPlan(readIcs(text), place);
const one = (text: string, place = at): IcsFound => {
  const r = read(text, place);
  expect(r.found).toHaveLength(1);
  return r.found[0];
};
const times = (f: IcsFound) => f.events.map((e) => [e.date ?? e.weekdays?.join() ?? `/${e.everyDays} ${e.anchor}`, e.start, e.end, e.from, e.to].filter((x) => x !== undefined).join(" "));

describe("the text", () => {
  it("folded lines, escaped text and quoted parameters", () => {
    const f = one(cal(ev("UID:a", 'DTSTART;TZID="Europe/Madrid":20261005T100000', "DURATION:PT1H30M", "SUMMARY:Algebra\\, part 2\\; with a very long na", " me", "LOCATION:Room\\nB12", "CATEGORIES:Class,Maths")));
    expect([f.title, f.where, f.category]).toEqual(["Algebra, part 2; with a very long name", "Room B12", "Class"]);
    expect(times(f)).toEqual(["2026-10-05 10:00 11:30"]);
  });
  it("says what is wrong with a file that is no calendar", () => {
    expect(() => readIcs("name,hours\nWrite,2")).toThrow(/calendar/);
    expect(() => readIcs("PK\u0003\u0004…")).toThrow(/zip/i);
  });
  it("a broken event is said, and the rest is read", () => {
    const r = read(cal(ev("UID:a", "SUMMARY:No date"), ev("UID:b", "SUMMARY:Bad", "DTSTART:2026-10-05"), ev("UID:c", "SUMMARY:Good", "DTSTART:20261005T100000", "DTEND:20261005T110000")));
    expect(r.found.map((f) => f.title)).toEqual(["Good"]);
    expect(r.problems.map((p) => p.what)).toEqual(["No date", "Bad"]);
  });
  it("tasks in a calendar are said", () => {
    expect(read(cal("BEGIN:VTODO", "UID:t", "SUMMARY:Buy paint", "END:VTODO")).problems).toHaveLength(1);
  });
});

describe("times and zones", () => {
  const single = (start: string, end: string) => times(one(cal(ev("UID:a", "SUMMARY:Call", start, end))));
  it("UTC, a named zone, Outlook's names and no zone at all", () => {
    expect(single("DTSTART:20261005T080000Z", "DTEND:20261005T090000Z")).toEqual(["2026-10-05 10:00 11:00"]);
    // after the clocks go back
    expect(single("DTSTART:20261102T080000Z", "DTEND:20261102T090000Z")).toEqual(["2026-11-02 09:00 10:00"]);
    expect(single("DTSTART;TZID=America/New_York:20261005T180000", "DTEND;TZID=America/New_York:20261005T193000")).toEqual(["2026-10-06 00:00 01:30"]);
    expect(single("DTSTART;TZID=GMT Standard Time:20261005T100000", "DTEND;TZID=GMT Standard Time:20261005T110000")).toEqual(["2026-10-05 11:00 12:00"]);
    expect(single("DTSTART:20261005T100000", "DTEND:20261005T110000")).toEqual(["2026-10-05 10:00 11:00"]);
    expect([zoneNamed("W. Europe Standard Time"), zoneNamed("/mozilla.org/20050126_1/Europe/Lisbon"), zoneNamed("Nowhere/At all")]).toEqual(["Europe/Berlin", "Europe/Lisbon", null]);
  });
  it("on a day lived in another zone, in that zone", () => {
    const away = { ...at, zoneOn: (d: string) => (d === "2026-10-05" ? "Europe/Lisbon" : undefined) };
    const text = cal(ev("UID:a", "SUMMARY:Call", "DTSTART:20261005T080000Z", "DTEND:20261005T090000Z"));
    expect(times(one(text, away))).toEqual(["2026-10-05 09:00 10:00"]);
  });
  it("a weekly one too, on the days lived elsewhere", () => {
    const away = { ...at, zoneOn: (d: string) => (d >= "2026-11-01" ? "Europe/Lisbon" : undefined) };
    const f = one(cal(ev("UID:a", "SUMMARY:Call", "DTSTART;TZID=Europe/Madrid:20261005T100000", "DTEND;TZID=Europe/Madrid:20261005T110000", "RRULE:FREQ=WEEKLY")), away);
    expect(times(f)).toEqual(["0 10:00 11:00 2026-10-05 2026-10-26", "0 09:00 10:00 2026-11-02"]);
  });
  it("over midnight, until midnight and longer than the plan's events can be", () => {
    const f = one(cal(ev("UID:a", "SUMMARY:Party", "DTSTART:20261010T220000", "DTEND:20261011T030000")));
    expect(f.events[0]).toMatchObject({ date: "2026-10-10", start: "22:00", end: "03:00", endDay: 1 });
    expect(single("DTSTART:20261010T220000", "DTEND:20261011T000000")).toEqual(["2026-10-10 22:00 24:00"]);
    expect(one(cal(ev("UID:a", "SUMMARY:Trip", "DTSTART:20261001T120000", "DTEND:20261025T120000"))).days).toMatchObject([{ from: "2026-10-01", to: "2026-10-25" }]);
  });
});

describe("what repeats", () => {
  const weekly = (rule: string, ...more: string[]) => cal(ev("UID:a", "SUMMARY:Algebra", "DTSTART;TZID=Europe/Madrid:20261005T100000", "DTEND;TZID=Europe/Madrid:20261005T113000", `RRULE:${rule}`, ...more));
  it("weekly stays one event, to its end by date or by count", () => {
    expect(times(one(weekly("FREQ=WEEKLY;BYDAY=MO,WE")))).toEqual(["0,2 10:00 11:30 2026-10-05"]);
    expect(times(one(weekly("FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261118T225959Z")))).toEqual(["0,2 10:00 11:30 2026-10-05 2026-11-18"]);
    expect(times(one(weekly("FREQ=WEEKLY;COUNT=4")))).toEqual(["0 10:00 11:30 2026-10-05 2026-10-26"]);
    expect(times(one(weekly("FREQ=DAILY;COUNT=5")))).toEqual(["0,1,2,3,4,5,6 10:00 11:30 2026-10-05 2026-10-09"]);
  });
  it("every second week is an event for each weekday, on its own dates", () => {
    expect(times(one(weekly("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")))).toEqual(["/14 2026-10-05 10:00 11:30 2026-10-05", "/14 2026-10-08 10:00 11:30 2026-10-08"]);
    // the week starts on Sunday: the Sunday before belongs to the week of that Monday
    const sunday = (wkst: string) => one(weekly(`FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=${wkst}`)).events.map((e) => e.anchor).sort();
    expect([sunday("MO"), sunday("SU")]).toEqual([["2026-10-05", "2026-10-11"], ["2026-10-05", "2026-10-18"]]);
    expect(times(one(weekly("FREQ=DAILY;INTERVAL=3")))).toEqual(["/3 2026-10-05 10:00 11:30 2026-10-05"]);
  });
  it("monthly is its dates in the plan", () => {
    const f = one(weekly("FREQ=MONTHLY;BYDAY=1MO"));
    expect([f.every, f.events.map((e) => e.date)]).toEqual(["every month", ["2026-10-05", "2026-11-02", "2026-12-07"]]);
    expect(one(weekly("FREQ=MONTHLY;BYMONTHDAY=-1")).events.map((e) => e.date)).toEqual(["2026-10-31", "2026-11-30", "2026-12-31"]);
    expect(one(weekly("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2")).events.map((e) => e.date)).toEqual(["2026-10-30", "2026-11-30"]);
  });
  it("a rule that can't be followed is said, with its first date", () => {
    const r = read(weekly("FREQ=HOURLY"));
    expect([r.found[0].events.length, r.problems.length]).toEqual([1, 1]);
  });
  it("cancelled and changed dates", () => {
    const f = one(
      weekly("FREQ=WEEKLY", "EXDATE;TZID=Europe/Madrid:20261012T100000,20261019T100000") .replace("END:VCALENDAR\r\n", "") +
        [
          ev("UID:a", "SUMMARY:Algebra", "RECURRENCE-ID;TZID=Europe/Madrid:20261026T100000", "DTSTART;TZID=Europe/Madrid:20261027T160000", "DTEND;TZID=Europe/Madrid:20261027T173000"),
          ev("UID:a", "SUMMARY:Algebra exam", "RECURRENCE-ID:20261102T090000Z", "DTSTART;TZID=Europe/Madrid:20261102T100000", "DTEND;TZID=Europe/Madrid:20261102T113000"),
          ev("UID:a", "SUMMARY:Algebra", "STATUS:CANCELLED", "RECURRENCE-ID;TZID=Europe/Madrid:20261109T100000", "DTSTART;TZID=Europe/Madrid:20261109T100000", "DTEND;TZID=Europe/Madrid:20261109T113000"),
          "END:VCALENDAR",
        ].join("\r\n"),
    );
    expect(f.events).toHaveLength(1);
    const id = f.events[0].id;
    expect(f.changes.map((c) => ({ ...c, id: undefined }))).toEqual([
      { eventId: id, date: "2026-10-12", cancel: true },
      { eventId: id, date: "2026-10-19", cancel: true },
      { eventId: id, date: "2026-10-26", day: "2026-10-27", start: "16:00", end: "17:30" },
      { eventId: id, date: "2026-11-02", title: "Algebra exam" },
      { eventId: id, date: "2026-11-09", cancel: true },
    ]);
  });
  it("each week over midnight is two events, before and after it", () => {
    const f = one(cal(ev("UID:a", "SUMMARY:Shift", "DTSTART:20261009T220000", "DTEND:20261010T060000", "RRULE:FREQ=WEEKLY;BYDAY=FR,SU")));
    expect(times(f)).toEqual(["4,6 22:00 24:00 2026-10-09", "0,5 00:00 06:00 2026-10-10"]);
  });
  it("in a zone whose clock changes on another day, each stretch at its own time", () => {
    // New York goes back a week after Madrid
    const f = one(cal(ev("UID:a", "SUMMARY:Standup", "DTSTART;TZID=America/New_York:20261005T100000", "DTEND;TZID=America/New_York:20261005T103000", "RRULE:FREQ=WEEKLY")));
    expect(times(f)).toEqual(["0 16:00 16:30 2026-10-05 2026-10-19", "0 15:00 15:30 2026-10-26 2026-10-26", "0 16:00 16:30 2026-11-02"]);
  });
});

describe("whole days, moments and doubles", () => {
  it("dates, also as Outlook writes them", () => {
    expect(one(cal(ev("UID:a", "SUMMARY:Trip", "DTSTART;VALUE=DATE:20261009", "DTEND;VALUE=DATE:20261012"))).days).toMatchObject([{ from: "2026-10-09", to: "2026-10-11" }]);
    expect(one(cal(ev("UID:a", "SUMMARY:Fair", "DTSTART;TZID=Romance Standard Time:20261009T000000", "DTEND;TZID=Romance Standard Time:20261010T000000"))).days).toMatchObject([{ from: "2026-10-09", to: "2026-10-09" }]);
    expect(one(cal(ev("UID:a", "SUMMARY:Birthday", "DTSTART;VALUE=DATE:19901112", "RRULE:FREQ=YEARLY"))).days).toMatchObject([{ from: "2026-11-12", to: "2026-11-12" }]);
  });
  it("no length at all is a moment", () => {
    expect(one(cal(ev("UID:a", "SUMMARY:Hand in", "DTSTART:20261009T235900", "DTEND:20261009T235900"))).moments).toMatchObject([{ date: "2026-10-09", time: "23:59" }]);
  });
  it("the same twice is read once, and said", () => {
    const e = ["SUMMARY:Call", "DTSTART:20261005T100000", "DTEND:20261005T110000"];
    const r = read(cal(ev("UID:a", ...e), ev("UID:b", ...e), ev("UID:a", ...e)));
    expect([r.found.length, r.problems.map((p) => p.what)]).toEqual([1, ["Call"]]);
  });
  it("a timetable written week by week is one weekly event, the week without it cancelled", () => {
    const lecture = (uid: string, day: string, room = "B12") => ev(`UID:${uid}`, "SUMMARY:Operating Systems", `LOCATION:${room}`, `DTSTART:${day}T100000`, `DTEND:${day}T120000`);
    const r = read(cal(...["20261005", "20261012", "20261026", "20261102"].map((d) => lecture(d, d)), ...["20261007", "20261014"].map((d) => lecture(d, d))));
    const [w] = r.found.filter((f) => f.kind === "weekly");
    expect(times(w)).toEqual(["0 10:00 12:00 2026-10-05 2026-11-02"]);
    expect(w.changes.map((c) => c.date)).toEqual(["2026-10-19"]);
    // two aren't a series
    expect(r.found.filter((f) => f.kind === "dates")).toHaveLength(2);
  });
  it("ids come from the file's: the same each time", () => {
    const text = cal(ev("UID:abc@example.org", "SUMMARY:Call", "DTSTART:20261005T100000", "DTEND:20261005T110000"));
    expect(one(text).events[0].id).toBe(one(text.replace("T100000", "T093000")).events[0].id);
    expect(one(text).events[0].id).toMatch(/^ics-[a-z0-9]+$/);
  });
});
