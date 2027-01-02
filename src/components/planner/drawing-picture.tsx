"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import { openDrawing, type DrawingHandle } from "@/lib/drawings/client";
import type { Touch } from "@/lib/drawings/scene";
import type { PicturePlace } from "@/lib/pictures";
import { cn } from "@/lib/utils";
import { AWAY_AT } from "@/logic/car-steps";
import { animationNamed, numberOf } from "@/logic/drawings";
import { animationText, reachOf, setPlaysFrom, setStepSeen, type Shown } from "@/logic/progress-animation";

export interface DrawingAsks {
  replay(on: boolean): void;
}
/** How much room it takes in each place: the drawing is a square. Behind Focus it fades into the app on all sides. */
const ROOM: Record<PicturePlace, string> = {
  project: "aspect-square max-h-96",
  pomodoro: "aspect-square max-h-96",
  corner: "aspect-square",
  large: "size-full",
  focus: "sticky bottom-0 h-[74%] max-h-[56rem] min-h-80 w-full shrink-0 transition-opacity",
};
const FADES = "mask-intersect [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_92%,transparent),linear-gradient(to_right,transparent,black_22%,black_78%,transparent)]";

/**
 * A drawing of progress (lib/drawings): the man, the moon, a tree… It gives its canvas to a worker, which a canvas can do only once, so the canvas is
 * made here and not by React. A pointer on it touches what is drawn; pressed where there is nothing to hold, `onPress`.
 */
export function DrawingPicture({ place, shown, from, used, ref, onFailed, onPress, onReplaying }: { place: PicturePlace; shown: Shown; /** what was logged plays from here, in percent */ from: number | null; /** Focus is in use over it */ used?: boolean; ref?: Ref<DrawingAsks>; onFailed?: () => void; onPress?: () => void; onReplaying?: (on: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<DrawingHandle | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [cursor, setCursor] = useState("");
  const { project, animation, percent, done, working, step, name, color } = shown;
  const played = useEffectEvent((of: string) => {
    if (of !== project) return;
    setPlaysFrom(of, null);
    setStepSeen(of, step);
  });
  const gaveUp = useEffectEvent((why: string) => (setFailed(why), onFailed?.()));
  const replaying = useEffectEvent((on: boolean) => onReplaying?.(on));
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    canvas.className = "block size-full";
    el.append(canvas);
    const h = openDrawing(canvas, place, { drawn: () => setDrawn(true), played, cursor: setCursor, replaying, failed: gaveUp });
    handle.current = h;
    const size = new ResizeObserver(([e]) => h.size((e.devicePixelContentBoxSize?.[0].inlineSize ?? e.contentRect.width * (window.devicePixelRatio || 1))));
    size.observe(el);
    const sight = new IntersectionObserver((es) => h.see(es[es.length - 1].isIntersecting), { threshold: 0.1 });
    if (place === "large") h.see(true);
    else sight.observe(el);
    return () => {
      size.disconnect();
      sight.disconnect();
      h.close();
      handle.current = null;
      canvas.remove();
      setDrawn(false);
    };
    // (another drawing is another worker and another canvas)
  }, [place, animation]);
  useEffect(() => {
    handle.current?.tell({ project, scene: animation, colour: color, seed: numberOf(project), percent: percent ?? 0, done, working, ...(from !== null && { from: Math.min(from, reachOf({ percent, done }), AWAY_AT) }) });
  }, [place, animation, project, percent, done, working, color, from]);
  useImperativeHandle(ref, () => ({ replay: (on) => handle.current?.replay(on) }), []);

  // ---- by hand
  const press = useRef<{ x: number; y: number; far: number; holds: boolean } | null>(null);
  const touch = (what: Touch["do"], e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    handle.current?.touch({ do: what, x: ((e.clientX - r.left) / (r.width || 1)) * 700, y: ((e.clientY - r.top) / (r.height || 1)) * 700, kind: e.pointerType === "touch" ? "touch" : "mouse", time: e.timeStamp });
  };

  const it = animationNamed(animation);
  const text = animationText(shown);
  if (failed !== null)
    return (
      <p className={cn("text-xs text-muted-foreground", place === "focus" && "px-4 pb-16 text-center")} data-testid="drawing-failed">
        The picture can&apos;t be drawn here: {failed}
      </p>
    );
  return (
    <div className={cn("relative mx-auto flex w-full items-center justify-center overflow-hidden", place !== "focus" && place !== "large" && "rounded-lg", ROOM[place], place === "focus" && (used ? "opacity-15 duration-300" : "duration-1000"))} data-testid="drawing" data-place={place} data-drawing={animation} data-drawn={drawn || undefined}>
      <div
        ref={box}
        role="img"
        aria-label={`${it.name}: ${name}. ${text.at}. ${text.next}`}
        title={onPress && "Touch it, or press to open it large"}
        style={{ cursor: cursor || undefined }}
        className={cn("aspect-square h-full max-w-full select-none", place === "focus" && FADES, place === "large" ? "touch-none" : "touch-pan-y", onPress && "cursor-pointer")}
        onPointerDown={(e) => {
          press.current = { x: e.clientX, y: e.clientY, far: 0, holds: cursor === "grab" };
          e.currentTarget.setPointerCapture?.(e.pointerId);
          touch("down", e);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p) p.far = Math.max(p.far, Math.hypot(e.clientX - p.x, e.clientY - p.y));
          touch("move", e);
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = null;
          touch("up", e);
          if (p && p.far < 5 && !p.holds && e.button === 0) onPress?.();
        }}
        onPointerCancel={(e) => ((press.current = null), touch("leave", e))}
        onPointerLeave={(e) => touch("leave", e)}
      />
      {!drawn && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">Drawing…</p>}
    </div>
  );
}
