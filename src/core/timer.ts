import { UNSURE } from "./log";
import { CLASSIC, cycleOf, rhythmOf, runState, stopRun, type Period, type PomodoroRun, type Rhythm, type TimerShare } from "./pomodoro";

/**
 * The timer (docs/list-days-plan.md §4): a stretch of work, from Start to Stop, that can go from task to task. It is a
 * pomodoro's run (core/pomodoro.ts) with what was on and since when: the clock, pauses, rests and a computer asleep work the
 * same. What was pressed is kept, never a count. Rests and pauses never count. Pure functions; the run is kept by logic/pomodoro.ts.
 */

const MIN = 60_000;
export type TimerStyle = "open" | "focus";
export type { TimerShare };
type OnEvent = Extract<PomodoroRun["events"][number], { kind: "on" }>;

/** Open-ended: a stretch never gets this long. */
const OPEN: Period = { kind: "focus", minutes: 24 * 60 };
/** `focus`: a pomodoro on the timer, focus and rest over and over. */
const periodsOf = (s: TimerStyle, r: Rhythm = CLASSIC) => (s === "focus" ? cycleOf(r) : [OPEN]);

export function newTimer(o: { id: string; ids: string[]; names: Record<string, string>; style: TimerStyle; rhythm?: Rhythm; date: string; minute: number; now: number }): PomodoroRun {
  return {
    id: o.id,
    workId: o.ids[0] ?? UNSURE,
    name: o.ids.map((x) => o.names[x]).join(", ") || "Not sure yet",
    block: null,
    filled: "",
    date: o.date,
    start: o.minute,
    startedAt: o.now,
    way: o.style === "focus" ? "split" : "whole",
    ...(o.style === "focus" && o.rhythm && { rhythm: o.rhythm }),
    periods: periodsOf(o.style, o.rhythm),
    events: [{ kind: "on", at: o.now, ids: o.ids }],
    timer: { style: o.style, names: o.names },
  };
}

const ons = (run: PomodoroRun) => run.events.filter((e): e is OnEvent => e.kind === "on");
/** What the time goes to now; nothing: not sure yet. */
export const onNow = (run: PomodoroRun): string[] => ons(run).at(-1)?.ids ?? [];
/** Several on: whether each gets all of the time. */
export const bothOn = (run: PomodoroRun): boolean => ons(run).at(-1)?.both === true;
export const isOver = (run: PomodoroRun, now: number) => runState(run, now).phase === "over";

const add = (run: PomodoroRun, ...e: PomodoroRun["events"]): PomodoroRun => ({ ...run, events: [...run.events, ...e] });
const named = (run: PomodoroRun, names: Record<string, string>): PomodoroRun => ({ ...run, timer: { ...run.timer!, names: { ...run.timer!.names, ...names } } });
const label = (run: PomodoroRun): PomodoroRun => ({ ...run, workId: onNow(run)[0] ?? UNSURE, name: onNow(run).map((x) => run.timer!.names[x] ?? "a task").join(", ") || "Not sure yet" });

/** From now on the time goes to these (none: not sure). `credit`: the time not sure of until now was this one's. A paused timer goes on. */
export function switchTo(run: PomodoroRun, now: number, ids: string[], names: Record<string, string> = {}, credit?: string): PomodoroRun {
  const s = runState(run, now);
  if (s.phase === "over") return run;
  const was = onNow(run);
  const same = credit === undefined && was.length === ids.length && was.every((x) => ids.includes(x));
  if (same && !s.paused) return run;
  const both = bothOn(run) && ids.length > 1;
  return label(named(add(run, ...(s.paused ? [{ kind: "resume" as const, at: now }] : []), ...(same ? [] : [{ kind: "on" as const, at: now, ids, ...(both && { both: true as const }), ...(credit !== undefined && { credit }) }])), names));
}
/** One more on, or off again (the last one off: not sure). */
export const toggleOn = (run: PomodoroRun, now: number, id: string, name: string) => switchTo(run, now, onNow(run).includes(id) ? onNow(run).filter((x) => x !== id) : [...onNow(run), id], { [id]: name });
/** How those on now share the time, since they are on together. */
export function setBoth(run: PomodoroRun, both: boolean): PomodoroRun {
  const at = run.events.findLastIndex((e) => e.kind === "on");
  if (at < 0) return run;
  const { kind, at: since, ids, credit } = run.events[at] as OnEvent;
  return { ...run, events: run.events.with(at, { kind, at: since, ids, ...(both && { both: true as const }), ...(credit !== undefined && { credit }) }) };
}

