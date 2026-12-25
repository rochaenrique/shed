import { describe, expect, it } from "vitest";
import { archivedIds, archivedItems, archiveProblem, archiveWork, editLive, logWithoutArchived, onWholePlan, readArchiveAfter, restoreWork, withoutArchived } from "./archive";
import { addDays } from "./dates";
import { emptyPlan } from "./examples";
import { insights } from "./insights";
import { entry, type LogEntry } from "./log";
import { parsePlanText, planToText } from "./plan-text";
import { rangeReview } from "./review";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput, type Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { moveWork } from "./work";

const TODAY = "2026-12-22";
const ago = (n: number) => addDays(TODAY, -n);
const task = (id: string, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours: 1 }, ...more });
const group = (id: string, more: Partial<Work> = {}): Work => task(id, { demand: { kind: "fixed", hours: 0 }, ...more });
const done = (workId: string, date: string) => entry({ kind: "done", workId, date });
function plan(work: Work[], more: Partial<PlanInput> = {}): PlanInput {
  const p = emptyPlan("2026-11-02");
  p.horizon.end = "2027-01-10";
  return { ...p, work, ...more };
}
const gone = (p: PlanInput, log: LogEntry[]) => [...archivedIds(p, log, TODAY)].sort();

describe("what is archived", () => {
  it("a task finished 31 days ago is, one finished 29 days ago isn't, and the setting moves that line", () => {
    const work = [task("old"), task("new"), task("open")];
    const log = [done("old", ago(31)), done("new", ago(29))];
    expect(gone(plan(work), log)).toEqual(["old"]);
    expect(gone(plan(work, { archiveAfter: 28 }), log)).toEqual(["new", "old"]);
    expect(gone(plan(work, { archiveAfter: 60 }), log)).toEqual([]);
    expect(gone(plan(work, { archiveAfter: "never" }), log)).toEqual([]);
  });

  it("a finished part waits for its whole project, whose days count from the last part", () => {
    const work = [group("P"), group("G", { parent: "P" }), task("a", { parent: "G" }), task("b", { parent: "P" })];
    expect(gone(plan(work), [done("a", ago(90))])).toEqual([]);
    expect(gone(plan(work), [done("a", ago(90)), done("b", ago(10))])).toEqual([]);
    expect(gone(plan(work), [done("a", ago(90)), done("b", ago(40))])).toEqual(["G", "P", "a", "b"]);
    // the project itself marked done finishes what is in it
    expect(gone(plan(work), [done("P", ago(40))])).toEqual(["G", "P", "a", "b"]);
    // time of the group's own isn't finished by its parts
    expect(gone(plan([group("P", { demand: { kind: "fixed", hours: 2 } }), task("a", { parent: "P" })]), [done("a", ago(90))])).toEqual([]);
  });

  it("restored, its days count from then; by hand it goes at once, but only when finished", () => {
    const p = plan([task("old"), task("open"), group("P"), task("x", { parent: "P" })]);
    const log = [done("old", ago(100)), done("x", ago(1))];
    restoreWork(p, ["old"], ago(3));
    expect(gone(p, log)).toEqual([]);
    restoreWork(p, ["old"], ago(30));
    expect(gone(p, log)).toEqual(["old"]);
    expect(archiveProblem(p, log, "open")).toMatch(/isn't finished/);
    expect(archiveProblem(p, log, "x")).toMatch(/with “P”/);
    expect(archiveProblem(p, log, "P")).toBeNull();
    archiveWork(p, "P", TODAY);
    expect(gone(p, log)).toEqual(["P", "old", "x"]);
    expect(gone({ ...p, archiveAfter: "never" }, log)).toEqual(["P", "x"]);
    // reopened, it is work again
    expect(gone(p, [done("old", ago(100))])).toEqual(["old"]);
  });

  it("lists each top-level item with its parts and when it was finished", () => {
    const p = plan([group("P"), task("a", { parent: "P" }), task("b", { parent: "P" })]);
    expect(archivedItems(p, [done("a", ago(50)), done("b", ago(40))], TODAY)).toMatchObject([{ work: { id: "P" }, parts: 2, finished: ago(40) }]);
  });
});

describe("the plan without it", () => {
  const work = () => [task("first"), task("old"), task("mid", { after: ["old", "first"] }), task("last", { deadline: "2027-01-05", deadlineRef: { kind: "task", id: "old", days: 3 } })];
  const log = [done("old", ago(60))];
  const lock = { id: "l", workId: "old", date: ago(61), hours: 1 } as PlanInput["locks"][number];

  it("is the same object when nothing is archived", () => {
    const p = plan(work());
    expect(withoutArchived(p, archivedIds(p, [], TODAY))).toBe(p);
  });

  it("what waited for it can be planned, with no warning, on the same days as before it was archived", async () => {
    const solver = await createNodeSolver();
    const now = { date: TODAY, minute: 8 * 60 };
    const p = plan(work());
    const ids = archivedIds(p, log, TODAY);
    const live = withoutArchived(p, ids);
    expect(live.work.map((w) => w.id)).toEqual(["first", "mid", "last"]);
    const [a, b] = [await schedule(p, solver, log, { now }), await schedule(live, solver, logWithoutArchived(log, ids), { now })];
    const hours = (s: typeof a, id: string) => s.days.map((d, i) => [d.date, s.alloc[s.buckets.findIndex((x) => x.id === id)][i]]).filter(([d, h]) => (d as string) >= TODAY && (h as number) > 0);
    for (const id of ["first", "mid", "last"]) expect(hours(b, id)).toEqual(hours(a, id));
    expect(b.issues.map((i) => i.message)).toEqual([]);
  });

  it("an edit of what's shown keeps it, its place, its locks and the links to it", () => {
    const p = plan(work(), { locks: [lock] });
    const ids = archivedIds(p, log, TODAY);
    const run = (edit: (d: PlanInput) => PlanInput | void) => {
      const d = structuredClone(p);
      return editLive(ids, edit)(d) ?? d;
    };
    // nothing edited: exactly the same
    expect(run(() => {})).toEqual(p);
    // a rename, and a list written anew from text
    const renamed = run((d) => void (d.work = d.work.map((w) => ({ ...w, name: `${w.name}!` }))));
    expect(renamed.work.map((w) => w.name)).toEqual(["first!", "old", "mid!", "last!"]);
    expect(renamed.work[2].after).toEqual(["old", "first"]);
    expect(renamed.work[3].deadlineRef).toEqual({ kind: "task", id: "old", days: 3 });
    expect(renamed.locks).toEqual([lock]);
    // one press moves past what is on screen, not past the hidden one
    expect(withoutArchived(run((d) => void (d.work = moveWork(d.work, "mid", -1))), ids).work.map((w) => w.id)).toEqual(["mid", "first", "last"]);
    // a new deadline doesn't get the old link back
    expect(run((d) => void (d.work[2].deadline = "2027-01-08")).work[3].deadlineRef).toBeUndefined();
    // nor does a new time on the same day
    const timed = run((d) => void (d.work[2].deadlineTime = "18:00")).work[3];
    expect([timed.deadlineTime, timed.deadlineRef]).toEqual(["18:00", undefined]);
    // all deleted: only the archived is left
    expect(run((d) => void (d.work = [])).work.map((w) => w.id)).toEqual(["old"]);
    // Restore, or another plan loaded, is on the whole plan
    expect(run(onWholePlan((d) => restoreWork(d, ["old"], TODAY))).work[1].restored).toBe(TODAY);
  });

  it("restored, it has its hours and links as they were", () => {
    const p = plan(work(), { locks: [lock] });
    const d = structuredClone(p);
    editLive(archivedIds(p, log, TODAY), onWholePlan((x: PlanInput) => restoreWork(x, ["old"], TODAY)))(d);
    delete d.work[1].restored;
    expect(d).toEqual(p);
  });
});

it("Review's past weeks read the same before and after", async () => {
  const solver = await createNodeSolver();
  const p = plan([group("P"), task("a", { parent: "P" }), task("b", { deadline: "2027-01-05" })]);
  const at = Date.parse(`${ago(45)}T08:00:00Z`);
  const accept = entry({ kind: "accept", from: ago(45), to: ago(43), at, alloc: [{ workId: "a", date: ago(45), hours: 2 }] });
  const checks = [
    entry({ kind: "checkin", workId: "a", date: ago(45), hours: 1.5, block: "09:00", outcome: "done" }),
    // a day no accepted plan had
    entry({ kind: "checkin", workId: "a", date: ago(38), hours: 1, block: "09:00", outcome: "done" }),
    done("a", ago(38)),
  ];
  for (const log of [checks, [accept, ...checks]]) {
    const read = async (after: PlanInput["archiveAfter"]) => {
      const q = { ...p, archiveAfter: after };
      const ids = archivedIds(q, log, TODAY);
      expect(ids.size).toBe(after === "never" ? 0 : 2);
      const sched = await schedule(withoutArchived(q, ids), solver, logWithoutArchived(log, ids), { now: { date: TODAY, minute: 480 } });
      const range = { from: ago(50), to: ago(30) };
      const { where, kept } = insights(q, sched, log, range, { date: TODAY, minute: 480 });
      return { ...rangeReview(q, sched, log, range, TODAY), where, kept };
    };
    const [before, after] = [await read("never"), await read(30)];
    expect(before.areas[0]).toMatchObject({ id: "P", actual: 2.5 });
    expect(after).toEqual(before);
  }
});

it("the setting and the marks load back from the plan's text", () => {
  const p = plan([task("a", { archived: "2026-12-01" }), task("b", { restored: "2026-12-02" })], { archiveAfter: 45 });
  const r = parsePlanText(planToText(p), { base: p, palette: ["#888888"], newId: () => "n" });
  expect(r.ok && r.value.work.map((w) => [w.archived, w.restored])).toEqual([["2026-12-01", undefined], [undefined, "2026-12-02"]]);
  expect(r.ok && r.value.archiveAfter).toBe(45);
  expect(PlanInputSchema.safeParse({ ...p, archiveAfter: "never" }).success).toBe(true);
  expect(["30", "45 days", "never", "0", "x"].map(readArchiveAfter)).toEqual([30, 45, "never", null, null]);
});
