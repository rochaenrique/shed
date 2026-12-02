import { describe, expect, it } from "vitest";
import { parseTimetable, timetableEvents } from "./timetable";

// the user's timetable, as copied from the university page (tab-separated)
const GRID = [
  "Horas\tLunes\tMartes\tMiércoles\tJueves\tViernes",
  "9:00 - 10:00\t\tSO (IWM32)\tRC (IWM32)\tIRM (IWM32)\tSO (IWM32)",
  "10:00 - 11:00\t\tSO (IWM32)\tRC (IWM32)\tIRM (IWM32)\tSO (IWM32)",
  "11:00 - 12:00\t\tIRM (IWM32)\tIPS (IWM32)\tIPS (IWM32)\tRC (IWM32)",
  "12:00 - 13:00\t\tIRM (IWM32)\tIPS (IWM32)\tIPS (IWM32)\tRC (IWM32)",
  "13:00 - 14:00\t\t\tALP (IWM32)\t\t",
  "14:00 - 15:00\t\t\tALP (IWM32)\t\t",
  "15:00 - 16:00\t\t\t\t\t",
  "16:00 - 17:00\t\t\t\t\t",
  "17:00 - 18:00\t\t\tSD (TIT41)\t\t",
  "18:00 - 19:00\t\t\tSD (TIT41)\t\t",
  "19:00 - 20:00\t\tSD (TIT41)\t\t\t",
  "20:00 - 21:00\t\tSD (TIT41)\t\t\t",
].join("\n");

describe("paste a timetable", () => {
  it("reads a grid, merging consecutive hours of a subject into one class with its room", () => {
    const { classes, errors } = parseTimetable(GRID);
    expect(errors).toEqual([]);
    expect(classes.map((c) => `${c.weekday} ${c.start}-${c.end} ${c.subject} ${c.room}`)).toEqual([
      "1 09:00-11:00 SO IWM32",
      "1 11:00-13:00 IRM IWM32",
      "1 19:00-21:00 SD TIT41",
      "2 09:00-11:00 RC IWM32",
      "2 11:00-13:00 IPS IWM32",
      "2 13:00-15:00 ALP IWM32",
      "2 17:00-19:00 SD TIT41",
      "3 09:00-11:00 IRM IWM32",
      "3 11:00-13:00 IPS IWM32",
      "4 09:00-11:00 SO IWM32",
      "4 11:00-13:00 RC IWM32",
    ]);
  });

  it("reads lines too", () => {
    const { classes } = parseTimetable("Martes 9-11 SO (IWM32)\nTue, Fri 09:00-11:00 RC");
    expect(classes.map((c) => `${c.weekday} ${c.start} ${c.subject}`)).toEqual(["1 09:00 SO", "1 09:00 RC", "4 09:00 RC"]);
  });

  it("makes one class event per slot, in the subject's project, over the term", () => {
    let n = 0;
    const ev = timetableEvents(parseTimetable(GRID).classes, { from: "2026-09-14", to: "2027-01-22" }, () => `e${++n}`);
    expect(ev[0]).toMatchObject({ title: "SO", category: "class", project: "SO", weekdays: [1], start: "09:00", end: "11:00", from: "2026-09-14", to: "2027-01-22" });
    expect(ev).toHaveLength(11);
    // rooms aren't kept: a course's place is set once on the project
    expect(ev[0].place).toBeUndefined();
  });
});

describe("event text keeps kind and place", () => {
  it("round-trips", async () => {
    const { parseEventsText, eventsToText } = await import("./events-text");
    const t = "Tue 09:00-11:00 class: SO #SO, kind theory, at uni";
    const r = parseEventsText(t, [], () => "e");
    expect(r.ok && r.value[0]).toMatchObject({ kind: "theory", place: "uni", project: "SO" });
    // old text with "room" still reads, as the place
    const old = parseEventsText("Tue 09:00-11:00 class: SO, room uni", [], () => "e");
    expect(old.ok && old.value[0].place).toBe("uni");
    expect(r.ok && eventsToText(r.value, { start: "2026-12-01", end: "2026-12-20" })).toBe(t);
    expect(parseTimetable("Monday y Wednesday 9-10 X").classes.map((c) => c.weekday)).toEqual([0, 2]);
  });
});