/**
 * A task was ticked. On now: the others still on go on; with none left, the next one starts. Not on, with the time not
 * sure: the time since the last press was its. While another has the time: only ticked, and it's among those to give time to at Stop.
 */
export function tickedOn(run: PomodoroRun, now: number, id: string, name: string, next: { id: string; name: string } | null): PomodoroRun {
  if (isOver(run, now)) return run;
  const on = onNow(run);
  if (on.includes(id)) {
    const rest = on.filter((x) => x !== id);
    return switchTo(run, now, rest.length ? rest : next ? [next.id] : [], next ? { [next.id]: next.name } : {});
  }
  if (!on.length) return switchTo(run, now, [], { [id]: name }, id);
  const seen = run.timer!.seen ?? [];
  return seen.includes(id) ? run : named({ ...run, timer: { ...run.timer!, seen: [...seen, id] } }, { [id]: name });
}

/** The time that went by on a timer that isn't a pomodoro yet, which its first focus can count (ms). */
export function beforeIt(run: PomodoroRun, now: number): number {
  const s = runState(run, now);
  return s.phase === "focus" && run.timer?.style === "open" ? s.periods[s.index].spent : 0;
}
/**
 * The other style, from now on: what went by stays. A pomodoro (`focus`) begins with a focus of its own, or, with
 * `count`, with what went by as part of it: already as long as a focus, and it's time to rest.
 */
export function setStyle(run: PomodoroRun, now: number, style: TimerStyle, rhythm: Rhythm = CLASSIC, count = false): PomodoroRun {
  const s = runState(run, now);
  if (s.phase === "over" || run.timer!.style === style) return run;
  const timer = { ...run.timer!, style };
  if (style === "focus") return { ...add(run, { kind: "periods", at: now, periods: cycleOf(rhythm), from: count ? "stretch" : "here" }), way: "split", rhythm, timer };
  const spent = s.phase === "focus" ? s.periods[s.index].spent / MIN : 0;
  return { ...add(run, { kind: "periods", at: now, periods: [{ kind: "focus", minutes: spent + OPEN.minutes }] }), way: "whole", timer };
}

/** The press a pomodoro began with on a timer that was on, while it can still say whether what went by counts: until its first rest is over, or its lengths change. */
function beginning(run: PomodoroRun, now: number) {
  const at = run.events.findLastIndex((e) => e.kind === "periods" || e.kind === "skip");
  const e = run.events[at];
  if (run.timer?.style !== "focus" || e?.kind !== "periods" || !e.from) return null;
  const s = runState(run, now);
  const before = runState({ ...run, events: run.events.slice(0, at) }, e.at);
  const spent = before.phase === "focus" ? before.periods[before.index].spent : 0;
  return s.phase === "over" || s.index - s.first > 1 || spent < MIN ? null : { at, counts: e.from === "stretch", spent };
}
/** Whether the time before a pomodoro counts for its first focus, and how much it is (ms); null: nothing to say there (any more). */
export function countsBefore(run: PomodoroRun, now: number): { counts: boolean; ms: number } | null {
  const b = beginning(run, now);
  return b && { counts: b.counts, ms: b.spent };
}
/** That changed after the start, as if it had begun so. */
export function setCountsBefore(run: PomodoroRun, now: number, counts: boolean): PomodoroRun {
  const b = beginning(run, now);
  const e = b && run.events[b.at];
  if (!b || b.counts === counts || e?.kind !== "periods") return run;
  return { ...run, events: run.events.with(b.at, { ...e, from: counts ? "stretch" : "here" }) };
}
/** Other lengths for a timer's pomodoro, from the period on now: one already as long is over. */
export function setRhythm(run: PomodoroRun, now: number, rhythm: Rhythm): PomodoroRun {
  const s = runState(run, now);
  if (s.phase === "over" || run.timer?.style !== "focus") return run;
  const was = rhythmOf(run);
  // focuses done or on: which rest comes after is counted from them
  const nth = s.periods.slice(s.first, s.index + 1).filter((p) => p.kind === "focus").length;
  const cycle = cycleOf(rhythm, Math.max(0, nth - 1));
  const long = was.every > 0 && nth % was.every === 0;
  const periods = s.phase === "focus" ? cycle : [{ kind: "rest" as const, minutes: long && rhythm.every ? rhythm.long : rhythm.rest }, ...cycle.slice(2)];
  return { ...add(run, { kind: "periods", at: now, periods }), rhythm };
}

