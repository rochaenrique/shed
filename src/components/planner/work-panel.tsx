"use client";

import { ChevronDown, ChevronRight, Eye, EyeOff, GripVertical, FileText, FolderPlus, Link2, ListOrdered, Plus, Repeat } from "lucide-react";
import { runCommand } from "@/logic/commands";
import { useCallback, memo, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatShort, todayISO } from "@/core/dates";
import { fmtH, type Schedule, type ScheduleBucket } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { EventTasks } from "./event-tasks";
import { setShowDone } from "@/logic/tree";
import { usePersistedCollapsed, useShowDone } from "./use-tree-state";
import { cn } from "@/lib/utils";
import { GeneratedNamesField, SectionTitle } from "./fields";
import { uid } from "@/logic/ids";
import type { PlannedBlock } from "@/core/task-rows";
import { nextBlockLabel, shortBlockLabel, shortDay } from "@/logic/labels";
import { ProjectLinksLines } from "./project-links";
import type { Exam, ProjectLinks } from "@/core/project-link";
import { useKeymap, useSelection, useSwitch } from "./use-stores";
import { progressInTasks } from "@/logic/switches";
import { rowMarksOf, type RowMarks } from "@/logic/steps";
import { RowMarksSwitch, RowRing, RowSays, tint } from "./steps";
import { useDraftText } from "./use-draft-text";
import type { LogEntry } from "@/core/log";
import type { Mutator } from "@/logic/session";
import { TextSource } from "./text-source";
import { actionOf, extendFromText, isKey } from "@/logic/keymap";
import { DRAG_TYPE, zoneAt } from "./work-tree";
import { listAction, listStep } from "@/logic/lister";
import { useFindBox, useFindMoves } from "./view-find";
import { MoreMark } from "./task-name";
import { markJustMade, takeJustMade } from "@/logic/just-made";
import { extendSelection, moveCursor, selectedTask, selectedTasks, selectRange, selectTask, toggleSelected } from "@/logic/selection";
import { foldThese, selectShown } from "@/logic/fold";
import { addTaskNear, dropTasks, dropUnnamed, findInOutline, firstLoose, type GeneratedInfo, generatedPerProject, groupIdsOf, inFolded, linkedToProjects, nextBlocksOf, outlineOf, outlineRow, ownTimeText, readTasks, restoreRemoved, stepOf, tasksToText } from "@/logic/outline";
import { addProject, addTaskBelow, nestTasks, stepTasks, unnestTasks } from "@/logic/task-edits";
import { timeToPick } from "@/logic/task-facts";
import type { DropZone } from "@/logic/task-tree";
import { useToday } from "./use-now";
import { Lit, LitSearch } from "./lit";

type Update = (m: Mutator, key?: string) => void;

/**
 * The work outline (DESIGN §3.6): exams, projects and tasks, nested by
 * indentation. Rows are compact; a click on a row opens its task panel.
 * Which groups are folded, and whether done items show, are remembered for the plan on this device (use-tree-state.ts).
 * In a name field: Enter adds the next item, Tab / Shift+Tab nest and un-nest,
 * Alt+↑ / Alt+↓ reorder.
 */
/** Sent to a row's title to start renaming it in place. */
export const RENAME_EVENT = "shed:rename-row";

