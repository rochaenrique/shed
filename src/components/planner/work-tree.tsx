"use client";

import { ChevronDown, ChevronRight, GripVertical } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Work } from "@/core/schema";
import { fold } from "@/core/task-query";
import { canPlace, childIndex, orderTree } from "@/core/work";
import { cn } from "@/lib/utils";
import { actionOf } from "./keymap";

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
  work: Work[];
  /** words to point at: every row stays, the matches are marked and the first one is made active */
  query?: string;
  /** a row was opened (click on its name, or Enter) */
  onOpen?: (id: string) => void;
  /** dragging and the move keys put a task here; leave out for a tree that only shows */
  onMove?: (id: string, parent: string | undefined, before: string | undefined) => void;
  /** choosing a place for `id` (Move to…): the rows offer Above / Inside / Below, and it can't go under itself */
  placing?: { id: string; onPlace: (parent: string | undefined, before: string | undefined) => void };
  /** a small note at the end of a row (hours, done) */
  extra?: (w: Work) => React.ReactNode;
  /** the match count changed ("2 of 5") */
  onMatches?: (active: number, total: number) => void;
  className?: string;
}

/**
 * The whole task tree as rows (as Plan → Projects shows it), for the palette's tree mode and
 * the Move to… picker. Searching doesn't filter: it points at the matches (opening their
 * parents), and Enter-less keys jump between them. Tasks move by dragging or with the keymap's
 * move keys (keymap.ts: task-move-up/down, task-nest/unnest).
 */
export const WorkTree = forwardRef<WorkTreeHandle, WorkTreeProps>(function WorkTree({ work, query = "", onOpen, onMove, placing, extra, onMatches, className }, ref) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [active, setActive] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; zone: DropZone } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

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
  const move = (id: string, parent: string | undefined, before: string | undefined) => {
    if (!onMove || !canPlace(work, id, parent)) return;
    onMove(id, parent, before);
    setActive(id);
    if (parent) setCollapsed((c) => (c.has(parent) ? new Set([...c].filter((x) => x !== parent)) : c));
  };
  /** move keys on a row: up/down among its siblings, nest under the one above, out to its parent's level */
  const moveBy = (id: string, how: "up" | "down" | "nest" | "unnest") => {
    const w = byId.get(id);
    if (!w) return;
    const siblings = kids.get(w.parent) ?? [];
    const i = siblings.findIndex((x) => x.id === id);
    if (how === "up" && i > 0) move(id, w.parent, siblings[i - 1].id);
    else if (how === "down" && i < siblings.length - 1) move(id, w.parent, siblings[i + 2]?.id);
    else if (how === "nest" && i > 0) move(id, siblings[i - 1].id, undefined);
    else if (how === "unnest" && w.parent !== undefined) {
      const p = byId.get(w.parent);
      const up = kids.get(p?.parent) ?? [];
      move(id, p?.parent, up[up.findIndex((x) => x.id === w.parent) + 1]?.id);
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
      const a = actionOf(e.nativeEvent, "list") ?? actionOf(e.nativeEvent, "palette") ?? actionOf(e.nativeEvent, "global");
      const stop = () => (e.preventDefault(), true);
      if (a === "list-down") return go(i + 1), stop();
      if (a === "list-up") return go(i - 1), stop();
      if (a === "palette-next-match" && matchIds.length) return setActive(matchIds[(matchIndex + 1) % matchIds.length]), stop();
      if (a === "palette-prev-match" && matchIds.length) return setActive(matchIds[(matchIndex - 1 + matchIds.length) % matchIds.length]), stop();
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
        const self = placing && !canPlace(work, placing.id, w.id);
        const z = drop?.id === w.id ? drop.zone : null;
        return (
          <div
            key={w.id}
            data-tree-id={w.id}
            role="treeitem"
            aria-selected={isActive}
            aria-expanded={hasKids ? isOpen(w.id) : undefined}
            className={cn(
              "group relative flex min-h-7 items-center gap-1 rounded-md pr-1 text-sm",
              isActive && "bg-muted/60",
              isMatch && "font-medium",
              isMatch && !isActive && "bg-sky-400/5",
              self && "opacity-40",
              z === "inside" && "ring-1 ring-sky-400",
            )}
            style={{ paddingLeft: depth * 16 + 2 }}
            onClick={() => setActive(w.id)}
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
              const p = placeFor(work, w.id, zoneAt(e, e.currentTarget));
              move(id, p.parent, p.before);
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
                setActive(w.id);
                if (!placing && isActive) onOpen?.(w.id);
              }}
              title={placing ? w.name : `${w.name} (click again to open)`}
            >
              {w.name || <span className="text-muted-foreground italic">unnamed</span>}
            </button>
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
