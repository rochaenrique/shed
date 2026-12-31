"use client";

import { ChevronDown, ChevronRight, Eye, EyeOff, GripVertical, FileText, FolderPlus, Link2, ListOrdered, Plus, Trash2, X, Repeat } from "lucide-react";
import { runCommand } from "@/logic/commands";
import { useCallback, memo, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { formatShort, todayISO, WEEKDAY_SHORT } from "@/core/dates";
import { fmtH, fmtLogged, type Schedule, type ScheduleBucket } from "@/core/schedule";
import type { Demand, PlanInput, Work } from "@/core/schema";
import { Switch } from "@/components/ui/switch";
import { EventTasks } from "./event-tasks";
import { setShowDone } from "@/logic/tree";
import { usePersistedCollapsed, useShowDone } from "./use-tree-state";
import { cn } from "@/lib/utils";
import { taskDayRefs } from "@/logic/typed-fields";
import { DateField, DurationField, Field, GeneratedNamesField, NativeSelect, NumField, SectionTitle } from "./fields";
import { uid } from "@/logic/ids";
import type { PlannedBlock } from "@/core/task-rows";
import { nextBlockLabel, shortBlockLabel, shortDay } from "@/logic/labels";
import { PlacesField, WhenField } from "./task-editor";
import { ProjectList, TaskList } from "./task-list";
import { ProjectLinksLines } from "./project-links";
import type { Exam, ProjectLinks } from "@/core/project-link";
import { useKeymap, useSearchMode, useSelection, useSwitch } from "./use-stores";
import { progressInTasks } from "@/logic/switches";
import { rowMarksOf, type RowMarks } from "@/logic/steps";
import { RowMarksSwitch, RowRing, RowSays, tint } from "./steps";
import { useDraftText } from "./use-draft-text";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LogEntry } from "@/core/log";
import type { Mutator, RecordLog } from "@/logic/session";
import { TextSource } from "./text-source";
import { useAsk } from "./ask";
import { StopField } from "./repeat-stop-field";
import { actionOf, extendFromText, isKey } from "@/logic/keymap";
import { DRAG_TYPE, zoneAt } from "./work-tree";
import { listAction, listStep } from "@/logic/lister";
import { useFindBox, useFindMoves } from "./view-find";
import { MoreMark } from "./task-name";
import { markJustMade, takeJustMade } from "@/logic/just-made";
import { extendSelection, moveCursor, selectedTask, selectedTasks, selectRange, selectTask, toggleSelected } from "@/logic/selection";
import { giveLength, sureLength } from "@/logic/length";
import { contentHours, demandAs, roundedUp, setInRange, setRanged } from "@/logic/demand";
import { foldThese, selectShown } from "@/logic/fold";
import { addTaskNear, dropTasks, dropUnnamed, findInOutline, firstLoose, type GeneratedInfo, generatedPerProject, groupIdsOf, inFolded, linkedToProjects, nextBlocksOf, outlineOf, outlineRow, ownTimeText, readTasks, restoreRemoved, stepOf, tasksToText } from "@/logic/outline";
import { addProject, addTaskBelow, clearDay, nestTasks, stepTasks, unfix, unnestTasks } from "@/logic/task-edits";
import { followsText, fromGroups, inRepeatingGroup, projectOfTask, timeToPick } from "@/logic/task-facts";
import { projectsToPick, putInNewProject, putInProject, splitByProject } from "@/logic/task-projects";
import { setDoneWhenOver } from "@/logic/task-settings";
import type { DropZone } from "@/logic/task-tree";
import { findWaitChoices, goFirst, partTyped, stopWaitingFor, waitChoices, waitedFor, waitFor, waitForPart } from "@/logic/waits-for";
import { clearSessionRules, hasSessionRules, heldAndLogged, setInOrder, setRepeating, setRepeatWindow, setSitting, unfixAll } from "@/logic/work-details";
import { useToday } from "./use-now";
import { Lit, LitSearch } from "./lit";

const KIND_LABEL: Record<Demand["kind"], string> = {
  fixed: "Fixed hours",
  derived: "From content",
  rate: "Hours per week/month",
  share: "Share of spare time",
  fill: "Leftover on weekdays",
};

type Update = (m: Mutator, key?: string) => void;

/**
 * The work outline (DESIGN §3.6): exams, projects and tasks, nested by
 * indentation. Rows are compact; a click on a row opens its task panel (its details are under More settings).
 * Which groups are folded, and whether done items show, are remembered for the plan on this device (use-tree-state.ts).
 * In a name field: Enter adds the next item, Tab / Shift+Tab nest and un-nest,
 * Alt+↑ / Alt+↓ reorder.
 */
/** Sent to a row's title to start renaming it in place. */
export const RENAME_EVENT = "shed:rename-row";

/** Named times of day for `when`; anything else is a custom range. */
const WHEN_PRESETS = ["", "morning", "afternoon", "evening"];

