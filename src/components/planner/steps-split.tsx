"use client";

import { Swords } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { LogEntry } from "@/core/log";
import { fmtMin } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { RecordLog, Update } from "@/logic/session";
import { stepName } from "@/logic/steps";
import { bite, makeSplit, planGives, pushEdge, shareOut, snakeColor, splitDialog, splitOf, squareOf, type Splitting } from "@/logic/steps-split";
import { DurationField } from "./fields";
import { useToday } from "./use-now";

/**
 * "Make them subtasks" (logic/steps-split.ts; DESIGN §8.12): each open item is a snake as long as its time, on one winding
 * board. Dragged, it eats the time of the one next to it. The minutes can as well be typed, shared equally in one press,
 * and there can be more of them.
 */
export function SplitStepsDialog({ inputs, log, update, record }: { inputs: PlanInput; log: LogEntry[]; update: Update; record: RecordLog }) {
  const today = useToday();
  const id = useSyncExternalStore(splitDialog.subscribe, splitDialog.get, () => null);
  const s = id === null ? null : splitOf(inputs, log, id, today);
  return (
    <Dialog open={!!s} onOpenChange={(o) => !o && splitDialog.open(null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {typeof s === "string" ? (
          <DialogHeader>
            <DialogTitle>Make them subtasks</DialogTitle>
            <DialogDescription>{s}</DialogDescription>
          </DialogHeader>
        ) : (
          s && (
            <Split
              key={s.w.id}
              s={s}
              onMake={(minutes, inOrder) => {
                splitDialog.open(null);
                makeSplit({ inputs, update, record }, s, minutes, inOrder, today);
              }}
            />
          )
        )}
      </DialogContent>
    </Dialog>
  );
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function Split({ s, onMake }: { s: Splitting; onMake: (minutes: number[], inOrder: boolean) => void }) {
  const [minutes, setMinutes] = useState(s.minutes);
  const [inOrder, setInOrder] = useState(false);
  const total = sum(minutes);
  const over = total - s.left;
  const colors = s.items.map((_, i) => snakeColor(i));
  const fight = useFight(setMinutes);
  const gives = planGives(minutes);
  const put = (next: number[]) => {
    fight.stop();
    setMinutes(next);
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Make them subtasks: {s.w.name}</DialogTitle>
        <DialogDescription>
          {s.items.length} open items share {fmtMin(s.left)}. Drag a snake to eat its neighbour&apos;s time, or type the minutes. What&apos;s ticked isn&apos;t made.
        </DialogDescription>
      </DialogHeader>
      <Board minutes={minutes} names={s.items.map(stepName)} colors={colors} onChange={put} />
      <ul className="flex flex-col gap-1 text-sm" aria-label="Time for each">
        {s.items.map((it, i) => (
          <li key={it.id} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: colors[i] }} />
            <span className="min-w-0 flex-1 truncate" title={stepName(it)}>
              {stepName(it)}
              {it.bar && it.value > 0 && <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">from {it.value} of {it.max}</span>}
            </span>
            <DurationField unit="m" value={minutes[i]} min={1} presets={[]} onChange={(m) => put(minutes.map((x, j) => (j === i ? Math.round(m) : x)))} className="w-24" aria-label={`Time for ${stepName(it)}`} />
          </li>
        ))}
        <li className="flex items-center gap-2 border-t border-border/60 pt-1.5 font-medium">
          <span className="flex-1">In all</span>
          <DurationField unit="m" value={total} min={s.items.length} presets={[]} onChange={(m) => put(shareOut(Math.round(m), minutes))} className="w-24" aria-label="Time in all" />
        </li>
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="xs" variant="outline" onClick={() => put(shareOut(total, minutes.map(() => 1)))}>
          Equal parts
        </Button>
        <Button size="xs" variant="outline" aria-pressed={fight.on} onClick={() => (fight.on ? fight.stop() : fight.start(squareOf(total)))} title="They settle it themselves, in about three seconds">
          <Swords /> {fight.on ? "Stop the fight" : "Let them fight"}
        </Button>
        {over !== 0 && (
          <>
            <span className={over > 0 ? "text-amber-300" : "text-muted-foreground"} role="status">
              {over > 0 ? `${fmtMin(over)} more than the task has left: it gets longer` : `${fmtMin(-over)} less than the task has left: it gets shorter`}
            </span>
            <Button size="xs" variant="ghost" onClick={() => put(shareOut(s.left, minutes))}>
              Fit in {fmtMin(s.left)}
            </Button>
          </>
        )}
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={inOrder} onCheckedChange={setInOrder} aria-label="One after another" />
        One after another, in this order
      </label>
      {gives !== total && !fight.on && <p className="text-xs text-muted-foreground">The plan goes in quarters of an hour, so it gives them {fmtMin(gives)} together.</p>}
      {(s.logged > 0 || s.fixed > 0) && (
        <p className="text-xs text-muted-foreground">
          {s.logged > 0 && `The ${fmtMin(s.logged * 60)} already worked stay on ${s.w.name}. `}
          {s.fixed > 0 && `Its ${s.fixed === 1 ? "fixed block goes" : `${s.fixed} fixed blocks go`}: the subtasks are planned for you.`}
        </p>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={() => splitDialog.open(null)}>
          Cancel
        </Button>
        <Button onClick={() => onMake(minutes, inOrder)}>
          Make {s.items.length} subtasks, {fmtMin(total)}
        </Button>
      </DialogFooter>
    </>
  );
}

/** They bite each other for a while, then it's quiet. With less motion asked for: settled at once. */
function useFight(setMinutes: (fn: (m: number[]) => number[]) => void) {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setOn(false);
  };
  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);
  const start = (unit: number) => {
    const dice = Array.from({ length: 28 }, () => [Math.random(), Math.random(), Math.random()] as [number, number, number]);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return setMinutes((m) => dice.reduce((x, d) => bite(x, unit, d), m));
    setOn(true);
    let n = 0;
    timer.current = setInterval(() => {
      const d = dice[n++];
      if (!d) return stop();
      setMinutes((m) => bite(m, unit, d));
    }, 110);
  };
  return { on, start, stop };
}

const W = 40;
const COLS = 12;
/** The middle of a square; the rows go one way and back, so the board is one long line. */
const xy = (k: number): [number, number] => {
  const row = Math.floor(k / COLS);
  const c = k % COLS;
  return [W / 2 + (row % 2 ? COLS - 1 - c : c) * W, W / 2 + row * W];
};

function Board({ minutes, names, colors, onChange }: { minutes: number[]; names: string[]; colors: string[]; onChange: (m: number[]) => void }) {
  const total = sum(minutes);
  // the board stays the one it was while something is dragged on it
  const square = squareOf(total);
  const squares = Math.max(minutes.length, Math.round(total / square));
  const rows = Math.ceil(squares / COLS);
  // where each begins, in squares: at least one each, whatever the minutes round to
  const edge = [0];
  let at = 0;
  minutes.forEach((m, i) => {
    at += m;
    edge.push(i === minutes.length - 1 ? squares : Math.max(edge[i] + 1, Math.min(squares - (minutes.length - 1 - i), Math.round(at / square))));
  });
  const box = useRef<SVGSVGElement>(null);
  const held = useRef<{ b: number; more: number } | null>(null);
  const squareAt = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const row = Math.max(0, Math.min(rows - 1, Math.floor(((e.clientY - r.top) / r.height) * rows)));
    const c = Math.max(0, Math.min(COLS - 1, Math.floor(((e.clientX - r.left) / r.width) * COLS)));
    return row * COLS + (row % 2 ? COLS - 1 - c : c);
  };
  const n = minutes.length;
  const move = (b: number, k: number) => onChange(pushEdge(minutes, b, k * square, square));
  return (
    <svg
      ref={box}
      viewBox={`0 0 ${COLS * W} ${rows * W}`}
      className="w-full cursor-grab touch-none rounded-lg border border-border bg-muted/20 select-none active:cursor-grabbing"
      role="group"
      aria-label={`The board: ${fmtMin(square)} a square`}
      onPointerDown={(e) => {
        const k = Math.min(squares - 1, squareAt(e));
        let i = 0;
        while (i < n - 1 && k >= edge[i + 1]) i++;
        // the end nearest to the finger is what moves; the first and the last have one that can
        const tail = i === n - 1 || (i > 0 && k - edge[i] < (edge[i + 1] - edge[i]) / 2);
        held.current = tail ? { b: i, more: 0 } : { b: i + 1, more: 1 };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => held.current && move(held.current.b, squareAt(e) + held.current.more)}
      onPointerUp={() => (held.current = null)}
      onPointerCancel={() => (held.current = null)}
    >
      {Array.from({ length: squares }, (_, k) => {
        const [x, y] = xy(k);
        return <circle key={k} cx={x} cy={y} r="2" className="fill-foreground/20" />;
      })}
      {minutes.map((m, i) => (
        <Snake
          key={i}
          cells={Array.from({ length: edge[i + 1] - edge[i] }, (_, k) => xy(edge[i] + k))}
          color={colors[i]}
          name={names[i]}
          minutes={m}
          most={total}
          // the arrows: it eats from the next one, the last from the one before
          onEat={(by) => (i < n - 1 ? move(i + 1, edge[i + 1] + by) : move(i, edge[i] - by))}
        />
      ))}
    </svg>
  );
}

function Snake({ cells, color, name, minutes, most, onEat }: { cells: [number, number][]; color: string; name: string; minutes: number; most: number; onEat: (squares: number) => void }) {
  const [x, y] = cells[cells.length - 1];
  const [px, py] = cells[cells.length - 2] ?? [x - 1, y];
  const [dx, dy] = [Math.sign(x - px), Math.sign(y - py)];
  return (
    <g
      role="slider"
      tabIndex={0}
      aria-label={`${name}, a snake`}
      aria-valuenow={minutes}
      aria-valuemin={0}
      aria-valuemax={most}
      aria-valuetext={fmtMin(minutes)}
      className="outline-none [&:focus-visible>polyline:first-of-type]:stroke-foreground"
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        onEat(by);
      }}
    >
      <title>{`${name}: ${fmtMin(minutes)}`}</title>
      {/* its outline, seen when the keys are on it */}
      <polyline points={points(cells)} fill="none" stroke="transparent" strokeWidth="28" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={points(cells)} fill="none" stroke={color} strokeWidth="23" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={points(cells)} fill="none" stroke="white" strokeOpacity="0.28" strokeWidth="4" strokeDasharray="1 11" strokeLinecap="round" />
      {/* the tongue, then the eyes, looking where it goes */}
      <path d={`M${x + dx * 11} ${y + dy * 11}l${dx * 5} ${dy * 5}m0 0l${dx * 3 - dy * 3} ${dy * 3 + dx * 3}m${-dx * 3 + dy * 3} ${-dy * 3 - dx * 3}l${dx * 3 + dy * 3} ${dy * 3 - dx * 3}`} fill="none" stroke="#f87171" strokeWidth="1.6" strokeLinecap="round" />
      {[-1, 1].map((s) => {
        const [ex, ey] = [x + dx * 4 + dy * s * 5, y + dy * 4 + dx * s * 5];
        return (
          <g key={s}>
            <circle cx={ex} cy={ey} r="3.6" fill="white" />
            <circle cx={ex + dx * 1.3} cy={ey + dy * 1.3} r="1.8" fill="#111" />
          </g>
        );
      })}
    </g>
  );
}
// (one square alone is still a line, so its round ends show)
const points = (cells: [number, number][]) => (cells.length > 1 ? cells : [cells[0], [cells[0][0] + 0.1, cells[0][1]]]).map((p) => p.join(",")).join(" ");
