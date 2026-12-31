"use client";

import { Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatShort, todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { fmtH, fmtLogged, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { Mutator } from "@/logic/session";
import { nearlyOpen, partsMoved, settlePart, startNow } from "@/logic/waits-for";
import { heldGroups, letGoOn, type WaitingGroup } from "@/logic/waiting";

/** A repeating group held up by an occurrence that was missed (core/waiting.ts), and the one press that lets it go on. */
export function WaitingNote({ g, update, named }: { g: WaitingGroup; update: (m: Mutator) => void; named?: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-amber-200" data-testid="waiting-note">
      <span>
        {named ? `${g.name} waits` : "Waits"} on its occurrence of {formatShort(g.missed)}, which wasn&apos;t done: {g.held} later {g.held === 1 ? "one gets" : "ones get"} no time or not enough ({fmtH(g.hours)} short).
      </span>
      <Button size="xs" variant="outline" title="Each occurrence starts without waiting for the one before (Occurrences overlap, in the group's settings). Or finish or remove the missed one." onClick={() => update((d) => letGoOn(d, g))}>
        Let occurrences overlap
      </Button>
    </span>
  );
}

/**
 * Waits for part of a task, typed as a percentage, when the task has another length since: the hours stay, until you
 * say (user, 31 Dec 2026). `of`: only those of one task's panel, whichever side of the wait it is on.
 */
export function MovedParts({ inputs, update, of }: { inputs: PlanInput; update: (m: Mutator) => void; of?: string }) {
  const moved = partsMoved(inputs.work, of);
  if (!moved.length) return null;
  return (
    <ul className="flex flex-col gap-1" aria-label="Waits that a new length changes">
      {moved.map((m) => (
        <li key={`${m.id}|${m.on}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1.5 text-xs">
          <span>
            {m.id === of ? "This" : m.name} starts after {fmtH(m.hours)} of {m.on === of ? "this" : m.onName}, which was {m.percent}%. {m.percent}% is {fmtH(m.now)} now.
          </span>
          <Button size="xs" variant="outline" onClick={() => update((d) => settlePart(d, m, true))}>
            Still {fmtH(m.hours)}
          </Button>
          <Button size="xs" variant="outline" onClick={() => update((d) => settlePart(d, m, false))}>
            {m.percent}%: {fmtH(m.now)}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** "1h45 of the 2h are done": it could start a bit early. Offered, never done by itself. */
export function StartNow({ inputs, log, update, id }: { inputs: PlanInput; log: LogEntry[]; update: (m: Mutator) => void; id: string }) {
  const [near] = nearlyOpen(inputs, log, id);
  if (!near) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-xs">
      <span className="text-muted-foreground">
        {fmtLogged(near.logged)} of the {fmtH(near.hours)} of {near.name} are done.
      </span>
      <Button size="xs" variant="outline" title="Enough of it is done: this one can be planned from now on" onClick={() => update((d) => startNow(d, log, id))}>
        Start it now
      </Button>
    </span>
  );
}

/** All of them, above the plan's issues. */
export function WaitingGroups({ inputs, sched, update }: { inputs: PlanInput; sched: Schedule | null; update: (m: Mutator) => void }) {
  const groups = heldGroups(inputs, sched, todayISO());
  if (!groups.length) return null;
  return (
    <ul className="flex flex-col gap-1" aria-label="Waiting on a missed occurrence">
      {groups.map((g) => (
        <li key={g.id} className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-sm">
          <Hourglass className="mt-0.5 size-4 shrink-0 text-amber-200" />
          <WaitingNote g={g} update={update} named />
        </li>
      ))}
    </ul>
  );
}
