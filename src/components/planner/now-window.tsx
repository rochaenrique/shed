"use client";

import { Check, ClockArrowUp, Pause, Play, Square, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { inDesktopApp } from "@/lib/plan-store";
import { cn } from "@/lib/utils";
import { endsText, later, nowText, shownText, turned, turnNumber, type NowOn } from "@/logic/now-on";
import { NOW_SIZE, smallLayout, smallWindowSize } from "@/logic/small-window";
import { StepRing, tint } from "./steps";
import { Tomato } from "./pomodoro-face";
import { smallWindowPlace, type NowPress } from "./now-on-watch";
import { useShown, useSmallWindowSee } from "./use-stores";
import { useTauriEvent } from "./use-tauri-event";

/**
 * The small window over the other ones (desktop app; DESIGN.md §8.10): the task on now, its time and what's left of it.
 * The main window has the plan: it says what is on (`now-data`) and does what is pressed here (`now-press`); in between
 * this one counts by itself. It never takes the keys from the window you work in, and is dragged by any part that isn't
 * a button.
 */
export function NowWindow() {
  const [{ on, next }, setData] = useState<{ on: NowOn | null; next: number | null }>({ on: null, next: null });
  const [now, setNow] = useState(0);
  useTauriEvent<{ on: NowOn; next: number | null }>("now-data", (d) => {
    setData(d);
    setNow(Date.now());
  });
  useEffect(() => void send("now-request", null), []);

  // each second, on it; what ran out is the main window's to say
  const asked = useRef<number | null>(null);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (next !== null && t >= next && asked.current !== next) {
        asked.current = next;
        void send("now-request", null);
      }
      timer = setTimeout(tick, 1000 - ((t - on.at) % 1000) + 5);
    };
    tick();
    return () => clearTimeout(timer);
  }, [on, next]);

  // where it's put is kept, and it opens there again
  useEffect(() => {
    if (!inDesktopApp()) return;
    let stop: (() => void) | null = null;
    let alive = true;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().onMoved(({ payload: { x, y } }) => smallWindowPlace.set(x, y)))
      .then((u) => (alive ? (stop = u) : u()));
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  // its size too, dragged by the edges (logic/small-window.ts)
  useEffect(() => {
    if (!inDesktopApp()) return;
    const kept = () => smallWindowSize.set(window.innerWidth, window.innerHeight);
    window.addEventListener("resize", kept);
    return () => window.removeEventListener("resize", kept);
  }, []);

  // nothing in it scrolls: two fingers on a touchpad moved it (and the web view's own bounce)
  useEffect(() => {
    const still = (e: Event) => e.preventDefault();
    window.addEventListener("wheel", still, { passive: false });
    return () => window.removeEventListener("wheel", still);
  }, []);

  if (!inDesktopApp()) return <p className="p-4 text-sm text-muted-foreground">This page is the desktop app&apos;s small window.</p>;
  return on ? <NowCard on={later(on, Math.max(now, on.at))} press={(p) => void send("now-press", p)} onDrag={drag} onSize={stretch} /> : <main className={frame} />;
}

/** The whole window, its corners rounded as Windows rounds a window's. */
const frame = "fixed inset-0 flex cursor-default flex-col overflow-hidden rounded-lg text-foreground select-none";

const EDGES = [
  ["North", "inset-x-2 top-0 h-1.5 cursor-ns-resize"],
  ["South", "inset-x-2 bottom-0 h-1.5 cursor-ns-resize"],
  ["West", "inset-y-2 left-0 w-1.5 cursor-ew-resize"],
  ["East", "inset-y-2 right-0 w-1.5 cursor-ew-resize"],
  ["NorthWest", "top-0 left-0 size-2.5 cursor-nwse-resize"],
  ["NorthEast", "top-0 right-0 size-2.5 cursor-nesw-resize"],
  ["SouthWest", "bottom-0 left-0 size-2.5 cursor-nesw-resize"],
  ["SouthEast", "right-0 bottom-0 size-2.5 cursor-nwse-resize"],
] as const;
type Edge = (typeof EDGES)[number][0];
const eachResize = (l: () => void) => (window.addEventListener("resize", l), () => window.removeEventListener("resize", l));

