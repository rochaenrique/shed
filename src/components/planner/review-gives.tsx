"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatShort } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { fmtH } from "@/core/schedule";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { DurationField, NumField } from "./fields";
import { Behind, Empty, Note, NumberRow, Section, Table, type Shown } from "./review-insights";
import { giveAlike, giveInOrder, giveList, giveState, givesOn, letGive, type GiveHow } from "@/logic/event-gives";
import type { Mutator } from "@/logic/session";
import { Lit } from "./lit";
import type { GiveAsk } from "@/logic/run-command";

/**
 * "If events gave way" in Review (core/event-give.ts, DESIGN §8.8): how much more could be taken off if repeating
 * events were shorter or skipped, and which of them may, by how much and in what order. Nothing in the plan changes.
 */
const ASK = "shed:give";
/** A command for the list: it acts on the row last used in it. */
export const askGive = (ask: GiveAsk) => window.dispatchEvent(new CustomEvent<GiveAsk>(ASK, { detail: ask }));

const HOWS: { how: Exclude<GiveHow, "unset">; name: string; title: string }[] = [
  { how: "never", name: "Never", title: "It never gives time" },
  { how: "shorter", name: "Shorter", title: "It can be shorter, down to a length you set" },
  { how: "skip", name: "Skipped", title: "It can be skipped, down to so many times a week" },
];

