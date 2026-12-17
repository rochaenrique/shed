import { describe, expect, it } from "vitest";
import * as H from "./history";
import { emptyPlan } from "./examples";
import { entry, removeEntries, viewLog, type LogEntry } from "./log";
import { invertLog, logState, moveRefs, record, ShownPlans, type NotMine, type Steps } from "./undo";

const TODAY = "2026-12-14";
const notMine = (): NotMine => ({ trees: new WeakSet(), ids: new Set() });
const none: Steps = { undo: [], redo: [], open: false };
const checkin = (outcome: "done" | "skipped" | "partial", hours: number) =>
  entry({ kind: "checkin", workId: "w", date: TODAY, hours, block: "09:00", outcome } as Parameters<typeof entry>[0]);

describe("one undo for the log: Done, Skipped, Partly", () => {
  it("undoing a check-in takes it away; redoing brings it back", () => {
    const done = checkin("done", 2);
    const log1: LogEntry[] = [done];
    const inv = invertLog(log1, [done]);
    const log2 = [...log1, ...inv];
    expect(viewLog(log2).checkins.size).toBe(0);
    const again = invertLog(log2, inv);
    const log3 = [...log2, ...again];
    expect([...viewLog(log3).checkins.values()].map((c) => c.outcome)).toEqual(["done"]);
  });

  it("undoing an Undo of Done (a removal) puts the same check-in back, at its time", () => {
    const done = checkin("done", 2);
    const rm = removeEntries([done], () => true);
    const log = [done, ...rm];
    const back = invertLog(log, rm);
    expect(back).toMatchObject([{ kind: "checkin", outcome: "done", at: done.at }]);
    expect(back[0].id).not.toBe(done.id);
  });

  it("Skipped then Partly on another block: two steps, undone last first", () => {
    const t = H.createTree(emptyPlan(TODAY));
    const a = checkin("skipped", 0);
    let st = record(none, { tree: t, log: [] }, { tree: t, log: [a] }, notMine(), null)!;
    st = { ...st, open: false };
    const b = checkin("partial", 1);
    st = record(st, { tree: t, log: [a] }, { tree: t, log: [a, b] }, notMine(), null)!;
    expect(st.undo.map((s) => s.log.map((e) => (e as { outcome?: string }).outcome))).toEqual([["skipped"], ["partial"]]);
  });
});

describe("one undo for the tree: edits and branches", () => {
  it("an edit and a check-in made by one click are one step", () => {
    const t0 = H.createTree(emptyPlan(TODAY));
    const t1 = H.commit(t0, { ...emptyPlan(TODAY), name: "X" });
    const e = checkin("done", 1);
    const st = record(none, { tree: t0, log: [] }, { tree: t1, log: [e] }, notMine(), null)!;
    expect(st.undo).toHaveLength(1);
    expect(st.undo[0].tree?.before.head).toBe(t0.head);
    expect(st.undo[0].log).toEqual([e]);
  });

  it("a branch deleted comes back on undo, and goes again on redo; the head is left alone", () => {
    const t0 = H.createBranch(H.createTree(emptyPlan(TODAY)), "exams");
    const t1 = H.checkout(t0, H.MAIN);
    const t2 = H.deleteBranch(t1, "exams");
    const st = record(none, { tree: t1, log: [] }, { tree: t2, log: [] }, notMine(), null)!;
    const { before, after } = st.undo[0].tree!;
    const back = moveRefs(t2, after, before);
    expect(back.branches.exams).toBe(t1.branches.exams);
    expect(back.head).toBe(t2.head);
    expect(moveRefs(back, before, after).branches.exams).toBeUndefined();
  });

  it("an edit undone keeps its version in the history (redo goes to it)", () => {
    const t0 = H.createTree(emptyPlan(TODAY));
    const t1 = H.commit(t0, { ...emptyPlan(TODAY), name: "X" });
    const st = record(none, { tree: t0, log: [] }, { tree: t1, log: [] }, notMine(), null)!;
    const { before, after } = st.undo[0].tree!;
    const back = moveRefs(t1, after, before);
    expect(back.head).toBe(t0.head);
    expect(back.nodes[t1.head]).toBeDefined();
    expect(H.redo(back).head).toBe(t1.head);
  });

  it("what wasn't the user (sync, the clock) is no step", () => {
    const t0 = H.createTree(emptyPlan(TODAY));
    const auto = checkin("done", 1);
    const n = notMine();
    n.ids.add(auto.id);
    expect(record(none, { tree: t0, log: [] }, { tree: t0, log: [auto] }, n, null)).toBeNull();
  });
});

describe("Done, its Undo, then Undo twice", () => {
  it("each step finds the entry it made, through the copies undo made", () => {
    const copies = new Map<string, string>();
    const done = checkin("done", 2);
    let log: LogEntry[] = [done];
    // undo Done, redo it: a copy
    const u1 = invertLog(log, [done], copies);
    log = [...log, ...u1];
    const r1 = invertLog(log, u1, copies);
    log = [...log, ...r1];
    // the panel's Undo "done" (a removal of the copy), then Ctrl+Z: another copy
    const panel = removeEntries(log, (e) => e.kind === "checkin");
    log = [...log, ...panel];
    const u2 = invertLog(log, panel, copies);
    log = [...log, ...u2];
    expect(viewLog(log).checkins.size).toBe(1);
    // Ctrl+Z again: the Done redone goes, though its entry is a copy now
    log = [...log, ...invertLog(log, r1, copies)];
    expect(viewLog(log).checkins.size).toBe(0);
  });
});

describe("the plan shown for each state, for Undo and Redo", () => {
  it("an undone check-in reads as the log before it", () => {
    const before: LogEntry[] = [entry({ kind: "done", workId: "a", date: "2026-12-07" })];
    const checked = [...before, entry({ kind: "checkin", workId: "b", date: "2026-12-07", hours: 1, block: "09:00", outcome: "done" })];
    const undone = [...checked, ...invertLog(checked, [checked[1]])];
    expect(logState(undone)).toBe(logState(before));
    expect(logState(checked)).not.toBe(logState(before));
  });

  it("brings back the plan shown for a version and its log; another log or version has none", () => {
    const shown = new ShownPlans<object, string>();
    const v1 = {};
    const v2 = {};
    const log: LogEntry[] = [entry({ kind: "done", workId: "a", date: "2026-12-07" })];
    shown.remember(v1, log, "plan 1");
    shown.remember(v2, log, "plan 2");
    expect(shown.recall(v1, [...log])).toBe("plan 1");
    expect(shown.recall(v2, log)).toBe("plan 2");
    expect(shown.recall(v1, [])).toBeUndefined();
    expect(shown.recall({}, log)).toBeUndefined();
  });

  it("keeps only the newest states", () => {
    const shown = new ShownPlans<object, number>(2);
    const vs = [{}, {}, {}];
    vs.forEach((v, i) => shown.remember(v, [], i));
    expect(shown.recall(vs[0], [])).toBeUndefined();
    expect(shown.recall(vs[2], [])).toBe(2);
  });
});
