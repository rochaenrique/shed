"use client";

import { Popover } from "@base-ui/react/popover";
import { Bell, Blocks, CalendarDays, Clock, Flag, Folder, MoreHorizontal, NotebookPen, Pin, Waypoints, X } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { LogEntry } from "@/core/log";
import { cn } from "@/lib/utils";
import { useRunState, useTimer } from "@/lib/pomodoro";
import { clockLeft } from "@/logic/pomodoro-view";
import { clockText } from "@/logic/now-on";
import type { PomodoroRun } from "@/core/pomodoro";
import { inkOn, ringSays, type Act, type DaySquare, type HeadFact, type Kind, type MenuAct, type Ring, type State } from "@/logic/selected-view";
import { Keycap } from "./key-hints";
import { keylistKey } from "./roving";
import { useKeymap } from "./use-stores";

/**
 * The Selection view's one look, "The mix" (user, 2 Jan 2027; DESIGN §7): a head in the project's colour with a ring,
 * the name, where it stands, three numbers and five buttons that keep their places, then up to six sections of rows,
 * in two columns when there is room. A task, a project, a reminder, an event and a marker all use these pieces.
 */

// ───────────────────────── the head ─────────────────────────

const TONE: Record<State["tone"], string> = { now: "text-emerald-300", plan: "text-sky-300", done: "text-emerald-300", open: "text-foreground/80", late: "text-amber-300" };
const BAR: Record<HeadFact["tone"], string> = { own: "var(--own)", due: "#f87171", good: "#34d399", warn: "#fbbf24", plain: "#38bdf8" };

