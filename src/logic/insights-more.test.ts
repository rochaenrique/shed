import { describe, expect, it } from "vitest";
import { insights } from "@/core/insights";
import { moreInsights } from "@/core/insights-more";
import type { LogEntry } from "@/core/log";
import { dayPlan } from "@/test/day-plan";
import { COMMANDS } from "./commands";
import { MORE_PARTS, moreShown, moreText } from "./insights-more";

const today = "2026-12-08";
const shown = (log: LogEntry[] = []) => {
  const input = dayPlan();
  const range = { from: "2026-12-07", to: "2026-12-13" };
  const now = { date: today, minute: 720 };
  return moreShown(moreInsights({ input, sched: null, log, range, now, x: insights(input, null, log, range, now) }), today);
};

describe("the rest of Review", () => {
  it("has every section, in order, each with a command that goes to it", () => {
    expect(shown().map((s) => s.part)).toEqual([...MORE_PARTS]);
    for (const p of MORE_PARTS) expect(COMMANDS.some((c) => c.id === `review-${p}`)).toBe(true);
  });
  it("a section with nothing to say says why, never a zero", () => {
    for (const s of shown()) expect(s.missing || s.says.length + s.tables.length > 0, s.part).toBeTruthy();
    expect(shown().find((s) => s.part === "habits")!.missing).toMatch(/three weeks/);
  });
  it("says when work happened, and the assistants' text has the same numbers", () => {
    const log = [{ id: "1", at: 1, kind: "checkin", workId: "letters", date: "2026-12-07", hours: 2, block: "22:00", outcome: "done" }] as LogEntry[];
    const load = shown(log).find((s) => s.part === "load")!;
    expect(load.says).toContain("1 day past 23:00.");
    expect(load.grids[0].rows[0].cells.map((c) => c!.says)).toEqual(["Mon 7 22:00: 1h", "Mon 7 23:00: 1h"]);
    const text = moreText(shown(log)).join("\n");
    for (const t of load.says) expect(text).toContain(t);
  });
});
