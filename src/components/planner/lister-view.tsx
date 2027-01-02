"use client";

import { ChevronRight, FileText, Plus } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { KeyHints } from "./key-hints";
import { editsTogether } from "@/logic/plan-edits";
import { actionOf, extendFromText } from "@/logic/keymap";
import { listAction, listStep } from "@/logic/lister";
import { NONE_PICKED, type Picked, pickCursor, pickMore, pickOne, pickRun, pickToggle } from "@/logic/row-pick";
import type { Mutator } from "@/logic/session";
import { manyFields, type RowRef } from "@/logic/setup-many";
import { ManyFields } from "./many-fields";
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
  /** `close`: for one that is the whole panel (`framed`) */
  editor: (close: () => void) => ReactNode;
  /** its editor has a head of its own, with its actions in it (selected-frame.tsx) */
  framed?: boolean;
  remove?: Mutator;
  /** what it is, for the fields several picked rows are given together (logic/setup-many.ts) */
  many?: RowRef;
  /** other things to do with it, as buttons over its editor; `list-show` runs the first. A `change` of the plan can be made to several picked rows */
  actions?: ({ label: string } & ({ run: () => void; change?: never } | { change: Mutator; run?: never }))[];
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

/** The opened row's own editor, told how to close. */
function Opened({ editor, close }: { editor: ListRow["editor"]; close: () => void }) {
  return editor(close);
}

/**
 * A view that is a list of things, searched and edited in one way (Events, Markers & changes, Routine): the
 * same moving keys as every list (lister.ts). Enter opens a row's editor in Selection (or beside the list
 * when no Selection view is open), Delete in an empty search box deletes the row, Esc goes back. The plan as
 * text for these things is one press away ("Text").
 *
 * Several rows are picked as tasks are (row-pick.ts): what they share is then edited in Selection, in one go.
 */
