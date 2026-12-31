"use client";

import { ChevronRight, FileText, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { KeyHints } from "./key-hints";
import { actionOf } from "@/logic/keymap";
import { listAction, listStep } from "@/logic/lister";
import { useUndoNote } from "./use-undo-note";
import { focusSearch } from "./view-find";
import { claimSelection, type Owner, releaseSelection } from "@/logic/selection-owner";
import { InSelection, useInSelection, useSelectionOwner } from "./selection-slot";
import { litEvents } from "@/logic/lit";
import { Lit, useLits } from "./lit";

/** One thing in a list view: its line, its editor (in Selection), and what can be done to it. */
export interface ListRow {
  key: string;
  title: string;
  meta?: string;
  /** a colour dot before the title */
  dot?: string;
  editor: () => ReactNode;
  remove?: () => void;
  /** other things to do with it, as buttons over its editor; `list-show` runs the first */
  actions?: { label: string; run: () => void }[];
}
export interface ListSection {
  id: string;
  title: string;
  rows: ListRow[];
  /** make a new one: the new row's key (null: nothing could be made) */
  add?: { label: string; run: () => string | null };
  /** said when it has no rows and nothing is searched */
  empty: string;
  footer?: ReactNode;
}
/** What the planner asks of the list that shows (a palette command); `n` changes on each request. */
export type ListRequest = { id: string; n: number } | null;

/**
 * A view that is a list of things, searched and edited in one way (Events, Markers & changes, Routine): the
 * same moving keys as every list (lister.ts). Enter opens a row's editor in Selection (or beside the list
 * when no Selection view is open), Delete in an empty search box deletes the row, Esc goes back. The plan as
 * text for these things is one press away ("Text").
 */
export function ListerView({
  inputs,
  owner,
  label,
  placeholder,
  sections,
  text,
  request,
  onRequestDone,
  onUndo,
  children,
}: {
  /** the plan listed */
  inputs: PlanInput;
  owner: Extract<Owner, `${string}-list`>;
  label: string;
  placeholder: string;
  sections: (query: string) => ListSection[];
  /** the same things as editable text */
  text?: ReactNode;
  request?: ListRequest;
  onRequestDone?: () => void;
  onUndo?: () => void;
  /** more under the list */
  children?: ReactNode;
}) {
  const [q, setQ] = useState("");
  // the highlighted row: its key, and where it was (to stay near there when it goes)
  const [at, setAt] = useState<{ key: string; i: number }>({ key: "", i: 0 });
  const [open, setOpen] = useState<string | null>(null);
  const [asText, setAsText] = useState(false);
  const [deleted, setDeleted] = useUndoNote(inputs);
  const box = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const shown = sections(q.trim());
  const lits = useLits(() => litEvents(q, inputs), [q, inputs]);
  const rows = shown.flatMap((s) => s.rows);
  const found = rows.findIndex((r) => r.key === at.key);
  const i = found >= 0 ? found : Math.max(0, Math.min(at.i, rows.length - 1));
  const current: ListRow | undefined = rows[i];
  const owned = useSelectionOwner() === owner;
  const inSelection = useInSelection();
  const opened = open === null ? undefined : rows.find((r) => r.key === open);
  // closed (its tab, its layout): what it showed in Selection goes with it
  const focusing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(focusing.current);
      releaseSelection(owner);
    },
    [owner],
  );

  const detailEl = () => document.querySelector<HTMLElement>(`[data-list-detail="${owner}"]`);
  const move = (n: number) => {
    const r = rows[n];
    if (!r) return;
    setAt({ key: r.key, i: n });
    // an editor already open follows the highlight
    if (opened && owned) setOpen(r.key);
    requestAnimationFrame(() => root.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }));
  };
  const openRow = (key: string, focus: boolean) => {
    setOpen(key);
    claimSelection(owner);
    if (!focus) return;
    // once it's there (Selection may have to come into sight first): its first field
    const go = (tries: number) => {
      const field = detailEl()?.querySelector<HTMLElement>("[data-list-fields] :is(input, select, textarea, button)");
      // not yet in a tab that shows: try again
      if (field && !field.closest("[hidden]")) field.focus();
      else if (tries > 0) focusing.current = setTimeout(() => go(tries - 1), 30);
    };
    clearTimeout(focusing.current);
    focusing.current = setTimeout(() => go(10), 0);
  };
  const close = () => {
    setOpen(null);
    releaseSelection(owner);
    box.current?.focus();
  };
  const remove = (r: ListRow | undefined) => {
    if (!r?.remove) return;
    const n = rows.indexOf(r);
    const next = rows[n + 1] ?? rows[n - 1];
    if (open === r.key) close();
    r.remove();
    setAt({ key: next?.key ?? "", i: n });
    setDeleted(r.title);
  };
  const add = (s: ListSection | undefined) => {
    const key = s?.add?.run();
    if (!key) return;
    setAsText(false);
    setQ("");
    setDeleted(null);
    setAt({ key, i: 0 });
    openRow(key, true);
  };

  // the palette's commands for the list that shows
  const run = (id: string) => {
    if (id.startsWith("add:")) add(shown.find((s) => s.id === id.slice(4)) ?? shown[0]);
    else if (id === "focus") {
      // it has the keys already: what's typed there stays
      if (document.activeElement === box.current && !asText) return;
      // shown as text, the box is off: back to the list first
      setAsText(false);
      requestAnimationFrame(() => focusSearch(() => box.current));
    }
    else if (id === "edit" && current) openRow(current.key, true);
    else if (id === "delete") remove(opened ?? current);
    else if (id === "text" && text) setAsText((v) => !v);
    else if (id === "show") (opened ?? current)?.actions?.[0]?.run();
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  const done = useRef(0);
  useEffect(() => {
    if (!request || done.current === request.n) return;
    done.current = request.n;
    // after the view is on screen and the palette has handed the focus back
    setTimeout(() => latest.current(request.id), 60);
    onRequestDone?.();
  }, [request, onRequestDone]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      if (q) setQ("");
      else if (opened && owned) close();
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Delete has nothing to delete in an empty box: it deletes the row, the same key as for a task
    if (!q && actionOf(e.nativeEvent, "global") === "cmd:task-delete") {
      e.preventDefault();
      remove(current);
      return;
    }
    // and the box, empty, has no text to undo: the plan's Undo, as the button beside "Deleted …"
    if (!q && deleted && onUndo && actionOf(e.nativeEvent, "global") === "undo") {
      e.preventDefault();
      e.stopPropagation();
      onUndo();
      setDeleted(null);
      return;
    }
    const a = listAction(e);
    const step = listStep(a, i, rows.length);
    if (step !== null) {
      e.preventDefault();
      move(step);
    } else if (a === "list-open" && current) {
      e.preventDefault();
      setAt({ key: current.key, i });
      openRow(current.key, true);
    }
  };

  const listId = `${owner}-rows`;
  const detail = opened && (
    <InSelection owner={owner}>
      <aside
        data-list-detail={owner}
        data-area={inSelection ? undefined : "Details"}
        aria-label={`${label}: details`}
        className={cn("flex flex-col gap-2 text-sm", inSelection ? "p-3" : "rounded-lg border border-border/70 p-3 @2xl:sticky @2xl:top-3 @2xl:w-96 @2xl:self-start")}
        onKeyDown={(e) => {
          // a picker or menu closing with Esc has used it
          if (e.key !== "Escape" || e.defaultPrevented) return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{opened.title}</h3>
        {opened.actions && (
          <div className="flex flex-wrap gap-1" data-roving>
            {opened.actions.map((x) => (
              <Button key={x.label} size="xs" variant="outline" onClick={x.run}>
                {x.label}
              </Button>
            ))}
          </div>
        )}
        <div data-list-fields key={opened.key}>
          {opened.editor()}
        </div>
      </aside>
    </InSelection>
  );

  return (
    <div ref={root} className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          ref={box}
          data-list-search={owner}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={current && !asText ? `${listId}-${current.key}` : undefined}
          aria-label={`Search ${label.toLowerCase()}`}
          placeholder={placeholder}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt({ key: "", i: 0 });
            setDeleted(null);
          }}
          onKeyDown={onKeyDown}
          className="h-8 min-w-80 flex-1 text-sm"
          disabled={asText}
        />
        {shown.map(
          (s) =>
            s.add && (
              <Button key={s.id} size="xs" variant="ghost" onClick={() => add(s)}>
                <Plus /> {s.add.label}
              </Button>
            ),
        )}
        {text && (
          <Button size="xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} onClick={() => setAsText((v) => !v)} title="View and edit these as text">
            <FileText /> Text
          </Button>
        )}
      </div>
      {deleted && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          Deleted {deleted}.
          {onUndo && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                onUndo();
                setDeleted(null);
              }}
            >
              Undo
            </Button>
          )}
        </p>
      )}
      {asText ? (
        <div className="flex flex-col gap-2">{text}</div>
      ) : (
        <div className={cn("flex flex-col gap-4", !inSelection && "@2xl:flex-row")}>
          <div id={listId} role="listbox" aria-label={label} className="flex min-w-0 flex-1 flex-col gap-3">
            {shown.map((s) => (
              <div key={s.id} role="group" aria-label={s.title} className="flex flex-col">
                <div className="px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase" aria-hidden>
                  {s.title} <span className="font-normal">({s.rows.length})</span>
                </div>
                {s.rows.length === 0 && <p className="px-1 py-1 text-xs text-muted-foreground/80">{q ? "No match." : s.empty}</p>}
                {s.rows.map((r) => {
                  const on = current?.key === r.key;
                  return (
                    <div
                      key={r.key}
                      id={`${listId}-${r.key}`}
                      role="option"
                      aria-selected={on}
                      data-active={on}
                      // the search box keeps the focus: its keys are the list's
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setAt({ key: r.key, i: rows.indexOf(r) });
                        box.current?.focus();
                        openRow(r.key, false);
                      }}
                      className={cn("flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 rounded border px-2 py-1 text-sm", on ? "border-foreground/40 bg-muted/40" : "border-transparent hover:bg-muted/30")}
                    >
                      {r.dot && <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: r.dot }} />}
                      <span className="min-w-40 flex-1 break-words"><Lit text={r.title} by={lits} /></span>
                      {r.meta && <span className="text-[11px] text-muted-foreground tabular-nums"><Lit text={r.meta} by={lits} /></span>}
                      {open === r.key && owned && <ChevronRight aria-label="open" className="size-3 shrink-0 text-muted-foreground" />}
                    </div>
                  );
                })}
                {s.footer}
              </div>
            ))}
          </div>
          {!inSelection && detail}
        </div>
      )}
      {inSelection && detail}
      {!asText && (
        <KeyHints
          className="border-t border-border/60 pt-2 text-[11px] text-muted-foreground"
          hints={[
            { ids: ["list-up", "list-down"], label: "move" },
            { ids: ["list-open"], label: "edit" },
            { ids: ["cmd:task-delete"], label: "delete (empty search)" },
          ]}
        />
      )}
      {children}
    </div>
  );
}
