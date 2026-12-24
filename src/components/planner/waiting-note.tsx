"use client";

import { Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatShort, todayISO } from "@/core/dates";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { letOverlap, waitingGroups, type WaitingGroup } from "@/core/waiting";
import type { Mutator } from "@/logic/session";

/** A repeating group held up by an occurrence that was missed (core/waiting.ts), and the one press that lets it go on. */
export function WaitingNote({ g, update, named }: { g: WaitingGroup; update: (m: Mutator) => void; named?: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-amber-200" data-testid="waiting-note">
      <span>
        {named ? `${g.name} waits` : "Waits"} on its occurrence of {formatShort(g.missed)}, which wasn&apos;t done: {g.held} later {g.held === 1 ? "one gets" : "ones get"} no time or not enough ({fmtH(g.hours)} short).
      </span>
      <Button size="xs" variant="outline" title="Each occurrence starts without waiting for the one before (Occurrences overlap, in the group's settings). Or finish or remove the missed one." onClick={() => update((d) => letOverlap(d, [g.id]))}>
        Let occurrences overlap
      </Button>
    </span>
  );
}

/** All of them, above the plan's issues. */
export function WaitingGroups({ inputs, sched, update }: { inputs: PlanInput; sched: Schedule | null; update: (m: Mutator) => void }) {
  const groups = waitingGroups(inputs, sched, todayISO());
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