// ---- forgotten

/** After this long without a press it asks whether you still work. */
export const ASK_AFTER = 2 * 60 * MIN;
const lastPress = (run: PomodoroRun) => run.events.reduce((t, e) => Math.max(t, e.at), run.startedAt);
/** When it asks; null while paused or over. */
export function asksAt(run: PomodoroRun, now: number): number | null {
  const s = runState(run, now);
  return s.phase === "over" || s.paused ? null : lastPress(run) + ASK_AFTER;
}
export const asksNow = (run: PomodoroRun, now: number) => (asksAt(run, now) ?? Infinity) <= now;
/** How long since the last press, in minutes. */
export const sincePress = (run: PomodoroRun, now: number) => Math.max(0, Math.floor((now - lastPress(run)) / MIN));
/** Still working: it asks again after as long. */
export const stillOn = (run: PomodoroRun, now: number) => (isOver(run, now) ? run : add(run, { kind: "still", at: now }));
/** Stopped a while ago: this many minutes after the last press. */
export const stopAfter = (run: PomodoroRun, minutes: number, now: number) => stopRun(run, Math.min(now, lastPress(run) + Math.max(0, minutes) * MIN));

// ---- where the time went

export interface Stretch {
  /** what was on; none: not sure */
  ids: string[];
  both: boolean;
  /** when it began on the clock */
  at: number;
  /** worked in it, without pauses and rests */
  ms: number;
}
/** The run as stretches of the same tasks. Worked time only. */
export function stretches(run: PomodoroRun, now: number): Stretch[] {
  const marks = run.events.flatMap((e, i) => (e.kind === "on" ? [{ e, i }] : []));
  /** worked until this event, the events before it done */
  const worked = marks.map(({ e, i }) => runState({ ...run, events: run.events.slice(0, i) }, e.at).focused);
  const all = runState(run, now).focused;
  return marks.map(({ e }, k) => {
    const credit = marks[k + 1]?.e.credit;
    return { ids: !e.ids.length && credit !== undefined ? [credit] : e.ids, both: !!e.both && e.ids.length > 1, at: e.at, ms: Math.max(0, (worked[k + 1] ?? all) - worked[k]) };
  });
}

/** Each task's time (`UNSURE`: nobody's). `also`: the part another task on at the same time counts already. */
export function timeOf(run: PomodoroRun, now: number): Map<string, { ms: number; also: number; at: number }> {
  const out = new Map<string, { ms: number; also: number; at: number }>();
  for (const s of stretches(run, now)) {
    const ids = s.ids.length ? s.ids : [UNSURE];
    ids.forEach((id, i) => {
      const x = out.get(id) ?? { ms: 0, also: 0, at: s.at };
      out.set(id, { ...x, ms: x.ms + (s.both ? s.ms : s.ms / ids.length), also: x.also + (s.both && i ? s.ms : 0) });
    });
  }
  return out;
}
/** Worked in all, each moment once (ms). */
export const workedMs = (run: PomodoroRun, now: number) => runState(run, now).focused;

