import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { ArchiveField, ArchiveView } from "./archive-view";
import { COMMANDS } from "@/logic/commands";

const today = todayISO();
const task = (id: string, name: string, more: Partial<Work> = {}): Work => ({ id, name, color: "#888888", demand: { kind: "fixed", hours: 0 }, ...more });
const log: LogEntry[] = [
  entry({ kind: "done", workId: "p", date: addDays(today, -40) }),
  entry({ kind: "checkin", workId: "ch1", date: addDays(today, -41), hours: 2, block: "09:00", outcome: "done" }),
  entry({ kind: "done", workId: "q", date: addDays(today, -50) }),
];
let plan: PlanInput;
function Host({ field = false }) {
  const [p, set] = useState<PlanInput>(() => ({ ...emptyPlan(today), work: [task("p", "Thesis"), task("ch1", "Chapter one", { parent: "p" }), task("q", "Taxes")] }));
  useEffect(() => void (plan = p));
  const update = (m: (d: PlanInput) => PlanInput | void) => set((x) => { const d = structuredClone(x); return m(d) ?? d; });
  return field ? <ArchiveField inputs={p} update={update} /> : <ArchiveView inputs={p} log={log} update={update} />;
}
afterEach(cleanup);
const rows = () => screen.queryAllByRole("option").map((r) => r.textContent);
const box = () => screen.getByRole("combobox", { name: "Search archived" });

describe("the Archived view", () => {
  it("lists what is archived, finds it by what was in it, and Restore brings it back", () => {
    render(<Host />);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toMatch(/Thesis1 part · 2h spent · finished/);
    act(() => void fireEvent.change(box(), { target: { value: "chapter" } }));
    expect(rows()).toHaveLength(1);
    act(() => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(screen.getByRole("list", { name: "What was in it" }).textContent).toContain("Chapter one2h");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Restore" })));
    expect(plan.work[0].restored).toBe(today);
    act(() => void fireEvent.change(box(), { target: { value: "" } }));
    expect(rows()).toHaveLength(1);
  });

  it("closed right after a row is opened, it stops looking for the row's field", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const view = render(<Host />);
      act(() => void fireEvent.keyDown(box(), { key: "Enter" }));
      view.unmount();
      const look = vi.spyOn(document, "querySelector");
      vi.advanceTimersByTime(1000);
      expect(look.mock.calls.filter(([q]) => q.includes("data-list-detail"))).toEqual([]);
      look.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Delete removes it for good, its parts too", () => {
    render(<Host />);
    act(() => void fireEvent.keyDown(box(), { key: "Delete" }));
    expect(plan.work.map((w) => w.id)).toEqual(["q"]);
  });

  it("the days are a setting, and never; a number that can't be is not saved", () => {
    render(<Host field />);
    const days = () => screen.getByLabelText("Days until finished work is archived");
    act(() => void fireEvent.change(days(), { target: { value: "0" } }));
    act(() => void fireEvent.blur(days()));
    expect(plan.archiveAfter).toBeUndefined();
    act(() => void fireEvent.change(days(), { target: { value: "45" } }));
    act(() => void fireEvent.keyDown(days(), { key: "Enter" }));
    expect(plan.archiveAfter).toBe(45);
    act(() => void fireEvent.change(screen.getByRole("combobox", { name: "Archive finished work" }), { target: { value: "never" } }));
    expect(plan.archiveAfter).toBe("never");
  });

  it("each has a palette command", () => {
    const ids = COMMANDS.map((c) => c.id);
    for (const id of ["open-archived", "task-archive", "archive-restore", "archive-after"]) expect(ids).toContain(id);
  });
});
