"use client";

import { Check, ChevronLeft, ChevronRight, CircleSlash, Clock, Flag, RefreshCw, Star, Undo2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { acceptEntry, changesSinceAccepted } from "@/core/accept";
import { applyCapture, describeCapture, findParent, parseCapture } from "@/core/capture";
import { categoryColor } from "@/core/categories";
import { addDays, formatShort, todayISO, WEEKDAY_SHORT } from "@/core/dates";
import { occurrencesOn, toClock } from "@/core/events";
import { checkinKey, entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { checklistOn, nudgesFor } from "@/core/markers";
import { hasChildren } from "@/core/work";
import { cn } from "@/lib/utils";
import { PALETTE, uid } from "./fields";
import { InstallPrompt } from "./install-prompt";
import type { Mutator, RecordLog } from "./use-planner";

/**
 * Today (TODO R4.2): the day at clock times with a check-in on every planned
 * block, the Big 3, quick capture, and re-plan from now. Phone first.
 */
export function TodayView({
  inputs,
  sched,
  log,
  update,
  record,
  resolve,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  resolve: () => void;
}) {
  const realToday = todayISO();
  const clamp = (d: string) => (d < inputs.horizon.start ? inputs.horizon.start : d > inputs.horizon.end ? inputs.horizon.end : d);
  const [date, setDate] = useState(() => clamp(realToday));
  const view = viewLog(log);
  const di = sched?.days.findIndex((d) => d.date === date) ?? -1;
  const day = sched && di >= 0 ? sched.days[di] : null;
  const events = occurrencesOn(inputs, date);
  const changes = sched ? changesSinceAccepted(sched, view.accepted, date) : [];
  const isToday = date === realToday;

  const checkin = (workId: string, start: number, hours: number, outcome: "done" | "partial" | "skipped") =>
    record([entry({ kind: "checkin", workId, date, hours, block: toClock(start * 60), outcome })]);
  const undoCheckin = (workId: string, start: number) =>
    record(removeEntries(log, (e) => e.kind === "checkin" && e.workId === workId && e.date === date && e.block === toClock(start * 60)));

  const rows = [
    ...events.map((e) => ({ at: e.start / 60, node: <EventLine key={`e-${e.eventId}`} title={e.title} category={e.category} start={e.start} end={e.end} /> })),
    ...(day?.sessions ?? []).map((s, i) => {
      const b = sched!.buckets[s.bucketIndex];
      const ci = view.checkins.get(checkinKey(b.id, date, toClock(s.start * 60)));
      return {
        at: s.start,
        node: (
          <SessionLine
            key={`s-${i}`}
            name={b.name}
            color={b.color}
            start={s.start}
            duration={s.duration}
            pinned={!!s.pinned}
            outside={!!s.outside}
            status={s.done ? (ci?.outcome ?? "done") : ci?.outcome}
            loggedHours={ci?.hours}
            taskDone={view.done.has(b.id)}
            onDone={() => checkin(b.id, s.start, s.duration, "done")}
            onPartial={() => {
              const m = window.prompt(`Minutes spent on ${b.name}?`, String(Math.round((s.duration * 60) / 2)));
              const v = m === null ? NaN : Number(m);
              if (Number.isFinite(v) && v >= 0) checkin(b.id, s.start, Math.round((v / 60) * 4) / 4, v > 0 ? "partial" : "skipped");
            }}
            onSkip={() => checkin(b.id, s.start, 0, "skipped")}
            onUndo={() => undoCheckin(b.id, s.start)}
            onMove={() => {
              const t = window.prompt(`Move ${b.name} to (HH:MM, today):`, toClock(s.start * 60));
              if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return;
              const start = t.padStart(5, "0");
              update((p) => {
                p.locks = p.locks.filter((l) => !(l.workId === b.id && l.date === date && l.start === toClock(s.start * 60)));
                p.locks.push({ workId: b.id, date, hours: s.duration, start });
              });
            }}
            onFinish={() => record(view.done.has(b.id) ? removeEntries(log, (e) => e.kind === "done" && e.workId === b.id) : [entry({ kind: "done", workId: b.id, date })])}
          />
        ),
      };
    }),
  ].sort((a, b) => a.at - b.at);

  const replanNow = () => {
    if (inputs.replanFrom !== realToday) update((p) => void (p.replanFrom = realToday));
    resolve();
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-3 sm:p-4" data-testid="today-view">
      <div className="flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" aria-label="Previous day" disabled={date <= inputs.horizon.start} onClick={() => setDate((d) => addDays(d, -1))}>
          <ChevronLeft />
        </Button>
        <h2 className="text-base font-semibold">
          {isToday ? "Today" : WEEKDAY_SHORT[(new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7]} <span className="font-normal text-muted-foreground">{formatShort(date)}</span>
        </h2>
        <Button size="icon-sm" variant="ghost" aria-label="Next day" disabled={date >= inputs.horizon.end} onClick={() => setDate((d) => addDays(d, 1))}>
          <ChevronRight />
        </Button>
        {!isToday && realToday >= inputs.horizon.start && realToday <= inputs.horizon.end && (
          <Button size="xs" variant="ghost" onClick={() => setDate(realToday)}>
            Back to today
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">{day ? `${fmtH(day.allocated)} planned · ${fmtH(day.capacity)} free` : ""}</span>
      </div>

      <InstallPrompt />

      <Capture inputs={inputs} update={update} today={realToday} />

      <BigThree date={date} inputs={inputs} update={update} doneIds={view.done} />

      <Checklist date={date} inputs={inputs} log={log} record={record} />

      <ol className="flex flex-col gap-1" aria-label="Agenda">
        {rows.map((r) => r.node)}
        {rows.length === 0 && <li className="text-sm text-muted-foreground">Nothing planned{sched ? "" : " yet"}.</li>}
      </ol>

      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        {isToday && (
          <Button size="sm" variant="outline" onClick={replanNow} title="Keep what's checked in, plan the rest of today from now on, and leave accepted blocks where they are">
            <RefreshCw /> Re-plan from now
          </Button>
        )}
        {sched && (changes.length > 0 || !view.accepted) && (
          <Button size="sm" onClick={() => record([acceptEntry(sched, date)])} title="Keep this plan: later re-plans move as little of it as they can">
            <Check /> {view.accepted ? "Accept changes" : "Accept this plan"}
          </Button>
        )}
        {view.accepted && changes.length === 0 && <span className="text-xs text-muted-foreground">Plan accepted; nothing has moved since.</span>}
      </div>
      {changes.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground" aria-label="Changes since accepted">
          <li className="font-medium">Changed since you accepted the plan:</li>
          {changes.slice(0, 8).map((c) => (
            <li key={c.workId}>
              {inputs.work.find((w) => w.id === c.workId)?.name ?? c.name}:{" "}
              {[...c.less.map((x) => `−${fmtH(x.hours)} ${formatShort(x.date)}`), ...c.more.map((x) => `+${fmtH(x.hours)} ${formatShort(x.date)}`)].join(", ")}
            </li>
          ))}
          {changes.length > 8 && <li>and {changes.length - 8} more</li>}
        </ul>
      )}
    </div>
  );
}

function EventLine({ title, category, start, end }: { title: string; category: string; start: number; end: number }) {
  return (
    <li className="flex items-center gap-2 rounded-md bg-muted/30 px-2 py-1.5 text-sm">
      <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">
        {toClock(start)}–{toClock(end)}
      </span>
      <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: categoryColor(category) }} />
      <span className="truncate">{title}</span>
      {category && <span className="ml-auto text-xs text-muted-foreground">{category}</span>}
    </li>
  );
}

/** check-in buttons: finger-sized on a phone (36px), compact on a desktop */
const TOUCH = "size-9 sm:size-6";

function SessionLine(p: {
  name: string;
  color: string;
  start: number;
  duration: number;
  pinned: boolean;
  outside: boolean;
  status?: "done" | "partial" | "skipped";
  loggedHours?: number;
  taskDone: boolean;
  onDone: () => void;
  onPartial: () => void;
  onSkip: () => void;
  onUndo: () => void;
  onMove: () => void;
  onFinish: () => void;
}) {
  const clock = (h: number) => toClock(h * 60);
  return (
    <li className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border/60 px-2 py-1.5 text-sm", p.status === "skipped" && "opacity-60")}>
      <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">
        {clock(p.start)}–{clock(p.start + p.duration)}
      </span>
      <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
      <span className={cn("min-w-0 flex-1 truncate", p.status === "skipped" && "line-through", p.taskDone && "text-muted-foreground")}>{p.name}</span>
      {p.pinned && <Clock className="size-3 text-muted-foreground" aria-label="pinned" />}
      {p.outside && <span className="text-[10px] text-red-300">outside free time</span>}
      <span className="text-xs text-muted-foreground tabular-nums">
        {p.status === "partial" && p.loggedHours !== undefined ? `${fmtH(p.loggedHours)} of ` : ""}
        {fmtH(p.duration)}
      </span>
      {/* on a phone the buttons get their own line, so the name stays readable */}
      <span className="flex basis-full justify-end gap-0.5 sm:basis-auto">
        {p.status ? (
          <>
            <span className="px-1 text-xs text-emerald-300">{p.status === "done" ? "done" : p.status === "partial" ? "partly" : "skipped"}</span>
            <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Undo check-in for ${p.name}`} onClick={p.onUndo}>
              <Undo2 />
            </Button>
          </>
        ) : (
          <>
            <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Done: ${p.name}`} title="Done" onClick={p.onDone}>
              <Check />
            </Button>
            <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Partly: ${p.name}`} title="Partly (minutes)" onClick={p.onPartial}>
              <span className="text-[11px] font-semibold">½</span>
            </Button>
            <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Skipped: ${p.name}`} title="Skipped" onClick={p.onSkip}>
              <CircleSlash />
            </Button>
            <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Move: ${p.name}`} title="Move to another time today" onClick={p.onMove}>
              <Clock />
            </Button>
          </>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={p.taskDone ? `Reopen ${p.name}` : `Finish task: ${p.name}`}
          title={p.taskDone ? "Marked done; click to reopen" : "The whole task is finished"}
          onClick={p.onFinish}
          className={cn(TOUCH, p.taskDone && "text-emerald-300")}
        >
          <Flag />
        </Button>
      </span>
    </li>
  );
}

function Capture({ inputs, update, today }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; today: string }) {
  const [text, setText] = useState("");
  const c = text.trim() ? parseCapture(text, today) : null;
  const parent = c ? findParent(inputs.work, c.parentRef) : undefined;
  const submit = () => {
    if (!c) return;
    update((d) => void applyCapture(d, c, uid, PALETTE[d.work.filter((w) => !w.parent).length % PALETTE.length]));
    setText("");
  };
  return (
    <div className="flex flex-col gap-1">
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="Add a task: Ir al super 1h15 Wed 20:00"
        aria-label="Quick capture"
        className="h-9"
      />
      {c && (
        <span className="text-xs text-muted-foreground">
          {describeCapture(c, parent?.name)}
          {c.parentRef && !parent ? ` · no "${c.parentRef}" found` : ""} · Enter to add
        </span>
      )}
    </div>
  );
}

function BigThree({ date, inputs, update, doneIds }: { date: string; inputs: PlanInput; update: (m: Mutator, key?: string) => void; doneIds: Map<string, string> }) {
  const picked = inputs.work.filter((w) => w.today === date);
  const options = inputs.work.filter((w) => !hasChildren(inputs.work, w.id) && w.today !== date && (w.status ?? "next") === "next" && !doneIds.has(w.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Big 3">
      <Star className="size-4 text-amber-300" />
      <span className="text-xs font-medium text-muted-foreground">Big 3</span>
      {picked.map((w) => (
        <span key={w.id} className={cn("flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs", doneIds.has(w.id) && "text-muted-foreground line-through")}>
          <span className="inline-block size-2 rounded-full" style={{ background: w.color }} />
          {w.name}
          <button type="button" aria-label={`Remove ${w.name} from Big 3`} onClick={() => update((d) => void delete d.work.find((x) => x.id === w.id)!.today)}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      {picked.length < 3 && options.length > 0 && (
        <select
          aria-label="Add to Big 3"
          value=""
          onChange={(e) => {
            const id = e.target.value;
            if (id) update((d) => void (d.work.find((x) => x.id === id)!.today = date));
          }}
          className="h-6 rounded-md border border-dashed border-border bg-transparent px-1.5 text-xs text-muted-foreground"
        >
          <option value="">+ pick</option>
          {options.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      )}
      {picked.length === 0 && <span className="text-xs text-muted-foreground/70">the three things today is for</span>}
    </div>
  );
}

/**
 * What to see and tick today (TODO P3): markers on this day and the next
 * three, reminder nudges (they stay until ticked), and the daily checklist.
 */
function Checklist({ date, inputs, log, record }: { date: string; inputs: PlanInput; log: LogEntry[]; record: RecordLog }) {
  const ticks = viewLog(log).ticks;
  const ticked = (ref: string, d: string) => ticks.has(`${ref}@${d}`);
  const toggle = (ref: string, d: string) =>
    record(ticked(ref, d) ? removeEntries(log, (e) => e.kind === "tick" && e.ref === ref && e.date === d) : [entry({ kind: "tick", ref, date: d })]);
  const markers = inputs.markers.filter((m) => m.date >= date && m.date <= addDays(date, 3)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const nudges = nudgesFor(inputs, date, ticked);
  const habits = checklistOn(inputs.checklist, date);
  if (markers.length + nudges.length + habits.length === 0) return null;
  const Box = ({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) => (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick} className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-emerald-400 bg-emerald-400/20 text-emerald-300" : "border-border")}>
      {on && <Check className="size-3" />}
    </button>
  );
  return (
    <ul className="flex flex-col gap-1 rounded-md border border-border/60 p-2 text-sm" aria-label="Checklist">
      {markers.map((m) => (
        <li key={m.id} className="flex items-center gap-2">
          <Flag className={cn("size-3.5 shrink-0", m.kind === "deadline" || m.kind === "exam" ? "text-red-300" : "text-muted-foreground")} />
          <span className="flex-1 truncate">{m.title}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {m.date === date ? "today" : formatShort(m.date)}
            {m.time ? ` ${m.time}` : ""}
          </span>
        </li>
      ))}
      {nudges.map((n) => (
        <li key={n.ref} className="flex items-center gap-2">
          <Box on={false} onClick={() => toggle(n.ref, n.date)} label={`Tick: ${n.text}`} />
          <span className="flex-1 truncate">{n.text}</span>
          {n.date < date && <span className="text-[10px] text-amber-300">since {formatShort(n.date)}</span>}
        </li>
      ))}
      {habits.map((c) => {
        const on = ticked(`check:${c.id}`, date);
        return (
          <li key={c.id} className="flex items-center gap-2">
            <Box on={on} onClick={() => toggle(`check:${c.id}`, date)} label={`${on ? "Untick" : "Tick"}: ${c.title}`} />
            <span className={cn("flex-1 truncate", on && "text-muted-foreground line-through")}>{c.title}</span>
            <span className="text-xs text-muted-foreground">{c.minutes}m</span>
          </li>
        );
      })}
    </ul>
  );
}
