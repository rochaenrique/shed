import { describe, expect, it } from "vitest";
import { newRun, pauseRun, runState } from "@/core/pomodoro";
import { endedBlock, fillNote, logOffer, periodsAhead, runLength, runNote, settledText, switchToTell } from "./pomodoro-view";

const today = "2026-12-08";
const MIN = 60_000;
const block = { date: today, start: 9 * 60, end: 10 * 60 };
const fill = { minutes: 60, text: "the length of its block", block };
const run = newRun({ id: "r", workId: "w", name: "Essay", fill, way: "split", today, minute: block.start, now: 0 });
const periods = periodsAhead(60, "split");
const first = periods[0].ms;

describe("the Pomodoro view", () => {
  it("says where the length came from", () => {
    expect(fillNote(fill, 60)).toBe("Filled in: the length of its block.");
    expect(fillNote(fill, 30)).toMatch(/^Changed from 1h/);
    expect(runNote(run)).toBe("Filled in: the length of its block.");
  });

  it("can't be made shorter than what went by", () => {
    expect(runLength(runState(run, 10 * MIN))).toEqual({ total: 60, least: 11 });
  });

  it("offers to log once its block is over, to the minute", () => {
    const paused = pauseRun(run, 20 * MIN);
    const s = runState(paused, 90 * MIN);
    const to = { kind: "block" as const, block };
    expect(endedBlock(s, to, today, block.end - 1)).toBeNull();
    expect(endedBlock(s, to, today, block.end)).toBe(block.end);
    expect(logOffer(paused, s, to, today)).toMatchObject({ focused: "20m", minutes: 20, counts: true, rounded: null });
    expect(logOffer({ ...paused, logMinutes: 5 }, s, to, today)).toMatchObject({ counts: true, rounded: null });
    expect(logOffer({ ...paused, logMinutes: 0 }, s, to, today)).toMatchObject({ counts: false, rounded: expect.stringMatching(/^Nothing/) });
  });

  it("tells of a switch only while it is fresh", () => {
    expect(switchToTell(run, first - 1)).toEqual({ tell: null, endsAt: first });
    expect(switchToTell(run, first + 1).tell).toMatchObject({ key: "r|0", body: "Focus on “Essay” is over." });
    expect(switchToTell(run, first + 91_000).tell).toBeNull();
  });

  it("says what became of the last one", () => {
    expect(settledText(run, runState(run, 0), { kind: "logged", minutes: 45 })).toBe("Logged 45m on “Essay”. Undo takes it back.");
  });
});
