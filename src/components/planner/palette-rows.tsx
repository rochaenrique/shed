"use client";

import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { happensOn } from "@/core/events";
import { isGenerated } from "@/core/gen-name";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { ranked, readDate, type PaletteScope } from "@/core/palette";
import { isProject } from "@/core/projects";
import { parseScheduleCommand } from "@/core/schedule-command";
import { applyEdit, describeEdit, previewEdits } from "@/core/schedule-edits";
import type { CalendarEvent, PlanInput, Work } from "@/core/schema";
import type { TaskRow } from "@/core/task-rows";
import { hasChildren, removeWork } from "@/core/work";
import { COMMANDS, noteRecent, recentCommands, runCommand, type Command } from "./commands";
import { uid } from "./fields";
import type { ListExtra } from "./task-list";
import type { Mutator, RecordLog } from "./use-planner";

/** What the palette's rows can do, from the task browser and the planner. */
export interface PaletteCtx {
  inputs: PlanInput;
  log: LogEntry[];
  today: ISODate;
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  /** closes the browser */
  close: () => void;
  /** a line of feedback in the browser ("Marked … done") */
  say: (text: string) => void;
  onEdit?: (id: string) => void;
  onFind: (id: string) => void;
  onShowDay?: (date: ISODate, workId?: string) => void;
  onOpenEvent?: (eventId: string, date: ISODate | null) => void;
}

const day = (d: ISODate, today: ISODate) => (d === today ? "today" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);

/** The next day an event happens, from today (or its last one, if it's over). */
function nextOccurrence(e: CalendarEvent, input: PlanInput, today: ISODate): ISODate | null {
  const { start, end } = input.horizon;
  let last: ISODate | null = null;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!happensOn(e, d, input.horizon)) continue;
    if (d >= today) return d;
    last = d;
  }
  return last;
}

const eventWhen = (e: CalendarEvent) =>
  `${e.date ? formatShort(e.date) : (e.weekdays ?? []).map((w) => WEEKDAY_SHORT[w]).join(", ")} ${e.start}–${e.end}`;

/**
 * The palette's rows for a query, before the tasks: in `all`, the commands
 * that match by name (a few), a day to open, then projects and events; in
 * `commands` (`>`), every matching command (recent first when empty) and a
 * schedule line; in `results` (`/`), projects and events only.
 */
export function paletteRows(scope: PaletteScope, text: string, ctx: PaletteCtx): ListExtra[] {
  const { inputs, today } = ctx;
  const out: ListExtra[] = [];
  const run = (c: Command) => {
    noteRecent(c.id);
    ctx.close();
    runCommand(c.id);
  };
  const cmdRow = (c: Command): ListExtra => ({ key: `c-${c.id}`, group: c.group === "Go to" ? "Go to" : "Commands", label: c.title, shortcut: c.shortcut, onPick: () => run(c) });

  if (scope !== "results") {
    if (scope === "commands" && !text) {
      const recent = recentCommands()
        .map((id) => COMMANDS.find((c) => c.id === id))
        .filter((c): c is Command => !!c);
      out.push(...recent.map((c) => ({ ...cmdRow(c), key: `r-${c.id}`, group: "Recent" })));
      out.push(...COMMANDS.map(cmdRow));
    } else if (text) {
      // a schedule line (">no class Dec 8"): with `>` only, so a task search never applies one by Enter
      if (scope === "commands") {
        const r = parseScheduleCommand(text, inputs, today);
        if (r.ok && r.edits.length) {
          const { preview } = previewEdits(inputs, r.edits, uid);
          const what = r.edits.length === 1 ? describeEdit(inputs, r.edits[0]) : `${r.edits.length} changes`;
          const effects = [
            preview.hours ? `${preview.hours > 0 ? "+" : ""}${+preview.hours.toFixed(2)}h free` : "",
            preview.added.length ? `${preview.added.length} tasks added` : "",
            preview.removed.length ? `${preview.removed.length} tasks removed` : "",
          ].filter(Boolean);
          out.push({
            key: "sched-line",
            group: "Schedule change",
            label: `Apply: ${what}`,
            meta: effects.join(" · "),
            onPick: () => {
              ctx.update((d) => {
                for (const e of r.edits) applyEdit(d, e, uid);
              });
              ctx.say(`Applied: ${what}. Undo brings it back.`);
            },
          });
        }
      }
      const date = readDate(text, today);
      if (date && ctx.onShowDay)
        out.push({ key: `d-${date}`, group: "Go to", label: `${day(date, today)} in the calendar`, onPick: () => (ctx.close(), ctx.onShowDay!(date)) });
      const cmds = ranked(COMMANDS, text, (c) => [c.title, c.keywords], scope === "commands" ? Infinity : 4);
      // mixed in with tasks: only commands found by name, so a task search isn't crowded out
      out.push(...(scope === "commands" ? cmds : cmds.filter((c) => ranked([c], text, (x) => [x.title], 1).length)).map(cmdRow));
    }
  }

  if (scope !== "commands" && text) {
    const projects = inputs.work.filter((w) => isProject(inputs.work, w));
    for (const p of ranked(projects, text, (w) => [w.name], 4))
      out.push({ key: `p-${p.id}`, group: "Projects", label: p.name, color: p.color, meta: "Tab: actions", workId: p.id, onPick: () => (ctx.close(), ctx.onFind(p.id)) });
    for (const e of ranked(inputs.events, text, (x) => [x.title, [x.category, x.project].filter(Boolean).join(" ")], 4)) {
      const next = nextOccurrence(e, inputs, today);
      // changed on its next date: it opens on that date (Schedule → Dates), not in Routine
      const changed = !!next && inputs.eventChanges.some((c) => c.eventId === e.id && c.date === next);
      out.push({
        key: `e-${e.id}`,
        group: "Events",
        label: e.title,
        meta: `${e.category ? `${e.category} · ` : ""}${eventWhen(e)}${changed ? ` · changed ${formatShort(next!)}` : ""}`,
        onPick: () => {
          ctx.close();
          ctx.onOpenEvent?.(e.id, next);
        },
      });
    }
  }
  return out;
}

