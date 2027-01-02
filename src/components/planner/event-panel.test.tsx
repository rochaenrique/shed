import { fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { Occurrence } from "@/core/events";
import type { PlanInput } from "@/core/schema";
import { EventPanel, MarkerPanel } from "./event-panel";

const today = todayISO();
const start = (): PlanInput => ({
  ...emptyPlan(today),
  events: [{ id: "c", title: "Class", category: "class", start: "10:00", end: "11:30", weekdays: [0, 1, 2, 3, 4, 5, 6] }],
  markers: [{ id: "k", date: addDays(today, 10), title: "Hand in", kind: "deadline" }],
});
const state: { plan: PlanInput } = { plan: null! };
function Over({ children }: { children: (p: PlanInput, update: (fn: (d: PlanInput) => PlanInput | void) => void) => React.ReactNode }) {
  const [plan, setPlan] = useState(start);
  useEffect(() => void (state.plan = plan), [plan]);
  return children(plan, (fn) => setPlan((p) => { const d = structuredClone(p); return fn(d) ?? d; }));
}
const five = () => [...document.querySelectorAll<HTMLButtonElement>("button[data-act]")];
const grey = () => five().filter((b) => b.getAttribute("aria-disabled")).map((b) => b.textContent);
const more = (name: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  return screen.getByRole("button", { name });
};
const tomorrow = addDays(today, 1);
const day = { event: { eventId: "c", date: tomorrow, title: "Class", category: "class", start: 600, end: 690 } as unknown as Occurrence, start: 600, end: 690, date: tomorrow, past: false };

describe("an event in the Selection view", () => {
  it("on one day: what is done to that day, and the settings of every day below", () => {
    const onEvent = vi.fn();
    render(<Over>{(p, update) => p.events[0] && <EventPanel e={p.events[0]} inputs={p} update={update} day={day} onEvent={onEvent} />}</Over>);
    expect(grey()).toEqual(["Start not timed", "Done by itself"]);
    five().forEach((b) => fireEvent.click(b));
    expect(onEvent.mock.calls.map((c) => c[0])).toEqual(["cancel", "move"]);
    fireEvent.click(more(/^Other day/));
    expect(onEvent).toHaveBeenLastCalledWith("day");
    const busy = more(/^Busy again/);
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(busy);
    expect(onEvent).toHaveBeenCalledTimes(3);
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "study" } });
    expect(state.plan.events[0].category).toBe("study");
  });

  it("from the list, with no day: those of one day are grey and say so; it can be deleted", () => {
    const gone = vi.fn();
    render(<Over>{(p, update) => p.events[0] && <EventPanel e={p.events[0]} inputs={p} update={update} onGone={gone} />}</Over>);
    expect(grey()).toEqual(["Start not timed", "Done by itself", "Partly… no day picked", "Cancel no day picked"]);
    fireEvent.click(more(/^Delete the event/));
    expect(state.plan.events).toEqual([]);
    expect(gone).toHaveBeenCalled();
  });

  it("a marker: its day is all there is to set, and how long is left", () => {
    render(<Over>{(p, update) => <MarkerPanel m={p.markers[0]} inputs={p} update={update} />}</Over>);
    expect(grey()).toHaveLength(4);
    expect(screen.getByRole("img", { name: "10 days to go" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Marker title"), { target: { value: "Send it" } });
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "other" } });
    expect(state.plan.markers[0]).toMatchObject({ title: "Send it", kind: "other" });
  });
});
