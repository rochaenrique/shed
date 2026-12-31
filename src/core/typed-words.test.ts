import { describe, expect, it } from "vitest";
import { applyCapture, parseCapture } from "./capture";
import { emptyPlan } from "./examples";
import { layDay, occurrencesOn } from "./events";
import { eventChangesToText, parseEventChangesText } from "./events-text";
import { parseScheduleCommand } from "./schedule-command";
import { applyEdit, describeEdit } from "./schedule-edits";
import type { PlanInput } from "./schema";

// Mon Dec 7
const MON = "2026-12-07";
const plan = (): PlanInput => ({
  ...emptyPlan(MON),
  places: [{ name: "home", home: true }, { name: "uni" }, { name: "lab" }],
  travel: [
    { a: "home", b: "uni", minutes: 30 },
    { a: "home", b: "lab", minutes: 60 },
    { a: "uni", b: "lab", minutes: 20 },
  ],
  events: [
    { id: "calc", title: "Calculus", category: "class", start: "10:00", end: "12:00", weekdays: [0, 2], place: "uni" },
    { id: "irm", title: "IRM", category: "class", start: "13:00", end: "14:30", weekdays: [0], place: "uni" },
  ],
});
const read = (line: string, p = plan()) => parseCapture(line, MON, p.work, { nowMinute: 600, plan: p, places: ["uni"] })!;
let n = 0;
const id = () => `n${++n}`;

describe("quick add's words", () => {
  it("this evening is today's", () => {
    expect(read("Call mum 10m this evening")).toMatchObject({ name: "Call mum", hours: 1 / 6, date: MON, when: "evening" });
    expect(read("Comprar pan esta tarde")).toMatchObject({ name: "Comprar pan", date: MON, when: "afternoon" });
    // of a day that is said, that day's
    expect(read("Call mum in the evening fri").date).toBe("2026-12-11");
  });

  it("for 3 days: every day until then; in a name it stays", () => {
    const c = read("Antibiotics 5m for 3 days");
    expect(c).toMatchObject({ name: "Antibiotics", repeat: { every: 1 }, date: MON, until: "2026-12-09" });
    const p = plan();
    expect(applyCapture(p, c, id, "#fff", ["#fff"], { today: MON })).toMatchObject({ start: MON, deadline: "2026-12-09", repeat: { every: 1 } });
    expect(read("Water the plants 5m every 2 days for 2 weeks")).toMatchObject({ repeat: { every: 2 }, until: "2026-12-20" });
    expect(applyCapture(p, read("Drops reminder for 2 days"), id, "#fff", ["#fff"], { today: MON })).toMatchObject({ reminder: {}, deadline: "2026-12-08" });
    expect(read("Pack for 3 days")).toMatchObject({ name: "Pack for 3 days" });
    expect(read("Pack for 3 days").repeat).toBeUndefined();
  });

  it("about 1h-2h: planned halfway, and the least is enough", () => {
    const c = read("Clean the garage about 1h-2h");
    expect(c).toMatchObject({ name: "Clean the garage", hours: 1.5, range: { min: 1, max: 2 } });
    expect(applyCapture(plan(), c, id, "#fff").demand).toEqual({ kind: "fixed", hours: 1.5, min: 1, max: 2 });
    expect(read("Read 30-45m due fri")).toMatchObject({ range: { min: 0.5, max: 0.75 }, date: "2026-12-11" });
    expect(read("Read about 2h")).toMatchObject({ name: "Read", hours: 2 });
    for (const name of ["Write about cats", "Read pages 10-20", "Trip 10:00-12:00"]) expect(read(name)).toMatchObject({ name });
  });

  it("after class: from the end of that day's last one", () => {
    expect(read("Buy milk 15m after class")).toMatchObject({ name: "Buy milk", hours: 0.25, date: MON, when: "14:30-24:00", whenAfter: "class" });
    expect(read("Buy milk after Calculus 15m wed")).toMatchObject({ name: "Buy milk", date: "2026-12-09", when: "12:00-24:00" });
    // none that day: it's only a name
    expect(read("Buy milk after class fri")).toMatchObject({ name: "Buy milk after class", date: "2026-12-11" });
    // a task with the name is waited for
    const p = plan();
    p.work.push({ id: "c", name: "class", color: "#fff", demand: { kind: "fixed", hours: 1 } });
    expect(read("Buy milk after class", p)).toMatchObject({ after: { id: "c" } });
  });

  it("weekdays in Spanish", () => {
    expect(read("Informe 2h para el viernes")).toMatchObject({ name: "Informe", date: "2026-12-11" });
    expect(read("Misa 1h sábado")).toMatchObject({ name: "Misa", date: "2026-12-12" });
  });
});

