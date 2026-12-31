"use client";

import { listAction, listStep } from "@/logic/lister";
import { Bell, ChevronDown, ChevronRight, CircleHelp, Search } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { withTime } from "@/core/due-time";
import { formatShort } from "@/core/dates";
import { toClock } from "@/core/events";
import { fmtH } from "@/core/schedule";
import type { Work } from "@/core/schema";
import type { SeriesGroup, TaskRow } from "@/core/task-rows";
import type { SpanPlan } from "@/core/date-span";
import { cn } from "@/lib/utils";
import { Keycap } from "./key-hints";
import { useSearchMode, useSelection } from "./use-stores";
import { GenTag, ProjectChip } from "./task-name";
import { actionOf, extendFromText } from "@/logic/keymap";
import { repeatText, splitGenName } from "@/logic/labels";
import { listItems, nextText, occurrenceDay, removedDates, searchChips } from "@/logic/task-list";
import { litRows, type Lits, litTasks, litText } from "@/logic/lit";
import { Lit, LitSearch, useLits } from "./lit";
import { KeyBinds } from "./key-binds";
import { extendSelection, moveCursor, selectedTasks, selectRange, selectTask, toggleSelected } from "@/logic/selection";

/**
 * The one list of tasks used everywhere a task is looked up: the task
 * browser, "before / after a task" in Add a task. A search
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
  placeholder = "Search: words, #project, overdue, next week…",
  autoFocus,
  className,
  today,
  onKey,
  hideRows,
  series = true,
  removed = [],
  onRestore,
  groupBy,
  readBack = true,
  extras = [],
  text = query,
  multi = false,
  plan,
}: {
  rows: TaskRow[];
  query: string;
  /** what is searched of it, without a prefix ("/essay"): its matches light up */
  text?: string;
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
  /** sees keys first (e.g. Add a task's suggestions, add mode), with the highlighted row; return true when used */
  onKey?: (e: React.KeyboardEvent<HTMLInputElement>, active?: Visible) => boolean;
  /** only the search box and `top` (add mode) */
  hideRows?: boolean;
  /** fold each series of generated tasks into one item with its dates inside (default on); a function: only these, the others first */
  series?: boolean | ((r: TaskRow) => boolean);
  /** dates of series removed one by one (dismissed ids), to bring back */
  removed?: string[];
  onRestore?: (ids: string[]) => void;
  /** the heading rows go under (default their project); rows come in that order already */
  groupBy?: (r: TaskRow) => string;
  /** show how the search was read (off when the box holds a new task, not a search) */
  readBack?: boolean;
  /** other rows before the tasks (the palette's commands, projects, events, actions): picked with the same keys */
  extras?: ListExtra[];
  /** several tasks selected (the palette): Alt+Shift+arrows a range, Ctrl+arrows and Ctrl+Shift+Space one more, Shift+click, Ctrl+click */
  multi?: boolean;
  /** what "after Exam" in the search is read from */
  plan?: SpanPlan;
}) {
  const [active, setActive] = useState(0);
  // a command row's key being added or changed (key-binds.tsx)
  const [binding, setBinding] = useState<{ row: string; edit: "add" | string } | null>(null);
  const selection = useSelection();
  const marked = multi && selection.ids.length > 1 ? new Set(selection.ids) : null;
  // the row the keys moved to stays in view (the list scrolls with it); a row the mouse is on already is
  const listRef = useRef<HTMLUListElement>(null);
  const byKey = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const [mode, setMode] = useSearchMode();
  const [help, setHelp] = useState(false);
  // how the search was read: filters as chips, so "#RC overdue" shows what it does
  const lits = useLits(() => litTasks(text, today, mode, plan), [text, today, mode, plan]);
  const rowLits = useLits(() => litRows(text), [text]);
  const chips = query.trim() && readBack ? searchChips(query, today, mode, plan) : null;
  // series of generated tasks (repeats, tasks events make) are one item each; open ones show their dates
  const [openSeries, setOpenSeries] = useState<Set<string>>(new Set());
  const items = listItems(rows, series);
  // what the keys move through: tasks, series headers, and the dates of open series
  const visible: Visible[] = [
    ...extras.map((extra): Visible => ({ kind: "extra", extra })),
    ...items.flatMap((it): Visible[] =>
    it.kind === "task" ? [{ kind: "task", row: it.row }] : [{ kind: "series", group: it.group }, ...(openSeries.has(it.group.key) ? it.group.rows.map((row) => ({ kind: "task" as const, row, inSeries: true })) : [])],
    ),
  ];
  // several tasks (multi): the task ids in the order shown, and the task on a visible row
  const taskIds = () => visible.flatMap((v) => (v.kind === "task" ? [v.row.w.id] : []));
  const taskAt = (i: number) => {
    const v = visible[i];
    return v?.kind === "task" ? v.row.w.id : null;
  };
  /** Shift+click a range, Ctrl+click one more (true when the click was one of those) */
  const clickPick = (e: React.MouseEvent, i: number) => {
    const id = taskAt(i);
    if (!multi || !id || !(e.shiftKey || e.ctrlKey || e.metaKey)) return false;
    e.preventDefault();
    const from = taskAt(active);
    if (selectedTasks().length <= 1) selectTask(from && from !== id ? from : null);
    if (e.shiftKey) selectRange(taskIds(), id);
    else toggleSelected(id);
    setActive(i);
    return true;
  };
  const toggleSeries = (k: string) => setOpenSeries((o) => (o.has(k) ? new Set([...o].filter((x) => x !== k)) : new Set(o).add(k)));
  const pick = (i: number) => {
    const v = visible[i];
    if (!v) return;
    if (v.kind === "extra") return v.extra.onPick();
    if (v.kind === "series") return toggleSeries(v.group.key);
    if (!disabled?.(v.row)) onPick(v.row);
  };
  const groupOf = (v: Visible) =>
    v.kind === "extra" ? v.extra.group : groupBy ? groupBy(v.kind === "series" ? v.group.rows[0] : v.row) : ((v.kind === "series" ? v.group.project?.name : v.row.project?.name) ?? "No project");
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            onQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            const here = visible[Math.min(active, visible.length - 1)];
            if (here?.kind === "extra" && here.extra.keyId && actionOf(e.nativeEvent, "palette") === "palette-bind") {
              e.preventDefault();
              setBinding({ row: here.extra.key, edit: "add" });
              return;
            }
            if (onKey?.(e, here)) return;
            // keys from the keymap (keymap.ts: arrows and Enter unless changed, e.g. Ctrl+N / Ctrl+P)
            const key = listAction(e);
            const step = listStep(key, active, visible.length);
            if (step !== null) {
              e.preventDefault();
              byKey.current = true;
              const next = step;
              setActive(next);
              // plain arrows: one task again
              const id = taskAt(next);
              if (marked && id) selectTask(id);
            } else if (multi && (key === "list-extend-down" || key === "list-extend-up") && extendFromText(e.nativeEvent) && taskAt(active)) {
              // from the box only Alt+Shift+↑↓: plain Shift+↑↓ select its text
              e.preventDefault();
              byKey.current = true;
              const ids = taskIds();
              const from = taskAt(active)!;
              const dir = key === "list-extend-down" ? 1 : -1;
              extendSelection(ids, from, dir);
              const to = ids[ids.indexOf(from) + dir];
              if (to) setActive(visible.findIndex((v) => v.kind === "task" && v.row.w.id === to));
            } else if (multi && (key === "list-cursor-down" || key === "list-cursor-up")) {
              // the cursor moves, the selection stays (it starts from the row the cursor leaves)
              e.preventDefault();
              byKey.current = true;
              const from = taskAt(active);
              if (from && selectedTasks().length <= 1 && !selectedTasks().includes(from)) selectTask(from);
              const next = Math.max(0, Math.min(visible.length - 1, active + (key === "list-cursor-down" ? 1 : -1)));
              setActive(next);
              const id = taskAt(next);
              if (id) moveCursor(id);
            } else if (multi && key === "list-toggle-one" && taskAt(active)) {
              e.preventDefault();
              toggleSelected(taskAt(active)!);
            } else if ((key === "list-expand" || key === "list-collapse") && visible[active]?.kind === "series") {
              const k = (visible[active] as Extract<Visible, { kind: "series" }>).group.key;
              if (openSeries.has(k) !== (key === "list-expand")) {
                e.preventDefault();
                toggleSeries(k);
              }
            } else if (key === "list-open" && visible.length > 0) {
              e.preventDefault();
              pick(active);
            }
          }}
          placeholder={placeholder}
          aria-label="Search tasks"
          className="h-9 pr-24 pl-8"
        />
        <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setMode(mode === "words" ? "exact" : "words")}
            aria-pressed={mode === "exact"}
            title={mode === "words" ? "Matching words: in any order, close spellings count. Click for the exact text." : "Matching the exact text, in order. Click to match words in any order."}
            className={cn("rounded border px-1.5 py-0.5 text-[11px]", mode === "exact" ? "border-amber-400/60 text-amber-200" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {mode === "words" ? "Words" : "Exact"}
          </button>
          <button type="button" onClick={() => setHelp((h) => !h)} aria-expanded={help} aria-label="How to search" title="How to search" className="rounded p-0.5 text-muted-foreground hover:text-foreground">
            <CircleHelp className="size-4" />
          </button>
        </span>
      </div>
      {chips && (
        <div className="-mt-1 flex flex-wrap items-center gap-1 text-[11px]" aria-label="How the search was read">
          {chips.map((c, i) => (
            <span key={i} className={cn("rounded px-1.5 py-px", c.text ? "text-muted-foreground" : "bg-sky-500/10 text-sky-300", c.neg && "line-through decoration-red-400/70")}>
              {c.neg && !c.text ? "not " : ""}
              {c.label}
            </span>
          ))}
        </div>
      )}
      {help && <SearchHelp />}
      {top}
      {!hideRows && (
      <LitSearch by={lits}>
      <ul ref={listRef} className={cn("-mx-1 flex flex-col gap-1 overflow-y-auto px-1", className ?? "max-h-[55vh]")} role="listbox" aria-label="Task list">
        {visible.map((v, i) => {
          const group = groupOf(v);
          const inSeries = v.kind === "task" && !!v.inSeries;
          const header =
            !inSeries && (i === 0 || group !== groupOf(visible[i - 1])) ? (
              <li key={`g-${group}-${i}`} className="mt-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase first:mt-0" aria-hidden>
                <Lit text={group} project />
              </li>
            ) : null;
          if (v.kind === "extra") {
            const x = v.extra;
            return [
              header,
              <li
                key={`x-${x.key}`}
                role="option"
                aria-selected={false}
                data-active={i === active}
                onMouseEnter={() => ((byKey.current = false), setActive(i))}
                className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-1.5 text-sm", i === active ? "border-foreground/40 bg-muted/40" : "border-border/60")}
              >
                {x.color && <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: x.color }} />}
                <button type="button" onClick={() => pick(i)} className={cn("min-w-[min(100%,14rem)] flex-1 text-left break-words hover:underline", x.danger && "text-red-300")}>
                  {typeof x.label === "string" ? <Lit text={x.label} by={x.lit ?? rowLits} /> : x.label}
                </button>
                {x.meta && <span className="min-w-0 text-[11px] break-words text-muted-foreground tabular-nums">{x.meta}</span>}
                {x.keyId ? (
                  <KeyBinds
                    id={x.keyId}
                    editing={binding?.row === x.key ? binding.edit : null}
                    onEditing={(ed) => {
                      setBinding(ed === null ? null : { row: x.key, edit: ed });
                      // back to the search box when done (now, before the recording mark goes, or the dialog takes focus)
                      if (ed === null) inputRef.current?.focus();
                    }}
                  />
                ) : (
                  x.shortcut && <Keycap combo={x.shortcut} className="text-muted-foreground" />
                )}
              </li>,
            ];
          }
          if (v.kind === "series") {
            const g = v.group;
            const open = openSeries.has(g.key);
            const gone = onRestore ? removedDates(removed, g.key) : [];
            return [
              header,
              <li
                key={`s-${g.key}`}
                role="option"
                aria-selected={false}
                data-active={i === active}
                onMouseEnter={() => ((byKey.current = false), setActive(i))}
                className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-2 text-sm", i === active ? "border-foreground/40 bg-muted/40" : "border-border/60")}
              >
                <button type="button" onClick={() => toggleSeries(g.key)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-label={`${open ? "Hide" : "Show"} the dates of ${g.name}`}>
                  {open ? <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
                  <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: g.color }} />
                  <span className={cn("min-w-0 break-words", g.open === 0 && "text-muted-foreground line-through")}><Lit text={g.name} /></span>
                  <span className="shrink-0 rounded bg-sky-500/10 px-1 text-[11px] text-sky-300" title="Made again each time: one task per date">
                    ↻ {g.rows.length} dates
                  </span>
                </button>
                <span className="ml-auto flex flex-wrap justify-end gap-x-2 text-[11px] text-muted-foreground tabular-nums">
                  <span>{g.open === g.rows.length ? `${g.open} open` : `${g.open} of ${g.rows.length} open`}</span>
                  {g.left > 0 && <span>{fmtH(g.left)} left</span>}
                  {onRestore && gone.length > 0 && (
                    <button
                      type="button"
                      className="underline hover:text-foreground"
                      title="Bring back the dates removed one by one"
                      onClick={() => onRestore(gone)}
                    >
                      {gone.length} removed · bring back
                    </button>
                  )}
                  {g.next && <span title="The next block of any of them">next {nextText(g.next, today)}</span>}
                </span>
              </li>,
            ];
          }
          const r = v.row;
          const on = selected?.(r) ?? false;
          const off = disabled?.(r) ?? false;
          // an occurrence's date: a repeat's own day, or the class an event's task is for
          const date = inSeries ? occurrenceDay(r.w.id) : null;
          return [
            header,
            <li
              key={r.w.id}
              role="option"
              aria-selected={on || !!marked?.has(r.w.id)}
              aria-disabled={off}
              data-active={i === active}
                onMouseEnter={() => ((byKey.current = false), setActive(i))}
              className={cn(
                "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-2 text-sm",
                inSeries && "ml-6 py-1.5",
                on ? "border-amber-400/60 bg-amber-400/10" : i === active ? "border-foreground/40 bg-muted/40" : "border-border/60",
                marked?.has(r.w.id) && "bg-muted/60 ring-1 ring-primary/50",
                off && "opacity-40",
              )}
            >
              <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: r.w.color }} />
              <button type="button" disabled={off} onClick={(e) => clickPick(e, i) || pick(i)} className={cn("min-w-40 flex-1 basis-40 text-left break-words hover:underline disabled:no-underline", r.done && "text-muted-foreground line-through")}>
                {date ?? (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {/* grouped by something else than the project: say the project */}
                    {/* in a group: the whole way there (SO › Section 5 › Problems), also under the project's heading */}
                    {r.path && r.path.length > 1 ? <ProjectChip path={r.path} /> : groupBy && r.project && r.project.id !== r.w.id && groupBy(r) !== r.project.name && <ProjectChip name={r.project.name} />}
                    <NameWithTag name={r.w.name} />
                  </span>
                )}
              </button>
              <RowMeta r={r} today={today} />
              {actions && <span className="flex basis-full justify-end gap-0.5 @xl:basis-auto">{actions(r)}</span>}
            </li>,
          ];
        })}
        {visible.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No tasks{query ? ` match "${query}"` : " here"}.</li>}
      </ul>
      </LitSearch>
      )}
    </div>
  );
}

