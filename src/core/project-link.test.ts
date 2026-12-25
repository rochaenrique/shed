import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { editResolved } from "./horizon";
import { labelOnly, relabel } from "./relabel";
import { buildModel } from "./model";
import { compile } from "./compile";
import { solveInput, schedule } from "./schedule";
import { createNodeSolver } from "./solver-node";
import { parsePlanText, planToText } from "./plan-text";
import { PlanInputSchema, type PlanInput } from "./schema";
import { countdownText, eventProject, examText, examOfTask, projectExam, projectLinks, pruneProjectLinks, reminderProject, setProjectLink } from "./project-link";

const START = "2026-12-07";
const TODAY = "2026-12-21";
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2027-02-28";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  p.work = [
    { id: "so", name: "Sistemas Operativos", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "so1", parent: "so", name: "Study unit 1", color: "#111111", start: START, deadline: "2027-01-10", demand: { kind: "fixed", hours: 6 } },
    { id: "irm", name: "IRM", color: "#222222", demand: { kind: "fixed", hours: 0 } },
  ] as PlanInput["work"];
  p.events = [
    { id: "ex", title: "SO final", category: "exam", start: "09:00", end: "11:00", date: "2027-01-14" },
    { id: "din", title: "Dinner", category: "meal", start: "20:00", end: "20:45", weekdays: [0, 1, 2, 3, 4, 5, 6] },
  ];
  p.markers = [
    { id: "m1", title: "IRM project due", date: "2027-01-20", kind: "deadline" },
    { id: "m2", title: "SO oral", date: "2027-01-12", kind: "exam", projectId: "so" },
  ];
  p.reminders = [{ id: "r1", on: "m1", offsets: [7, 1] }];
  patch(p);
  return PlanInputSchema.parse(p);
}
const copy = (p: PlanInput, f: (d: PlanInput) => void) => {
  const d = structuredClone(p);
  f(d);
  return d;
};
const lpOf = (p: PlanInput) => buildModel(compile(solveInput(p, []))).lp;

