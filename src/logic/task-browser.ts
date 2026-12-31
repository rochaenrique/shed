import type { Capture } from "@/core/capture";
import { addDays, type ISODate } from "@/core/dates";
import { landing } from "@/core/landing";
import { viewLog, type LogEntry } from "@/core/log";
import { readPrefix, type PaletteScope } from "@/core/palette";
import { projectOf } from "@/core/projects";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { parseQuery, type SearchMode } from "@/core/task-query";
import { matches, similarTask, taskRows, type TaskRow } from "@/core/task-rows";
import { commandTarget } from "./commands";
import { actionRows, currentTaskRows, eventActionRows, paletteRows, projectRows, type PaletteCtx, type PaletteRow } from "./palette-rows";
import { selectedTasks } from "./selection";

/** The task browser (Ctrl+K): the tasks a search finds, and the palette's rows (palette-rows.ts) for what is typed or pointed at. */

export type Show = "open" | "today" | "overdue" | "week" | "inbox" | "backlog" | "done" | "dropped" | "all";
export const SHOWS: { key: Show; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "today", label: "Planned today" },
  { key: "overdue", label: "Overdue" },
  { key: "week", label: "Due in 7 days" },
  { key: "inbox", label: "Inbox" },
  { key: "backlog", label: "Backlog" },
  { key: "done", label: "Done" },
  { key: "dropped", label: "Dropped" },
  { key: "all", label: "All" },
];

/** What the box asks for: ">" commands only, "/" tasks, projects and events only; add mode reads it as a task. */
export const readBox = (q: string, creating: boolean): { scope: PaletteScope; text: string } => (creating ? { scope: "all", text: q.trim() } : readPrefix(q));

/** Every task as a row, those a repeat or an event makes included. */
export const browserRows = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, minute: number): TaskRow[] => taskRows(inputs, sched, log, today, { generated: true, minute });

/** A search that says which tasks by state ("done", "overdue", "backlog"). */
export const saysState = (text: string, today: ISODate, mode: SearchMode, inputs: PlanInput) => parseQuery(text, today, mode, inputs).status;

/** The rows a search shows, of those of a project (or ""), in the state asked for. `text` null: not searched by it. */
export function shownRows(rows: TaskRow[], { project, text, mode, show, today, inputs }: { project: string; text: string | null; mode: SearchMode; show: Show; today: ISODate; inputs: PlanInput }): TaskRow[] {
  return rows.filter((r) => {
    if (project && r.project?.id !== project) return false;
    if (text !== null && !matches(r, text, mode, today, inputs)) return false;
    const live = !r.done && r.status === "next";
    switch (show) {
      case "open":
        return live;
      case "today":
        return r.today > 0;
      case "overdue":
        return r.overdue;
      case "week":
        return live && r.deadline !== null && r.deadline >= today && r.deadline <= addDays(today, 7);
      case "inbox":
      case "backlog":
      case "dropped":
        return !r.done && r.status === show;
      case "done":
        return r.done;
      default:
        return true;
    }
  });
}

/** What Tab was pressed on, whose actions are listed: a task or project, an event ("ev:<id>", or "ev:<id>@<date>" for one occurrence), or a marker or reminder ("mk:<id>" / "rm:<id>"). */
export function browserTarget(target: string | null, inputs: PlanInput, rows: TaskRow[]) {
  // a generated task (a repeat, or one an event makes) isn't in the plan's own list, only in the rows
  const work = target ? (inputs.work.find((w) => w.id === target) ?? rows.find((r) => r.w.id === target)?.w) : undefined;
  const [eventKey, eventDay] = target?.startsWith("ev:") ? target.split("@") : [];
  const event = eventKey ? inputs.events.find((e) => `ev:${e.id}` === eventKey) : undefined;
  const item = target?.startsWith("mk:") ? inputs.markers.find((m) => `mk:${m.id}` === target) : target?.startsWith("rm:") ? inputs.reminders.find((r) => `rm:${r.id}` === target) : undefined;
  const itemTitle = item ? ("title" in item ? item.title : (inputs.markers.find((m) => m.id === item.on)?.title ?? inputs.work.find((w) => w.id === item.on)?.name ?? "reminder")) : "";
  return { work, event, eventDay, item, itemTitle, any: !!(work || event || item) };
}
export type BrowserTarget = ReturnType<typeof browserTarget>;

