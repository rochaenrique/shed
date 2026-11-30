import { describe, expect, it } from "vitest";
import { acceptEntry } from "./accept";
import { classWeeksExample, remindersExample } from "./examples";
import { planToIcs } from "./ics";
import { schedule } from "./schedule";
import { createNodeSolver } from "./solver-node";

const START = "2026-12-07";
const now = new Date("2026-12-01T10:00:00Z");
const events = (ics: string) => ics.split("BEGIN:VEVENT").slice(1);
const field = (ev: string, k: string) => ev.match(new RegExp(`^${k}[:;](.*)$`, "m"))?.[1];

describe("calendar export", () => {
  it("writes events, planned blocks and markers with stable ids and alarms", async () => {
    const p = classWeeksExample(START);
    const s = await schedule(p, createNodeSolver());
    const ics = planToIcs(p, s, [], { events: true, blocks: true, markers: true, alarmMinutes: 10, now });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    const evs = events(ics);
    // the exam that replaced a class keeps its slot; the holiday week has no classes
    const titles = evs.map((e) => field(e, "SUMMARY"));
    expect(titles).toContain("Calculus II midterm");
    expect(evs.filter((e) => field(e, "SUMMARY") === "Calculus II" && field(e, "DTSTART")!.startsWith("2026122")).length).toBe(0);
    // every planned hour is in the file
    const blockHours = evs
      .filter((e) => e.includes("CATEGORIES:shed"))
      .reduce((sum, e) => {
        const [a, b] = [field(e, "DTSTART")!, field(e, "DTEND")!].map((t) => Number(t.slice(9, 11)) * 60 + Number(t.slice(11, 13)));
        return sum + (b - a) / 60;
      }, 0);
    expect(blockHours).toBeCloseTo(s.days.reduce((a, d) => a + d.allocated, 0), 5);
    expect(evs.every((e) => e.includes("TRIGGER:-PT10M"))).toBe(true);
    // the same plan exported twice has the same UIDs
    const again = planToIcs(p, s, [], { events: true, blocks: true, markers: true, alarmMinutes: 10, now });
    expect(again).toBe(ics);
    expect(new Set(evs.map((e) => field(e, "UID"))).size).toBe(evs.length);
  });

  it("uses the accepted plan's blocks and times for the days it covers", async () => {
    const p = classWeeksExample(START);
    const s = await schedule(p, createNodeSolver());
    const acc = acceptEntry(s, START);
    if (acc.kind === "accept") acc.alloc = [{ workId: "essay", date: START, hours: 1, start: "16:00" }];
    const ics = planToIcs(p, s, [acc], { events: false, blocks: true, markers: false, alarmMinutes: null, now });
    const day = events(ics).filter((e) => field(e, "DTSTART")!.startsWith("20261207"));
    expect(day.map((e) => [field(e, "SUMMARY"), field(e, "DTSTART")])).toEqual([["History essay", "20261207T160000"]]);
    expect(ics).not.toContain("VALARM");
  });

  it("writes markers as all-day events with reminders as alarms, escaped and folded", async () => {
    const p = remindersExample(START);
    p.markers[0].title = "Prac Ágiles; Pregame, due — a long title that will certainly need folding at seventy-five octets";
    const ics = planToIcs(p, null, [], { events: false, blocks: false, markers: true, alarmMinutes: null, now });
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:deadline: Prac Ágiles\\; Pregame\\, due");
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20261216");
    // 14 days, 2 days and the day itself, at 09:00
    expect(unfolded).toContain("TRIGGER:-P13DT15H");
    expect(unfolded).toContain("TRIGGER:-P1DT15H");
    expect(unfolded).toContain("TRIGGER:PT9H");
    // a marker with a time is a timed event
    expect(unfolded).toContain("DTSTART:20261227T090000");
  });
});
