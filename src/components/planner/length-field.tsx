"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { fromDone, giveLength, giveNoLength, giveWorkDays, lengthSays, usualLength, type LengthWay } from "@/logic/length";
import { DurationField, NumField } from "./fields";

const chip = (on: boolean) => cn("rounded-md border px-2 py-1", on ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground");

/** How long a task takes: hours, full work days, or nobody knows; and from what is done of it (logic/length.ts). */
export function LengthField({ w, inputs, sched, log, set }: { w: Work; inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; set: (fn: (w: Work) => void, key?: string) => void }) {
  const [asking, setAsking] = useState(false);
  const s = lengthSays(w, inputs, sched, log);
  const usual = usualLength(inputs, log, w);
  const rows: [LengthWay, string, string, () => void][] = [
    ["hours", "Hours", "You know about how long it takes", () => set((x) => giveLength(x, s.hours))],
    ["days", "Work days", "As many of your full days, however long they are", () => set((x) => giveWorkDays(x, 1, inputs))],
    ["none", "No length", "Planned an hour at a time until you tick it", () => set(giveNoLength)],
  ];
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      {/* what repeats has its hours each time */}
      <div className="flex flex-wrap items-center gap-1 empty:hidden" role={w.repeat ? undefined : "radiogroup"} aria-label={w.repeat ? undefined : "How its length is said"}>
        {(w.repeat ? [] : rows).map(([k, label, tip, pick]) => (
          <button key={k} type="button" role="radio" aria-checked={s.way === k} title={tip} onClick={() => s.way !== k && pick()} className={chip(s.way === k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {s.way === "hours" && <DurationField value={s.hours} min={0.25} onChange={(h) => set((x) => giveLength(x, h), `len-${w.id}`)} className="w-24" aria-label="How long" />}
        {s.way === "days" && (
          <span className="w-16">
            <NumField value={w.workDays!} min={0.25} max={365} step={0.5} onChange={(n) => set((x) => giveWorkDays(x, n, inputs), `len-${w.id}`)} aria-label="Work days" />
          </span>
        )}
        {s.says && <span className="text-muted-foreground">{s.says}</span>}
        {usual && (
          <Button size="xs" variant="outline" title={usual.why} onClick={() => set((x) => giveLength(x, usual.hours))}>
            {fmtH(usual.hours)} <span className="text-muted-foreground">usual</span>
          </Button>
        )}
        {s.logged > 0 && !asking && (
          <Button size="xs" variant="ghost" onClick={() => setAsking(true)} title="How much of it is done says how much is left">
            From what&apos;s done…
          </Button>
        )}
      </div>
      {asking && s.logged > 0 && <FromDone logged={s.logged} onSet={(hours) => (set((x) => giveLength(x, hours)), setAsking(false))} onClose={() => setAsking(false)} />}
    </div>
  );
}

/** "40% done": what that leaves, at the pace so far or slower. Each button says what it sets. */
function FromDone({ logged, onSet, onClose }: { logged: number; onSet: (hours: number) => void; onClose: () => void }) {
  const [percent, setPercent] = useState(50);
  const ways = fromDone(logged, percent);
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border p-2" role="group" aria-label="From what's done">
      <span className="w-16">
        <NumField value={percent} min={1} max={99} step={5} onChange={setPercent} aria-label="Percent done" />
      </span>
      <span className="text-muted-foreground">% done with {fmtH(logged)} logged. The rest:</span>
      {ways.map((x) => (
        <Button key={x.key} size="xs" variant="outline" onClick={() => onSet(x.total)} title={`${fmtH(x.total)} in all`}>
          {x.label} <span className="text-muted-foreground">{fmtH(x.left)} left</span>
        </Button>
      ))}
      <Button size="xs" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </div>
  );
}