/** `$`: the task (or tasks) selected in any view, one a repeat or an event makes included; else the one in Selection. `asked`: the box is at `$`. */
export function currentTasks(asked: boolean, inputs: PlanInput, rows: TaskRow[]): { w: Work; row: TaskRow | null }[] {
  if (!asked) return [];
  const work = (id: string) => inputs.work.find((x) => x.id === id) ?? rows.find((r) => r.w.id === id)?.w;
  const picked = selectedTasks().flatMap((id) => work(id) ?? []);
  // several: the plan's own (one made by a repeat has no fields of its own)
  const set = picked.length > 1 ? picked.filter((w) => inputs.work.includes(w)) : picked;
  const other = set.length ? undefined : commandTarget()?.id;
  return [...set, ...(other ? [work(other)].filter((w) => !!w) : [])].map((w) => ({ w, row: rows.find((r) => r.w.id === w.id) ?? null }));
}

/** The palette's rows: what can be done to the target (filtered by `q`), else what the box asks for. `say`: the line `$` leaves. */
export function browserPalette(q: string, target: BrowserTarget, rows: TaskRow[], current: { w: Work; row: TaskRow | null }[], ctx: PaletteCtx, back: () => void, say: (t: string) => void): PaletteRow[] {
  const { work, event, eventDay, item, itemTitle } = target;
  if (event) return eventActionRows(event, q, ctx, back, eventDay);
  if (item) return projectRows({ kind: "title" in item ? "marker" : "reminder", id: item.id }, itemTitle, q, ctx, back);
  if (work) return actionRows(work, rows.find((r) => r.w.id === work.id) ?? null, q, ctx, back);
  const { scope, text } = readPrefix(q);
  return scope === "task" ? currentTaskRows(current, text, { ...ctx, say }) : paletteRows(scope, text, ctx);
}

/** A new task pre-filled from the closest existing one, `like` (same project first): its length, project and essential flag. */
export function prefillFrom(inputs: PlanInput, q: string, project: string): { like: Work | null; prefill: Partial<Capture> } {
  const like = q.trim() ? similarTask(inputs, q, project || null) : null;
  const likeProject = like ? projectOf(inputs.work, like.id) : undefined;
  return {
    like,
    prefill: {
      ...(like?.demand.kind === "fixed" && like.demand.hours > 0 && { hours: like.demand.hours }),
      ...(project ? { parentRef: inputs.work.find((w) => w.id === project)?.name } : likeProject && likeProject.id !== like?.id ? { parentRef: likeProject.name } : {}),
      ...(like?.essential && { essential: true }),
    },
  };
}

/** The task a new one was filled in from, and what it took once it was finished. */
export function likeText(like: Work, log: LogEntry[]): string {
  const v = viewLog(log);
  const took = v.done.has(like.id) ? v.actuals.reduce((s, a) => s + (a.workId === like.id ? a.hours : 0), 0) : 0;
  return `“${like.name}”${took >= 0.01 ? `, which took ${fmtH(took)}` : ""}`;
}

/** Where the task just added landed (one added to several projects: the first of them), once a plan has it. */
export function whereAdded(inputs: PlanInput, sched: Schedule | null, addedIds: string[], today: ISODate, minute: number) {
  const madeId = addedIds.find((id) => !inputs.work.some((w) => w.parent === id));
  return madeId ? landing(inputs, sched, madeId, today, minute) : null;
}

/** Tasks an event or a repeat makes that were removed, made again. */
export const restoreRemoved = (d: PlanInput, ids: string[]) => void ((d.dismissed = (d.dismissed ?? []).filter((x) => !ids.includes(x))), d.dismissed.length || delete d.dismissed);
