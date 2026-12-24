import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { setCommandTarget } from "@/logic/commands";
import { TaskBrowser } from "./task-browser";
import { reloadTreeState, resetTreeState } from "@/logic/tree";

const w = (id: string, name: string, parent?: string): Work => ({ id, name, color: "#888", demand: { kind: "fixed", hours: 2 }, ...(parent && { parent }) });
function plan(): PlanInput {
  const p = emptyPlan(todayISO());
  p.work = [w("p", "Thesis"), w("a", "Read papers", "p"), w("b", "Write chapter", "p")];
  return p;
}
function setup(inputs: PlanInput = plan(), update: (m: (d: PlanInput) => PlanInput | void) => void = () => {}) {
  const onOpenChange = vi.fn();
  render(<TaskBrowser open onOpenChange={onOpenChange} inputs={inputs} sched={null} log={[]} update={update} record={() => {}} onFind={() => {}} onEdit={() => {}} />);
  const box = () => screen.getByRole("dialog").querySelector("input[aria-label]") as HTMLInputElement;
  const type = (v: string) => act(() => void fireEvent.change(box(), { target: { value: v } }));
  const key = (k: string, mods: Partial<KeyboardEvent> = {}, target: Element = box()) =>
    act(() => void fireEvent.keyDown(target, { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, ...mods }));
  return { onOpenChange, box, type, key };
}

describe("the palette's keys", () => {
  it("Tab opens a task's actions; Shift+Tab goes back to the search you had", () => {
    const t = setup();
    t.type("chapter");
    t.key("Tab");
    expect(t.box().value).toBe("");
    expect(screen.getByRole("dialog").textContent).toMatch(/Actions/);
    t.key("Tab", { shiftKey: true });
    expect(t.box().value).toBe("chapter");
  });

  it("a name for a deadline by keys alone: Tab fills it in, Enter follows it", () => {
    const p = plan();
    p.markers = [{ id: "exam", title: "Calculus exam", date: addDays(todayISO(), 20), kind: "exam" }];
    const draft = structuredClone(p);
    const t = setup(p, (m) => void m(draft));
    // "$": the current task
    setCommandTarget(() => ({ id: "a", name: "Read papers" }));
    t.type("$due the day before cal");
    t.key("Tab");
    expect(t.box().value).toBe("$due the day before Calculus exam");
    expect(draft.work[1].deadline).toBeUndefined();
    t.type("$due the day before cal");
    t.key("Enter");
    expect(draft.work[1]).toMatchObject({ deadline: addDays(todayISO(), 19), deadlineRef: { kind: "marker", id: "exam", days: -1 } });
    setCommandTarget(() => null);
    // a task's actions (Tab on it): the same, and nothing typed yet lists what comes next
    t.type("chapter");
    t.key("Tab");
    t.type("due 2 days before");
    t.key("Tab");
    expect(t.box().value).toBe("due 2 days before Calculus exam");
    t.key("Enter");
    expect(draft.work[2].deadline).toBe(addDays(todayISO(), 18));
  });

  it("Tab opens the actions of a task an event makes, and of a folded series (its next occurrence)", () => {
    const p = plan();
    p.horizon.end = addDays(p.horizon.start, 20);
    p.events = [{ id: "calc", title: "Calculus", category: "class", start: "09:00", end: "10:30", weekdays: [0, 1, 2, 3, 4, 5, 6], generates: [{ name: "Review calc", hours: 1, from: 0, to: 2 }] }];
    const t = setup(p);
    t.type("review calc");
    t.key("Tab");
    expect(t.box().value).toBe("");
    expect(screen.getByRole("dialog").textContent).toMatch(/Actions · Review calc/);
    t.key("Tab", { shiftKey: true });
    expect(t.box().value).toBe("review calc");
  });

  it("Esc in a task's actions goes back instead of closing", () => {
    const t = setup();
    t.type("papers");
    t.key("Tab");
    expect(screen.getByRole("dialog").textContent).toMatch(/Actions/);
    t.key("Escape");
    expect(t.onOpenChange).not.toHaveBeenCalledWith(false);
    expect(t.box().value).toBe("papers");
  });

  it("Ctrl+E switches to the tree, where the search points instead of filtering", () => {
    const t = setup();
    t.key("e", { ctrlKey: true });
    expect(screen.getByRole("tree")).toBeTruthy();
    t.type("write");
    expect(screen.getAllByRole("treeitem")).toHaveLength(3);
    expect(screen.getByText("1 of 1")).toBeTruthy();
  });
});