export function NowCard({ on, press, onDrag, onSize }: { on: NowOn; press: (p: NowPress) => void; onDrag?: () => void; onSize?: (edge: Edge) => void }) {
  const shown = useShown();
  const see = useSmallWindowSee();
  const [w, h] = [useSyncExternalStore(eachResize, () => window.innerWidth, () => NOW_SIZE.usual[0]), useSyncExternalStore(eachResize, () => window.innerHeight, () => NOW_SIZE.usual[1])];
  const t = nowText(on, shown);
  const ends = endsText(on);
  const withEnd = (s?: string) => [ends, s].filter(Boolean).join(" · ") || undefined;
  const size = smallLayout(w, h, t.clock.length + (on.pomodoro ? 2.5 : 0));
  const quiet = on.state !== "going";
  const icon = "flex size-6 flex-none items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-3.5";
  const says = on.asks ? "Still working? Say so in shed." : [size.shape === "tall" && t.says, ...t.left].filter(Boolean).join(" · ");
  const only = on.tasks.length === 1 ? on.tasks[0] : null;
  const number = (
    <span className="flex min-w-0 items-center gap-1.5">
      {on.pomodoro && (
        <span className="flex-none" style={{ width: size.number * 1.1, height: size.number * 1.1 }}>
          <Tomato part={on.pomodoro.length ? (on.period ?? 0) / on.pomodoro.length : 0} rest={on.pomodoro.kind === "rest"} className="size-full" />
        </span>
      )}
      <span role="timer" title={withEnd(size.shape === "number" ? `${only?.name ?? "On now"}: ${t.says}` : undefined)} style={{ fontSize: size.number }} className={cn("leading-[1.15] font-semibold tabular-nums", quiet && "text-muted-foreground", t.over && "text-amber-300")}>
        {t.turns ? (
          <button type="button" className="rounded tabular-nums hover:bg-muted" onClick={() => turnNumber(on)} title={withEnd(`Press for ${shownText(turned(on, shown))}`)}>
            {t.clock}
          </button>
        ) : (
          t.clock
        )}
      </span>
    </span>
  );
  const buttons = (
    <>
      {only?.done && <Done name={only.name} onClick={() => press({ do: "done", id: only.id })} className={icon} />}
      {!on.pomodoro && (
        <button type="button" className={icon} onClick={() => press({ do: "pomodoro" })} aria-label="Start a pomodoro" title="Pomodoro: focus and rest, from now">
          <Tomato part={1} className="size-4" />
        </button>
      )}
      {on.how === "timer" && (
        <button type="button" className={icon} onClick={() => press({ do: "fix" })} aria-label="Set the time right" title="Not right? Say in shed when you began, stopped or had a break">
          <ClockArrowUp />
        </button>
      )}
      {on.how !== "block" && (
        <>
          <button type="button" className={icon} onClick={() => press({ do: "pause" })} aria-label={on.state === "paused" ? "Go on" : "Pause"} title={on.state === "paused" ? "Go on" : "Pause"}>
            {on.state === "paused" ? <Play /> : <Pause />}
          </button>
          <button type="button" className={icon} onClick={() => press({ do: "stop" })} aria-label="Stop" title="Stop, and say in shed where the time went">
            <Square />
          </button>
        </>
      )}
    </>
  );
  return (
    <main
      className={frame}
      data-shape={size.shape}
      style={{ background: `color-mix(in oklab, var(--color-background) ${100 - see}%, transparent)` }}
      onPointerDown={(e) => {
        if (e.button === 0 && !(e.target as HTMLElement).closest("button, [data-edge]")) onDrag?.();
      }}
    >
      {only?.marks?.time ? <span aria-hidden className={cn("pointer-events-none absolute inset-0", tint(only.marks).className)} style={tint(only.marks).style} /> : null}
      <div className="relative flex h-1 flex-none" aria-hidden>
        {on.tasks.length ? on.tasks.map((x) => <span key={x.id} className={cn("flex-1", quiet && "opacity-40")} style={{ background: x.color }} />) : <span className="flex-1 bg-muted" />}
      </div>
      <div className={cn("relative flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2.5 py-1", size.shape === "number" && "items-center")}>
        {size.name && (
          <div className="flex w-full flex-none items-center gap-1">
            <span className="flex min-w-0 flex-1 items-center gap-1 text-sm font-medium">
              {on.tasks.length ? (
                on.tasks.map((x, i) => (
                  <span key={x.id} className="flex min-w-0 items-center gap-1">
                    {i > 0 && <span className="text-muted-foreground">+</span>}
                    {x.marks?.ring && <StepRing {...x.marks.ring} color={x.marks.color} title={x.marks.says} />}
                    <button type="button" onClick={() => press({ do: "open", id: x.id })} title={`${x.project ? `${x.project} · ` : ""}${x.name}: open it in shed`} className="truncate text-left hover:underline">
                      {x.name}
                    </button>
                    {/* several on: each has its own tick, where the names still have room beside them */}
                    {on.tasks.length > 1 && w >= 250 && x.done && <Done name={x.name} onClick={() => press({ do: "done", id: x.id })} className={icon} />}
                  </span>
                ))
              ) : (
                <button type="button" onClick={() => press({ do: "open" })} title="Open shed" className="truncate text-left text-muted-foreground hover:underline">
                  Not sure yet
                </button>
              )}
              {only?.project && w >= 250 && <span className="flex-none truncate text-xs font-normal text-muted-foreground">{only.project}</span>}
            </span>
            <button type="button" className={icon} onClick={() => press({ do: "hide" })} aria-label="Hide until something else is on" title="Hide until something else is on (Desktop settings turn it off)">
              <X />
            </button>
          </div>
        )}
        {size.shape === "row" ? (
          <div className="flex items-center gap-1">
            {number}
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums" title={withEnd()}>{t.says}</span>
            {buttons}
          </div>
        ) : (
          number
        )}
        {size.lines > 0 && (
          <p className={cn("flex-none overflow-hidden text-xs tabular-nums", size.lines > 1 ? "line-clamp-2" : "truncate", on.asks ? "text-amber-300" : "text-muted-foreground")} title={withEnd(says)}>
            {says || "\u00a0"}
          </p>
        )}
        {size.next && (
          <p className="flex h-[18px] flex-none items-center gap-1 text-xs text-muted-foreground" data-testid="now-next">
            {on.next ? (
              <>
                Next: <span className="size-2 flex-none rounded-full" style={{ background: on.next.color }} /> <span className="truncate text-foreground/80">{on.next.name}</span> <span className="flex-none tabular-nums">{on.next.when}</span>
              </>
            ) : (
              "Nothing after it today"
            )}
          </p>
        )}
        {size.shape === "tall" && <div className="flex flex-none items-center gap-1">{buttons}</div>}
      </div>
      {/* over the colour too, so both follow the corners */}
      <span className="pointer-events-none absolute inset-0 rounded-lg border border-foreground/20" aria-hidden />
      {/* no title bar and no frame: the edges size it */}
      {onSize && EDGES.map(([edge, at]) => <span key={edge} data-edge={edge} aria-hidden className={cn("absolute", at)} onPointerDown={(e) => e.button === 0 && onSize(edge)} />)}
    </main>
  );
}

const Done = ({ name, onClick, className }: { name: string; onClick: () => void; className: string }) => (
  <button type="button" className={className} onClick={onClick} aria-label={`Done: ${name}`} title={`Done: ${name}`}>
    <Check />
  </button>
);

async function send(event: string, payload: unknown) {
  if (!inDesktopApp()) return;
  const { emitTo } = await import("@tauri-apps/api/event");
  await emitTo("main", event, payload).catch(() => {});
}
const drag = () => void import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().startDragging()).catch(() => {});
const stretch = (edge: Edge) => void import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().startResizeDragging(edge)).catch(() => {});