describe("project links", () => {
  it("old plans without the field load, and nothing is linked", () => {
    const p = plan();
    expect(p.events.every((e) => e.projectId === undefined)).toBe(true);
    expect(projectLinks(p, "irm", TODAY)).toEqual({ events: [], markers: [], reminders: [] });
  });

  it("links an event, a marker and a reminder, and a project lists them soonest first", () => {
    const p = copy(plan(), (d) => {
      expect(setProjectLink(d, { kind: "event", id: "ex" }, "so")).toBe(true);
      expect(setProjectLink(d, { kind: "marker", id: "m1" }, "irm")).toBe(true);
      expect(setProjectLink(d, { kind: "reminder", id: "r1" }, "so")).toBe(true);
      expect(setProjectLink(d, { kind: "event", id: "nope" }, "so")).toBe(false);
      expect(setProjectLink(d, { kind: "event", id: "ex" }, "gone")).toBe(false);
    });
    const l = projectLinks(p, "so", TODAY);
    expect(l.events.map((x) => [x.event.id, x.date])).toEqual([["ex", "2027-01-14"]]);
    expect(l.markers.map((m) => m.id)).toEqual(["m2"]);
    expect(l.reminders.map((r) => r.reminder.id)).toEqual(["r1"]);
    expect(projectLinks(p, "irm", TODAY).markers.map((m) => m.id)).toEqual(["m1"]);
    // a reminder with no link of its own takes its target's project
    expect(reminderProject(p, { on: "m1" })?.id).toBe("irm");
    expect(eventProject(p, p.events[0])?.id).toBe("so");
    // unlinking
    const q = copy(p, (d) => void setProjectLink(d, { kind: "event", id: "ex" }, null));
    expect(q.events[0].projectId).toBeUndefined();
  });

  it("finds the next exam and says how far it is", () => {
    const p = copy(plan(), (d) => void setProjectLink(d, { kind: "event", id: "ex" }, "so"));
    const e = projectExam(p, "so", TODAY)!;
    // the oral on Jan 12 comes before the final on Jan 14
    expect(e).toMatchObject({ kind: "marker", title: "SO oral", date: "2027-01-12" });
    expect(examText(e, TODAY)).toBe("SO oral · Jan 12 · 22 days");
    expect(examOfTask(p, "so1", TODAY)?.id).toBe("m2");
    expect(projectExam(p, "irm", TODAY)).toBeNull();
    expect(countdownText("2026-12-22", TODAY)).toBe("tomorrow");
    expect(countdownText(TODAY, TODAY)).toBe("today");
    // an exam in the past is not the next one
    expect(projectExam(p, "so", "2027-01-13")).toMatchObject({ id: "ex" });
    expect(projectExam(p, "so", "2027-01-15")).toBeNull();
  });

  it("a deleted project leaves no dangling id, a project moved inside another is still found", () => {
    const linked = copy(plan(), (d) => {
      setProjectLink(d, { kind: "event", id: "ex" }, "so");
      setProjectLink(d, { kind: "reminder", id: "r1" }, "so");
    });
    const gone = copy(linked, (d) => void (d.work = d.work.filter((w) => w.id !== "so" && w.parent !== "so")));
    const pruned = pruneProjectLinks(gone);
    expect([...pruned.events, ...pruned.markers, ...pruned.reminders].some((x) => x.projectId)).toBe(false);
    // nothing dangling: the same object back
    expect(pruneProjectLinks(linked)).toBe(linked);
    // through an edit (the one place every change goes through)
    const viaEdit = editResolved(linked, TODAY, (d) => void (d.work = d.work.filter((w) => w.id !== "so" && w.parent !== "so")));
    expect(viaEdit.events.find((e) => e.id === "ex")?.projectId).toBeUndefined();
    expect(viaEdit.markers.find((m) => m.id === "m2")?.projectId).toBeUndefined();
    // IRM moved under SO: its links count for SO's group, not dropped
    const moved = copy(linked, (d) => {
      setProjectLink(d, { kind: "marker", id: "m1" }, "irm");
      d.work.find((w) => w.id === "irm")!.parent = "so";
    });
    expect(pruneProjectLinks(moved)).toBe(moved);
    expect(projectLinks(moved, "so", TODAY).markers.map((m) => m.id).sort()).toEqual(["m1", "m2"]);
  });
});

describe("a link plans nothing again", () => {
  it("is not in the model, and labelOnly sees an edit that sets or clears it as nothing to re-plan", () => {
    const a = plan();
    const b = copy(a, (d) => {
      setProjectLink(d, { kind: "event", id: "ex" }, "so");
      setProjectLink(d, { kind: "marker", id: "m1" }, "irm");
      setProjectLink(d, { kind: "reminder", id: "r1" }, "irm");
    });
    expect(lpOf(b)).toBe(lpOf(a));
    expect(labelOnly(a, b)).toEqual([]);
    expect(labelOnly(b, a)).toEqual([]);
    expect(labelOnly(a, a)).toBeNull();
    // with a rename in the same edit the rename is still found
    const c = copy(b, (d) => void (d.events[1].title = "Supper"));
    expect(labelOnly(a, c)).toEqual([{ kind: "event", id: "din", from: "Dinner", to: "Supper" }]);
    // a real change next to a link is not hidden by it
    const e = copy(b, (d) => void (d.markers[0].date = "2027-01-21"));
    expect(labelOnly(a, e)).toBeNull();
  });

  it("the plan on screen stays as it is", async () => {
    const a = plan();
    const s = await schedule(a, createNodeSolver());
    const b = copy(a, (d) => void setProjectLink(d, { kind: "event", id: "ex" }, "so"));
    const r = labelOnly(a, b);
    expect(r && relabel(s, r)).toBe(s);
  });
});

