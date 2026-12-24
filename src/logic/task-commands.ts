import { archiveProblem, archiveWork, onWholePlan } from "@/core/archive";
import { setDay } from "@/core/date-ref";
import { addDays, todayISO } from "@/core/dates";
import { entry, removeEntries, viewLog } from "@/core/log";
import { projectOf } from "@/core/projects";
import { countsFromDone, doneToday, setFromDone, toggleDoneToday } from "@/core/reminders";
import { seriesOf, setStop, stopAt } from "@/core/repeat-stop";
import type { PlanInput, Work } from "@/core/schema";
import { fieldInfo, fieldProblem, fieldText, readField, type TaskField } from "@/core/task-fields";
import { dayResults } from "@/core/today";
import { addBelow, addPart, groupWorkSet, hasChildren, indentWorkSet, moveWorkSet, outdentWorkSet } from "@/core/work";
import { PALETTE, uid } from "./ids";
import { markJustMade } from "./just-made";
import { confirmDelete } from "./questions";
import type { Running } from "./run-command";
import { pickedRow, selectedTask, selectedTasks, selectTask } from "./selection";
import { removeTasks } from "./task-edits";
import { setMoreSettings } from "./task-panel";
import { showDoneIn } from "./tree";

/** The commands on a task (commands.ts, `task-*`), and those that make one. */

/** What task commands act on by default: the selected task, else the one in Selection, else the one picked in Tasks. */
export const selectionTarget = ({ inputs, editing }: Pick<Running, "inputs" | "editing">) => [selectedTask(), editing, pickedRow()].find((x): x is string => !!x && !!inputs?.work.some((w) => w.id === x)) ?? null;

/** A task just made: selected, shown in Tasks, its name ready to type over. */
function nameNew({ screen }: Running, id: string) {
  selectTask(id);
  screen.reveal(id);
  screen.rename(id);
}

export function newProject(r: Running) {
  const id = uid();
  r.update((d) => {
    const top = d.work.filter((w) => w.parent === undefined).length;
    d.work.push({ id, name: `Project ${top + 1}`, color: PALETTE[top % PALETTE.length], demand: { kind: "fixed", hours: 0 } });
  });
  nameNew(r, id);
}

/** The tasks a command is on. */
interface On extends Running {
  inputs: PlanInput;
  /** the task */
  t: string;
  w: Work;
  /** it, or every selected one when it is one of them (selection.ts): the commands that make sense on many run on all, as one step (one Undo) */
  many: string[];
  today: string;
}
const setEach = ({ update, many }: On, fn: (x: Work) => void) =>
  update((d) => {
    for (const x of d.work) if (many.includes(x.id)) fn(x);
  });

