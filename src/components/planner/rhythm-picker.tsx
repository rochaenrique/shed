"use client";

import { Button } from "@/components/ui/button";
import { useRhythm } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { setAhead, setRhythmNow } from "@/logic/pomodoro-view";
import { aboutRhythm, presetOf, PRESETS, RHYTHM_LIMITS, rhythmText, type Rhythm } from "@/logic/rhythm";
import { DurationField } from "./fields";
import { Strip } from "./pomodoro-face";

/** How long to focus and to rest: suggested ones, or your own, with what a set comes to and a word when it rests too much. For the next pomodoro, and the one going from now on. */
export function RhythmPicker() {
  const r = useRhythm();
  const { sums, warning } = aboutRhythm(r);
  const chosen = presetOf(r);
  const set = (patch: Partial<Rhythm>) => setRhythmNow({ ...r, ...patch });
  const field = (k: "focus" | "rest" | "long", label: string, presets: number[]) => (
    <label className="flex items-center gap-1.5">
      {label}
      <DurationField unit="m" value={r[k]} min={RHYTHM_LIMITS[k][0]} max={RHYTHM_LIMITS[k][1]} step={k === "focus" ? 5 : 1} presets={presets} onChange={(m) => m !== r[k] && set({ [k]: Math.round(m) })} className="w-20" aria-label={`${label}, minutes`} />
    </label>
  );
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground" data-testid="rhythm">
      <div role="radiogroup" aria-label="Suggested lengths" className="flex flex-wrap gap-1">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={chosen === p}
            title={`${p.for}: ${p.rhythm.focus}m of focus, ${p.rhythm.rest}m of rest${p.rhythm.every ? `, ${p.rhythm.long}m after ${p.rhythm.every}` : ""}`}
            onClick={() => runCommand(`pomodoro-lengths-${p.id}`)}
            className={cn("rounded-md border px-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", chosen === p ? "border-foreground/40 bg-muted text-foreground" : "border-border hover:text-foreground")}
          >
            {p.name} <span className="tabular-nums opacity-70">{rhythmText(p.rhythm)}</span>
          </button>
        ))}
        {!chosen && <span className="rounded-md border border-foreground/40 bg-muted px-2 py-1 text-foreground">Your own</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5" data-pomodoro-lengths>
        {field("focus", "Focus", [15, 25, 40, 50, 90])}
        {field("rest", "Rest", [3, 5, 10, 15])}
        <label className="flex items-center gap-1.5">
          Longer rest
          <select value={r.every} onChange={(e) => set({ every: Number(e.target.value) })} className="h-7 rounded-md border border-border bg-transparent px-1.5" aria-label="A longer rest after how many focuses">
            <option value={0}>never</option>
            {Array.from({ length: RHYTHM_LIMITS.every[1] - 1 }, (_, i) => i + 2).map((n) => (
              <option key={n} value={n}>
                after {n} focuses
              </option>
            ))}
            {r.every === 1 && <option value={1}>after each</option>}
          </select>
        </label>
        {r.every > 0 && field("long", "of", [10, 15, 20, 30])}
      </div>
      <Strip periods={setAhead(r)} label="One set" />
      <p className="tabular-nums">{sums}. The rests don&apos;t count as work.</p>
      {warning && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-amber-100">
          <span className="min-w-0 flex-1 basis-48">{warning.text}</span>
          <Button size="xs" variant="outline" onClick={() => setRhythmNow(warning.fix)}>
            Use {rhythmText(warning.fix)}
          </Button>
        </div>
      )}
    </div>
  );
}
