"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronLeft, ChevronRight, Link2 } from "lucide-react";
import { useRef, useState } from "react";
import { addDays, formatShort, todayISO, type ISODate, daysBetweenInclusive } from "@/core/dates";
import { toClock } from "@/core/events";
import { readFieldRef, refText, type RefInput } from "@/core/date-ref";
import { withTime } from "@/core/due-time";
import { refChoices } from "@/core/ref-choices";
import type { DateRef } from "@/core/schema";
import { quickDates, quickTimes, readDateText, readTime, type Quick } from "@/core/quick-time";
import { cn } from "@/lib/utils";
import { hitRef, type EventPlan } from "@/core/event-query";
import { EventLister } from "./event-lister";
import { listAction, listStep } from "@/logic/lister";
import { actionOf, isKey } from "@/logic/keymap";

/**
 * The app's own time and date pickers (never the browser's): a field that opens a small panel with a box to
 * type in ("2pm", "in 45m", "fri"), quick picks (now, in 1 hour, tomorrow, next week…) and a list of times or
 * a month. Drop-in for <input type="time|date">: `onChange` gets `{ target: { value } }`.
 */
type Change = (e: { target: { value: string } }) => void;
interface Common {
  value: string;
  onChange?: Change;
  className?: string;
  "aria-label"?: string;
  title?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
}

const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const fieldClass = "inline-flex h-7 items-center rounded-md border border-border bg-transparent px-2 text-sm tabular-nums hover:border-foreground/40 focus-visible:border-sky-500/60 focus-visible:outline-none disabled:opacity-50";
const panelClass = "z-[120] flex w-64 flex-col gap-2 rounded-md border border-border bg-popover p-2 text-xs text-popover-foreground shadow-lg outline-none";

function Chips<T>({ quick, onPick, on }: { quick: Quick<T>[]; onPick: (v: T) => void; on?: (v: T) => boolean }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Quick picks">
      {quick.map((q) => (
        <button
          key={q.label}
          type="button"
          tabIndex={-1}
          onClick={() => onPick(q.value)}
          className={cn("rounded border px-1.5 py-0.5 hover:border-sky-500/60 hover:text-foreground", on?.(q.value) ? "border-sky-500/60 text-sky-200" : "border-border text-muted-foreground")}
        >
          {q.label}
        </button>
      ))}
    </div>
  );
}

