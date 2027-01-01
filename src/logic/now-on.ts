import type { ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { openBlocks, runState, untilFocused, type PomodoroRun, type RunBlock } from "@/core/pomodoro";
import { projectOf } from "@/core/projects";
import { fmtLogged, fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { asksNow } from "@/core/timer";
import { kept } from "./device";
import { listSort, listView } from "./list-day";
import { pomodoroNotifyWanted } from "./pomodoro";
import { rowMarksOf, type RowMarks } from "./steps";
import { numberDay, numberLeft, progressInToday } from "./switches";
import { clockLeft, phaseText, pomodoroNow, type PomodoroNow } from "./pomodoro-view";
import { tick, onTimer, pending, timerState, timerView } from "./timer";
import { checkIn, type CheckingIn } from "./today-checkins";
import { dayAgenda, occurrenceOn } from "./today-rows";

/**
 * What you are on now and how much of it is left (DESIGN.md §8.10): the timer, a pomodoro, or on a Timeline day the
 * block on now. The small window on the desktop shows it, and from the same numbers comes what is told when a task's
 * time for the day, a block or the day's hours are over. Read at one moment; `later` moves it on, so the window counts
 * by itself between one reading and the next.
 */

const MIN = 60_000;
const HOUR = 3_600_000;
/** What ended longer ago than this went by with nobody there (asleep): it isn't told any more. */
const STALE = 90_000;

export interface NowTask {
  id: string;
  name: string;
  /** none when the task is the project */
  project: string | null;
  /** its project's */
  color: string;
  /** worked on it in this stretch (ms) */
  ms: number;
  /** left of its time that day (ms; below zero: over it); null: the day has none for it */
  left: number | null;
  /** it can be ticked from here */
  done: boolean;
  /** how far it is: the ring and the tint (none while Today hides them) */
  marks?: RowMarks;
}
export interface NowOn {
  /** when it was read */
  at: number;
  /** the same while it's the same stretch, or block */
  key: string;
  how: "timer" | "pomodoro" | "block";
  state: "going" | "paused" | "resting";
  /** none: the timer is on and it's not sure for what */
  tasks: NowTask[];
  /** several on: each gets all of the time */
  both: boolean;
  /** worked in the stretch (ms) */
  worked: number;
  /** left of this focus or rest (ms), in a pomodoro */
  period: number | null;
  /** the pomodoro as it was read, to draw */
  pomodoro: PomodoroNow | null;
  /** the whole day, as Today says it: left of a List day's hours (ms; below zero: over them), or still ahead on a Timeline day; and worked, whatever on, with the timer's time */
  day: { left: number; worked: number; list: boolean } | null;
  /** when the block ends, and that in words; Timeline days only */
  ends: { at: number; clock: string } | null;
  /** how long until the time today of the one task on is used up, rests included (ms); none for a task with no length of its own, or over it */
  over: number | null;
  /** when it began, for a block with no timer */
  began: { at: number; clock: string } | null;
  /** it asks whether you still work */
  asks: boolean;
  /** what comes after it today: the next of a List day's list and its time, or the next block and when it starts */
  next: { name: string; color: string; when: string } | null;
}

interface Planned {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
}
const two = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date): ISODate => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** A day's minute as a moment. */
const momentOf = (date: ISODate, minute: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 0, minute).getTime();
};
const clockAt = (now: number) => {
  const d = new Date(now);
  return { today: dayOf(d), minute: d.getHours() * 60 + d.getMinutes() };
};
const isList = (sched: Schedule | null, date: ISODate) => !!sched?.days.find((d) => d.date === date)?.list;
/** A Timeline day's blocks not checked in; a List day has none. */
const blocksOf = (c: Planned, date: ISODate) => (isList(c.sched, date) ? [] : openBlocks(c.sched, viewLog(c.log), date));
const nameOf = (c: Planned, id: string) => c.sched?.buckets.find((b) => b.id === id)?.name ?? c.inputs.work.find((w) => w.id === id)?.name ?? "a task";

function about(c: Planned, id: string, name = nameOf(c, id)): Pick<NowTask, "id" | "name" | "project" | "color" | "marks"> {
  const b = c.sched?.buckets.find((x) => x.id === id);
  const p = projectOf(c.inputs.work, id) ?? projectOf(c.inputs.work, id.split("@")[0]);
  const marks = progressInToday.on() ? rowMarksOf(c.inputs, c.sched, c.log)(id) : null;
  return { id, name, ...(marks && { marks }), project: p && p.id !== id && p.id !== id.split("@")[0] ? p.name : null, color: p?.color ?? b?.color ?? "#64748b" };
}

