"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { RepeatStop } from "@/core/repeat-stop";
import type { PlanInput, Work } from "@/core/schema";
import { MOST_TIMES, stopAfterTimes, stopChoices, stopField, stopNow, stopRepeating, stopWithOne, typedStop } from "@/logic/repeat-stop";
import { NativeSelect } from "./fields";
import { useToday } from "./use-now";

const box = "h-7 rounded-md border border-input bg-input/30 px-1.5 text-xs text-foreground";
type Mode = "never" | "times" | "one" | "after";

/**
 * Where a repeating task stops (core/repeat-stop.ts): after so many, with the one on a day, some after that one,
 * or as typed ("5 more", "2 after Jan 14", "before Exam"). It sets the task's deadline, where its repeating ends.
 */
export function StopField({ w, inputs, update }: { w: Work; inputs: PlanInput; update: (fn: (d: PlanInput) => PlanInput | void, key?: string) => void }) {
  const today = useToday();
  const planStart = inputs.horizon.start;
  const now = stopNow(w, planStart);
  const [mode, setMode] = useState<Mode>(now ? "times" : "never");
  const [plus, setPlus] = useState(1);
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  if (!w.repeat) return null;
  // its end can change elsewhere (its deadline, undo)
  const shown: Mode = now ? (mode === "never" ? "times" : mode) : mode === "times" ? "never" : mode;

  const put = (stop: RepeatStop | null, key?: string) => update((d) => stopRepeating(d, w.id, stop), key);
  const choose = (m: Mode) => {
    setMode(m);
    if (m === "never") put(null);
    else if (m === "times" && !now) put(stopAfterTimes(w, planStart, 10));
  };
  const { byDay, next, says } = stopField(w, planStart, now, today);
  const read = text.trim() ? typedStop(text, w, inputs, today) : null;

  return (
    <div className="flex flex-col gap-1.5 text-xs" data-stop-field>
      {!byDay && <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">Stops</span>
        <NativeSelect
          className="max-w-full"
          aria-label="Stops repeating"
          value={shown}
          onChange={choose}
          options={[
            { value: "never", label: "never" },
            { value: "times", label: "after a number of times" },
            { value: "one", label: "with the one on" },
            { value: "after", label: "some after the one on" },
          ]}
        />
        {shown === "times" && (
          <>
            <input
              type="number"
              min={1}
              max={MOST_TIMES}
              value={now?.n || ""}
              onChange={(e) => {
                const s = stopAfterTimes(w, planStart, Math.round(Number(e.target.value)));
                if (s) put(s, `stop-${w.id}`);
              }}
              className={`${box} w-16`}
              aria-label="After how many times"
            />
            <span className="text-muted-foreground">in all</span>
          </>
        )}
        {shown === "after" && (
          <input
            type="number"
            min={1}
            max={MOST_TIMES}
            value={plus}
            onChange={(e) => {
              const n = Math.max(1, Math.round(Number(e.target.value)) || 1);
              setPlus(n);
              if (from) put(stopWithOne(w, planStart, from, n), `stop-${w.id}`);
            }}
            className={`${box} w-14`}
            aria-label="How many after it"
          />
        )}
        {(shown === "one" || shown === "after") && (
          <NativeSelect
            className="max-w-full"
            aria-label={shown === "one" ? "The last one" : "After the one on"}
            value={shown === "one" ? (now?.last ?? "") : from}
            onChange={(v) => {
              setFrom(v);
              if (v) put(stopWithOne(w, planStart, v, shown === "after" ? plus : 0));
            }}
            options={stopChoices(next, now, shown === "one" ? now?.last : from)}
          />
        )}
      </div>}
      <form
        className="flex flex-wrap items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!read?.ok) return;
          put(read.stop);
          setMode(read.stop ? "times" : "never");
          setText("");
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={byDay ? "stop: at Jan 14, before Jan 14, never" : "or type: 5 more, at Jan 14, 2 after Jan 14"} className={`${box} min-w-0 flex-1`} aria-label="Stop at, as text" data-stop-text />
        {read?.ok && (
          <Button size="xs" type="submit" variant="outline">
            Set
          </Button>
        )}
      </form>
      <p className={read && !read.ok ? "text-amber-200" : "text-muted-foreground"} aria-live="polite">
        {read ? read.says : says}
      </p>
    </div>
  );
}
