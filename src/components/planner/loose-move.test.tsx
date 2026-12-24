import { act, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { selectTask, toggleSelected } from "@/logic/selection";
import { WorkPanel } from "./work-panel";

const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...extra });
const g = (id: string) => w(id, { demand: { kind: "fixed", hours: 0 } });
const DAY = "2026-12-21";

function Tasks({ work, log = [] }: { work: Work[]; log?: LogEntry[] }) {
  const [plan, setPlan] = useState<PlanInput>(() => ({ ...emptyPlan(DAY), work }));
  return <WorkPanel inputs={plan} log={log} results={undefined} update={(fn) => setPlan((p) => { const d = structuredClone(p); fn(d); return d; })} />;
}
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-work-name]")].map((el) => el.dataset.workName).join(" ");
const press = (id: string, key: "ArrowUp" | "ArrowDown") => fireEvent.keyDown(document.querySelector(`[data-work-name="${id}"]`)!, { key, code: key, altKey: true });

afterEach(() => selectTask(null));

describe("Alt+Up and Alt+Down on a task in no project", () => {
  it("each press is a move on screen: the projects between loose tasks don't take one", () => {
    // as stored, the projects sit between them; on screen they come first
    render(<Tasks work={[w("one"), g("P"), w("p1", { parent: "P" }), w("two"), g("Q"), g("R"), w("three")]} />);
    expect(rows()).toBe("P p1 Q R one two three");
    press("three", "ArrowUp");
    expect(rows()).toBe("P p1 Q R one three two");
    press("three", "ArrowUp");
    expect(rows()).toBe("P p1 Q R three one two");
    press("three", "ArrowUp");
    expect(rows()).toBe("P p1 Q R three one two");
    press("three", "ArrowDown");
    expect(rows()).toBe("P p1 Q R one three two");
  });

  it("nor does a done task that isn't shown", () => {
    render(<Tasks work={[w("one"), w("gone"), w("two")]} log={[entry({ kind: "done", workId: "gone", date: DAY })]} />);
    expect(rows()).toBe("one two");
    press("two", "ArrowUp");
    expect(rows()).toBe("two one");
  });

  it("the selected ones go together", () => {
    render(<Tasks work={[w("one"), g("P"), w("two"), g("Q"), w("three")]} />);
    act(() => (selectTask("one"), toggleSelected("two")));
    press("two", "ArrowDown");
    expect(rows()).toBe("P Q three one two");
  });
});
