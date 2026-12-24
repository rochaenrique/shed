"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WEEKDAY_SHORT } from "@/core/dates";
import { fmtH } from "@/core/schedule";
import { CELL_HOURS, CELLS_PER_DAY, cellLabel, copyDay, dayRanges, emptyGrid, gridToWeekday, paintRect, type WeekGrid } from "@/core/week-grid";
import { cn } from "@/lib/utils";
import { actionOf } from "@/logic/keymap";
import { useKeymap } from "./use-stores";

type BrushMode = "auto" | "available" | "busy";

const ROW_H = 14; // px per half hour
const FIRST_VISIBLE_HOUR = 7;

interface Drag {
  d0: number;
  c0: number;
  d1: number;
  c1: number;
  value: boolean;
}

/**
 * Calendar-style editor for the typical week: drag over half-hour cells to mark
 * them available (or busy). Edits a local draft; Apply commits one version.
 */
export function WeekGridDialog({
  open,
  onOpenChange,
  initial,
  onApply,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial: WeekGrid;
  onApply: (g: WeekGrid) => void;
}) {
  const [draft, setDraft] = useState<WeekGrid>(initial);
  const [brush, setBrush] = useState<BrushMode>("auto");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<{ d: number; c: number; x: number; y: number; w: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // reset the draft each time the dialog opens
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(initial);
  }

  useEffect(() => {
    if (!open) return;
    const f = requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: FIRST_VISIBLE_HOUR * 2 * ROW_H }));
    return () => cancelAnimationFrame(f);
  }, [open]);

  // the keyboard (keymap scope "grid", as every grid): a cursor cell and a range from where Shift+arrows started
  const [kb, setKb] = useState({ d: 0, c: 18, ad: 0, ac: 18 });
  const [gridFocus, setGridFocus] = useState(false);
  const km = useKeymap();
  const kbRange = { d0: Math.min(kb.ad, kb.d), d1: Math.max(kb.ad, kb.d), c0: Math.min(kb.ac, kb.c), c1: Math.max(kb.ac, kb.c) };
  const hasRange = kb.ad !== kb.d || kb.ac !== kb.c;
  const onGridKey = (e: React.KeyboardEvent) => {
    const a = actionOf(e.nativeEvent, "grid");
    if (!a) return;
    const clampD = (x: number) => Math.max(0, Math.min(6, x));
    const clampC = (x: number) => Math.max(0, Math.min(CELLS_PER_DAY - 1, x));
    const step: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    const m = a.match(/^grid-(extend-)?(left|right|up|down)$/);
    if (m) {
      const [dd, dc] = step[m[2]];
      setKb((k) => {
        const d = clampD(k.d + dd);
        const c = clampC(k.c + dc);
        return m[1] ? { ...k, d, c } : { d, c, ad: d, ac: c };
      });
    } else if (a === "grid-start" || a === "grid-end") {
      const c = a === "grid-start" ? 0 : CELLS_PER_DAY - 1;
      setKb((k) => (e.shiftKey ? { ...k, c } : { d: k.d, c, ad: k.d, ac: c }));
    } else if (a === "grid-apply") {
      // the brush over the range: Toggle takes the opposite of where the range started
      const value = brush === "auto" ? draft[kb.ad][kb.ac] !== "1" : brush === "available";
      setDraft(paintRect(draft, kbRange.d0, kbRange.c0, kbRange.d1, kbRange.c1, value));
      setKb((k) => ({ ...k, ad: k.d, ac: k.c }));
    } else if (a === "grid-cancel") {
      // nothing to drop: Esc goes on and closes the dialog
      if (!hasRange) return;
      setKb((k) => ({ ...k, ad: k.d, ac: k.c }));
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  // the cursor stays on screen
  useEffect(() => {
    if (!gridFocus) return;
    scrollRef.current?.querySelector(`[data-day="${kb.d}"][data-cell="${kb.c}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [kb.d, kb.c, gridFocus]);

  const shown = drag ? paintRect(draft, drag.d0, drag.c0, drag.d1, drag.c1, drag.value) : draft;
  const totals = gridToWeekday(shown);
  const weekTotal = totals.reduce((a, b) => a + b, 0);

  const start = (d: number, c: number) => {
    const value = brush === "auto" ? draft[d][c] !== "1" : brush === "available";
    setDrag({ d0: d, c0: c, d1: d, c1: c, value });
  };
  const extend = (d: number, c: number) => setDrag((g) => (g ? { ...g, d1: d, c1: c } : g));
  const finish = () => {
    if (!drag) return;
    setDraft(paintRect(draft, drag.d0, drag.c0, drag.d1, drag.c1, drag.value));
    setDrag(null);
  };

  /** cell under a pointer position (works while dragging outside the start cell) */
  const cellAt = (e: React.PointerEvent): [number, number] | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const d = el?.dataset.day;
    const c = el?.dataset.cell;
    return d !== undefined && c !== undefined ? [Number(d), Number(c)] : null;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Typical week</DialogTitle>
          <DialogDescription>
            Drag over the calendar to mark when you are usually available, or use the keys: {km.text("grid-left")}/{km.text("grid-right")}/{km.text("grid-up")}/{km.text("grid-down")} move, Shift+arrows stretch a
            range, {km.text("grid-apply")} paints it with the brush. Everything else counts as busy.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Brush</span>
          <div className="flex rounded-md border border-border p-0.5" role="radiogroup" aria-label="Brush">
            {(
              [
                ["auto", "Toggle"],
                ["available", "Available"],
                ["busy", "Busy"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={brush === v}
                onClick={() => setBrush(v)}
                className={cn("rounded px-2 py-1", brush === v ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button size="xs" variant="ghost" onClick={() => setDraft(paintRect(draft, 0, 18, 4, 33, true))}>
            + Weekdays 9–17
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setDraft(copyDay(draft, 0, [1, 2, 3, 4]))}>
            Copy Mon → Tue–Fri
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setDraft(copyDay(draft, 5, [6]))}>
            Copy Sat → Sun
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setDraft(emptyGrid())}>
            Clear
          </Button>
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border">
          <div className="sticky top-0 z-10 grid grid-cols-[3.5rem_repeat(7,1fr)] border-b border-border bg-popover">
            <span />
            {WEEKDAY_SHORT.map((w, d) => (
              <div key={w} className="flex flex-col items-center py-1.5 text-xs">
                <span className="font-medium">{w}</span>
                <span className="text-muted-foreground tabular-nums">{fmtH(totals[d])}</span>
              </div>
            ))}
          </div>
          <p className="sr-only" aria-live="polite">
            {gridFocus
              ? `${WEEKDAY_SHORT[kb.d]} ${cellLabel(kb.c)} ${draft[kb.d][kb.c] === "1" ? "available" : "busy"}${hasRange ? `, range ${WEEKDAY_SHORT[kbRange.d0]}${kbRange.d1 !== kbRange.d0 ? `–${WEEKDAY_SHORT[kbRange.d1]}` : ""} ${cellLabel(kbRange.c0)}–${cellLabel(kbRange.c1 + 1)}` : ""}`
              : ""}
          </p>
          <div
            className="relative grid touch-none grid-cols-[3.5rem_repeat(7,1fr)] outline-none select-none focus-visible:ring-1 focus-visible:ring-sky-400/60"
            role="grid"
            aria-label="Typical week calendar"
            tabIndex={0}
            onKeyDown={onGridKey}
            onFocus={() => setGridFocus(true)}
            onBlur={() => setGridFocus(false)}
            onPointerMove={(e) => {
              const at = cellAt(e);
              const box = e.currentTarget.getBoundingClientRect();
              setHover(at ? { d: at[0], c: at[1], x: e.clientX - box.left, y: e.clientY - box.top, w: box.width } : null);
              if (drag && at) extend(...at);
            }}
            onPointerUp={finish}
            onPointerLeave={() => {
              finish();
              setHover(null);
            }}
          >
            {Array.from({ length: CELLS_PER_DAY }, (_, c) => (
              <Row key={c} c={c} shown={shown} onStart={start} cursor={gridFocus ? kb : null} range={gridFocus && hasRange ? kbRange : null} />
            ))}

            {/* duration of each available block, drawn over the cells */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-[3.5rem_repeat(7,1fr)]" aria-hidden>
              <span />
              {shown.map((day, d) => (
                <div key={d} className="relative">
                  {dayRanges(day).map(([a, b]) => (
                    <span
                      key={a}
                      className="absolute inset-x-0 truncate px-1 text-center text-[10px] leading-[14px] font-semibold text-black/75 tabular-nums"
                      style={{ top: a * ROW_H }}
                    >
                      {fmtH((b - a) * CELL_HOURS)}
                    </span>
                  ))}
                </div>
              ))}
            </div>

            {/* time under the pointer (or the range being painted) */}
            {hover && (
              <div
                className="pointer-events-none absolute z-20 rounded-md border border-border bg-popover px-2 py-1 text-[11px] whitespace-nowrap text-popover-foreground shadow-lg tabular-nums"
                style={{ top: hover.y + 14, ...(hover.x > hover.w - 200 ? { right: hover.w - hover.x + 12 } : { left: hover.x + 14 }) }}
              >
                {drag ? dragLabel(drag) : `${WEEKDAY_SHORT[hover.d]} ${cellLabel(hover.c)}–${cellLabel(hover.c + 1)}`}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="items-center sm:justify-between">
          <span className="text-xs text-muted-foreground tabular-nums">{fmtH(weekTotal)} available per typical week</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                onApply(draft);
                onOpenChange(false);
              }}
            >
              Apply
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Mon–Wed 09:00–12:30 · 3h30 each → available" while painting a rectangle. */
function dragLabel(g: Drag): string {
  const [da, db] = g.d0 <= g.d1 ? [g.d0, g.d1] : [g.d1, g.d0];
  const [ca, cb] = g.c0 <= g.c1 ? [g.c0, g.c1] : [g.c1, g.c0];
  const days = da === db ? WEEKDAY_SHORT[da] : `${WEEKDAY_SHORT[da]}–${WEEKDAY_SHORT[db]}`;
  const dur = fmtH((cb - ca + 1) * CELL_HOURS);
  return `${days} ${cellLabel(ca)}–${cellLabel(cb + 1)} · ${dur}${da === db ? "" : " each"} → ${g.value ? "available" : "busy"}`;
}

function Row({
  c,
  shown,
  onStart,
  cursor,
  range,
}: {
  c: number;
  shown: WeekGrid;
  onStart: (d: number, c: number) => void;
  cursor: { d: number; c: number } | null;
  range: { d0: number; d1: number; c0: number; c1: number } | null;
}) {
  const onHour = c % 2 === 0;
  return (
    <>
      <div className="relative pr-2 text-right text-[10px] text-muted-foreground tabular-nums" style={{ height: ROW_H }}>
        {onHour && <span className="absolute -top-1.5 right-2">{cellLabel(c)}</span>}
      </div>
      {shown.map((day, d) => {
        const on = day[c] === "1";
        const prevOn = c > 0 && day[c - 1] === "1";
        const nextOn = c < CELLS_PER_DAY - 1 && day[c + 1] === "1";
        return (
          <div
            key={d}
            data-day={d}
            data-cell={c}
            role="gridcell"
            aria-selected={on}
            aria-label={`${WEEKDAY_SHORT[d]} ${cellLabel(c)}–${cellLabel(c + 1)} ${on ? "available" : "busy"}`}
            onPointerDown={(e) => {
              e.preventDefault();
              (e.currentTarget.parentElement as HTMLElement).setPointerCapture?.(e.pointerId);
              onStart(d, c);
            }}
            className={cn(
              "cursor-pointer border-l border-border/60",
              onHour ? "border-t border-t-border/70" : "border-t border-t-border/20",
              on ? "bg-emerald-500/70 hover:bg-emerald-400/80" : "hover:bg-muted",
              on && prevOn && "border-t-emerald-500/0",
              // each contiguous block is fully rounded: top corners on its first cell, bottom on its last
              on && !prevOn && "rounded-t-sm",
              on && !nextOn && "rounded-b-sm",
              range && d >= range.d0 && d <= range.d1 && c >= range.c0 && c <= range.c1 && "bg-sky-500/30",
              cursor?.d === d && cursor.c === c && "outline-2 -outline-offset-2 outline-sky-400",
            )}
            style={{ height: ROW_H }}
          />
        );
      })}
    </>
  );
}
