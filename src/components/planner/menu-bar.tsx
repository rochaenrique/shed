"use client";

import { listAction, listStep, typeAhead } from "@/logic/lister";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EXAMPLES } from "@/core/examples";
import { VIEWS } from "@/logic/dock";
import { availableCommands, type Command, commandTarget, runCommand } from "@/logic/commands";
import { Keycap } from "./key-hints";
import { useKeymap } from "./use-stores";
import { LAYOUT_KEYS } from "./layout-tabs";
import { chooseLayout } from "@/logic/layouts";
import { useLayouts } from "./use-layouts";
import { cn } from "@/lib/utils";

/**
 * The menu bar (13 Dec 2026, as raddbg's and Delta's: in the window's own title bar). Every item is a command
 * of the palette (commands.ts), under the same name with the same keys (keymap.ts), so the menus, the palette
 * and the keys are one list seen three ways. Hover moves between open menus; arrows, Enter and Esc work.
 */
type Item = string | "-" | { label: string; run: () => void; keys?: string; checked?: boolean; disabled?: boolean };
type MenuDef = { name: string; tour?: string; items: (state: MenuState) => Item[] };
type MenuState = { target: string | null; canUndo: boolean; canRedo: boolean; layouts: { id: string; name: string }[]; current: string; edited: boolean; missing: boolean };

const MENUS: MenuDef[] = [
  {
    name: "File",
    tour: "file",
    items: () => [
      "import",
      "export",
      "-",
      "plan-text",
      "ics",
      "notion",
      "-",
      ...EXAMPLES.map((x) => `example-${x.id}`),
      "-",
      "plan-clear",
      "-",
      "sync",
      "settings",
      "-",
      "window-hide",
      "quit",
    ],
  },
  { name: "Edit", tour: "history", items: () => ["undo-plan", "redo-plan", "-", "add", "project-new", "tasks-text", "replan", "-", "branches"] },
  {
    name: "View",
    items: () => [
      ...VIEWS.filter((v) => v.id !== "branches" && v.id !== "keys").map((v) => `open-${v.id}`),
      "-",
      "area-next",
      "area-prev",
      "area-topbar",
      "panel-split-right",
      "panel-split-down",
      "panel-close-others",
      "-",
      "tab-new",
      "tab-close",
      "tab-next",
      "tab-prev",
      "tab-move-next",
      "tab-move-prev",
    ],
  },
  {
    name: "Layout",
    items: (s) => [
      ...s.layouts.map((l, i): Item => ({ label: l.name, run: () => chooseLayout(l.id), keys: LAYOUT_KEYS[i], checked: l.id === s.current })),
      "-",
      "layout-next",
      "layout-prev",
      "-",
      "layout-save",
      "layout-reset",
      "-",
      "layout-new",
      "layout-duplicate",
      "layout-rename",
      "layout-remove",
      ...(s.missing ? ["-", "layout-defaults"] : []),
    ],
  },
  {
    name: "Task",
    items: (s) => [
      // what these act on: the selection (or name another task in the palette: "project of thesis")
      { label: s.target ? `On: ${s.target}` : "Select a task first", run: () => {}, disabled: true },
      "-",
      "task-open",
      "task-details",
      "task-rename",
      "task-done",
      "task-done-today",
      "task-essential",
      "-",
      "task-set-deadline",
      "task-deadline-week",
      "task-set-start",
      "task-set-length",
      "task-set-priority",
      "task-set-when",
      "task-set-minSession",
      "task-set-maxPerDay",
      "task-repeat-stop",
      "-",
      "task-status-next",
      "task-status-inbox",
      "task-status-backlog",
      "task-status-dropped",
      "-",
      "task-move-up",
      "task-move-down",
      "task-nest",
      "task-unnest",
      "task-group",
      "task-add-below",
      "task-add-part",
      "task-move-to",
      "task-find",
      "task-project",
      "-",
      "task-delete",
      "-",
      "block-done",
      "block-partial",
      "block-skip",
      "block-longer",
      "block-shorter",
      "block-fix",
      "-",
      "pomodoro-start",
      "pomodoro-now",
      "pomodoro-pause",
      "pomodoro-skip",
      "pomodoro-stop",
      "-",
      "marks-task",
      "marks-series",
      "marks-project",
      "marks-next",
      "marks-prev",
    ],
  },
  {
    name: "Help",
    items: () => [{ label: "Find tasks and commands", run: () => runCommand("search"), keys: "palette-open" }, "keys", "tutorial"],
  },
];

