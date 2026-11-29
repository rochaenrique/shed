"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WEEKDAY_SHORT } from "@/core/dates";
import { fmtH } from "@/core/schedule";
import { CELLS_PER_DAY, cellLabel, copyDay, emptyGrid, gridToWeekday, paintRect, type WeekGrid } from "@/core/week-grid";
import { cn } from "@/lib/utils";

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
          <DialogDescription>Drag over the calendar to mark when you are usually available. Everything else counts as busy.</DialogDescription>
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
          <div
            className="grid touch-none grid-cols-[3.5rem_repeat(7,1fr)] select-none"
            onPointerMove={(e) => {
              if (!drag) return;
              const at = cellAt(e);
              if (at) extend(...at);
            }}
            onPointerUp={finish}
            onPointerLeave={finish}
          >
            {Array.from({ length: CELLS_PER_DAY }, (_, c) => (
              <Row key={c} c={c} shown={shown} onStart={start} />
            ))}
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

function Row({ c, shown, onStart }: { c: number; shown: WeekGrid; onStart: (d: number, c: number) => void }) {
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
            )}
            style={{ height: ROW_H }}
          />
        );
      })}
    </>
  );
}
