import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import { useBlockActions } from "./block-actions";
import type { BlockTime } from "@/logic/block-time";

const D = "2027-01-11";
let log: LogEntry[] = [];
function Harness() {
  const plan = emptyPlan(D);
  plan.work = [{ id: "a", name: "Essay", color: "#ffffff", demand: { kind: "fixed", hours: 3 } }];
  const { actionsFor, dialog } = useBlockActions({ inputs: plan, sched: null, log: [], record: (e) => void (log = e as LogEntry[]), update: () => {}, resolve: () => {}, name: () => "Essay", time: {} as BlockTime });
  return (
    <>
      {actionsFor("a", { date: D, start: 540, end: 600 }).map((a) => (
        <button key={a.label} title={a.title} onClick={a.run}>
          {a.label}
        </button>
      ))}
      {dialog}
    </>
  );
}
beforeEach(() => {
  log = [];
  vi.useFakeTimers({ now: new Date(`${D}T11:00:00`), toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

it("Partly on a block that is over asks the minutes it took: more than planned is done, fewer is partly", async () => {
  for (const [minutes, outcome, hours] of [["90", "done", 1.5], ["30", "partial", 0.5], ["5", "partial", 5 / 60]] as const) {
    const { unmount } = render(<Harness />);
    const partly = screen.getByRole("button", { name: "Partly…" });
    expect(partly.title).toMatch(/or more/);
    act(() => partly.click());
    expect(document.body.textContent).toContain("Minutes it took: Essay");
    act(() => void fireEvent.change(screen.getByRole("spinbutton"), { target: { value: minutes } }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Log it" })));
    expect(log).toMatchObject([{ kind: "checkin", workId: "a", block: "09:00", outcome, hours }]);
    unmount();
  }
});
