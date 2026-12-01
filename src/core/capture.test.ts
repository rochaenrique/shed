import { describe, expect, it } from "vitest";
import { applyCapture, parseCapture } from "./capture";
import { emptyPlan } from "./examples";

const MON = "2026-12-07";

describe("quick capture", () => {
  it("reads a duration, a weekday and a time from the end", () => {
    expect(parseCapture("Ir al super 1h15 Wed 20:00", MON)).toEqual({ name: "Ir al super", hours: 1.25, date: "2026-12-09", time: "20:00", essential: false });
    expect(parseCapture("Ir al super 1h15 Wed", MON)).toEqual({ name: "Ir al super", hours: 1.25, date: "2026-12-09", essential: false });
    expect(parseCapture("Llamar al banco", MON)).toEqual({ name: "Llamar al banco", essential: false });
  });

  it("knows today, tomorrow, dates, flags and parents", () => {
    expect(parseCapture("Report 3h tomorrow ! #Work", MON)).toEqual({ name: "Report", hours: 3, date: "2026-12-08", essential: true, parentRef: "Work" });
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

  it("adds a task: inbox without time or day, a timed pin with both", () => {
    const p = emptyPlan(MON);
    p.work.push({ id: "w", name: "Life and admin", color: "#123456", demand: { kind: "fixed", hours: 0 } });
    let n = 0;
    const id = () => `t${++n}`;
    const a = applyCapture(p, parseCapture("Llamar al banco", MON)!, id, "#ffffff");
    expect(a.status).toBe("inbox");
    const b = applyCapture(p, parseCapture("Super 1h15 Wed 20:00 #life", MON)!, id, "#ffffff");
    expect(b).toMatchObject({ parent: "w", color: "#123456", deadline: "2026-12-09", demand: { kind: "fixed", hours: 1.25 } });
    expect(b.status).toBeUndefined();
    expect(p.locks).toEqual([{ workId: b.id, date: "2026-12-09", hours: 1.25, start: "20:00" }]);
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

  it("applies them: a time window and a re-plan for today, links both ways", () => {
    const p = emptyPlan(MON);
    p.work = structuredClone(work);
    let n = 0;
    const id = () => `c${++n}`;
    const a = applyCapture(p, parseCapture("Call the bank 1h by 19:00", MON, p.work)!, id, "#ffffff", ["#ffffff"], { today: MON, nowMinute: 14 * 60 + 5 });
    expect(a).toMatchObject({ deadline: MON, when: "14:15-19:00" });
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
