import type { ISODate } from "./dates";
import { originOf, toClock, toMinutes, withCommutes } from "./events";
import { blocksOf, dayHours, fixBlock, growTask, laterToday } from "./fixed";
import type { LogEntry } from "./log";
import { readTime } from "./quick-time";
import { formatHours } from "./text-format";
import { readLength } from "./time-math";
import { summedOccurrence, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { taskHours } from "./set-time";
import { fixedSpans, minutesOf } from "./slots";

/**
 * One block's day, start and length changed by hand (22 Dec 2026): "30m more", "until 15:00", a dragged edge, Time….
 * It is the block that changes, not the task: longer takes the time from the task's later blocks (with none left, the
 * task grows), shorter gives it to a later day. Nothing here plans: the block goes back into the plan as a fixed one
 * (fixed.ts), and the next plan works around it. What the longer block runs into is asked before it moves
 * (`nextObstacle`, `pushObstacle`); what shed planned itself just makes room.
 */
export interface BlockAt {
  date: ISODate;
  /** minutes since midnight */
  start: number;
  end: number;
}

const STEP = 15;
export const MIN_BLOCK = 15;

const lengthText = (m: number) => formatHours(m / 60);

/**
 * A typed change to a block's length: a change ("+30m", "-15m", "30m more", "15m shorter"), a new end ("until 15:00",
 * "until noon") or a new length ("1h30"). In whole quarter hours, as the plan is.
 */
export function readBlockLength(text: string, b: Pick<BlockAt, "start" | "end">, now = b.start): { ok: true; minutes: number; how: "change" | "end" | "length" } | { ok: false; error: string } {
  const t = text.trim().toLowerCase().replace(/−/g, "-");
  const hint = "Type a change (+30m, -15m), a length (1h30) or an end (until 15:00).";
  if (!t) return { ok: false, error: hint };
  const len = b.end - b.start;
  const end = t.match(/^(?:until|till|til)\s+(.+)$/);
  let minutes: number;
  let how: "change" | "end" | "length";
  if (end) {
    const at = /^(?:midnight|24:00|00:00)$/.test(end[1]) ? "24:00" : readTime(end[1], now);
    if (!at) return { ok: false, error: `Can't read “${end[1]}” as a time.` };
    minutes = toMinutes(at) - b.start;
    how = "end";
    if (minutes <= 0) return { ok: false, error: `It starts at ${toClock(b.start)}: the end must be after that.` };
  } else {
    const sign = t.match(/^([+-])\s*(.+)$/);
    const word = t.match(/^(.+?)\s+(more|longer|less|shorter)$/);
    const amount = sign?.[2] ?? word?.[1];
    const r = readLength(amount ?? t, "m", ["m", "h"]);
    if (!r.ok) return { ok: false, error: hint };
    how = amount ? "change" : "length";
    const by = sign ? (sign[1] === "-" ? -1 : 1) : word ? (/less|shorter/.test(word[2]) ? -1 : 1) : 0;
    minutes = how === "change" ? len + by * r.minutes : r.minutes;
  }
  minutes = Math.round(minutes / STEP) * STEP;
  if (minutes < MIN_BLOCK) return { ok: false, error: how === "change" ? `That leaves nothing of it: it's ${lengthText(len)} long.` : "A block is at least 15m." };
  if (b.start + minutes > 24 * 60) return { ok: false, error: "That runs past midnight." };
  return { ok: true, minutes, how };
}

/** Text that is about the block and not the task: a change or an end ("+30m", "until 15:00"), not a plain length. */
export const isBlockChange = (text: string) => /^(?:[+−-]\s*\d|(?:until|till|til)\s+\S)/i.test(text.trim()) || /\d.*\s(?:more|longer|less|shorter)$/i.test(text.trim());

export interface LengthEffect {
  /** the whole task is this block (a task at a set time): its length is the task's */
  whole: boolean;
  /** hours the task grows by: longer, and no later block to take them from */
  grows: number;
  /** made shorter on the last day it can be done: what's cut off has no later day */
  last: null | {
    /** hours cut off */
    hours: number;
    /** how many of them still fit that day */
    fits: number;
    /** it's due that day (else its time ends there) */
    due: boolean;
  };
}

/** What a new length does to the task (the block's day unchanged). */
export function lengthEffect(d: PlanInput, sched: Schedule | null, shown: string, from: BlockAt, to: BlockAt, now?: { date: ISODate; minute: number }): LengthEffect {
  const none = { whole: false, grows: 0, last: null };
  const b = sched?.buckets.find((x) => x.id === shown);
  if (d.work.find((w) => w.id === shown)?.setTime?.start) return { ...none, whole: true };
  const by = (to.end - to.start - (from.end - from.start)) / 60;
  if (!sched || !b || b.summed || b.mode !== "fixed" || Math.abs(by) < 1e-6) return none;
  const minute = now?.date === from.date ? now.minute : undefined;
  if (by > 0) {
    const own = blocksOf(sched, shown, from.date).reduce((s, x) => s + (x.pinned && x.start >= from.end && x.start < to.end ? (x.end - x.start) / 60 : 0), 0);
    const later = own + laterToday(sched, shown, from.date, from.end, minute) + sched.days.reduce((s, x) => s + (x.date > from.date ? dayHours(sched, shown, x.date) : 0), 0);
    return { ...none, grows: Math.max(0, Math.round((by - later - b.shortfall) * 4) / 4) };
  }
  const lastDay = [b.to, d.horizon.end].sort()[0];
  if (lastDay > from.date) return none;
  // the rest of that day (all of it on a later day): its free time, minus what is fixed there (shed's own blocks make room)
  const day = sched.days.find((x) => x.date === from.date);
  const start = minute ?? 0;
  const taken = [[to.start, to.end], ...fixedSpans(d, from.date).filter((x) => x.workId !== shown).map((x) => x.span)];
  let open = (day?.windows ?? []).flatMap(([a, z]): [number, number][] => (z > start ? [[Math.max(a, start), z]] : []));
  for (const [a, z] of taken) open = open.flatMap(([s, e]): [number, number][] => (z <= s || a >= e ? [[s, e]] : [...(a > s ? [[s, a] as [number, number]] : []), ...(z < e ? [[z, e] as [number, number]] : [])]));
  const others = Math.max(0, dayHours(sched, shown, from.date) - (from.end - from.start) / 60);
  const room = Math.max(0, Math.floor((minutesOf(open) / 60 - others) * 4) / 4);
  return { ...none, last: { hours: -by, fits: Math.min(-by, room), due: b.deadline <= from.date } };
}

/** What a longer block runs into. */
export interface Obstacle {
  kind: "event" | "commute" | "fixed" | "set time" | "range" | "cleared";
  /** the event's, task's or range's id */
  id: string;
  title: string;
  /** where the block must stop to leave it alone (a buffer or a trip before it counts) */
  stop: number;
  start: number;
  end: number;
  /** it can move out of the way: a flexible event or a block of yours is meant to; a set event can, for that day */
  flexible: boolean;
  /** why it can't be pushed ("it would run into Class at 14:00"); absent: it can */
  stuck?: string;
}

const nameOf = (d: PlanInput, sched: Schedule | null, id: string) => sched?.buckets.find((b) => b.id === id)?.name ?? d.work.find((w) => w.id === id)?.name ?? "a task";

/** What holds time on a day besides shed's own blocks: events, trips, blocks you fixed, tasks at a set time, ranges. */
function obstaclesOn(d: PlanInput, sched: Schedule | null, date: ISODate, workId: string): Obstacle[] {
  const flex = new Map(d.events.map((e) => [e.id, e.flex]));
  const inside = new Set(d.locks.filter((l) => l.slot && l.workId === workId).map((l) => l.slot));
  return [
    ...withCommutes(d, date).flatMap((o): Obstacle[] => {
      // one you work during leaves the time to work
      if (o.freeFrom !== undefined) return [];
      return [{ kind: o.commute ? "commute" : "event", id: o.eventId, title: o.title, stop: o.start - o.before, start: o.start, end: o.end + o.after, flexible: !!flex.get(o.eventId) && !o.change, ...((o.span || o.followsTitle || o.commute) && { stuck: o.commute ? "the trip can't move" : o.span ? "it goes over several days" : `it follows ${o.followsTitle}` }) }];
    }),
    ...fixedSpans(d, date)
      .filter((x) => x.workId !== workId)
      .map((x): Obstacle => ({ kind: x.how, id: x.workId, title: nameOf(d, sched, x.workId), stop: x.span[0], start: x.span[0], end: x.span[1], flexible: x.how === "fixed" })),
    ...(d.slots ?? [])
      .filter((s) => s.date === date && !inside.has(s.id) && (s.kind === "clear" || s.tasks?.length))
      .map((s): Obstacle => ({ kind: s.kind === "clear" ? "cleared" : "range", id: s.id, title: s.kind === "clear" ? "time you kept free of work" : `the time range ${s.start}–${s.end}`, stop: toMinutes(s.start), start: toMinutes(s.start), end: toMinutes(s.end), flexible: true })),
  ].sort((a, b) => a.stop - b.stop);
}

/**
 * The first thing in the way of a block that now runs on from `from` to `to` (minutes): null when only shed's own
 * blocks are there, which make room without asking. What it overlapped before isn't new.
 */
export function nextObstacle(d: PlanInput, sched: Schedule | null, workId: string, date: ISODate, from: number, to: number, allowed: ReadonlySet<string> = new Set()): Obstacle | null {
  const all = obstaclesOn(d, sched, date, workId);
  const found = all.find((o) => o.start >= from && o.stop < to && !allowed.has(`${o.kind}|${o.id}`));
  if (!found) return null;
  // a buffer that began before: the block stops where it was
  const hit = { ...found, stop: Math.max(found.stop, from) };
  if (hit.stuck || hit.kind === "range" || hit.kind === "cleared") return hit;
  const stuck = pushProblem(d, date, hit, to, all);
  return stuck ? { ...hit, stuck } : hit;
}

/** Why an obstacle can't start once the block ends; undefined when it can. */
function pushProblem(d: PlanInput, date: ISODate, o: Obstacle, to: number, all: Obstacle[]): string | undefined {
  const by = to - o.stop;
  const [stop, end] = [o.stop + by, o.end + by];
  if (end > 24 * 60) return "it would run past midnight";
  if (o.kind === "event") {
    const e = d.events.find((x) => x.id === o.id);
    const shift = withCommutes(d, date).find((x) => x.eventId === o.id && x.start === o.start)?.shift ?? 0;
    if (o.flexible && e?.flex && o.start + by - (o.start - shift) > e.flex.later) return `it can't start later than ${toClock(o.start - shift + e.flex.later)}`;
  }
  const next = all.find((x) => !(x.kind === o.kind && x.id === o.id && x.start === o.start) && x.kind !== "commute" && x.kind !== "range" && x.stop < end && x.end > stop && x.end > o.end);
  return next ? `it would run into ${next.title} at ${toClock(next.start)}` : undefined;
}

/** Moves an obstacle so that it starts once the block has ended, that day only. */
export function pushObstacle(d: PlanInput, date: ISODate, o: Obstacle, to: number): void {
  const by = to - o.stop;
  if (o.kind === "set time") {
    const w = d.work.find((x) => x.id === o.id);
    if (w?.setTime) w.setTime.start = toClock(o.start + by);
  } else if (o.kind === "fixed") {
    for (const l of d.locks) if (l.workId === o.id && l.date === date && !l.slot && l.start && toMinutes(l.start) === o.start) l.start = toClock(o.start + by);
  } else if (o.kind === "event") {
    const occ = withCommutes(d, date).find((x) => x.eventId === o.id && x.start === o.start);
    if (!occ) return;
    const key = originOf(d, o.id, date);
    const times = { start: toClock(occ.start + by), end: toClock(Math.min(24 * 60 - 1, occ.end + by)) };
    const prev = d.eventChanges.find((c) => c.eventId === o.id && c.date === key);
    if (prev) Object.assign(prev, times);
    else d.eventChanges.push({ id: `push-${o.id}-${key}`, eventId: o.id, date: key, ...times });
  }
}

export interface BlockChange {
  workId: string;
  from: BlockAt;
  to: BlockAt;
  /** cut off on its last day: elsewhere that day (as much as fits), or not needed at all */
  rest?: "today" | "drop";
}

/** The block changed in the plan, and the task's size with it where it has to. */
export function changeBlock(d: PlanInput, sched: Schedule | null, c: BlockChange, now: { date: ISODate; minute: number }, log: LogEntry[] = []): void {
  const e = lengthEffect(d, sched, c.workId, c.from, c.to, now);
  const b = sched?.buckets.find((x) => x.id === c.workId);
  const planned = b?.demand ?? taskHours(d.work.find((w) => w.id === c.workId) ?? { demand: { kind: "fixed", hours: 0 } });
  // the task first: a time range gives a task no more than it needs
  if (e.grows > 0) growTask(d, c.workId, e.grows, planned);
  if (e.last && c.rest === "drop") growTask(d, c.workId, -e.last.hours, planned);
  fixBlock(
    d,
    sched,
    {
      workId: c.workId,
      date: c.to.date,
      start: toClock(c.to.start),
      hours: (c.to.end - c.to.start) / 60,
      from: { date: c.from.date, start: toClock(c.from.start), end: toClock(c.from.end) },
      now: now.minute,
      ...(e.last && c.rest === "today" && { keepToday: e.last.fits }),
    },
    now.date,
    log,
  );
}

/** The id a block's change is made on: a far task planned by week stands for the occurrence of that day. */
export const blockTaskId = (sched: Schedule | null, shown: string, date: ISODate) => {
  const b = sched?.buckets.find((x) => x.id === shown);
  return b?.summed ? summedOccurrence(b, date) : shown;
};

/**
 * The block meant when only the task is named (`$ +30m`): the one marked, else the one on now, else the next one
 * planned. Null when it has none from now on.
 */
export function blockOfTask(sched: Schedule | null, workId: string, marked: BlockAt | null | undefined, now: { date: ISODate; minute: number }): BlockAt | null {
  if (!sched) return null;
  const on = (date: ISODate) => {
    // back-to-back blocks are one, as drawn
    const out: (BlockAt & { done: boolean })[] = [];
    for (const x of blocksOf(sched, workId, date).sort((a, b) => a.start - b.start)) {
      const p = out[out.length - 1];
      if (p && p.end === x.start && p.done === x.done) p.end = x.end;
      else out.push({ date, start: x.start, end: x.end, done: x.done });
    }
    return out;
  };
  const plain = ({ date, start, end }: BlockAt): BlockAt => ({ date, start, end });
  const same = marked && on(marked.date).find((x) => x.start <= marked.start && marked.start < x.end);
  if (same) return plain(same);
  for (const day of sched.days) {
    if (day.date < now.date) continue;
    const next = on(day.date).find((x) => !x.done && (day.date > now.date || x.end > now.minute));
    if (next) return plain(next);
  }
  return null;
}

export interface Moved {
  workId: string;
  name: string;
  /** "14:00 → 14:30", "to Thu Dec 24", "30m less" */
  what: { kind: "time"; from: number; to: number } | { kind: "day"; to: ISODate } | { kind: "less" | "more"; hours: number } | { kind: "gone" };
}

/** What a change moved on a day besides the task itself: each other task planned there, before and after. */
export function movedOn(before: Schedule | null, after: Schedule | null, date: ISODate, except: string, now?: { date: ISODate; minute: number }): Moved[] {
  if (!before || !after) return [];
  const ahead = (s: Schedule, id: string) => blocksOf(s, id, date).filter((x) => !x.done && !(now?.date === date && x.end <= now.minute));
  const out: Moved[] = [];
  for (const b of before.buckets) {
    if (b.id === except || b.summed) continue;
    const was = ahead(before, b.id);
    if (!was.length) continue;
    const is = ahead(after, b.id);
    const sum = (xs: { start: number; end: number }[]) => xs.reduce((s, x) => s + x.end - x.start, 0);
    const by = (sum(is) - sum(was)) / 60;
    if (!is.length) {
      const to = after.days.find((x) => x.date > date && dayHours(after, b.id, x.date) > dayHours(before, b.id, x.date) + 1e-6)?.date;
      out.push({ workId: b.id, name: b.name, what: to ? { kind: "day", to } : { kind: "gone" } });
    } else if (Math.abs(by) >= 0.25 - 1e-6) out.push({ workId: b.id, name: b.name, what: { kind: by < 0 ? "less" : "more", hours: Math.abs(by) } });
    else if (is[0].start !== was[0].start) out.push({ workId: b.id, name: b.name, what: { kind: "time", from: was[0].start, to: is[0].start } });
  }
  return out;
}

