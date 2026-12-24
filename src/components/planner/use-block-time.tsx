"use client";

import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatShort } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import { fmtH } from "@/core/schedule";
import { DateField } from "./fields";
import { TimeField } from "./pickers";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import { blockTimeEffect, changeBlockTime, hm, len, longerBy, movedSince, plainNote, readBlockTime, type BlockAt, type BlockNote, type BlockTime, type BlockTimeOf } from "@/logic/block-time";

/** Changing a block's time from a view (logic/block-time.ts): the Time… editor, and the note that says what a change did. */
export function useBlockTime(p: Omit<BlockTimeOf, "note"> & { undo?: () => void }) {
  const [editing, setEditing] = useState<{ workId: string; from: BlockAt } | null>(null);
  const [note, setNote] = useState<BlockNote | null>(null);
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

  const change: BlockTime["change"] = (workId, from, to) => changeBlockTime(() => ({ ...latest.current, note: setNote }), workId, from, to);
  const time: BlockTime = {
    change,
    by: (workId, from, minutes) => change(workId, from, longerBy(from, minutes)),
    open: (workId, from) => setEditing({ workId, from }),
    say: (text) => setNote(plainNote(text, p.sched, p.inputs)),
  };
  // what the re-plan moved that day, said once the new plan is in (nobody was asked about these)
  const moved = movedSince(note, p.sched);
  const dialog = (
    <>
      {editing && (
        <BlockTimeEditor
          key={`${editing.workId}|${editing.from.date}|${editing.from.start}`}
          name={p.name(editing.workId)}
          from={editing.from}
          effect={(to) => blockTimeEffect(p.inputs, p.sched, editing.workId, editing.from, to)}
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
            {moved.length > 0 && <span className="text-muted-foreground"> Moved: {moved.slice(0, 4).join(", ")}{moved.length > 4 ? `, and ${moved.length - 4} more` : ""}.</span>}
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

/** Time…: the block's day, start and length. The length also takes a change (+30m) or an end (until 15:00). */
function BlockTimeEditor({ name, from, effect, onSave, onClose }: { name: string; from: BlockAt; effect: (to: BlockAt) => ReturnType<typeof blockTimeEffect>; onSave: (to: BlockAt) => void; onClose: () => void }) {
  const was = from.end - from.start;
  const [date, setDate] = useState(from.date);
  const [start, setStart] = useState(from.start);
  const [text, setText] = useState(len(was));
  const [expand, setExpand] = useState(false);
  const { r, to, by, same } = readBlockTime(text, from, { date, start });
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