/** A task's commands: on the selected one (selection.ts), else the one open in its panel or picked in Tasks. */
const ON_TASK: Record<string, (on: On, id: string) => void> = {
  "task-group"(on) {
    const id = uid();
    on.update((d) => void (d.work = groupWorkSet(d.work, on.many, { id, name: "New group" })));
    nameNew(on, id);
  },
  "task-add-part"(on) {
    const id = uid();
    on.update((d) => void (d.work = addPart(d.work, on.t, id)));
    nameNew(on, id);
  },
  "task-add-below"(on) {
    const id = uid();
    on.update((d) => void (d.work = addBelow(d.work, on.t, id, PALETTE)));
    markJustMade(id);
    nameNew(on, id);
  },
  "task-color"({ w, inputs, screen }) {
    // the root's colour in Tasks
    let root: Work | undefined = w;
    for (let n = 0; root?.parent !== undefined && n <= inputs.work.length; n++) root = inputs.work.find((x) => x.id === root!.parent) ?? undefined;
    if (!root) return;
    screen.reveal(root.id);
    screen.openColor(root.id);
  },
  "task-move-to": ({ screen, many }) => screen.place(many),
  "task-rename": ({ screen, t }) => screen.rename(t),
  "task-open": ({ screen, t }) => screen.edit(t),
  "task-details"({ screen, t }) {
    // the panel with More settings unfolded (the Plan tab's old sliders button)
    setMoreSettings(true);
    screen.edit(t);
  },
  "task-find": ({ screen, t }) => screen.reveal(t),
  "task-project"({ inputs, screen, t }) {
    const p = projectOf(inputs.work, t);
    if (!p || p.id === t) return;
    selectTask(p.id);
    screen.reveal(p.id);
  },
  "task-did-earlier"({ inputs, sched, log, record, many, today }) {
    // Today's results: the task's time not done on earlier days, logged as done on those days
    const items = dayResults(inputs, sched, log, today).flatMap((r) => r.notDone.filter((m) => many.includes(m.workId)).map((m) => ({ ...m, date: r.date })));
    if (items.length) record(items.map((m) => entry({ kind: "checkin", workId: m.workId, date: m.date, hours: m.hours, block: "day", outcome: "done" })));
  },
  "task-done": finish,
  "task-done-today": finish,
  "task-deadline-week": (on) => setEach(on, (x) => void setDay(x, "deadline", addDays(on.today, 7))),
  "task-essential"(on) {
    // all the same way: the opposite of the current one's
    const to = !(on.w.essential ?? !!on.w.setTime);
    setEach(on, (x) => void (x.essential = to));
  },
  "task-from-done"(on) {
    const { inputs, many, w, blockTime } = on;
    // only reminders every N days can (core/reminders.ts); all the same way: the opposite of the first one's
    const fit = inputs.work.filter((x) => many.includes(x.id) && x.reminder && x.repeat && !x.repeat.weekdays?.length);
    if (!fit.length) return blockTime.say?.(`“${w.name}” isn't a reminder every so many days.`);
    const to = !countsFromDone(fit[0]);
    setEach(on, (x) => void (fit.some((f) => f.id === x.id) && setFromDone(x, to)));
    blockTime.say?.(to ? "The next one counts from the day you tick it." : "It stays on its dates, ticked late or not.");
  },
  "task-archive"({ inputs, log, update, t, w, today, blockTime }) {
    const why = archiveProblem(inputs, log, t);
    if (why) return blockTime.say?.(why);
    update(onWholePlan((d) => archiveWork(d, t, today)));
    blockTime.say?.(`“${w.name}” is archived. Undo, or Restore in the Archived view, brings it back.`);
  },
  "task-delete": (on) => void remove(on),
  "task-move-up": move,
  "task-move-down": move,
  "task-nest": move,
  "task-unnest": move,
};

export function runTaskCommand(id: string, r: Running, given: string | null) {
  const { inputs } = r;
  // a repeating task's stop (core/repeat-stop.ts): also from one of its occurrences, which is no task of the plan
  if (id.startsWith("task-repeat-") && inputs) return repeatStop(id, { ...r, inputs }, given);
  const t = given ?? selectionTarget(r);
  const w = t ? inputs?.work.find((x) => x.id === t) : undefined;
  if (!t || !w || !inputs) return;
  const set = selectedTasks().filter((x) => inputs.work.some((y) => y.id === x));
  const many = !given && set.length > 1 && set.includes(t) ? set : [t];
  const on: On = { ...r, inputs, t, w, many, today: todayISO() };
  if (id.startsWith("task-status-")) {
    const s = id.slice(12) as "next" | "inbox" | "backlog" | "dropped";
    setEach(on, (x) => {
      if (s === "next") delete x.status;
      else x.status = s;
    });
  } else if (id.startsWith("task-set-")) void setField(on, id.slice(9) as TaskField);
  else ON_TASK[id]?.(on, id);
}

function repeatStop(id: string, r: Running & { inputs: PlanInput }, given: string | null) {
  const { inputs, update, screen } = r;
  const occ = [selectedTask(), r.editing].find((x) => x && seriesOf(inputs.work, x));
  const s = !given && occ ? seriesOf(inputs.work, occ) : null;
  if (id === "task-repeat-stop") {
    const target = s?.template.id ?? given ?? selectionTarget(r);
    if (!target) return;
    setMoreSettings(true);
    screen.edit(target);
    screen.editRepeatStop();
  } else if (s) {
    const stop = stopAt(s.template, inputs.horizon.start, id === "task-repeat-cut" ? addDays(s.date, -1) : s.date);
    if (stop) update((d) => setStop(d, s.template.id, stop));
  }
}

