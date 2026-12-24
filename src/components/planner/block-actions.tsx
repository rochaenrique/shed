"use client";

import { confirmDelete } from "./confirm";
import { formatShort, todayISO } from "@/core/dates";
import { toClock } from "@/core/events";
import { isFixed, unfixBlock } from "@/core/fixed";
import { checkinKey, entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { summedOccurrence, type Schedule } from "@/core/schedule";
import { partsOf, shareMinutes } from "@/core/today";
import { hasChildren, removeWork } from "@/core/work";
import { skipBlock, skipChanges, skipEntries } from "@/core/skip";
import { useAsk } from "./ask";
import type { BlockTime } from "./use-block-time";
import type { Mutator, RecordLog } from "@/logic/session";

/** A planned block of a task: the same Selection whichever view it was picked in (13 Dec 2026). */
/** `parts`: the planned blocks, when the one picked stands for several back-to-back ones (today.ts mergeSessions). */
export type Block = { date: string; start: number; end: number; parts?: { start: number; end: number }[] };
/** `of`: what it changes, the block or its whole task: Selection shows the two apart. */
export type BlockAction = { of: "block" | "task"; label: string; title?: string; keys?: string; run: () => void; danger?: boolean };
export type BlockStatus = "done" | "partial" | "skipped";

/** Skip, the same from every view (core/skip.ts): not now, later, something else in its place. */
export function skipIt(p: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; record: RecordLog; update: (m: Mutator, key?: string) => void; resolve: () => void }, workId: string, date: string, parts: { start: number; end: number }[]) {
  const today = todayISO();
  p.record(skipEntries(p.inputs, workId, date, parts));
  if (skipChanges(p.inputs, workId, date, parts, today)) p.update((d) => skipBlock(d, p.sched, p.log, workId, date, parts, today));
  if (date === today) p.resolve();
}
export const SKIP_TITLE = "Not now: its time goes to later, and something else goes here";

/**
 * A block's time logged, the same from Selection and from a finished pomodoro: the whole, or the minutes shared over a
 * merged row's blocks in order. Ticked before the block is over, the time counts but holds none of the day, and today
 * re-plans from now (as in Today).
 */
export function checkinBlock(p: { inputs: PlanInput; record: RecordLog; update: (m: Mutator, key?: string) => void; resolve: () => void }, workId: string, b: Block, hours: number, outcome: "done" | "partial") {
  const today = todayISO();
  const n = new Date();
  const parts = shareMinutes(partsOf(b), hours * 60);
  const isEarly = (x: { end: number; hours: number }) => x.hours > 0 && (b.date > today || (b.date === today && x.end > n.getHours() * 60 + n.getMinutes()));
  p.record(parts.map((x) => entry({ kind: "checkin", workId, date: b.date, hours: x.hours, block: toClock(x.start), outcome: x.hours === 0 ? "skipped" : outcome, ...(isEarly(x) && { free: true }) })));
  if (parts.some(isEarly) && b.date === today) {
    if (p.inputs.replanFrom !== today) p.update((d) => void (d.replanFrom = today));
    p.resolve();
  }
}

/** A block's check-in from the log, if it has one. */
export function blockStatus(log: LogEntry[], workId: string, b: Block): BlockStatus | undefined {
  return viewLog(log).checkins.get(checkinKey(workId, b.date, toClock(b.start)))?.outcome;
}

/** Whether a block picked earlier is still there: planned at that start, or checked in. A past day's stays as it was. */
export function blockStands(sched: Schedule | null, log: LogEntry[], workId: string, b: Block): boolean {
  if (b.date < todayISO() || blockStatus(log, workId, b)) return true;
  return !!sched?.days.find((d) => d.date === b.date)?.sessions.some((s) => sched.buckets[s.bucketIndex].id === workId && Math.round(s.start * 60) === b.start);
}

/** Why a "Current block" command does nothing to a block: it's checked in, or over. */
export function blockSays(id: string, name: string, b: { start: number; end: number }, status: BlockStatus | undefined): string {
  const which = `“${name}” ${toClock(b.start)}–${b.end >= 24 * 60 ? "24:00" : toClock(b.end)}`;
  if (status) return `${which} is already ${status === "partial" ? "partly done" : status}. Undo that first to change it.`;
  return id === "block-shorter" && b.end - b.start <= 15 ? `${which} can't get shorter: a block is at least 15m.` : id === "block-longer" || id === "block-shorter" ? `${which} is over. If it took more or fewer minutes, use “Partly done”.` : `That can't be done to ${which}.`;
}

const BLOCK = "block" as const;
const TASK = "task" as const;