export function ListerView({
  inputs,
  update,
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
  update: (m: Mutator, key?: string) => void;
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
  const [pick, setPick] = useState<Picked>(NONE_PICKED);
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
  const keys = rows.map((r) => r.key);
  // several picked, in the order shown: only rows in sight
  const picked = rows.filter((r) => pick.ids.includes(r.key));
  const several = picked.length > 1;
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
    dropPicks();
    // an editor already open follows the highlight
    if (opened && owned) setOpen(r.key);
    inSight();
  };
  const inSight = () => requestAnimationFrame(() => root.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }));
  /** One row again: what the picked ones showed in Selection goes, an editor open before them comes back. */
  const dropPicks = () => {
    setPick(NONE_PICKED);
    if (several && !opened) releaseSelection(owner);
  };
  /** The picks a step starts from: with none yet, the highlighted row. */
  const from = (): Picked => (current && !pick.ids.includes(current.key) && !several ? pickOne(current.key) : pick);
  const pickRows = (next: Picked | null) => {
    if (!next) return;
    setPick(next);
    if (next.current) setAt({ key: next.current, i: keys.indexOf(next.current) });
    if (next.ids.length > 1) claimSelection(owner);
    else if (several && !opened) releaseSelection(owner);
    inSight();
  };
  const openRow = (key: string, focus: boolean) => {
    setPick(NONE_PICKED);
    setOpen(key);
    claimSelection(owner);
    if (focus) focusFields();
  };
  const focusFields = () => {
    // once it's there (Selection may have to come into sight first): its first field
    const go = (tries: number) => {
      const field = detailEl()?.querySelector<HTMLElement>("[data-list-fields] [data-first-field]") ?? detailEl()?.querySelector<HTMLElement>("[data-list-fields] :is(input, select, textarea, button)");
      // not yet in a tab that shows: try again
      if (field && !field.closest("[hidden]")) field.focus();
      else if (tries > 0) focusing.current = setTimeout(() => go(tries - 1), 30);
    };
    clearTimeout(focusing.current);
    focusing.current = setTimeout(() => go(10), 0);
  };
  const close = () => {
    setPick(NONE_PICKED);
    setOpen(null);
    releaseSelection(owner);
    box.current?.focus();
  };
  const remove = (which: (ListRow | undefined)[]) => {
    const gone = which.filter((r): r is ListRow => !!r?.remove);
    if (!gone.length) return;
    const n = rows.indexOf(gone[0]);
    const left = (r: ListRow) => !gone.includes(r);
    const next = rows.slice(n).find(left) ?? rows.slice(0, n).findLast(left);
    if (several || gone.some((r) => r.key === open)) close();
    update(editsTogether(gone.map((r) => r.remove!)));
    setAt({ key: next?.key ?? "", i: n });
    setDeleted(gone.length > 1 ? `${gone.length} items` : gone[0].title);
  };
  const act = (x: NonNullable<ListRow["actions"]>[number]) => (x.change ? update(x.change) : x.run());
  const add = (s: ListSection | undefined) => {
    const key = s?.add?.run();
    if (!key) return;
    setAsText(false);
    search("");
    setAt({ key, i: 0 });
    openRow(key, true);
  };

  const search = (v: string) => {
    setQ(v);
    setAt({ key: "", i: 0 });
    dropPicks();
    setDeleted(null);
  };
  const pickAll = () => pickRows({ current: current?.key ?? null, ids: keys, anchor: keys[0] ?? null });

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
    else if (id === "pick-all") pickAll();
    else if (id === "edit" && several) focusFields();
    else if (id === "edit" && current) openRow(current.key, true);
    else if (id === "delete") remove(several ? picked : [opened ?? current]);
    else if (id === "text" && text) setAsText((v) => !v);
    else if (id === "show") {
      const first = (opened ?? current)?.actions?.[0];
      if (several && together.length) update(together[0].change);
      else if (first) act(first);
    }
  };
  // what several picked rows can have done to all of them, by its name
  const together = (several ? (picked[0].actions ?? []) : []).flatMap(({ label }) => {
    const all = picked.map((r) => r.actions?.find((x) => x.label === label)?.change);
    return all.every((m) => !!m) ? [{ label, change: editsTogether(all as Mutator[]) }] : [];
  });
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
      if (several) close();
      else if (q) setQ("");
      else if (opened && owned) close();
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Delete has nothing to delete in an empty box: it deletes the row, the same key as for a task
    if (!q && actionOf(e.nativeEvent, "global") === "cmd:task-delete") {
      e.preventDefault();
      remove(several ? picked : [current]);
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
    if (current && (a === "list-extend-down" || a === "list-extend-up") && (!q || extendFromText(e.nativeEvent))) {
      e.preventDefault();
      return pickRows(pickMore(from(), keys, current.key, a === "list-extend-down" ? 1 : -1));
    }
    if (current && (a === "list-cursor-down" || a === "list-cursor-up")) {
      e.preventDefault();
      const to = keys[i + (a === "list-cursor-down" ? 1 : -1)];
      return pickRows(to ? pickCursor(from(), to) : null);
    }
    if (current && a === "list-toggle-one") {
      e.preventDefault();
      return pickRows(pickToggle(pick, current.key));
    }
    const step = listStep(a, i, rows.length);
    if (step !== null) {
      e.preventDefault();
      move(step);
    } else if (a === "list-open" && current) {
      e.preventDefault();
      if (several) return focusFields();
      setAt({ key: current.key, i });
      openRow(current.key, true);
    }
  };
  const onRow = (e: MouseEvent, r: ListRow) => {
    box.current?.focus();
    if (e.shiftKey) return pickRows(pickRun(from(), keys, r.key));
    if (e.ctrlKey || e.metaKey) return pickRows(pickToggle(from(), r.key));
    setAt({ key: r.key, i: rows.indexOf(r) });
    openRow(r.key, false);
  };

  const listId = `${owner}-rows`;
  const framed = !several && !!opened?.framed;
  const detail = (several || opened) && (
    <InSelection owner={owner}>
      <aside
        data-list-detail={owner}
        data-area={inSelection ? undefined : "Details"}
        aria-label={`${label}: details`}
        className={cn("flex flex-col gap-2 text-sm", inSelection ? !framed && "p-3" : cn("rounded-lg border border-border/70", framed ? "overflow-clip" : "p-3"), !inSelection && "@2xl:sticky @2xl:top-3 @2xl:w-96 @2xl:self-start")}
        onKeyDown={(e) => {
          // a picker or menu closing with Esc has used it
          if (e.key !== "Escape" || e.defaultPrevented) return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        {!framed && <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{several ? `${picked.length} picked` : opened!.title}</h3>}
        {several ? (
          <ManyFields key={picked.map((r) => r.key).join()} fields={manyFields(inputs, picked.map((r) => r.many))} n={picked.length} update={update}>
            {together.map((x) => (
              <Button key={x.label} size="xs" variant="outline" onClick={() => (close(), update(x.change))}>
                {x.label} {picked.length}
              </Button>
            ))}
            {picked.some((r) => r.remove) && (
              <Button size="xs" variant="outline" onClick={() => remove(picked)}>
                Delete {picked.filter((r) => r.remove).length}
              </Button>
            )}
          </ManyFields>
        ) : !framed && opened!.actions && (
          <div className="flex flex-wrap gap-1" data-roving>
            {opened!.actions.map((x) => (
              <Button key={x.label} size="xs" variant="outline" onClick={() => act(x)}>
                {x.label}
              </Button>
            ))}
          </div>
        )}
        {!several && (
          <div data-list-fields key={opened!.key}>
            <Opened editor={opened!.editor} close={close} />
          </div>
        )}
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
          onChange={(e) => search(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-8 min-w-80 flex-1 text-sm"
          disabled={asText}
        />
        {q && rows.length > 1 && !asText && (
          <Button size="xs" variant="ghost" onClick={() => (pickAll(), box.current?.focus())} title="To edit or delete them together">
            Pick all {rows.length}
          </Button>
        )}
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
          <div id={listId} role="listbox" aria-multiselectable aria-label={label} className="flex min-w-0 flex-1 flex-col gap-3">
            {shown.map((s) => (
              <div key={s.id} role="group" aria-label={s.title} className="flex flex-col">
                <div className="px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase" aria-hidden>
                  {s.title} <span className="font-normal">({s.rows.length})</span>
                </div>
                {s.rows.length === 0 && <p className="px-1 py-1 text-xs text-muted-foreground/80">{q ? "No match." : s.empty}</p>}
                {s.rows.map((r) => {
                  const on = current?.key === r.key;
                  const marked = several && picked.includes(r);
                  return (
                    <div
                      key={r.key}
                      id={`${listId}-${r.key}`}
                      role="option"
                      aria-selected={several ? marked : on}
                      data-active={on}
                      // the search box keeps the focus: its keys are the list's
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => onRow(e, r)}
                      className={cn("flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 rounded border px-2 py-1 text-sm", on ? "border-foreground/40" : "border-transparent", marked ? "bg-sky-500/15" : on ? "bg-muted/40" : "hover:bg-muted/30")}
                    >
                      {r.dot && <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: r.dot }} />}
                      <span className="min-w-40 flex-1 break-words"><Lit text={r.title} by={lits} /></span>
                      {r.meta && <span className="text-[11px] text-muted-foreground tabular-nums"><Lit text={r.meta} by={lits} /></span>}
                      {open === r.key && owned && !several && <ChevronRight aria-label="open" className="size-3 shrink-0 text-muted-foreground" />}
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
            { ids: ["list-extend-down"], label: "pick several" },
            { ids: ["cmd:task-delete"], label: "delete (empty search)" },
          ]}
        />
      )}
      {children}
    </div>
  );
}