describe("the palette's tree", () => {
  it("keeps a plan's folded groups, also after a restart, as the Tasks view does", () => {
    resetTreeState();
    const show = () => render(<TaskBrowser open onOpenChange={() => {}} planId="plan-a" inputs={plan()} sched={null} log={[]} update={() => {}} record={() => {}} onFind={() => {}} onEdit={() => {}} />);
    const key = (k: string, mods = {}) => act(() => void fireEvent.keyDown(screen.getByRole("dialog").querySelector("input[aria-label]")!, { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, ...mods }));
    const first = show();
    if (!screen.queryByRole("tree")) key("e", { ctrlKey: true });
    const all = screen.getAllByRole("treeitem").length;
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Fold Thesis" })));
    expect(screen.getAllByRole("treeitem").length).toBe(all - 2);
    first.unmount();
    act(() => reloadTreeState());
    show();
    if (!screen.queryByRole("tree")) key("e", { ctrlKey: true });
    expect(screen.getAllByRole("treeitem").length).toBe(all - 2);
    resetTreeState();
  });
});

describe("commands on the task from the palette", () => {
  it("F2 on a row selects that task, closes the palette and asks for Rename", async () => {
    const { selectedTask } = await import("@/logic/selection");
    const seen: string[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent<string>).detail);
    window.addEventListener("shed:menu", listen);
    const t = setup();
    t.type("chapter");
    t.key("F2");
    window.removeEventListener("shed:menu", listen);
    expect(selectedTask()).toBe("b");
    expect(t.onOpenChange).toHaveBeenCalledWith(false);
    expect(seen).toEqual(["task-rename"]);
  });
});

describe("the list follows the keys", () => {
  it("Down scrolls the row it moves to into view; the mouse on a row doesn't scroll", () => {
    const seen: string[] = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.textContent ?? "");
    };
    try {
      const t = setup();
      t.key("ArrowDown");
      expect(seen.at(-1)).toMatch(/Write chapter/);
      t.key("ArrowUp");
      expect(seen.at(-1)).toMatch(/Read papers/);
      // past the end: nothing moves, and the mouse afterwards doesn't scroll either
      t.key("ArrowDown");
      t.key("ArrowDown");
      const n = seen.length;
      act(() => void fireEvent.mouseEnter(screen.getAllByRole("option")[0]));
      expect(seen.length).toBe(n);
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
  });

  it("in the list too: Ctrl+Down moves without selecting, Ctrl+Shift+Space adds the row, Alt+Shift+Down a range", async () => {
    const { selectedTasks, selectTask } = await import("@/logic/selection");
    selectTask(null);
    const t = setup();
    const marked = () => screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true").length;
    // the cursor starts on Read papers
    t.key("ArrowDown", { ctrlKey: true });
    expect(selectedTasks()).toEqual(["a"]);
    t.key(" ", { ctrlKey: true, shiftKey: true });
    expect(selectedTasks()).toEqual(["a", "b"]);
    expect(marked()).toBe(2);
    // a plain arrow: one again
    t.key("ArrowUp");
    expect(selectedTasks()).toEqual(["a"]);
    t.key("ArrowDown", { altKey: true, shiftKey: true });
    expect(selectedTasks()).toEqual(["a", "b"]);
  });
});