describe("plan text", () => {
  const PALETTE = ["#60a5fa"];
  let n = 0;
  const newId = () => `n${++n}`;

  it("writes and reads #Project on a one-off event, a marker and a reminder, keeping ids", () => {
    const p = copy(plan(), (d) => {
      setProjectLink(d, { kind: "event", id: "ex" }, "so");
      setProjectLink(d, { kind: "reminder", id: "r1" }, "irm");
    });
    const text = planToText(p);
    expect(text).toContain("SO final #SistemasOperativos");
    expect(text).toContain("exam: SO oral #SistemasOperativos");
    expect(text).toMatch(/IRM project due: 1w, 1d #IRM/);
    const back = parsePlanText(text, { base: p, palette: PALETTE, newId });
    expect(back.ok, !back.ok ? back.errors.join("; ") : "").toBe(true);
    if (!back.ok) return;
    expect(back.value.events.find((e) => e.id === "ex")).toMatchObject({ projectId: "so" });
    expect(back.value.events.find((e) => e.id === "ex")?.project).toBeUndefined();
    expect(back.value.markers.find((m) => m.id === "m2")).toMatchObject({ projectId: "so", title: "SO oral" });
    expect(back.value.reminders[0]).toMatchObject({ id: "r1", projectId: "irm" });
    expect(planToText(back.value)).toBe(text);
    // taking the tag off the line clears the link
    const bare = text.replaceAll(" #SistemasOperativos", "");
    const cleared = parsePlanText(bare, { base: p, palette: PALETTE, newId });
    expect(cleared.ok && cleared.value.events.find((e) => e.id === "ex")?.projectId).toBeUndefined();
    expect(cleared.ok && cleared.value.markers.find((m) => m.id === "m2")?.projectId).toBeUndefined();
    // ICS and the rest are untouched: the text without links is the text before
    expect(planToText(plan())).not.toContain("SO final #");
  });

  it("a plan pasted into another keeps its links: the tag names a project only the text has, or one with another id", () => {
    const text = ["# plan", "dates: 2027-01-04 to 2027-02-28", "# events", "2027-01-21 10:00-12:00 exam: Orals #SO", "# markers", "2027-01-20 deadline: Essay due #SO", "# work", "SO", "  id: so-2", "  Prep", "    time: 2h", ""].join("\n");
    let n = 0;
    const read = (base?: Parameters<typeof parsePlanText>[1]["base"]) => {
      const r = parsePlanText(text, { base, palette: ["#60a5fa"], newId: () => `n${++n}` });
      if (!r.ok) throw new Error(r.errors.join("; "));
      return r.value;
    };
    const first = read();
    for (const p of [first, read({ ...first, work: first.work.map((w) => ({ ...w, id: `old-${w.id}`, ...(w.parent && { parent: `old-${w.parent}` }) })) })]) {
      expect(p.events[0]).toMatchObject({ title: "Orals", projectId: "so-2" });
      expect(p.events[0].project).toBeUndefined();
      expect(p.series).toEqual([]);
      expect(p.markers[0]).toMatchObject({ title: "Essay due", projectId: "so-2" });
      expect(planToText(p)).toContain("exam: Orals #SO");
    }
  });

  it("a tag that names no project stays part of the title; a repeating event keeps its link out of the text", () => {
    const p = copy(plan(), (d) => {
      d.markers.push({ id: "m3", title: "Quiz #3", date: "2027-01-05", kind: "other" });
      setProjectLink(d, { kind: "event", id: "din" }, "irm");
    });
    const text = planToText(p);
    expect(text).toContain("Quiz #3");
    const back = parsePlanText(text, { base: p, palette: PALETTE, newId });
    expect(back.ok && back.value.markers.find((m) => m.id === "m3")).toMatchObject({ title: "Quiz #3" });
    // the weekly dinner has no tag in the text, and the link survives the round trip
    expect(back.ok && back.value.events.find((e) => e.id === "din")?.projectId).toBe("irm");
    expect(text).not.toContain("Dinner #");
  });
});
