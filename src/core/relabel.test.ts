import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { buildModel } from "./model";
import { compile } from "./compile";
import { labelOnly, relabel } from "./relabel";
import { requestKey } from "./replan";
import { schedule, solveInput, type Schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const START = "2026-12-07";
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  p.events = [{ id: "gym", title: "Gym session", category: "sport", start: "18:00", end: "19:00", weekdays: [0, 2] }];
  p.work = [
    { id: "proj", name: "Thesis", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "w1", parent: "proj", name: "Draft intro", color: "#222222", start: START, deadline: "2026-12-18", demand: { kind: "fixed", hours: 6 } },
  ] as PlanInput["work"];
  patch(p);
  return PlanInputSchema.parse(p);
}
const renamed = (p: PlanInput, f: (d: PlanInput) => void) => {
  const d = structuredClone(p);
  f(d);
  return d;
};
const lpOf = (p: PlanInput) => buildModel(compile(solveInput(p, []))).lp;
const plan0 = (p: PlanInput) => schedule(p, createNodeSolver());
// the same plan without its timing
const bare = (s: Schedule) => ({ ...s, solveMs: 0 });

describe("label-only edits", () => {
  it("an event's or a task's name leaves the model as it was; a time or a length does not", () => {
    const a = plan();
    expect(lpOf(renamed(a, (d) => void (d.events[0].title = "Swim")))).toBe(lpOf(a));
    expect(lpOf(renamed(a, (d) => void (d.work[1].name = "Write intro")))).toBe(lpOf(a));
    expect(lpOf(renamed(a, (d) => void (d.events[0].start = "17:00")))).not.toBe(lpOf(a));
    expect(lpOf(renamed(a, (d) => void (d.work[1].demand = { kind: "fixed", hours: 7 })))).not.toBe(lpOf(a));
  });

  it("recognises a rename, and nothing else", () => {
    const a = plan();
    expect(labelOnly(a, renamed(a, (d) => void (d.events[0].title = "Swim")))).toEqual([{ kind: "event", id: "gym", from: "Gym session", to: "Swim" }]);
    expect(labelOnly(a, renamed(a, (d) => void (d.work[1].name = "Write intro")))).toEqual([{ kind: "task", id: "w1", from: "Draft intro", to: "Write intro" }]);
    // a time or length with it, or alone
    expect(labelOnly(a, renamed(a, (d) => void ((d.events[0].title = "Swim"), (d.events[0].end = "19:30"))))).toBeNull();
    expect(labelOnly(a, renamed(a, (d) => void (d.events[0].start = "17:00")))).toBeNull();
    expect(labelOnly(a, renamed(a, (d) => void (d.work[1].demand = { kind: "fixed", hours: 7 })))).toBeNull();
    expect(labelOnly(a, renamed(a, (d) => void (d.horizon.end = "2026-12-21")))).toBeNull();
    expect(labelOnly(a, a)).toBeNull();
  });

  it("a name that can matter is not label-only", () => {
    const a = plan((p) => {
      p.events.push({ id: "shower", title: "Shower", category: "", start: "19:00", end: "19:15", weekdays: [0, 2], follows: { match: "gym" } });
    });
    // a routine follows events whose title has "gym"
    expect(labelOnly(a, renamed(a, (d) => void (d.events[0].title = "Swim")))).toBeNull();
    expect(labelOnly(a, renamed(a, (d) => void (d.events[1].title = "Wash")))).toEqual([{ kind: "event", id: "shower", from: "Shower", to: "Wash" }]);
    // a project is found by name, a generating event names its work, a repeating task its copies
    const b = plan();
    expect(labelOnly(b, renamed(b, (d) => void (d.work[0].name = "Dissertation")))).toBeNull();
    const c = plan((p) => void (p.events[0].generates = [{ name: "Review", hours: 1, from: 0, to: 2 }]));
    expect(labelOnly(c, renamed(c, (d) => void (d.events[0].title = "Swim")))).toBeNull();
    const d = plan((p) => void (p.work[1].repeat = { every: 7 } as never));
    expect(labelOnly(d, renamed(d, (x) => void (x.work[1].name = "Write")))).toBeNull();
    // empty
    expect(labelOnly(b, renamed(b, (x) => void (x.events[0].title = "")))).toBeNull();
  });

  it("a rename leaves the plan's request key different but its output equal to a fresh plan with the new names", async () => {
    const a = plan();
    const s = await plan0(a);
    const ev = renamed(a, (d) => void (d.events[0].title = "Swim"));
    expect(requestKey({ inputs: ev, log: [] })).not.toBe(requestKey({ inputs: a, log: [] }));
    const patched = relabel(s, labelOnly(a, ev)!);
    expect(patched).not.toBeNull();
    expect(patched!.days.flatMap((d) => d.events.map((o) => o.title))).toContain("Swim");
    expect(patched!.days.flatMap((d) => d.events.map((o) => o.title))).not.toContain("Gym session");
    expect(bare(patched!)).toEqual(bare(await plan0(ev)));

    const tk = renamed(a, (d) => void (d.work[1].name = "Write intro"));
    const pt = relabel(s, labelOnly(a, tk)!);
    expect(pt!.buckets.find((b) => b.id === "w1")).toMatchObject({ name: "Write intro", label: "Thesis · Write intro" });
    expect(bare(pt!)).toEqual(bare(await plan0(tk)));
  });

  it("keeps a plan's other parts as they were, and gives up when the old name shows in its text", async () => {
    const a = plan();
    const s = await plan0(a);
    const p = relabel(s, labelOnly(a, renamed(a, (d) => void (d.events[0].title = "Swim")))!)!;
    expect(p.buckets).toBe(s.buckets);
    expect(p.alloc).toBe(s.alloc);
    // the task's name is in a warning (an overcommitted plan): the words are the plan's own
    const tight = plan((q) => void (q.work[1].demand = { kind: "fixed", hours: 200 }));
    const st = await plan0(tight);
    expect(st.issues.some((i) => i.message.includes("Draft intro"))).toBe(true);
    expect(relabel(st, labelOnly(tight, renamed(tight, (d) => void (d.work[1].name = "Write intro")))!)).toBeNull();
  });
  it("showing an event as a marker is display only: no plan, the schedule stays", async () => {
    const base = plan();
    const marked = renamed(base, (d) => void (d.events[0].marker = true));
    const renames = labelOnly(base, marked);
    expect(renames).toEqual([]);
    const st = await plan0(base);
    expect(relabel(st, renames!)).toBe(st);
    // a marker together with a time change is a real change
    expect(labelOnly(base, renamed(base, (d) => ((d.events[0].marker = true), (d.events[0].end = "19:30"))))).toBeNull();
  });
});
