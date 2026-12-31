"use client";

import { Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatShort, todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { Mutator } from "@/logic/session";
import { freeFrom, openWaitsOf, partsMoved, settlePart, startNow, waitersOn, waitSays } from "@/logic/waits-for";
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

/**
 * A task that waits can start now, in one press and with no amount to think of (user, 31 Dec 2026). Never done by
 * itself. `row`: only the button, and what is done so far, where the row already says what it waits for.
 */
export function StartNow({ inputs, log, update, id, row }: { inputs: PlanInput; log: LogEntry[]; update: (m: Mutator) => void; id: string; row?: boolean }) {
  const open = openWaitsOf(inputs, log, id);
  const waiting = row ? [] : waitersOn(inputs, log, id);
  if (!open.length && !waiting.length) return null;
  const says = open.filter((o) => !row || o.logged >= 1 / 60);
  const group = open[0] && open[0].id !== id ? inputs.work.find((w) => w.id === open[0].id)?.name : undefined;
  return (
    <>
      {open.length > 0 && (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {says.length > 0 && <span className="text-muted-foreground">{says.map(waitSays).join(" ")}</span>}
          <Button size="xs" variant="outline" title={`Enough of it is done: ${group ? `all of ${group}, which this is in,` : "this one"} can be planned from now on`} onClick={(e) => (e.stopPropagation(), update((d) => void startNow(d, log, id)))}>
            {group ? `Start ${group} now` : "Start it now"}
          </Button>
        </span>
      )}
      {waiting.map((w) => (
        <span key={w.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="text-muted-foreground">{w.name} waits for this.</span>
          <Button size="xs" variant="outline" aria-label={`Let ${w.name} start now`} title="Enough of this is done: that one can be planned from now on" onClick={() => update((d) => freeFrom(d, log, w.id, id))}>
            Let it start now
          </Button>
        </span>
      ))}
    </>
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
