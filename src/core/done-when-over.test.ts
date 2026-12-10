import { describe, expect, it } from "vitest";
import { applyCapture, parseCapture } from "./capture";
import { autoDoneEntries, autoDoneId } from "./done-when-over";
import { entry, viewLog } from "./log";
import { overdueWork } from "./review";
import type { PlanInput, Work } from "./schema";
import { studentExample } from "./examples";

const plan = (work: Work[]): PlanInput => ({ ...studentExample("2026-12-07"), work, locks: [] });
const task = (over: Partial<Work>): Work => ({ id: "m", name: "Team meeting", color: "#000", demand: { kind: "fixed", hours: 1 }, doneWhenOver: true, ...over });

describe("done once it's over", () => {
  it("'meeting' in a typed task turns it on", () => {
    const c = parseCapture("Team meeting 1h fri 15:00", "2026-12-09")!;
    expect(c.meeting).toBe(true);
    const d = plan([]);
    const w = applyCapture(d, c, () => "x", "#000");
    expect(w.doneWhenOver).toBe(true);
    expect(parseCapture("Write report 1h fri", "2026-12-09")!.meeting).toBeUndefined();
    expect(parseCapture("Meetings recap 30m", "2026-12-09")!.meeting).toBe(true);
  });

  it("a set time is done once its length has passed", () => {
    const p = plan([task({ setTime: { date: "2026-12-09", start: "15:00" } })]);
    expect(autoDoneEntries(p, [], { date: "2026-12-09", minute: 15 * 60 + 59 })).toEqual([]);
    const [e] = autoDoneEntries(p, [], { date: "2026-12-09", minute: 16 * 60 });
    expect(e).toMatchObject({ id: autoDoneId("m"), kind: "done", workId: "m", date: "2026-12-09" });
  });

  it("without a time, once its deadline day is over; never twice, and not after you take it back", () => {
    const p = plan([task({ deadline: "2026-12-08" })]);
    const now = { date: "2026-12-09", minute: 0 };
    const out = autoDoneEntries(p, [], now);
    expect(out).toHaveLength(1);
    expect(autoDoneEntries(p, out, now)).toEqual([]);
    const undone = [...out, entry({ kind: "remove", target: out[0].id })];
    expect(viewLog(undone).done.has("m")).toBe(false);
    expect(autoDoneEntries(p, undone, now)).toEqual([]);
    // once marked, it isn't overdue
    expect(overdueWork(p, [], "2026-12-09").map((w) => w.id)).toEqual(["m"]);
    expect(overdueWork(p, out, "2026-12-09")).toEqual([]);
  });

  it("leaves other tasks alone", () => {
    const p = plan([task({ deadline: "2026-12-08", doneWhenOver: undefined })]);
    expect(autoDoneEntries(p, [], { date: "2026-12-09", minute: 0 })).toEqual([]);
  });
});