/** Menu wording: the palette's title, shorter where the menu's name says it ("Task → Rename" for "Rename the task"). */
const SHORT: Record<string, string> = {
  "undo-plan": "Undo",
  "redo-plan": "Redo",
  "tab-new": "New tab",
  "tab-close": "Close tab",
  "tab-next": "Next tab",
  "tab-prev": "Previous tab",
  "tab-move-next": "Move tab to next panel",
  "tab-move-prev": "Move tab to previous panel",
  "panel-split-right": "Split right",
  "panel-split-down": "Split down",
  "panel-close-others": "Close other panels",
  "layout-save": "Save",
  "layout-reset": "Restore",
  "layout-new": "New",
  "layout-duplicate": "Duplicate",
  "layout-rename": "Rename…",
  "layout-remove": "Remove",
  "task-open": "Open",
  "task-details": "Open with details",
  "task-rename": "Rename",
  "task-done": "Finish (or reopen)",
  "task-done-today": "Reminder: done for today",
  "task-essential": "Essential",
  "task-deadline-week": "Deadline in a week",
  "task-set-deadline": "Deadline…",
  "task-set-start": "Start…",
  "task-set-length": "Length…",
  "task-set-priority": "Priority…",
  "task-set-when": "Time of day…",
  "task-set-minSession": "Min session…",
  "task-set-maxPerDay": "Max per day…",
  "task-status-next": "Status: planned",
  "task-status-inbox": "Status: inbox",
  "task-status-backlog": "Status: backlog",
  "task-status-dropped": "Status: dropped",
  "task-move-up": "Move up",
  "task-move-down": "Move down",
  "task-nest": "Nest under the one above",
  "task-unnest": "Un-nest",
  "task-group": "Group in a new group",
  "task-add-below": "Add a task below",
  "task-add-part": "Add a part",
  "task-move-to": "Move to…",
  "task-find": "Show in Projects",
  "task-project": "Open its project",
  "task-delete": "Delete",
  "plan-text": "Plan as text",
  import: "Import…",
  export: "Export…",
  ics: "Send to calendar (.ics)…",
  notion: "Import from Notion…",
  sync: "Sync…",
  "settings": "Settings…",
};

type Row = { label: string; run: () => void; keys?: string; checked?: boolean; disabled?: boolean } | "-";

function rowsOf(def: MenuDef, s: MenuState, cmds: Map<string, Command>): Row[] {
  const rows: Row[] = [];
  for (const it of def.items(s)) {
    if (it === "-") {
      if (rows.length && rows[rows.length - 1] !== "-") rows.push("-");
      continue;
    }
    if (typeof it !== "string") {
      rows.push(it);
      continue;
    }
    const c = cmds.get(it);
    if (!c) continue; // not here (the desktop app's own, in a browser)
    const label = SHORT[it] ?? (it.startsWith("open-") ? c.title.replace(/^Open /, "") : it.startsWith("example-") ? c.title.replace(/^Load example: /, "Example: ") : c.title);
    const disabled = (it === "undo-plan" && !s.canUndo) || (it === "redo-plan" && !s.canRedo) || ((it === "layout-save" || it === "layout-reset") && !s.edited) || (it === "layout-remove" && s.layouts.length < 2);
    rows.push({ label, run: () => runCommand(it), keys: `cmd:${it}`, disabled });
  }
  while (rows.at(-1) === "-") rows.pop();
  return rows;
}