/** What can be done to a task or project (Tab on it), filtered by `text`. */
export function actionRows(w: Work, row: TaskRow | null, text: string, ctx: PaletteCtx, back: () => void): ListExtra[] {
  const { today, inputs, log } = ctx;
  const gen = isGenerated(w.id);
  const project = isProject(inputs.work, w);
  const done = viewLog(log).done.has(w.id);
  const set = (fn: (x: Work) => void) => ctx.update((d) => void fn(d.work.find((x) => x.id === w.id)!));
  const act = (key: string, label: string, run: () => void, opts: { stay?: boolean; danger?: boolean; meta?: string } = {}): ListExtra => ({
    key: `a-${key}`,
    group: `Actions · ${w.name}`,
    label,
    danger: opts.danger,
    meta: opts.meta,
    onPick: () => {
      run();
      if (opts.stay) back();
    },
  });
  const said = (text: string, fn: () => void) => () => (fn(), ctx.say(text));
  const list: ListExtra[] = [];
  if (ctx.onEdit) list.push(act("edit", "Edit (when, where, how long)", () => (ctx.close(), ctx.onEdit!(w.id))));
  list.push(act("find", project ? "Show in Projects" : "Find in plan", () => (ctx.close(), ctx.onFind(w.id))));
  if (row?.next && ctx.onShowDay) {
    const next = row.next;
    list.push(act("day", `Show its next block (${day(next.date, today)})`, () => (ctx.close(), ctx.onShowDay!(next.date, w.id))));
  }
  list.push(
    act(
      "done",
      done ? "Reopen" : "Mark done",
      said(done ? `Reopened “${w.name}”.` : `Marked “${w.name}” done.`, () =>
        ctx.record(done ? removeEntries(log, (e) => e.kind === "done" && e.workId === w.id) : [entry({ kind: "done", workId: w.id, date: today })]),
      ),
      { stay: true },
    ),
  );
  if (!gen && !project) {
    const big3 = inputs.work.filter((x) => x.today === today).length;
    if (w.today === today) list.push(act("big3", "Remove from today's Big 3", said(`Removed “${w.name}” from the Big 3.`, () => set((x) => void delete x.today)), { stay: true }));
    else if (big3 < 3) list.push(act("big3", "Add to today's Big 3", said(`Added “${w.name}” to the Big 3.`, () => set((x) => void (x.today = today))), { stay: true }));
    const status = w.status ?? "next";
    for (const [s, label] of [
      ["next", "Status: planned"],
      ["inbox", "Status: inbox"],
      ["backlog", "Status: backlog"],
      ["dropped", "Status: dropped"],
    ] as const)
      if (s !== status)
        list.push(act(`st-${s}`, label, said(`“${w.name}” is ${s === "next" ? "planned" : s} now.`, () => set((x) => void (s === "next" ? delete x.status : (x.status = s)))), { stay: true }));
    list.push(
      act(
        "week",
        "Deadline a week from today",
        said(`“${w.name}” is due ${day(addDays(today, 7), today)}.`, () =>
          set((x) => {
            delete x.deadlineMarker;
            x.deadline = addDays(today, 7);
          }),
        ),
        { stay: true, meta: w.deadline ? `now ${formatShort(w.deadline)}` : undefined },
      ),
    );
    list.push(
      act(
        "dwo",
        w.doneWhenOver ? "Don't mark done once it's over" : "Done once it's over (a meeting)",
        said(w.doneWhenOver ? `“${w.name}” stays open after its time.` : `“${w.name}” is marked done once its time is over.`, () =>
          set((x) => void (x.doneWhenOver ? delete x.doneWhenOver : (x.doneWhenOver = true))),
        ),
        { stay: true },
      ),
    );
  }
  list.push(
    act(
      "delete",
      gen ? "Remove this one (its source can bring it back)" : project || hasChildren(inputs.work, w.id) ? "Delete it and everything inside" : "Delete",
      () => {
        if (gen) ctx.update((d) => void (d.dismissed = [...new Set([...(d.dismissed ?? []), w.id])]));
        else {
          if (!window.confirm(`Delete "${w.name}"${hasChildren(inputs.work, w.id) ? " and everything inside it" : ""}? Undo brings it back.`)) return;
          ctx.update((d) => {
            const { work, removed } = removeWork(d.work, w.id);
            d.work = work;
            d.locks = d.locks.filter((l) => !removed.has(l.workId));
          });
        }
        ctx.say(`Removed “${w.name}”. Undo brings it back.`);
      },
      { stay: true, danger: true },
    ),
  );
  return text ? ranked(list, text, (x) => [String(x.label)]) : list;
}
