"use client";

import { confirmDelete } from "./confirm";
import { formatShort, todayISO } from "@/core/dates";
import { toClock } from "@/core/events";
import { fixBlock, unfixBlock } from "@/core/fixed";
import { checkinKey, entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { summedOccurrence, type Schedule } from "@/core/schedule";
import { readRange, writeRange } from "@/core/time-range";
import { partsOf, shareMinutes } from "@/core/today";
import { hasChildren, removeWork } from "@/core/work";
import { useAsk } from "./ask";
import type { Mutator, RecordLog } from "./use-planner";

/** A planned block of a task: the same Selection whichever view it was picked in (13 Dec 2026). */
/** `parts`: the planned blocks, when the one picked stands for several back-to-back ones (today.ts mergeSessions). */
export type Block = { date: string; start: number; end: number; parts?: { start: number; end: number }[] };
export type BlockAction = { label: string; title?: string; keys?: string; run: () => void; danger?: boolean };
export type BlockStatus = "done" | "partial" | "skipped";

/** A block's check-in from the log, if it has one. */
export function blockStatus(log: LogEntry[], workId: string, b: Block): BlockStatus | undefined {
  return viewLog(log).checkins.get(checkinKey(workId, b.date, toClock(b.start)))?.outcome;
}

/**
 * What can be done to a block, for Selection: check it in (done, partly, skipped) or take that back, fix its
 * time, finish or delete its task. One list for every view (Today, Week, Timeline), with the keys of the
 * commands that do the same to the current block.
 */
export function useBlockActions(p: { inputs: PlanInput | null; sched: Schedule | null; log: LogEntry[]; record: RecordLog; update: (m: Mutator, key?: string) => void; resolve: () => void; name: (workId: string) => string }) {
  const { ask, dialog } = useAsk();
  const actionsFor = (shownId: string, b: Block): BlockAction[] => {
    const { inputs, sched, log, record, update } = p;
    if (!inputs) return [];
    // a summed far task (lazy.ts): its blocks are a week's hours spread for display, so an action takes the
    // occurrence whose window holds the block's day; acting on it plans it one by one from then on
    const summed = sched?.buckets.find((x) => x.id === shownId)?.summed;
    const workId = summed ? summedOccurrence({ id: shownId, summed }, b.date) : shownId;
    // a repeat with parts sums whole groups: only the group as a whole can be finished or removed
    const group = !!summed?.group;
    const clock = toClock(b.start);
    const status = blockStatus(log, workId, b);
    const name = p.name(shownId);
    // ticked before the block is over: the time counts but holds none of the day, and today re-plans from now (as in Today)
    const checkin = (hours: number, outcome: BlockStatus) => {
      const today = todayISO();
      const n = new Date();
      // a merged row checks in each of its blocks: the whole, or the minutes shared over them in order
      const parts = shareMinutes(partsOf(b), hours * 60);
      const isEarly = (x: { end: number; hours: number }) => outcome !== "skipped" && x.hours > 0 && (b.date > today || (b.date === today && x.end > n.getHours() * 60 + n.getMinutes()));
      record(parts.map((x) => entry({ kind: "checkin", workId, date: b.date, hours: x.hours, block: toClock(x.start), outcome: outcome === "partial" && x.hours === 0 ? "skipped" : outcome, ...(isEarly(x) && { free: true }) })));
      if (parts.some(isEarly) && b.date === today) {
        if (inputs.replanFrom !== today) update((d) => void (d.replanFrom = today));
        p.resolve();
      }
    };
    const partly = async () => {
      const a = await ask({
        title: `Partly done: ${name}`,
        fields: [{ label: "Minutes spent", value: String(Math.round((b.end - b.start) / 2)), type: "number" }],
        check: ([m]) => (m !== "" && Number.isFinite(Number(m)) && Number(m) >= 0 ? null : "Minutes, 0 or more."),
        ok: "Log it",
      });
      if (!a) return;
      const v = Number(a[0]);
      checkin(Math.round((v / 60) * 4) / 4, v > 0 ? "partial" : "skipped");
    };
    const fixTime = async () => {
      const v = await ask({
        title: `Move ${name}`,
        hint: "This block is fixed there; the task's other time that day stays. Lock what should stay: the length (to move it), the start or the end.",
        fields: [
          { label: "Day", value: b.date, type: "date" },
          { label: "When", value: writeRange({ start: b.start, end: b.end }), type: "range" },
        ],
        check: ([d, t]) => (d && readRange(t) ? null : "Pick a day and a time."),
        ok: "Move",
      });
      if (!v) return;
      const to = readRange(v[1])!;
      // today when it runs (not at render: the page is prerendered)
      const today = todayISO();
      update((d) => {
        // the other blocks of a merged row move with it: their own pins go
        const others = partsOf(b).slice(1).map((x) => toClock(x.start));
        d.locks = d.locks.filter((l) => !(l.workId === workId && l.date === b.date && !l.slot && l.start && others.includes(l.start)));
        fixBlock(d, sched, { workId, date: v[0], start: toClock(to.start), hours: (to.end - to.start) / 60, ...(!summed && { from: { date: b.date, start: clock } }) }, today);
      });
      if (v[0] === today || b.date === today) p.resolve();
    };
    const done = viewLog(log).done.has(workId);
    const fixed = (inputs?.locks ?? []).some((l) => l.workId === workId && l.date === b.date && !l.slot && l.start === clock);
    const finish = () => record(done ? removeEntries(log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date: b.date })]);
    // a generated task goes for this occurrence only; a normal one is deleted (both undoable)
    const remove = async () => {
      if (workId.includes("@"))
        return update((d) => {
          d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
          d.locks = d.locks.filter((l) => l.workId !== workId);
        });
      if (!(await confirmDelete(name, hasChildren(inputs.work, workId)))) return;
      update((d) => {
        const { work, removed } = removeWork(d.work, workId);
        d.work = work;
        d.locks = d.locks.filter((l) => !removed.has(l.workId));
      });
    };
    const starts = partsOf(b).map((x) => toClock(x.start));
    const undo = () => record(removeEntries(log, (e) => e.kind === "checkin" && e.workId === workId && e.date === b.date && starts.includes(e.block)));
    if (summed) {
      const due = summed.windows[summed.ids.indexOf(workId)]?.[1];
      const one = due ? `the one due ${formatShort(due)}` : "one of them";
      const note = `Planned by week this far out: this acts on ${one}, which is then planned day by day.`;
      return [
        ...(group || status
          ? []
          : [
              { label: "Done", title: note, keys: "cmd:block-done", run: () => checkin((b.end - b.start) / 60, "done") },
              { label: "Skipped", title: note, keys: "cmd:block-skip", run: () => checkin(0, "skipped") },
              { label: "Fix time…", title: `${note} Move it and keep it there.`, keys: "cmd:block-fix", run: () => void fixTime() },
            ]),
        { label: done ? `Reopen ${one}` : `Finish ${one}`, title: note, keys: "cmd:task-done", run: finish },
        { label: `Remove ${one}`, title: `${note} It won't happen; bring it back from its series in the task browser.`, keys: "cmd:task-delete", danger: true, run: remove },
      ];
    }
    return [
      ...(status
        ? [{ label: `Undo "${status === "partial" ? "partly done" : status}"`, title: "Take the check-in back", run: undo }]
        : [
            { label: "Done", keys: "cmd:block-done", run: () => checkin((b.end - b.start) / 60, "done") },
            { label: "Partly…", title: "Done for some minutes", keys: "cmd:block-partial", run: () => void partly() },
            { label: "Skipped", keys: "cmd:block-skip", run: () => checkin(0, "skipped") },
          ]),
      { label: "Fix time…", title: "Move it and keep it there", keys: "cmd:block-fix", run: () => void fixTime() },
      // fixed there (dragged, or Fix time): shed may plan it again
      ...(fixed
        ? [
            {
              label: "Unfix",
              title: "shed decides this block's time again",
              run: () => {
                const today = todayISO();
                update((d) => unfixBlock(d, workId, b.date, clock, today));
                if (b.date === today) p.resolve();
              },
            },
          ]
        : []),
      { label: done ? "Reopen the task" : "Finish the task", title: "The whole task is finished (again: reopen it)", keys: "cmd:task-done", run: finish },
      { label: "Delete the task", title: "Undo brings it back", keys: "cmd:task-delete", danger: true, run: remove },
    ];
  };
  return { actionsFor, dialog };
}
