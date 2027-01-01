import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { EventsView, MarkersView, RoutinesView } from "./list-views";
import type { ListRequest } from "./lister-view";
import { resetSelectionSlot, SelectionTarget } from "./selection-slot";
import { PlanTextView } from "./text-view";
import type { Mutator } from "@/logic/session";
import { textSections } from "@/logic/plan-as-text";

const plan = (): PlanInput => {
  const p = emptyPlan("2027-01-11");
  p.horizon.end = "2027-03-01";
  p.events = [
    { id: "lab", title: "Lab", category: "class", weekdays: [1], start: "09:00", end: "11:00" },
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0], start: "12:00", end: "13:00" },
    { id: "exam", title: "SO final", category: "exam", date: "2027-01-20", start: "10:00", end: "12:00" },
  ];
  p.markers = [{ id: "m", date: "2027-02-01", title: "Grades", kind: "other" }];
  p.holidays = [{ id: "h", from: "2027-02-15", to: "2027-02-16", categories: ["class"], label: "Carnival" }];
  p.routines = [{ id: "trip", name: "Trip" }];
  p.ranges = [{ id: "g", routine: "trip", from: "2027-01-25", to: "2027-01-28" }];
  return p;
};

// the plan as last rendered, to check what an edit left
const current = () => JSON.parse(screen.getByTestId("plan").textContent!) as PlanInput;
function Harness({ view, request, selection = true, onUndo }: { view: "events" | "markers" | "routines" | "text"; request?: ListRequest; selection?: boolean; onUndo?: () => void }) {
  const [p, set] = useState(plan);
  const update = (m: Mutator) =>
    set((x) => {
      const d = structuredClone(x);
      return m(d) ?? d;
    });
  return (
    <>
      {view === "events" && <EventsView inputs={p} update={update} onUndo={onUndo} request={request} onShow={vi.fn()} onBrowse={vi.fn()} />}
      {view === "markers" && <MarkersView inputs={p} update={update} request={request} onShowDay={vi.fn()} />}
      {view === "routines" && <RoutinesView inputs={p} update={update} request={request} onOpenWeek={vi.fn()} onOpenEvent={vi.fn()} onShowDay={vi.fn()} />}
      {view === "text" && <PlanTextView inputs={p} onLoad={(next) => set(next)} request={request} />}
      {selection && <SelectionTarget />}
      <output data-testid="plan" hidden>
        {JSON.stringify(p)}
      </output>
    </>
  );
}

const box = () => screen.getByRole("combobox", { name: /^Search/ });
const options = () => screen.getAllByRole("option").map((o) => o.querySelector("span.min-w-40")?.textContent);
const active = () => screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true")?.querySelector("span.min-w-40")?.textContent;
const wait = (ms = 80) => act(() => new Promise((r) => setTimeout(r, ms)));

beforeEach(() => resetSelectionSlot());

