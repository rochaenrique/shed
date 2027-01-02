"use client";

import { Clapperboard, Footprints, Play, Square, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { GarageState } from "@/lib/garage/messages";
import { cn } from "@/lib/utils";
import { runCommandOn } from "@/logic/commands";
import { closeGarageView, garageView, onGarageView, openGarageView, type GarageView } from "@/logic/garage-view";
import { actionOf } from "@/logic/keymap";
import type { Shown } from "@/logic/progress-animation";
import { DrawingLarge } from "./drawing-large";
import { Picture, PictureMenu, PictureText, useShown, type PictureHandle } from "./progress-animation";

/** A project's progress animation over the whole window (logic/garage-view.ts): to look around, walk, and see it all again. */
export function GarageLarge({ inputs, sched, log }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[] }) {
  const view = useSyncExternalStore(onGarageView, garageView, () => null);
  return view && <Either key={view.project} view={view} inputs={inputs} sched={sched} log={log} />;
}
type All = { view: GarageView; inputs: PlanInput; sched: Schedule | null; log: LogEntry[] };
function Either({ view, inputs, sched, log }: All) {
  const shown = useShown({ inputs, sched, log }, view.project);
  // deleted, or its animation taken away, while it is open
  useEffect(() => {
    if (!shown) closeGarageView();
  }, [shown]);
  if (!shown) return null;
  return shown.animation === "car" ? <Large view={view} shown={shown} inputs={inputs} log={log} /> : <DrawingLarge view={view} shown={shown} inputs={inputs} log={log} />;
}

/** This long without a move and the buttons fade, ms. */
const QUIET = 5000;
type Way = "ahead" | "behind" | "left" | "right" | "up" | "down";
/** By where the key is, so it's the same hand on every keyboard; the app's own moving keys work too. */
const KEYS: Record<string, Way> = { KeyW: "ahead", KeyS: "behind", KeyA: "left", KeyD: "right", KeyE: "up", KeyQ: "down" };
const MOVES: Record<string, Way> = { "list-up": "ahead", "list-down": "behind", "list-collapse": "left", "list-expand": "right" };

