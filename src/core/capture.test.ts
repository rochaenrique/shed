import { describe, expect, it } from "vitest";
import { applyCapture, describeCapture, parseCapture } from "./capture";
import { emptyPlan } from "./examples";

const MON = "2026-12-07";

describe("quick capture", () => {
  it("reads a duration, a weekday and a time from the end", () => {
    expect(parseCapture("Ir al super 1h15 Wed 20:00", MON)).toEqual({ name: "Ir al super", hours: 1.25, date: "2026-12-09", time: "20:00", essential: false });
    expect(parseCapture("Ir al super 1h15 Wed", MON)).toEqual({ name: "Ir al super", hours: 1.25, date: "2026-12-09", essential: false });
    expect(parseCapture("Llamar al banco", MON)).toEqual({ name: "Llamar al banco", essential: false });
  });

  it("knows today, tomorrow, dates, flags and parents", () => {
    expect(parseCapture("Report 3h tomorrow ! #Work", MON)).toEqual({ name: "Report", hours: 3, date: "2026-12-08", essential: true, parentRef: "Work", projects: ["Work"] });
    expect(parseCapture("Charge light 10m today", MON)).toMatchObject({ hours: 10 / 60, date: MON });
    expect(parseCapture("Pay rent 2026-12-31", MON)).toMatchObject({ name: "Pay rent", date: "2026-12-31" });
    // a weekday is the next one, today included
    expect(parseCapture("Gym 1h Mon", MON)?.date).toBe(MON);
    expect(parseCapture("Gym 1h Sun", MON)?.date).toBe("2026-12-13");
  });

  it("keeps numbers that belong to the name", () => {
    expect(parseCapture("Read chapter 3", MON)).toEqual({ name: "Read chapter 3", essential: false });
    expect(parseCapture("2h", MON)).toEqual({ name: "2h", essential: false });
  });

  it("adds a task: inbox without time or day, a set time with both", () => {
    const p = emptyPlan(MON);
    p.work.push({ id: "w", name: "Life and admin", color: "#123456", demand: { kind: "fixed", hours: 0 } });
    let n = 0;
    const id = () => `t${++n}`;
    const a = applyCapture(p, parseCapture("Llamar al banco", MON)!, id, "#ffffff");
    expect(a.status).toBe("inbox");
    const b = applyCapture(p, parseCapture("Super 1h15 Wed 20:00 #life", MON)!, id, "#ffffff");
    expect(b).toMatchObject({ parent: "w", color: "#123456", demand: { kind: "fixed", hours: 1.25 }, setTime: { date: "2026-12-09", start: "20:00" } });
    expect(b.status).toBeUndefined();
    expect(p.locks).toEqual([]);
  });

  it("one #tag naming a project that doesn't exist yet makes it, with the task in it", () => {
    const p = emptyPlan(MON);
    let n = 0;
    const c = parseCapture("Read optics chapter 1h fri #Optics", MON)!;
    expect(describeCapture(c)).toContain("in Optics");
    const w = applyCapture(p, c, () => `t${++n}`, "#ffffff");
    const project = p.work.find((x) => x.name === "Optics");
    expect(project).toBeDefined();
    expect(w.parent).toBe(project!.id);
    expect(p.work.filter((x) => x.name === "Read optics chapter")).toHaveLength(1);
  });

  it("'I have to get a package at 3, 1h': today at 15:00, re-planning the rest of today", () => {
    const p = emptyPlan(MON);
    const c = parseCapture("Get the package 1h at 3", MON, [], { nowMinute: 12 * 60 })!;
    expect(c).toMatchObject({ name: "Get the package", hours: 1, date: MON, time: "15:00" });
    const w = applyCapture(p, c, () => "t1", "#ffffff", ["#ffffff"], { today: MON, nowMinute: 12 * 60 });
    expect(w.setTime).toEqual({ date: MON, start: "15:00" });
    expect(p.replanFrom).toBe(MON);
  });

  it("reads times: 3pm, 15:30, a las 5, and a bare hour already gone today means tonight", () => {
    expect(parseCapture("Call 30m 3pm", MON)).toMatchObject({ name: "Call", time: "15:00", date: MON });
    expect(parseCapture("Call 30m at 9:30am Fri", MON)).toMatchObject({ time: "09:30", date: "2026-12-11" });
    expect(parseCapture("Llamar a las 5", MON)).toMatchObject({ name: "Llamar", time: "17:00" });
    expect(parseCapture("Call at 9", MON, [], { nowMinute: 10 * 60 })).toMatchObject({ time: "21:00", date: MON });
    expect(parseCapture("Call at 9", MON, [], { nowMinute: 8 * 60 })).toMatchObject({ time: "09:00", date: MON });
    // a clock time already gone today: tomorrow
    expect(parseCapture("Call 10:00", MON, [], { nowMinute: 12 * 60 })).toMatchObject({ time: "10:00", date: "2026-12-08" });
  });

  it("a meeting on a known day, time to pick later: weekday, 'on', month and day, commas, 'time tbd'", () => {
    const want = (date: string) => ({ name: "Meeting with Ana", hours: 1, date, later: true });
    expect(parseCapture("Meeting with Ana 1h tue time later", MON)).toMatchObject(want("2026-12-08"));
    expect(parseCapture("Meeting with Ana 1h on Dec 9 time later", MON)).toMatchObject(want("2026-12-09"));
    expect(parseCapture("Meeting with Ana 1h on Tuesday, time tbd", MON)).toMatchObject(want("2026-12-08"));
    expect(parseCapture("Meeting with Ana on 15 ene 1h, tbd", MON)).toMatchObject(want("2027-01-15"));
    expect(parseCapture("Meeting with Ana 1h on Dec 9 time later", MON)?.time).toBeUndefined();
  });

  it("reads places and 'time later'", () => {
    const places = ["home", "office"];
    expect(parseCapture("Meeting 1h Fri at office", MON, [], { places })).toMatchObject({ name: "Meeting", hours: 1, date: "2026-12-11", places: ["office"] });
    expect(parseCapture("Tutoring 1h Fri at home or office time later", MON, [], { places })).toMatchObject({ name: "Tutoring", date: "2026-12-11", places: ["home", "office"], later: true });
    // not a place the plan knows: part of the name
    expect(parseCapture("Lunch at Mario's 1h", MON, [], { places })).toMatchObject({ name: "Lunch at Mario's" });
    const p = emptyPlan(MON);
    const w = applyCapture(p, parseCapture("Tutoring 1h Fri at home or office time later", MON, [], { places })!, () => "t1", "#ffffff");
    expect(w).toMatchObject({ setTime: { date: "2026-12-11" }, places: ["home", "office"] });
    expect(w.deadline).toBeUndefined();
  });
});

