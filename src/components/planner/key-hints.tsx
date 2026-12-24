"use client";

import { cn } from "@/lib/utils";
import { isPin, type ViewId } from "@/logic/dock";
import { useKeymap } from "./use-stores";

/**
 * Keycaps and key hints, as the references show them (docs/reference): raddbg's palette footer
 * ("Up / Down to navigate, Return to use…"), Blick's status bar listing what the keys do in the
 * panel you're in, File Pilot's shortcuts in its menu.
 */

const ARROWS: Record<string, string> = { Up: "↑", Down: "↓", Left: "←", Right: "→", Enter: "↵" };
/** "Alt+Shift+Up" → "Alt+Shift+↑"; a chord keeps its space. */
export const capText = (combo: string) => combo.replace(/[A-Za-z]+/g, (w) => ARROWS[w] ?? w);

export function Keycap({ combo, className }: { combo: string; className?: string }) {
  return (
    <kbd data-slot="kbd" className={cn("inline-flex h-4 items-center rounded-[2px] border border-border bg-muted/40 px-1 font-mono text-[10px] leading-none text-foreground/85", className)}>
      {capText(combo)}
    </kbd>
  );
}

/** A hint: one action's first key (or a pair, "↑ / ↓"), then what it does. */
export type Hint = { ids: string[]; label: string };

/** Hints as keycaps and words; those with no key (unbound by the user) are left out. */
export function KeyHints({ hints, className }: { hints: Hint[]; className?: string }) {
  const km = useKeymap();
  const shown = hints.flatMap((h) => {
    const keys = h.ids.map((id) => km.keys(id)[0]).filter(Boolean);
    return keys.length ? [{ keys, label: h.label }] : [];
  });
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5", className)}>
      {shown.map((h) => (
        <span key={h.label} className="flex items-center gap-1 whitespace-nowrap">
          {h.keys.map((k) => (
            <Keycap key={k} combo={k} />
          ))}
          <span>{h.label}</span>
        </span>
      ))}
    </span>
  );
}

const GRID: Hint[] = [
  { ids: ["grid-up", "grid-down"], label: "earlier / later" },
  { ids: ["grid-left", "grid-right"], label: "day" },
  { ids: ["grid-extend-down"], label: "range" },
  { ids: ["grid-move-down"], label: "move block" },
  { ids: ["grid-apply"], label: "apply" },
  { ids: ["grid-cancel"], label: "cancel" },
];

const LIST: Hint[] = [
  { ids: ["list-up", "list-down"], label: "move" },
  { ids: ["list-open"], label: "edit" },
  { ids: ["cmd:task-delete"], label: "delete" },
];

/** What the keys do in each view (the status bar shows the focused panel's). */
const VIEW_HINTS: Partial<Record<ViewId, Hint[]>> = {
  today: [
    { ids: ["cmd:block-done"], label: "done" },
    { ids: ["cmd:block-partial"], label: "partly" },
    { ids: ["cmd:block-skip"], label: "skip" },
    { ids: ["cmd:block-fix"], label: "time" },
  ],
  tasks: [
    { ids: ["list-open"], label: "open" },
    { ids: ["outline-new"], label: "new below" },
    { ids: ["outline-indent", "outline-outdent"], label: "nest" },
    { ids: ["cmd:task-move-up", "cmd:task-move-down"], label: "move" },
    { ids: ["cmd:task-done"], label: "finish" },
    { ids: ["cmd:task-rename"], label: "rename" },
    { ids: ["cmd:task-delete"], label: "delete" },
  ],
  week: GRID,
  timeline: GRID,
  routine: GRID,
  calendar: GRID,
  events: LIST,
  markers: LIST,
  routines: LIST,
  text: [{ ids: ["list-up", "list-down"], label: "section" }],
  graph: [
    { ids: ["grid-up", "grid-down"], label: "item" },
    { ids: ["grid-apply"], label: "open" },
    { ids: ["graph-link"], label: "link" },
    { ids: ["graph-next-link"], label: "next link" },
  ],
  selection: [
    { ids: ["cmd:task-open"], label: "open task" },
    { ids: ["cmd:task-done"], label: "finish" },
  ],
};
/** Getting around: in every view, after its own. */
const AROUND: Hint[] = [
  { ids: ["cmd:area-next"], label: "panel" },
  { ids: ["cmd:tab-next"], label: "tab" },
  { ids: ["palette-open"], label: "commands" },
];

export function viewHints(v: ViewId | null | undefined): Hint[] {
  const own = v ? (VIEW_HINTS[isPin(v) ? "selection" : v] ?? []) : [];
  return [...own, ...AROUND];
}