/** A List day as it stands with the timer's time: its rows, and what's left of its hours. */
function listNow(c: Planned, run: PomodoroRun | null, date: ISODate, now: number) {
  const timer = onTimer(run, c.log, date, now);
  const v = listView(c.inputs, c.sched, c.log, date, clockAt(now).minute, listSort(), timer);
  if (!v) return null;
  const rowOf = (id: string) => [...v.rows, ...v.waiting].find((t) => t.workId === id || t.workId === occurrenceOn(c.sched, id, date));
  return { v, rowOf, leftOf: (id: string) => (rowOf(id)?.left ? rowOf(id)!.left * HOUR - (timer?.of.get(id) ?? 0) * HOUR : null) };
}

/** The whole day, the numbers of Today's own summary. */
function dayNow(c: Planned, run: PomodoroRun | null, date: ISODate, now: number, list = listNow(c, run, date, now)): NowOn["day"] {
  if (list) return { left: (list.v.of - list.v.worked) * HOUR, worked: list.v.worked * HOUR, list: true };
  if (!c.sched) return null;
  const { today, minute } = clockAt(now);
  const { o } = dayAgenda(c.inputs, c.sched, c.log, date, date === today ? minute : null, today, pending(run, c.log, date, now)?.hours);
  return { left: o.ahead * HOUR, worked: o.done * HOUR, list: false };
}

/** What comes after what is on. */
function nextUp(c: Planned, on: string[], list: ReturnType<typeof listNow>, date: ISODate, minute: number): NowOn["next"] {
  if (list) {
    const t = list.v.rows.find((x) => x.left > 0 && !on.includes(x.workId));
    return t ? { name: t.name, color: t.color, when: fmtLogged(t.left) } : null;
  }
  const b = blocksOf(c, date).find((x) => x.block.start > minute && !on.includes(x.workId));
  return b ? { name: nameOf(c, b.workId), color: about(c, b.workId).color, when: toClock(b.block.start) } : null;
}

/** What you're on, null when nothing is on. */
export function nowOn(c: Planned, run: PomodoroRun | null, now: number): NowOn | null {
  const { today, minute } = clockAt(now);
  const blocks = blocksOf(c, today);
  const blockNow = (id?: string) => blocks.find((b) => (id === undefined || b.workId === id) && b.block.start <= minute && minute < b.block.end);
  const endOf = (b: RunBlock | undefined) => (b ? { at: momentOf(b.date, b.end), clock: toClock(b.end) } : null);

  if (run?.timer && timerState(run, c.log, now) === "going") {
    const v = timerView(run, c.log, now)!;
    const list = listNow(c, run, run.date, now);
    const only = v.on.length === 1 ? list?.rowOf(v.on[0].id) : undefined;
    const left = only && !only.noLength ? list!.leftOf(v.on[0].id) : null;
    return {
      at: now,
      key: run.id,
      how: "timer",
      state: v.paused ? "paused" : v.resting ? "resting" : "going",
      tasks: v.on.map((x) => ({ ...about(c, x.id, x.name), ms: x.ms, left: list?.leftOf(x.id) ?? null, done: !!(list ? list.rowOf(x.id) : blockNow(x.id)) })),
      both: v.both,
      worked: v.worked,
      period: v.style === "focus" ? v.left : null,
      pomodoro: pomodoroNow(run, runState(run, now)),
      day: dayNow(c, run, run.date, now, list),
      ends: endOf(v.on.map((x) => blockNow(x.id)).find((b) => b)?.block),
      over: left === null || left <= 0 ? null : v.style === "focus" ? untilFocused(runState(run, now), left) : left,
      began: null,
      asks: asksNow(run, now),
      next: nextUp(c, v.on.map((x) => x.id), list, today, minute),
    };
  }
  if (run && !run.timer) {
    const s = runState(run, now);
    if (s.phase !== "over")
      return { at: now, key: run.id, how: "pomodoro", state: s.paused ? "paused" : s.phase === "rest" ? "resting" : "going", tasks: [{ ...about(c, run.workId, run.name), ms: s.focused, left: null, done: s.focused >= MIN }], both: false, worked: s.focused, period: s.left, pomodoro: pomodoroNow(run, s), day: null, ends: null, over: null, began: null, asks: false, next: nextUp(c, [run.workId], null, today, minute) };
  }
  const b = blockNow();
  if (!b) return null;
  return { at: now, key: `${b.workId}|${b.block.date}|${b.block.start}`, how: "block", state: "going", tasks: [{ ...about(c, b.workId), ms: 0, left: null, done: true }], both: false, worked: 0, period: null, pomodoro: null, day: dayNow(c, null, today, now, null), ends: endOf(b.block), over: null, began: { at: momentOf(b.block.date, b.block.start), clock: toClock(b.block.start) }, asks: false, next: nextUp(c, [b.workId], null, today, minute) };
}

