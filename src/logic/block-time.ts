import { changeBlock, lengthEffect, movedOn, nextObstacle, pushObstacle, readBlockLength, type BlockAt, type BlockChange, type Moved, type Obstacle } from "@/core/block-length";
import { formatShort, todayISO } from "@/core/dates";
import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { daySessions } from "@/core/today";
import { chooseIt, tellIt } from "./questions";
import type { Mutator } from "./session";

export type { BlockAt };

/**
 * One block's day, start and length (core/block-length.ts), the same from every place it can be changed: a drag, the
 * keys, Selection's buttons, the commands, `$ +30m` and the Time… editor. What it would push out of the way is asked
 * first; then it's one change of the plan (one Undo), and a note says what moved.
 */
export interface BlockTime {
  /** Change it, asking what has to be asked. False when nothing changed (cancelled, or no room). */
  change: (workId: string, from: BlockAt, to: BlockAt) => Promise<boolean>;
  /** Made longer or shorter by `minutes`. */
  by: (workId: string, from: BlockAt, minutes: number) => Promise<boolean>;
  /** The editor: day, start and length. */
  open: (workId: string, from: BlockAt) => void;
  /** A line where the changes say what they did: why a command did nothing. */
  say?: (text: string) => void;
}

export const len = (m: number) => fmtH(m / 60);
export const hm = (m: number) => (m >= 24 * 60 ? "24:00" : toClock(m));
export const clockNow = () => {
  const n = new Date();
  return { date: todayISO(), minute: n.getHours() * 60 + n.getMinutes() };
};

/** The block as the plan has it now, by its start: its length may have changed since it was picked. */
export function blockNow<B extends BlockAt>(sched: Schedule | null, log: LogEntry[], workId: string, b: B): B {
  const day = sched?.days.find((d) => d.date === b.date);
  const s = day && daySessions(sched!, viewLog(log), day).find((x) => x.workId === workId && x.start === b.start);
  if (!s) return b;
  const next: B & { parts?: { start: number; end: number }[] } = { ...b, end: s.end };
  // Today draws a fixed block and the one after it as one, the Week as two: still what was picked while its parts are planned
  const ends = new Set(day.sessions.filter((x) => sched!.buckets[x.bucketIndex].id === workId).map((x) => Math.round((x.start + x.duration) * 60)));
  if (next.parts?.every((x) => ends.has(x.end)) || (s.end === b.end && !s.parts === !next.parts)) return b;
  if (s.parts) next.parts = s.parts;
  else delete next.parts;
  return next;
}

/** What a change says of itself, in a line at the bottom. */
export interface BlockNote {
  text: string;
  /** nothing was changed: no Undo, and nothing moved */
  plain?: true;
  workId: string;
  date: string;
  sched: Schedule | null;
  before: PlanInput | null;
  after?: PlanInput | null;
  now: { date: string; minute: number };
}

/** What changing a block needs of the app. */
export interface BlockTimeOf {
  inputs: PlanInput | null;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  resolve: () => void;
  name: (workId: string) => string;
  /** it's somewhere else now (Selection keeps showing the same block) */
  onChanged?: (workId: string, from: BlockAt, to: BlockAt) => void;
  /** says what was changed */
  note: (n: BlockNote) => void;
}

