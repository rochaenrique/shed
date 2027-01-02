"use client";

import { Popover } from "@base-ui/react/popover";
import { Car, ChevronDown, ChevronUp, ImageIcon, Maximize2, SlidersHorizontal } from "lucide-react";
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { canDraw, openGarage, type GarageHandle, type GaragePlace } from "@/lib/garage/client";
import type { GarageState, Hand } from "@/lib/garage/messages";
import { useRunPulse } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import { carLook } from "@/logic/car-look";
import { AWAY_AT } from "@/logic/car-steps";
import { runCommand, runCommandOn } from "@/logic/commands";
import { PLACES } from "@/logic/garage-view";
import { dayGoalText, onDayGoal } from "@/logic/day-goal";
import { animationOf, animationText, canAnimate, dayKey, onPickedProject, onPlays, onStepSeen, pickedNow, playsFrom, reachOf, setPlaysFrom, setStepSeen, shownOf, stepBack, stepSeen, type Shown } from "@/logic/progress-animation";
import { animationNamed, dayChoice, EACH_DAY, onDayChoice } from "@/logic/drawings";
import { movesOnLog, progressInCorner } from "@/logic/switches";
import { DrawingPicture, type DrawingAsks } from "./drawing-picture";
import { PicturePicker, PictureTiles } from "./picture-picker";
import { useNow, useToday } from "./use-now";
import { useSwitch } from "./use-stores";

/**
 * A progress animation in the places that show one (DESIGN.md §8.11): the day's behind Focus and in Pomodoro, or a
 * picked project's instead, and a project's own in its panel. Whose, how far it is and the words are logic/progress-animation.ts; the drawing is a worker of its
 * own (lib/garage, and lib/drawings for all but the car), so nothing here renders while it moves. The large view is garage-large.tsx.
 */

const never = () => () => {};
const useCanDraw = () => useSyncExternalStore(never, canDraw, () => false);
/** From where what was logged on a project or a day is still to play; null: all of it has. */
export const usePlaysFrom = (project: string | null) => useSyncExternalStore(onPlays, () => (project ? playsFrom(project) : null), () => null);

type Here = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[] };
/** A project's picture as it is now, or a day's (`dayKey`); it follows the timer, a minute at a time. */
export function useShown({ inputs, sched, log }: Here, project: string | null): Shown | null {
  const { run, now } = useRunPulse();
  const today = useToday();
  const minute = useNow();
  const onLog = useSwitch(movesOnLog);
  const goal = useSyncExternalStore(onDayGoal, dayGoalText, () => "");
  const days = useSyncExternalStore(onDayChoice, dayChoice, () => "car" as const);
  return useMemo(() => (project ? shownOf({ inputs, sched, log, run, now, today, minute, onLog, goal, days }, project) : null), [inputs, sched, log, project, run, now, today, minute, onLog, goal, days]);
}

/** After a hand let go of a small picture, the story's own camera comes back. */
const BACK = 20_000;
const FINE: AddEventListenerOptions = { passive: false };

export interface PictureHandle {
  hand(h: Hand): void;
}
type PictureProps = { place: GaragePlace; shown: Shown; className?: string; /** Focus is in use over it */ used?: boolean; onState?: (s: GarageState) => void; onReplaying?: (on: boolean) => void; onFailed?: () => void; /** pressed, not dragged */ onPress?: () => void; ref?: Ref<PictureHandle>; children?: React.ReactNode };
/** The picture alone, whichever it is: the car's garage, in the room the place gives it, or a drawing, which is square. */
export function Picture({ ref, ...p }: PictureProps) {
  const from = usePlaysFrom(p.shown.project);
  const onLog = useSwitch(movesOnLog);
  const able = useCanDraw();
  const drawing = useRef<DrawingAsks>(null);
  const garage = useRef<PictureHandle>(null);
  useImperativeHandle(ref, () => ({ hand: (h) => (h.do === "replay" ? drawing.current?.replay(h.on) : undefined, garage.current?.hand(h)) }), []);
  if (p.shown.animation === "car" || !able) return <GaragePicture {...p} ref={garage} />;
  // (another drawing begins anew: what one couldn't do says nothing of the next)
  return <DrawingPicture key={p.shown.animation} place={p.place} shown={p.shown} from={onLog ? from : null} used={p.used} ref={drawing} onFailed={p.onFailed} onPress={p.onPress} onReplaying={p.onReplaying} />;
}
/**
 * The garage. It gives its canvas to the worker, which a canvas can do only once, so the canvas is made here and
 * not by React. A drag looks around; `large`, the wheel and two fingers come closer, and the right button moves sideways.
 */
