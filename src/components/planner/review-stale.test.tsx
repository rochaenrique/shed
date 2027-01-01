import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { archivedIds } from "@/core/archive";
import { emptyPlan } from "@/core/examples";
import { commit, createTree, headNode } from "@/core/history";
import { viewLog, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { showEmptySections } from "@/logic/review-empty";
import { ReviewView } from "./review-view";
import { useKeylists } from "./roving";

const TODAY = "2026-12-31";
const task = (id: string, name: string, more: Partial<Work> = {}): Work => ({ id, name, color: "#4488cc", demand: { kind: "fixed", hours: 1 }, ...more });
const plan: PlanInput = {
  ...emptyPlan("2026-12-01"),
  horizon: { start: "2026-12-01", end: "2027-01-31" },
  work: [task("bike", "Sell the bike"), task("move", "Move house", { demand: { kind: "fixed", hours: 0 } }), task("boxes", "Buy boxes", { parent: "move" })],
};
/** what the view was given last: the plan and the log */
const now = () => JSON.parse(screen.getByTestId("now").textContent!) as { plan: PlanInput; log: LogEntry[] };
function View() {
  useKeylists();
  const [tree, setTree] = useState(() => createTree(plan, new Date(2026, 11, 5).getTime()));
  const [log, setLog] = useState<LogEntry[]>([]);
  const update = (m: (d: PlanInput) => PlanInput | void) => {
    const d = structuredClone(headNode(tree).inputs);
    setTree(commit(tree, m(d) ?? d, { now: Date.now() }));
  };
  return (
    <>
      <output data-testid="now" hidden>{JSON.stringify({ plan: headNode(tree).inputs, log })}</output>
      <ReviewView inputs={headNode(tree).inputs} sched={null} log={log} tree={tree} update={update as never} record={((e: LogEntry[]) => setLog((l) => [...l, ...[e].flat()])) as never} resolve={vi.fn()} range={{ from: "2026-12-28", to: "2027-01-03" }} onRange={vi.fn()} />
    </>
  );
}
const section = () => screen.getByRole("heading", { name: /^Going stale/ }).closest("section")!;
const press = (task: string, button: string) => act(() => void fireEvent.click(within(within(section()).getByText(task).closest<HTMLElement>("[data-row-of]")!).getByRole("button", { name: button })));

beforeEach(() => {
  // (the sections with nothing to say are in review-empty.test.tsx)
  showEmptySections(true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 31, 9));
});
afterEach(() => void vi.useRealTimers());

describe("Review: going stale (DESIGN §3.14)", () => {
  it("lists what nobody touched, with a line at the top", () => {
    render(<View />);
    expect(screen.getByTestId("stale-line").textContent).toBe("2 tasks going stale: untouched for 15 days or more");
    expect(section().textContent).toContain("untouched for 26 days");
  });

  it("Archive drops it first; a part is dropped; Keep and Done take it off", () => {
    render(<View />);
    press("Sell the bike", "Archive");
    expect(now().plan.work[0]).toMatchObject({ status: "dropped", archived: TODAY });
    expect([...archivedIds(now().plan, now().log, TODAY)]).toEqual(["bike"]);
    press("Buy boxes", "Keep");
    expect(now().plan.work[2].kept).toBe(TODAY);
    expect(section().textContent).toContain("Nothing: every open task was edited");
    expect(screen.queryByTestId("stale-line")).toBeNull();
  });

  it("a part has Drop instead, and Done finishes it", () => {
    render(<View />);
    press("Sell the bike", "Done");
    expect(viewLog(now().log).done.has("bike")).toBe(true);
    press("Buy boxes", "Drop");
    expect(now().plan.work[2].status).toBe("dropped");
    expect(now().plan.work[2].archived).toBeUndefined();
  });
});