export function Head({ kind, color, place, state, facts, ring, name, notes, acts, menu, actsLabel, onPin, onClose, closeLabel = "Close" }: {
  kind: Kind;
  color: string;
  /** where it is: "Thesis · 1 of 3" */
  place?: string | null;
  state: State;
  facts: HeadFact[];
  ring: ReactNode;
  name: ReactNode;
  /** what to know about it now, under the head's numbers */
  notes?: ReactNode;
  acts: Act[];
  menu: MenuAct[][];
  actsLabel: string;
  onPin?: () => void;
  onClose?: () => void;
  closeLabel?: string;
}) {
  const now = state.tone === "now";
  return (
    <header
      className={cn("border-b-2 px-3 pt-1.5 pb-2.5 @min-[700px]/sel:grid @min-[700px]/sel:grid-cols-[minmax(0,1fr)_minmax(0,410px)] @min-[700px]/sel:items-end @min-[700px]/sel:gap-x-5 @min-[700px]/sel:px-3.5", now && "border-emerald-500!")}
      style={{ "--own": color, borderColor: `color-mix(in oklab, ${color} 55%, var(--background))`, background: `radial-gradient(75% 130% at 62px 55%, color-mix(in oklab, ${color} 30%, transparent), transparent 75%)` } as CSSProperties}
    >
      <div className="flex min-h-6 items-center gap-1.5 text-[11px] text-muted-foreground @min-[700px]/sel:col-span-2">
        <span className={cn("size-2.5 shrink-0", kind === "Event" ? "rounded-[1px]" : "rounded-full", kind === "Marker" && "rounded-none [clip-path:polygon(0_0,100%_30%,25%_60%,25%_100%,0_100%)]")} style={{ background: color }} aria-hidden />
        <span className="font-medium text-foreground">{kind}</span>
        {place && (
          <span className="min-w-0 truncate" title={`Where it is: ${place}`}>
            {place}
          </span>
        )}
        <span className="flex-1" />
        {onPin && (
          <Button size="icon-xs" variant="ghost" aria-label="Pin" onClick={onPin} title="Keep this open in a tab of its own while Selection follows what you click">
            <Pin />
          </Button>
        )}
        {onClose && (
          <Button size="icon-xs" variant="ghost" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <X />
          </Button>
        )}
      </div>
      {/* narrow: the numbers go under the ring, over the whole width */}
      <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 @min-[401px]/sel:grid-cols-[94px_minmax(0,1fr)] @min-[401px]/sel:items-center">
        <div className="row-span-2 size-[84px] self-center @min-[401px]/sel:row-span-1 @min-[401px]/sel:size-[94px]">{ring}</div>
        <div className="contents min-w-0 @min-[401px]/sel:block">
          <div className="min-w-0 self-end">{name}</div>
          <p className="mt-0.5 text-xs leading-[17px] text-muted-foreground tabular-nums" data-testid="selected-state">
            {now && <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-emerald-400" />}
            <span className={cn("font-semibold", TONE[state.tone])}>{state.word}</span> {state.text}
          </p>
          <dl className="col-span-2 mt-1.5 flex flex-wrap justify-between gap-x-3 gap-y-1 empty:hidden @min-[700px]/sel:justify-start @min-[700px]/sel:gap-x-6">
            {facts.map((f) => (
              <div key={f.under} className="flex flex-col-reverse border-l-[3px] pl-1.5 text-[11px] leading-[15px] whitespace-nowrap text-muted-foreground" style={{ borderColor: BAR[f.tone] }}>
                <dt>{f.under}</dt>
                <dd className="text-sm leading-[18px] font-semibold text-foreground tabular-nums">{f.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <Acts acts={acts} menu={menu} label={actsLabel} />
      {notes && <div className="mt-2 flex flex-col gap-1.5 text-xs empty:hidden @min-[700px]/sel:col-span-2">{notes}</div>}
    </header>
  );
}

const tipOf = (a: Act, key: string | undefined) => (a.off ? `${a.label}: ${a.word}` : [a.title, key && `(${key})`].filter(Boolean).join(" ") || undefined);

/** The five buttons and ⋯. One that can't be used stays where it is, grey, and its word says why; it is still reached with the keys and read out. */
function Acts({ acts, menu, label }: { acts: Act[]; menu: MenuAct[][]; label: string }) {
  const km = useKeymap();
  return (
    <div className="mt-2 grid grid-cols-[repeat(5,minmax(0,1fr))_30px] gap-1" role="toolbar" aria-label={label}>
      {acts.map((a) => {
        const main = a.id === "start" && !a.off;
        return (
          <button
            key={a.id}
            type="button"
            data-act={a.id}
            aria-disabled={a.off || undefined}
            title={tipOf(a, a.keys ? km.keys(a.keys)[0] : undefined)}
            onClick={() => !a.off && a.run?.()}
            className={cn(
              "flex min-h-12 min-w-0 flex-col items-center justify-center rounded-md border px-px text-[11px] leading-4 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring @min-[401px]/sel:text-[13px]",
              a.off ? "cursor-default border-border/60 bg-background/40 text-muted-foreground/70" : a.on ? "border-emerald-400 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30" : main ? "border-primary bg-primary text-primary-foreground hover:bg-primary/85" : "border-input bg-background/70 hover:bg-muted",
            )}
          >
            <span>{a.label}</span>{" "}
            <span className={cn("text-center text-[10px] leading-[11px] font-normal tracking-tighter text-balance @min-[401px]/sel:tracking-normal", main && !a.on ? "opacity-80" : a.on ? "text-emerald-200/80" : "text-muted-foreground")}>{a.word}</span>
          </button>
        );
      })}
      <More groups={menu} />
    </div>
  );
}

/** At the end of a row of ⋯: why it can't be used now, else its key. */
function MenuEnd({ m, combo }: { m: MenuAct; combo: string | undefined }) {
  if (m.why) return <span className="text-[11px] text-muted-foreground">{m.why}</span>;
  return combo ? <Keycap combo={combo} /> : null;
}

/** ⋯: what is done less often. The same keys as any list. */
function More({ groups }: { groups: MenuAct[][] }) {
  const km = useKeymap();
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<button type="button" aria-label="More actions" title="More actions" className="flex min-h-12 items-center justify-center rounded-md border border-input bg-background/70 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" />}>
        <MoreHorizontal className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={4} className="z-[60]">
          <Popover.Popup aria-label="More actions" className="max-h-[min(70vh,30rem)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-border bg-popover p-1 text-xs shadow-xl outline-none">
            <ul data-keylist onKeyDown={(e) => keylistKey(e.nativeEvent)} className="flex flex-col">
              {groups.filter((g) => g.length).map((g, i) =>
                g.map((m, j) => (
                  <li key={`${i}|${m.label}`} className={cn(i > 0 && j === 0 && "mt-1 border-t border-border/60 pt-1")}>
                    <button
                      type="button"
                      aria-disabled={m.why ? true : undefined}
                      title={m.title}
                      onClick={() => {
                        if (m.why) return;
                        setOpen(false);
                        m.run?.();
                      }}
                      className={cn("flex min-h-7 w-full items-center gap-2 rounded px-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", m.why ? "cursor-default text-muted-foreground/70" : "hover:bg-muted focus-visible:bg-muted", m.danger && !m.why && "text-red-300")}
                    >
                      <span className="flex-1">{m.label}</span> <MenuEnd m={m} combo={m.keys ? km.keys(m.keys)[0] : undefined} />
                    </button>
                  </li>
                )),
              )}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ───────────────────────── the ring ─────────────────────────

const C = 47;
const [OUT, IN] = [43, 33];
const arc = (r: number, from: number, to: number) => {
  const at = (u: number) => [C + r * Math.sin(2 * Math.PI * u), C - r * Math.cos(2 * Math.PI * u)];
  const whole = to - from >= 0.9999;
  const [a, b] = [at(from), at(whole ? from + 0.9999 : to)];
  return `M${a[0]} ${a[1]}A${r} ${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${b[0]} ${b[1]}`;
};

/**
 * Outside, the time done; inside, how much is marked. Pulled (or with the keys: arrows, a page, first and last) it sets how
 * far the task is, as its bar does; with a checklist it only shows it. The mark is made when it's let go, so a pull is one.
 */
export function ProgressRing({ ring: r, onSet, middle, name }: { ring: Ring; onSet: (part: number) => void; /** in the middle instead of the percentage */ middle?: ReactNode; name: string }) {
  const [held, setHeld] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const turn = useRef(0);
  const max = r.pull?.max ?? 1;
  const value = held ?? r.pull?.value ?? 0;
  const marked = r.pull ? value / max : r.marked;
  const unit = max <= 2 ? 0.1 : 1;
  const snap = (v: number) => Math.min(max, Math.max(0, Math.round(v / unit) * unit));
  const fromPointer = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect();
    const u = Math.atan2(e.clientX - b.left - b.width / 2, b.top + b.height / 2 - e.clientY) / (2 * Math.PI);
    const part = (u + 1) % 1;
    // past the top it stops at all or nothing, and doesn't jump to the other end
    const next = turn.current > 0.75 && part < 0.25 ? 1 : turn.current < 0.25 && part > 0.75 ? 0 : part;
    turn.current = next;
    setHeld(snap(next * max));
  };
  const keep = (v = held) => {
    setHeld(null);
    if (v !== null && v !== (r.pull?.value ?? 0)) onSet(v / max);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const big = Math.max(unit, max / 10);
    const to = { ArrowUp: value + unit, ArrowRight: value + unit, ArrowDown: value - unit, ArrowLeft: value - unit, PageUp: value + big, PageDown: value - big, Home: 0, End: max }[e.key];
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape" && held !== null) {
      e.preventDefault();
      e.stopPropagation();
      return setHeld(null);
    }
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    setHeld(snap(to));
  };
  const says = ringSays(r, value);
  const knob = marked ?? 0;
  const pct = marked ?? r.time;
  const shown = (
    <>
      <svg ref={svg} viewBox="0 0 94 94" className="size-full" aria-hidden>
        <circle cx={C} cy={C} r={OUT} fill="none" strokeWidth={4} className="stroke-foreground/12" />
        {r.parts.length ? (
          r.parts.map((p, i) => {
            const from = r.parts.slice(0, i).reduce((s, x) => s + x.share, 0);
            const gap = r.parts.length > 1 ? Math.min(0.006, p.share / 4) : 0;
            return (
              <g key={p.id}>
                <path d={arc(IN, from + gap, from + p.share - gap)} fill="none" stroke={p.color} strokeOpacity={0.25} strokeWidth={10} />
                {p.done > 0 && <path d={arc(IN, from + gap, from + gap + (p.share - 2 * gap) * Math.min(1, p.done))} fill="none" stroke={p.color} strokeWidth={10} />}
              </g>
            );
          })
        ) : (
          <circle cx={C} cy={C} r={IN} fill="none" strokeWidth={10} className="stroke-foreground/10" />
        )}
        {!!r.time && <path d={arc(OUT, 0, Math.min(1, r.time))} fill="none" stroke="#34d399" strokeWidth={4} />}
        {!r.parts.length && !!marked && <path d={arc(IN, 0, Math.min(1, marked))} fill="none" stroke={r.stale ? "var(--muted-foreground)" : r.color} strokeWidth={10} />}
        {r.pull && <circle cx={C + IN * Math.sin(2 * Math.PI * knob)} cy={C - IN * Math.cos(2 * Math.PI * knob)} r={6} fill="#fff" stroke="var(--background)" strokeWidth={2} />}
      </svg>
      <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
        {middle && held === null ? (
          middle
        ) : (
          <>
            <span className="text-[15px] font-bold tabular-nums">{pct === null ? "–" : `${Math.round(pct * 100)}%`}</span>
            <span className="mt-0.5 text-[9.5px] text-muted-foreground">{marked !== null ? (held !== null ? "let go" : "marked") : pct !== null ? "done" : "no length"}</span>
          </>
        )}
      </span>
    </>
  );
  if (!r.pull)
    return (
      <div role="img" aria-label={`How far ${name} is: ${says}${r.why ? `. Can't be pulled: ${r.why}` : ""}`} title={`${says}${r.why ? `. It can't be pulled: ${r.why}` : ""}`} className="relative size-full" data-testid="progress-ring">
        {shown}
      </div>
    );
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`How far is ${name}`}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={says}
      title={`${says}. Pull it to say how far you are (or the arrow keys)`}
      data-testid="progress-ring"
      className="relative size-full cursor-grab touch-none rounded-full outline-none select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const b = e.currentTarget.getBoundingClientRect();
        // the middle isn't the ring: a press there sets nothing
        if (Math.hypot(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) < b.width * 0.24) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        // it goes where it is pressed
        turn.current = 0.5;
        fromPointer(e);
      }}
      onPointerMove={(e) => held !== null && e.buttons === 1 && fromPointer(e)}
      onPointerUp={() => held !== null && keep()}
      onPointerCancel={() => setHeld(null)}
      onKeyDown={onKeyDown}
      onKeyUp={() => held !== null && keep()}
      onBlur={() => held !== null && keep()}
    >
      {shown}
    </div>
  );
}
/** What fills the ring's middle while the task is timed: its own clock, the only thing that changes each second. */
export function RunClock({ run, log, id }: { run: PomodoroRun; log: LogEntry[]; id: string }) {
  return run.timer ? <TimerClock log={log} id={id} /> : <PomodoroClock run={run} />;
}
const Counting = ({ text, under, paused }: { text: string; under: string; paused: boolean }) => (
  <>
    <span className={cn("text-[14px] font-bold tracking-tight tabular-nums", paused && "text-muted-foreground")}>{text}</span>
    <span className={cn("mt-0.5 text-[9.5px]", paused ? "text-muted-foreground" : "text-emerald-300")}>{paused ? "paused" : under}</span>
  </>
);
function TimerClock({ log, id }: { log: LogEntry[]; id: string }) {
  const v = useTimer(log, "clock")?.view;
  const ms = v?.on.find((x) => x.id === id)?.ms;
  return v && ms !== undefined ? <Counting text={clockText(ms)} under="timer" paused={v.paused} /> : null;
}
function PomodoroClock({ run }: { run: PomodoroRun }) {
  const s = useRunState(run, "clock");
  return <Counting text={clockLeft(s.left)} under={s.phase === "rest" ? "rest" : "focus"} paused={s.paused} />;
}
/** A ring with one thing in its middle, for what has no progress of its own: an event's face, a marker's days, a reminder's bell. */
export function FaceRing({ part, color, says, children }: { /** how full it is, 0 to 1 */ part: number | null; color: string; says: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={says} title={says} className="relative size-full">
      <svg viewBox="0 0 94 94" className="size-full" aria-hidden>
        <circle cx={C} cy={C} r={38} fill="none" strokeWidth={8} className="stroke-foreground/10" />
        {!!part && <path d={arc(38, 0, Math.min(1, part))} fill="none" stroke={color} strokeWidth={8} />}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none">{children}</span>
    </div>
  );
}
/** A part of the day on a clock's face (twelve hours round), with its hands' time in the middle. */
export function ClockFace({ start, end, color, says, children }: { /** minutes of the day */ start: number; end: number; color: string; says: string; children: ReactNode }) {
  const [from, long] = [(start % 720) / 720, Math.min(1, Math.max(0, end - start) / 720)];
  return (
    <div role="img" aria-label={says} title={says} className="relative size-full">
      <svg viewBox="0 0 94 94" className="size-full" aria-hidden>
        <circle cx={C} cy={C} r={38} fill="none" strokeWidth={8} className="stroke-foreground/10" />
        {long > 0 && <path d={arc(38, from, from + long)} fill="none" stroke={color} strokeWidth={8} />}
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1={C} y1={i % 3 ? 2.5 : 1} x2={C} y2={5} stroke="var(--muted-foreground)" strokeWidth={i % 3 ? 1 : 2} transform={`rotate(${i * 30} ${C} ${C})`} />
        ))}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none">{children}</span>
    </div>
  );
}
export const BellFace = ({ on }: { on: boolean }) => <Bell className={cn("size-7", on ? "text-emerald-300" : "text-violet-300")} />;