describe("a task added from the palette", () => {
  function Adding({ undo }: { undo: () => void }) {
    const [p, setP] = useState(plan);
    const [first] = useState(p);
    const update = (fn: (d: PlanInput) => PlanInput | void) => {
      const d = structuredClone(p);
      setP(fn(d) ?? d);
    };
    return (
      <>
        <output data-testid="names">{p.work.map((x) => x.name).join(", ")}</output>
        <TaskBrowser open onOpenChange={() => {}} inputs={p} sched={null} log={[]} update={update} record={() => {}} onFind={() => {}} onEdit={() => {}} onUndo={() => (undo(), setP(first))} />
      </>
    );
  }
  const names = () => screen.getByTestId("names").textContent;
  const box = () => screen.getByRole("dialog").querySelector("input[aria-label]") as HTMLInputElement;
  const add = (name: string) => {
    act(() => void fireEvent.change(box(), { target: { value: name } }));
    act(() => void fireEvent.keyDown(box(), { key: "Enter", code: "Enter" }));
  };

  it("has Undo beside what was said, by the button or Ctrl+Z in the empty box", () => {
    const undo = vi.fn();
    render(<Adding undo={undo} />);
    add("Buy plants 1h");
    expect(names()).toContain("Buy plants");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Undo" })));
    expect(names()).not.toContain("Buy plants");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();

    add("Water them 1h");
    act(() => void fireEvent.keyDown(box(), { key: "z", code: "KeyZ", ctrlKey: true }));
    expect(names()).not.toContain("Water them");
    expect(undo).toHaveBeenCalledTimes(2);
    // said and done: the next Ctrl+Z is the box's own
    act(() => void fireEvent.keyDown(box(), { key: "z", code: "KeyZ", ctrlKey: true }));
    expect(undo).toHaveBeenCalledTimes(2);
  });
});

describe("where a task just added landed", () => {
  const solver = createNodeSolver();
  const now = { date: todayISO(), minute: 0 };
  const hours = (p: PlanInput, h: number): PlanInput => ({ ...p, capacity: { ...p.capacity, weekday: [h, h, h, h, h, h, h] } });
  const say = () => screen.getByRole("status").textContent;
  /** a plan whose schedule comes when the test says, as the solver's does */
  function Late({ hold, settled }: { hold: { solve?: () => Promise<void> }; settled: boolean }) {
    const [p, setP] = useState(() => hours(plan(), 3));
    const [sched, setSched] = useState<Schedule | null>(null);
    useEffect(() => {
      hold.solve = async () => setSched(await schedule(p, solver, [], { now }));
    });
    const update = (fn: (d: PlanInput) => PlanInput | void) => {
      const d = structuredClone(p);
      setP(fn(d) ?? d);
    };
    return <TaskBrowser open onOpenChange={() => {}} inputs={p} sched={sched} log={[]} update={update} record={() => {}} onFind={() => {}} onEdit={() => {}} onUndo={() => {}} settled={settled} />;
  }
  const add = (text: string) => {
    const box = () => screen.getByRole("dialog").querySelector("input[aria-label]") as HTMLInputElement;
    act(() => void fireEvent.change(box(), { target: { value: text } }));
    act(() => void fireEvent.keyDown(box(), { key: "Enter", code: "Enter" }));
  };

  it("is said once the plan has it, and a second one says its own", async () => {
    const hold: { solve?: () => Promise<void> } = {};
    render(<Late hold={hold} settled />);
    add("Buy plants 1h due today");
    expect(say()).toBe("Added “Buy plants”.Undo");
    await act(() => hold.solve!());
    expect(say()).toMatch(/^Added “Buy plants” · today \d\d:\d\d–\d\d:\d\d/);
    const first = say();
    add("Water them 30m due today");
    // the plan on screen doesn't have it yet: not the first one's place
    expect(say()).toBe("Added “Water them”.Undo");
    await act(() => hold.solve!());
    expect(say()).toMatch(/^Added “Water them” · today /);
    expect(say()).not.toBe(first);
  });

  it("warns when it doesn't fit before its deadline, once the plan is final", async () => {
    const hold: { solve?: () => Promise<void> } = {};
    const { rerender } = render(<Late hold={hold} settled={false} />);
    add("Paint the wall 5h due today");
    await act(() => hold.solve!());
    expect(say()).not.toContain("doesn't fit");
    rerender(<Late hold={hold} settled />);
    expect(say()).toMatch(/ · today .* · 2h of it doesn't fit before the end of today\.Undo$/);
  });
});

describe("where a task is, in the results", () => {
  it("a task inside groups shows its whole path: project, then the groups", () => {
    const p = emptyPlan(todayISO());
    p.work = [w("so", "SO"), w("s5", "Section 5", "so"), w("pr", "Problems", "s5"), w("t", "Exercise three", "pr"), w("n", "Exercise notes", "so")];
    setup(p).type("exercise");
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector('[title="SO › Section 5 › Problems"]')?.textContent).toBe("SO › Section 5 › Problems");
    expect(dialog.textContent).toContain("Exercise three");
  });
});