/** A time of day ("HH:MM"). `step` is in seconds, as for <input type="time">. */
export function TimeField({ value, onChange, className, "aria-label": label, title, disabled, min, max, step = 300 }: Common & { step?: number }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [now, setNow] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const stepMin = Math.max(1, Math.round(step / 60));
  const listStepMin = Math.max(15, stepMin);
  const fits = (v: string) => (!min || v >= min) && (!max || v <= max);
  const times = Array.from({ length: Math.ceil(1440 / listStepMin) }, (_, i) => toClock(i * listStepMin)).filter(fits);
  const near = Math.max(0, times.findIndex((t) => t >= (value || toClock(now))));
  const [hi, setHi] = useState(0);
  const typed = readTime(text, now);
  const pick = (v: string) => {
    if (!fits(v)) return;
    onChange?.({ target: { value: v } });
    setOpen(false);
  };
  const show = (to: number) => {
    setHi(to);
    listRef.current?.querySelector<HTMLElement>(`[data-i="${to}"]`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        if (o) {
          const n = nowMinutes();
          setNow(n);
          setText("");
          setHi(Math.max(0, times.findIndex((t) => t >= (value || toClock(n)))));
          requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>("[data-hi]")?.scrollIntoView({ block: "center" }));
        }
        setOpen(o);
      }}
    >
      <Popover.Trigger disabled={disabled} aria-label={label} title={title} className={cn(fieldClass, className)}>
        {value || <span className="text-muted-foreground">--:--</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-[120]">
          <Popover.Popup className={panelClass} aria-label={label ? `${label}: pick a time` : "Pick a time"}>
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Type: 14:30, 2pm, in 45m, now"
              aria-label="Type a time"
              className="h-7 rounded border border-border bg-background px-2 text-sm outline-none focus:border-sky-500/60"
              onKeyDown={(e) => {
                const to = listStep(listAction(e), hi, times.length);
                if (to !== null) {
                  e.preventDefault();
                  show(to);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  pick(typed ?? times[hi] ?? value);
                }
              }}
            />
            {text && <span className={typed ? "text-sky-200" : "text-muted-foreground"}>{typed ? `Enter: ${typed}` : "Not a time yet"}</span>}
            <Chips quick={quickTimes(now, stepMin).filter((q) => fits(q.value))} onPick={pick} on={(v) => v === value} />
            <div ref={listRef} role="listbox" aria-label="Times" className="grid max-h-44 grid-cols-4 gap-0.5 overflow-y-auto pr-1">
              {times.map((t, i) => (
                <button
                  key={t}
                  type="button"
                  tabIndex={-1}
                  role="option"
                  aria-selected={t === value}
                  data-i={i}
                  data-hi={i === hi ? "" : undefined}
                  onClick={() => pick(t)}
                  onPointerEnter={() => setHi(i)}
                  className={cn("rounded px-1 py-0.5 tabular-nums", i === hi && "bg-muted", t === value && "text-sky-200", i === near && t !== value && "underline decoration-dotted")}
                >
                  {t}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const monthOf = (d: ISODate) => d.slice(0, 7) + "-01";
const addMonths = (first: ISODate, n: number) => {
  const [y, m] = first.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};
/** The same day of the month `n` months on, or its last day when it is shorter (Jan 31 → Feb 28). */
const sameDay = (d: ISODate, n: number) => {
  const last = addDays(addMonths(monthOf(d), n + 1), -1);
  return last.slice(0, 8) + (d.slice(8) < last.slice(8) ? d.slice(8) : last.slice(8));
};
const weekday = (d: ISODate) => (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7;
const monthName = (first: ISODate) => new Date(first + "T00:00:00Z").toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

/** "Dec 9"; with its year once it's about a year off (a rolling end is two years out). */
const buttonDate = (d: ISODate) => (Math.abs(daysBetweenInclusive(todayISO(), d)) > 330 ? `${formatShort(d)}, ${d.slice(0, 4)}` : formatShort(d));

/**
 * A day that may also follow another dated thing (core/date-ref.ts): type "the day before Exam", "Essay + 1 week",
 * "end of Thesis". `onPick` gets the day and, for one that follows, the reference to keep (undefined for a plain
 * day, which stops following).
 */
export interface DateRefs {
  /** the markers, events and tasks it may point at */
  input: RefInput;
  /** what the field holds now, if it follows something */
  value?: DateRef;
  /** the task and field it belongs to: a reference that would come back to it (a circle) is refused */
  work?: { id: string; field: "deadline" | "start" };
  /** the event "this event" means, where one is open */
  self?: { id: string; on?: ISODate };
  /** a deadline's time of day now, shown after its day */
  time?: string;
  /** `time`: a deadline's, typed ("fri 18:00") or that of what it follows; none: the whole day */
  onPick: (date: ISODate, ref: DateRef | undefined, time?: string) => void;
}

/** A day ("YYYY-MM-DD"). */
export function DateField({ value, onChange, className, "aria-label": label, title, disabled, min, max, empty = "Pick a day", refs, due = refs?.work?.field === "deadline" }: Common & { empty?: string; refs?: DateRefs; /** a deadline: "next week" is its Sunday */ due?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [today, setToday] = useState("");
  const [cursor, setCursor] = useState(value);
  // "Browse…": the lister of events and markers, to follow one of them
  const [browsing, setBrowsing] = useState(false);
  // the plan, when what was given holds its events
  const plan = refs && "horizon" in refs.input && "eventChanges" in refs.input ? (refs.input as EventPlan) : null;
  const browse = () => {
    setOpen(false);
    setBrowsing(true);
  };
  const gridRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fits = (d: string) => (!min || d >= min) && (!max || d <= max);
  // with `refs`, what is typed may also follow another date; the plain readings are the same
  const read = today && text && refs ? readFieldRef(text, { input: refs.input, today, self: refs.self, due }, refs.work) : null;
  const typedRef = read?.ok ? read.ref : undefined;
  const typedTime = read?.ok ? read.time : undefined;
  const typed = read ? (read.ok ? read.date : null) : today ? readDateText(text, today, due) : null;
  // what it could follow, by the words typed; before any, what comes next (ref-choices.ts, as in the palette)
  const suggestions = refs && today && open ? refChoices(text, { input: refs.input, today, field: refs.work?.field ?? (due ? "deadline" : "start"), ids: refs.work && [refs.work.id] }, 5).list.filter((c) => fits(c.date)) : [];
  const followText = refs?.value ? refText(refs.value, refs.input) : "";
  const pick = (d: string, ref?: DateRef, time?: string) => {
    if (!fits(d)) return;
    if (refs) refs.onPick(d, ref, time);
    else onChange?.({ target: { value: d } });
    setOpen(false);
  };
  const month = monthOf(cursor || today || value || "2026-01-01");
  const first = addDays(month, -weekday(month));
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const move = (to: ISODate) => {
    setCursor(to);
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus());
  };
  return (
    <>
    {plan && (
      <EventLister
        open={browsing}
        onOpenChange={setBrowsing}
        plan={plan}
        today={today}
        initialQuery={text}
        title={label ? `${label}: follow an event or marker` : "Follow an event or marker"}
        picking
        // the box it was opened from is gone: back to the field
        finalFocus={triggerRef}
        onPick={(h) => {
          setBrowsing(false);
          pick(h.date, hitRef(h, plan));
        }}
      />
    )}
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        if (o) {
          const t = todayISO();
          setToday(t);
          setText("");
          setCursor(value || t);
        }
        setOpen(o);
      }}
    >
      <Popover.Trigger ref={triggerRef} disabled={disabled} aria-label={label} title={title} className={cn(fieldClass, className)}>
        {value ? withTime(buttonDate(value), refs?.time) : <span className="text-muted-foreground">{empty}</span>}
        {followText && <Link2 className="ml-1 size-3 text-sky-300/80" aria-label={`Follows ${followText}`} />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-[120]">
          <Popover.Popup className={panelClass} aria-label={label ? `${label}: pick a day` : "Pick a day"}>
            {followText && <span className="text-sky-200">Follows {followText}. Pick a day to stop.</span>}
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={refs ? (due ? "Type: fri 18:00, the day before Exam" : "Type: fri, the day after Exam") : "Type: tomorrow, fri, dec 20"}
              aria-label="Type a day"
              className="h-7 rounded border border-border bg-background px-2 text-sm outline-none focus:border-sky-500/60"
              onKeyDown={(e) => {
                if (plan && isKey(e.nativeEvent, "date-browse")) {
                  e.preventDefault();
                  browse();
                } else if (e.key === "Tab" && !e.shiftKey && text.trim() && suggestions.length && suggestions[0].text !== text) {
                  // the name being typed, completed
                  e.preventDefault();
                  setText(suggestions[0].text);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  // what is typed, else the first name it could be; a day in the month when nothing is
                  if (typed) pick(typed, typedRef, typedTime);
                  else if (text.trim() && suggestions.length) pick(suggestions[0].date, suggestions[0].ref, suggestions[0].time);
                  else pick(cursor);
                } else if (listAction(e) === "list-down") {
                  // into the month
                  e.preventDefault();
                  move(cursor || today);
                }
              }}
            />
            {text && (
              <span className={typed ? "text-sky-200" : read && !read.ok && read.error !== "Not a day yet." ? "text-red-300" : "text-muted-foreground"}>
                {typed ? `Enter: ${typedRef ? `= ${withTime(formatShort(typed), typedTime)} · ${refText(typedRef, refs!.input)}` : withTime(formatShort(typed), typedTime)}` : read && !read.ok ? read.error : "Not a day yet"}
              </span>
            )}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1" role="group" aria-label="Names">
                {suggestions.map((s) => (
                  <button key={`${s.kind}-${s.id}-${s.ref.on ?? ""}`} type="button" tabIndex={-1} onClick={() => pick(s.date, s.ref, s.time)} className="rounded border border-border px-1.5 py-0.5 text-left text-muted-foreground hover:border-sky-500/60 hover:text-foreground" title={`Follow this ${s.what}`}>
                    {s.name} · {withTime(formatShort(s.at), s.atTime)}
                    {(s.date !== s.at || s.time !== s.atTime) && ` → ${withTime(formatShort(s.date), s.time)}`} <span className="text-[10px] opacity-60">{s.what}</span>
                  </button>
                ))}
                {text.trim() && <span className="self-center text-[10px] text-muted-foreground">Tab completes the first</span>}
              </div>
            )}
            {plan && (
              <button type="button" tabIndex={-1} onClick={browse} className="self-start rounded border border-border px-1.5 py-0.5 text-muted-foreground hover:border-sky-500/60 hover:text-foreground" title="Events and markers to follow (F4 in the box)">
                Browse…
              </button>
            )}
            {today && <Chips quick={quickDates(today, due).filter((q) => fits(q.value))} onPick={(d) => pick(d)} on={(v) => v === value} />}
            <div className="flex items-center justify-between">
              <button type="button" tabIndex={-1} aria-label="Previous month" onClick={() => setCursor(addMonths(month, -1))} className="rounded p-0.5 hover:bg-muted">
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="font-medium">{monthName(month)}</span>
              <button type="button" tabIndex={-1} aria-label="Next month" onClick={() => setCursor(addMonths(month, 1))} className="rounded p-0.5 hover:bg-muted">
                <ChevronRight className="size-3.5" />
              </button>
            </div>
            <div
              ref={gridRef}
              role="grid"
              aria-label={monthName(month)}
              className="grid grid-cols-7 gap-0.5 text-center"
              onKeyDown={(e) => {
                // a day back or on, a week, a month; Home and End: the week's ends; Enter picks
                // the moving keys (keymap.ts), the same as every list and grid
                const by: Record<string, () => ISODate> = {
                  "list-collapse": () => addDays(cursor, -1),
                  "list-expand": () => addDays(cursor, 1),
                  "list-up": () => addDays(cursor, -7),
                  "list-down": () => addDays(cursor, 7),
                  "list-page-up": () => sameDay(cursor, -1),
                  "list-page-down": () => sameDay(cursor, 1),
                  "list-first": () => addDays(cursor, -weekday(cursor)),
                  "list-last": () => addDays(cursor, 6 - weekday(cursor)),
                };
                const f = by[actionOf(e.nativeEvent, "list") ?? ""];
                if (f) {
                  e.preventDefault();
                  move(f());
                } else if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pick(cursor);
                }
              }}
            >
              {WEEKDAYS.map((w) => (
                <span key={w} className="text-[10px] text-muted-foreground">
                  {w}
                </span>
              ))}
              {days.map((d) => {
                const out = d.slice(0, 7) !== month.slice(0, 7);
                return (
                  <button
                    key={d}
                    type="button"
                    data-day={d}
                    tabIndex={d === cursor ? 0 : -1}
                    disabled={!fits(d)}
                    aria-pressed={d === value}
                    aria-label={formatShort(d)}
                    onClick={() => pick(d)}
                    onFocus={() => setCursor(d)}
                    className={cn(
                      "rounded py-0.5 tabular-nums hover:bg-muted focus-visible:outline-1 focus-visible:outline-sky-500 disabled:opacity-30",
                      out && "text-muted-foreground/60",
                      d === today && "font-semibold underline",
                      d === value && "bg-sky-500/20 text-sky-100",
                      d === cursor && d !== value && "bg-muted",
                    )}
                  >
                    {Number(d.slice(8))}
                  </button>
                );
              })}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
    </>
  );
}
