import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import type { Mutator } from "@/logic/session";
import { paceSpeeds } from "@/logic/switches";
import { PacePart } from "./pace";

const D = "2026-12-07";
const now: { plan: PlanInput } = { plan: null! };
function App({ log }: { log: LogEntry[] }) {
  const [p, setP] = useState<PlanInput>({ ...emptyPlan(D), work: [{ id: "r", name: "Read", color: "#888888", demand: { kind: "fixed", hours: 2 }, steps: { items: [{ id: "s", name: "Slides", max: 100 }] } }] });
  useEffect(() => void (now.plan = p), [p]);
  const update = (fn: Mutator) =>
    setP((x) => {
      const d = structuredClone(x);
      return fn(d) ?? d;
    });
  return <PacePart inputs={p} log={log} update={update} id="r" color="#38bdf8" wrap={(x) => <section aria-label="Pace">{x}</section>} />;
}
const mark = (value: number, date: string) => entry({ kind: "step", workId: "r", step: "s", value, date, at: Date.parse(date) });
const time = (hours: number, date: string) => entry({ kind: "checkin", workId: "r", hours, date, block: "day", outcome: "done" });
const log = [time(0.5, D), mark(18, D), time(1, "2026-12-08"), mark(40, "2026-12-08")];

describe("the pace in a task's panel", () => {
  it("is just there, with its graphs; the small button gives the task the time, and nothing is asked", () => {
    render(<App log={log} />);
    const box = within(screen.getByRole("region", { name: "Pace" }));
    expect(screen.getByTestId("pace").textContent).toContain("Behind: at your pace it needs 1h45 more than planned.");
    expect(box.getByRole("img", { name: /^Done, by the time worked\. .*3h45 at this pace, 2h planned\.$/ })).toBeTruthy();
    expect(box.getByRole("img", { name: /^Slides an hour\. .*The time left needs 120\.$/ })).toBeTruthy();
    expect(box.getAllByRole("button")).toHaveLength(1);
    // each graph folds, and stays so
    act(() => paceSpeeds.set(false));
    expect(box.queryByRole("img", { name: /^Slides an hour/ })).toBeNull();
    expect(box.getByRole("img", { name: /^Done, by/ })).toBeTruthy();
    act(() => void fireEvent.click(box.getByRole("button", { name: "Add 1h45" })));
    expect(now.plan.work[0].demand).toMatchObject({ kind: "fixed", hours: 3.75 });
    expect(screen.getByTestId("pace").textContent).toContain("On pace");
    expect(box.queryByRole("button")).toBeNull();
  });
  it("a project has the list of its tasks, with no graph", () => {
    const work = [{ id: "p", name: "Exam", color: "#888888", demand: { kind: "fixed" as const, hours: 0 } }, { ...now.plan.work[0], parent: "p", demand: { kind: "fixed" as const, hours: 2 } }];
    render(<PacePart inputs={{ ...now.plan, work }} log={log} update={() => {}} id="p" color="#38bdf8" wrap={(x) => x} />);
    expect(screen.getByRole("list", { name: "Pace of its tasks" }).textContent).toBe("Read+1h45");
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("button", { name: "Add 1h45 to Read" })).toBeTruthy();
  });
  it("takes no room while there's too little to say", () => {
    render(<App log={log.slice(0, 2)} />);
    expect(screen.queryByRole("region", { name: "Pace" })).toBeNull();
  });
});
