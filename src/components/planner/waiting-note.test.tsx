import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { COMMANDS } from "@/logic/commands";
import { solveOptions } from "@/lib/session-host";
import { WaitingGroups } from "./waiting-note";

const plan = (): PlanInput => ({
  ...emptyPlan("2026-12-07"),
  work: [
    { id: "m", name: "Mentoring", color: "#888", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, inOrder: true },
    { id: "prep", name: "Prep", color: "#888", parent: "m", demand: { kind: "fixed", hours: 1 } },
  ],
});
const bucket = (date: string, deadline: string) => ({ id: `prep@${date}`, mode: "fixed", doneOn: null, deadline, shortfall: 1 });
const sched = { buckets: [bucket("2026-12-07", "2026-12-13"), bucket("2026-12-14", "2026-12-20")] } as unknown as Schedule;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12));
});
afterEach(() => vi.useRealTimers());

describe("waiting on a missed occurrence", () => {
  it("says so, and one press turns overlap on", () => {
    const p = plan();
    const { rerender } = render(<WaitingGroups inputs={p} sched={sched} update={(m) => void m(p)} />);
    expect(screen.getByTestId("waiting-note").textContent).toContain("Mentoring waits on its occurrence of Dec 7, which wasn't done: 1 later one gets no time or not enough (1h short).");
    fireEvent.click(screen.getByRole("button", { name: "Let occurrences overlap" }));
    expect(p.work[0].overlap).toBe(true);
    rerender(<WaitingGroups inputs={{ ...p }} sched={sched} update={vi.fn()} />);
    expect(screen.queryByTestId("waiting-note")).toBeNull();
  });

  it("is a palette command too", () => {
    expect(COMMANDS.some((c) => c.id === "overlap-waiting")).toBe(true);
  });
});

describe("the phone's looser solve", () => {
  const width = window.innerWidth;
  afterEach(() => {
    window.innerWidth = width;
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("only on a phone: not in the desktop app, however narrow its window", () => {
    window.innerWidth = 420;
    expect(solveOptions()).toEqual({ timeLimitSec: 4, mipRelGap: 0.03 });
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(solveOptions()).toBeUndefined();
  });
});