export function MenuBar({ canUndo, canRedo }: { canUndo: boolean; canRedo: boolean }) {
  const km = useKeymap();
  const { id: current, list, edited, missing } = useLayouts();
  const [open, setOpen] = useState<number | null>(null);
  const [hi, setHi] = useState(0);
  // where the open menu drops from: its name's left edge in the bar
  const [left, setLeft] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const cmds = new Map(availableCommands().map((c) => [c.id, c]));
  const state: MenuState = { target: open !== null ? (commandTarget()?.name ?? null) : null, canUndo, canRedo, layouts: list, current, edited, missing };
  const rows = open === null ? [] : rowsOf(MENUS[open], state, cmds);
  // the keys of an item: a command's own ("cmd:…"), or an action's ("palette-open"); undo and redo are the app's
  const keysOf = (k?: string) => (!k ? [] : km.keys(k === "cmd:undo-plan" ? "undo" : k === "cmd:redo-plan" ? "redo" : k).slice(0, 2));

  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => !bar.current?.contains(e.target as Node) && setOpen(null);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);

  const openAt = (i: number) => {
    setLeft(bar.current?.querySelector<HTMLElement>(`[data-menu="${i}"]`)?.offsetLeft ?? 0);
    setOpen(i);
    setHi(-1);
  };
  const runRow = (r: Row) => {
    if (r === "-" || r.disabled) return;
    setOpen(null);
    // after the menu is gone, so what it opens (a dialog, a box) gets the focus
    requestAnimationFrame(r.run);
  };
  const can = rows.flatMap((r, j) => (r !== "-" && !r.disabled ? [j] : []));
  /** The list keys, as in every list (lister.ts), over the items that can be picked; a letter goes to the next item starting with it. */
  const moveIn = (e: React.KeyboardEvent): boolean => {
    const a = listAction(e);
    const i = can.indexOf(hi);
    const to = a === "list-up" && i < 0 ? can.length - 1 : (listStep(a, i, can.length) ?? typeAhead(e, can.map((j) => (rows[j] as Exclude<Row, "-">).label), i));
    if (to === null || to === undefined) return false;
    setHi(can[to]);
    return true;
  };

  return (
    <div
      ref={bar}
      role="menubar"
      aria-label="Menus"
      className="relative flex items-center"
      onKeyDown={(e) => {
        if (open === null) return;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(null);
        } else if (moveIn(e)) {
          e.preventDefault();
        } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const to = (open + (e.key === "ArrowRight" ? 1 : -1) + MENUS.length) % MENUS.length;
          openAt(to);
          bar.current?.querySelector<HTMLElement>(`[data-menu="${to}"]`)?.focus();
        } else if (e.key === "Enter" && hi >= 0) {
          e.preventDefault();
          runRow(rows[hi]);
        }
      }}
    >
      {MENUS.map((m, i) => (
        <button
          key={m.name}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open === i}
          data-menu={i}
          data-tour={m.tour}
          onClick={() => (open === i ? setOpen(null) : openAt(i))}
          onPointerEnter={() => open !== null && open !== i && openAt(i)}
          className={cn("h-5 rounded-sm px-2 text-xs", open === i ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")}
        >
          {m.name}
        </button>
      ))}
      {open !== null && (
        <div
          role="menu"
          aria-label={MENUS[open].name}
          className="absolute top-full z-50 mt-1 flex max-h-[calc(100dvh-3rem)] w-max min-w-56 flex-col overflow-y-auto rounded-sm border border-sky-500/50 bg-popover p-1 text-xs"
          style={{ left }}
        >
          {rows.map((r, i) =>
            r === "-" ? (
              <div key={`s${i}`} role="separator" className="my-1 border-t border-border/70" />
            ) : (
              <button
                key={`${r.label}${i}`}
                type="button"
                role={r.checked !== undefined ? "menuitemradio" : "menuitem"}
                aria-checked={r.checked}
                disabled={r.disabled}
                onPointerMove={() => hi !== i && setHi(i)}
                onClick={() => runRow(r)}
                className={cn("flex h-6 shrink-0 items-center gap-2 rounded-sm px-2 text-left disabled:opacity-40", i === hi && !r.disabled && "bg-muted text-foreground")}
              >
                <span className="flex w-3 shrink-0 justify-center">{r.checked && <Check className="size-3 text-sky-400" />}</span>
                <span className="flex-1 whitespace-nowrap">{r.label}</span>
                <span className="flex shrink-0 gap-1">
                  {keysOf(r.keys).map((k) => (
                    <Keycap key={k} combo={k} />
                  ))}
                </span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