describe("Schedule's lines", () => {
  const edits = (line: string) => {
    const r = parseScheduleCommand(line, plan(), MON);
    return r.ok ? r.edits : r.error;
  };
  it("read dates as everywhere else", () => {
    expect(edits("no class next friday")).toMatchObject([{ kind: "holiday", from: "2026-12-18", to: "2026-12-18" }]);
    expect(edits("no class in 3 days")).toMatchObject([{ from: "2026-12-10", to: "2026-12-10" }]);
    expect(edits("no class el viernes")).toMatchObject([{ kind: "holiday", categories: ["class"], from: "2026-12-11" }]);
    expect(edits("away next week")).toMatchObject([{ kind: "hours", from: "2026-12-14", to: "2026-12-20", hours: 0 }]);
  });

  it("another place for one day: its commute goes there, and the text keeps it", () => {
    const [e] = edits("IRM Dec 7 at lab") as Extract<ReturnType<typeof edits>, object>;
    expect(e).toEqual({ kind: "place", eventId: "irm", date: MON, place: "lab", scope: "one" });
    const p = plan();
    expect(describeEdit(p, e)).toBe("IRM in lab on Mon Dec 7");
    applyEdit(p, e, id);
    expect(occurrencesOn(p, MON).find((o) => o.eventId === "irm")).toMatchObject({ place: "lab" });
    expect(occurrencesOn(p, "2026-12-14").find((o) => o.eventId === "irm")!.place).toBeUndefined();
    expect(layDay(p, MON).commutes.some((c) => c.commute?.to === "lab")).toBe(true);
    expect(layDay(p, "2026-12-14").commutes.some((c) => c.commute?.to === "lab")).toBe(false);
    const text = eventChangesToText(p.eventChanges, p.events);
    expect(text).toBe("2026-12-07 IRM: in lab");
    expect(parseEventChangesText(text, p.eventChanges, p.events, id)).toEqual({ ok: true, value: p.eventChanges });
    // with other hours too, and back
    applyEdit(p, { kind: "time", eventId: "irm", date: MON, start: "15:00", end: "16:30", scope: "one" }, id);
    const both = eventChangesToText(p.eventChanges, p.events);
    expect(both).toBe("2026-12-07 IRM: 15:00-16:30 · in lab");
    expect(parseEventChangesText(both, p.eventChanges, p.events, id)).toMatchObject({ ok: true, value: [{ start: "15:00", end: "16:30", place: "lab" }] });
    applyEdit(p, { kind: "place", eventId: "irm", date: MON, place: "uni", scope: "one" }, id);
    expect(p.eventChanges[0].place).toBeUndefined();
    applyEdit(p, { kind: "time", eventId: "irm", date: MON, start: "13:00", end: "14:30", scope: "one" }, id);
    expect(p.eventChanges).toEqual([]);
  });

  it("its usual hours again keep the place of that day", () => {
    const p = plan();
    applyEdit(p, { kind: "place", eventId: "irm", date: MON, place: "lab", scope: "one" }, id);
    applyEdit(p, { kind: "time", eventId: "irm", date: MON, start: "13:00", end: "14:30", scope: "one" }, id);
    expect(p.eventChanges).toMatchObject([{ place: "lab" }]);
  });
});