// ───────────────────────── the sections ─────────────────────────

const ICONS = { when: CalendarDays, how: Clock, deps: Waypoints, sessions: Blocks, plan: Folder, notes: NotebookPen, day: Flag };
const TINT = { when: "#f87171", how: "#34d399", deps: "#a78bfa", sessions: "#fbbf24", plan: "#60a5fa", notes: "#94a3b8", day: "#38bdf8" };

/** The body: one column, or two when there is room, each section always in the same one. */
export function Body({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="grid gap-x-6 px-3 pb-3 @min-[700px]/sel:grid-cols-2 @min-[700px]/sel:px-3.5">
      <div className="min-w-0 [&>section:last-child]:border-b @min-[700px]/sel:[&>section:last-child]:border-b-0">{left}</div>
      <div className="min-w-0">{right}</div>
    </div>
  );
}
export function Part({ id, title, children }: { id: keyof typeof ICONS; title: string; children: ReactNode }) {
  const Icon = ICONS[id];
  return (
    <section aria-label={title} data-part={id} className="grid gap-1.5 border-b border-border/70 py-2.5 last:border-b-0">
      <h4 className="flex items-center gap-1.5 text-xs leading-[18px] font-semibold">
        <Icon className="size-3.5" style={{ color: TINT[id] }} aria-hidden />
        {title}
      </h4>
      {children}
    </section>
  );
}
/** One setting: its name, and what it is set with. */
export function Row({ label, title, children, tall }: { label: string; title?: string; children: ReactNode; /** its control needs the whole width; "narrow": only in a narrow panel */ tall?: boolean | "narrow" }) {
  return (
    <div className={cn("grid gap-x-1.5 gap-y-0.5 text-xs", tall ? "grid-cols-1" : "grid-cols-[78px_minmax(0,1fr)]", tall !== true && "@min-[401px]/sel:grid-cols-[92px_minmax(0,1fr)]")} data-row={label}>
      <span className={cn("text-muted-foreground", tall === true ? "leading-5" : "py-1 leading-5", title && "cursor-help")} title={title}>
        {label}
      </span>
      <div className="flex min-h-7 min-w-0 flex-col justify-center gap-1.5">{children}</div>
    </div>
  );
}
/** Things side by side in a row, going on to the next line when they must. */
export const Line = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn("flex min-w-0 flex-wrap items-center gap-1.5", className)}>{children}</div>;

/** The days ahead, one square each: today, those with time for it, and where it ends. */
export function DaySquares({ days, color, onShowDay }: { days: DaySquare[]; color: string; onShowDay?: (d: string) => void }) {
  const fine = days.length > 14;
  return (
    <span role="img" aria-label={`The next ${days.length} days: ${days.filter((d) => d.has || d.due).map((d) => d.says).join("; ") || "none with time for it"}`} className={cn("flex flex-wrap", fine ? "gap-px" : "gap-[3px]")}>
      {days.map((d) => (
        <span
          key={d.date}
          title={d.says}
          onClick={onShowDay && (() => onShowDay(d.date))}
          className={cn("h-[15px]", fine ? "w-[5px]" : "w-3", onShowDay && "cursor-pointer", !d.has && !d.due && "bg-muted", d.today && "outline outline-1 outline-offset-1 outline-red-400")}
          style={d.due ? { background: "#f87171" } : d.has ? { background: color } : undefined}
        />
      ))}
    </span>
  );
}
/** A project's colour as a chip's background, with the text that reads on it. */
export const onColor = (color: string): CSSProperties => ({ background: color, color: inkOn(color) });