/** The same at a later moment, as long as nothing was pressed: up to the end of the focus or rest on now. */
export function later(n: NowOn, now: number): NowOn {
  const went = n.state === "paused" ? 0 : Math.max(0, Math.min(now - n.at, n.period ?? Infinity));
  const worked = n.state === "going" && n.how !== "block" ? went : 0;
  const each = n.both ? worked : worked / Math.max(1, n.tasks.length);
  return {
    ...n,
    at: now,
    tasks: n.tasks.map((t) => ({ ...t, ms: t.ms + each, left: t.left === null ? null : t.left - each })),
    worked: n.worked + worked,
    over: n.over === null || n.over <= went ? null : n.over - went,
    period: n.period === null ? null : n.period - went,
    day: n.day && { ...n.day, left: n.day.left - (n.day.list ? worked : 0), worked: n.day.worked + worked },
  };
}

/** "0:07", "12:34", "1:02:03" */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
const leftText = (ms: number, of: string) => (ms > -MIN / 2 ? `${fmtLogged(Math.max(0, ms) / HOUR)} left ${of}` : `${fmtLogged(-ms / HOUR)} over ${of}`);
const dayText = (d: NonNullable<NowOn["day"]>) => (d.list ? leftText(d.left, "of the day") : `${fmtMin(Math.round(d.left / MIN))} ahead today`);

/** "Ends at 10:30": when the task's time today is used up, if you go on (user, 1 Jan 2027); it moves on while paused. Never the day's: that isn't an hour anyone means. */
export const endsText = (n: NowOn): string | null => (n.over === null ? null : `Ends at ${toClock(clockAt(n.at + n.over).minute)}`);

/** What the large number is: of the task on now or of the whole day, and what's left of it or worked (user, 31 Dec 2026). */
export interface Shown {
  day: boolean;
  left: boolean;
}
/** The four, in the order a press goes round them. */
const ROUND: Shown[] = [{ day: false, left: true }, { day: false, left: false }, { day: true, left: true }, { day: true, left: false }];
const same = (a: Shown, b: Shown) => a.day === b.day && a.left === b.left;
/** Those there are now: a task may have no time today, and a pomodoro keeps its own countdown. */
function shownNow(n: NowOn): Shown[] {
  if (n.pomodoro) return [];
  const part = n.tasks.length === 1 && n.tasks[0].left !== null;
  return ROUND.filter((s) => (s.day ? !!n.day : s.left ? part || !!n.ends : n.how === "timer" || !!n.began));
}
/** The one shown: the one asked for, else the nearest there is. */
const nearest = (n: NowOn, want: Shown): Shown => shownNow(n).find((s) => same(s, want)) ?? shownNow(n).find((s) => s.day === want.day) ?? shownNow(n)[0] ?? { day: false, left: false };
/** The next one round. */
export function turned(n: NowOn, want: Shown): Shown {
  const all = shownNow(n);
  return all[(all.findIndex((s) => same(s, nearest(n, want))) + 1) % all.length] ?? want;
}
/** What is kept on this device, and a press on the number. */
export const shownWanted = (): Shown => ({ day: numberDay.on(), left: numberLeft.on() });
export function turnNumber(n: NowOn | null) {
  const want = shownWanted();
  // (nothing on: all four are to choose from)
  const to = n ? turned(n, want) : ROUND[(ROUND.findIndex((s) => same(s, want)) + 1) % 4];
  numberDay.set(to.day);
  numberLeft.set(to.left);
}
export const shownText = (s: Shown) => `${s.left ? "what's left" : "the time worked"}, ${s.day ? "of the whole day" : "on this task"}`;
/**
 * What the timer's card and the small window say: the clock, what it counts, and the rest. `want`: what the large number
 * is of, the same on both kinds of day; `turns`: there are others, so a press can turn it. A pomodoro keeps its own countdown.
 */
