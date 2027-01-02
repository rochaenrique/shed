import { addDays, daysBetweenInclusive, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { runState, type PomodoroRun } from "@/core/pomodoro";
import { fmtH, fmtLogged, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import type { PlannedBlock } from "@/core/task-rows";
import { childrenOf, hasChildren, subtreeIds } from "@/core/work";
import type { BlockAction } from "./blocks";
import { dayLabel } from "./labels";
import { paceOf } from "./pace";
import { progressOf } from "./progress-animation";
import type { RecordLog, Update } from "./session";
import { addBar, rowMarksOf, setAgain, setMark, stepName, stepsNow, stepsOwner, type StepNow } from "./steps";
import type { TaskDetails } from "./task-details";
import { reminderSettings } from "./task-settings";
import { timerView } from "./timer";

/**
 * The Selection view of one thing ("The mix", docs/simpler.md A; DESIGN §7): what its head says, how far its ring is and
 * whether it can be pulled, and its six buttons, which keep their places. One that can't be used now says why.
 */

// ───────────────────────── the ring ─────────────────────────

/** A checklist: anything but a bar alone. Its items say how far the task is, so the ring only shows it (user, 2 Jan 2027). */
export const hasChecklist = (w: Pick<Work, "steps"> | undefined) => !!w?.steps?.items.length && !(w.steps.items.length === 1 && w.steps.items[0].max !== undefined);

export interface Ring {
  color: string;
  /** the time done of its length, 0 to 1: the outer arc. null: no length, or nothing logged */
  time: number | null;
  /** how much is marked, 0 to 1: the inner arc. null: nothing to mark it with yet */
  marked: number | null;
  /** nothing marked for a while */
  stale: boolean;
  /** what pulling it moves: its bar, or the one out of 100 the first pull makes. null: it only shows */
  pull: Pick<StepNow, "max" | "value" | "name"> | null;
  /** why it can't be pulled */
  why: string | null;
  /** a project's: its parts, each as wide as its time */
  parts: { id: string; name: string; color: string; share: number; done: number }[];
}
const NEW_BAR = { max: 100, value: 0, name: "" };

/** A part of a project that leads somewhere: its hours, and how much of them is done. */
export function partsOfProject(inputs: PlanInput, log: LogEntry[], id: string) {
  return childrenOf(inputs.work, id).map((w) => {
    const ids = subtreeIds(inputs.work, w.id);
    const hours = inputs.work.reduce((s, x) => s + (ids.has(x.id) && !x.reminder && !x.repeat && x.demand.kind === "fixed" ? x.demand.hours : 0), 0);
    const p = progressOf(inputs, log, w.id);
    return { id: w.id, name: w.name, color: w.color, hours, percent: p.percent, done: p.done };
  });
}

export function ringOf(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], t: Pick<TaskDetails, "w" | "color" | "done" | "summed" | "isParent">, id: string): Ring {
  const at = rowMarksOf(inputs, sched, log)(id);
  const base = { color: at?.color ?? t.color, stale: !!at?.ring?.stale, parts: [] as Ring["parts"] };
  if (t.isParent) {
    const parts = partsOfProject(inputs, log, id).filter((p) => p.hours > 0);
    const all = parts.reduce((s, p) => s + p.hours, 0);
    const now = progressOf(inputs, log, id);
    return { ...base, time: now.percent === null ? null : now.percent / 100, marked: null, pull: null, why: "its parts say how far it is", parts: parts.map((p) => ({ id: p.id, name: p.name, color: p.color, share: p.hours / all, done: (p.percent ?? 0) / 100 })) };
  }
  const own = stepsOwner(inputs.work, id);
  const s = stepsNow(inputs.work, log, id);
  const why = t.done ? "it's finished" : t.summed ? "too far ahead to mark" : !own ? "made by an event: log its time instead" : hasChecklist(own) ? "its checklist says how far it is" : null;
  return { ...base, time: at?.time ?? null, marked: s ? s.part : null, pull: why ? null : (s?.items[0] ?? NEW_BAR), why };
}

/** "1h30 worked of 6h · 40% marked" comes from the facts; this is the ring itself, for the keys and a screen reader. */
export const ringSays = (r: Ring, value = r.pull?.value ?? 0): string => {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const marked = r.pull ? `${r.pull.max === 100 && !r.pull.name ? "" : `${r.pull.name ? `${stepName({ name: r.pull.name, bar: true })} ` : ""}${Math.round(value * 100) / 100} of ${r.pull.max}, `}${pct(value / r.pull.max)} marked` : r.marked !== null ? `${pct(r.marked)} marked` : "";
  return [marked, r.time !== null && `${pct(r.time)} ${r.parts.length ? "done" : "of its time done"}`].filter(Boolean).join(", ") || "nothing done yet";
};

/**
 * How far a task is, set in one go: from the ring, or its command. Its bar takes it; without one it gets the bar the
 * checklist's own button makes, so both say the same. Or why not, in words.
 */
export function setProgress(p: { inputs: PlanInput; log: LogEntry[]; update: Update; record: RecordLog }, id: string, part: number, today: ISODate): string | null {
  const no = setProgressBlocked(p, id);
  if (no) return no;
  const own = stepsOwner(p.inputs.work, id)!;
  let step = stepsNow(p.inputs.work, p.log, id)?.items[0];
  if (!step) {
    // the same edit on a copy says which bar it makes
    const w = structuredClone(own);
    const made = addTheBar(w, own.id !== id || !!own.repeat, today);
    step = stepsNow([w], p.log, id)!.items.find((x) => x.id === made)!;
    p.update((d) => {
      const x = d.work.find((y) => y.id === own.id);
      if (x) addTheBar(x, own.id !== id || !!own.repeat, today);
    });
  }
  const value = Math.round(Math.min(1, Math.max(0, part)) * step.max * (step.max <= 2 ? 10 : 1)) / (step.max <= 2 ? 10 : 1);
  if (value !== step.value) p.record(setMark(id, step, value, today));
  return null;
}
/** Why a task's progress can't be set in one go; null: it can. */
export function setProgressBlocked(p: { inputs: PlanInput; log: LogEntry[] }, id: string): string | null {
  const own = stepsOwner(p.inputs.work, id);
  if (!own) return "This one is made by an event: it has no progress of its own to set.";
  if (hasChildren(p.inputs.work, id)) return "A project or group is as far as its parts are.";
  if (hasChecklist(own)) return "Its checklist says how far it is: tick its items.";
  return viewLog(p.log).done.has(id) ? "It's finished." : null;
}
function addTheBar(w: Work, again: boolean, today: ISODate): string {
  const id = addBar(w, today);
  // one occurrence's progress is its own
  if (again) setAgain(w, true);
  return id;
}

// ───────────────────────── its name's line, and the three numbers under it ─────────────────────────

export type Kind = "Task" | "Project" | "Group" | "Reminder" | "Event" | "Marker";
export type Tone = "now" | "plan" | "done" | "open" | "late";
/** Where it stands: a word in its colour, and the rest. */
export interface State {
  tone: Tone;
  word: string;
  text: string;
}
const inDays = (d: ISODate, today: ISODate) => (d === today ? "today" : d === addDays(today, 1) ? "tomorrow" : d === addDays(today, -1) ? "yesterday" : formatShort(d));
/** "Mon 10:30" within the week, else "Dec 14 10:30". */
export const shortTime = (date: ISODate, start: number | null, today: ISODate) =>
  `${date === today ? "Today" : date > today && date <= addDays(today, 6) ? WEEKDAY_SHORT[weekdayIndex(date)] : formatShort(date)}${start === null ? "" : ` ${toClock(start)}`}`;

export type ShownBlock = { date: ISODate; start: number; end: number; status?: string };
export function stateOf(t: Pick<TaskDetails, "done" | "blocks" | "tick" | "w">, block: ShownBlock | undefined, today: ISODate, nowMin: number): State {
  if (block) {
    const long = fmtH((block.end - block.start) / 60);
    const at = `${inDays(block.date, today)} ${toClock(block.start)}–${toClock(block.end)}`;
    if (block.status) return { tone: block.status === "skipped" ? "open" : "done", word: block.status === "partial" ? "Partly done" : block.status === "skipped" ? "Skipped" : "Done", text: `${at} · ${long}` };
    if (block.date === today && block.start <= nowMin && nowMin < block.end) return { tone: "now", word: "Now", text: `${toClock(block.start)}–${toClock(block.end)} · ${fmtH((block.end - nowMin) / 60)} left` };
    if (block.date < today || (block.date === today && block.end <= nowMin)) return { tone: "late", word: "Over", text: `${at} · not checked in` };
    return { tone: "plan", word: "Planned", text: `${at} · ${long}` };
  }
  if (t.done) return { tone: "done", word: "Finished", text: "" };
  if (t.tick) return t.tick.on ? { tone: "done", word: "Done", text: "for today" } : { tone: "open", word: "Open", text: "ticked off in Today" };
  const next = t.blocks[0];
  return { tone: "open", word: "Open", text: next ? `next ${next.rough ? `in the week of ${formatShort(next.date)}` : `${shortTime(next.date, next.start, today).replace(/^Today/, "today")}`}` : "not planned anywhere ahead" };
}

export interface HeadFact {
  text: string;
  under: string;
  /** its bar: the project's colour, the deadline's red, ahead, behind, or plain */
  tone: "own" | "due" | "good" | "warn" | "plain";
}
/** "6 days" until a date, and what it is. */
export function daysTo(date: ISODate, today: ISODate, ahead: string, past: string): HeadFact {
  const n = date >= today ? daysBetweenInclusive(today, date) - 1 : -(daysBetweenInclusive(date, today) - 1);
  if (n < 0) return { text: `${-n} ${n === -1 ? "day" : "days"} ago`, under: past, tone: "warn" };
  return { text: n === 0 ? "today" : n === 1 ? "tomorrow" : `${n} days`, under: n > 1 ? `until ${ahead}` : ahead, tone: "due" };
}
export function taskFacts(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], t: TaskDetails, id: string, today: ISODate): HeadFact[] {
  const out: HeadFact[] = [];
  const b = sched?.buckets.find((x) => x.id === id);
  const logged = viewLog(log).actuals.reduce((s, a) => s + (a.workId === id ? a.hours : 0), 0);
  const length = b?.mode === "fixed" ? b.demand : t.hours;
  if (t.isParent) {
    const parts = partsOfProject(inputs, log, id);
    const all = parts.reduce((s, p) => s + p.hours, 0);
    const left = parts.reduce((s, p) => s + p.hours * (1 - (p.done ? 1 : (p.percent ?? 0) / 100)), 0);
    if (all > 0) out.push({ text: fmtH(t.done ? 0 : left), under: `left of ${fmtH(all)}`, tone: "own" });
  } else if (t.done) out.push({ text: logged > 0 ? fmtLogged(logged) : "–", under: "spent on it", tone: "own" });
  else if (t.w?.noLength) out.push({ text: fmtLogged(logged), under: "worked, no length", tone: "own" });
  else if (length) out.push({ text: fmtLogged(Math.max(0, length - logged)), under: `left of ${fmtH(length)}`, tone: "own" });
  const day = t.w?.setTime?.date;
  const due = b?.deadline ?? t.w?.deadline;
  if (day) out.push(daysTo(day, today, "it happens", "its day"));
  else if (due && !t.done) out.push(daysTo(due, today, "it’s due", "it was due"));
  const pace = t.generated || t.done ? null : paceOf(inputs, log, id);
  const last = t.blocks.findLast((x) => x.start !== null || x.rough);
  if (pace?.state) out.push({ text: pace.state === "on" ? "on pace" : `${pace.short.replace(/^[+−]/, "")} ${pace.state === "behind" ? "late" : "early"}`, under: "at this pace", tone: pace.state === "behind" ? "warn" : "good" });
  else if (last && !t.done) out.push({ text: last.rough ? formatShort(last.date) : dayLabel(last.date, today), under: "planned to be done", tone: "plain" });
  return out.slice(0, 3);
}

