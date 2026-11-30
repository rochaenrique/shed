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
