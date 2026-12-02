import { describe, expect, it } from "vitest";
import { applyCapture, parseCapture } from "./capture";
import { emptyPlan } from "./examples";
import { eventsToText, parseEventsText } from "./events-text";
import { generatedWork } from "./generate";
import { applyImport, classify, guessMapping, parseCsv } from "./notion-import";
import { nameWithoutProjects, projectOf, splitByProjects } from "./projects";
import { PlanInputSchema, type PlanInput } from "./schema";

const D = "2026-12-01"; // Tuesday
let n = 0;
const id = () => `p${++n}`;
const PAL = ["#60a5fa", "#f472b6", "#34d399"];

function plan(): PlanInput {
  const p = emptyPlan(D);
  p.work = [
    { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "fc", name: "Write flashcards Tue 1 Dec (SO, IRM)", color: "#ffffff", deadline: "2026-12-02", demand: { kind: "fixed", hours: 1.5 } },
  ];
  return p;
}

describe("projects", () => {
  it("split a task into one per project, keeping the original id on the first", () => {
    const p = plan();
    const made = splitByProjects(p, "fc", ["SO", "IRM"], id, PAL);
    expect(made.map((w) => [w.name, projectOf(p.work, w.id)?.name, w.deadline])).toEqual([
      ["Write flashcards Tue 1 Dec", "SO", "2026-12-02"],
      ["Write flashcards Tue 1 Dec", "IRM", "2026-12-02"],
    ]);
    expect(made[0].id).toBe("fc");
    expect(made[0].color).toBe("#111111");
    // IRM didn't exist: it's a new top-level project
    expect(p.work.find((w) => w.name === "IRM")).toMatchObject({ demand: { kind: "fixed", hours: 0 } });
    expect(PlanInputSchema.safeParse(p).success).toBe(true);
  });

  it("strip the project list from a name only when it matches", () => {
    expect(nameWithoutProjects("Flashcards (SO, IRM)", ["SO", "IRM"])).toBe("Flashcards");
    expect(nameWithoutProjects("Flashcards [so/irm]", ["SO", "IRM"])).toBe("Flashcards");
    expect(nameWithoutProjects("Flashcards (chapter 3)", ["SO"])).toBe("Flashcards (chapter 3)");
  });

  it("quick capture with several #projects makes one task in each", () => {
    const p = plan();
    const c = parseCapture("Write flashcards 45m tomorrow #SO #IRM", D)!;
    expect(c.projects).toEqual(["SO", "IRM"]);
    applyCapture(p, c, id, "#ffffff", PAL);
    const made = p.work.filter((w) => w.name === "Write flashcards");
    expect(made.map((w) => projectOf(p.work, w.id)?.name)).toEqual(["SO", "IRM"]);
    expect(made.every((w) => w.demand.kind === "fixed" && w.demand.hours === 0.75 && w.deadline === "2026-12-02")).toBe(true);
  });

  it("generated work can go one task per project, named by its day", () => {
    const p = plan();
    p.events = [{ id: "ev", title: "Lab", category: "class", start: "09:00", end: "11:00", weekdays: [1], generates: [{ name: "write flashcards", hours: 0.75, from: 0, to: 1, projects: ["SO", "IRM"] }] }];
    p.horizon.end = "2026-12-03";
    const w = generatedWork(p);
    const tasks = w.filter((x) => x.id.startsWith("ev@"));
    expect(tasks.map((t) => [t.name, t.parent])).toEqual([
      ["Write flashcards ↻ Tue Dec 1", "so"],
      ["Write flashcards ↻ Tue Dec 1", "proj:IRM"],
    ]);
    // a project the plan doesn't have yet becomes a group
    expect(w.find((x) => x.id === "proj:IRM")).toMatchObject({ name: "IRM" });
    // and in event text
    const t = "Tue 09:00-11:00 class: Lab, makes write flashcards 45m within 1 day after #SO #IRM";
    const r = parseEventsText(t, [], id);
    expect(r.ok && r.value[0].generates?.[0].projects).toEqual(["SO", "IRM"]);
    expect(r.ok && eventsToText(r.value, p.horizon)).toBe(t);
  });

  it("a Notion row with several areas becomes one task per area", () => {
    const rows = parseCsv('Name,Area,Estimate\n"Flashcards (SO, IRM)","SO, IRM",1h\n');
    const p = emptyPlan(D);
    applyImport(p, classify(rows.slice(1), guessMapping(rows[0])), id, PAL);
    expect(p.work.filter((w) => w.parent).map((w) => [w.name, projectOf(p.work, w.id)?.name])).toEqual([
      ["Flashcards", "SO"],
      ["Flashcards", "IRM"],
    ]);
  });
});

describe("task labels (TODO 26)", () => {
  it("messages name the project, so per-project tasks with the same name are told apart", async () => {
    const { schedule } = await import("./schedule");
    const { createNodeSolver } = await import("./solver-node");
    const p = emptyPlan(D);
    p.horizon.end = "2026-12-03";
    p.capacity.weekday = [1, 1, 1, 1, 1, 1, 1];
    p.work = [
      { id: "irm", name: "IRM", color: "#111111", demand: { kind: "fixed", hours: 0 } },
      { id: "ips", name: "IPS", color: "#222222", demand: { kind: "fixed", hours: 0 } },
      { id: "a", parent: "irm", name: "Prep Thu 3 Dec", color: "#111111", demand: { kind: "fixed", hours: 3 } },
      { id: "b", parent: "ips", name: "Prep Thu 3 Dec", color: "#222222", demand: { kind: "fixed", hours: 3 } },
    ];
    const s = await schedule(p, createNodeSolver());
    expect(s.buckets.map((b) => b.label)).toEqual(["IRM · Prep Thu 3 Dec", "IPS · Prep Thu 3 Dec"]);
    const msgs = s.issues.map((i) => i.message).join("\n");
    expect(msgs).toContain("IRM · Prep Thu 3 Dec");
    expect(msgs).toContain("IPS · Prep Thu 3 Dec");
    expect(s.explanation.some((l) => l.startsWith("IRM · Prep Thu 3 Dec:"))).toBe(true);
  });
});