// ───────────────────────── the days ahead, as squares ─────────────────────────

export interface DaySquare {
  date: ISODate;
  today: boolean;
  has: boolean;
  due: boolean;
  /** "Mon Dec 14: 2h" */
  says: string;
}
/** From today to where it ends (at least a week, at most five): the days with time for it, and its last day. */
export function daySquares(blocks: Pick<PlannedBlock, "date" | "start" | "end" | "hours">[], due: ISODate | undefined, today: ISODate): DaySquare[] {
  const last = [due, blocks.at(-1)?.date].filter((d): d is ISODate => !!d && d >= today).sort().at(-1) ?? today;
  const n = Math.min(35, Math.max(7, daysBetweenInclusive(today, last)));
  const hours = new Map<ISODate, number>();
  for (const b of blocks) hours.set(b.date, (hours.get(b.date) ?? 0) + (b.start !== null && b.end !== null ? (b.end - b.start) / 60 : (b.hours ?? 0)));
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i);
    const h = hours.get(date);
    return { date, today: i === 0, has: h !== undefined, due: date === due, says: `${dayLabel(date, today)}${h ? `: ${fmtH(h)}` : ""}${date === due ? ", due" : ""}` };
  });
}

// ───────────────────────── the buttons ─────────────────────────

/** One of the head's buttons. `off`: it can't be used now, and its word says why; it stays where it is. */
export interface Act {
  id: "start" | "done" | "partly" | "skip" | "time";
  label: string;
  /** under it: what it acts on, or why it can't */
  word: string;
  off?: boolean;
  title?: string;
  keys?: string;
  run?: () => void;
  /** it is on: the timer running on this */
  on?: boolean;
}
/** A line of ⋯. */
export interface MenuAct {
  label: string;
  title?: string;
  keys?: string;
  danger?: boolean;
  /** why it can't be used now */
  why?: string;
  run?: () => void;
}
export const off = (id: Act["id"], label: string, why: string): Act => ({ id, label, word: why, off: true });

