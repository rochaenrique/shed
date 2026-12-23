"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { readFieldRef } from "@/core/date-ref";
import { formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { countsFromDone } from "@/core/reminders";
import { MAX_TIMES, readStop, setStop, stopAfter, stopAt, stopFollows, stopOf, stopText, upcoming, type RepeatStop, type StopRead } from "@/core/repeat-stop";
import type { PlanInput, Work } from "@/core/schema";
import { NativeSelect } from "./fields";
import { useToday } from "./use-now";

const box = "h-7 rounded-md border border-input bg-input/30 px-1.5 text-xs text-foreground";
type Mode = "never" | "times" | "one" | "after";

/** Reads what's typed for a repeating task's stop: its days as any date field here takes them. */
export function readStopFor(text: string, w: Work, inputs: PlanInput, today: ISODate, here?: ISODate): StopRead {
  return readStop(text, w, {
    planStart: inputs.horizon.start,
    today,
    here,
    readDay: (t) => {
      const r = readFieldRef(t, { input: inputs, today }, { id: w.id, field: "deadline" });
      return r.ok ? r.date : null;
    },
  });
}

/**
 * Where a repeating task stops (core/repeat-stop.ts): after so many, with the one on a day, some after that one,
 * or as typed ("5 more", "2 after Jan 14", "before Exam"). It sets the task's deadline, where its repeating ends.
 */
export function StopField({ w, inputs, update }: { w: Work; inputs: PlanInput; update: (fn: (d: PlanInput) => PlanInput | void, key?: string) => void }) {
  const today = useToday();
  const planStart = inputs.horizon.start;
  const now = stopOf(w, planStart);
  const [mode, setMode] = useState<Mode>(now ? "times" : "never");
  const [plus, setPlus] = useState(1);
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  if (!w.repeat) return null;
  // its end can change elsewhere (its deadline, undo)
  const shown: Mode = now ? (mode === "never" ? "times" : mode) : mode === "times" ? "never" : mode;

  const put = (stop: RepeatStop | null, key?: string) => update((d) => setStop(d, w.id, stop), key);
  const choose = (m: Mode) => {
    setMode(m);
    if (m === "never") put(null);
    else if (m === "times" && !now) put(stopAfter(w, planStart, 10));
  };
  const next = upcoming(w, planStart, today, 60);
  const which = (o: { date: ISODate; n: number }) => ({ value: o.date, label: `${WEEKDAY_SHORT[weekdayIndex(o.date)]} ${formatShort(o.date)} · #${o.n}` });
  const options = (picked: string | null | undefined) => [
    { value: "", label: "pick one…" },
    ...(picked && now && !next.some((o) => o.date === picked) ? [which({ date: picked, n: now.n })] : []),
    ...next.map(which),
  ];
  const read = text.trim() ? readStopFor(text, w, inputs, today) : null;
  // its days aren't known ahead (reminders.ts): only a last day can be said
  const byDay = countsFromDone(w);
  const left = now?.last ? next.filter((o) => o.date <= now.last!).length : 0;

  return (
    <div className="flex flex-col gap-1.5 text-xs" data-stop-field>
      {!byDay && <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">Stops</span>
        <NativeSelect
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
              max={MAX_TIMES}
              value={now?.n || ""}
              onChange={(e) => {
                const s = stopAfter(w, planStart, Math.round(Number(e.target.value)));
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
            max={MAX_TIMES}
            value={plus}
            onChange={(e) => {
              const n = Math.max(1, Math.round(Number(e.target.value)) || 1);
              setPlus(n);
              if (from) put(stopAt(w, planStart, from, n), `stop-${w.id}`);
            }}
            className={`${box} w-14`}
            aria-label="How many after it"
          />
        )}
        {(shown === "one" || shown === "after") && (
          <NativeSelect
            aria-label={shown === "one" ? "The last one" : "After the one on"}
            value={shown === "one" ? (now?.last ?? "") : from}
            onChange={(v) => {
              setFrom(v);
              if (v) put(stopAt(w, planStart, v, shown === "after" ? plus : 0));
            }}
            options={options(shown === "one" ? now?.last : from)}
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
        {read ? (
          read.ok ? (
            `${cap(stopText(read.stop))}${read.stop?.moved ? ": none that day, so the one before" : ""}`
          ) : (
            read.error
          )
        ) : (
          <>
            {cap(stopText(now))}
            {now?.last && (now.last < today ? ", in the past" : left > 0 && left < now.n ? `, ${left} to come` : "")}
            {stopFollows(w) && ", following another date"}
          </>
        )}
      </p>
    </div>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