describe("the Events list", () => {
  it("repeating by day of the week, then single dates; the list keys move; search narrows", () => {
    render(<Harness view="events" />);
    expect(options()).toEqual(["Lunch", "Lab", "SO final"]);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(active()).toBe("Lab");
    fireEvent.keyDown(box(), { key: "PageDown" });
    expect(active()).toBe("SO final");
    fireEvent.change(box(), { target: { value: "meal" } });
    expect(options()).toEqual(["Lunch"]);
    // a search by date goes by when they happen
    fireEvent.change(box(), { target: { value: "exams in january" } });
    expect(options()).toEqual(["SO final"]);
  });

  it("Enter opens the row's editor in Selection and focuses it; Esc goes back to the search", async () => {
    render(<Harness view="events" />);
    fireEvent.keyDown(box(), { key: "Enter" });
    await wait();
    const details = screen.getByRole("complementary", { name: "Events: details" });
    const title = within(details).getByLabelText("Title") as HTMLInputElement;
    expect(document.activeElement).toBe(title);
    fireEvent.change(title, { target: { value: "Long lunch" } });
    expect(current().events.find((e) => e.id === "lunch")!.title).toBe("Long lunch");
    fireEvent.keyDown(title, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Events: details" })).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("with no Selection view the editor is beside the list", async () => {
    render(<Harness view="events" selection={false} />);
    fireEvent.keyDown(box(), { key: "Enter" });
    await wait();
    expect(screen.getByRole("complementary", { name: "Events: details" })).toBeTruthy();
  });

  it("Delete in an empty search box deletes the row; in a search it edits the text", () => {
    render(<Harness view="events" />);
    fireEvent.change(box(), { target: { value: "l" } });
    fireEvent.keyDown(box(), { key: "Delete" });
    expect(current().events).toHaveLength(3);
    fireEvent.change(box(), { target: { value: "" } });
    fireEvent.keyDown(box(), { key: "Delete" });
    expect(current().events.map((e) => e.id)).toEqual(["lab", "exam"]);
    expect(screen.getByRole("status").textContent).toContain("Deleted Lunch");
    expect(active()).toBe("Lab");
  });

  it("Ctrl+Z in the empty box after a Delete is the plan's Undo, once; else it is the text's", () => {
    const onUndo = vi.fn();
    render(<Harness view="events" onUndo={onUndo} />);
    fireEvent.keyDown(box(), { key: "z", ctrlKey: true });
    expect(onUndo).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Delete" });
    fireEvent.keyDown(box(), { key: "z", ctrlKey: true });
    fireEvent.keyDown(box(), { key: "z", ctrlKey: true });
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("an event on one date may end on a later one; back to weekly, it ends the same day", async () => {
    render(<Harness view="events" />);
    fireEvent.change(box(), { target: { value: "final" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await wait();
    const details = within(screen.getByRole("complementary", { name: "Events: details" }));
    const exam = () => current().events.find((e) => e.id === "exam")!;
    // the end typed as an earlier hour: the next day
    fireEvent.click(details.getByLabelText("Ends"));
    const typed = await screen.findByLabelText("Type a time");
    fireEvent.change(typed, { target: { value: "5:00" } });
    fireEvent.keyDown(typed, { key: "Enter" });
    expect(exam()).toMatchObject({ start: "10:00", end: "05:00", endDay: 1 });
    expect(screen.getAllByRole("option")[0].textContent).toContain("+1 day");
    fireEvent.change(details.getByLabelText("Repeats"), { target: { value: "weekly" } });
    expect(exam().endDay).toBeUndefined();
    expect(exam().end > exam().start).toBe(true);
  });

  it("the palette's New event makes one and opens it", async () => {
    render(<Harness view="events" request={{ id: "add:events", n: 1 }} />);
    await wait(150);
    expect(current().events).toHaveLength(4);
    expect(active()).toBe("New event");
    expect(screen.getByRole("complementary", { name: "Events: details" })).toBeTruthy();
  });

  it("the events as text are behind Text", () => {
    render(<Harness view="events" />);
    fireEvent.click(screen.getByRole("button", { name: "Text" }));
    expect((screen.getByLabelText("Events as text") as HTMLTextAreaElement).value).toContain("SO final");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("Markers & changes and Routine", () => {
  it("lists markers, holidays and the rest in groups the keys run through", () => {
    render(<Harness view="markers" />);
    expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Markers", "Reminders", "One-off changes", "Holidays", "Known changes"]);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(active()).toBe("Carnival (no class)");
  });

  it("adds a one-off change to the first event, cancelled", async () => {
    render(<Harness view="markers" request={{ id: "add:changes", n: 1 }} />);
    await wait(150);
    expect(current().eventChanges).toMatchObject([{ eventId: "lab", cancel: true }]);
  });

  it("Routine: routines, date ranges and cycles; a range is deleted from its row", () => {
    render(<Harness view="routines" />);
    expect(options().slice(0, 3)).toEqual(["Default", "Trip", "Trip"]);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "Delete" });
    expect(current().ranges).toEqual([]);
    expect(current().routines).toHaveLength(1);
  });

  it("Delete on a routine takes it with its ranges and its own events; the Default stays", () => {
    render(<Harness view="routines" />);
    fireEvent.keyDown(box(), { key: "Delete" });
    expect(options()[0]).toBe("Default");
    expect(current().routines).toHaveLength(1);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(active()).toBe("Trip");
    fireEvent.keyDown(box(), { key: "Delete" });
    expect(current().routines).toBeUndefined();
    expect(current().ranges).toBeUndefined();
    expect(options().filter(Boolean)).toEqual(["Default"]);
    expect(current().events).toHaveLength(3);
  });
});

describe("Plan text", () => {
  it("lists the sections, goes to one, and loads an edit as the new plan", () => {
    render(<Harness view="text" />);
    const list = screen.getByRole("listbox", { name: "Sections" });
    const text = screen.getByLabelText("Plan text") as HTMLTextAreaElement;
    expect(textSections(text.value).map((s) => s.name)).toContain("markers");
    const names = within(list).getAllByRole("option").map((o) => o.textContent);
    const markers = names.findIndex((n) => n?.startsWith("# markers"));
    for (let i = 0; i < markers; i++) fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "Enter" });
    expect(document.activeElement).toBe(text);
    expect(text.value.slice(text.selectionStart)).toMatch(/^# markers/);
    fireEvent.change(text, { target: { value: text.value.replace("Grades", "Results") } });
    fireEvent.click(screen.getByRole("button", { name: "Load as new version" }));
    expect(current().markers[0].title).toBe("Results");
  });
});

describe("several rows picked", () => {
  const row = (name: string) => screen.getAllByRole("option").find((o) => o.textContent!.includes(name))!;
  const marked = () => screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true").length;
  const details = (list = "Events") => within(screen.getByRole("complementary", { name: `${list}: details` }));

  it("Shift+arrows a run, and a category typed goes to all of them; the others keep theirs", () => {
    render(<Harness view="events" />);
    fireEvent.keyDown(box(), { key: "ArrowDown", shiftKey: true });
    expect(marked()).toBe(2);
    const field = details().getByLabelText("Category") as HTMLInputElement;
    expect(field.value).toBe("");
    expect(field.placeholder).toBe("different");
    // looked at and left: nothing changes
    fireEvent.focus(field);
    fireEvent.blur(field);
    expect(current().events.map((e) => e.category)).toEqual(["class", "meal", "exam"]);
    fireEvent.change(field, { target: { value: "day" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(current().events.map((e) => e.category)).toEqual(["day", "day", "exam"]);
    // still picked; Esc leaves one
    expect(marked()).toBe(2);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(marked()).toBe(1);
    expect(screen.queryByRole("complementary", { name: "Events: details" })).toBeNull();
  });

  it("Ctrl+click one more; Delete takes them all, as one change", () => {
    render(<Harness view="events" />);
    fireEvent.click(row("SO final"), { ctrlKey: true });
    expect(marked()).toBe(2);
    fireEvent.keyDown(box(), { key: "Delete" });
    expect(current().events.map((e) => e.id)).toEqual(["lab"]);
    expect(screen.getByRole("status").textContent).toContain("Deleted 2 items");
  });

  it("a plain click or a move is one row again, and a new search drops what was picked", () => {
    render(<Harness view="events" />);
    fireEvent.click(row("SO final"), { shiftKey: true });
    expect(marked()).toBe(3);
    fireEvent.click(row("Lab"));
    expect(marked()).toBe(1);
    expect(details().getByLabelText("Title")).toBeTruthy();
    fireEvent.keyDown(box(), { key: "ArrowDown", shiftKey: true });
    expect(marked()).toBe(2);
    fireEvent.change(box(), { target: { value: "l" } });
    expect(marked()).toBe(1);
  });

  it("all that a search found", () => {
    render(<Harness view="events" />);
    expect(screen.queryByRole("button", { name: /^Pick all/ })).toBeNull();
    fireEvent.change(box(), { target: { value: "l" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick all 3" }));
    fireEvent.click(details().getByRole("button", { name: "Delete 3" }));
    expect(current().events).toEqual([]);
  });

  it("of two kinds: what both have, else only deleting; Default isn't deleted with the rest", () => {
    const { unmount } = render(<Harness view="markers" />);
    fireEvent.click(row("Carnival"), { ctrlKey: true });
    expect(details("Markers and changes").queryByLabelText("Kind")).toBeNull();
    expect(details("Markers and changes").getByRole("button", { name: "Delete 2" })).toBeTruthy();
    unmount();
    resetSelectionSlot();
    render(<Harness view="routines" request={{ id: "pick-all", n: 1 }} />);
    return wait().then(() => {
      fireEvent.click(details("Routines").getByRole("button", { name: "Delete 2" }));
      expect(current().routines ?? []).toEqual([]);
      expect(options()).toEqual(["Default"]);
    });
  });
});