/** What is running on this task: the timer, or a pomodoro. */
export function runningOn(run: PomodoroRun | null, log: LogEntry[], id: string, now: number): { how: "timer" | "pomodoro"; paused: boolean } | null {
  if (!run) return null;
  if (run.timer) {
    const v = timerView(run, log, now);
    return v?.state === "going" && v.on.some((x) => x.id === id) ? { how: "timer", paused: v.paused } : null;
  }
  if (run.workId !== id) return null;
  const s = runState(run, now);
  return s.phase === "over" ? null : { how: "pomodoro", paused: s.paused };
}

/** The five of a task, a project or a reminder. `given`: what can be done to the picked block (blocks.ts). */
export function taskActs(p: {
  t: Pick<TaskDetails, "done" | "summed" | "isParent" | "hasParts" | "tick" | "w">;
  block: ShownBlock | undefined;
  given: BlockAction[] | undefined;
  running: ReturnType<typeof runningOn>;
  /** the timer may be used today; else Start is a pomodoro */
  timer: boolean;
  command: (id: string) => void;
  finish: () => void;
  tick: () => void;
  /** opens what sets its time with no block picked; null: there is nothing to set */
  pickTime: (() => void) | null;
}): Act[] {
  const { t, block, given, running } = p;
  const has = (label: string) => given?.find((a) => a.of === "block" && a.label === label);
  const undo = given?.find((a) => a.label.startsWith("Undo “") || a.label.startsWith('Undo "'));
  const from = (id: Act["id"], a: BlockAction): Act => ({ id, label: a.label, word: "block", title: a.title, keys: a.keys, run: a.run });
  const no = t.tick ? "ticked whole" : block?.status ? `it’s ${block.status === "partial" ? "partly done" : block.status}` : t.done ? "it’s finished" : t.isParent ? "pick a part" : block ? "planned by week" : "no block picked";
  const start: Act = running
    ? { id: "start", label: running.paused ? "Go on" : "Pause", word: running.how, on: true, run: () => p.command(running.how === "timer" ? "timer-pause" : "pomodoro-pause"), keys: running.how === "timer" ? "cmd:timer-pause" : "cmd:pomodoro-pause" }
    : t.done
      ? off("start", "Start", "it’s finished")
      : t.tick
        ? off("start", "Start", "not timed")
        : t.hasParts
          ? off("start", "Start", "pick a part")
          : t.summed
            ? off("start", "Start", "too far ahead")
            : p.timer
              ? { id: "start", label: "Start", word: "timer", title: "Start the timer on this", keys: "cmd:timer-start", run: () => p.command("timer-start") }
              : { id: "start", label: "Start", word: "pomodoro", title: "Focus and rest, with its time filled in: what's left of its block, or its next block's length", keys: "cmd:pomodoro-start", run: () => p.command("pomodoro-start") };
  const done: Act = t.tick
    ? { id: "done", label: t.tick.on ? "Undo" : "Done", word: "today", title: t.tick.does, keys: "cmd:task-done-today", run: p.tick }
    : undo
      ? { ...from("done", undo), label: "Undo", word: block?.status === "partial" ? "partly done" : (block?.status ?? "done") }
      : has("Done")
        ? from("done", has("Done")!)
        : t.summed
          ? off("done", "Done", "planned by week")
          : { id: "done", label: t.done ? "Reopen" : "Done", word: t.isParent ? "all of it" : "whole task", title: t.done ? "It isn't finished after all" : "The whole task is finished", keys: "cmd:task-done", run: p.finish };
  const time = has("Time…");
  return [
    start,
    done,
    has("Partly…") ? from("partly", has("Partly…")!) : off("partly", "Partly…", no),
    has("Skip") ? from("skip", has("Skip")!) : off("skip", "Skip", t.tick ? "leave it" : no),
    time ? from("time", time) : p.pickTime && !block?.status ? { id: "time", label: "Time…", word: t.tick ? "its day" : t.isParent ? "its deadline" : t.w?.setTime ? "its time" : "pick one", title: "When it happens", run: p.pickTime } : off("time", "Time…", no),
  ];
}
/** What a picked block can have done besides the five: always the same three, grey when they can't. */
export function blockMenu(given: BlockAction[] | undefined, block: ShownBlock | undefined): MenuAct[] {
  return ["+30m", "−15m", "Unfix"].map((label): MenuAct => {
    const a = given?.find((x) => x.of === "block" && x.label === label);
    if (a) return { label: label === "Unfix" ? "Unfix this block" : `This block ${label}`, title: a.title, keys: a.keys, run: a.run };
    const why = !block ? "no block picked" : block.status ? "it’s checked in" : label === "Unfix" ? "it isn’t fixed" : label === "−15m" && given?.some((x) => x.label === "+30m") ? "15m is the least" : "it’s over";
    return { label: label === "Unfix" ? "Unfix this block" : `This block ${label}`, why };
  });
}

