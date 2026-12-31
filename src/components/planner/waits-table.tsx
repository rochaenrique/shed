"use client";

import { X } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { actionOf } from "@/logic/keymap";
import { listAction, listStep } from "@/logic/lister";
import { NONE_PICKED, onWaitsPicked, type Picked, pickCursor, pickMore, pickOne, pickOnly, pickRun, pickToggle, pickWaits, waitsPicked } from "@/logic/row-pick";
import { amountsTyped, goFirst, stopWaitingFor, waitedFor, waitForAmounts } from "@/logic/waits-for";

/**
 * What a task waits for, one row each: its name, how much of it, "then first" and ×. Rows are picked as tasks are
 * (row-pick.ts); an amount typed on one of the picked goes to all of them, as one step of Undo. The first of the tables
 * to edit in place (TODO, "Selecting and editing many at once").
 */
export function WaitsTable({ work: w, inputs, set }: { work: Work; inputs: PlanInput; set: (fn: (b: Work) => void, key?: string) => void }) {
  const { work } = inputs;
  const rows = waitedFor(work, w);
  const ids = rows.map((r) => r.id);
  const stored = useSyncExternalStore(onWaitsPicked, () => waitsPicked(w.id), () => NONE_PICKED);
  const picked = stored.ids.every((id) => ids.includes(id)) ? stored : pickOnly(stored, stored.ids.filter((id) => ids.includes(id)));
  const pick = (p: Picked | null) => p && pickWaits(w.id, p);
  // the row whose amount is typed, for all the picked ones; `text` null: not changed yet
  const [edit, setEdit] = useState<{ id: string; text: string | null } | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  if (!rows.length) return null;

  /** The rows a change on this one is for: all the picked, when it is one of them. */
  const forRow = (id: string) => (picked.ids.includes(id) ? ids.filter((x) => picked.ids.includes(x)) : [id]);
  const editing = edit && ids.includes(edit.id) ? edit : null;
  const on = editing ? forRow(editing.id) : [];
  const typed = editing?.text?.trim() ? new Map(amountsTyped(work, on, editing.text).map((x) => [x.id, x])) : null;
  // at once: a key pressed right after belongs to the row it went to
  const focusRow = (id: string) => table.current?.querySelector<HTMLElement>(`[data-row-pick="${CSS.escape(id)}"]`)?.focus();
  /** The field closes and the keys go back to its row; leaving it this way isn't leaving it with something typed. */
  const close = (id: string) => {
    closed.current = true;
    setEdit(null);
    focusRow(id);
  };

  const startEdit = (id: string, text: string | null = null) => {
    if (!picked.ids.includes(id)) pick(pickOne(id));
    closed.current = false;
    setEdit({ id, text });
  };
  const give = (text: string, to: string[]) => set((b) => waitForAmounts(b, amountsTyped(work, to, text)));
  /** Kept, and the field closed; with nothing it can be given to, it stays open and says why. */
  const save = (leaving = false) => {
    if (!editing) return;
    const ok = typed && [...typed.values()].some((x) => !x.wrong);
    if (typed && !ok && !leaving) return;
    if (ok) give(editing.text!, on);
    if (leaving) setEdit(null);
    else close(editing.id);
  };
  const quick = (text: string) => {
    if (!editing) return;
    give(text, on);
    close(editing.id);
  };
  const remove = (gone: string[]) => {
    const left = ids.filter((id) => !gone.includes(id));
    const next = left[Math.min(ids.indexOf(gone[0]), left.length - 1)];
    set((b) => gone.forEach((id) => stopWaitingFor(b, id)));
    pick(pickOne(next ?? null));
    if (next) close(next);
  };

  const onRowClick = (e: MouseEvent, id: string) => {
    if ((e.target as HTMLElement).closest("button:not([data-row-pick]), input, [role='switch']")) return;
    pick(e.shiftKey ? pickRun(picked, ids, id) : e.ctrlKey || e.metaKey ? pickToggle(picked, id) : pickOne(id));
    focusRow(id);
  };
  const onKeyDown = (e: KeyboardEvent, id: string) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT") return;
    const used = () => (e.preventDefault(), e.stopPropagation());
    const a = listAction(e);
    const at = ids.indexOf(id);
    const to = (p: Picked | null) => {
      used();
      if (!p) return;
      pick(p);
      if (p.current) focusRow(p.current);
    };
    if (a === "list-extend-down" || a === "list-extend-up") return to(pickMore(picked, ids, id, a === "list-extend-down" ? 1 : -1));
    if (a === "list-cursor-down" || a === "list-cursor-up") {
      const next = ids[at + (a === "list-cursor-down" ? 1 : -1)];
      return to(next ? pickCursor(picked, next) : null);
    }
    if (a === "list-toggle-one") return to(pickToggle(picked, id));
    // the task's own Delete isn't meant here: it is the row that goes
    if (actionOf(e.nativeEvent, "global") === "cmd:task-delete") return used(), remove(forRow(id));
    if (!t.matches("[data-row-pick]")) return;
    const step = listStep(a, at, ids.length);
    // past the first or the last row, on to what is above or below, as in every list (roving.ts)
    if (step !== null && step !== at) return to(pickOne(ids[step]));
    if (a === "list-open") return used(), startEdit(id);
    if (!e.ctrlKey && !e.altKey && !e.metaKey && /^\d$/.test(e.key)) return used(), startEdit(id, e.key);
  };

  const wrong = typed && [...typed.values()].find((x) => x.wrong);
  return (
    <div data-waits className="flex flex-col gap-1 text-xs">
      <div ref={table} role="table" aria-label="Waits for" data-keylist className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] rounded-md border border-border/60">
        {rows.map(({ id, name, color, says, part }) => {
          const sel = picked.ids.includes(id);
          const now = typed?.get(id);
          return (
            <div
              key={id}
              role="row"
              aria-selected={sel}
              onClick={(e) => onRowClick(e, id)}
              onMouseDown={(e) => e.shiftKey && e.preventDefault()}
              onKeyDown={(e) => onKeyDown(e, id)}
              className={cn("col-span-4 grid grid-cols-subgrid items-center gap-x-1.5 border-b border-border/40 px-1.5 py-0.5 last:border-b-0", sel ? "bg-sky-500/15" : "hover:bg-muted/40")}
            >
              <span role="cell" className="min-w-0">
                <button
                  type="button"
                  data-row-pick={id}
                  data-current={(picked.current ?? ids[0]) === id || undefined}
                  className="flex w-full min-w-0 items-center gap-1.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={`${name}. Enter or a number: how much of it. Delete: stop waiting for it`}
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
                  <span className="min-w-0 break-words">{name}</span>
                </button>
              </span>
              <span role="cell" className="flex justify-end">
                {editing?.id === id ? (
                  <Input
                    autoFocus
                    value={editing.text ?? (part ? (part.percent ? `${part.percent}%` : says) : "")}
                    placeholder="50% or 2h"
                    aria-label="How much"
                    className="h-6 w-24 px-1.5 text-xs"
                    onFocus={(e) => editing.text === null && e.target.select()}
                    onChange={(e) => setEdit({ id, text: e.target.value })}
                    // only what was typed is kept on leaving: a percentage that was there keeps the hours it was
                    onBlur={(e) => !closed.current && !(e.relatedTarget as HTMLElement | null)?.closest("[data-waits-quick]") && save(true)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        save();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        close(id);
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={cn("rounded px-1 tabular-nums underline decoration-dotted underline-offset-2 hover:bg-foreground/10", now ? (now.wrong ? "text-amber-300" : "text-foreground") : part ? "text-sky-300" : "text-muted-foreground")}
                    aria-label={`How much of ${name}: ${says}`}
                    title={now?.wrong ? now.says : "How much of it has to be planned before this can start"}
                    onClick={() => startEdit(id)}
                  >
                    {now ? (now.wrong ? `stays ${says}` : `→ ${now.part ? now.says.replace(/ of .*$/, "") : now.says}`) : says}
                  </button>
                )}
              </span>
              <span role="cell">
                {part && !editing && (
                  <label className="flex items-center gap-1 text-muted-foreground" title={`Once that much is in, this goes first: before the rest of ${name}, as long as that still makes its deadline`}>
                    <Switch size="sm" checked={!!part.first} onCheckedChange={(c) => set((b) => forRow(id).forEach((x) => goFirst(b, x, c)))} aria-label={`Then this goes first, before the rest of ${name}`} />
                    first
                  </label>
                )}
              </span>
              <span role="cell">
                <ClearButton label={`Stop waiting for ${name}`} onClick={() => remove([id])} />
              </span>
            </div>
          );
        })}
      </div>
      {editing ? (
        <div data-waits-quick className="flex flex-wrap items-center gap-1.5">
          <Button size="xs" variant="outline" onClick={() => quick("50%")}>
            Half
          </Button>
          <Button size="xs" variant="outline" onClick={() => quick("all")}>
            All
          </Button>
          <span className={wrong ? "text-amber-300" : "text-muted-foreground"}>
            {wrong ? wrong.says : typed ? `= ${typed.get(editing.id)!.says}${on.length > 1 ? `; ${on.length} rows` : ""}` : on.length > 1 ? `The same for the ${on.length} picked, of each` : "Starts after that much is in"}
          </span>
        </div>
      ) : (
        picked.ids.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            <span>{picked.ids.length} picked:</span>
            <Button size="xs" variant="outline" onClick={() => startEdit(picked.ids.includes(picked.current ?? "") ? picked.current! : picked.ids[0])}>
              How much…
            </Button>
            <Button size="xs" variant="ghost" onClick={() => remove(ids.filter((id) => picked.ids.includes(id)))}>
              Stop waiting for them
            </Button>
          </div>
        )
      )}
    </div>
  );
}

export function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="icon-xs" variant="ghost" aria-label={label} title={label} onClick={onClick}>
      <X />
    </Button>
  );
}