describe("quick capture: deadlines in the day and links", () => {
  const work = [
    { id: "essay", name: "Essay", color: "#ffffff", demand: { kind: "fixed" as const, hours: 4 } },
    { id: "grant", name: "Grant proposal", color: "#ffffff", demand: { kind: "fixed" as const, hours: 9 } },
  ];

  it("reads 'by 19:00' as due today by that time", () => {
    expect(parseCapture("Call the bank 1h by 19:00", MON, work)).toEqual({ name: "Call the bank", hours: 1, date: MON, by: "19:00", essential: false });
    expect(parseCapture("Call the bank until 19:00 1h tomorrow", MON, work)).toMatchObject({ name: "Call the bank", hours: 1, date: "2026-12-08", by: "19:00" });
  });

  it("reads 'before / after <task>' against existing tasks", () => {
    expect(parseCapture("Outline 1h before Essay", MON, work)).toMatchObject({ name: "Outline", hours: 1, before: { id: "essay" } });
    expect(parseCapture("Budget table 2h after grant", MON, work)).toMatchObject({ name: "Budget table", hours: 2, after: { id: "grant", name: "Grant proposal" } });
    // not a task: stays in the name
    expect(parseCapture("Read before bed 30m", MON, work)?.name).toBe("Read before bed");
  });

  it("applies them: a deadline time and a re-plan for today, links both ways", () => {
    const p = emptyPlan(MON);
    p.work = structuredClone(work);
    let n = 0;
    const id = () => `c${++n}`;
    const a = applyCapture(p, parseCapture("Call the bank 1h by 19:00", MON, p.work)!, id, "#ffffff", ["#ffffff"], { today: MON, nowMinute: 14 * 60 + 5 });
    expect(a).toMatchObject({ deadline: MON, deadlineTime: "19:00" });
    expect(a.when).toBeUndefined();
    expect(a.status).toBeUndefined();
    expect(p.replanFrom).toBe(MON);
    const b = applyCapture(p, parseCapture("Outline 1h before Essay", MON, p.work)!, id, "#ffffff");
    expect(p.work.find((w) => w.id === "essay")!.after).toEqual([b.id]);
    const c = applyCapture(p, parseCapture("Polish after Essay", MON, p.work)!, id, "#ffffff");
    expect(c).toMatchObject({ after: ["essay"] });
    expect(c.status).toBeUndefined();
  });
});

