import { formatShort, type ISODate } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import { groupPace, taskPace, type GroupPace, type Pace, type TaskPace } from "@/core/pace";
import { projectOf } from "@/core/projects";
import type { PlanInput, Work } from "@/core/schema";
import { fmtMin } from "@/core/schedule";
import { hasChildren } from "@/core/work";
import { giveLength } from "./length";

/** The pace as the panel and Review show it (core/pace.ts, DESIGN §8.12): its words, its two graphs, and the time it would add. */

/** To five minutes: it's an estimate. */
const about = (h: number) => fmtMin(Math.round((h * 60) / 5) * 5);
const exact = (h: number) => fmtMin(h * 60);
/** Within a quarter of an hour, or a twentieth of its length, it's on pace. */
const near = (over: number, length: number) => Math.abs(over) < Math.max(0.25, length * 0.05) - 1e-6;
const num = (n: number) => String(Math.round(n * 10) / 10);

export interface PaceShown {
  id: string;
  group: boolean;
  /** "Behind", "Ahead", "On pace"; none when it has no length to compare with */
  state: "behind" | "ahead" | "on" | null;
  /** what is done of it, in what time */
  so: string;
  says: string;
  /** beside the state in a list: "+1h45" */
  short: string;
  /** a group's: what it was counted from */
  note: string | null;
  /** the small button: the task that gets the time, and how much */
  add: { id: string; name: string; hours: number; label: string } | null;
  /** done against time: x in hours, y 0 to 1. `at`: where it is now; it goes on to `end` at this pace */
  line: { points: { x: number; y: number; date: ISODate; says: string }[]; from: { x: number; y: number }; planned: number | null; end: number; max: number; ticks: number[]; /** the two lengths in words */ endText: string; plannedText: string | null };
  /** how many an hour, each day it was worked on; a bar alone only, from its second day */
  speeds: { name: string; days: { date: ISODate; label: string; value: number; text: string; says: string }[]; needed: { value: number; text: string } | null; max: number } | null;
  tasks: { id: string; name: string; short: string; behind: boolean }[];
}

const short = (over: number | null, length: number | null) => (over === null || length === null ? "" : near(over, length) ? "on pace" : `${over > 0 ? "+" : "−"}${about(Math.abs(over))}`);
/** What to add for the pace: whole quarters of an hour, as lengths go. */
const more = (over: number) => Math.max(1, Math.round(over * 4)) / 4;

function lineOf(p: Pace): PaceShown["line"] {
  const max = Math.max(p.needs, p.length ?? 0, p.logged) * 1.04;
  const step = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((s) => max / s <= 5) ?? 500;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const points = p.points.map((q) => ({ x: q.hours, y: q.part, date: q.date, says: `${formatShort(q.date)}: ${Math.round(q.part * 100)}% done after ${exact(q.hours)}` }));
  return { points, from: { x: p.from.hours, y: p.from.part }, planned: p.length, end: p.needs, max, ticks, endText: about(p.needs), plannedText: p.length === null ? null : exact(p.length) };
}

function speedsOf(p: TaskPace): PaceShown["speeds"] {
  const bar = p.bar;
  if (!bar) return null;
  const days = p.points.flatMap((q, i) => {
    const before = p.points[i - 1] ?? p.from;
    const hours = q.hours - before.hours;
    if (hours < 1e-6) return [];
    const units = Math.max(0, (q.part - before.part) * bar.max);
    const value = units / hours;
    return [{ date: q.date, label: formatShort(q.date), value, text: num(value), says: `${formatShort(q.date)}: ${num(value)} an hour (${num(units)} in ${exact(hours)})` }];
  });
  if (days.length < 2) return null;
  const left = p.length === null ? 0 : p.length - p.logged;
  const value = left > 1 / 12 ? (bar.max - bar.value) / left : null;
  const needed = value === null ? null : { value, text: num(value) };
  return { name: bar.name || "Units", days: days.slice(-8), needed, max: Math.max(1e-6, needed?.value ?? 0, ...days.slice(-8).map((d) => d.value)) };
}

/** What finishing in the time left would take. */
function faster(rest: number, left: number): string {
  if (left < 1 / 12) return "The time it had is used up.";
  const f = rest / left;
  return `To finish in the ${exact(left)} left, ${f < 2 ? `work at ${Math.round(f * 20) * 5}% of this pace` : `go ${num(f)}× as fast`}.`;
}

