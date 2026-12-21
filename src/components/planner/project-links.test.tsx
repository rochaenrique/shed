import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { allProjectLinks, examIn } from "@/core/project-link";
import { PlanInputSchema, type PlanInput } from "@/core/schema";
import { MarkersSection } from "./markers-section";
import { ProjectLinksLines } from "./project-links";
import { projectRows, type PaletteCtx } from "./palette-rows";

const TODAY = "2026-12-21";
function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2027-02-28";
  p.work = [
    { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "irm", name: "IRM", color: "#222222", demand: { kind: "fixed", hours: 0 } },
  ] as PlanInput["work"];
  p.events = [{ id: "ex", title: "SO final", category: "exam", start: "09:00", end: "11:00", date: "2027-01-14", projectId: "so" }];
  p.markers = [{ id: "m1", title: "Oral", date: "2027-01-12", kind: "exam" }];
  return PlanInputSchema.parse(p);
}

describe("a project's events, markers and reminders", () => {
  it("lists them under the exam, with its countdown, and opens the day", () => {
    const p = plan();
    const links = allProjectLinks(p, TODAY).get("so")!;
    const onShowDay = vi.fn();
    render(<ProjectLinksLines links={links} exam={examIn(links, TODAY)} today={TODAY} onShowDay={onShowDay} />);
    expect(screen.getByTitle("The project's next exam").textContent).toBe("SO final · Jan 14 · 24 days");
    fireEvent.click(screen.getByText("SO final", { selector: "span" }).closest("button")!);
    expect(onShowDay).toHaveBeenCalledWith("2027-01-14");
  });

  it("sets and clears a marker's project from its editor", () => {
    function H() {
      const [plan0, set] = useState(plan());
      return (
        <>
          <MarkersSection inputs={plan0} update={(fn) => set((p) => { const d = structuredClone(p); return fn(d) ?? d; })} />
          <output data-testid="m">{JSON.stringify(plan0.markers)}</output>
        </>
      );
    }
    render(<H />);
    fireEvent.click(screen.getByText("Oral"));
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "irm" } });
    expect(screen.getByTestId("m").textContent).toContain('"projectId":"irm"');
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "" } });
    expect(screen.getByTestId("m").textContent).not.toContain("projectId");
  });

  it("the palette offers set and clear for an event", () => {
    const p = plan();
    const update = vi.fn();
    const ctx = { inputs: p, today: TODAY, update, say: vi.fn(), close: vi.fn() } as unknown as PaletteCtx;
    const rows = projectRows({ kind: "event", id: "ex" }, "SO final", "", ctx, vi.fn());
    expect(rows.map((r) => r.label)).toEqual(["Set its project: IRM", "Remove it from its project (SO)"]);
    rows[0].onPick();
    const d = structuredClone(p);
    update.mock.calls[0][0](d);
    expect(d.events[0].projectId).toBe("irm");
  });
});
