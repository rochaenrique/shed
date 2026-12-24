import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { answerQuestion, openQuestion } from "./questions";
import { seriesOfTask, stopChoices, stopField, stopNow, stopRepeating, stopSeriesAt, stopWithOne, typedStop } from "./repeat-stop";

const START = "2026-12-07";
const TODAY = "2026-12-15";
const plan = (): PlanInput => ({ ...emptyPlan(START), horizon: { start: START, end: "2027-06-30" }, work: [{ id: "t", name: "Plants", color: "#888", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 }, start: START }] });
const says = (d: PlanInput) => stopField(d.work[0], START, stopNow(d.work[0], START), TODAY).says;
afterEach(() => answerQuestion(false));

describe("where a repeating task stops", () => {
  it("is set by its occurrences, and said in words", () => {
    const d = plan();
    expect(says(d)).toBe("Never stops");
    stopRepeating(d, "t", stopWithOne(d.work[0], START, "2026-12-21", 1));
    expect(d.work[0].deadline).toBe("2027-01-03");
    expect(says(d)).toBe("Last one Mon Dec 28 (4 times), 2 to come");
  });

  it("the one picked stays in the choices when it is past", () => {
    const w = plan().work[0];
    const { next } = stopField(w, START, null, TODAY);
    expect(stopChoices(next, { last: "2026-12-14", n: 2 }, "2026-12-14").slice(0, 3).map((o) => o.label)).toEqual(["pick one…", "Mon Dec 14 · #2", "Mon Dec 21 · #3"]);
  });

  it("typed: what it means, or why it can't be read", () => {
    const d = plan();
    expect(typedStop("at dec 23", d.work[0], d, TODAY)).toMatchObject({ ok: true, says: "Last one Mon Dec 21 (3 times): none that day, so the one before" });
    expect(typedStop("blah", d.work[0], d, TODAY)).toMatchObject({ ok: false, says: expect.stringMatching(/Can't read/) });
  });

  it("stopped at an occurrence: with it, or before it; before the first one the task goes, asked first", async () => {
    const d = plan();
    const onGone = vi.fn();
    const p = { inputs: d, update: (m: (x: PlanInput) => unknown) => void m(d), onGone };
    await stopSeriesAt(seriesOfTask(d.work, "t@2026-12-28")!, false, p);
    expect(d.work[0].deadline).toBe("2027-01-03");
    expect(onGone).not.toHaveBeenCalled();
    await stopSeriesAt(seriesOfTask(d.work, "t@2026-12-28")!, true, p);
    expect(d.work[0].deadline).toBe("2026-12-27");
    expect(onGone).toHaveBeenCalledTimes(1);
    d.locks = [{ workId: "t@2026-12-21", date: "2026-12-21", hours: 1 }];
    const gone = stopSeriesAt(seriesOfTask(d.work, `t@${START}`)!, true, p);
    expect(openQuestion()?.title).toBe("Delete “Plants”?");
    answerQuestion(true);
    await gone;
    expect([d.work, d.locks]).toEqual([[], []]);
  });
});