export function WorkPanel({
  inputs,
  update,
  results,
  log = [],
  record = () => {},
  onNewTask,
  selectedId = null,
  reveal = 0,
  onSelect = () => {},
  onOpenWeek,
  sched = null,
  onEdit,
  onEditDetails,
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
  record?: RecordLog;
  /** + Task opens the shared Add a task (in the task browser) when given */
  onNewTask?: () => void;
  /** highlighted row (also highlighted in the graph) */
  selectedId?: string | null;
  /** bumped when the selected row should be shown: parents expanded, details open, scrolled to */
  reveal?: number;
  /** a row was picked; `keep`: it joined the selected set (selection.ts), which stays */
  onSelect?: (id: string, keep?: boolean) => void;
  /** the generated-tasks line opens the Weekly routine */
  onOpenWeek?: () => void;
  /** the plan, for where each task ended up */
  sched?: Schedule | null;
  /** open a task's editor */
  onEdit?: (id: string) => void;
  /** the details (sliders) in the task's editor, More settings open, instead of under the row (the Selection view, dock.ts) */
  onEditDetails?: (id: string) => void;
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
  const [details, setDetails] = useState<Set<string>>(new Set());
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
      if (!onEditDetails) setDetails((d) => new Set(d).add(selectedId));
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
  const openDetails = (id: string) => (onEditDetails ? onEditDetails(id) : setDetails((s) => new Set(s).add(id)));
  const toggleDetails = (id: string) => (onEditDetails ? onEditDetails(id) : setDetails((s) => toggle(s, id)));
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
                detailsOpen={details.has(w.id)}
                nextBlock={row.nextBlock}
                waitsFor={row.waitsFor}
                about={row.about}
                gen={generated.get(w.id)}
                linked={linked.get(w.id)}
                dismissed={inputs.dismissed}
                detailsNode={details.has(w.id) ? <WorkDetails work={w} inputs={inputs} update={update} isParent={row.isParent} result={results?.find((r) => r.id === w.id)} log={log} record={record} /> : null}
                update={update}
                onSelect={onSelect}
                onToggleCollapsed={toggleCollapsed}
                onFoldSelected={foldSelected}
                onOpenDetails={openDetails}
                onToggleDetails={toggleDetails}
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
  detailsOpen,
  nextBlock,
  about,
  waitsFor,
  gen,
  linked,
  dismissed,
  detailsNode,
  update,
  onSelect,
  onToggleCollapsed,
  onFoldSelected,
  onOpenDetails,
  onToggleDetails,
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
  detailsOpen: boolean;
  /** the next planned block, as JSON ("" for none) */
  nextBlock: string;
  about: boolean;
  waitsFor: string;
  gen: GeneratedInfo | undefined;
  /** its events, markers and reminders, and the next exam (a project only) */
  linked: { links: ProjectLinks; exam: Exam | null } | undefined;
  dismissed: string[] | undefined;
  detailsNode: React.ReactNode;
  update: Update;
  onSelect: (id: string, keep?: boolean) => void;
  onToggleCollapsed: (id: string) => void;
  onFoldSelected: (fold: boolean) => void;
  onOpenDetails: (id: string) => void;
  onToggleDetails: (id: string) => void;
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
  const onOpenDetailsOrEdit = () => (onEdit ? onEdit(w.id) : onToggleDetails(w.id));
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
                      className={cn("flex h-7 min-w-20 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring", isParent && "font-medium", (done || off) && "text-muted-foreground")}
                    >
                      <span className={cn("min-w-0 truncate", done && "line-through", !w.name && "text-muted-foreground italic")}>{found ? <Lit text={w.name} /> : w.name || "unnamed"}</span>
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
                      onClick={() => onOpenDetails(w.id)}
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
                      onClick={() => onOpenDetails(w.id)}
                    >
                      +{ownTime}
                    </button>
                  )}
                </div>
                {linked && !collapsed && <ProjectLinksLines links={linked.links} exam={linked.exam} today={today} depth={depth + 1} onShowDay={onShowDay ? (date) => onShowDay(date, w.id) : undefined} />}
                {gen && !collapsed && <GeneratedLine g={gen} depth={depth + 1} onOpen={onOpenWeek} removed={(dismissed ?? []).filter((id) => id.startsWith(`${w.id}@`))} onRestore={onRestore} />}
                {detailsOpen && (
                  <div style={{ marginLeft: depth * 16 + 20 }} className="mb-1.5">
                    {detailsNode}
                  </div>
                )}
              </div>
  );
});