export function WorkPanel({
  inputs,
  update,
  results,
  log = [],
  onNewTask,
  selectedId = null,
  reveal = 0,
  onSelect = () => {},
  onOpenWeek,
  sched = null,
  onEdit,
  onShowDay,
  planId,
  textAsk,
  onTextAsked,
}: {
  inputs: PlanInput;
  update: Update;
  results: ScheduleBucket[] | undefined;
  /** the plan's log: splitting a task hands out its logged hours (TODO 28) */
  log?: LogEntry[];
  /** + Task opens the shared Add a task (in the task browser) when given */
  onNewTask?: () => void;
  /** highlighted row (also highlighted in the graph) */
  selectedId?: string | null;
  /** bumped when the selected row should be shown: parents expanded, scrolled to */
  reveal?: number;
  /** a row was picked; `keep`: it joined the selected set (selection.ts), which stays */
  onSelect?: (id: string, keep?: boolean) => void;
  /** the generated-tasks line opens the Weekly routine */
  onOpenWeek?: () => void;
  /** the plan, for where each task ended up */
  sched?: Schedule | null;
  /** open a task's editor */
  onEdit?: (id: string) => void;
  /** open a day in the calendar */
  onShowDay?: (date: string, workId: string) => void;
  /** the plan this outline shows: its folded groups and "show done" are remembered under it */
  planId?: string;
  /** the command "Tasks as text (or back)": bumped each time it runs */
  textAsk?: number;
  onTextAsked?: () => void;
}) {
  const km = useKeymap(); // the key hints under the outline
  const [asText, setAsText] = useState(false);
  const [seenTextAsk, setSeenTextAsk] = useState<number | undefined>(undefined);
  if (textAsk !== seenTextAsk) {
    setSeenTextAsk(textAsk);
    if (textAsk !== undefined) setAsText(!asText);
  }
  useEffect(() => {
    if (textAsk !== undefined) onTextAsked?.();
  }, [textAsk, onTextAsked]);
  const today = useToday();
  // tasks that recurring events make, per project: shown as one line, never one by one
  // (useMemo by hand, here and for the next ones: the compiler can't tell that reading a Map leaves it as it was, and would work them out again on every row the selection goes to)
  const generated = useMemo(() => generatedPerProject(inputs, today), [inputs, today]);
  // events, markers and reminders that belong to a project: listed under it, its exam first (project-link.ts)
  const linked = useMemo(() => linkedToProjects(inputs, today), [inputs, today]);
  const work = inputs.work;
  // where each task's next block is, as text (a new object each render would defeat the row's memo)
  const nextBlocks = useMemo(() => nextBlocksOf(sched, work, today), [sched, work, today]);
  // the tasks in order, with their hours, what is done, their names: what the rows are read from
  const outline = useMemo(() => outlineOf(work, results, sched, log), [work, results, sched, log]);
  const [collapsed, setCollapsed] = usePersistedCollapsed(planId);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Find in this view: the whole list stays, and the search goes from match to match (the matches are worked out below)
  const box = useFindBox("tasks");
  const showDone = useShowDone(planId);
  // reveal requests from the graph (adjusting state during render, not in an effect)
  const [seenReveal, setSeenReveal] = useState(reveal);
  // the row to scroll to, per reveal (state, not a ref written during render: that keeps the React
  // Compiler from compiling this component, and then every row re-renders on every edit)
  const [scrollTo, setScrollTo] = useState<{ id: string; n: number } | null>(null);
  if (reveal !== seenReveal) {
    setSeenReveal(reveal);
    if (selectedId) {
      const up = groupIdsOf(work, selectedId);
      setCollapsed((c) => new Set([...c].filter((id) => !up.has(id))));
      setAsText(false);
      // gone to from elsewhere: a search here is over
      box.clear();
      setScrollTo({ id: selectedId, n: reveal });
    }
  }
  useEffect(() => {
    if (scrollTo) document.querySelector(`[data-work-name="${scrollTo.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [scrollTo]);
  // the row to focus after the next render (new or moved item)
  const focusRef = useRef<string | null>(null);
  const setFocusId = (id: string) => void (focusRef.current = id);
  // the one row whose name is being typed (F2 or Rename, a new item)
  const [renaming, setRenaming] = useState<string | null>(null);
  const newItem = (id: string) => {
    setRenaming(id);
    setFocusId(id);
  };
  // the plan's tasks for handlers (a move's note): read there, so the handlers stay the same and rows keep their memo
  const workRef = useRef(work);
  useEffect(() => void (workRef.current = work));
  // several selected rows (Shift+arrows, Shift+click, Ctrl+click); a moved row says where it went for a moment
  const selection = useSelection();
  const multi = selection.ids.length > 1 ? new Set(selection.ids) : null;
  const [moved, setMoved] = useState<{ ids: string[]; to: string } | null>(null);
  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => setMoved(null), 4000);
    return () => clearTimeout(t);
  }, [moved]);
  // the Rename command (F2) reaches a row as an event on its title
  const setList = useCallback((el: HTMLDivElement | null) => {
    listRef.current = el;
    if (!el) return;
    const on = (e: Event) => {
      const id = (e.target as HTMLElement).dataset.workName;
      if (id) setRenaming(id);
    };
    el.addEventListener(RENAME_EVENT, on);
    return () => el.removeEventListener(RENAME_EVENT, on);
  }, []);

  useEffect(() => {
    const id = focusRef.current;
    if (!id) return;
    const el = document.querySelector<HTMLElement>(`[data-work-name="${id}"]`);
    if (!el) return;
    focusRef.current = null;
    if (document.activeElement !== el) {
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
  });
  /** The folded group a task is out of sight in. */
  const groupInSight = (id: string) => [...groupIdsOf(work, id)].findLast((x) => collapsed.has(x));
  // the row with the keys can go (done, with done items hidden; deleted; undone): the one that takes its place gets
  // them, not nothing. Only a row that had them when it went: focus that moved elsewhere is left alone
  const keysOn = useRef<{ id: string; rows: string[] } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const id = listRef.current?.contains(e.target as Node) ? (e.target as HTMLElement).dataset?.workName : undefined;
      keysOn.current = id ? { id, rows: [...listRef.current!.querySelectorAll<HTMLElement>("[data-work-name]")].map((el) => el.dataset.workName!) } : null;
    };
    document.addEventListener("focusin", on);
    return () => document.removeEventListener("focusin", on);
  }, []);
  useEffect(() => {
    const was = keysOn.current;
    if (!was) return;
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-work-name]") ?? [])];
    if (rows.some((el) => el.dataset.workName === was.id)) was.rows = rows.map((el) => el.dataset.workName!);
    else {
      keysOn.current = null;
      if (document.activeElement !== document.body) return;
      // folded away: the group it is in now
      const into = groupInSight(was.id);
      if (into) return void rows.find((el) => el.dataset.workName === into)?.focus();
      // the first one below it that is still there (its group may have gone too), else the nearest above
      const at = was.rows.indexOf(was.id);
      const near = [...was.rows.slice(at + 1), ...was.rows.slice(0, at).reverse()];
      const next = near.find((id) => rows.some((el) => el.dataset.workName === id));
      rows.find((el) => el.dataset.workName === next)?.focus();
    }
  });

  /** A new, empty project (a top-level group). */
  const newProject = () => {
    const id = uid();
    update((d) => addProject(d, id));
    newItem(id);
  };
  /** A new task: inside the selected project (or the selected task's project), else under No project. */
  const addTask = () => {
    const id = uid();
    update((d) => addTaskNear(d, id, selectedId));
    newItem(id);
  };

  /** New sibling right after `id` (Shift+Enter on a row). */
  const addAfter = (id: string) => {
    const nid = uid();
    update((d) => addTaskBelow(d, id, nid));
    markJustMade(nid);
    newItem(nid);
  };

  const reshape = (fn: (d: PlanInput) => void, id: string) => {
    update((d) => fn(d));
    setFocusId(id);
  };

  // done items are left out unless "show done" is on: a group goes only when all its parts are done
  const { doneRows } = outline;
  const hiddenDone = showDone ? new Set<string>() : doneRows;
  const matching = findInOutline(outline, box.query, hiddenDone);
  const found = new Set(matching);
  const nameEl = (id: string) => listRef.current?.querySelector<HTMLElement>(`[data-work-name="${CSS.escape(id)}"]`);
  // a folded group is open while the search is on something in it, and stays open when it ends there
  const unfold = (id: string) => {
    const up = groupIdsOf(work, id);
    setCollapsed((c) => ([...c].some((x) => up.has(x)) ? new Set([...c].filter((x) => !up.has(x))) : c));
  };
  const find = useFindMoves(box, listRef, { keys: matching, el: nameEl, leave: unfold });
  const openFor = find.current === null ? new Set<string>() : groupIdsOf(work, find.current, outline.byId);
  const folded = (id: string) => collapsed.has(id) && !openFor.has(id);
  const looseAt = firstLoose(outline, hiddenDone);
  // rows are memoised (WorkRow): their handlers take the row's id, so they stay the same across renders
  const toggleCollapsed = (id: string) => setCollapsed((c) => toggle(c, id));
  /** Left and Right with several rows selected: all their groups. */
  const foldSelected = (fold: boolean) => {
    const ids = selectedTasks();
    setCollapsed((c) => foldThese(workRef.current, c, ids, fold));
    if (fold) selectShown(workRef.current, ids);
  };
  // the tasks a move takes: the selected set when the row is in it, else the row
  const movingWith = (id: string) => {
    const set = selectedTasks();
    return set.length > 1 && set.includes(id) ? set : [id];
  };
  // a row dropped on another: above, inside (last) or below it (work-tree.tsx); the selected set goes with it
  const dropTask = (id: string, targetId: string, zone: DropZone) => {
    const ids = movingWith(id);
    if (ids.includes(targetId)) return;
    update((d) => dropTasks(d, ids, targetId, zone));
  };
  /** Alt+↑ / Alt+↓ on a row: it (or the selected set) one step, into the project above or below past the ends (a loose task: past the next loose one); the row says where it went. */
  const moveRows = (id: string, dir: -1 | 1) => {
    const ids = movingWith(id);
    const before = workRef.current;
    // done tasks that don't show aren't a step (read from the page, as the ranges' rows below)
    const shown = new Set(shownIds());
    const unseen = new Set(before.filter((x) => !shown.has(x.id)).map((x) => x.id));
    const step = stepOf(before, ids, dir, unseen);
    if (!step) return;
    update((d) => stepTasks(d, ids, dir, unseen));
    setFocusId(id);
    if (step.into) {
      // into another group: open it (and its parents), and say so on the row
      const { name, open } = step.into;
      setCollapsed((c) => ([...c].some((x) => open.has(x)) ? new Set([...c].filter((x) => !open.has(x))) : c));
      setMoved({ ids, to: name });
    }
  };
  // the rows as shown, top to bottom (for ranges): read from the page, so the handlers stay the same
  const shownIds = () => [...(listRef.current?.querySelectorAll<HTMLElement>("[data-work-name]") ?? [])].map((el) => el.dataset.workName!);
  /** Shift+click a range from where it started, Ctrl+click one more (or one less). */
  const pick = (id: string, how: "range" | "toggle") => {
    if (how === "range") selectRange(shownIds(), id);
    else toggleSelected(id);
    const cur = selectedTask();
    if (cur) onSelect(cur, true);
  };
  /** Shift+↑ / Shift+↓ in a row's name: the selection grows or shrinks by a row, and the cursor goes there. */
  const extend = (id: string, dir: -1 | 1) => {
    const rows = shownIds();
    extendSelection(rows, id, dir);
    const to = rows[rows.indexOf(id) + dir];
    if (!to) return;
    setFocusId(to);
    onSelect(to, true);
  };
  /** Ctrl+↑ / Ctrl+↓: the cursor goes a row up or down and the selection stays (it starts from the row it leaves) */
  const cursorTo = (id: string, dir: -1 | 1) => {
    const rows = shownIds();
    const to = rows[rows.indexOf(id) + dir];
    if (!to) return;
    if (selectedTasks().length <= 1 && !selectedTasks().includes(id)) selectTask(id);
    moveCursor(to);
    setFocusId(to);
  };
  const showFar = useSwitch(progressInTasks);
  const farOf = useMemo(() => (showFar ? rowMarksOf(inputs, null, log ?? []) : () => null), [showFar, inputs, log]);
  const restoreDismissed = (ids: string[]) => update((d) => restoreRemoved(d, ids));

  return (
    <LitSearch by={box.lits}>
    <div className="flex flex-col gap-3">
      {find.bar}
      <SectionTitle info={"Projects group tasks. Each task says how much time it needs and by when; the planner spreads that over your available hours. Click a task to see and change its settings."}
        action={
          // icons for what's switched, words for what's made: they fit a narrow panel
          <div className="flex shrink-0 gap-1">
            <Button
              size={!showDone && doneRows.size > 0 ? "xs" : "icon-xs"}
              variant={showDone ? "secondary" : "ghost"}
              aria-pressed={showDone}
              aria-label={`Done${!showDone && doneRows.size > 0 ? ` (${doneRows.size})` : ""}`}
              onClick={() => setShowDone(planId ?? "", !showDone)}
              title={showDone ? "Done tasks show (they stay crossed out): click to hide them" : `Done tasks are hidden${doneRows.size ? ` (${doneRows.size})` : ""}: click to show them`}
            >
              {showDone ? <Eye /> : <EyeOff />}
              {!showDone && doneRows.size > 0 && doneRows.size}
            </Button>
            <RowMarksSwitch of={progressInTasks} id="progress-tasks" />
            <Button size="icon-xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} aria-label="Text" onClick={() => setAsText((v) => !v)} title="View and edit work as text">
              <FileText />
            </Button>
            {selectedId && (
              <Button size="icon-xs" variant="ghost" aria-label="Group" onClick={() => runCommand("task-group")} title={`Put the selected task (or tasks: Shift+click, Ctrl+click) in a new group, then name it (${km.text("cmd:task-group")})`}>
                <FolderPlus />
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={newProject} title="A new project (a group for tasks)">
              <Plus /> Project
            </Button>
            <Button size="xs" variant="ghost" onClick={onNewTask ?? addTask} title="Add a task (the same form as in Today and the task browser)">
              <Plus /> Task
            </Button>
          </div>
        }
      >
        Projects
      </SectionTitle>
      {asText && !find.bar ? (
        <TextSource
          label="Work as text"
          rows={16}
          source={tasksToText(inputs, work)}
          parse={(t) => readTasks(inputs, t)}
          toText={(v) => tasksToText(inputs, v)}
          onValid={(list) => update((d) => void (d.work = list), "text-work")}
          hint={
            <>
              A name line, then indented <code>key: value</code> lines. Parts are name lines indented under their parent. <code>time:</code> is required unless the
              item has parts (then it is extra time on top of them): <code>40h</code>, a range <code>30m-2h, plan 1h</code>, <code>5h/week</code>, <code>20h/month</code>, <code>share 2</code>,{" "}
              <code>leftover Tue, Thu</code>, or <code>10 topics x 2h + 4 exams x 3h</code>. Optional: deadline, start (YYYY-MM-DD), finish early (2d), priority, essential (yes/no), difficulty, volume, min
              session, max per day, mixing (0–1), color. Parts inherit what they don&apos;t set.
            </>
          }
        />
      ) : work.length === 0 ? (
        <p className="text-xs text-muted-foreground">Add a project (a course, a job, an area of life), then its tasks. Tasks can be split into parts.</p>
      ) : (
        <div ref={setList} className="flex flex-col" aria-label="Projects">
          {box.query && !found.size && <p className="px-1 py-1 text-xs text-muted-foreground">No task here matches.{!showDone && doneRows.size > 0 && " Done tasks are hidden."}</p>}
          {outline.ordered.map((w) => {
            if (inFolded(outline, w, folded) || hiddenDone.has(w.id)) return null;
            const row = outlineRow(outline, w, nextBlocks);
            return (
              <WorkRow
                key={w.id}
                w={w}
                found={found.has(w.id)}
                projectHeader={w.id === looseAt}
                isParent={row.isParent}
                depth={row.depth}
                summary={row.summary}
                miss={row.miss}
                done={row.done}
                off={row.off}
                today={today}
                selected={selectedId === w.id}
                renaming={renaming === w.id}
                onRenaming={setRenaming}
                marked={!!multi?.has(w.id)}
                far={showFar && !row.isParent ? JSON.stringify(farOf(w.id)) : ""}
                movedTo={moved?.ids.includes(w.id) ? moved.to : ""}
                collapsed={folded(w.id)}
                nextBlock={row.nextBlock}
                waitsFor={row.waitsFor}
                about={row.about}
                gen={generated.get(w.id)}
                linked={linked.get(w.id)}
                dismissed={inputs.dismissed}
                update={update}
                onSelect={onSelect}
                onToggleCollapsed={toggleCollapsed}
                onFoldSelected={foldSelected}
                addAfter={addAfter}
                reshape={reshape}
                onMove={moveRows}
                onExtend={extend}
                onCursor={cursorTo}
                onPick={pick}
                onEdit={onEdit}
                onShowDay={onShowDay}
                onOpenWeek={onOpenWeek}
                onRestore={restoreDismissed}
                onDropTask={dropTask}
              />
            );
          })}
          <details className="mt-1 text-[11px] text-muted-foreground">
            <summary className="cursor-pointer rounded px-1 select-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400">How to change things</summary>
            <p className="mt-1 px-1">
            {km.text("list-open")}: open it (settings, add a part, delete) · {km.text("outline-new")}: a new one below · {km.text("outline-indent")} / {km.text("outline-outdent")}: nest / un-nest · {km.text("cmd:task-move-up")} / {km.text("cmd:task-move-down")}: reorder, across projects too · {km.text("cmd:task-group")}: put it (or the selected ones) in a new group · {km.text("list-collapse")} / {km.text("list-expand")} or {km.text("cmd:task-fold")}: fold / unfold it (or the selected ones), {km.text("cmd:tasks-fold-all")}: every group · {km.text("outline-extend-up")} / {km.text("outline-extend-down")} or Shift+click: select more, {km.text("outline-cursor-down")} moves without selecting and {km.text("outline-toggle-one")} or Ctrl+click: one more · or drag a row by its handle
            </p>
          </details>
          <EventTasks inputs={inputs} onShowDay={onShowDay} onOpenEvent={onOpenWeek} />
          {(generated.size > 0 || outline.templates.size > 0) && (
            <div className="mt-1">
              <GeneratedNamesField value={inputs.generatedNames} onChange={(v) => update((d) => void (v === "date" ? delete d.generatedNames : (d.generatedNames = v)))} />
            </div>
          )}
        </div>
      )}
    </div>
    </LitSearch>
  );
}

const listOf = (id: string) => document.querySelector(`[data-work-name="${CSS.escape(id)}"]`)?.closest('[aria-label="Projects"]');

const toggle = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

/**
 * One row of the outline. Memoised: an edit re-renders only the rows whose task (kept as the
 * same object when unchanged, the session's shareEqual) or row state changed.
 */
const WorkRow = memo(function WorkRow({
  w,
  found,
  projectHeader,
  isParent,
  depth,
  summary,
  miss,
  done,
  off,
  today,
  selected,
  renaming,
  onRenaming,
  marked,
  movedTo,
  far: farText,
  collapsed,
  nextBlock,
  about,
  waitsFor,
  gen,
  linked,
  dismissed,
  update,
  onSelect,
  onToggleCollapsed,
  onFoldSelected,
  addAfter,
  reshape,
  onMove,
  onExtend,
  onCursor,
  onPick,
  onEdit,
  onShowDay,
  onOpenWeek,
  onRestore,
  onDropTask,
}: {
  w: Work;
  /** how far it is (logic/steps.ts RowMarks), as text so a row draws again only when it changes; "" with it hidden */
  far: string;
  /** it matches the search in this view (view-find.tsx) */
  found: boolean;
  projectHeader: boolean;
  isParent: boolean;
  depth: number;
  summary: string;
  miss: number;
  done: string | null;
  off: string | null;
  today: string;
  selected: boolean;
  /** its name is being typed */
  renaming: boolean;
  onRenaming: (id: string | null) => void;
  /** one of several selected rows */
  marked: boolean;
  /** where a move just took it ("" for none) */
  movedTo: string;
  collapsed: boolean;
  /** the next planned block, as JSON ("" for none) */
  nextBlock: string;
  about: boolean;
  waitsFor: string;
  gen: GeneratedInfo | undefined;
  /** its events, markers and reminders, and the next exam (a project only) */
  linked: { links: ProjectLinks; exam: Exam | null } | undefined;
  dismissed: string[] | undefined;
  update: Update;
  onSelect: (id: string, keep?: boolean) => void;
  onToggleCollapsed: (id: string) => void;
  onFoldSelected: (fold: boolean) => void;
  addAfter: (id: string) => void;
  reshape: (fn: (d: PlanInput) => void, id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onExtend: (id: string, dir: -1 | 1) => void;
  onCursor: (id: string, dir: -1 | 1) => void;
  onPick: (id: string, how: "range" | "toggle") => void;
  onEdit?: (id: string) => void;
  onShowDay?: (date: string, workId: string) => void;
  onOpenWeek?: () => void;
  onRestore: (ids: string[]) => void;
  onDropTask: (id: string, targetId: string, zone: DropZone) => void;
}) {
  // a task dragged over this row: where it would land
  const [drop, setDrop] = useState<DropZone | null>(null);
  // typed names reach the plan after a pause (use-draft-text.ts); a keystroke re-renders this row only
  const name = useDraftText(w.name, (v) =>
    update((d) => {
      const x = d.work.find((y) => y.id === w.id);
      if (x) x.name = v;
    }, `name-${w.id}`),
  );
  const onOpenDetailsOrEdit = () => onEdit?.(w.id);
  // the keys of a row, on its title or while its name is typed
  const onKeys = (e: React.KeyboardEvent<HTMLElement>) => {
    // keys from the keymap (keymap.ts: Enter, Tab, Shift+Tab, and the task moves, Alt+↑↓ and Alt+Shift+←→, unless changed)
    const ne = e.nativeEvent;
    const key =
      actionOf(ne, "outline") ??
      (isKey(ne, "cmd:task-move-up") ? "up" : isKey(ne, "cmd:task-move-down") ? "down" : isKey(ne, "cmd:task-nest") ? "outline-indent" : isKey(ne, "cmd:task-unnest") ? "outline-outdent" : null);
    // the moving keys (keymap.ts), as in every list: the next or previous task's name (a page: ten on)
    const step = !key ? listStep(listAction(e), 0, 1) !== null && listAction(e) : null;
    // (while a name is typed, Home and End stay in it)
    if (step && !(renaming && (step === "list-first" || step === "list-last"))) {
      const rows = [...(e.currentTarget.closest('[aria-label="Projects"]')?.querySelectorAll<HTMLElement>("[data-work-name]") ?? [])];
      const i = rows.indexOf(e.currentTarget);
      const to = listStep(step, i, rows.length);
      if (i >= 0 && to !== null && to !== i) {
        e.preventDefault();
        name.flush();
        rows[to].focus();
        rows[to].scrollIntoView({ block: "nearest" });
      }
      return;
    }
    // Enter: open the task, as in every list; while its name is typed, keep the name
    if (!key && listAction(e) === "list-open") {
      e.preventDefault();
      if (renaming) endRename(true);
      else onOpenDetailsOrEdit();
      return;
    }
    if (!key) {
      // Alt+G: this row (or the selected ones) into a new group
      if (isKey(ne, "cmd:task-group")) {
        e.preventDefault();
        name.flush();
        runCommand("task-group");
      }
      return;
    }
    // plain Shift+↑↓ select the name's text; Alt+Shift+↑↓ select more tasks
    if ((key === "outline-extend-up" || key === "outline-extend-down") && !extendFromText(ne)) return;
    e.preventDefault();
    name.flush();
    if (key === "outline-new") {
      // nothing typed yet: there's no name to keep, so none is added after it
      if (renaming && !name.value.trim()) endRename(true);
      else addAfter(w.id);
    }
    else if (key === "outline-extend-up" || key === "outline-extend-down") onExtend(w.id, key === "outline-extend-up" ? -1 : 1);
    else if (key === "outline-cursor-up" || key === "outline-cursor-down") onCursor(w.id, key === "outline-cursor-up" ? -1 : 1);
    else if (key === "outline-toggle-one") onPick(w.id, "toggle");
    else if (key === "outline-indent" || key === "outline-outdent") {
      // the selected set, when this row is in it
      const set = selectedTasks().includes(w.id) && selectedTasks().length > 1 ? selectedTasks() : [w.id];
      reshape((d) => (key === "outline-outdent" ? unnestTasks(d, set) : nestTasks(d, set)), w.id);
    }
    else onMove(w.id, key === "up" ? -1 : 1);
  };
  // done typing: the name is kept, and the keys go back to the title
  const endRename = (back: boolean) => {
    // just made and never named: it goes, and the keys go to the row above it
    if (takeJustMade(w.id) && !name.value.trim()) {
      const rows = [...(listOf(w.id)?.querySelectorAll<HTMLElement>("[data-work-name]") ?? [])];
      const above = rows[rows.findIndex((el) => el.dataset.workName === w.id) - 1]?.dataset.workName;
      onRenaming(null);
      update((d) => dropUnnamed(d, w.id));
      if (above) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-work-name="${above}"]`)?.focus());
      return;
    }
    name.flush();
    onRenaming(null);
    if (back) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-work-name="${w.id}"]`)?.focus());
  };
  const ownTime = isParent ? ownTimeText(w) : null;
  const far = farText ? (JSON.parse(farText) as RowMarks | null) : null;
  const behind = tint(far);
  const extras = [w.notes && "notes", w.link && "a link"].filter(Boolean).join(" and ");
  return (
              <div className="flex flex-col">
                {projectHeader && (
                  <div className="mt-2 mb-0.5 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase" title="Tasks that aren't in a project">
                    No project
                  </div>
                )}
                <div
                  className={cn(behind.className, "group group/row relative flex items-center gap-1 rounded-md py-0.5 pr-0.5 hover:bg-muted/40", marked && "bg-muted/60", selected && "bg-muted/60 ring-1 ring-primary/50", drop === "inside" && "ring-1 ring-sky-400")}
                  style={{ paddingLeft: depth * 16, ...behind.style }}
                  data-selected={marked || selected || undefined}
                  // a row of the selected set keeps the set when focus comes to it (Shift+arrows move focus there)
                  // so does the row the cursor moved to with Ctrl+arrows
                  onFocusCapture={() => !selected && onSelect(w.id, selectedTask() === w.id || (selectedTasks().length > 1 && selectedTasks().includes(w.id)))}
                  // Shift+click a range, Ctrl+click one more: before focus moves, so the set isn't reset
                  onMouseDown={(e) => {
                    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) return;
                    e.preventDefault();
                    onPick(w.id, e.shiftKey ? "range" : "toggle");
                  }}
                  // a click on the row or its name opens the task; its other controls do their own thing
                  onClick={(e) => {
                    if (e.shiftKey || e.ctrlKey || e.metaKey) return;
                    if (!selected || selectedTasks().length > 1) onSelect(w.id);
                    const control = (e.target as HTMLElement).closest("button, input, [draggable]");
                    if (!renaming && (!control || control.hasAttribute("data-work-name"))) onEdit?.(w.id);
                  }}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                    e.preventDefault();
                    const z = zoneAt(e, e.currentTarget);
                    if (z !== drop) setDrop(z);
                  }}
                  onDragLeave={() => setDrop(null)}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData(DRAG_TYPE);
                    setDrop(null);
                    if (!id || id === w.id) return;
                    e.preventDefault();
                    onDropTask(id, w.id, zoneAt(e, e.currentTarget));
                  }}
                >
                  {drop === "before" && <span className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-sky-400" />}
                  {drop === "after" && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-sky-400" />}
                  <span
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, w.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    className="-ml-1 flex w-3 shrink-0 cursor-grab justify-center text-muted-foreground/50 opacity-30 group-hover:opacity-100 active:cursor-grabbing"
                    title="Drag to move: above, inside or below another task"
                    aria-label={`Drag ${w.name}`}
                  >
                    <GripVertical className="size-3.5" />
                  </span>
                  {isParent ? (
                    <button
                      type="button"
                      aria-label={collapsed ? "Expand" : "Collapse"}
                      aria-expanded={!collapsed}
                      onClick={() => onToggleCollapsed(w.id)}
                      className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </button>
                  ) : (
                    <span className="size-5 shrink-0" />
                  )}
                  {w.parent === undefined ? (
                    <input
                      type="color"
                      aria-label="Color"
                      data-color={w.id}
                      title="The project's colour: everything in it shows it"
                      value={w.color}
                      onChange={(e) => update((d) => void (d.work.find((x) => x.id === w.id)!.color = e.target.value), `color-${w.id}`)}
                      className="size-4 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  ) : (
                    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
                      <span className="size-2 rounded-full" style={{ background: w.color }} />
                    </span>
                  )}
                  <RowRing marks={far} />
                  <RowSays marks={far} />
                  {renaming ? (
                    <Input
                      data-work-name={w.id}
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      className={cn("h-7 min-w-20 flex-1 border-transparent bg-transparent px-1.5 text-sm shadow-none hover:border-border focus-visible:border-ring", isParent && "font-medium")}
                      value={name.value}
                      placeholder="Name"
                      onChange={name.onChange}
                      onBlur={(e) => {
                        name.onBlur();
                        // the window losing focus, or a re-ordered row taking it back, isn't leaving the box
                        const el = e.currentTarget;
                        requestAnimationFrame(() => el.isConnected && document.activeElement !== el && onRenaming(null));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          endRename(true);
                        } else onKeys(e);
                      }}
                      aria-label="Name"
                    />
                  ) : (
                    <button
                      type="button"
                      data-work-name={w.id}
                      data-found={found || undefined}
                      title={`${w.name || "unnamed"} (click to open; Rename changes the name)`}
                      onKeyDown={(e) => {
                        const a = listAction(e);
                        // a tree's Left and Right: fold and unfold a group, or those of the selected rows
                        if ((a === "list-collapse" || a === "list-expand") && selectedTasks().length > 1 && selectedTasks().includes(w.id)) {
                          e.preventDefault();
                          onFoldSelected(a === "list-collapse");
                        } else if (isParent && ((a === "list-collapse" && !collapsed) || (a === "list-expand" && collapsed))) {
                          e.preventDefault();
                          onToggleCollapsed(w.id);
                        } else onKeys(e);
                      }}
                      onKeyUp={(e) => e.preventDefault()}
                      // a name that doesn't fit takes a second line, at any width of the panel
                      className={cn("flex min-h-7 min-w-20 flex-1 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-sm leading-tight outline-none focus-visible:ring-1 focus-visible:ring-ring", isParent && "font-medium", (done || off) && "text-muted-foreground")}
                    >
                      <span className={cn("line-clamp-2 min-w-0 break-words", done && "line-through", !w.name && "text-muted-foreground italic")}>{found ? <Lit text={w.name} /> : w.name || "unnamed"}</span>
                      {extras && <MoreMark what={extras} />}
                    </button>
                  )}
                  <span className={cn("shrink-0 text-xs tabular-nums", miss >= 0.25 ? "text-destructive" : "text-muted-foreground")} title={miss >= 0.25 ? `${fmtH(miss)} short` : undefined}>
                    {summary}
                    {miss >= 0.25 && " !"}
                  </span>
                  {movedTo && (
                    <span className="shrink-0 text-[10px] text-sky-300" role="status">
                      → {movedTo}
                    </span>
                  )}
                  {!isParent && !done && !off && (() => {
                    // where it ended up: its next block (a set time shows as such)
                    const next = nextBlock ? (JSON.parse(nextBlock) as PlannedBlock) : undefined;
                    const toPick = timeToPick(w);
                    const label = toPick ? `time to pick${w.setTime!.date ? ` · ${shortDay(w.setTime!.date, today)}` : ""}` : next ? shortBlockLabel(next, today) : null;
                    if (!label) return null;
                    return (
                      <button
                        type="button"
                        className={cn("shrink-0 rounded px-1 text-[10px] tabular-nums hover:text-foreground", w.setTime ? "bg-sky-500/15 text-sky-200" : "bg-muted text-muted-foreground")}
                        title={toPick ? `Waiting for you to pick its time${next ? ` (held for now at ${nextBlockLabel([next], today)})` : ""}: edit it` : `Next block: ${nextBlockLabel([next!], today)}. Show this day in the calendar`}
                        onClick={() => (next && !toPick && onShowDay ? onShowDay(next.date, w.id) : onEdit?.(w.id))}
                      >
                        {w.setTime ? "⏱ " : "→ "}
                        {about && <span title="A guess: it waits for a task without a length">≈ </span>}
                        {label}
                      </button>
                    );
                  })()}
                  {(w.after?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      className="flex shrink-0 items-center gap-0.5 rounded bg-muted px-1 text-[10px] text-muted-foreground hover:text-foreground"
                      title={`Waits for ${waitsFor}`}
                      aria-label={`Waits for ${w.after!.length}`}
                      onClick={() => onEdit?.(w.id)}
                    >
                      <Link2 className="size-3" />
                      {w.after!.length}
                    </button>
                  )}
                  {isParent && w.inOrder && (
                    <span className="shrink-0 text-muted-foreground" title="Parts are done in order">
                      <ListOrdered className="size-3.5" />
                    </span>
                  )}
                  {ownTime && (
                    <button
                      type="button"
                      className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground hover:text-foreground"
                      title="Time of its own on top of its parts; open details to change it"
                      onClick={() => onEdit?.(w.id)}
                    >
                      +{ownTime}
                    </button>
                  )}
                </div>
                {linked && !collapsed && <ProjectLinksLines links={linked.links} exam={linked.exam} today={today} depth={depth + 1} onShowDay={onShowDay ? (date) => onShowDay(date, w.id) : undefined} />}
                {gen && !collapsed && <GeneratedLine g={gen} depth={depth + 1} onOpen={onOpenWeek} removed={(dismissed ?? []).filter((id) => id.startsWith(`${w.id}@`))} onRestore={onRestore} />}
              </div>
  );
});

/** The "fake task": what the project's recurring events will make, as one line. */
function GeneratedLine({ g, depth, onOpen, removed = [], onRestore }: { g: GeneratedInfo; depth: number; onOpen?: () => void; removed?: string[]; onRestore?: (ids: string[]) => void }) {
  if (g.repeat)
    return (
      <>
      <div style={{ paddingLeft: depth * 16 + 4 }} className="flex items-center gap-1.5 py-0.5 pr-1 text-xs text-muted-foreground italic" title={`${g.count} times in the plan, ${fmtH(g.hours)} in all. Each one is its own task (in Today and the task browser).`}>
        <Repeat className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {g.repeat}: {g.count} in the plan
          {g.next ? (g.next.start <= todayISO() ? ` · this one due ${formatShort(g.next.deadline)}` : ` · next ${formatShort(g.next.start)}`) : ""}
        </span>
        {removed.length > 0 && onRestore && (
          <button type="button" className="shrink-0 not-italic underline hover:text-foreground" onClick={() => onRestore(removed)} title="Bring back the occurrences removed one by one">
            {removed.length} removed · bring back
          </button>
        )}
      </div>
      </>
    );
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      style={{ paddingLeft: depth * 16 + 4 }}
      className="flex items-center gap-1.5 rounded-md py-0.5 pr-1 text-left text-xs text-muted-foreground italic hover:bg-muted/40 hover:text-foreground disabled:hover:bg-transparent"
      title={`Made by ${g.sources.join(", ")} through the project's rules (${g.names.join(", ")}). ${g.count} tasks, ${fmtH(g.hours)} in the plan. Click to see the rules in Weekly routine.`}
    >
      <Repeat className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        ~{g.perWeek} task{g.perWeek === 1 ? "" : "s"} a week from recurring ({g.names.join(", ").toLowerCase()})
      </span>
      <span className="shrink-0 tabular-nums">~{fmtH(Math.round(g.hoursPerWeek * 4) / 4)}/wk</span>
    </button>
  );
}
