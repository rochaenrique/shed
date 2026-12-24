import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { Work } from "@/core/schema";
import { taskInfoLookup } from "@/logic/task-info";
import { TaskName } from "./task-name";

const w = (id: string, name: string, parent?: string): Work => ({ id, name, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
const plan = (work: Work[]) => ({ ...emptyPlan(todayISO()), work });
const work = [w("so", "SO"), w("s5", "Section 5", "so"), w("pr", "Problems", "s5"), w("ex", "Exercise 3", "pr"), w("n", "Notes", "so"), w("solo", "SO notes")];

describe("a task's tag says where it is", () => {
  it("is the project, then the groups: SO › Section 5 › Problems", () => {
    const info = taskInfoLookup(plan(work))("ex");
    expect(info.project).toBe("SO › Section 5 › Problems");
    expect(info.path).toEqual(["SO", "Section 5", "Problems"]);
    render(<TaskName info={info} />);
    const chip = screen.getByText("SO › Section 5 › Problems");
    expect(chip.getAttribute("title")).toBe("SO › Section 5 › Problems");
    expect(screen.getByText("Exercise 3")).toBeTruthy();
  });

  it("is just the project for a task directly in it, and nothing for a loose one", () => {
    const look = taskInfoLookup(plan(work));
    expect(look("n").project).toBe("SO");
    expect(look("solo").project).toBeUndefined();
  });

  it("is cut in the middle when long, whole in the tooltip", () => {
    const long = [w("p", "Operating systems and networks"), w("g1", "Section 5: virtual memory", "p"), w("g2", "Problems", "g1"), w("g3", "The hard ones", "g2"), w("t", "Exercise", "g3")];
    const info = taskInfoLookup(plan(long))("t");
    expect(info.project!.length).toBeLessThanOrEqual(40);
    expect(info.project).toContain(" › … › ");
    expect(info.project!.endsWith("The hard ones")).toBe(true);
    render(<TaskName info={info} />);
    expect(screen.getByText(info.project!).getAttribute("title")).toBe("Operating systems and networks › Section 5: virtual memory › Problems › The hard ones");
  });

  it("leaves out a chip that only repeats the task's name", () => {
    const look = taskInfoLookup(plan([w("p", "Shave"), w("t", "Shave", "p")]));
    expect(look("t").project).toBeUndefined();
  });
});