function GaragePicture({ place, shown, className, used, onState, onFailed, onPress, ref, children }: PictureProps) {
  const large = place === "large";
  const able = useCanDraw();
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<GarageHandle | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { project, percent, done, working, step, name, color } = shown;

  const onLog = useSwitch(movesOnLog);
  const from = usePlaysFrom(project);

  const said = useEffectEvent((s: GarageState) => onState?.(s));
  const played = useEffectEvent((of: string) => {
    if (of !== project) return;
    setPlaysFrom(of, null);
    // (as a step, it has been seen the other way too)
    setStepSeen(of, step);
  });
  const gaveUp = useEffectEvent((why: string) => (setFailed(why), onFailed?.()));
  useEffect(() => {
    const el = box.current;
    if (!able || !el) return;
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    el.append(canvas);
    const h = openGarage(canvas, place, { state: said, drawn: () => setDrawn(true), seen: setStepSeen, played, failed: gaveUp });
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
    handle.current?.tell({ project, look: carLook(project, color), percent: percent ?? 0, done, working, seen: stepSeen(project), ...(onLog && { from: Math.min(from ?? AWAY_AT, reachOf({ percent, done })) }) });
  }, [able, place, project, percent, done, working, step, color, onLog, from]);
  // nothing can be drawn: what was logged has nowhere to play, and nothing waits for it
  useEffect(() => {
    if (from !== null && (failed !== null || !canDraw())) setPlaysFrom(project, null);
  }, [from, failed, project]);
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
    <div className={cn("relative overflow-hidden bg-[#14191e]", className, place === "focus" && (used ? "opacity-15 duration-300" : "duration-1000"))} data-testid="garage" data-place={place} data-drawn={drawn || undefined}>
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
        <Button size="xs" variant="outline" onClick={() => runCommandOn("task-done", shown.project)} title={`Marks “${shown.name}” done: ${animationNamed(shown.animation).ends[0].toLowerCase()}${animationNamed(shown.animation).ends.slice(1)}`}>
          Mark it done
        </Button>
      )}
      {children}
    </div>
  );
}

const Large = ({ project }: { project: string }) => (
  <Button size="icon-xs" variant="ghost" aria-label="Open it large" title="Open it large" onClick={() => runCommandOn("garage-open", project)}>
    <Maximize2 />
  </Button>
);

const eachOf =
  (...on: ((l: () => void) => () => void)[]) =>
  (l: () => void) => {
    const stops = on.map((f) => f(l));
    return () => stops.forEach((f) => f());
  };
const onPick = eachOf(onPickedProject, onPlays, onStepSeen);
/** The project picked to show instead of the day, while it has something to show. */
function usePicked(inputs: PlanInput, log: LogEntry[]): string | null {
  const today = useToday();
  const onLog = useSwitch(movesOnLog);
  return useSyncExternalStore(onPick, () => pickedNow({ inputs, log, today, onLog }), () => null);
}
/** The picture a view shows (logic/progress-animation.ts, `pictureNow`): the day's, or the picked project's; null with none to show. */
function useShownNow({ inputs, sched, log }: Here): Shown | null {
  const today = useToday();
  return useShown({ inputs, sched, log }, usePicked(inputs, log) ?? dayKey(today));
}