export function nowText(n: NowOn, want: Shown = ROUND[0]): { clock: string; says: string; left: string[]; over: boolean; turns: boolean } {
  const is = nearest(n, want);
  const turns = shownNow(n).length > 1;
  const paused = n.state === "paused" ? ", paused" : "";
  const min = (ms: number) => fmtMin(Math.floor(ms / MIN));
  const lines = (...x: (string | false | null)[]) => x.filter((y) => typeof y === "string");
  const block = n.ends && { left: n.ends.at - n.at, until: `until ${n.ends.clock}` };
  const blockLeft = block && `${fmtMin(Math.ceil(block.left / MIN))} left${n.how === "block" ? "" : " of the block"}, ${block.until}`;
  // the task's time today, or its block's end
  const part = n.tasks.length === 1 ? n.tasks[0].left : null;
  const onTask = n.how === "block" ? (n.began ? n.at - n.began.at : 0) : n.tasks.length === 1 ? n.tasks[0].ms : n.worked;
  if (n.pomodoro)
    return { turns, over: false, clock: clockLeft(n.period ?? 0), says: n.state === "paused" ? "paused" : phaseText(n.pomodoro).toLowerCase(), left: lines(n.how === "pomodoro" && `${min(n.worked)} worked`, part !== null && leftText(part, "today"), !!n.day?.list && dayText(n.day), n.how === "timer" && blockLeft) };
  if (is.day && n.day) {
    const { list } = n.day;
    const [left, worked] = [Math.round(n.day.left), Math.round(n.day.worked)];
    const over = list && left <= -1000;
    const task = part !== null ? leftText(part, part > -MIN / 2 ? "of this task" : "on this task") : blockLeft;
    return is.left
      ? { turns, over, clock: over ? clockText(-left) : clockLeft(Math.max(0, left)), says: `${over ? "over today's hours" : list ? "left of the day" : "ahead today"}${paused}`, left: lines(`${fmtLogged(worked / HOUR)} worked today`, task) }
      : { turns, over: false, clock: clockText(worked), says: `worked today${paused}`, left: lines(dayText(n.day), task) };
  }
  if (is.left) {
    const ms = Math.round(part ?? block?.left ?? 0);
    const over = ms <= -1000;
    return { turns, over, clock: over ? clockText(-ms) : clockLeft(Math.max(0, ms)), says: `${over ? "over" : "left"}${part !== null ? " today" : `, ${block?.until}`}${paused}`, left: lines(n.how !== "block" && `${min(onTask)} worked`, n.day && dayText(n.day)) };
  }
  // (the time on that task: the stretch may have begun on another)
  return { turns, over: false, clock: clockText(onTask), says: n.how === "block" ? `since ${n.began?.clock}` : n.state === "paused" ? "paused" : "worked", left: lines(part !== null && leftText(part, "today"), blockLeft, n.day && dayText(n.day)) };
}

/** Ticks what's on, as Today does: its part of a List day, or its block. */
export function doneNow(p: Omit<CheckingIn, "date" | "today" | "now">, run: PomodoroRun | null, id: string, now: number) {
  const { today, minute } = clockAt(now);
  const date = run?.timer && timerState(run, p.log, now) === "going" ? run.date : today;
  const at = { ...p, date, today, now: minute };
  if (isList(p.sched, date)) {
    const t = listNow(p, run, date, now)?.rowOf(id);
    if (t) tick(at, t, (x) => nameOf(p, x));
    return;
  }
  const b = blocksOf(p, today).find((x) => x.workId === id && x.block.start <= minute && minute < x.block.end)?.block;
  if (b) checkIn(at, id, (b.parts ?? [b]).map((x) => ({ start: x.start, end: x.end, hours: (x.end - x.start) / 60 })), "done");
}

/** Stopped with time whose place is still to be said, which only the app asks. */
export const toSettle = (run: PomodoroRun | null, log: LogEntry[], now: number) => !!run && !run.logged && (run.timer ? timerState(run, log, now) === "stopped" : runState(run, now).phase === "over");

// ---- told when it's over