/**
 * What can be done to a block, for Selection: check it in (done, partly, skipped) or take that back, change its
 * day, start and length (use-block-time.tsx), finish or delete its task. One list for every view (Today, Week, Timeline), with the keys of the
 * commands that do the same to the current block.
 */
export function useBlockActions(p: { inputs: PlanInput | null; sched: Schedule | null; log: LogEntry[]; record: RecordLog; update: (m: Mutator, key?: string) => void; resolve: () => void; name: (workId: string) => string; time: BlockTime }) {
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
    const checkin = (hours: number, outcome: BlockStatus) =>
      outcome === "skipped" ? skipIt({ inputs, sched, log, record, update, resolve: p.resolve }, workId, b.date, partsOf(b)) : checkinBlock({ inputs, record, update, resolve: p.resolve }, workId, b, hours, outcome);
    const partly = async () => {
      const a = await ask({
        title: `${over ? "Minutes it took" : "Partly done"}: ${name}`,
        fields: [{ label: "Minutes spent", value: String(Math.round((b.end - b.start) / 2)), type: "number" }],
        check: ([m]) => (m !== "" && Number.isFinite(Number(m)) && Number(m) >= 0 ? null : "Minutes, 0 or more."),
        ok: "Log it",
      });
      if (!a) return;
      const v = Number(a[0]);
      checkin(Math.round((v / 60) * 4) / 4, v <= 0 ? "skipped" : v < b.end - b.start ? "partial" : "done");
    };
    const at = { date: b.date, start: b.start, end: b.end };
    const now = new Date();
    // over already: "it took longer" is a check-in, not a change of the plan
    const over = b.date < todayISO() || (b.date === todayISO() && b.end <= now.getHours() * 60 + now.getMinutes());
    const timeAction = (title: string): BlockAction => ({ of: BLOCK, label: "Time…", title, keys: "cmd:block-fix", run: () => p.time.open(shownId, at) });
    const done = viewLog(log).done.has(workId);
    const fixed = isFixed(inputs.locks, workId, b.date, b.start, b.end);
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
              { of: BLOCK, label: "Done", title: note, keys: "cmd:block-done", run: () => checkin((b.end - b.start) / 60, "done") },
              { of: BLOCK, label: "Skip", title: `${SKIP_TITLE}. ${note}`, keys: "cmd:block-skip", run: () => checkin(0, "skipped") },
              timeAction(`${note} Its day, start and length.`),
            ]),
        { of: TASK, label: done ? `Reopen ${one}` : `Finish ${one}`, title: note, keys: "cmd:task-done", run: finish },
        { of: TASK, label: `Remove ${one}`, title: `${note} It won't happen; bring it back from its series in the task browser.`, keys: "cmd:task-delete", danger: true, run: remove },
      ];
    }
    return [
      ...(status
        ? [{ of: BLOCK, label: `Undo "${status === "partial" ? "partly done" : status}"`, title: "Take the check-in back", run: undo }]
        : [
            { of: BLOCK, label: "Done", keys: "cmd:block-done", run: () => checkin((b.end - b.start) / 60, "done") },
            { of: BLOCK, label: "Partly…", title: over ? "The minutes it took: fewer than planned, or more" : "Done for some minutes", keys: "cmd:block-partial", run: () => void partly() },
            { of: BLOCK, label: "Skip", title: SKIP_TITLE, keys: "cmd:block-skip", run: () => checkin(0, "skipped") },
          ]),
      ...(status || over
        ? []
        : [
            { of: BLOCK, label: "+30m", title: "This block 30 minutes longer; its later blocks get less", keys: "cmd:block-longer", run: () => void p.time.by(shownId, at, 30) },
            ...(b.end - b.start > 15 ? [{ of: BLOCK, label: "−15m", title: "This block 15 minutes shorter; the rest goes to a later day", keys: "cmd:block-shorter", run: () => void p.time.by(shownId, at, -15) }] : []),
          ]),
      ...(status ? [] : [timeAction("This block's day, start and length; it stays where you put it")]),
      // fixed there (dragged, or Time…): shed may plan it again
      ...(fixed
        ? [
            {
              of: BLOCK,
              label: "Unfix",
              title: "shed decides this block's time again",
              run: () => {
                const today = todayISO();
                update((d) => unfixBlock(d, workId, b.date, clock, today, toClock(b.end)));
                if (b.date === today) p.resolve();
              },
            },
          ]
        : []),
      { of: TASK, label: done ? "Reopen the task" : "Finish the task", title: "The whole task is finished (again: reopen it)", keys: "cmd:task-done", run: finish },
      { of: TASK, label: "Delete the task", title: "Undo brings it back", keys: "cmd:task-delete", danger: true, run: remove },
    ];
  };
  return { actionsFor, dialog };
}