/** "Repeats every N days": the task becomes a template, each occurrence its own task (core/repeat.ts). */
function RepeatField({ w, set, isParent }: { w: Work; set: (fn: (b: Work) => void, key?: string) => void; isParent: boolean }) {
  const r = w.repeat;
  const win = r?.window === undefined ? "next" : r.window === 0 ? "day" : "within";
  return (
    <Field
      label="Repeats"
      info={
        isParent
          ? "Every N days the whole group comes back with all its parts (in order, if Parts in order is on), from that day until the next one (or on the day, or within a few days). Starts above is when the repeating begins; Stops below, when it ends."
          : "Every N days this task comes back as its own task, from that day until the next one (or on the day, or within a few days). Starts above is when the repeating begins; Stops below, when it ends. Time of day: When, below."
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <NativeSelect
          aria-label="Repeats"
          value={r ? "yes" : "no"}
          onChange={(v) => set((b) => setRepeating(b, v === "yes"))}
          options={[
            { value: "no", label: "Doesn't repeat" },
            { value: "yes", label: "Every" },
          ]}
        />
        {r && (
          <>
            <DurationField
              unit="d"
              allow={["d", "w"]}
              value={r.every}
              min={1}
              max={365}
              step={1}
              presets={[1, 2, 3, 7, 10, 14, 30]}
              onChange={(v) => set((b) => void (b.repeat = { ...b.repeat!, every: Math.max(1, Math.round(v)) }), `rep-${w.id}`)}
              className="w-20"
              aria-label="Every how many days"
            />
            <NativeSelect
              aria-label="Done when"
              value={win}
              onChange={(v) => set((b) => setRepeatWindow(b, v as "next" | "day" | "within"))}
              options={[
                { value: "next", label: "before the next one" },
                { value: "day", label: "on the day" },
                { value: "within", label: "within some days" },
              ]}
            />
            {win === "within" && (
              <DurationField
                unit="d"
                allow={["d", "w"]}
                value={r.window ?? 1}
                min={1}
                max={365}
                step={1}
                presets={[1, 2, 3, 5, 7]}
                onChange={(v) => set((b) => void (b.repeat = { ...b.repeat!, window: Math.max(1, Math.round(v)) }), `repw-${w.id}`)}
                className="w-20"
                aria-label="Within how many days"
              />
            )}
            <select
            aria-label="Names of its copies"
            value={w.generatedNames ?? ""}
            onChange={(e) => set((b) => {
                const v = e.target.value as "date" | "week" | "weekdates" | "none" | "";
                if (v) b.generatedNames = v;
                else delete b.generatedNames;
              })}
            className="h-7 rounded-md border border-input bg-input/30 px-1.5 text-xs text-foreground"
            title="How each copy shows its date after the ↻"
          >
            <option value="">names: plan default</option>
            <option value="date">names: ↻ Tue Dec 8</option>
            <option value="week">names: ↻ W50</option>
            <option value="weekdates">names: ↻ 7–13/12</option>
            <option value="none">names: ↻ only</option>
          </select>
          </>
        )}
      </div>
    </Field>
  );
}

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

export function WorkDetails({
  work: w,
  inputs,
  update,
  isParent,
  result,
  log,
  record,
  inEditor,
}: {
  work: Work;
  inputs: PlanInput;
  update: Update;
  isParent: boolean;
  result?: ScheduleBucket;
  log: LogEntry[];
  record: RecordLog;
  /** under the task panel's "More settings": leave out what the panel already shows (when, at, deadline, essential, fixed blocks, hours) */
  inEditor?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [projOpen, setProjOpen] = useState(false);
  const { ask, dialog: askDialog } = useAsk();
  const set = (fn: (b: Work) => void, key?: string) =>
    update((d) => {
      const b = d.work.find((x) => x.id === w.id);
      if (b) fn(b);
    }, key);
  const from = fromGroups(inputs.work, w.id); // what it would get from its parents
  const nested = w.parent !== undefined;
  const dm = w.demand;
  const tag = (own: boolean) => (own ? "" : " · inherited");
  const priority = w.priority ?? from.priority ?? 1;
  const follows = inEditor ? null : followsText(inputs, w, "deadline");
  const planned = roundedUp(dm);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-card/40 p-2.5">
      {askDialog}
      {result && result.shortfall >= 0.25 && <p className="text-xs font-medium text-destructive">{fmtH(result.shortfall)} short</p>}
      {result && result.shortfall < 0.25 && result.minDemand < result.demand && (
        <p className="text-xs text-muted-foreground">
          {result.shrunk >= 0.25 ? `Shrunk by ${fmtH(result.shrunk)} to make room. ` : "Gets its planned time. "}
          {fmtH(result.slack)} more could be cut before it is short.
        </p>
      )}

      <WaitsFor work={w} inputs={inputs} log={log} set={set} />
      {!inEditor && <PinsField work={w} inputs={inputs} log={log} update={update} />}
      {isParent && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={!!w.inOrder} onCheckedChange={(c) => set((b) => setInOrder(b, c))} aria-label="Parts in order" />
          Parts in order: each starts once the one above is done
        </label>
      )}
      {isParent && w.repeat && w.inOrder && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={!!w.overlap} onCheckedChange={(c) => set((b) => void (c ? (b.overlap = true) : delete b.overlap))} aria-label="Occurrences overlap" />
          Occurrences overlap: each starts without waiting for the one before (off: a missed one holds up the rest)
        </label>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <Field label={`Starts${tag(!!w.start)}`} info={"The first day this can be worked on. Empty: from the start of the plan."}>
          <div className="flex items-center gap-1">
            <DateField className="flex-1" value={w.start ?? from.start ?? inputs.horizon.start} onChange={(v) => set((b) => void (b.start = v))} aria-label="Window start" refs={taskDayRefs(inputs, w, "start", set)} />
            {w.start && <ClearButton label="Clear start" onClick={() => set((b) => clearDay(b, "start"))} />}
          </div>
        </Field>
        {!inEditor && (
          <Field label={`Deadline${tag(!!w.deadline)}`} info={"The day it must be done by. Empty: the end of the plan."}>
            <div className="flex items-center gap-1">
              <DateField className="flex-1" value={w.deadline ?? from.deadline ?? inputs.horizon.end} onChange={(v) => set((b) => void (b.deadline = v))} aria-label="Deadline" refs={taskDayRefs(inputs, w, "deadline", set)} />
              {w.deadline && <ClearButton label="Clear deadline" onClick={() => set((b) => clearDay(b, "deadline"))} />}
            </div>
            {follows !== null && <span className="text-[11px] text-sky-200/80">follows {follows}</span>}
          </Field>
        )}
        <Field label={`Finish early${tag(w.finishEarly !== undefined || !nested)}`} info={"Plan to be done this many days before the deadline, as a safety margin. The real deadline still shows. Type 2d, 1w…"}>
          <div className="flex items-center gap-1">
            <DurationField unit="d"
              className="flex-1"
              value={w.finishEarly ?? from.finishEarly ?? 0}
              min={0}
              step={1}
              onChange={(v) => set((b) => void (b.finishEarly = Math.max(0, Math.round(v))), `early-${w.id}`)}
              aria-label="Finish early, days before the deadline"
            />
            {w.finishEarly !== undefined && <ClearButton label={nested ? "Inherit finish early" : "Clear finish early"} onClick={() => set((b) => void delete b.finishEarly)} />}
          </div>
        </Field>
        {result && result.to < result.deadline && (
          <p className="self-end pb-2 text-xs text-muted-foreground">Planned to finish {formatShort(result.to)}</p>
        )}
      </div>
      {!isParent && !inEditor && (
        <Field label="When" info={"Usually shed plans it around your day. A meeting or appointment that is work can be at a set time instead, or at a time you'll pick later (you're asked in Today, as many days ahead as you say). A repeating one can be picked each time."}>
          <WhenField w={w} set={set} today={todayISO()} replanToday={() => update((d) => void (d.replanFrom = todayISO()))} repeats={!!w.repeat || inRepeatingGroup(inputs.work, w.id)} />
        </Field>
      )}
      {!isParent && !inEditor && (inputs.places?.length ?? 0) > 0 && (
        <Field label="At" info={"Where it happens. With a set time, the day gets the commutes there and back. Several places: not decided yet (the longest trip is kept free). A commute (set its work in Setup → Places): it can also be done on the way, and only tasks allowed there get that time."}>
          <PlacesField w={w} inputs={inputs} set={set} />
        </Field>
      )}
      {(isParent || w.demand.kind === "fixed") && !w.setTime && !inRepeatingGroup(inputs.work, w.id) && <RepeatField w={w} set={set} isParent={isParent} />}
      {w.repeat && (isParent || w.demand.kind === "fixed") && !w.setTime && !w.reminder && <StopField key={w.id} w={w} inputs={inputs} update={update} />}

      <Field label={isParent ? "Own time, on top of its parts" : "How much time"} info={"Fixed: a total (10h). Range: at least / plan / at most, shrinking when time is short. Rate: hours per day or week. Share: a part of whatever time is left. From content: items × hours each."}>
        <NativeSelect
          aria-label="Demand type"
          value={dm.kind}
          onChange={(kind) =>
            set((b) => {
              sureLength(b);
              b.demand = demandAs(kind, b.demand, isParent);
            })
          }
          options={(Object.keys(KIND_LABEL) as Demand["kind"][]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          className="w-full"
        />
      </Field>
      {!(inEditor && !isParent && dm.kind === "fixed") && <DemandEditor work={w} set={set} />}
      {isParent && ownTimeText(w) === null && <p className="text-xs text-muted-foreground">Usually 0h: the time comes from its parts.</p>}
      {planned !== null && (
        <p className="text-xs text-muted-foreground">Planned as {fmtH(planned)}: plans use 15-minute slots.</p>
      )}

      <Field label={`Priority ×${priority.toFixed(1)}${tag(w.priority !== undefined || !nested)}`} info={"When there is not enough time, lower priority is cut first; when there is spare time, higher priority gets it first."}>
        <div className="flex items-center gap-1">
          <Slider className="flex-1" min={0.2} max={3} step={0.1} value={priority} onValueChange={(v) => set((b) => void (b.priority = v as number), `prio-${w.id}`)} aria-label="Priority" />
          {w.priority !== undefined && <ClearButton label={nested ? "Inherit priority" : "Reset priority"} onClick={() => set((b) => void delete b.priority)} />}
        </div>
      </Field>

      {!inEditor && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={w.essential ?? from.essential ?? false}
            onCheckedChange={(c) => set((b) => void (b.essential = c))}
            aria-label="Essential"
          />
          <span className="flex-1">
            Essential: cut only after everything else{tag(w.essential !== undefined || !nested)}
          </span>
          {w.essential !== undefined && <ClearButton label={nested ? "Inherit essential" : "Clear essential"} onClick={() => set((b) => void delete b.essential)} />}
        </div>
      )}

      {!inEditor && !isParent && !w.reminder && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={!!w.doneWhenOver} onChange={(e) => set((b) => setDoneWhenOver(b, e.target.checked))} />
          Done once it&apos;s over (a meeting: marked done when its time has passed)
        </label>
      )}

      {!isParent && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <button
            type="button"
            className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-0.5 text-foreground hover:bg-muted/40"
            aria-expanded={projOpen}
            onClick={() => setProjOpen((o) => !o)}
            title="Move this task to another project"
          >
            Project: {w.parent ? (projectOfTask(inputs.work, w.id)?.name ?? "?") : "No project"}
            <ChevronDown className="size-3" />
          </button>
          <button
            type="button"
            className="ml-auto underline-offset-2 hover:text-foreground hover:underline"
            title="Make one copy of this task in each project (e.g. SO, IRM); each keeps its own time and progress"
            onClick={() => void splitByProject(w, { inputs, log, ask, update, record })}
          >
            Split by project…
          </button>
        </div>
      )}
      {projOpen && (
        <ProjectList
          projects={projectsToPick(inputs, log)}
          value={w.parent ? (projectOfTask(inputs.work, w.id)?.id ?? null) : null}
          allowNone
          onPick={(id) => {
            update((d) => putInProject(d, w.id, id));
            setProjOpen(false);
          }}
          onNew={(name) => {
            update((d) => putInNewProject(d, w.id, name));
            setProjOpen(false);
          }}
        />
      )}

      <button type="button" className="flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />} Session rules
      </button>
      {open && (
        <div className="grid grid-cols-2 gap-1.5">
          <Field label={`Min session${tag(w.minSession !== undefined)}`} info={"The shortest session for this task: on a day it is planned, it gets at least this much."}>
            <DurationField
              value={w.minSession ?? from.minSession ?? inputs.modifiers.minSession}
              min={0}
              step={0.25}
              onChange={(v) => set((b) => void (b.minSession = v), `mins-${w.id}`)}
              aria-label="Min session"
            />
          </Field>
          <Field label={`Max per day${tag(w.maxPerDay !== undefined)}`} info={"Never more than this on one day."}>
            <DurationField
              value={w.maxPerDay ?? from.maxPerDay ?? 24}
              min={0}
              max={24}
              step={0.5}
              onChange={(v) => set((b) => void (b.maxPerDay = v >= 24 ? undefined : v), `maxd-${w.id}`)}
              aria-label="Max per day"
            />
          </Field>
          <Field
            label={`Spread${tag(w.spread !== undefined)}`}
            info={"Spaced sittings, for reviews: at most one day with time for it in this many days running (2 = never two days in a row). 1 = no limit. The length of a sitting is Max per day."}
          >
            <NumField
              value={w.spread ?? from.spread ?? 1}
              min={1}
              max={30}
              step={1}
              suffix="days"
              onChange={(v) => set((b) => void (b.spread = v >= 2 ? Math.round(v) : undefined), `spread-${w.id}`)}
              aria-label="Spread"
            />
          </Field>
          <Field label={`Mixing: ${mixLabel(w.mixing ?? from.mixing ?? inputs.modifiers.mixing)}${w.mixing === undefined ? (from.mixing !== undefined ? " · inherited" : " (default)") : ""}`} className="col-span-2" info={"Blocks: longer sessions, one thing per day (a preference). At the minimum it's a rule for short tasks: one with 1h30 or less left is done in one session, never spread over days. Mixed: shorter sessions shared with other tasks."}>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={w.mixing ?? from.mixing ?? inputs.modifiers.mixing}
              onValueChange={(v) => set((b) => void (b.mixing = v as number), `mix-${w.id}`)}
              aria-label="Mixing"
            />
          </Field>
          <Field label={`Time of day${tag(w.when !== undefined)}`} info={"Which part of the day this goes in when the day is laid out. Only a preference: it never changes how many hours it gets."}>
            <NativeSelect
              aria-label="Time of day"
              value={WHEN_PRESETS.includes(w.when ?? from.when ?? "") ? (w.when ?? from.when ?? "") : "custom"}
              onChange={(v) => {
                if (v === "custom") {
                  const [a0, b0] = (w.when && /^\d\d:\d\d-\d\d:\d\d$/.test(w.when) ? w.when : "18:00-22:00").split("-");
                  void ask({
                    title: `Time of day for ${w.name}`,
                    fields: [
                      { label: "From", value: a0, type: "time" },
                      { label: "To", value: b0, type: "time" },
                    ],
                    check: ([a, b]) => (a && b && a < b ? null : "The end must be after the start."),
                  }).then((r) => r && set((x) => void (x.when = `${r[0]}-${r[1]}`)));
                } else set((b) => void (v ? (b.when = v) : delete b.when));
              }}
              options={[
                { value: "", label: "Any time" },
                { value: "morning", label: "Morning" },
                { value: "afternoon", label: "Afternoon" },
                { value: "evening", label: "Evening" },
                { value: "custom", label: WHEN_PRESETS.includes(w.when ?? from.when ?? "") ? "Time range…" : (w.when ?? from.when)! },
              ]}
            />
          </Field>
          <Field label={`Sitting${tag(w.sitting !== undefined)}`} info={"How long one sitting is: a day's time for it is never split into pieces shorter than the first number, and is split once it is longer than the second."}>
            <div className="flex items-center gap-1">
              <DurationField
                value={(w.sitting ?? from.sitting)?.min ?? 0}
                min={0}
                max={24}
                step={0.25}
                onChange={(v) => set((b) => setSitting(b, "min", v), `sit-${w.id}`)}
                aria-label="Sitting at least"
              />
              <span className="text-xs text-muted-foreground">–</span>
              <DurationField
                value={(w.sitting ?? from.sitting)?.max ?? 0}
                min={0}
                max={24}
                step={0.25}
                onChange={(v) => set((b) => setSitting(b, "max", v), `sit-${w.id}`)}
                aria-label="Sitting at most"
              />
            </div>
          </Field>
          {hasSessionRules(w) && (
            <Button
              size="xs"
              variant="ghost"
              className="col-span-2 justify-self-start"
              onClick={() => set(clearSessionRules)}
            >
              {nested ? "Inherit session rules" : "Use default session rules"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Chips for what this waits for, and the shared task picker to add or remove more (no loops, not its own parent or parts). */
function WaitsFor({ work: w, inputs, log, set }: { work: Work; inputs: PlanInput; log: LogEntry[]; set: (fn: (b: Work) => void, key?: string) => void }) {
  const after = w.after ?? [];
  const [open, setOpen] = useState(false);
  // the one whose amount is being changed
  const [amount, setAmount] = useState<string | null>(null);
  const remove = (id: string) => set((b) => stopWaitingFor(b, id));
  const waits = waitedFor(inputs.work, w);
  const editing = waits.find((x) => x.id === amount);
  return (
    <Field label="Waits for — starts once these are done" info={"This task is only planned after the ones listed here are finished, or once enough of them is in: press “all” on one to say how much, like 50% or 2h."}>
      <div className="flex flex-wrap items-center gap-1">
        {waits.map(({ id, name, color, says, part }) => (
          <span key={id} className="flex items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-1.5 text-xs">
            <span className="size-2 rounded-full" style={{ background: color }} />
            <button
              type="button"
              className={cn("rounded px-1 tabular-nums underline decoration-dotted underline-offset-2 hover:bg-foreground/10", part ? "text-sky-300" : "text-muted-foreground")}
              aria-expanded={amount === id}
              aria-label={`How much of ${name}: ${says}`}
              title="How much of it has to be planned before this can start"
              onClick={() => setAmount(amount === id ? null : id)}
            >
              {says}
            </button>
            {part ? "of " : ""}
            {name}
            {part?.first && <span className="text-muted-foreground">, then first</span>}
            <ClearButton label={`Stop waiting for ${name}`} onClick={() => remove(id)} />
          </span>
        ))}
        <Button size="xs" variant="outline" className="border-dashed" onClick={() => setOpen(true)}>
          <Plus /> {after.length ? "Change" : "Pick"}
        </Button>
        {after.length === 0 && <span className="text-xs text-muted-foreground/70">nothing: it can start any time</span>}
      </div>
      {editing && <WaitPart key={editing.id} work={inputs.work} wait={editing} set={set} onClose={() => setAmount(null)} />}
      {open && <WaitsForDialog work={w} inputs={inputs} log={log} onOpenChange={setOpen} onToggle={(id) => (after.includes(id) ? remove(id) : set((b) => waitFor(b, id)))} />}
    </Field>
  );
}

/** How much of one it waits for: typed (50%, 2h), half in one press, or all; and whether it goes first from then on. */
function WaitPart({ work, wait, set, onClose }: { work: Work[]; wait: ReturnType<typeof waitedFor>[number]; set: (fn: (b: Work) => void, key?: string) => void; onClose: () => void }) {
  const { id, name, part } = wait;
  const [text, setText] = useState(part ? (part.percent ? `${part.percent}%` : wait.says) : "");
  // only what was typed is saved on leaving: a percentage that was there keeps the hours it was, whatever it is now
  const [typed, setTyped] = useState(false);
  const read = partTyped(work, id, text);
  const save = () => typed && typeof read !== "string" && text.trim() && set((b) => waitForPart(b, id, read.part));
  const take = (t: string) => {
    const r = partTyped(work, id, t);
    if (typeof r === "string") return;
    setText(t === "all" ? "" : t);
    setTyped(false);
    set((b) => waitForPart(b, id, r.part));
  };
  return (
    <div role="group" aria-label={`How much of ${name}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className="text-muted-foreground">Starts after</span>
      <Input
        autoFocus
        value={text}
        placeholder="50% or 2h"
        aria-label="How much"
        className="h-6 w-24 px-1.5 text-xs"
        onChange={(e) => (setText(e.target.value), setTyped(true))}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (typeof read === "string") return;
            save();
            onClose();
          }
        }}
      />
      <Button size="xs" variant="outline" onClick={() => take("50%")}>
        Half
      </Button>
      <Button size="xs" variant="outline" onClick={() => (take("all"), onClose())}>
        All
      </Button>
      {text.trim() && <span className={typeof read === "string" ? "text-amber-300" : "text-muted-foreground"}>{typeof read === "string" ? read : `= ${read.says}`}</span>}
      {part && (
        <label className="flex basis-full items-center gap-2 text-muted-foreground">
          <Switch checked={!!part.first} onCheckedChange={(c) => set((b) => goFirst(b, id, c))} aria-label="Then this goes first" />
          Then this goes first: before the rest of {name}, as long as that still makes its deadline
        </label>
      )}
    </div>
  );
}

/** Picks what a task waits for from the shared task list: tasks, and the groups and projects it could wait for as a whole. */
function WaitsForDialog({ work: w, inputs, log, onOpenChange, onToggle }: { work: Work; inputs: PlanInput; log: LogEntry[]; onOpenChange: (o: boolean) => void; onToggle: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const today = useToday();
  const after = w.after ?? [];
  // worked out once, not on every letter typed
  const choices = useMemo(() => waitChoices(inputs, w, log, today), [inputs, w, log, today]);
  const rows = findWaitChoices(choices, q, mode, today, inputs);
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{w.name || "This task"} waits for…</DialogTitle>
          <DialogDescription>Pick what has to be done before it starts (as many as you like). A project or group counts as done when everything in it is.</DialogDescription>
        </DialogHeader>
        <TaskList rows={rows} query={q} onQuery={setQ} today={today} autoFocus series={false} onPick={(r) => onToggle(r.w.id)} selected={(r) => after.includes(r.w.id)} />
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">{after.length ? `Waits for ${after.length}` : "Waits for nothing"}</span>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Where this task is held in place: pinned hours or times (Time…, a drag, Do now,
 * a dragged block, hours set on a day) and time already logged. Pins can be
 * removed here; logged time is history (change it in Review).
 */
function PinsField({ work: w, inputs, log, update }: { work: Work; inputs: PlanInput; log: LogEntry[]; update: Update }) {
  // fixed blocks (0h holds are bookkeeping, not shown)
  const { pins, logged } = heldAndLogged(inputs.locks, log, w.id);
  if (!pins.length && !logged.length) return null;
  return (
    <div className="flex flex-col gap-1 text-xs" aria-label="Pinned and logged">
      {pins.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted-foreground" title="Fixed blocks: held on that day whatever else the plan does, even before what it waits for">Fixed:</span>
          {pins.map(({ l, i }) => (
            <span key={i} className="flex items-center gap-0.5 rounded border border-border px-1.5 py-0.5 tabular-nums">
              {formatShort(l.date)} {l.start ? `${l.start} · ${fmtH(l.hours)}` : `· ${fmtH(l.hours)} held`}
              <button type="button" className="ml-0.5 text-muted-foreground hover:text-red-300" aria-label={`Unfix ${l.date}`} title={l.slot ? "Remove the time range this came from" : "Unfix: the plan decides that day again"} onClick={() => update((d) => unfix(d, l, todayISO()))}>
                <X className="size-3" />
              </button>
            </span>
          ))}
          {pins.length > 1 && (
            <Button size="xs" variant="ghost" onClick={() => update((d) => unfixAll(d, w.id))}>
              Unfix all
            </Button>
          )}
        </div>
      )}
      {logged.length > 0 && (
        <p className="text-muted-foreground tabular-nums" title="Time you checked in; it stays on its day (change it in Review)">
          Logged: {logged.map((a) => `${formatShort(a.date)} · ${fmtLogged(a.hours)}`).join(", ")}
        </p>
      )}
    </div>
  );
}

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="icon-xs" variant="ghost" aria-label={label} title={label} onClick={onClick}>
      <X />
    </Button>
  );
}

function DemandEditor({ work, set }: { work: Work; set: (fn: (b: Work) => void, key?: string) => void }) {
  const dm = work.demand;
  const k = (s: string) => `dm-${s}-${work.id}`;
  switch (dm.kind) {
    case "fixed": {
      const ranged = dm.min !== undefined || dm.max !== undefined;
      const toggle = (
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" title="Let the plan shrink it toward a minimum when time is tight">
          <Switch
            checked={ranged}
            onCheckedChange={(on) => set((b) => setRanged(b, on))}
            aria-label="Range estimate"
          />
          Range
        </label>
      );
      if (!ranged)
        return (
          <div className="flex items-center gap-2">
            <DurationField className="flex-1" value={dm.hours} min={0} step={1} onChange={(v) => set((b) => giveLength(b, v), k("h"))} aria-label="Hours" />
            {toggle}
          </div>
        );
      // keep min ≤ plan ≤ max as any of them is edited
      const put = (which: "min" | "hours" | "max", v: number) =>
        set((b) => setInRange(b, which, v), k(which));
      return (
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <Field label="At least">
              <DurationField value={dm.min ?? dm.hours} min={0} step={0.25} onChange={(v) => put("min", v)} aria-label="At least" />
            </Field>
            <Field label="Plan">
              <DurationField value={dm.hours} min={0} step={0.25} onChange={(v) => put("hours", v)} aria-label="Planned hours" />
            </Field>
            <Field label="At most">
              <DurationField value={dm.max ?? dm.hours} min={0} step={0.25} onChange={(v) => put("max", v)} aria-label="At most" />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Shrinks toward &ldquo;at least&rdquo; when the plan is tight.</p>
            {toggle}
          </div>
        </div>
      );
    }
    case "rate":
      return (
        <div className="flex items-center gap-1.5">
          <DurationField
            className="flex-1"
            value={dm.hours}
            min={0}
            step={0.5}
            onChange={(v) => set((b) => void ((b.demand as typeof dm).hours = v), k("h"))}
            aria-label="Hours"
          />
          <span className="text-xs text-muted-foreground">per</span>
          <NativeSelect
            aria-label="Period"
            value={dm.per}
            onChange={(per) => set((b) => void ((b.demand as typeof dm).per = per))}
            options={[
              { value: "week", label: "week" },
              { value: "month", label: "month" },
            ]}
          />
          {dm.per === "week" && (
            <label className="flex items-center gap-1 text-xs text-muted-foreground" title="Hold every calendar week to its own total (a habit), instead of one total over the whole window">
              <input
                type="checkbox"
                checked={!!dm.each}
                onChange={(e) => set((b) => void (e.target.checked ? ((b.demand as typeof dm).each = true) : delete (b.demand as typeof dm).each))}
              />
              each week
            </label>
          )}
        </div>
      );
    case "share":
      return (
        <Field label={`Weight ${dm.weight.toFixed(1)} — relative to other shares`}>
          <Slider
            min={0.1}
            max={5}
            step={0.1}
            value={dm.weight}
            onValueChange={(v) => set((b) => void ((b.demand as typeof dm).weight = v as number), k("w"))}
            aria-label="Share weight"
          />
        </Field>
      );
    case "fill":
      return (
        <div className="flex gap-1">
          {WEEKDAY_SHORT.map((w, i) => {
            const on = dm.weekdays.includes(i);
            return (
              <button
                key={w}
                type="button"
                aria-pressed={on}
                onClick={() => set((b) => void ((b.demand as typeof dm).weekdays = on ? dm.weekdays.filter((x) => x !== i) : [...dm.weekdays, i].sort()))}
                className={cn("h-7 flex-1 rounded-md border text-xs", on ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground")}
              >
                {w[0]}
              </button>
            );
          })}
        </div>
      );
    case "derived": {
      const { base, total } = contentHours(dm);
      return (
        <div className="flex flex-col gap-1.5 rounded-md bg-muted/40 p-2">
          {dm.items.map((it, idx) => (
            <div key={it.id} className="flex items-center gap-1 text-sm">
              <NumField
                className="w-12"
                value={it.units}
                min={0}
                step={1}
                onChange={(v) => set((b) => void ((b.demand as typeof dm).items[idx].units = v), k(`u${it.id}`))}
                aria-label="Units"
              />
              <Input
                className="h-7 min-w-0 flex-1 px-2 text-sm"
                value={it.label}
                onChange={(e) => set((b) => void ((b.demand as typeof dm).items[idx].label = e.target.value), k(`l${it.id}`))}
                aria-label="Item"
              />
              <span className="text-xs text-muted-foreground">×</span>
              <DurationField
                className="w-20"
                value={it.hoursPerUnit}
                min={0}
                step={0.25}
                onChange={(v) => set((b) => void ((b.demand as typeof dm).items[idx].hoursPerUnit = v), k(`h${it.id}`))}
                aria-label="Hours per unit"
              />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Remove item"
                onClick={() => set((b) => void ((b.demand as typeof dm).items = dm.items.filter((x) => x.id !== it.id)))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            size="xs"
            variant="ghost"
            className="self-start"
            onClick={() => set((b) => void (b.demand as typeof dm).items.push({ id: uid(), label: "Topics", units: 1, hoursPerUnit: 1 }))}
          >
            <Plus /> Item
          </Button>
          <div className="grid grid-cols-2 gap-1.5">
            <Field label="Difficulty ×">
              <NumField value={dm.difficulty} min={0} step={0.1} onChange={(v) => set((b) => void ((b.demand as typeof dm).difficulty = v), k("diff"))} aria-label="Difficulty" />
            </Field>
            <Field label="Volume / credits ×">
              <NumField value={dm.volume} min={0} step={0.1} onChange={(v) => set((b) => void ((b.demand as typeof dm).volume = v), k("vol"))} aria-label="Volume" />
            </Field>
          </div>
          <p className="text-xs tabular-nums text-muted-foreground">
            {fmtH(base)} × {dm.difficulty} × {dm.volume} = <span className="font-medium text-foreground">{fmtH(total)}</span>
          </p>
        </div>
      );
    }
  }
}

export function mixLabel(m: number) {
  return m <= 0 ? "minimum: short tasks in one go" : m < 0.34 ? "big blocks" : m > 0.66 ? "interleaved" : "balanced";
}
