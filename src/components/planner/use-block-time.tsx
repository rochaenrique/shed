"use client";

import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changeBlock, lengthEffect, movedOn, nextObstacle, pushObstacle, readBlockLength, type BlockAt, type BlockChange, type Moved, type Obstacle } from "@/core/block-length";
import { formatShort, todayISO } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { daySessions } from "@/core/today";
import { chooseIt, tellIt } from "./confirm";
import { DateField } from "./fields";
import { TimeField } from "./pickers";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import type { Mutator } from "@/logic/session";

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

const len = (m: number) => fmtH(m / 60);
const hm = (m: number) => (m >= 24 * 60 ? "24:00" : toClock(m));
const clockNow = () => {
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

interface Note {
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

export function useBlockTime(p: {
  inputs: PlanInput | null;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  resolve: () => void;
  name: (workId: string) => string;
  undo?: () => void;
  /** it's somewhere else now (Selection keeps showing the same block) */
  onChanged?: (workId: string, from: BlockAt, to: BlockAt) => void;
}) {
  const [editing, setEditing] = useState<{ workId: string; from: BlockAt } | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  // the note is about the last change: another edit or an undo ends it
  if (note && note.after === undefined && p.inputs !== note.before) setNote({ ...note, after: p.inputs });
  else if (note?.after !== undefined && p.inputs !== note.after) setNote(null);
  useEffect(() => {
    if (!note) return;
    const h = setTimeout(() => setNote(null), 15_000);
    return () => clearTimeout(h);
  }, [note]);
  // the plan as it is when a question is answered, not when it was asked
  const latest = useRef(p);
  useLayoutEffect(() => {
    latest.current = p;
  });

  const change: BlockTime["change"] = async (workId, from, to) => {
    const { inputs, sched, log, name } = latest.current;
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
    const { update, resolve, onChanged } = latest.current;
    update((d) => {
      for (const o of moves) pushObstacle(d, to.date, o, end);
      changeBlock(d, sched, c, now, log);
    });
    if (from.date === now.date || to.date === now.date) resolve();
    onChanged?.(workId, from, c.to);
    if (by || moves.length) {
      const d = end - to.start - (from.end - from.start);
      setNote({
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
  };

  const time: BlockTime = {
    change,
    by: (workId, from, minutes) => change(workId, from, { ...from, end: Math.min(24 * 60, Math.max(from.start + 15, from.end + minutes)) }),
    open: (workId, from) => setEditing({ workId, from }),
    say: (text) => setNote({ text, plain: true, workId: "", date: todayISO(), sched: p.sched, before: p.inputs, now: clockNow() }),
  };
  // what the re-plan moved that day, said once the new plan is in (nobody was asked about these)
  const moved = note && !note.plain && p.sched !== note.sched ? movedOn(note.sched, p.sched, note.date, note.workId, note.now) : [];
  const dialog = (
    <>
      {editing && (
        <BlockTimeEditor
          key={`${editing.workId}|${editing.from.date}|${editing.from.start}`}
          name={p.name(editing.workId)}
          from={editing.from}
          effect={(to) => (p.inputs ? lengthEffect(p.inputs, p.sched, editing.workId, editing.from, to, clockNow()) : null)}
          onClose={() => setEditing(null)}
          onSave={(to) => {
            setEditing(null);
            void change(editing.workId, editing.from, to);
          }}
        />
      )}
      {note && (
        <div role="status" data-testid="block-note" className="fixed inset-x-2 bottom-20 z-40 mx-auto flex w-fit max-w-[min(40rem,calc(100vw-1rem))] items-start gap-3 rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-xl">
          <span className="min-w-0">
            {note.text}
            {moved.length > 0 && <span className="text-muted-foreground"> Moved: {moved.slice(0, 4).map(movedText).join(", ")}{moved.length > 4 ? `, and ${moved.length - 4} more` : ""}.</span>}
          </span>
          {p.undo && !note.plain && (
            <button type="button" className="shrink-0 font-medium text-sky-300 underline-offset-2 hover:underline" onClick={p.undo}>
              Undo
            </button>
          )}
          <button type="button" aria-label="Close the note" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setNote(null)}>
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </>
  );
  return { time, dialog };
}

const movedText = ({ name, what }: Moved) =>
  what.kind === "time" ? `${name} → ${hm(what.to)}` : what.kind === "day" ? `${name} → ${formatShort(what.to)}` : what.kind === "gone" ? `${name} (no longer that day)` : `${name} (${fmtH(what.hours)} ${what.kind})`;

/** Time…: the block's day, start and length. The length also takes a change (+30m) or an end (until 15:00). */
function BlockTimeEditor({ name, from, effect, onSave, onClose }: { name: string; from: BlockAt; effect: (to: BlockAt) => ReturnType<typeof lengthEffect> | null; onSave: (to: BlockAt) => void; onClose: () => void }) {
  const was = from.end - from.start;
  const [date, setDate] = useState(from.date);
  const [start, setStart] = useState(from.start);
  const [text, setText] = useState(len(was));
  const [expand, setExpand] = useState(false);
  // a change is to the length it had; an end is counted from the start chosen here
  const r = readBlockLength(text, { start, end: start + was });
  const to: BlockAt | null = r.ok ? { date, start, end: start + r.minutes } : null;
  const by = to ? to.end - to.start - was : 0;
  const same = !!to && !by && date === from.date && start === from.start;
  const e = to && by ? effect(to) : null;
  useEffect(() => {
    // on the document: before the window's own Esc (a marking, Selection), which then leaves this one alone
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || ev.defaultPrevented) return;
      ev.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <aside role="dialog" aria-modal={false} aria-label={`Time of ${name}`} className="fixed inset-x-2 bottom-2 z-50 flex max-h-[85vh] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-4 text-sm shadow-xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-auto sm:w-[24rem]">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="font-medium break-words">Time of this block: {name}</h2>
          <p className="text-xs text-muted-foreground">Only this block changes. It stays where you put it, and shed plans the rest around it.</p>
        </div>
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <form
        className="flex flex-col gap-2 text-xs text-muted-foreground"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (to && !same) onSave(to);
          else if (same) onClose();
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            Day
            <DateField className="w-36" value={date} onChange={(d) => d && setDate(d)} aria-label="Day" />
          </label>
          <label className="flex flex-col gap-1">
            Start
            <TimeField step={900} value={toClock(start)} onChange={(ev) => ev.target.value && setStart(toMinutes(ev.target.value))} className="h-7 rounded border border-border bg-transparent px-2 text-sm text-foreground" aria-label="Start" />
          </label>
          <ExpandButton open={expand} onToggle={() => setExpand((x) => !x)} />
        </div>
        <label className="flex flex-col gap-1">
          Length
          <Input autoFocus aria-label="Length" aria-invalid={!r.ok} value={text} placeholder="1h30, +30m, until 15:00" onFocus={(ev) => ev.target.select()} onChange={(ev) => setText(ev.target.value)} className="text-sm text-foreground" />
          <span>A length (1h30), a change (+30m, -15m) or an end (until 15:00).</span>
        </label>
        {expand && (
          <TimeRangeField
            value={{ start, end: Math.min(24 * 60, start + (r.ok ? r.minutes : was)) }}
            onChange={(x) => {
              setStart(x.start);
              setText(len(x.end - x.start));
            }}
          />
        )}
        <p aria-live="polite" className={r.ok ? "text-foreground tabular-nums" : "text-red-300"} data-testid="block-time-preview">
          {!r.ok ? r.error : `${date === from.date ? "" : `${formatShort(date)} `}${hm(start)}–${hm(start + r.minutes)}, ${len(r.minutes)}${by ? ` (${len(Math.abs(by))} ${by > 0 ? "longer" : "shorter"})` : ""}`}
        </p>
        {e && (e.whole || e.grows > 0 || e.last) && (
          <p>
            {e.whole
              ? "This is the whole task, so its length changes too."
              : e.grows > 0
                ? `Not enough of it is planned later to take this from, so the task grows by ${fmtH(e.grows)}.`
                : "It's the last day for it: you'll be asked what happens to the rest."}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!to}>
            Change it
          </Button>
        </div>
      </form>
    </aside>
  );
}