/** The query language, in short (core/task-query.ts). */
function SearchHelp() {
  const rows: [string, string][] = [
    ["essay plan", "words in any order, close spellings count (Words); the text as typed (Exact)"],
    ['"plan the"', "this exact text"],
    ["#RC", "in project or group RC (several: any of them)"],
    ["overdue", "past its deadline and not done (backlog left out)"],
    ["next week", "due or planned then; also today, fri, dec 9, this week, this month, next 7 days, next friday, in 3 days"],
    ["due fri", "only the due date (planned fri: only the plan; by fri: due on or before)"],
    ["done", "by state: open, done, inbox, backlog, dropped"],
    ["short", "also pick, essential, repeat, reminder, no due"],
    ["<1h", "hours still needed (>=2h…)"],
    ["-done", "leave out what matches: -word, -#RC"],
    ["january", "also in 2028, week 2 of january, jan 5-20, after Exam, before the trip, the day before Exam, once I return"],
    ["first exam", "events and markers: a category, with first, last, next, second… and any of the dates"],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-md border border-border/60 bg-muted/20 p-2 text-[11px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-mono text-foreground">{k}</dt>
          <dd className="text-muted-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A row that isn't a task (a command, a project, an event, an action), above the tasks. */
export interface ListExtra {
  key: string;
  /** the heading it goes under */
  group: string;
  label: ReactNode;
  meta?: ReactNode;
  shortcut?: string;
  color?: string;
  danger?: boolean;
  onPick: () => void;
  /** a project row: the work it is (Tab lists its actions) */
  workId?: string;
  /** an event row: the event (Tab lists its actions) */
  eventId?: string;
  /** an event row for one occurrence: its date, which the actions act on */
  eventDate?: string;
  /** a marker or reminder row: "mk:<id>" / "rm:<id>" (Tab lists its project actions) */
  itemId?: string;
  /** Tab fills in what it names, to go on typing (a name for a deadline: "the day before Calculus exam") */
  complete?: () => void;
  /** a command row: its keymap id; its keys show with + to add one (key-binds.tsx) */
  keyId?: string;
  /** the letters its search matched, when it isn't the box's text in the label's words (events by a date or a kind) */
  lit?: Lits;
}

export type Visible = { kind: "task"; row: TaskRow; inSeries?: boolean } | { kind: "series"; group: SeriesGroup } | { kind: "extra"; extra: ListExtra };

function RowMeta({ r, today }: { r: TaskRow; today: string }) {
  return (
    <span className="ml-auto flex flex-wrap justify-end gap-x-2 text-[11px] text-muted-foreground tabular-nums">
      {r.w.reminder && (
        <span className="flex items-center gap-0.5 text-violet-300/90" title="A reminder: ticked in Today, never planned">
          <Bell className="size-3" />
          {r.w.repeat ? repeatText(r.w.repeat) : "reminder"}
          {r.w.reminder.minutes ? ` · ${r.w.reminder.minutes}m` : ""}
        </span>
      )}
      {r.status !== "next" && !r.done && <span className="text-amber-200/80">{r.status}</span>}
      {r.left !== null && !r.done && <span>{r.left > 0 ? `${fmtH(r.left)} left` : "estimate used"}</span>}
      {r.deadline && <span className={cn(r.overdue && "text-amber-300")}>due {withTime(formatShort(r.deadline), r.deadlineTime)}</span>}
      {r.today > 0 && <span className="text-emerald-300/80">{fmtH(r.today)} today</span>}
      {!r.done && r.toPick && <span className="text-sky-300">time to pick</span>}
      {!r.done && r.next && (r.next.date !== today || r.today === 0) && (
        <span title="Its next block in the plan">
          next {nextText(r.next, today)}
        </span>
      )}
      {!r.done && r.next && r.next.date === today && r.today > 0 && r.next.start !== null && <span>at {toClock(r.next.start)}</span>}
      {r.shortfall >= 0.25 && <span className="text-red-300">{fmtH(r.shortfall)} short</span>}
      {!r.done && r.summed && (
        <span className="text-muted-foreground/80 italic" title={`Planned by week this far out, together: ${r.summed.name}, ~${fmtH(r.summed.hours)}. It gets its own days once it's within the next weeks.`}>
          by week, with {r.summed.n - 1} more
        </span>
      )}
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
              <span className="flex-1 break-words"><Lit text={p.name} by={litText(q)} /></span>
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

/** A name with its ↻ date as a chip, like everywhere else (task-name.tsx). */
function NameWithTag({ name }: { name: string }) {
  const g = splitGenName(name);
  if (!g) return <Lit text={name} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Lit text={g.base} />
      <GenTag tag={g.tag} />
    </span>
  );
}