describe("projects in the outline (TODO 25)", () => {
  it("tell projects from loose tasks, and move tasks between them", async () => {
    const { isProject, moveToProject } = await import("./projects");
    const p = emptyPlan(D);
    p.work = [
      { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
      { id: "a", parent: "so", name: "Prep", color: "#111111", demand: { kind: "fixed", hours: 1 } },
      { id: "new", name: "Empty project", color: "#222222", demand: { kind: "fixed", hours: 0 } },
      { id: "loose", name: "Call the bank", color: "#333333", demand: { kind: "fixed", hours: 0.5 } },
    ];
    expect(p.work.map((w) => isProject(p.work, w))).toEqual([true, false, true, false]);
    moveToProject(p, "loose", "new");
    expect(p.work.find((w) => w.id === "loose")!.parent).toBe("new");
    expect(p.work.findIndex((w) => w.id === "loose")).toBeGreaterThan(p.work.findIndex((w) => w.id === "new"));
    moveToProject(p, "a", null);
    expect(p.work.find((w) => w.id === "a")!.parent).toBeUndefined();
  });
});

describe("splitting a task with history (TODO 28)", () => {
  it("hands logged hours, pins and accepted blocks out in order, up to each copy's length", async () => {
    const { planSplit } = await import("./projects");
    const { mergeLogs, viewLog } = await import("./log");
    const p = emptyPlan(D);
    p.work = [{ id: "fc", name: "Flashcards (SO, IRM)", color: "#ffffff", demand: { kind: "fixed", hours: 1.5 } }];
    p.locks = [{ workId: "fc", date: "2026-12-02", hours: 0.75, start: "10:00" }];
    const log = [
      { id: "c1", at: 1, kind: "checkin" as const, workId: "fc", date: D, hours: 0.5, block: "09:00" },
      { id: "c2", at: 2, kind: "checkin" as const, workId: "fc", date: D, hours: 0.5, block: "18:00" },
      { id: "a1", at: 3, kind: "accept" as const, from: D, alloc: [{ workId: "fc", date: "2026-12-02", hours: 0.75, start: "10:00" }] },
    ];
    let n = 0;
    const split = planSplit(p, log, "fc", ["SO", "IRM"], () => `n${++n}`, ["#123456"]);
    expect(split.lengths).toEqual([0.75, 0.75]);
    split.apply(p);
    const [so, irm] = split.ids;
    expect(p.work.filter((w) => w.parent).map((w) => [w.id, w.name, w.demand.kind === "fixed" && w.demand.hours])).toEqual([
      [so, "Flashcards", 0.75],
      [irm, "Flashcards", 0.75],
    ]);
    // 1h logged: 45m to SO (09:00 30m + the first 15m of 18:00), 15m to IRM (18:15)
    const v = viewLog(mergeLogs(log, split.logEntries));
    expect(v.actuals.filter((a) => a.workId === so).reduce((s, a) => s + a.hours, 0)).toBe(0.75);
    expect(v.actuals.filter((a) => a.workId === irm).reduce((s, a) => s + a.hours, 0)).toBe(0.25);
    expect([...v.checkins.values()].find((c) => c.workId === irm)?.block).toBe("18:15");
    // the pin continues after what was logged: SO is full, so it goes to IRM at the same time
    expect(p.locks).toEqual([{ workId: irm, date: "2026-12-02", hours: 0.75, start: "10:00" }]);
    // the accepted block is re-issued for the copies (from the room left after logging)
    expect(v.accepted?.alloc.map((a) => [a.workId, a.hours, a.start])).toEqual([[irm, 0.75, "10:00"]]);
    expect(split.summary).toEqual(["SO: 45m, 45m logged", "IRM: 45m, 15m logged, 45m pinned, 45m accepted"]);
  });
});

describe("events belong to a project (TODO 27)", () => {
  it("generate their tasks in that project, and say so in text", () => {
    const t = "Tue, Fri 09:00-11:00 class: SO #SO, makes prep 15m day before evening, makes write flashcards 45m within 2 days after";
    const r = parseEventsText(t, [], id);
    expect(r.ok && r.value[0]).toMatchObject({ title: "SO", category: "class", project: "SO" });
    expect(r.ok && eventsToText(r.value, { start: D, end: "2026-12-11" })).toBe(t);
    if (!r.ok) return;
    const p = plan();
    p.horizon.end = "2026-12-11";
    p.events = r.value;
    const tasks = generatedWork(p).filter((w) => w.id.includes("@"));
    expect(new Set(tasks.map((w) => w.parent))).toEqual(new Set(["so"]));
    expect(tasks.map((w) => w.name)).toContain("Write flashcards ↻ Tue Dec 1");
  });
});