export function EventsGiving({ s, inputs, update }: { s: Shown; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const g = s.x.gives;
  const [setup, setSetup] = useState(false);
  const c = s.x.time?.critical;
  const by = g ? formatShort(g.until) : "";
  return (
    <Section title="If events gave way" part="give" list={false}>
      {!g && <Empty>No plan yet to count in.</Empty>}
      {g && (
        <>
          <p className="text-sm tabular-nums" data-testid="gives">
            {g.total.hours < 0.01 ? "Nothing more" : `Up to ${fmtH(g.total.hours)} more`} by {withTime(by, g.time)}
            {s.x.short?.by === g.until ? ", where work stops fitting" : c?.date === g.until ? " (critical)" : ""}
            {g.total.today >= 0.01 && `, ${fmtH(g.total.today)} of it today`}
          </p>
          <Empty>
            {g.configured ? "From the events you said can give, in your order." : "Nothing is set yet, so this counts repeating events whole, one by one. Classes, meetings, trips and one-off events never count."} Only time inside your work time. Nothing changes in your plan.
          </Empty>
          {g.rows.length > 0 && (
            <Table label="If events gave way" head={["Event", `By ${by}`, "Today"]}>
              {g.rows.map((r) => (
                <NumberRow key={r.eventId} id={`give:${r.eventId}`} s={s} name={<><Lit text={r.title} />{g.configured && r.how === "unset" && <span className="text-xs text-muted-foreground">not set, not in the total</span>}</>} cells={[fmtH(r.hours), r.today >= 0.01 ? fmtH(r.today) : "–"]}>
                  <Behind>
                    <Note>{givesOn(r)}</Note>
                  </Behind>
                </NumberRow>
              ))}
            </Table>
          )}
        </>
      )}
      <Setup open={setup} onOpen={setSetup} inputs={inputs} update={update} />
    </Section>
  );
}

function Setup({ open, onOpen, inputs, update }: { open: boolean; onOpen: (o: boolean) => void; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  // the row moves when it gives sooner or later: the focus goes with it
  const follow = useRef<{ id: string; label?: string } | null>(null);
  const { rows, giving } = giveList(inputs.events);

  useEffect(() => {
    const to = follow.current;
    follow.current = null;
    const row = to && list.current?.querySelector<HTMLElement>(`[data-give="${CSS.escape(to.id)}"]`);
    const at = document.activeElement;
    if (!row || !(at === document.body || at?.closest('[data-testid="review-view"]'))) return;
    const buttons = [...row.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
    (buttons.find((b) => b.dataset.label === to.label) ?? buttons[0])?.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }, [inputs.events, open]);

  const edit = (id: string, m: Mutator, label?: string) => {
    follow.current = { id, label };
    update(m);
  };
  const pick = (e: CalendarEvent, how: GiveHow, label?: string) => edit(e.id, (d) => letGive(d, e.id, how), label);

  // no list of what it depends on: it reads the rows as they are now
  useEffect(() => {
    const onAsk = (ev: Event) => {
      const ask = (ev as CustomEvent<GiveAsk>).detail;
      const e = open ? rows.find((r) => r.id === current) : undefined;
      if (ask === "configure" || !e) {
        // nothing picked yet: the list, at its first row
        const first = e ?? rows[0];
        if (!first) return;
        follow.current = { id: first.id };
        if (!open) return onOpen(true);
        list.current?.querySelector<HTMLElement>(`[data-give="${CSS.escape(first.id)}"] button`)?.focus();
      } else if (ask === "up" || ask === "down") edit(e.id, (d) => giveInOrder(d, e.id, ask === "up" ? -1 : 1), ask);
      else if (ask === "category") edit(e.id, (d) => giveAlike(d, e.id), ask);
      else pick(e, ask, ask);
    };
    window.addEventListener(ASK, onAsk);
    return () => window.removeEventListener(ASK, onAsk);
  });

  return (
    <>
      <Button size="xs" variant={open ? "secondary" : "ghost"} className="self-start" aria-expanded={open} onClick={() => onOpen(!open)} title="Which events can give time, how much, and which gives first">
        Configure
      </Button>
      {open && !rows.length && <Empty>No repeating events in this plan.</Empty>}
      {open && rows.length > 0 && (
        <ul ref={list} className="flex flex-col" aria-label="What events can give, the first to give on top" data-keylist>
          {rows.map((e) => {
            const { how, length, same } = giveState(inputs.events, e);
            const i = giving.indexOf(e);
            return (
              <li key={e.id} data-give={e.id} aria-label={e.title} onFocus={() => setCurrent(e.id)} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/40 py-1 text-sm">
                <span className="min-w-0 flex-1 basis-40 break-words">
                  {i >= 0 && <span className="mr-1 text-xs text-muted-foreground tabular-nums">{i + 1}.</span>}
                  {e.title} <span className="text-xs text-muted-foreground tabular-nums">{[e.category.trim(), fmtH(length / 60)].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="flex items-center gap-0.5" role="group" aria-label="Can it give?">
                  {HOWS.map((h) => (
                    <Button key={h.how} size="xs" variant={how === h.how ? "secondary" : "ghost"} aria-pressed={how === h.how} data-label={h.how} title={e.give?.how === h.how ? "Press again to leave it undecided" : h.title} onClick={() => pick(e, e.give?.how === h.how ? "unset" : h.how, h.how)}>
                      {h.name}
                    </Button>
                  ))}
                </span>
                {e.give?.how === "shorter" && (
                  <label className="flex items-center gap-1 text-xs text-muted-foreground">
                    at least
                    <DurationField className="w-16" unit="m" min={5} max={Math.max(5, length)} presets={[]} value={e.give.min ?? 5} onChange={(m) => update((d) => letGive(d, e.id, "shorter", m), `give|${e.id}`)} aria-label="At least this long" />
                  </label>
                )}
                {e.give?.how === "skip" && (
                  <label className="flex items-center gap-1 text-xs text-muted-foreground">
                    at least
                    <NumField className="w-12" min={0} max={7} step={1} value={e.give.min ?? 0} onChange={(n) => update((d) => letGive(d, e.id, "skip", n), `give|${e.id}`)} aria-label="At least this many a week" />
                    a week
                  </label>
                )}
                {i >= 0 && (
                  <span className="flex">
                    <Button size="icon-xs" variant="ghost" data-label="up" disabled={i === 0} aria-label="Gives sooner" title="Gives sooner" onClick={() => edit(e.id, (d) => giveInOrder(d, e.id, -1), "up")}>
                      <ArrowUp />
                    </Button>
                    <Button size="icon-xs" variant="ghost" data-label="down" disabled={i === giving.length - 1} aria-label="Gives later" title="Gives later" onClick={() => edit(e.id, (d) => giveInOrder(d, e.id, 1), "down")}>
                      <ArrowDown />
                    </Button>
                  </span>
                )}
                {e.give && same > 0 && (
                  <Button size="xs" variant="ghost" data-label="category" title={`Set the ${same} other repeating ${same === 1 ? "event" : "events"} in “${e.category.trim()}” the same way`} onClick={() => edit(e.id, (d) => giveAlike(d, e.id), "category")}>
                    Apply to all in {e.category.trim()}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
