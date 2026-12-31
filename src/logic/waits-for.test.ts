import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { readField } from "@/core/task-fields";
import { freeFrom, openWaitsOf, partsMoved, partTyped, settlePart, startNow, stopWaitingFor, toggleFirst, waitedFor, waitersOn, waitForPart, waitSays, waitsForText } from "./waits-for";

const task = (id: string, name: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name, color: "#888888", demand: { kind: "fixed", hours }, ...extra });
const plan = (...work: Work[]): PlanInput => ({ ...emptyPlan("2026-12-07"), work });
const did = (workId: string, hours: number): LogEntry => ({ id: `${workId}${hours}`, at: "2026-12-07T10:00:00.000Z", kind: "checkin", workId, date: "2026-12-07", hours }) as unknown as LogEntry;
const review = task("r", "Review", 4);
const exams = () => task("e", "Exams", 3, { after: ["r"], afterPart: { r: { hours: 2, percent: 50 } } });

describe("waiting for part of a task, in the app", () => {
  it("says how much, and what typing something would be", () => {
    const p = plan(review, exams());
    expect(waitedFor(p.work, p.work[1])[0]).toMatchObject({ name: "Review", says: "2h (50%)" });
    expect(waitsForText(p.work, p.work[1])).toBe("2h (50%) of Review");
    expect(partTyped(p.work, "r", "25%")).toEqual({ part: { hours: 1, percent: 25 }, says: "1h (25%) of 4h" });
    expect(partTyped(p.work, "r", "9h")).toMatchObject({ says: "all of it" });
    expect(typeof partTyped(p.work, "r", "later")).toBe("string");
  });

  it("goes back to all of it, and taking the wait off takes the amount too", () => {
    const w = exams();
    waitForPart(w, "r", null);
    expect(w).toMatchObject({ after: ["r"] });
    expect(w.afterPart).toBeUndefined();
    const x = exams();
    stopWaitingFor(x, "r");
    expect([x.after, x.afterPart]).toEqual([undefined, undefined]);
  });

  it("the option goes first stays when the amount changes", () => {
    const w = exams();
    expect(toggleFirst(w)).toBe(true);
    waitForPart(w, "r", { hours: 1 });
    expect(w.afterPart!.r).toEqual({ hours: 1, first: true });
    expect(toggleFirst(review)).toBe(false);
  });

  it("asks when the length changed: the hours stay, or follow the percentage", () => {
    const p = plan(task("r", "Review", 8), exams());
    const [m] = partsMoved(p.work);
    expect(m).toMatchObject({ name: "Exams", onName: "Review", hours: 2, percent: 50, now: 4 });
    expect(partsMoved(p.work, "r")).toHaveLength(1);
    expect(partsMoved(p.work, "other")).toHaveLength(0);
    const [keep, follow] = [structuredClone(p), structuredClone(p)];
    settlePart(keep, m, true);
    settlePart(follow, m, false);
    expect(keep.work[1].afterPart!.r).toEqual({ hours: 2 });
    expect(follow.work[1].afterPart!.r).toEqual({ hours: 4, percent: 50 });
    expect([...partsMoved(keep.work), ...partsMoved(follow.work)]).toEqual([]);
  });

  it("can start at any time while it waits, and not after", () => {
    const p = plan(review, exams());
    expect(openWaitsOf(p, [did("r", 1)], "e").map(waitSays)).toEqual(["1h of the 2h of Review is done."]);
    expect(openWaitsOf(p, [], "e").map(waitSays)).toEqual(["Waits for the 2h of Review."]);
    expect(waitersOn(p, [did("r", 1)], "r")).toEqual([{ id: "e", name: "Exams" }]);
    expect(openWaitsOf(p, [did("r", 2)], "e")).toEqual([]);
    expect(waitersOn(p, [did("r", 2)], "r")).toEqual([]);
    startNow(p, [did("r", 1.75)], "e");
    expect(p.work[1].afterPart!.r).toEqual({ hours: 1.75 });
    // with nothing done of it, starting now is waiting no more
    startNow(p, [], "e");
    expect(p.work[1].after).toBeUndefined();
    expect(startNow(p, [], "e")).toBe(false);
  });

  it("is freed from one and still waits for the others; a part of a group that waits frees the group", () => {
    const p = plan(review, task("m", "Maths", 2), task("e", "Exams", 3, { after: ["r", "m"] }));
    freeFrom(p, [did("r", 1)], "e", "r");
    expect(p.work[2].after).toEqual(["m"]);
    const q = plan(review, task("g", "Finals", 0, { after: ["r"] }), task("x", "Mock", 1, { parent: "g" }), task("y", "Oral", 1, { parent: "g" }));
    expect(openWaitsOf(q, [], "x")).toMatchObject([{ id: "g", on: "r" }]);
    startNow(q, [did("r", 1)], "x");
    expect(q.work[1].after).toBeUndefined();
  });

  it("is a field of a task: 50%, 2h, all", () => {
    const p = plan(review, task("e", "Exams", 3, { after: ["r"] }));
    const set = (t: string) => {
      const r = readField("waitPart", t, { input: p, today: "2026-12-07" }, "e");
      if (r.ok) r.apply(p.work[1]);
      return r.ok ? r.said : r.error;
    };
    expect(set("half")).toBe("2h (50%)");
    expect(p.work[1].afterPart!.r).toEqual({ hours: 2, percent: 50 });
    expect(set("0%")).toContain("More than 0%");
    expect(set("all")).toBeNull();
    expect(p.work[1].afterPart).toBeUndefined();
  });
});