function showTask(w: Work, p: TaskPace): PaceShown {
  const { bar, over, length } = p;
  const last = p.points.at(-1)!;
  const so = `${bar ? `${num(bar.value)} of ${num(bar.max)}${bar.name ? ` ${/^[A-Z][a-z]/.test(bar.name) ? bar.name[0].toLowerCase() + bar.name.slice(1) : bar.name}` : ""}` : `${Math.round(last.part * 100)}% marked`}, ${exact(p.logged)}${length === null ? " in" : ` of ${exact(length)} used`}.`;
  const state = over === null || length === null ? null : near(over, length) ? "on" : over > 0 ? "behind" : "ahead";
  const says =
    state === null
      ? `At your pace, about ${about(p.needs - p.logged)} more.`
      : state === "on"
        ? "On pace: at this speed it fits its time."
        : state === "ahead"
          ? `Ahead: at your pace it's done ${about(-over!)} early.`
          : `Behind: at your pace it needs ${about(over!)} more than planned. ${faster(p.needs - p.logged, length! - p.logged)}`;
  const hours = state === "behind" ? more(over!) : 0;
  return { id: p.id, group: false, state, so, says, short: short(over, length), note: null, add: hours ? { id: w.id, name: w.name, hours, label: `Add ${exact(hours)}` } : null, line: lineOf(p), speeds: speedsOf(p), tasks: [] };
}

function showGroup(p: GroupPace): PaceShown {
  const state = near(p.over, p.length) ? "on" : p.over > 0 ? "behind" : "ahead";
  const worst = p.tasks[0];
  const cost = worst.pace.over ?? 0;
  const behind = cost > 0 && worst.pace.length !== null && !near(cost, worst.pace.length);
  const whose = !behind ? "" : cost > p.over * 0.95 && p.over > 0 ? `, all of it for ${worst.name}` : `, ${about(cost)} of it for ${worst.name}`;
  const says =
    state === "on"
      ? `On pace: at your pace its tasks fit their time together.${behind ? ` ${worst.name} needs ${about(cost)} more.` : ""}`
      : state === "ahead"
        ? `Ahead: at your pace it's done ${about(-p.over)} early.${behind ? ` Still, ${worst.name} needs ${about(cost)} more.` : ""}`
        : `Behind: at your pace it needs about ${about(p.over)} more than planned${whose}.`;
  const n = p.tasks.length;
  return {
    id: p.id,
    group: true,
    state,
    so: `${Math.round(p.points.at(-1)!.part * 100)}% done, ${exact(p.logged)} of ${exact(p.length)} used.`,
    says,
    short: short(p.over, p.length),
    note: `By the pace of ${n === 1 ? "one task" : `${n} tasks`}${p.planned ? `; ${p.planned} with nothing marked ${p.planned === 1 ? "is" : "are"} taken as planned` : ""}.`,
    add: behind ? { id: worst.id, name: worst.name, hours: more(cost), label: `Add ${exact(more(cost))} to ${worst.name}` } : null,
    line: lineOf(p),
    speeds: null,
    tasks: p.tasks.map((t) => ({ id: t.id, name: t.name, short: short(t.pace.over, t.pace.length), behind: (t.pace.over ?? 0) > 0 && short(t.pace.over, t.pace.length) !== "on pace" })),
  };
}

/** A task's pace, or a project's; null while there's too little to say. */
export function paceOf(inputs: PlanInput, log: LogEntry[], id: string, view = viewLog(log)): PaceShown | null {
  const w = inputs.work.find((x) => x.id === id);
  if (!w) return null;
  if (hasChildren(inputs.work, id)) {
    const g = groupPace(inputs.work, log, id, view);
    return g && showGroup(g);
  }
  const p = taskPace(inputs.work, log, w, view);
  return p && showTask(w, p);
}

/** Every project with a pace, and the tasks in none, the furthest behind first (Review). */
export function pacesOf(inputs: PlanInput, log: LogEntry[]): { id: string; name: string; color: string; pace: PaceShown }[] {
  if (!inputs.work.some((w) => w.steps)) return [];
  const view = viewLog(log);
  const roots = new Set(inputs.work.filter((w) => w.steps && !w.repeat).map((w) => projectOf(inputs.work, w.id)!.id));
  const over = (id: string) => (hasChildren(inputs.work, id) ? groupPace(inputs.work, log, id, view) : taskPace(inputs.work, log, inputs.work.find((w) => w.id === id)!, view))?.over ?? -Infinity;
  return inputs.work
    .filter((w) => roots.has(w.id) && !view.done.has(w.id))
    .flatMap((w) => {
      const pace = paceOf(inputs, log, w.id, view);
      return pace ? [{ id: w.id, name: w.name, color: w.color, pace }] : [];
    })
    .sort((a, b) => over(b.id) - over(a.id));
}

/** The small button: the task gets that much more time. */
export function addPaceTime(d: PlanInput, log: LogEntry[], add: { id: string; hours: number }) {
  const w = d.work.find((x) => x.id === add.id);
  const p = w && taskPace(d.work, log, w);
  if (w && p?.length) giveLength(w, Math.ceil((p.length + add.hours) * 4 - 1e-6) / 4);
}