/** `latest`: the plan as it is when a question is answered, not when it was asked. */
export async function changeBlockTime(latest: () => BlockTimeOf, workId: string, from: BlockAt, to: BlockAt): Promise<boolean> {
  const { inputs, sched, log, name } = latest();
  if (!inputs) return false;
  const now = clockNow();
  const what = name(workId);
  const by = to.end - to.start - (from.end - from.start);
  if (from.date === to.date && from.start === to.start && !by) return false;
  let end = to.end;
  let rest: BlockChange["rest"];
  const last = lengthEffect(inputs, sched, workId, from, to, now).last;
  if (last) {
    const cut = fmtH(last.hours);
    const fits = last.fits >= last.hours - 1e-9;
    const when = from.date === now.date ? "today" : `on ${formatShort(from.date)}`;
    const pick = await chooseIt({
      title: last.due ? `“${what}” is due ${when}, and there may not be time for it later.` : `${from.date === now.date ? "Today" : formatShort(from.date)} is the last day for “${what}”.`,
      message: `What about the ${cut} you're taking off?`,
      choices: [
        ...(last.fits > 0 ? [{ key: "today", label: `Re-plan it ${when}`, hint: fits ? `The ${cut} goes elsewhere that day.` : `${fmtH(last.fits)} of it fits; the other ${fmtH(last.hours - last.fits)} doesn't.` }] : []),
        { key: "drop", label: "This is all it needs", hint: `The task gets ${cut} smaller.${last.fits > 0 ? "" : ` None of it fits any more ${when}.`}` },
      ],
    });
    if (!pick) return false;
    rest = pick as BlockChange["rest"];
  }
  // only what the block newly covers is asked about; shed's own blocks make room without asking
  const pushed: Obstacle[] = [];
  if (by > 0) {
    const draft = structuredClone(inputs);
    const same = from.date === to.date && to.start < from.end && to.end > from.start;
    const added = Math.max(to.start + (from.end - from.start), same ? from.end : 0);
    const allowed = new Set<string>();
    for (;;) {
      const o = nextObstacle(draft, sched, workId, to.date, added, end, allowed);
      if (!o) break;
      const over = o.kind === "range" || o.kind === "cleared";
      const more = len(end - to.start - (from.end - from.start));
      // stopping where it already ends is no change
      const canStop = o.stop > to.start && !(o.stop === from.end && from.start === to.start && same);
      const stop = canStop ? [{ key: "stop", label: `Stop at ${hm(o.stop)}`, hint: `${what} is ${len(o.stop - to.start)} then; ${o.title} stays.` }] : [];
      const move = end - o.stop;
      const go = over
        ? [{ key: "go", label: o.kind === "cleared" ? "Work on it anyway" : "Take it from the time range", hint: o.kind === "cleared" ? `Only this block; the rest of ${hm(o.start)}–${hm(o.end)} stays free of work.` : "Its other tasks share what's left." }]
        : o.stuck
          ? []
          : [{ key: "push", label: o.flexible ? `Push it to ${hm(o.start + move)}` : `Move ${o.title} to ${hm(o.start + move)}, this day only`, hint: `${len(move)} later: ${hm(o.start + move)}–${hm(o.end + move)}.` }];
      const choices = o.flexible && !over ? [...go, ...stop] : [...stop, ...go];
      const effect = over ? `${more} more runs into ${o.title} (${hm(o.start)}–${hm(o.end)}).` : o.stuck ? `${more} more runs into ${o.title} at ${hm(o.start)}, which can't move: ${o.stuck}.` : `${more} more ${o.flexible ? "pushes" : "runs into"} ${o.title} ${o.flexible ? `to ${hm(o.start + move)} (${len(move)} later)` : `at ${hm(o.start)}`}.`;
      if (!choices.length) {
        await tellIt(`“${what}” can't get longer there.`, effect);
        return false;
      }
      const pick = await chooseIt({ title: effect, choices });
      if (!pick) return false;
      if (pick === "stop") {
        end = o.stop;
        break;
      }
      if (pick === "push") {
        pushObstacle(draft, to.date, o, end);
        pushed.push(o);
      } else allowed.add(`${o.kind}|${o.id}`);
    }
  }
  const c: BlockChange = { workId, from, to: { ...to, end }, ...(rest && { rest }) };
  const moves = pushed.filter((o) => o.stop < end);
  const grows = lengthEffect(inputs, sched, workId, from, c.to, now).grows;
  const demand = sched?.buckets.find((x) => x.id === workId)?.demand ?? 0;
  const { update, resolve, onChanged, note } = latest();
  update((d) => {
    for (const o of moves) pushObstacle(d, to.date, o, end);
    changeBlock(d, sched, c, now, log);
  });
  if (from.date === now.date || to.date === now.date) resolve();
  onChanged?.(workId, from, c.to);
  if (by || moves.length) {
    const d = end - to.start - (from.end - from.start);
    note({
      text: [
        `${what}: ${hm(to.start)}–${hm(end)}${d ? `, ${len(Math.abs(d))} ${d > 0 ? "longer" : "shorter"}` : ""}.`,
        grows > 0 && `Nothing of it was planned later, so the task is ${fmtH(demand + grows)} now.`,
        rest === "drop" && last && `The task is ${fmtH(Math.max(0, demand - last.hours))} now.`,
        ...moves.map((o) => `${o.title} → ${hm(o.start + end - o.stop)}.`),
      ]
        .filter(Boolean)
        .join(" "),
      workId,
      date: to.date,
      sched,
      before: inputs,
      now,
    });
  }
  return true;
}

/** The same block, `minutes` longer or shorter. */
export const longerBy = (from: BlockAt, minutes: number): BlockAt => ({ ...from, end: Math.min(24 * 60, Math.max(from.start + 15, from.end + minutes)) });

/** A line that says why nothing happened. */
export const plainNote = (text: string, sched: Schedule | null, inputs: PlanInput | null): BlockNote => ({ text, plain: true, workId: "", date: todayISO(), sched, before: inputs, now: clockNow() });

/** What the re-plan moved that day, once the new plan is in (nobody was asked about these). */
export const movedSince = (note: BlockNote | null, sched: Schedule | null): string[] => (note && !note.plain && sched !== note.sched ? movedOn(note.sched, sched, note.date, note.workId, note.now).map(movedText) : []);

const movedText = ({ name, what }: Moved) =>
  what.kind === "time" ? `${name} → ${hm(what.to)}` : what.kind === "day" ? `${name} → ${formatShort(what.to)}` : what.kind === "gone" ? `${name} (no longer that day)` : `${name} (${fmtH(what.hours)} ${what.kind})`;

/** The length typed in Time…, for the block at that day and start: a length, a change to what it had, or an end. */
export function readBlockTime(text: string, from: BlockAt, at: { date: string; start: number }) {
  const was = from.end - from.start;
  // a change is to the length it had; an end is counted from the start chosen here
  const r = readBlockLength(text, { start: at.start, end: at.start + was });
  const to: BlockAt | null = r.ok ? { ...at, end: at.start + r.minutes } : null;
  const by = to ? to.end - to.start - was : 0;
  return { r, to, by, same: !!to && !by && at.date === from.date && at.start === from.start };
}
/** What giving a block another time does to its task. */
export const blockTimeEffect = (inputs: PlanInput | null, sched: Schedule | null, workId: string, from: BlockAt, to: BlockAt) => (inputs ? lengthEffect(inputs, sched, workId, from, to, clockNow()) : null);