const Choice = ({ on, title, onPick, children }: { on: boolean; title: string; onPick: () => void; children: React.ReactNode }) => (
  <button type="button" role="radio" aria-checked={on} title={title} onClick={onPick} className={cn("h-6 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
    {children}
  </button>
);
const choices = "flex self-start rounded-md border border-border";
/** How the pictures move and whose shows, from any of them. */
export function PictureMenu({ inputs, log }: { inputs: PlanInput; log: LogEntry[] }) {
  const [onLog, corner] = [useSwitch(movesOnLog), useSwitch(progressInCorner)];
  const days = useSyncExternalStore(onDayChoice, dayChoice, () => "car" as const);
  const id = usePicked(inputs, log);
  const picked = inputs.work.find((w) => w.id === id);
  return (
    <Popover.Root>
      <Popover.Trigger render={<Button size="icon-xs" variant="ghost" aria-label="How the picture moves" title="How the picture moves, and whose it is" />}>
        <SlidersHorizontal />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="z-[120]">
          <Popover.Popup className="flex w-80 max-w-[calc(100vw-1rem)] flex-col gap-2.5 rounded-md border border-border bg-popover p-3 text-xs shadow-xl outline-none" aria-label="How the picture moves">
            <div className="flex flex-col gap-1">
              <span className="font-medium">It moves</span>
              <div role="radiogroup" aria-label="It moves" className={choices} data-roving>
                <Choice on={onLog} title="Each time you log work, its part of the story plays" onPick={() => runCommand("animation-moves-log")}>
                  when I log work
                </Choice>
                <Choice on={!onLog} title="With the hours as they go by, the timer's too" onPick={() => runCommand("animation-moves-live")}>
                  as I work
                </Choice>
              </div>
              <span className="text-muted-foreground">{onLog ? "What you log plays at once: a check-in, Done, or the timer's time once you stop it." : "The timer moves it on, and a step plays when its hours are reached."}</span>
            </div>
            {onLog && (
              <label className="flex items-start gap-2">
                <Switch size="sm" className="mt-0.5" checked={corner} onCheckedChange={(on) => runCommand(`animation-corner-${on ? "on" : "off"}`)} />
                <span>
                  In a corner when no picture is in sight
                  <span className="block text-muted-foreground">It plays what you logged and goes by itself.</span>
                </span>
              </label>
            )}
            <div className="flex flex-col gap-1">
              <span className="font-medium">Focus and Pomodoro show</span>
              {picked ? (
                <div role="radiogroup" aria-label="Focus and Pomodoro show" className={choices} data-roving>
                  <Choice on={false} title="The hours of the day" onPick={() => runCommand("animation-show-day")}>
                    the day
                  </Choice>
                  <Choice on title={picked.name} onPick={() => {}}>
                    <span className="block max-w-40 truncate">{picked.name}</span>
                  </Choice>
                </div>
              ) : (
                <span className="text-muted-foreground">The day. To see a project&apos;s instead, press “Show it in Focus” in its panel.</span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-medium">The day&apos;s picture</span>
              <PictureTiles label="The day's picture" value={days} first={[{ id: EACH_DAY, name: "New each day", title: "A different one each day", icon: "random" }]} onPick={(id) => runCommand(`animation-day-${id}`)} />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The picture gets out of the way while the view over it is used, and is back this long after: at rest on it, and once the pointer left it, ms. */
const AT_REST = 4000;
const LEFT = 700;
/**
 * Focus, with the picture of the day's hours behind it, or of the project picked instead: it fills the lower part of the view and fades into the app.
 * Pressing, typing or pointing at anything of Focus dims it, but not while what was just logged plays; beside that a
 * drag looks around. With the switch off, or nothing to show, Focus is as it is without one.
 */
export function FocusStage({ inputs, sched, log, title, onOpen, children }: Here & { title: React.ReactNode; onOpen: (workId: string) => void; children: React.ReactNode }) {
  const shown = useShownNow({ inputs, sched, log });
  const of = shown && (shown.day ? "the day's hours" : `“${shown.name}”`);
  const on = useSwitch(PLACES.focus.shows);
  const behind = on && !!shown;
  const [inUseNow, setUsed] = useState(false);
  const onLog = useSwitch(movesOnLog);
  const playing = usePlaysFrom(shown?.project ?? null) !== null && onLog;
  const used = inUseNow && !playing;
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
            used={used}
            className={cn(
              "sticky bottom-0 aspect-[17/10] max-h-[74%] min-h-80 w-full shrink-0 transition-opacity mask-intersect [mask-image:linear-gradient(to_bottom,transparent,black_38%),linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]",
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
              {shown.animation === "car" ? <Car /> : <ImageIcon />}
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
                  <PictureMenu inputs={inputs} log={log} />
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

/** Where a view shows how far the day is, or the picked project: the picture and its line, or, folded, the line alone. Nothing with no project to show. */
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
          <PictureMenu inputs={inputs} log={log} />
          <Large project={shown.project} />
        </span>
      </PictureText>
    </section>
  );
}

/** In a project's panel: which picture it has, and the picture. */
export function ProjectAnimation({ w, inputs, log }: { w: Work; inputs: PlanInput; log: LogEntry[] }) {
  const shown = useShown({ inputs, sched: null, log }, w.id);
  const on = animationOf(w);
  const picked = usePicked(inputs, log) === w.id;
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <PicturePicker value={on} onPick={(to) => runCommandOn(`task-animation-${to ?? "none"}`, w.id)} />
      {shown && (
        <>
          <Picture place="project" shown={shown} onPress={() => runCommandOn("garage-open", w.id)} className="aspect-video rounded-lg" />
          <PictureText shown={shown}>
            <span className="-my-1 flex">
              <Large project={w.id} />
            </span>
          </PictureText>
          {!shown.done && (
            <Button size="xs" variant="outline" className="self-start" aria-pressed={picked} title={picked ? "Focus and Pomodoro show the day's again" : "Focus, Pomodoro and the corner show this one instead of the day's"} onClick={() => (picked ? runCommand("animation-show-day") : runCommandOn("animation-show-project", w.id))}>
              {picked ? "Show the day in Focus again" : "Show it in Focus"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
/** Whether a project's panel has that part: any project; a finished one only if it has a picture. */
export const hasAnimationPart = (inputs: PlanInput, w: Work, done: boolean) => canAnimate(inputs.work, w) && (!done || animationOf(w) !== null);
