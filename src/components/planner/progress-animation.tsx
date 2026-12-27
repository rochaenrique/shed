"use client";

import { Car, ChevronDown, ChevronUp, Maximize2 } from "lucide-react";
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { Button } from "@/components/ui/button";
import type { ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { canDraw, openGarage, type GarageHandle, type GaragePlace } from "@/lib/garage/client";
import type { GarageState, Hand } from "@/lib/garage/messages";
import { useRunPulse } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import { carLook } from "@/logic/car-look";
import { runCommand, runCommandOn } from "@/logic/commands";
import { PLACES } from "@/logic/garage-view";
import { animatedNow, ANIMATIONS, animationOf, animationText, canAnimate, dayKey, onStepSeen, setAnimation, setStepSeen, shownOf, stepBack, stepSeen, stepsSeen, type Shown } from "@/logic/progress-animation";
import { useNow, useToday } from "./use-now";
import { useSwitch } from "./use-stores";

/**
 * A project's progress animation in the places that show one (DESIGN.md §8.11): behind Focus, in Pomodoro and in the
 * project's own panel. Which project, how far it is and the words are logic/progress-animation.ts; the drawing is a worker of its
 * own (lib/garage), so nothing here renders while it moves. The large view is garage-large.tsx.
 */

const never = () => () => {};
const useCanDraw = () => useSyncExternalStore(never, canDraw, () => false);
/** The steps that have played, changed or not: a project that has driven away leaves its place to the next. */
const useStepsSeen = () => useSyncExternalStore(onStepSeen, stepsSeen, () => "{}");

type Here = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[] };
/** A project's picture as it is now, or a List day's (`dayKey`); it follows the timer, a minute at a time. */
export function useShown({ inputs, sched, log }: Here, project: string | null): Shown | null {
  const { run, now } = useRunPulse();
  const today = useToday();
  const minute = useNow();
  return useMemo(() => (project ? shownOf({ inputs, sched, log, run, now, today, minute }, project) : null), [inputs, sched, log, project, run, now, today, minute]);
}

/** After a hand let go of a small picture, the story's own camera comes back. */
const BACK = 20_000;
const FINE: AddEventListenerOptions = { passive: false };

export interface PictureHandle {
  hand(h: Hand): void;
}
/**
 * The drawing alone. It gives its canvas to the worker, which a canvas can do only once, so the canvas is made here and
 * not by React. A drag looks around; `large`, the wheel and two fingers come closer, and the right button moves sideways.
 */
