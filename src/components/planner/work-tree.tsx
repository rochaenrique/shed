"use client";

import { listAction, listStep } from "@/logic/lister";
import { ChevronDown, ChevronRight, GripVertical } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Work } from "@/core/schema";
import { fold } from "@/core/task-query";
import { canPlace, childIndex, moveTarget, orderTree, topMost } from "@/core/work";
import { cn } from "@/lib/utils";
import { actionOf, extendFromText } from "@/logic/keymap";
import { usePersistedCollapsed } from "./use-tree-state";
import { extendSelection, moveCursor, selectedTasks, selectRange, selectTask, toggleSelected } from "@/logic/selection";
import { useSelection } from "./use-stores";

/** Where a dragged task lands on a row: above it, inside it (last), or below it. */
export type DropZone = "before" | "inside" | "after";

/** The zone for a pointer over a row: its top quarter, middle, bottom quarter. */
export function zoneAt(e: { clientY: number }, el: HTMLElement): DropZone {
  const r = el.getBoundingClientRect();
  const y = (e.clientY - r.top) / Math.max(1, r.height);
  return y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
}

/** A drop on `targetId`'s `zone` as a place: its parent and the sibling it goes before (none: last). */
export function placeFor(work: Work[], targetId: string, zone: DropZone): { parent: string | undefined; before: string | undefined } {
  const t = work.find((x) => x.id === targetId);
  if (!t) return { parent: undefined, before: undefined };
  if (zone === "inside") return { parent: t.id, before: undefined };
  if (zone === "before") return { parent: t.parent, before: t.id };
  const siblings = orderTree(work).filter((x) => x.parent === t.parent);
  return { parent: t.parent, before: siblings[siblings.indexOf(t) + 1]?.id };
}

/** The drag's task id (the dataTransfer type, so a drag from elsewhere is ignored). */
export const DRAG_TYPE = "application/x-shed-work";

export interface WorkTreeHandle {
  /** the search box's keys: moves, folds, opens, jumps between matches, moves the task; true when used */
  key: (e: React.KeyboardEvent) => boolean;
  /** the row pointed at (commands on "the task" run on it) */
  active: () => string | null;
}

export interface WorkTreeProps {
  /** the plan, so folded groups are remembered (and shared with the Plan tab); none: not remembered */
  planId?: string;
  work: Work[];
  /** words to point at: every row stays, the matches are marked and the first one is made active */
  query?: string;
  /** a row was opened (click on its name, or Enter) */
  onOpen?: (id: string) => void;
  /**
   * dragging and the move keys put tasks here (the row's, or the selected set when the row is in it:
   * they land one after another); leave out for a tree that only shows. With it, rows can be
   * selected several at once (Shift+arrows, Shift+click, Ctrl+click; selection.ts).
   */
  onMove?: (ids: string[], parent: string | undefined, before: string | undefined) => void;
  /** choosing a place for `ids` (Move to…): the rows offer Above / Inside / Below, and they can't go under themselves */
  placing?: { ids: string[]; onPlace: (parent: string | undefined, before: string | undefined) => void };
  /** a small note at the end of a row (hours, done) */
  extra?: (w: Work) => React.ReactNode;
  /** the match count changed ("2 of 5") */
  onMatches?: (active: number, total: number) => void;
  className?: string;
}

/**
 * The whole task tree as rows (as Tasks shows it), for the palette's tree mode and
 * the Move to… picker. Searching doesn't filter: it points at the matches (opening their
 * parents), and Enter-less keys jump between them. Tasks move by dragging or with the keymap's
 * move keys (keymap.ts: task-move-up/down, task-nest/unnest).
 */
