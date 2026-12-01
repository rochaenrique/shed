"use client";

import { Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { formatShort } from "@/core/dates";
import { fmtH } from "@/core/schedule";
import type { Work } from "@/core/schema";
import type { TaskRow } from "@/core/task-rows";
import { cn } from "@/lib/utils";

/**
 * The one list of tasks used everywhere a task is looked up: the task
 * browser, the Big 3 picker, "before / after a task" in Add a task. A search
 * box, rows grouped by project with what each still needs, ↑↓ and Enter.
 * Callers filter the rows and decide what a pick does; `actions` adds
 * buttons to each row, `top` puts something above the rows (e.g. Create).
 */
export function TaskList({
  rows,
  query,
  onQuery,
  onPick,
  selected,
  disabled,
  actions,
  top,
  placeholder = "Search tasks, projects, notes",
  autoFocus,
  className,
  today,
  onKey,
  hideRows,
}: {
  rows: TaskRow[];
  query: string;
  onQuery: (q: string) => void;
  onPick: (r: TaskRow) => void;
  selected?: (r: TaskRow) => boolean;
  disabled?: (r: TaskRow) => boolean;
  actions?: (r: TaskRow) => ReactNode;
  top?: ReactNode;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  today: string;
  /** sees keys first (e.g. Add a task's suggestions, add mode); return true when used */
  onKey?: (e: React.KeyboardEvent<HTMLInputElement>) => boolean;
  /** only the search box and `top` (add mode) */
  hideRows?: boolean;
}) {
  const [active, setActive] = useState(0);
  const pick = (i: number) => {
    const r = rows[i];
    if (r && !disabled?.(r)) onPick(r);
  };
  const groupOf = (r: TaskRow) => r.project?.name ?? "No project";
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            onQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (onKey?.(e)) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(rows.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter" && rows.length > 0) {
              e.preventDefault();
              pick(active);
            }
          }}
          placeholder={placeholder}
          aria-label="Search tasks"
          className="h-9 pl-8"
        />
      </div>
      {top}
      {!hideRows && (
      <ul className={cn("-mx-1 flex flex-col gap-1 overflow-y-auto px-1", className ?? "max-h-[55vh]")} role="listbox" aria-label="Task list">
        {rows.map((r, i) => {
          const group = groupOf(r);
          const header =
            i === 0 || group !== groupOf(rows[i - 1]) ? (
              <li key={`g-${group}`} className="mt-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase first:mt-0" aria-hidden>
                {group}
              </li>
            ) : null;
          const on = selected?.(r) ?? false;
          const off = disabled?.(r) ?? false;
          return [
            header,
            <li
              key={r.w.id}
              role="option"
              aria-selected={on}
              aria-disabled={off}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-2 text-sm",
                on ? "border-amber-400/60 bg-amber-400/10" : i === active ? "border-foreground/40 bg-muted/40" : "border-border/60",
                off && "opacity-40",
              )}
            >
              <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: r.w.color }} />
              <button type="button" disabled={off} onClick={() => pick(i)} className={cn("min-w-0 flex-1 text-left break-words hover:underline disabled:no-underline", r.done && "text-muted-foreground line-through")}>
                {r.w.name}
              </button>
              <RowMeta r={r} today={today} />
              {actions && <span className="flex basis-full justify-end gap-0.5 sm:basis-auto">{actions(r)}</span>}
            </li>,
          ];
        })}
        {rows.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No tasks{query ? ` match "${query}"` : " here"}.</li>}
      </ul>
      )}
    </div>
  );
}

function RowMeta({ r, today }: { r: TaskRow; today: string }) {
  return (
    <span className="flex flex-wrap justify-end gap-x-2 text-[11px] text-muted-foreground tabular-nums">
      {r.status !== "next" && !r.done && <span className="text-amber-200/80">{r.status}</span>}
      {r.left !== null && !r.done && <span>{r.left > 0 ? `${fmtH(r.left)} left` : "estimate used"}</span>}
      {r.deadline && <span className={cn(!r.done && r.deadline < today && "text-red-300")}>due {formatShort(r.deadline)}</span>}
      {r.today > 0 && <span className="text-emerald-300/80">{fmtH(r.today)} today</span>}
      {r.shortfall >= 0.25 && <span className="text-red-300">{fmtH(r.shortfall)} short</span>}
    </span>
  );
}

/** The same list for projects: search, open tasks and hours left; "No project" and "New project…" when asked. */
export function ProjectList({
  projects,
  value,
  onPick,
  onNew,
  allowNone,
}: {
  projects: { p: Work; open: number; left: number }[];
  value: string | null;
  onPick: (id: string | null) => void;
  onNew?: (name: string) => void;
  allowNone?: boolean;
}) {
  const [q, setQ] = useState("");
  const k = q.trim().toLowerCase();
  const shown = projects.filter((x) => !k || x.p.name.toLowerCase().includes(k));
  const exact = projects.some((x) => x.p.name.toLowerCase() === k);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      <Input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (shown[0]) onPick(shown[0].p.id);
            else if (k && onNew) onNew(q.trim());
          }
        }}
        placeholder="Search projects"
        aria-label="Search projects"
        className="h-8"
      />
      <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" role="listbox" aria-label="Projects">
        {allowNone && (
          <li>
            <button type="button" onClick={() => onPick(null)} className={cn("w-full rounded-md border px-2.5 py-1.5 text-left text-sm", value === null ? "border-amber-400/60 bg-amber-400/10" : "border-border/60 hover:bg-muted/40")}>
              No project
            </button>
          </li>
        )}
        {shown.map(({ p, open, left }) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onPick(p.id)}
              className={cn("flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm", value === p.id ? "border-amber-400/60 bg-amber-400/10" : "border-border/60 hover:bg-muted/40")}
            >
              <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="flex-1 break-words">{p.name}</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {open} open{left > 0 ? ` · ${fmtH(left)} left` : ""}
              </span>
            </button>
          </li>
        ))}
        {onNew && k && !exact && (
          <li>
            <button type="button" onClick={() => onNew(q.trim())} className="w-full rounded-md border border-dashed border-border px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:text-foreground">
              + New project “{q.trim()}”
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