function finish({ inputs, log, record, many, today }: On, id: string) {
  // a reminder is done for today (a repeating one is ticked for the day, a one-off marked done: core/reminders.ts),
  // so D never ends a repeating reminder for good; Finish in its panel still does (user's go-ahead, 14 Dec 2026)
  const v = viewLog(log);
  const rems = many.map((x) => inputs.work.find((y) => y.id === x)).filter((x): x is Work => !!x?.reminder);
  const rest = id === "task-done" ? many.filter((x) => !rems.some((r) => r.id === x)) : [];
  // all done already: take that back; else mark the rest done
  const allRems = rems.every((x) => doneToday(x, today, v));
  const allRest = rest.every((x) => v.done.has(x));
  record([
    ...rems.filter((x) => allRems || !doneToday(x, today, v)).flatMap((x) => toggleDoneToday(log, x, today)),
    ...(allRest ? removeEntries(log, (e) => e.kind === "done" && rest.includes(e.workId)) : rest.filter((x) => !v.done.has(x)).map((x) => entry({ kind: "done", workId: x, date: today }))),
  ]);
}

/** A value for a field of the tasks (core/task-fields.ts), asked for. */
async function setField({ inputs, many, w, today, update, ask }: On, field: TaskField) {
  const info = fieldInfo(field);
  const all = inputs.work.filter((x) => many.includes(x.id));
  // on several, those that can have it (a group's length comes from its parts)
  const fit = all.filter((x) => !fieldProblem(field, x, inputs.work));
  const values = new Set(fit.map((x) => fieldText(field, x)));
  const v = await ask({
    title: fit.length > 1 ? `${info.label} of ${fit.length} tasks` : `${info.label} of ${(fit[0] ?? w).name}`,
    hint: `${info.hint}${field === "length" ? "" : " “none” clears it."}${fit.length && fit.length < all.length ? ` Left out: ${all.length - fit.length} that can't have one.` : ""}`,
    fields: [{ label: info.label, value: values.size === 1 ? [...values][0] : "", placeholder: info.example }],
    check: ([text]) => {
      if (!fit.length) return fieldProblem(field, w, inputs.work);
      for (const x of fit) {
        const r = readField(field, text, { input: inputs, today }, x.id);
        if (!r.ok) return r.error;
      }
      return null;
    },
    ok: "Set",
  });
  if (!v) return;
  const r = readField(field, v[0], { input: inputs, today });
  const ids = new Set(fit.map((x) => x.id));
  if (r.ok) update((d) => d.work.forEach((x) => ids.has(x.id) && r.apply(x)));
}

async function remove({ inputs, many, w, update, editing, screen }: On) {
  // one task goes at once (Undo brings it back); one with parts, or several, asks first
  const parts = many.some((x) => hasChildren(inputs.work, x));
  if ((many.length > 1 || parts) && !(await confirmDelete(w.name, parts, many.length))) return;
  update((d) => removeTasks(d, many));
  if (editing && many.includes(editing)) screen.edit(null);
  selectTask(null);
}

/** Up, down, into the one above, out of its parent. */
function move({ planId, log, sched, update, many }: On, id: string) {
  // a loose task steps over the done ones Tasks doesn't show, as its row's keys do
  const unseen = showDoneIn(planId ?? "") ? undefined : new Set([...viewLog(log).done.keys(), ...(sched?.buckets ?? []).filter((b) => b.doneOn).map((b) => b.id)]);
  update((d) => {
    d.work = id === "task-move-up" ? moveWorkSet(d.work, many, -1, unseen) : id === "task-move-down" ? moveWorkSet(d.work, many, 1, unseen) : id === "task-nest" ? indentWorkSet(d.work, many) : outdentWorkSet(d.work, many);
  });
}