export function Picture({ place, shown, className, onState, onPress, ref, children }: { place: GaragePlace; shown: Shown; className?: string; onState?: (s: GarageState) => void; /** pressed, not dragged */ onPress?: () => void; ref?: Ref<PictureHandle>; children?: React.ReactNode }) {
  const large = place === "large";
  const able = useCanDraw();
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<GarageHandle | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { project, percent, done, working, step, name, color } = shown;

  const said = useEffectEvent((s: GarageState) => onState?.(s));
  useEffect(() => {
    const el = box.current;
    if (!able || !el) return;
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    el.append(canvas);
    const h = openGarage(canvas, place, { state: said, drawn: () => setDrawn(true), seen: setStepSeen, failed: setFailed });
    handle.current = h;
    const size = new ResizeObserver(([e]) => {
      const px = e.devicePixelContentBoxSize?.[0];
      const k = window.devicePixelRatio || 1;
      h.size(px?.inlineSize ?? e.contentRect.width * k, px?.blockSize ?? e.contentRect.height * k);
    });
    size.observe(el);
    const sight = new IntersectionObserver((es) => h.see(es[es.length - 1].isIntersecting), { threshold: 0.1 });
    if (place === "large") h.see(true);
    else sight.observe(el);
    return () => {
      size.disconnect();
      sight.disconnect();
      if (place === "large") h.hand({ do: "camera", to: "story" });
      h.close();
      handle.current = null;
      canvas.remove();
      setDrawn(false);
    };
  }, [able, place]);
  useEffect(() => {
    stepBack(project, step);
    handle.current?.tell({ project, look: carLook(project, color), percent: percent ?? 0, done, working, seen: stepSeen(project) });
  }, [able, place, project, percent, done, working, step, color]);
  useImperativeHandle(ref, () => ({ hand: (h) => handle.current?.hand(h) }), []);

  // ---- by hand
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef({ far: 0, slides: false });
  const back = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(back.current), []);
  const letGo = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size || large) return;
    if (press.current.far < 5) return;
    clearTimeout(back.current);
    back.current = setTimeout(() => handle.current?.hand({ do: "camera", to: "story" }), BACK);
  };
  const drag = (e: React.PointerEvent) => {
    const all = pointers.current;
    const was = all.get(e.pointerId);
    const h = handle.current;
    if (!was || !h) return;
    const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
    press.current.far += Math.hypot(dx, dy);
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    all.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (press.current.far < 5) return;
    const tall = e.currentTarget.clientHeight || 1;
    if (large && other) {
      // two fingers: apart comes closer, together they move it
      const apart = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
      h.hand({ do: "closer", by: apart(was) / apart({ x: e.clientX, y: e.clientY }) });
      h.hand({ do: "slide", dx: dx / 2 / tall, dy: dy / 2 / tall });
    } else if (large && press.current.slides) h.hand({ do: "slide", dx: dx / tall, dy: dy / tall });
    else h.hand({ do: "turn", dx, dy });
  };
  useEffect(() => {
    const el = box.current;
    if (!large || !el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      handle.current?.hand({ do: "closer", by: Math.exp(Math.max(-80, Math.min(80, e.deltaMode ? e.deltaY * 30 : e.deltaY)) * 0.0016) });
    };
    el.addEventListener("wheel", wheel, FINE);
    return () => el.removeEventListener("wheel", wheel, FINE);
  }, [large]);

  const text = animationText(shown);
  if (!able || failed !== null)
    return (
      <p className={cn("text-xs text-muted-foreground", large && "p-4")} data-testid="garage-failed">
        The picture can&apos;t be drawn here{failed ? `: ${failed}` : "."}
      </p>
    );
  return (
    <div className={cn("relative overflow-hidden bg-[#14191e]", className)} data-testid="garage" data-place={place} data-drawn={drawn || undefined}>
      <div
        ref={box}
        role="img"
        aria-label={`Garage of ${name}. ${text.at}. ${text.next}`}
        title={onPress && "Drag to look around. Press to open it large"}
        className={cn("absolute inset-0 cursor-grab select-none active:cursor-grabbing", large ? "touch-none" : "touch-pan-y")}
        onContextMenu={(e) => large && e.preventDefault()}
        onPointerDown={(e) => {
          if (!pointers.current.size) press.current = { far: 0, slides: e.button === 2 || e.button === 1 || e.shiftKey };
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture?.(e.pointerId);
          clearTimeout(back.current);
        }}
        onPointerMove={drag}
        onPointerUp={(e) => {
          if (press.current.far < 5 && e.button === 0 && pointers.current.size === 1) onPress?.();
          letGo(e);
        }}
        onPointerCancel={letGo}
      />
      {!drawn && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#93a1a8]">Drawing the garage…</p>}
      {children}
    </div>
  );
}

