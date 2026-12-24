"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * Minimal guided tour: dims the page, cuts a spotlight around the element
 * marked `data-tour="<target>"`, and shows a step card next to it.
 * Steps may run `onEnter` first (e.g. switch a tab) so the target exists.
 */
export interface TourStep {
  /** `data-tour` value of the element to highlight; omitted = centred card */
  target?: string;
  title: string;
  body: ReactNode;
  onEnter?: () => void;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_W = 340;
const GAP = 12;
const PAD = 6;

export function Tour({ steps, open, onClose }: { steps: TourStep[]; open: boolean; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardH, setCardH] = useState(200);
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[index];
  // steps are rebuilt every parent render; effects key on the index and read the latest steps here
  const stepsRef = useRef(steps);
  useLayoutEffect(() => {
    stepsRef.current = steps;
  });

  const close = useCallback(() => {
    setIndex(0);
    onClose();
  }, [onClose]);

  // enter step: run its side effect, then measure the target once the DOM settles
  useEffect(() => {
    const step = stepsRef.current[index];
    if (!open || !step) return;
    step.onEnter?.();
    let frame = 0;
    const measure = () => {
      const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
    };
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
        el?.scrollIntoView({ block: "nearest", behavior: "instant" as ScrollBehavior });
        measure();
      });
    });
    const onChange = () => requestAnimationFrame(measure);
    window.addEventListener("resize", onChange);
    window.addEventListener("scroll", onChange, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onChange);
      window.removeEventListener("scroll", onChange, true);
    };
  }, [open, index]);

  // measure the card (its height depends on the step's text) and move focus to it
  useLayoutEffect(() => {
    if (!open) return;
    const h = cardRef.current?.offsetHeight;
    if (h) setCardH(h);
    cardRef.current?.focus();
  }, [open, index]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setIndex((i) => Math.min(i + 1, steps.length - 1));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, steps.length]);

  if (!open || !step) return null;

  const last = index === steps.length - 1;
  const pos = placeCard(step.target ? rect : null, cardH);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* click-catcher (blocks the app while touring) */}
      <div className="absolute inset-0" onClick={close} />
      {/* spotlight */}
      {step.target && rect ? (
        <div
          className="pointer-events-none absolute rounded-lg ring-2 ring-primary/80 transition-all duration-200"
          style={{ ...rect, boxShadow: "0 0 0 9999px rgba(0,0,0,0.65)" }}
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-black/65" />
      )}
      <div
        ref={cardRef}
        tabIndex={-1}
        className="absolute flex flex-col gap-3 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl outline-none transition-[top,left] duration-200"
        style={{ width: CARD_W, top: pos.top, left: pos.left }}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 id="tour-title" className="text-sm font-semibold">
            {step.title}
          </h2>
          <button type="button" aria-label="Close tutorial" onClick={close} className="text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex flex-col gap-2 text-sm text-muted-foreground [&_b]:font-medium [&_b]:text-foreground">{step.body}</div>
        <div className="flex items-center gap-2 pt-1">
          <span className="text-xs text-muted-foreground tabular-nums">
            {index + 1} / {steps.length}
          </span>
          <div className="ml-auto flex gap-1.5">
            {index > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setIndex(index - 1)}>
                Back
              </Button>
            )}
            <Button size="sm" onClick={() => (last ? close() : setIndex(index + 1))}>
              {last ? "Done" : "Next"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Right of the target if it fits, else below, else above, else centred; always clamped to the viewport. */
function placeCard(r: Rect | null, h: number): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  const clampPos = (top: number, left: number) => ({ top: clamp(top, GAP, vh - h - GAP), left: clamp(left, GAP, vw - CARD_W - GAP) });
  if (!r) return clampPos((vh - h) / 2, (vw - CARD_W) / 2);
  if (r.left + r.width + GAP + CARD_W <= vw - GAP) return clampPos(r.top, r.left + r.width + GAP);
  if (r.top + r.height + GAP + h <= vh - GAP) return clampPos(r.top + r.height + GAP, r.left);
  if (r.top - GAP - h >= GAP) return clampPos(r.top - GAP - h, r.left);
  if (r.left - GAP - CARD_W >= GAP) return clampPos(r.top, r.left - GAP - CARD_W);
  return clampPos(vh - h - GAP, (vw - CARD_W) / 2);
}

/** First-visit prompt anchored under the Tutorial button: begin or dismiss for good. */
export function TutorialPrompt({ onBegin, onHours, onDismiss }: { onBegin: () => void; /** a plan of one's own, by its hours a day */ onHours: () => void; onDismiss: () => void }) {
  return (
    <div role="dialog" aria-label="Tutorial" className="absolute top-full right-0 z-40 mt-2 w-64 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-xl">
      <span className="absolute -top-1.5 right-6 size-3 rotate-45 border-t border-l border-border bg-popover" />
      <div className="flex items-start gap-2">
        {/* (kept small: it lies over the right panel's tabs and buttons) */}
        <p className="flex-1 text-sm">
          New here? Take a one-minute tour, or plan with{" "}
          <button type="button" onClick={onHours} title="Start your own plan by saying how many hours a day you have" className="text-primary underline underline-offset-2 hover:no-underline">
            just hours a day…
          </button>
        </p>
        <button type="button" aria-label="Dismiss tutorial prompt" onClick={onDismiss} className="text-muted-foreground hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={onDismiss}>
          No thanks
        </Button>
        <Button size="xs" onClick={onBegin}>
          Begin tutorial
        </Button>
      </div>
    </div>
  );
}