describe("quick capture: due dates in words and a single new project", () => {
  it("reads 'due Fri', 'by tomorrow', 'due 2026-12-12'", () => {
    expect(parseCapture("Essay draft 3h due Fri", MON)).toMatchObject({ name: "Essay draft", hours: 3, date: "2026-12-11" });
    expect(parseCapture("Call 15m by tomorrow", MON)).toMatchObject({ name: "Call", date: "2026-12-08" });
    expect(parseCapture("Pay rent due 2026-12-12", MON)).toMatchObject({ name: "Pay rent", date: "2026-12-12" });
    // "by 19:00" is still a time
    expect(parseCapture("Call 15m by 19:00", MON)).toMatchObject({ by: "19:00", date: MON });
  });

  it("puts the task in a project that doesn't exist yet, creating it", () => {
    const p = emptyPlan(MON);
    const w = applyCapture(p, { ...parseCapture("Lab report 2h", MON)!, projects: ["SD"] }, () => `i${p.work.length}`, "#ffffff");
    const g = p.work.find((x) => x.name === "SD")!;
    expect(w.parent).toBe(g.id);
  });
});

describe("quick capture: relative dates", () => {
  const read = (line: string) => {
    const c = parseCapture(line, MON)!;
    return [c.name, c.date];
  };

  it("after due, by and on", () => {
    expect(parseCapture("Essay 3h due next friday", MON)).toEqual({ name: "Essay", hours: 3, date: "2026-12-18", essential: false });
    expect(read("Essay due next friday 3h")).toEqual(["Essay", "2026-12-18"]);
    expect(read("Essay 3h by next fri")).toEqual(["Essay", "2026-12-18"]);
    expect(read("Essay 3h on next friday")).toEqual(["Essay", "2026-12-18"]);
    expect(read("Essay due on next friday, 3h")).toEqual(["Essay", "2026-12-18"]);
    expect(read("Essay 3h due in 3 days")).toEqual(["Essay", "2026-12-10"]);
    expect(read("Essay 3h by in 2 weeks")).toEqual(["Essay", "2026-12-21"]);
    expect(read("Ensayo 3h para el próximo viernes")).toEqual(["Ensayo", "2026-12-18"]);
    expect(read("Ensayo 3h para dentro de 2 semanas")).toEqual(["Ensayo", "2026-12-21"]);
    expect(read("Essay 3h due Dec 9")).toEqual(["Essay", "2026-12-09"]);
    // a "by" that is no date doesn't hide the one that is
    expect(read("Send by post due next friday")).toEqual(["Send by post", "2026-12-18"]);
  });

  it("next week: its Sunday when due, its Monday for a first day, a set time or a reminder", () => {
    expect(read("Essay 3h due next week")).toEqual(["Essay", "2026-12-20"]);
    expect(read("Essay 3h on next week")).toEqual(["Essay", "2026-12-20"]);
    expect(read("Ensayo 3h para la semana que viene")).toEqual(["Ensayo", "2026-12-20"]);
    expect(read("Water plants 5m every 3 days on next week")).toEqual(["Water plants", "2026-12-14"]);
    expect(read("Meeting 1h on next week time later")).toEqual(["Meeting", "2026-12-14"]);
    expect(read("Call the bank on next week reminder")).toEqual(["Call the bank", "2026-12-14"]);
  });

  it("a weekday at the end was a date already: next friday is the right one", () => {
    expect(read("Essay 3h next friday")).toEqual(["Essay", "2026-12-18"]);
    expect(read("Essay 3h fri")).toEqual(["Essay", "2026-12-11"]);
  });

  it("other names keep their words", () => {
    for (const name of ["Plan next week", "Plan the next week", "Read next chapter", "Planear la semana que viene", "Finish in 3 days", "Report 2028"]) expect(read(name)).toEqual([name, undefined]);
    expect(read("Plan next week due fri")).toEqual(["Plan next week", "2026-12-11"]);
    expect(read("Read next chapter 1h due next friday")).toEqual(["Read next chapter", "2026-12-18"]);
  });
});