/** "Thesis · 42% · Panels and wheels", what comes next, and the way to mark the project done once all of it is. */
export function PictureText({ shown, onOpen, children }: { shown: Shown; onOpen?: (project: string) => void; children?: React.ReactNode }) {
  const { at, next } = animationText(shown);
  const rest = shown.working || shown.done || shown.ready ? "" : ` They are on a break until the timer runs${shown.day ? "" : " on one of its tasks"}.`;
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs" title={`${next}.${rest}`.replace("..", ".")}>
      {onOpen && shown.day && <span className="shrink-0 font-medium">{shown.name}</span>}
      {onOpen && !shown.day && (
        <button type="button" className="min-w-0 truncate font-medium hover:underline" onClick={() => onOpen(shown.project)} title={`Open “${shown.name}”`}>
          {shown.name}
        </button>
      )}
      <span className="shrink-0 tabular-nums" data-testid="garage-at">
        {onOpen && "· "}
        {at}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{next}</span>
      {shown.ready && (
        <Button size="xs" variant="outline" onClick={() => runCommandOn("task-done", shown.project)} title={`Marks “${shown.name}” done, and the car drives away`}>
          Mark it done
        </Button>
      )}
      {children}
    </div>
  );
}

const Large = ({ project }: { project: string }) => (
  <Button size="icon-xs" variant="ghost" aria-label="Open it large" title="Open it large, to look and walk around" onClick={() => runCommandOn("garage-open", project)}>
    <Maximize2 />
  </Button>
);

