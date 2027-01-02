import { fmtH, fmtLogged } from "@/core/schedule";
import { keepFor, loggedOn, setNoLength } from "@/core/rough-length";
import { giveLength, typedPercent } from "./length";
import { setReminder } from "./task-settings";
import { archiveProblem, archiveWork, onWholePlan } from "@/core/archive";
import { setDay } from "@/core/date-ref";
import { addDays, todayISO } from "@/core/dates";
import { entry, removeEntries, viewLog } from "@/core/log";
import { projectOf } from "@/core/projects";
import { countsFromDone, doneToday, setFromDone, toggleDoneToday } from "@/core/reminders";
import { seriesOf, setStop, stopAt } from "@/core/repeat-stop";
import type { PlanInput, Work } from "@/core/schema";
import { fmtMin } from "@/core/schedule";
import { fieldInfo, fieldProblem, fieldText, readField, type TaskField } from "@/core/task-fields";
import { dayResults } from "@/core/today";
import { addPart, groupWorkSet, hasChildren } from "@/core/work";
import { amountsTyped, freeFrom, openWaitsOf, startNow, stopWaitingFor, toggleFirst, waitersOn, waitForAmounts } from "./waits-for";
import { pickWaits, waitsPicked } from "./row-pick";
import { workRef } from "@/core/text-format";
import { addBar, addStep, nextStep, setAgain, startsAgain, stepName, stepSays, stepsNow, toggleStep, typedMarks, typedStep, setMark, type StepNow } from "./steps";
import { toggleFold } from "./fold";
import { fitSteps, splitDialog, splitOf, stepTimes, timesOpen } from "./steps-split";
import { uid } from "./ids";
import { markJustMade } from "./just-made";
import { ANIMATIONS, animationNamed, EACH_DAY, knownAnimation, randomAnimation } from "./drawings";
import { animationOf, canAnimate, setAnimation } from "./progress-animation";
import { addPaceTime, paceOf } from "./pace";
import { confirmDelete } from "./questions";
import type { Running } from "./run-command";
import { pickedRow, selectedTask, selectedTasks, selectTask } from "./selection";
import { addProject, addTaskBelow, nestTasks, removeTasks, stepTasks, unnestTasks } from "./task-edits";
import { setProgress, setProgressBlocked } from "./selected-view";
import { setSettingsAsked } from "./task-panel";
import { showDoneIn } from "./tree";
import { letGo, letGoText } from "./stale";
import { shows } from "./views";

/** The commands on a task (commands.ts, `task-*`), and those that make one. */

/** What task commands act on by default: the selected task (one made again each time is no task of the plan: another of the selected), else the one in Selection, else the one picked in Tasks. */
export const selectionTarget = ({ inputs, editing }: Pick<Running, "inputs" | "editing">) => [selectedTask(), ...(selectedTasks().length > 1 ? selectedTasks() : []), editing, pickedRow()].find((x): x is string => !!x && !!inputs?.work.some((w) => w.id === x)) ?? null;

/** A task just made: selected, shown in Tasks, its name ready to type over. */
function nameNew({ screen }: Running, id: string) {
  selectTask(id);
  screen.reveal(id);
  screen.rename(id);
}