/** Parts in whole minutes that still add up: the largest remainders get what the rounding left. */
function wholeMinutes(ms: number[], total: number): number[] {
  const out = ms.map((x) => Math.floor(x / MIN + 1e-6));
  const order = ms.map((x, i) => ({ i, r: x / MIN - out[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let left = total - out.reduce((s, x) => s + x, 0), k = 0; left > 0 && order.length; left--, k++) out[order[k % order.length].i]++;
  return out;
}

/** What Stop shows: whole minutes per task that add up to the time worked (a minute two tasks both got counts once). As changed by hand, when it was. */
export function sharesOf(run: PomodoroRun, now: number): TimerShare[] {
  if (run.timer?.shares) return run.timer.shares;
  const t = [...timeOf(run, now)];
  const own = wholeMinutes(t.map(([, x]) => x.ms - x.also), Math.floor(workedMs(run, now) / MIN + 1e-6));
  const out = t.map(([id, x], i): TimerShare => ({ id, minutes: own[i] + Math.round(x.also / MIN), also: Math.round(x.also / MIN) }));
  // a moment on the way to another task isn't worth a line
  const shown = out.filter((x) => x.minutes > 0 || (x.id !== UNSURE && run.timer?.seen?.includes(x.id)));
  for (const id of run.timer?.seen ?? []) if (!shown.some((x) => x.id === id)) shown.push({ id, minutes: 0, also: 0 });
  return shown;
}
/** The stretch's minutes, each once. */
export const totalOf = (shares: TimerShare[]) => shares.reduce((s, x) => s + x.minutes - x.also, 0);

/** `amount` minutes taken off (or, below zero, given to) the others: "not sure" when it's there, else all in proportion. */
function spread(others: TimerShare[], amount: number): TimerShare[] {
  const own = (x: TimerShare) => x.minutes - x.also;
  const out = others.map((x) => ({ ...x }));
  let left = amount;
  const give = (list: TimerShare[]) => {
    const sum = list.reduce((s, x) => s + own(x), 0);
    if (left > 0) {
      const take = Math.min(left, sum);
      const parts = wholeMinutes(list.map((x) => ((own(x) * take) / Math.max(1, sum)) * MIN), take);
      list.forEach((x, i) => (x.minutes -= parts[i]));
      left -= take;
    } else if (left < 0 && list.length) {
      const parts = wholeMinutes(list.map((x) => (sum ? (own(x) * -left) / sum : -left / list.length) * MIN), -left);
      list.forEach((x, i) => (x.minutes += parts[i]));
      left = 0;
    }
  };
  give(out.filter((x) => x.id === UNSURE));
  if (Math.abs(left) > 0) give(out.filter((x) => x.id !== UNSURE));
  return out;
}
/** A task gets this many minutes; the others make up for it, and the whole stays the same. */
export function setShare(shares: TimerShare[], id: string, minutes: number): TimerShare[] {
  const x = shares.find((s) => s.id === id);
  if (!x || shares.length < 2) return shares;
  const to = Math.max(0, Math.min(Math.round(minutes), totalOf(shares) + x.also));
  const also = Math.min(x.also, to);
  const others = spread(shares.filter((s) => s.id !== id), to - also - (x.minutes - x.also));
  return shares.map((s) => (s.id === id ? { id, minutes: to, also } : others.find((o) => o.id === s.id)!));
}
export const addShare = (shares: TimerShare[], id: string): TimerShare[] => (shares.some((s) => s.id === id) ? shares : [...shares, { id, minutes: 0, also: 0 }]);
/** Taken off the list: its time goes to the others. */
export const dropShare = (shares: TimerShare[], id: string): TimerShare[] => (shares.length < 2 ? shares : setShare(shares, id, 0).filter((s) => s.id !== id));
/** The whole stretch was really this long: every part in proportion. */
export function setTotal(shares: TimerShare[], minutes: number): TimerShare[] {
  const was = totalOf(shares);
  const to = Math.max(0, Math.round(minutes));
  const k = was ? to / was : 0;
  const own = wholeMinutes(shares.map((x) => (was ? (x.minutes - x.also) * k : to / shares.length) * MIN), to);
  return shares.map((x, i) => ({ id: x.id, minutes: own[i] + Math.round(x.also * k), also: Math.round(x.also * k) }));
}