/** The picture of the project worked on now, for a view, or of the List day it is on; null with none to show. */
function useShownNow({ inputs, sched, log }: Here, day?: ISODate): Shown | null {
  const { run, now } = useRunPulse();
  const today = useToday();
  const minute = useNow();
  const seen = useStepsSeen();
  const project = useMemo(
    () => (day ? dayKey(day) : inputs.work.some((w) => w.animation) ? animatedNow({ inputs, sched, log, run, now, today, minute }, stepSeen, true) : null),
    // (`seen`: what stepSeen reads)
    [inputs, sched, log, run, now, today, minute, seen, day], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return useShown({ inputs, sched, log }, project);
}

/** The picture gets out of the way while the view over it is used, and is back this long after: at rest on it, and once the pointer left it, ms. */
const AT_REST = 4000;
const LEFT = 700;
/**
 * Focus, with the picture of the project worked on behind it, or on a List day (`day`) that of the day's hours: it fills the lower part of the view and fades into the app.
 * Pressing, typing or pointing at anything of Focus dims it; beside that a drag looks around. With the switch off, or no
 * project to show, Focus is as it is without one.
 */
export function FocusStage({ inputs, sched, log, day, title, onOpen, children }: Here & { day?: ISODate; title: React.ReactNode; onOpen: (workId: string) => void; children: React.ReactNode }) {
  const shown = useShownNow({ inputs, sched, log }, day);
  const of = shown && (shown.day ? "the day's hours" : `“${shown.name}”`);
  const on = useSwitch(PLACES.focus.shows);
  const behind = on && !!shown;
  const [used, setUsed] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);
  const inUse = (e: React.SyntheticEvent, back = AT_REST) => {
    // (the picture's own line and button aren't in its way)
    if (!behind || (e.target as Element).closest?.("[data-of-picture]")) return;
    clearTimeout(rest.current);
    rest.current = setTimeout(() => setUsed(false), back);
    if (back === AT_REST) setUsed(true);
  };
  return (
    <div className={cn(behind && "relative flex min-h-full flex-col")} data-testid="today-view">
      {behind && (
        <div className="absolute inset-0 flex flex-col justify-end">
          <Picture
            place="focus"
            shown={shown}
            className={cn(
              "sticky bottom-0 aspect-[17/10] max-h-[74%] min-h-80 w-full shrink-0 transition-opacity mask-intersect [mask-image:linear-gradient(to_bottom,transparent,black_38%),linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]",
              used ? "opacity-15 duration-300" : "duration-1000",
            )}
          />
        </div>
      )}
      <div
        className={cn("mx-auto flex w-full max-w-3xl flex-col gap-4 p-3 @xl:p-4", behind && "pointer-events-none relative flex-1 *:pointer-events-auto")}
        data-used={(behind && used) || undefined}
        onPointerMove={inUse}
        onPointerDown={inUse}
        onKeyDown={inUse}
        onPointerLeave={(e) => inUse(e, LEFT)}
      >
        <div className="flex items-center gap-2">
          {title}
          {shown && (
            <Button size="icon-xs" variant="ghost" className={cn("ml-auto", on ? "text-sky-300" : "text-muted-foreground")} data-of-picture aria-pressed={on} aria-label="Picture behind Focus" title={on ? `Focus without the picture of ${of}` : `Show the progress of ${of} as a picture behind Focus`} onClick={() => runCommand(`animation-focus-${on ? "off" : "on"}`)}>
              <Car />
            </Button>
          )}
        </div>
        {children}
        {behind && (
          <>
            {/* room to see it */}
            <div className="pointer-events-none! min-h-40 flex-1" aria-hidden />
            <section className="rounded-md bg-background/70 px-2 py-1" aria-label="Progress animation" data-testid="progress-animation" data-of-picture>
              <PictureText shown={shown} onOpen={onOpen}>
                <span className="-my-1 flex">
                  <Large project={shown.project} />
                </span>
              </PictureText>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/** Where a view shows the project worked on: the picture and its line, or, folded, the line alone. Nothing with no project to show. */
export function ProgressHere({ place, inputs, sched, log, onOpen, className }: Here & { place: Exclude<keyof typeof PLACES, "focus">; onOpen: (workId: string) => void; className?: string }) {
  const shown = useShownNow({ inputs, sched, log });
  const { shows, name } = PLACES[place];
  const open = useSwitch(shows);
  if (!shown) return null;
  return (
    <section className={cn("flex flex-col gap-1.5", className)} aria-label="Progress animation" data-testid="progress-animation">
      {open && <Picture place={place} shown={shown} onPress={() => runCommandOn("garage-open", shown.project)} className="aspect-[2/1] min-h-44 rounded-lg" />}
      <PictureText shown={shown} onOpen={onOpen}>
        <span className="-my-1 flex">
          <Button size="icon-xs" variant="ghost" className="aria-expanded:bg-transparent aria-expanded:hover:bg-muted" aria-expanded={open} aria-label={open ? "Fold the picture" : "Show the picture"} title={open ? `Only this line in ${name}` : "Show the picture"} onClick={() => runCommand(`animation-${place}-${open ? "off" : "on"}`)}>
            {open ? <ChevronUp /> : <ChevronDown />}
          </Button>
          <Large project={shown.project} />
        </span>
      </PictureText>
    </section>
  );
}

/** In a project's panel: which picture it has, and the picture. */
export function ProjectAnimation({ w, inputs, log, set }: { w: Work; inputs: PlanInput; log: LogEntry[]; set: (fn: (b: Work) => void) => void }) {
  const shown = useShown({ inputs, sched: null, log }, w.id);
  const on = animationOf(w);
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div role="radiogroup" aria-label="Progress animation" className="flex self-start rounded-md border border-border" data-roving>
        {[{ id: null, name: "None", about: "No picture for this project" }, ...ANIMATIONS].map((a) => (
          <button key={a.name} type="button" role="radio" aria-checked={on === a.id} title={a.about} onClick={() => on !== a.id && set((b) => setAnimation(b, a.id))} className={cn("h-6 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring", on === a.id ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {a.name}
          </button>
        ))}
      </div>
      {shown && (
        <>
          <Picture place="project" shown={shown} onPress={() => runCommandOn("garage-open", w.id)} className="aspect-video rounded-lg" />
          <PictureText shown={shown}>
            <span className="-my-1 flex">
              <Large project={w.id} />
            </span>
          </PictureText>
        </>
      )}
    </div>
  );
}
/** Whether a project's panel has that part: any project; a finished one only if it has a picture. */
export const hasAnimationPart = (inputs: PlanInput, w: Work, done: boolean) => canAnimate(inputs.work, w) && (!done || animationOf(w) !== null);