export function newProject(r: Running) {
  const id = uid();
  r.update((d) => addProject(d, id));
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
/** What it waits for that is picked in its panel. */
const rowsPicked = (w: Work) => waitsPicked(w.id).ids.filter((id) => w.after?.includes(id));
const setEach = ({ update, many }: On, fn: (x: Work) => void) =>
  update((d) => {
    for (const x of d.work) if (many.includes(x.id)) fn(x);
  });

/** The one task alone, whatever else is selected. */
const setOne = ({ update, t }: On, fn: (x: Work) => void) => update((d) => d.work.forEach((x) => x.id === t && fn(x)));

/** An edit of the times its items were given; it says how they stand after it. */
function stepTimesOn(on: On, fn: (x: Work, items: StepNow[]) => void) {
  const s = stepsNow(on.inputs.work, on.log, on.t);
  if (!s) return on.blockTime.say?.(`“${on.w.name}” has no checklist or bar yet.`);
  const after = structuredClone(on.w);
  fn(after, s.items);
  setOne(on, (x) => fn(x, s.items));
  on.blockTime.say?.(stepTimes(after, stepsNow([after], on.log, on.t)!.items).says || "None of its items has a time yet.");
}

/** A task's commands: on the selected one (selection.ts), else the one open in its panel or picked in Tasks. */
const ON_TASK: Record<string, (on: On, id: string) => void> = {
  "task-group"(on) {
    const id = uid();
    on.update((d) => void (d.work = groupWorkSet(d.work, on.many, { id, name: "New group" })));
    nameNew(on, id);
  },
  "task-fold"({ planId, inputs, many, w, blockTime }) {
    if (toggleFold(planId ?? "", inputs.work, many)) {
      // not in sight: said, so a key pressed elsewhere doesn't change it unseen
      if (!shows("tasks")) blockTime.say?.("Folded or unfolded in Tasks.");
    } else blockTime.say?.(many.length > 1 ? "None of the selected tasks has parts, or is in a group." : `“${w.name}” has no parts to fold.`);
  },
  "task-add-part"(on) {
    const id = uid();
    on.update((d) => void (d.work = addPart(d.work, on.t, id)));
    nameNew(on, id);
  },
  "task-add-below"(on) {
    const id = uid();
    on.update((d) => addTaskBelow(d, on.t, id));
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
    // the panel, with the keys on its settings
    setSettingsAsked(true);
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
  async "task-step-add"(on) {
    const v = await on.ask({
      title: `Add to the checklist of ${on.w.name}`,
      hint: "Something to tick, or a bar: “Slides 0/40”. Several at once with commas.",
      fields: [{ label: "Item", value: "", placeholder: "Exercises, Slides 0/40" }],
      check: ([x]) => (x.split(",").some((y) => typedStep(y)) ? null : "A name, like Exercises."),
      ok: "Add",
    });
    if (!v) return;
    setOne(on, (x) => v[0].split(",").forEach((y) => ((s) => s && addStep(x, s, on.today))(typedStep(y))));
  },
  "task-step-bar"(on) {
    setOne(on, (x) => void addBar(x, on.today));
    on.screen.edit(on.t);
  },
  async "task-step-mark"(on) {
    const s = stepsNow(on.inputs.work, on.log, on.t);
    // nothing to mark it with yet: how much of it, as pulling the ring in its panel does
    if (!s) {
      const part = (x: string) => (/^\d+([.,]\d+)?\s*%?$/.test(x.trim()) ? parseFloat(x.replace(",", ".")) / 100 : NaN);
      const no = setProgressBlocked(on, on.t);
      if (no) return on.blockTime.say?.(no);
      const v = await on.ask({ title: `How far is ${on.w.name}?`, hint: "In percent. It gets a bar, which you can also pull in its panel.", fields: [{ label: "Percent done", value: "", placeholder: "40" }], check: ([x]) => (part(x) >= 0 && part(x) <= 1 ? null : "A percentage, 0 to 100."), ok: "Mark it" });
      if (v) setProgress(on, on.t, part(v[0]), on.today);
      return;
    }
    const v = await on.ask({
      title: `How far is ${on.w.name}?`,
      hint: s.items.map(stepSays).join(" · "),
      fields: [{ label: "Now at", value: "", placeholder: s.items.some((i) => i.bar) ? "30, +5, 60%" : stepName(nextStep(s) ?? s.items[0]) }],
      check: ([x]) => ((r) => (typeof r === "string" ? r : null))(typedMarks(s, x)),
      ok: "Mark it",
    });
    const r = v && typedMarks(s, v[0]);
    if (!r || typeof r === "string") return;
    on.record(r.flatMap((x) => setMark(on.t, x.step, x.value, on.today)));
  },
  "task-step-next"(on) {
    const s = stepsNow(on.inputs.work, on.log, on.t);
    const next = s && nextStep(s);
    if (!s || !next) return on.blockTime.say?.(s ? "Everything on it is ticked." : `“${on.w.name}” has no checklist or bar yet.`);
    on.record(next.bar ? setMark(on.t, next, next.value + 1, on.today) : toggleStep(on.t, next, on.today));
    on.blockTime.say?.(stepSays({ ...next, value: next.bar ? Math.min(next.max, next.value + 1) : 1, done: !next.bar }));
  },
  "task-step-again"(on) {
    if (!on.w.steps) return on.blockTime.say?.(`“${on.w.name}” has no checklist or bar yet.`);
    const to = !startsAgain(on.w.steps);
    setOne(on, (x) => setAgain(x, to));
    on.blockTime.say?.(to ? "Its checklist starts again each time." : "Its checklist goes on where it was.");
  },
  "task-step-times"(on) {
    timesOpen.set(!timesOpen.get());
    on.screen.edit(on.t);
  },
  "task-step-share": (on) => stepTimesOn(on, (x, items) => fitSteps(x, items, true)),
  "task-step-fit": (on) => stepTimesOn(on, (x, items) => fitSteps(x, items)),
  "task-step-length": (on) =>
    stepTimesOn(on, (x, items) => {
      const { make } = stepTimes(x, items);
      if (make) giveLength(x, make / 60);
    }),
  "task-step-split"(on) {
    const s = splitOf(on.inputs, on.log, on.t, on.today);
    if (typeof s === "string") on.blockTime.say?.(s);
    else splitDialog.open(on.t);
  },
  "task-step-clear"(on) {
    if (!on.w.steps) return on.blockTime.say?.(`“${on.w.name}” has no checklist or bar yet.`);
    setOne(on, (x) => void delete x.steps);
    on.blockTime.say?.(`The checklist of “${on.w.name}” is gone. Undo brings it back, with its marks.`);
  },
  "task-pace-add"(on) {
    const p = paceOf(on.inputs, on.log, on.t);
    if (!p) return on.blockTime.say?.(`“${on.w.name}” has no pace yet: mark how far it is twice, with half an hour logged.`);
    const { add } = p;
    if (!add) return on.blockTime.say?.(p.says);
    on.update((d) => addPaceTime(d, on.log, add));
    on.blockTime.say?.(`“${add.name}” has ${fmtMin(add.hours * 60)} more.`);
  },
  "task-waits-first"(on) {
    if (!on.w.afterPart) return on.blockTime.say?.(`“${on.w.name}” doesn't wait for part of a task.`);
    // the rows picked in its panel, else every part it waits for
    setEach(on, (x) => void toggleFirst(x, rowsPicked(x)));
  },
  "task-waits-pick"({ screen, t, w, blockTime }) {
    if (!w.after?.length) return blockTime.say?.(`“${w.name}” waits for nothing.`);
    pickWaits(t, { current: w.after[0], ids: [...w.after], anchor: w.after[0] });
    screen.edit(t);
    screen.focusWaits();
  },
  async "task-waits-amount"(on) {
    const { inputs, w } = on;
    if (!w.after?.length) return on.blockTime.say?.(`“${w.name}” waits for nothing.`);
    const picked = rowsPicked(w);
    const ids = picked.length ? picked : w.after;
    const v = await on.ask({
      title: `How much of ${ids.map((id) => workRef(inputs.work, id)).join(", ")}?`,
      hint: `How much has to be planned before “${w.name}” can start. ${ids.length > 1 ? "The same for each of them; one that is shorter is waited for whole." : "50%, 2h, or all."}`,
      fields: [{ label: "How much", value: "", placeholder: "50%, 2h, all" }],
      check: ([x]) => (x.trim() ? (amountsTyped(inputs.work, ids, x).find((r) => r.wrong)?.says ?? null) : "50%, 2h, or all."),
      ok: "Set",
    });
    if (v) setOne(on, (x) => waitForAmounts(x, amountsTyped(inputs.work, ids, v[0])));
  },
  "task-waits-remove"(on) {
    const ids = rowsPicked(on.w);
    if (!ids.length) return on.blockTime.say?.(on.w.after?.length ? "Pick what it shouldn't wait for in its panel first (Waits for)." : `“${on.w.name}” waits for nothing.`);
    setOne(on, (x) => ids.forEach((id) => stopWaitingFor(x, id)));
  },
  "task-start-now"({ inputs, log, update, t, w, blockTime }) {
    if (!openWaitsOf(inputs, log, t).length) return blockTime.say?.(`“${w.name}” waits for nothing.`);
    update((d) => void startNow(d, log, t));
    blockTime.say?.(`“${w.name}” can start now. Undo makes it wait again.`);
  },
  "task-free-next"({ inputs, log, update, t, w, blockTime }) {
    const next = waitersOn(inputs, log, t);
    if (!next.length) return blockTime.say?.(`Nothing waits for “${w.name}”.`);
    update((d) => next.forEach((x) => freeFrom(d, log, x.id, t)));
    blockTime.say?.(`${next.map((x) => `“${x.name}”`).join(", ")} can start now. Undo makes ${next.length === 1 ? "it" : "them"} wait again.`);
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
  "task-no-length"(on) {
    const fit = new Set(on.inputs.work.filter((x) => on.many.includes(x.id) && !fieldProblem("length", x, on.inputs.work) && !x.repeat).map((x) => x.id));
    if (!fit.size) return on.blockTime.say?.(on.w.repeat ? "What repeats needs a length for each time." : (fieldProblem("length", on.w, on.inputs.work) ?? ""));
    setEach(on, (x) => void (fit.has(x.id) && setNoLength(x)));
    on.blockTime.say?.("Planned an hour at a time until you tick it.");
  },
  async "task-length-done"({ inputs, log, t, w, update, ask, blockTime }) {
    const why = fieldProblem("length", w, inputs.work) ?? (w.demand.kind === "fixed" ? null : `“${w.name}” has no single length.`);
    if (why) return blockTime.say?.(why);
    const logged = loggedOn(inputs.work, log, t);
    const v = await ask({
      title: `How much of ${w.name} is done?`,
      hint: `${fmtLogged(logged)} logged on it. Type 40%, “40% slower” (the rest takes a quarter more) or “40% much slower” (half more).`,
      fields: [{ label: "Done", value: "", placeholder: "40%" }],
      check: ([x]) => {
        const r = typedPercent(x, logged);
        return typeof r === "string" ? r : null;
      },
      ok: "Set the length",
    });
    const r = v && typedPercent(v[0], logged);
    if (!r || typeof r === "string") return;
    update((d) => d.work.forEach((x) => x.id === t && giveLength(x, r.total)));
    blockTime.say?.(`${w.name}: ${fmtH(r.left)} left, ${fmtH(r.total)} in all.`);
  },
  async "task-keep-days"(on) {
    const v = await on.ask({
      title: `Keep ${on.many.length > 1 ? `${on.many.length} tasks` : on.w.name} on the list`,
      hint: "Seen on each of those days from today, with no time planned for it; it goes by itself after the last. Time can still be logged on it.",
      fields: [{ label: "Days", value: "5", placeholder: "5" }],
      check: ([x]) => (/^\d{1,3}$/.test(x.trim()) && Number(x) >= 1 ? null : "A number of days, like 5."),
      ok: "Keep it",
    });
    if (!v) return;
    const fit = new Set(on.many.filter((x) => !hasChildren(on.inputs.work, x)));
    if (!fit.size) return on.blockTime.say?.("A project can't be kept this way, its tasks can.");
    setEach(on, (x) => {
      if (!fit.has(x.id)) return;
      delete x.repeat;
      setReminder(x, true, on.today);
      keepFor(x, Number(v[0]), on.today);
    });
  },
  "task-archive"({ inputs, log, update, t, w, today, blockTime }) {
    const why = archiveProblem(inputs, log, t);
    if (why) return blockTime.say?.(why);
    update(onWholePlan((d) => archiveWork(d, t, today)));
    blockTime.say?.(`“${w.name}” is archived. Undo, or Restore in the Archived view, brings it back.`);
  },
  "task-keep"(on) {
    setEach(on, (x) => void (x.kept = on.today));
    on.blockTime.say?.(`${on.many.length > 1 ? `${on.many.length} tasks are` : `“${on.w.name}” is`} kept: untouched counts from today.`);
  },
  "task-let-go"({ inputs, many, update, w, today, blockTime }) {
    update(letGo(many, today));
    blockTime.say?.(many.length > 1 ? `${many.length} tasks are dropped and archived (parts leave with their project). Undo brings them back.` : letGoText(w.name, inputs.work.some((x) => x.id === w.id && x.parent)));
  },
  ...Object.fromEntries(["none", EACH_DAY, ...ANIMATIONS.map((a) => a.id)].map((x) => [`task-animation-${x}`, animate])),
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
/** The task's project gets a progress animation, or none. */
function animate({ inputs, t, w, update, blockTime }: On, id: string) {
  const p = projectOf(inputs.work, t);
  if (!p || !canAnimate(inputs.work, p)) return blockTime.say?.(`“${w.name}” is in no project: only a project has a progress animation.`);
  const had = animationOf(p);
  const to = id === "task-animation-random" ? randomAnimation(had, Math.random()) : knownAnimation(id.slice("task-animation-".length));
  if (had === to) return blockTime.say?.(to ? `“${p.name}” has ${animationNamed(to).the} already.` : `“${p.name}” has no progress animation.`);
  update((d) => d.work.forEach((x) => x.id === p.id && setAnimation(x, to)));
  blockTime.say?.(to ? `“${p.name}” has ${animationNamed(to).the}: it's in its panel. “Show it in Focus” there puts it in the place of the day's.` : `“${p.name}” has no progress animation any more.`);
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
  update((d) => (id === "task-nest" ? nestTasks(d, many) : id === "task-unnest" ? unnestTasks(d, many) : stepTasks(d, many, id === "task-move-up" ? -1 : 1, unseen)));
}