function Large({ view, shown, inputs, log }: Omit<All, "sched"> & { shown: Shown }) {
  const { project, asked } = view;
  const picture = useRef<PictureHandle>(null);
  const [state, setState] = useState<GarageState | null>(null);
  const walking = state?.camera === "walk";
  const byHand = !!state && state.camera !== "story";
  const replaying = !!state?.replaying;
  const hand = (h: Parameters<PictureHandle["hand"]>[0]) => picture.current?.hand(h);

  /** the window itself has the keys, not the button pressed last: Space and Enter there would press it again while walking */
  const all = useRef<HTMLDivElement>(null);
  const carryOut = useEffectEvent((what: NonNullable<GarageView["asked"]>["what"]) => {
    hand(what === "replay" ? { do: "replay", on: !replaying } : { do: "camera", to: what });
    all.current?.focus();
  });
  // the command that opened it may ask for something too: only once the picture has said what it shows can it be asked
  const there = !!state;
  useEffect(() => {
    if (asked && there) carryOut(asked.what);
  }, [asked, there]);

  // the keys held, by their place on the keyboard
  const held = useRef(new Map<string, Way>());
  const pad = useRef({ x: 0, y: 0 });
  const steer = (fast = false) => {
    const on = new Set(held.current.values());
    const way = (a: Way, b: Way) => (on.has(a) ? 1 : 0) - (on.has(b) ? 1 : 0);
    hand({ do: "steer", to: { ahead: way("ahead", "behind") - pad.current.y, aside: way("right", "left") + pad.current.x, up: way("up", "down"), fast } });
  };
  const letGo = useEffectEvent((e?: KeyboardEvent) => {
    if (e?.key === "Shift") return steer(false);
    if (e ? held.current.delete(e.code) : held.current.size) {
      if (!e) held.current.clear();
      steer(e?.shiftKey);
    }
  });
  useEffect(() => {
    const up = (e: KeyboardEvent) => letGo(e);
    const away = () => letGo();
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
    };
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Shift") return steer(true);
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const way = KEYS[e.code] ?? MOVES[actionOf(e, "list") ?? ""] ?? (e.shiftKey ? ({ ArrowUp: "ahead", ArrowDown: "behind", ArrowLeft: "left", ArrowRight: "right" } as const)[e.key as "ArrowUp"] : undefined);
    if (!way) return;
    e.preventDefault();
    held.current.set(e.code, way);
    steer(e.shiftKey);
  };

  // with nothing touched for a while, only the picture is left
  const [quiet, setQuiet] = useState(false);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = useEffectEvent(() => {
    setQuiet(false);
    clearTimeout(resting.current);
    resting.current = setTimeout(() => setQuiet(true), QUIET);
  });
  useEffect(() => {
    const on = () => wake();
    on();
    const what = ["pointermove", "pointerdown", "keydown"] as const;
    for (const x of what) window.addEventListener(x, on);
    return () => {
      clearTimeout(resting.current);
      for (const x of what) window.removeEventListener(x, on);
    };
  }, []);
  const fades = cn("transition-opacity duration-500 has-focus-visible:opacity-100 focus-visible:opacity-100 hover:opacity-100", quiet && "opacity-0");

  return (
    <Dialog
      open
      onOpenChange={(open, { reason }) => {
        if (open) return;
        // Esc stops walking first
        if (reason === "escape-key" && walking) openGarageView(project, "story");
        else closeGarageView();
      }}
    >
      <DialogContent ref={all} initialFocus={all} showCloseButton={false} onKeyDown={onKey} className="inset-0 top-0 left-0 block h-dvh w-screen max-w-none translate-x-0 translate-y-0 overflow-hidden rounded-none border-0 bg-[#14191e] p-0 sm:max-w-none" data-testid="garage-large">
        <DialogTitle className="sr-only">Garage of {shown.name}</DialogTitle>
        <Picture ref={picture} place="large" shown={shown} onState={setState} className="size-full" />
        <Button size="icon-sm" variant="secondary" className={cn("absolute top-3 right-3", fades)} aria-label="Close" title="Close (Esc)" onClick={closeGarageView}>
          <X />
        </Button>
        {walking && <Pad onMove={(x, y) => ((pad.current = { x, y }), steer())} />}
        <div className={cn("absolute inset-x-3 bottom-3 mx-auto flex max-w-3xl flex-col gap-1.5 rounded-lg border border-border/60 bg-popover/90 p-2 text-xs sm:p-3", fades)}>
          <PictureText shown={shown} onOpen={(id) => (closeGarageView(), runCommandOn("task-open", id))}>
            <PictureMenu inputs={inputs} log={log} />
          </PictureText>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="xs" variant={walking ? "secondary" : "outline"} aria-pressed={walking} onClick={() => openGarageView(project, walking ? "story" : "walk")}>
              <Footprints /> {walking ? "Stop walking" : "Walk around"}
            </Button>
            <Button size="xs" variant="outline" disabled={!byHand || walking} onClick={() => openGarageView(project, "story")} title="The camera follows the story again">
              <Clapperboard /> Story&apos;s camera
            </Button>
            <Button size="xs" variant="outline" onClick={() => openGarageView(project, "replay")} title={replaying ? `Back to where the ${shown.day ? "day" : "project"} is` : `Every step up to where the ${shown.day ? "day" : "project"} is, one after another`}>
              {replaying ? <Square /> : <Play />} {replaying ? "Stop playing" : "Play from the start"}
            </Button>
            <span className="text-muted-foreground">{walking ? "W A S D or the arrows walk, dragging looks around, Shift is faster, Q and E go down and up." : "Drag to look around, scroll to come closer, drag with the right button to move."}</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Walking with a finger: how far from its middle it is held says which way and how fast. */
function Pad({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const move = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
    const k = Math.max(1, Math.hypot(x, y));
    setAt({ x: x / k, y: y / k });
    onMove(x / k, y / k);
  };
  const stop = () => {
    setAt(null);
    onMove(0, 0);
  };
  return (
    <div
      className="absolute bottom-36 left-5 hidden size-28 touch-none rounded-full border border-white/25 bg-black/30 pointer-coarse:block"
      aria-hidden
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => at && move(e)}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <span className="absolute top-1/2 left-1/2 size-9 -translate-1/2 rounded-full bg-white/40" style={{ marginLeft: `${(at?.x ?? 0) * 2.4}rem`, marginTop: `${(at?.y ?? 0) * 2.4}rem` }} />
    </div>
  );
}