export const WorkTree = forwardRef<WorkTreeHandle, WorkTreeProps>(function WorkTree({ work, query = "", onOpen, onMove, placing, extra, onMatches, className, planId }, ref) {
  // folded groups are remembered per plan, shared with the Plan tab (use-tree-state.ts)
  const [collapsed, setCollapsed] = usePersistedCollapsed(planId);
  const [active, setActive] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; zone: DropZone } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // several selected rows (only where tasks can move); a row moved into another group says where, for a moment
  const selection = useSelection();
  const multi = onMove && selection.ids.length > 1 ? new Set(selection.ids) : null;
  const [moved, setMoved] = useState<{ ids: string[]; to: string } | null>(null);
  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => setMoved(null), 4000);
    return () => clearTimeout(t);
  }, [moved]);

  const kids = childIndex(work);
  const byId = new Map(work.map((w) => [w.id, w]));
  const q = fold(query.trim());
  const matches = q ? orderTree(work).filter((w) => fold(w.name).includes(q)) : [];
  // a match's parents open, so it's on screen
  const opened = new Set<string>();
  // no "p = …, n++" in the for: the React Compiler can't compile that update, and then skips the whole tree
  for (const m of matches) {
    let p = m.parent;
    for (let n = 0; p !== undefined && n <= work.length; n++) {
      opened.add(p);
      p = byId.get(p)?.parent;
    }
  }
  const isOpen = (id: string) => opened.has(id) || !collapsed.has(id);

  // visible rows in order, with depth
  const rows: { w: Work; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | undefined, depth: number) => {
    for (const w of kids.get(parent) ?? []) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      rows.push({ w, depth });
      if (isOpen(w.id)) walk(w.id, depth + 1);
    }
  };
  walk(undefined, 0);
  // links to missing parents show at the top level
  for (const w of orderTree(work)) if (!seen.has(w.id) && (w.parent === undefined || !byId.has(w.parent))) {
    seen.add(w.id);
    rows.push({ w, depth: 0 });
  }

  const matchIds = matches.map((m) => m.id);
  const activeId = active && byId.has(active) ? active : (matchIds[0] ?? rows[0]?.w.id ?? null);

  // a new search points at its first match
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setActive(matchIds[0] ?? null);
  }
  const matchIndex = activeId ? matchIds.indexOf(activeId) : -1;
  const onMatchesRef = useRef(onMatches);
  useEffect(() => {
    onMatchesRef.current = onMatches;
  });
  useEffect(() => {
    onMatchesRef.current?.(matchIndex, matchIds.length);
  }, [matchIndex, matchIds.length]);
  useEffect(() => {
    if (!activeId) return;
    listRef.current?.querySelector(`[data-tree-id="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const toggle = (id: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  // the tasks a move takes: the selected set when the row is in it, else the row
  const movingWith = (id: string) => (multi?.has(id) ? selectedTasks() : [id]);
  const move = (id: string, parent: string | undefined, before: string | undefined, ids = [id]) => {
    if (!onMove || ids.includes(before ?? "") || !ids.every((x) => canPlace(work, x, parent))) return;
    onMove(ids, parent, before);
    setActive(id);
    // into another group: open it (and its parents), and the rows say where they went
    if (parent) {
      const open = new Set([parent]);
      let p = byId.get(parent)?.parent;
      for (let n = 0; p !== undefined && n <= work.length; n++) {
        open.add(p);
        p = byId.get(p)?.parent;
      }
      setCollapsed((c) => ([...c].some((x) => open.has(x)) ? new Set([...c].filter((x) => !open.has(x))) : c));
    }
    if (ids.some((x) => byId.get(x)?.parent !== parent)) setMoved({ ids, to: parent !== undefined ? (byId.get(parent)?.name ?? "") : "the top level" });
  };
  /** move keys on a row: up/down (the selected set too, and on into the group above or below), nest under the one above, out to its parent's level */
  const moveBy = (id: string, how: "up" | "down" | "nest" | "unnest") => {
    const w = byId.get(id);
    if (!w) return;
    const siblings = kids.get(w.parent) ?? [];
    if (how === "up" || how === "down") {
      const ids = movingWith(id);
      const to = moveTarget(work, ids, how === "up" ? -1 : 1);
      if (to) move(id, to.parent, to.before, ids);
      return;
    }
    // nest / un-nest: the selected set when it's siblings of this one, else this one
    const set = movingWith(id);
    const ids = set.every((x) => byId.get(x)?.parent === w.parent) ? topMost(work, set) : [id];
    const first = Math.min(...ids.map((x) => siblings.findIndex((s) => s.id === x)));
    if (how === "nest" && first > 0) move(id, siblings[first - 1].id, undefined, ids);
    else if (how === "unnest" && w.parent !== undefined) {
      const p = byId.get(w.parent);
      const up = kids.get(p?.parent) ?? [];
      move(id, p?.parent, up[up.findIndex((x) => x.id === w.parent) + 1]?.id, ids);
    }
  };

  useImperativeHandle(ref, () => ({
    active: () => activeId,
    key(e) {
      const i = rows.findIndex((r) => r.w.id === activeId);
      const go = (j: number) => {
        const r = rows[Math.max(0, Math.min(rows.length - 1, j))];
        if (r) setActive(r.w.id);
      };
      const a = listAction(e) ?? actionOf(e.nativeEvent, "palette") ?? actionOf(e.nativeEvent, "global");
      const stop = () => (e.preventDefault(), true);
      // plain arrows: one row again; Shift+arrows: the selected set grows or shrinks (where tasks can move)
      const step = listStep(a, i, rows.length);
      if (step !== null) {
        const r = rows[step];
        if (multi && r) selectTask(r.w.id);
        return go(step), stop();
      }
      // from the search box only Alt+Shift+↑↓: plain Shift+↑↓ select its text
      if (onMove && activeId && (a === "list-extend-down" || a === "list-extend-up") && extendFromText(e.nativeEvent)) {
        const dir = a === "list-extend-down" ? 1 : -1;
        extendSelection(rows.map((r) => r.w.id), activeId, dir);
        return go(i + dir), stop();
      }
      // Ctrl+↑↓: the cursor moves and the selection stays (it starts from the row the cursor leaves); Ctrl+Shift+Space adds or removes the row
      if (onMove && (a === "list-cursor-down" || a === "list-cursor-up")) {
        if (activeId && selectedTasks().length <= 1 && !selectedTasks().includes(activeId)) selectTask(activeId);
        const r = rows[Math.max(0, Math.min(rows.length - 1, i + (a === "list-cursor-down" ? 1 : -1)))];
        if (r) {
          moveCursor(r.w.id);
          setActive(r.w.id);
        }
        return stop();
      }
      if (onMove && a === "list-toggle-one" && activeId) return toggleSelected(activeId), stop();
      // with no match too: the key goes no further (Ctrl+R would reload the page)
      if (a === "palette-next-match" || a === "palette-prev-match") {
        const n = matchIds.length;
        if (n) setActive(matchIds[a === "palette-next-match" ? (matchIndex + 1) % n : (Math.max(0, matchIndex) - 1 + n) % n]);
        return stop();
      }
      if (!activeId) return false;
      if (a === "list-expand" && (kids.get(activeId)?.length ?? 0) > 0 && !isOpen(activeId)) return toggle(activeId), stop();
      if (a === "list-collapse" && (kids.get(activeId)?.length ?? 0) > 0 && isOpen(activeId)) return toggle(activeId), stop();
      if (a === "list-open") {
        if (placing) placing.onPlace(activeId, undefined);
        else onOpen?.(activeId);
        return stop();
      }
      if (onMove && (a === "cmd:task-move-up" || a === "cmd:task-move-down" || a === "cmd:task-nest" || a === "cmd:task-unnest")) {
        moveBy(activeId, ({ "cmd:task-move-up": "up", "cmd:task-move-down": "down", "cmd:task-nest": "nest", "cmd:task-unnest": "unnest" } as const)[a]);
        return stop();
      }
      return false;
    },
  }));

  const dragId = useRef<string | null>(null);
  /** A click on a row: it becomes the active one; Shift+click selects the range to it, Ctrl+click adds or removes it (true for those). */
  const pick = (e: React.MouseEvent, id: string) => {
    const range = onMove && e.shiftKey;
    const one = onMove && (e.ctrlKey || e.metaKey);
    if (range) {
      if (activeId && selectedTasks().length <= 1) selectTask(activeId);
      selectRange(rows.map((r) => r.w.id), id);
    } else if (one) {
      // the first Ctrl+click starts from the active row
      if (selectedTasks().length <= 1) selectTask(activeId && activeId !== id ? activeId : null);
      toggleSelected(id);
    } else if (multi) selectTask(id);
    setActive(id);
    return !!(range || one);
  };

  return (
    <div ref={listRef} className={cn("flex flex-col overflow-y-auto", className)} role="tree" aria-label="All tasks">
      {placing && (
        <button type="button" className="mb-1 rounded-md border border-dashed border-border px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted/40" onClick={() => placing.onPlace(undefined, undefined)}>
          At the top level (its own project), last
        </button>
      )}
      {rows.map(({ w, depth }) => {
        const hasKids = (kids.get(w.id)?.length ?? 0) > 0;
        const isMatch = matchIds.includes(w.id);
        const isActive = w.id === activeId;
        const self = placing && !placing.ids.every((x) => canPlace(work, x, w.id));
        const marked = !!multi?.has(w.id);
        const z = drop?.id === w.id ? drop.zone : null;
        return (
          <div
            key={w.id}
            data-tree-id={w.id}
            role="treeitem"
            aria-selected={isActive || marked}
            aria-expanded={hasKids ? isOpen(w.id) : undefined}
            className={cn(
              "group relative flex min-h-7 items-center gap-1 rounded-md pr-1 text-sm",
              (isActive || marked) && "bg-muted/60",
              isActive && marked && "ring-1 ring-primary/50",
              isMatch && "font-medium",
              isMatch && !isActive && "bg-sky-400/5",
              self && "opacity-40",
              z === "inside" && "ring-1 ring-sky-400",
            )}
            style={{ paddingLeft: depth * 16 + 2 }}
            onClick={(e) => pick(e, w.id)}
            onDragOver={(e) => {
              if (!onMove || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
              e.preventDefault();
              const zone = zoneAt(e, e.currentTarget);
              if (drop?.id !== w.id || drop.zone !== zone) setDrop({ id: w.id, zone });
            }}
            onDragLeave={() => setDrop((d) => (d?.id === w.id ? null : d))}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(DRAG_TYPE) || dragId.current;
              setDrop(null);
              if (!id || id === w.id) return;
              e.preventDefault();
              const ids = movingWith(id);
              if (ids.includes(w.id)) return;
              const p = placeFor(work, w.id, zoneAt(e, e.currentTarget));
              move(id, p.parent, p.before, ids);
            }}
          >
            {z === "before" && <span className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-sky-400" />}
            {z === "after" && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-sky-400" />}
            {onMove && (
              <span
                draggable
                onDragStart={(e) => {
                  dragId.current = w.id;
                  e.dataTransfer.setData(DRAG_TYPE, w.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => {
                  dragId.current = null;
                  setDrop(null);
                }}
                className="cursor-grab text-muted-foreground/50 opacity-0 group-hover:opacity-100 active:cursor-grabbing"
                title="Drag to move (above, inside or below a task)"
                aria-label={`Drag ${w.name}`}
              >
                <GripVertical className="size-3.5" />
              </span>
            )}
            {hasKids ? (
              <button type="button" aria-label={isOpen(w.id) ? `Fold ${w.name}` : `Unfold ${w.name}`} className="text-muted-foreground hover:text-foreground" onClick={(e) => (e.stopPropagation(), toggle(w.id))}>
                {isOpen(w.id) ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              </button>
            ) : (
              <span className="w-3.5" />
            )}
            <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: w.color }} />
            <button
              type="button"
              className={cn("min-w-0 flex-1 truncate text-left", isMatch && "text-sky-300")}
              onDoubleClick={() => !placing && onOpen?.(w.id)}
              onClick={(e) => {
                e.stopPropagation();
                if (pick(e, w.id)) return;
                if (!placing && isActive) onOpen?.(w.id);
              }}
              title={placing ? w.name : `${w.name} (click again to open)`}
            >
              {w.name || <span className="text-muted-foreground italic">unnamed</span>}
            </button>
            {moved?.ids.includes(w.id) && (
              <span className="shrink-0 text-[10px] text-sky-300" role="status">
                → {moved.to}
              </span>
            )}
            {extra?.(w)}
            {placing && !self && (
              <span className={cn("flex shrink-0 gap-0.5", !isActive && "opacity-0 group-hover:opacity-100")}>
                {(["before", "inside", "after"] as const).map((zone) => (
                  <button
                    key={zone}
                    type="button"
                    className="rounded border border-border px-1.5 text-[11px] text-muted-foreground hover:border-sky-400 hover:text-foreground"
                    onClick={(e) => {
                      e.stopPropagation();
                      const p = placeFor(work, w.id, zone);
                      placing.onPlace(p.parent, p.before);
                    }}
                  >
                    {zone === "before" ? "Above" : zone === "inside" ? "Inside" : "Below"}
                  </button>
                ))}
              </span>
            )}
          </div>
        );
      })}
      {rows.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No tasks yet.</p>}
    </div>
  );
});
