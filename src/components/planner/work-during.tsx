"use client";

import { Popover } from "@base-ui/react/popover";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DurationField } from "./fields";

/** How much of an event you can work during: a share of it, or a length in minutes. Unset: all of it. */
export type WorkAmount = { share?: number; minutes?: number };

const KEY = (eventId: string) => `shed:work-during:${eventId}`;

/** The last amount picked for this event, kept on this device: offered as a quick path, never as the default. */
export function lastWorkDuring(eventId: string): WorkAmount | null {
  if (typeof window === "undefined") return null;
  try {
    const v = JSON.parse(localStorage.getItem(KEY(eventId)) ?? "null");
    return v && (typeof v.share === "number" || typeof v.minutes === "number") ? v : null;
  } catch {
    return null;
  }
}
export function rememberWorkDuring(eventId: string, a: WorkAmount) {
  try {
    localStorage.setItem(KEY(eventId), JSON.stringify(a));
  } catch {}
}
export const amountText = (a: WorkAmount) => (a.minutes !== undefined ? `${a.minutes}m` : a.share !== undefined && a.share < 1 ? `${Math.round(a.share * 100)}%` : "all");

const SHARES = [0.25, 0.5, 0.75, 1];

/**
 * "Work during it" on an event in Today: a small popover with 25/50/75% / all of it, or a length; the
 * last choice for this event shows next to it as one press ("50% during Lunch").
 */
export function WorkDuring({ eventId, title, freed, onPick }: { eventId: string; title: string; freed: boolean; onPick: (a: WorkAmount) => void }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const [last, setLast] = useState(() => lastWorkDuring(eventId));
  const pick = (a: WorkAmount) => {
    setOpen(false);
    setLast(a);
    rememberWorkDuring(eventId, a);
    onPick(a);
  };
  return (
    <>
      {last && !freed && (
        <Button size="xs" variant="ghost" className="text-emerald-300" title={`Your last choice for ${title}: work during it, counting ${amountText(last)} of its time`} onClick={() => pick(last)}>
          {amountText(last)} during {title}
        </Button>
      )}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger render={<Button size="xs" variant="ghost" className="text-emerald-300" title="You can do other things during it (e.g. a class you only half need, or lunch): part of its time gets planned" />}>
          {freed ? "How much" : "Work during it"}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
            <Popover.Popup className="flex w-60 flex-col gap-2 rounded-lg border border-border bg-popover p-2.5 text-xs shadow-lg outline-none" aria-label={`Work during ${title}`}>
              <span className="text-muted-foreground">How much of {title} can you work?</span>
              <div className="flex gap-1">
                {SHARES.map((s) => (
                  <Button key={s} size="xs" variant="outline" className="flex-1" onClick={() => pick(s < 1 ? { share: s } : {})}>
                    {s < 1 ? `${s * 100}%` : "All"}
                  </Button>
                ))}
              </div>
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (minutes >= 5) pick({ minutes: Math.round(minutes) });
                }}
              >
                <span className="text-muted-foreground">or for</span>
                <DurationField value={minutes} onChange={setMinutes} unit="m" min={5} className="w-20" aria-label={`Minutes of work during ${title}`} />
                <Button size="xs" type="submit">
                  Set
                </Button>
              </form>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