export interface Told {
  /** what it is about, so it is told once */
  key: string;
  title: string;
  body: string;
}
/** Blocks that end at this minute with nothing of the same task right after, and that no pomodoro tells of itself. */
export function endingAt(c: Planned, run: PomodoroRun | null, date: ISODate, minute: number): { workId: string; block: RunBlock }[] {
  const all = blocksOf(c, date);
  return all.filter(
    (b) =>
      b.block.end === minute &&
      !all.some((x) => x.workId === b.workId && x.block.start === b.block.end) &&
      !(run && !run.timer && run.workId === b.workId && run.block?.start === b.block.start && pomodoroNotifyWanted()),
  );
}
/** What just ended, to tell once each, and when to look again (null: nothing ahead today). */
export function justOver(c: Planned, run: PomodoroRun | null, now: number): { tell: Told[]; next: number | null } {
  const tell: Told[] = [];
  const ahead: number[] = [];
  const { today, minute } = clockAt(now);
  const n = nowOn(c, run, now);
  if (n && n.how !== "block" && n.period !== null && n.state !== "paused") ahead.push(now + n.period);
  if (n?.how === "timer" && run && n.day?.list) {
    const list = listNow(c, run, run.date, now)!;
    const share = n.both ? 1 : Math.max(1, n.tasks.length);
    /** over for this long (ms); not yet: when it will be */
    const over = (left: number, each: number) => {
      if (left > 0.5 && n.state === "going") ahead.push(now + left * each);
      return left <= 0.5 && -left * each < STALE;
    };
    const others = list.v.rows.filter((t) => t.left > 0 && !n.tasks.some((x) => x.id === t.workId));
    const next = others[0] ? ` Next: ${others[0].name}, ${fmtLogged(others[0].left)}.` : "";
    const day = over(n.day.left, 1);
    if (day) tell.push({ key: `${run.date}|day|${Math.round(list.v.of * 60)}`, title: "Today's hours are done", body: `${fmtLogged(list.v.worked)} worked${n.tasks.length ? `, the last on “${n.tasks.map((t) => t.name).join("” and “")}”` : ""}.` });
    for (const t of n.tasks) {
      const row = list.rowOf(t.id);
      if (t.left === null || !row || !over(t.left, share)) continue;
      // (with the day's hours over in the same moment, one notification says it)
      tell.push({ key: `${run.date}|part|${t.id}|${Math.round((row.done + row.left) * 60)}`, title: `Time's up for today: ${t.name}`, body: `Its ${fmtLogged(row.done + row.left)} of the day are done.${next}` });
    }
  }
  for (const { block } of blocksOf(c, today)) {
    const at = momentOf(today, block.end);
    if (at > now) ahead.push(at);
  }
  // the last minutes', for a page that was slow to look
  for (const m of [minute - 1, minute].filter((x) => now - momentOf(today, x) < STALE))
    for (const { workId, block } of endingAt(c, run, today, m)) {
      const then = blocksOf(c, today).find((x) => x.block.start >= block.end);
      const says = !then ? "" : then.block.start === block.end ? ` Now: ${nameOf(c, then.workId)}, until ${toClock(then.block.end)}.` : ` Next: ${nameOf(c, then.workId)}, ${toClock(then.block.start)}–${toClock(then.block.end)}.`;
      tell.push({ key: `${today}|block|${workId}|${block.start}|${block.end}`, title: `Its block is over: ${nameOf(c, workId)}`, body: `${toClock(block.start)}–${toClock(block.end)}.${says}` });
    }
  return { tell, next: ahead.length ? Math.min(...ahead) : null };
}

const TOLD_KEY = "shed.told";
/** Those not told before on this device, now told. The day's hours and a task's part over together: only the day's shows. */
export function toTell(all: Told[]): Told[] {
  let before: string[] = [];
  try {
    const v = JSON.parse(kept.get(TOLD_KEY) ?? "[]");
    if (Array.isArray(v)) before = v.filter((x): x is string => typeof x === "string");
  } catch {
    // unreadable: as if nothing was told
  }
  const fresh = all.filter((t) => !before.includes(t.key));
  if (!fresh.length) return [];
  try {
    kept.set(TOLD_KEY, JSON.stringify([...before, ...fresh.map((t) => t.key)].slice(-40)));
  } catch {
    // no storage: it may be told again
  }
  return fresh.some((t) => t.key.includes("|day|")) ? fresh.filter((t) => !t.key.includes("|part|")) : fresh;
}