/** Black or white, whichever reads better on a colour (WCAG). */
export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#0a0d12";
  const full = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.19 ? "#0a0d12" : "#ffffff";
}

// ───────────────────────── what it waits for, and what waits for it ─────────────────────────

export interface Linked {
  id: string;
  name: string;
  color: string;
  done: boolean;
}
export function linksOf(inputs: PlanInput, log: LogEntry[], id: string): { before: Linked[]; after: Linked[] } {
  const { done } = viewLog(log);
  const of = (w: Work): Linked => ({ id: w.id, name: w.name || "unnamed", color: w.color, done: done.has(w.id) });
  const me = inputs.work.find((w) => w.id === id);
  return { before: (me?.after ?? []).flatMap((x) => inputs.work.filter((w) => w.id === x).map(of)), after: inputs.work.filter((w) => w.after?.includes(id)).map(of) };
}

/** The last days with time logged on a task, up to today: two, oldest first. */
export function pastDays(log: LogEntry[], id: string, today: ISODate): { date: ISODate; hours: number }[] {
  const days = new Map<ISODate, number>();
  for (const a of viewLog(log).actuals) if (a.workId === id && a.hours > 0 && a.date <= today) days.set(a.date, (days.get(a.date) ?? 0) + a.hours);
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, hours]) => ({ date, hours }));
}

/** A reminder's three: how often, what it takes, and until when. */
export function reminderFacts(w: Work, inputs: PlanInput, today: ISODate, ticks: Set<string>): HeadFact[] {
  const r = w.repeat;
  const { how, next } = reminderSettings(w, inputs, today, ticks);
  const often: HeadFact = { text: how === "once" ? "once" : how === "weekdays" ? `${r?.weekdays?.length ?? 0} a week` : r?.every === 1 ? "every day" : `every ${r?.every} days`, under: "it comes up", tone: "own" };
  const on: HeadFact | null = next ? { text: next.replace(/^next /, ""), under: "the next one", tone: "plain" } : how === "once" && w.start ? { text: dayLabel(w.start, today), under: "its day", tone: "plain" } : null;
  const until = w.deadline ? daysTo(w.deadline, today, "it stops", "it stopped") : null;
  return [often, on, until].filter((x) => x !== null);
}
