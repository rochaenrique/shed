import { viewLog, type LogEntry } from "@/core/log";
import { movedParts, readPart, setPart, waitTotal, type MovedPart, type Part } from "@/core/part-wait";
import { projectOf } from "@/core/projects";
import { loggedOn } from "@/core/rough-length";
import type { PlanInput, Work } from "@/core/schema";
import type { SearchMode } from "@/core/task-query";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { formatHours, workRef } from "@/core/text-format";
import { ancestors, badDependency, hasChildren, orderTree } from "@/core/work";

/** What a task waits for: starting only once those are done. */

/** The ones it waits for, by name (with their groups when two share it) and colour. */
export const waitedFor = (work: Work[], w: Work) =>
  (w.after ?? []).map((id) => {
    const part = w.afterPart?.[id];
    return { id, name: workRef(work, id), color: work.find((x) => x.id === id)?.color, part, says: part ? partSays(part) : "all" };
  });
/** "2h", "2h, 50%": how much of it is waited for. */
const partSays = (p: Part) => `${formatHours(p.hours)}${p.percent ? ` (${p.percent}%)` : ""}`;
/** "2h (50%) of Reading, Maths": all it waits for, on one line. */
export const waitsForText = (work: Work[], w: Work) => waitedFor(work, w).map((x) => (x.part ? `${x.says} of ${x.name}` : x.name)).join(", ");
/** What typing this much would be: its hours, or what's wrong with it. */
export function partTyped(work: Work[], on: string, text: string): { says: string; part: Part | null } | string {
  const total = waitTotal(work, on);
  const p = readPart(text, total);
  if (typeof p === "string") return p;
  return { part: p, says: !p || (total !== null && p.hours >= total) ? "all of it" : `${partSays(p)}${total ? ` of ${formatHours(total)}` : ""}` };
}
/** Waits for that much of it (null: all), as the option "goes first" was. */
export const waitForPart = (b: Work, on: string, part: Part | null) => setPart(b, on, part && { ...part, ...(b.afterPart?.[on]?.first && { first: true }) });
/** Once that much is in, it goes before the rest of the other; or whenever it fits. */
export const goFirst = (b: Work, on: string, first: boolean) => {
  const p = b.afterPart?.[on];
  if (p) setPart(b, on, { hours: p.hours, ...(p.percent && { percent: p.percent }), ...(first && { first: true }) });
};
/** The option on or off for every part a task waits for: the opposite of the first's. False when it waits for no part. */
export function toggleFirst(w: Work): boolean {
  const ids = Object.keys(w.afterPart ?? {});
  const to = !w.afterPart?.[ids[0]]?.first;
  for (const id of ids) goFirst(w, id, to);
  return ids.length > 0;
}

/** Close enough to offer starting now: this much of what is waited for is logged. */
const NEAR = 0.8;
/** The parts a task still waits for that are nearly in: "1h45 of the 2h are done. Start it now?" Only offered, never done by itself. */
export function nearlyOpen(inputs: PlanInput, log: LogEntry[], workId: string): { on: string; name: string; logged: number; hours: number }[] {
  const w = inputs.work.find((x) => x.id === workId);
  if (!w?.afterPart) return [];
  const v = viewLog(log);
  if (v.done.has(workId)) return [];
  return Object.entries(w.afterPart).flatMap(([on, p]) => {
    if (!w.after?.includes(on) || v.done.has(on)) return [];
    const total = waitTotal(inputs.work, on);
    const hours = total === null ? p.hours : Math.min(total, p.hours);
    const logged = loggedOn(inputs.work, log, on);
    return logged >= hours * NEAR - 1e-6 && logged < hours - 1e-6 ? [{ on, name: workRef(inputs.work, on), logged, hours }] : [];
  });
}
/** Starts it without waiting any longer: what is logged is enough of each it waits for part of; the others it waits for no more. */
export function startNow(d: PlanInput, log: LogEntry[], workId: string) {
  const w = d.work.find((x) => x.id === workId);
  for (const on of [...(w?.after ?? [])]) {
    const logged = Math.floor(loggedOn(d.work, log, on) * 4 + 1e-6) / 4;
    const p = w!.afterPart?.[on];
    if (!p || logged < 0.25) stopWaitingFor(w!, on);
    else if (logged < p.hours) setPart(w!, on, { hours: logged, ...(p.first && { first: true }) });
  }
}

export type { MovedPart };
/** Parts typed as a percentage of a task that has another length now; with `id`, those it is in, on either side. */
export const partsMoved = (work: Work[], id?: string): (MovedPart & { name: string; onName: string })[] =>
  movedParts(work)
    .filter((m) => id === undefined || m.id === id || m.on === id || ancestors(work, id).some((a) => a.id === m.on))
    .map((m) => ({ ...m, name: workRef(work, m.id), onName: workRef(work, m.on) }));
/** Keeps the hours (they are no percentage any more), or takes what the percentage is now. */
export function settlePart(d: PlanInput, m: MovedPart, keep: boolean) {
  const w = d.work.find((x) => x.id === m.id);
  const p = w?.afterPart?.[m.on];
  if (p) setPart(w!, m.on, { hours: keep ? p.hours : m.now, ...(!keep && { percent: m.percent }), ...(p.first && { first: true }) });
}

/** What it could wait for (and what it does): tasks, and the groups and projects as a whole; no loops, not its own parent or parts. */
export function waitChoices(inputs: PlanInput, w: Work, log: LogEntry[], today: string): TaskRow[] {
  const all = inputs.work;
  const after = w.after ?? [];
  // spare-time work (share / leftover) is never "done", so it can't be waited for; nor can what would make a loop
  const elastic = (x: Work) => !hasChildren(all, x.id) && (x.demand.kind === "share" || x.demand.kind === "fill");
  const can = (r: TaskRow) => after.includes(r.w.id) || (!r.done && r.status !== "dropped" && r.w.id !== w.id && !elastic(r.w) && !badDependency(all, w.id, r.w.id));
  const tasks = taskRows(inputs, null, log, today);
  const listed = new Set(tasks.map((r) => r.w.id));
  // groups and projects aren't in the task list: added as rows of their own, so a task can wait for a whole project
  const groups: TaskRow[] = orderTree(all)
    .filter((x) => !listed.has(x.id) && hasChildren(all, x.id))
    .map((x) => {
      const p = projectOf(all, x.id);
      return { w: x, project: p && p.id !== x.id ? p : null, status: "next", done: false, deadline: x.deadline ?? null, overdue: false, left: null, today: 0, shortfall: 0, next: null, toPick: false, path: ancestors(all, x.id).map((a) => a.name).reverse() };
    });
  return [...groups, ...tasks].filter(can);
}
/** Those a search is on (task-query.ts). */
export const findWaitChoices = (rows: TaskRow[], query: string, mode: SearchMode, today: string, inputs: PlanInput) => rows.filter((r) => matches(r, query, mode, today, inputs));

export const waitFor = (b: Work, id: string) => void (b.after = [...(b.after ?? []), id]);
export function stopWaitingFor(b: Work, id: string) {
  b.after = (b.after ?? []).filter((x) => x !== id);
  setPart(b, id, null);
  if (b.after.length === 0) delete b.after;
}
