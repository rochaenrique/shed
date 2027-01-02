import { readFieldRef, refOf, refText, setDay } from "@/core/date-ref";
import { confirmDelete } from "./questions";
import { scopesOf } from "@/core/block-marks";
import { withTime } from "@/core/due-time";
import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { blockOfTask, isBlockChange, readBlockLength } from "@/core/block-length";
import { hasListDays, isListDay } from "@/core/day-kind";
import { happensOn, originOf, toClock, usualTime } from "@/core/events";
import { fmtH, fmtMin, type Schedule } from "@/core/schedule";
import { isGenerated } from "@/core/gen-name";
import { genToText, parseGen } from "@/core/gen-text";
import { genTag, withGenIds } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { ranked, readDate, type PaletteScope } from "@/core/palette";
import { isProject } from "@/core/projects";
import { dueBeforeExam, eventProject, linkOf, markerProject, reminderProject, setProjectLink, type Linkable } from "@/core/project-link";
import { parseScheduleCommand } from "@/core/schedule-command";
import { applyEdit, describeEdit, moveDayProblem, previewEdits, type ScheduleEdit } from "@/core/schedule-edits";
import { typedField } from "@/core/task-fields";
import { parseDay } from "@/core/text-format";
import { colorHex, colorName, RULE_COLORS } from "@/core/color-rules";
import { addCycleEvent, cycleOf, makeCycle, moveCycleEvent, removeEvents, setCycleLength, setCycleStart } from "@/core/cycle";
import { eventLit, parseEventQuery, runEventQuery } from "@/core/event-query";
import { tripProblem, tripTime } from "@/core/day-trips";
import { dayTrips } from "./day-trip";
import { hitMeta } from "./event-hits";
import { findSettings } from "./settings";
import { countsFromDone, setFromDone } from "@/core/reminders";
import { repeatText } from "@/core/repeat";
import { seriesOf, setStop, stopAt, stopOf, stopText, type RepeatStop } from "@/core/repeat-stop";
import type { CalendarEvent, ColorRule, PlanInput, Work } from "@/core/schema";
import type { TaskRow } from "@/core/task-rows";
import { hasChildren } from "@/core/work";
import { readStopFor } from "./repeat-stop";
import { availableCommands, type Command, commandTarget, noteRecent, recentCommands, runCommand, runCommandOn } from "./commands";
import { addGenerator } from "./event-generates";
import { fieldRows } from "./field-rows";
import { eventLength, eventTakesOf, setEventTakes, setTakesOn, takesTyped, type Takes } from "./event-takes";
import { uid } from "./ids";
import { toggleDone } from "./log-edits";
import { pickedBlock, setMarks } from "./marks";
import { keysFor } from "./keymap";
import { hiddenCategories, routineCategories, routineProjects, toggleCategory } from "./routine-filter";
import { chooseLayout, LAYOUT_KEYS, layoutList } from "./layouts";
import type { BlockTime } from "./block-time";
import type { Lits } from "./lit";
import type { Mutator, RecordLog } from "./session";
import { newCycleStart } from "./plan-edits";
import { removeTasks } from "./task-edits";

/**
 * What the command palette (the task browser) offers for what is typed, and what each row does: commands, days, projects,
 * events and markers, what can be done to one of them, and the current task's fields (field-rows.ts).
 */
export interface PaletteRow {
  key: string;
  /** the heading it goes under */
  group: string;
  label: string;
  /** an occurrence that isn't on: its label is drawn struck through */
  off?: boolean;
  meta?: string;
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
  /** a command row: its keymap id */
  keyId?: string;
  /** the letters its search matched, when they aren't the typed words (events by a date or a kind) */
  lit?: Lits;
}

/** What the palette's rows can do, from the task browser and the planner. */
export interface PaletteCtx {
  inputs: PlanInput;
  log: LogEntry[];
  today: ISODate;
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  /** closes the browser */
  close: () => void;
  /** a line of feedback in the browser ("Finished …") */
  say: (text: string) => void;
  onEdit?: (id: string) => void;
  onFind: (id: string) => void;
  onShowDay?: (date: ISODate, workId?: string) => void;
  onOpenEvent?: (eventId: string, date: ISODate | null) => void;
  /** the lister of events and markers, starting from `query`; `pickFor`: the pick becomes that task's deadline or start */
  onBrowse?: (query: string, pickFor?: { workId: string; field: "deadline" | "start" }) => void;
  /** the plan on screen, and how one block of it is changed (`$ +30m`) */
  sched?: Schedule | null;
  blockTime?: BlockTime;
  /** put this in the search box (a command that takes an argument starts it) */
  setQuery?: (q: string) => void;
}

/**
 * Commands that take an argument: picking one starts the line in the box, and what's typed after it
 * is read as a schedule line (hours, work during) or a project's name.
 */
const ARG_COMMANDS = [
  { key: "today-hours", title: "Change today's hours…", keywords: "time available capacity day", start: "today's hours " },
  { key: "day-hours", title: "Hours on a day…", keywords: "time available capacity fri monday", start: "hours on " },
  { key: "project", title: "Go to project…", keywords: "open find jump", start: "project " },
  { key: "work-during", title: "Work during an event…", keywords: "class lunch meeting share", start: "work during " },
  { key: "colour", title: "Colour a kind of event…", keywords: "color conditional highlight rule exam day tint", start: "colour " },
  // `$` alone does it (core/palette.ts)
  { key: "current-task", title: "Change the current task… ($)", keywords: "selected task field priority deadline length edit set quick", start: "$" },
];

const day = (d: ISODate, today: ISODate) => (d === today ? "today" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);

/** The next day an event happens, from today (or its last one, if it's over); one moved to another day counts there. */
function nextOccurrence(e: CalendarEvent, input: PlanInput, today: ISODate): ISODate | null {
  const { start, end } = input.horizon;
  const days: ISODate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!happensOn(e, d, input.horizon, input)) continue;
    const moved = input.eventChanges.find((c) => c.eventId === e.id && c.date === d && !c.cancel && c.day !== undefined);
    days.push(moved?.day ?? d);
  }
  days.sort();
  return days.find((d) => d >= today) ?? days[days.length - 1] ?? null;
}

/** Was the occurrence of `eventId` shown on `date` changed (cancelled, moved there or away, replaced…)? */
const changedOn = (input: PlanInput, eventId: string, date: ISODate) => input.eventChanges.some((c) => c.eventId === eventId && (c.date === date || (c.day === date && !c.cancel)));

const eventWhen = (e: CalendarEvent) =>
  `${e.date ? formatShort(e.date) : e.everyDays ? `every ${e.everyDays} days` : (e.weekdays ?? []).map((w) => WEEKDAY_SHORT[w]).join(", ")} ${usualTime(e)}`;

/**
 * The palette's rows for a query, before the tasks: in `all`, the commands
 * that match by name (a few), a day to open, then projects and events; in
 * `commands` (`>`), every matching command (recent first when empty) and a
 * schedule line; in `results` (`/`), projects and events only.
 */
export function paletteRows(scope: PaletteScope, text: string, ctx: PaletteCtx): PaletteRow[] {
  const { inputs, today } = ctx;
  const out: PaletteRow[] = [];
  const run = (c: Command) => {
    noteRecent(c.id);
    ctx.close();
    runCommand(c.id);
  };
  // a command on a task acts on the selection; with none, picking it starts its line to name the task
  const targetName = commandTarget()?.name;
  const cmdRow = (c: Command): PaletteRow => ({
    key: `c-${c.id}`,
    group: c.group === "Go to" ? "Go to" : "Commands",
    label: c.title,
    ...(c.arg && { meta: targetName ? `on ${targetName} · or type "${c.arg} …"` : `type "${c.arg} …" and a task` }),
    shortcut: keysFor(`cmd:${c.id}`)[0] ?? c.shortcut,
    keyId: `cmd:${c.id}`,
    onPick: () => (c.arg && !targetName && ctx.setQuery ? ctx.setQuery(`>${c.arg} `) : run(c)),
  });
  // "project of thesis", "done lab report": a task command on the task named, not the selection
  const onTask = (): PaletteRow[] => {
    const t = text.trim();
    const withArg = availableCommands()
      .filter((c) => c.arg && t.toLowerCase().startsWith(`${c.arg} `))
      .sort((a, b) => b.arg!.length - a.arg!.length);
    const c = withArg[0];
    if (!c) return [];
    const q = t.slice(c.arg!.length).trim();
    if (!q) return [];
    return ranked(inputs.work, q, (w) => [w.name], 6).map((w) => ({
      key: `on-${c.id}-${w.id}`,
      group: "Commands",
      label: `${c.title}: ${w.name}`,
      color: w.color,
      onPick: () => {
        noteRecent(c.id);
        ctx.close();
        runCommandOn(c.id, w.id);
      },
    }));
  };

  if (scope !== "results") {
    if (scope === "commands" && !text) {
      const recent = recentCommands()
        .map((id) => availableCommands().find((c) => c.id === id))
        .filter((c): c is Command => !!c);
      out.push(...recent.map((c) => ({ ...cmdRow(c), key: `r-${c.id}`, group: "Recent" })));
      out.push(...availableCommands().map(cmdRow));
    } else if (text) {
      out.push(...onTask());
      // "project Thesis": go to it
      const pq = text.match(/^(?:go to\s+)?project\s+(.+)$/i);
      if (pq)
        for (const p of ranked(inputs.work.filter((w) => isProject(inputs.work, w)), pq[1], (w) => [w.name], 6))
          out.push({ key: `gp-${p.id}`, group: "Go to", label: `Go to project ${p.name}`, color: p.color, onPick: () => (ctx.close(), ctx.onFind(p.id)) });
      out.push(...colourRows(text, ctx));
      // a command that takes an argument, found by name: picking it starts its line
      if (ctx.setQuery && !pq)
        for (const a of ranked(ARG_COMMANDS, text, (x) => [x.title, x.keywords], scope === "commands" ? 4 : 2))
          if (!text.toLowerCase().startsWith(a.start.trim().toLowerCase()))
            out.push({ key: `arg-${a.key}`, group: "Commands", label: a.title, meta: `type: ${a.start}…`, onPick: () => ctx.setQuery!(a.start === "$" ? "$" : `>${a.start}`) });
      // a schedule line (">no class Dec 8"): with `>` only, so a task search never applies one by Enter
      if (scope === "commands") {
        const r = parseScheduleCommand(text, inputs, today);
        if (r.ok && r.edits.length) {
          const { preview } = previewEdits(inputs, r.edits, uid);
          const what = r.edits.length === 1 ? describeEdit(inputs, r.edits[0]) : `${r.edits.length} changes`;
          const effects = [
            preview.hours ? `${preview.hours > 0 ? "+" : ""}${+preview.hours.toFixed(2)}h of work time` : "",
            preview.added.length ? `${preview.added.length} tasks added` : "",
            preview.removed.length ? `${preview.removed.length} tasks removed` : "",
          ].filter(Boolean);
          out.push({
            key: "sched-line",
            group: "Schedule change",
            label: `Apply: ${what}`,
            meta: effects.join(" · "),
            onPick: () => {
              ctx.update((d) => {
                for (const e of r.edits) applyEdit(d, e, uid);
              });
              ctx.say(`Applied: ${what}. Undo brings it back.`);
            },
          });
        }
      }
      const date = readDate(text, today);
      if (date && ctx.onShowDay)
        out.push({ key: `d-${date}`, group: "Go to", label: `${day(date, today)} in the calendar`, onPick: () => (ctx.close(), ctx.onShowDay!(date)) });
      // the window layouts by name ("layout Exams", or just its name)
      const lq = text.replace(/^(?:go to\s+)?layout\s*/i, "") || text;
      layoutList().forEach((l, i) => {
        if (ranked([l], lq, (x) => [x.name], 1).length)
          out.push({ key: `l-${l.id}`, group: "Go to", label: `Layout: ${l.name}`, shortcut: LAYOUT_KEYS[i] ? keysFor(LAYOUT_KEYS[i])[0] : undefined, keyId: LAYOUT_KEYS[i], onPick: () => (ctx.close(), chooseLayout(l.id)) });
      });
      // the Dates calendar's categories: "hide lunch", "show bike"
      {
        const hidden = hiddenCategories();
        for (const c of routineCategories(inputs.events)) {
          const label = `Dates: ${hidden.has(c.key) ? "show" : "hide"} ${c.key}`;
          if (ranked([{ label, kw: "dates calendar filter category kind routine week" }], text, (x) => [x.label, x.kw], 1).length)
            out.push({ key: `rc-${c.key}`, group: "Commands", label, onPick: () => (ctx.close(), toggleCategory(c.key)) });
        }
      }
      for (const p of routineProjects(inputs.events, inputs.work)) {
        const label = `Routine: ${hiddenCategories().has(p.key) ? "show" : "hide"} the events of ${p.name}`;
        if (ranked([{ label, kw: "routine calendar week filter project" }], text, (x) => [x.label, x.kw], 1).length)
          out.push({ key: `rp-${p.key}`, group: "Commands", label, onPick: () => (ctx.close(), toggleCategory(p.key)) });
      }
      const cmds = ranked(availableCommands(), text, (c) => [c.title, c.keywords], scope === "commands" ? Infinity : 4);
      // mixed in with tasks: only commands found by name, so a task search isn't crowded out
      // (one that takes something away needs its words as they are: "water" is a letter from "later")
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      const byName = (c: Command) => (c.removes ? words.every((w) => c.title.toLowerCase().includes(w)) : ranked([c], text, (x) => [x.title], 1).length > 0);
      out.push(...(scope === "commands" ? cmds : cmds.filter(byName)).map(cmdRow));
      // a setting: goes to it. Switching it at once is a command's, where it has one
      for (const s of scope === "commands" ? findSettings(text) : findSettings(text, 3, true))
        out.push({ key: `s-${s.id}`, group: "Settings", label: s.name, meta: s.where === "desktop" ? `Desktop settings · ${s.group}` : s.group, onPick: () => (ctx.close(), runCommand(`setting-${s.id}`)) });
    }
  }

  if (scope !== "commands" && text) {
    const projects = inputs.work.filter((w) => isProject(inputs.work, w));
    for (const p of ranked(projects, text, (w) => [w.name], 4))
      out.push({ key: `p-${p.id}`, group: "Projects", label: p.name, color: p.color, meta: "Tab: actions", workId: p.id, onPick: () => (ctx.close(), ctx.onFind(p.id)) });
    // a search by date, order, category or project lists occurrences and markers; a name lists what has it
    const found = eventRows(text, ctx);
    if (found) out.push(...found);
    else out.push(...linkItemRows(text, ctx));
    for (const e of found ? [] : ranked(inputs.events, text, (x) => [x.title, [x.category, x.project].filter(Boolean).join(" ")], 4)) {
      const next = nextOccurrence(e, inputs, today);
      // changed on its next date: it opens on that date (the Calendar), not in the Weekly routine
      const changed = !!next && changedOn(inputs, e.id, next);
      out.push({
        key: `e-${e.id}`,
        group: "Events",
        label: e.title,
        meta: `${e.category ? `${e.category} · ` : ""}${eventWhen(e)}${changed ? ` · changed ${formatShort(next!)}` : ""} · Tab: actions`,
        eventId: e.id,
        onPick: () => {
          ctx.close();
          ctx.onOpenEvent?.(e.id, next);
        },
      });
    }
  }
  return out;
}

/**
 * "colour exam": a colour for a kind (or add it, when the kind has one: change it), and its rule's removal and
 * order. "colour title Final" colours by a word in the title.
 */
export function colourRows(text: string, ctx: PaletteCtx): PaletteRow[] {
  const m = text.trim().match(/^colou?r\s+(?:(title)\s+)?(.+)$/i);
  if (!m) return [];
  const by = m[1] ? "title" : "kind";
  const words = m[2].trim().split(/\s+/);
  // "colour exam red": the colour typed narrows to it
  const typed = words.length > 1 ? colorHex(words[words.length - 1]) : null;
  const match = (typed ? words.slice(0, -1) : words).join(" ");
  const rules = ctx.inputs.colorRules ?? [];
  const i = rules.findIndex((r) => r.by === by && r.match.toLowerCase() === match.toLowerCase());
  // "Colour rules" is a command's name (or the start of one), not a kind, unless a kind is called that
  const said = text.trim().toLowerCase().replace(/^color\b/, "colour");
  const known = i >= 0 || by === "title" || ctx.inputs.events.some((e) => [e.kind, e.category].some((k) => k?.toLowerCase() === match.toLowerCase()));
  if (!known && availableCommands().some((c) => c.title.toLowerCase().startsWith(said))) return [];
  const what = by === "title" ? `titles with “${match}”` : match;
  const act = (key: string, label: string, said: string, fn: (list: ColorRule[]) => ColorRule[]): PaletteRow => ({
    key: `col-${key}`,
    group: "Colour rules",
    label,
    onPick: () => {
      ctx.update((d) => {
        const next = fn(d.colorRules ?? []);
        if (next.length) d.colorRules = next;
        else delete d.colorRules;
      });
      ctx.say(`${said} Undo brings it back.`);
    },
  });
  const set = (name: string, hex: string) =>
    act(name, `Colour ${what} ${name}`, `${what} is ${name} now.`, (list) =>
      list.some((r) => r.by === by && r.match.toLowerCase() === match.toLowerCase())
        ? list.map((r) => (r.by === by && r.match.toLowerCase() === match.toLowerCase() ? { ...r, color: hex } : r))
        : [...list, { id: uid(), by, match, color: hex }],
    );
  if (typed) return [set(colorName(typed), typed)];
  const out = RULE_COLORS.map(([name, hex]) => ({ ...set(name, hex), color: hex }));
  if (i < 0) return out;
  const swap = (j: number) => (list: ColorRule[]) => {
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };
  return [
    act("remove", `Stop colouring ${what}`, `${what} has no colour rule now.`, (list) => list.filter((_, k) => k !== i)),
    ...(i > 0 ? [act("up", `Colour rule for ${what}: before the one above`, "It wins over more rules now.", swap(i - 1))] : []),
    ...(i < rules.length - 1 ? [act("down", `Colour rule for ${what}: after the one below`, "It gives way to one more rule now.", swap(i + 1))] : []),
    ...out,
  ];
}

/** What can be done to an event's cycle (Tab on it): move it a day, change the cycle, or make one. */
function cycleRows(e: CalendarEvent, text: string, ctx: PaletteCtx, act: (key: string, label: string, run: () => void, opts?: { stay?: boolean; meta?: string; danger?: boolean }) => PaletteRow): PaletteRow[] {
  const { inputs, today } = ctx;
  const c = cycleOf(inputs.events, e.id);
  const done = (said: string, fn: (d: PlanInput) => void) => () => {
    ctx.update((d) => fn(d));
    ctx.say(`${said} Undo brings it back.`);
  };
  if (!c) {
    if (e.date !== undefined || e.follows) return [];
    return [act("cycle-make", "Make it a cycle (every N days)", done(`${e.title} is day 1 of a 4-day cycle from today.`, (d) => void makeCycle(d, e.id, newCycleStart(d))), { stay: true, meta: "change its days in Routine" })];
  }
  const at = e.cycle!.day;
  // "cycle 5": that many days; "cycle from dec 24": its day 1
  const len = text.trim().match(/^cycle\s+(\d+)(?:\s+days?)?$/i);
  const from = text.trim().match(/^cycle\s+from\s+(.+)$/i);
  const date = from && readDate(from[1], today);
  const out: PaletteRow[] = [];
  if (len) {
    const n = Number(len[1]);
    const lastUsed = c.days.reduce((last, list, i) => (list.length ? i + 1 : last), 0);
    out.push(
      n >= lastUsed && n <= 365
        ? act("cycle-length", `Cycle “${c.name}”: ${n} days`, done(`“${c.name}” comes round every ${n} days.`, (d) => void setCycleLength(d, c.ids, n)), { stay: true })
        : act("cycle-length", `Cycle “${c.name}”: ${n} days`, () => ctx.say(`It needs ${lastUsed} to 365 days: day ${lastUsed} has something on it.`)),
    );
  }
  if (date) out.push(act("cycle-start", `Cycle “${c.name}”: day 1 on ${day(date, today)}`, done(`“${c.name}” starts ${day(date, today)}.`, (d) => setCycleStart(d, c.ids, date)), { stay: true }));
  if (len || from) return out;
  if (at > 0) out.push(act("cycle-earlier", `Cycle: put it a day earlier (day ${at})`, done(`${e.title} is on day ${at} now.`, (d) => void moveCycleEvent(d, e.id, -1)), { stay: true }));
  if (at < c.length - 1) out.push(act("cycle-later", `Cycle: put it a day later (day ${at + 2})`, done(`${e.title} is on day ${at + 2} now.`, (d) => void moveCycleEvent(d, e.id, 1)), { stay: true }));
  out.push(act("cycle-add", `Cycle: add another time on day ${at + 1}`, done("Added.", (d) => void addCycleEvent(d, c.ids, at, uid)), { stay: true }));
  out.push(act("cycle-more", `Cycle “${c.name}”: one day longer`, done(`${c.length + 1} days.`, (d) => void setCycleLength(d, c.ids, c.length + 1)), { stay: true, meta: "or type: cycle 6" }));
  if (!c.days[c.length - 1].length) out.push(act("cycle-less", `Cycle “${c.name}”: one day shorter`, done(`${c.length - 1} days.`, (d) => void setCycleLength(d, c.ids, c.length - 1)), { stay: true }));
  out.push(act("cycle-today", `Cycle “${c.name}”: day 1 is today`, done(`“${c.name}” starts today.`, (d) => setCycleStart(d, c.ids, today)), { stay: true, meta: "or type: cycle from dec 24" }));
  out.push(act("cycle-remove", `Cycle: take this off day ${at + 1}`, done(`${e.title} is gone from the cycle.`, (d) => removeEvents(d, [e.id])), { stay: true, danger: true }));
  out.push(act("cycle-delete", `Delete the cycle “${c.name}”`, done(`“${c.name}” is gone.`, (d) => removeEvents(d, c.ids)), { stay: true, danger: true }));
  return out;
}

const FOUND = 6;

/** The occurrences and markers a search asks for (core/event-query.ts), or null when it is just a name. */
function eventRows(text: string, ctx: PaletteCtx): PaletteRow[] | null {
  const { inputs, today } = ctx;
  const q = parseEventQuery(text, inputs, today);
  if (!q.applies || !q.structured) return null;
  const { hits, more } = runEventQuery(q, inputs, today, { limit: FOUND });
  // nothing to say: a task's name can hold "last" or "before …", and Enter must still add it
  const asked = q.categories.length > 0 || q.only !== undefined;
  if (!hits.length && !(asked && (q.from || q.to || q.order || q.error))) return null;
  const group = ["Events", ...q.chips.filter((c) => !c.text).map((c) => `${c.neg ? "not " : ""}${c.label}`)].join(" · ");
  const lit = eventLit(q);
  const rows: PaletteRow[] = hits.map((h) => ({
    key: `ev-hit-${h.key}`,
    group,
    label: h.title,
    lit: { name: lit, project: lit },
    ...(h.off && { off: true }),
    meta: hitMeta(h, today),
    color: h.project?.color,
    ...(h.kind === "event" ? { eventId: h.id, eventDate: h.date } : { itemId: `mk:${h.id}` }),
    onPick: () => {
      ctx.close();
      if (h.kind === "event") ctx.onOpenEvent?.(h.id, h.date);
      else ctx.onShowDay?.(h.date);
    },
  }));
  if (ctx.onBrowse)
    rows.push({
      key: "ev-browse",
      group,
      label: q.error ?? (hits.length ? "Browse events and markers…" : "No events or markers there. Browse…"),
      meta: more ? `more than these ${FOUND}` : undefined,
      onPick: () => {
        ctx.close();
        ctx.onBrowse!(text);
      },
    });
  return rows;
}

/** What can be done to a task or project (Tab on it), filtered by `text`. */
export function actionRows(w: Work, row: TaskRow | null, text: string, ctx: PaletteCtx, back: () => void): PaletteRow[] {
  const { today, inputs, log } = ctx;
  const gen = isGenerated(w.id);
  const project = isProject(inputs.work, w);
  const done = viewLog(log).done.has(w.id);
  const set = (fn: (x: Work) => void) => ctx.update((d) => void fn(d.work.find((x) => x.id === w.id)!));
  const act = (key: string, label: string, run: () => void, opts: { stay?: boolean; danger?: boolean; meta?: string } = {}): PaletteRow => ({
    key: `a-${key}`,
    group: `Actions · ${w.name}`,
    label,
    danger: opts.danger,
    meta: opts.meta,
    onPick: () => {
      run();
      if (opts.stay) back();
    },
  });
  const said = (text: string, fn: () => void) => () => (fn(), ctx.say(text));
  const list: PaletteRow[] = [];
  if (ctx.onEdit) list.push(act("edit", "Edit (when, where, how long)", () => (ctx.close(), ctx.onEdit!(w.id))));
  list.push(act("find", project ? "Show in Projects" : "Find in plan", () => (ctx.close(), ctx.onFind(w.id))));
  // every block of it, by what it is and not its name (block-marks.ts); a reminder has none
  if (!w.reminder) {
    const show = (id: string, label: string) => list.push({ ...act(id, label, () => (ctx.close(), runCommandOn(id, w.id))), shortcut: keysFor(`cmd:${id}`)[0], keyId: `cmd:${id}` });
    const [own, ...wider] = scopesOf(inputs, null, w.id).map((s) => s.key);
    const said = { task: "the task", parts: "the task with its parts", series: "every repeat", event: "what its event makes", project: "the whole project" };
    show("marks-task", `Show every block of ${said[own]}`);
    for (const k of wider) show(`marks-${k}`, `Show every block of ${said[k]}`);
  }
  if (row?.next && ctx.onShowDay) {
    const next = row.next;
    list.push(act("day", `Show its next block (${day(next.date, today)})`, () => (ctx.close(), ctx.onShowDay!(next.date, w.id))));
  }
  list.push(
    act(
      "done",
      done ? "Reopen the task" : "Finish the task",
      said(done ? `Reopened “${w.name}”.` : `Finished “${w.name}”.`, () =>
        ctx.record(toggleDone(log, w.id, today)),
      ),
      { stay: true },
    ),
  );
  if (!gen && !project) {
    const status = w.status ?? "next";
    for (const [s, label] of [
      ["next", "Status: planned"],
      ["inbox", "Status: inbox"],
      ["backlog", "Status: backlog"],
      ["dropped", "Status: dropped"],
    ] as const)
      if (s !== status)
        list.push(act(`st-${s}`, label, said(`“${w.name}” is ${s === "next" ? "planned" : s} now.`, () => set((x) => void (s === "next" ? delete x.status : (x.status = s)))), { stay: true }));
    const exam = w.reminder ? null : dueBeforeExam(inputs, w.id, today);
    if (exam && refOf(w, "deadline")?.id !== exam.exam.id)
      list.push(
        act(
          "before-exam",
          `Due before ${exam.exam.title} · ${formatShort(exam.exam.date)}`,
          said(`“${w.name}” is due ${day(exam.date, today)}, the day before ${exam.exam.title}.`, () => set((x) => setDay(x, "deadline", exam.date, exam.ref))),
          { stay: true, meta: w.deadline ? `now ${formatShort(w.deadline)}` : undefined },
        ),
      );
    list.push(
      act(
        "week",
        "Deadline a week from today",
        said(`“${w.name}” is due ${day(addDays(today, 7), today)}.`, () =>
          set((x) => {
            setDay(x, "deadline", addDays(today, 7));
          }),
        ),
        { stay: true, meta: w.deadline ? `now ${formatShort(w.deadline)}` : undefined },
      ),
    );
    list.push(
      act(
        "dwo",
        w.doneWhenOver ? "Don't mark done once it's over" : "Done once it's over (a meeting)",
        said(w.doneWhenOver ? `“${w.name}” stays open after its time.` : `“${w.name}” is marked done once its time is over.`, () =>
          set((x) => void (x.doneWhenOver ? delete x.doneWhenOver : (x.doneWhenOver = true))),
        ),
        { stay: true },
      ),
    );
    if (hasChildren(inputs.work, w.id)) {
      list.push(
        act(
          "inorder",
          w.inOrder ? "Parts in any order" : "Parts in order",
          said(w.inOrder ? `“${w.name}”'s parts can go in any order.` : `“${w.name}”'s parts go one after another.`, () =>
            set((x) => {
              if (!x.inOrder) x.inOrder = true;
              else {
                delete x.inOrder;
                delete x.overlap;
              }
            }),
          ),
          { stay: true },
        ),
      );
      if (w.repeat && w.inOrder)
        list.push(
          act(
            "overlap",
            w.overlap ? "Occurrences wait for the one before" : "Occurrences overlap (don't wait for the one before)",
            said(w.overlap ? `Each “${w.name}” waits for the one before.` : `Each “${w.name}” starts without waiting for the one before.`, () =>
              set((x) => void (x.overlap ? delete x.overlap : (x.overlap = true))),
            ),
            { stay: true },
          ),
        );
    }
  }
  if (ctx.onBrowse && !gen && !project && !w.reminder)
    for (const f of ["deadline", "start"] as const)
      list.push(act(`browse-${f}`, `${f === "deadline" ? "Deadline" : "Start"}: follow an event or marker…`, () => (ctx.close(), ctx.onBrowse!("", { workId: w.id, field: f }))));
  // the next one counts from when this one is ticked, or stays on its dates (core/reminders.ts)
  if (!gen && w.reminder && w.repeat && !w.repeat.weekdays?.length) {
    const on = countsFromDone(w);
    list.push(
      act("from-done", on ? "Repeat on its dates" : "Repeat from when it's done", said(on ? `“${w.name}” stays on its dates, ticked late or not.` : `“${w.name}”: the next one counts from the day you tick it.`, () => set((x) => setFromDone(x, !on))), {
        stay: true,
        meta: repeatText(w.repeat),
      }),
    );
  }
  // its fields, and a value typed for one: "2h", "due fri", "priority 2", "morning", "max 2h", "deadline none"
  if (!gen && !w.reminder) {
    const f = fieldRows([w], text, ctx, { group: `Actions · ${w.name}`, done: back });
    if (f.typed) {
      const byName = ranked(list, text, (x) => [x.label]);
      return f.typed.ok ? [f.typed.row, ...f.names, ...byName] : [...f.names, ...byName, f.typed.row];
    }
    list.push(...f.list);
    if (f.names.length) return [...f.names, ...ranked(list, text, (x) => [x.label])];
  }
  const typed: PaletteRow[] = [];
  if (text && !gen && !project && !w.reminder) {
    for (const f of ["deadline", "start"] as const) {
      const r = readFieldRef(text, { input: inputs, today, due: f === "deadline" }, { id: w.id, field: f });
      if (!r.ok || !r.date) continue;
      // "18:00" alone is a deadline today, not a first day
      const what = r.ref ? `${withTime(formatShort(r.date), r.time)}, following ${refText(r.ref, inputs)}` : withTime(day(r.date, today), r.time);
      typed.push(
        act(`set-${f}`, `${f === "deadline" ? "Deadline" : "Start"}: ${what}`, said(`“${w.name}” ${f === "deadline" ? "is due" : "starts"} ${withTime(day(r.date, today), r.time)}${r.ref ? `, and follows ${refText(r.ref, inputs)}` : ""}.`, () => set((x) => setDay(x, f, r.date!, r.ref, r.time))), { stay: true, meta: w[f] ? `now ${formatShort(w[f]!)}` : undefined }),
      );
    }
  }
  // where a repeating task stops (core/repeat-stop.ts), typed on it or on one of its occurrences
  const series = w.repeat ? { template: w, date: undefined } : seriesOf(inputs.work, w.id);
  if (series) {
    const { template: t, date: here } = series;
    const stopWith = (stop: RepeatStop | null) => said(`“${t.name}”: ${stopText(stop)}. Undo brings it back.`, () => ctx.update((d) => setStop(d, t.id, stop)));
    if (here) {
      const [last, before] = [stopAt(t, inputs.horizon.start, here), stopAt(t, inputs.horizon.start, addDays(here, -1))];
      if (last) list.push(act("stop-here", "Make it the last one (stop repeating after it)", stopWith(last), { stay: true }));
      if (before) list.push(act("stop-before", "Remove this one and every later one", stopWith(before), { stay: true, danger: true }));
    } else if (t.deadline) list.push(act("stop-never", "Never stop repeating", stopWith(null), { stay: true, meta: stopText(stopOf(t, inputs.horizon.start)) }));
    list.push(
      act("stop-hint", "Stop repeating: type when", () => ctx.say("Type “after 5”, “5 more”, “stop at Jan 14”, “2 after Jan 14”, “before Jan 14” or “never”."), {
        stay: true,
        meta: stopText(stopOf(t, inputs.horizon.start)),
      }),
    );
    if (text) {
      const r = readStopFor(text, t, inputs, today, here);
      if (r.ok) typed.push(act("set-stop", `Stop repeating: ${stopText(r.stop)}`, stopWith(r.stop), { stay: true, meta: r.stop?.moved ? "none that day: the one before" : undefined }));
    }
  }
  list.push(
    act(
      "delete",
      gen ? "Remove this one (its source can bring it back)" : project || hasChildren(inputs.work, w.id) ? "Delete it and everything inside" : "Delete",
      async () => {
        if (gen) ctx.update((d) => void (d.dismissed = [...new Set([...(d.dismissed ?? []), w.id])]));
        else {
          if (!(await confirmDelete(w.name, hasChildren(inputs.work, w.id)))) return;
          ctx.update((d) => removeTasks(d, [w.id]));
        }
        ctx.say(`Removed “${w.name}”. Undo brings it back.`);
      },
      { stay: true, danger: true },
    ),
  );
  return text ? [...ranked(list, text, (x) => [x.label]), ...typed] : list;
}

/** What `$` offers besides a task's fields: the commands on "the task", in this order; `many`: on several selected too. */
const TASK_COMMANDS: { id: string; many?: true }[] = [
  { id: "task-rename" },
  { id: "task-details" },
  { id: "pomodoro-start" },
  { id: "task-add-below" },
  { id: "task-add-part" },
  { id: "task-move-to", many: true },
  { id: "task-group", many: true },
  { id: "task-fold", many: true },
  { id: "task-essential", many: true },
  { id: "task-color" },
  { id: "task-project" },
];
const MANY_COMMANDS = ["task-done", "task-from-done", "task-status-next", "task-status-inbox", "task-status-backlog", "task-status-dropped", "task-deadline-week", "task-delete"];

/**
 * `$`: the current task (or the several selected), without naming it: its fields first ("$ p2", "$ due fri"), then
 * what can be done to it. `tasks` can hold one a repeat or an event makes: its fields are the repeating task's.
 */
export function currentTaskRows(tasks: { w: Work; row: TaskRow | null }[], text: string, ctx: PaletteCtx): PaletteRow[] {
  const { inputs } = ctx;
  if (!tasks.length) return [{ key: "cur-none", group: "Current task", label: "No task is selected", meta: "pick one in any view, or search here and press Tab on it", onPick: () => ctx.setQuery?.("") }];
  const commands = (ids: string[], group: string) =>
    availableCommands()
      .filter((c) => ids.includes(c.id))
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((c): PaletteRow => ({ key: `cur-${c.id}`, group, label: c.title.replace(/ \(the selected ones\)/, ""), shortcut: keysFor(`cmd:${c.id}`)[0], keyId: `cmd:${c.id}`, danger: c.id === "task-delete", onPick: () => (ctx.close(), runCommand(c.id)) }));
  const byText = (list: PaletteRow[]) => (text ? ranked(list, text, (x) => [x.label]) : list);
  if (tasks.length > 1) {
    const group = `${tasks.length} selected tasks`;
    if (isBlockChange(text) || blockLength(text)) return [{ key: "cur-block", group, label: "A block's length: one task at a time", meta: "select one task", onPick: () => ctx.say("Select one task to change its block.") }];
    const f = fieldRows(tasks.map((t) => t.w), text, ctx, { group, done: ctx.close, start: "$" });
    const rest = byText([...f.list, ...commands([...TASK_COMMANDS.filter((c) => c.many).map((c) => c.id), ...MANY_COMMANDS], group)]);
    if (!f.typed) return [...f.names, ...rest];
    return f.typed.ok ? [f.typed.row, ...f.names, ...rest] : [...f.names, f.typed.row, ...rest];
  }
  const [{ w, row }] = tasks;
  const group = `Actions · ${w.name}`;
  const block = blockRow(w, text, ctx, group);
  if (block?.first) return [block.row];
  // after the task's own length, the block's
  const withBlock = (rows: PaletteRow[]) => (block ? [...rows.slice(0, 1), block.row, ...rows.slice(1)] : rows);
  const own = actionRows(w, row, text, { ...ctx, setQuery: (q) => ctx.setQuery?.(`$${q}`) }, ctx.close);
  const isField = (r: PaletteRow) => /^(a-field|field|name)-/.test(r.key);
  if (isGenerated(w.id)) {
    // an occurrence: what every one of them has is the repeating task's (its dates are where the repeating starts and stops)
    const base = inputs.work.find((x) => x.id === w.id.slice(0, w.id.lastIndexOf("@")));
    if (!base) {
      // made by an event: it has no fields of its own, so a typed one says where its time and dates are set
      if (!typedField(text)?.value) return own;
      const id = w.id.slice(0, w.id.lastIndexOf("@"));
      const event = inputs.events.find((e) => e.id === id)?.title;
      const why = `${event ? `“${event}”` : "An event"} makes it: its time and dates are set on the event, and it has no priority of its own`;
      return [{ key: "cur-made", group, label: `“${w.name}” can't be changed on its own`, meta: why, onPick: () => (ctx.onEdit ? (ctx.close(), ctx.onEdit(w.id)) : ctx.say(`${why}.`)) }, ...own];
    }
    const f = fieldRows([base], text, ctx, { group: `Every “${base.name}”`, done: ctx.close, start: "$", fields: ["length", "priority", "when", "minSession", "maxPerDay"] });
    return f.typed ? withBlock([f.typed.row, ...own]) : [...byText(f.list), ...own];
  }
  const more = byText(commands(TASK_COMMANDS.map((c) => c.id), group));
  // the fields lead: they're what `$` is for
  return withBlock([...own.filter(isField), ...own.filter((r) => !isField(r)), ...more]);
}

/** What follows "block" when it is a length or a change ("block 1h30", "this block +30m"); null for other words ("block done"). */
const blockLength = (text: string) => text.match(/^\s*(?:this\s+)?block\s+((?:[+−-]\s*)?\d.*|(?:until|till|til)\s+\S.*)$/i)?.[1] ?? null;

/**
 * `$ +30m`, `$ -15m`, `$ until 15:00`: one block of the task made longer or shorter, not the task: the block it was
 * picked by, else the one on now, else the next. A plain length (`$ 1h30`) is the task's, with the block's offered
 * under it, and `$ block 1h30` is the block's. Null when the text isn't about a block.
 */
function blockRow(w: Work, typed: string, ctx: PaletteCtx, group: string): { row: PaletteRow; first: boolean } | null {
  // "block 1h30": the block's length, said outright
  const named = blockLength(typed);
  const text = named ?? typed;
  const first = named !== null || isBlockChange(text);
  // "length 1h30" names the task's field; "1h30" alone could be either
  if (!ctx.blockTime || (!first && (typedField(text)?.field !== "length" || /^[a-z]/i.test(text.trim())))) return null;
  const picked = pickedBlock();
  const n = new Date();
  const now = { date: ctx.today, minute: n.getHours() * 60 + n.getMinutes() };
  const b = blockOfTask(ctx.sched ?? null, w.id, picked?.workId === w.id ? picked : null, now);
  const say = (label: string, meta: string) => ({ row: { key: "cur-block", group, label, meta, onPick: () => ctx.say(meta) }, first });
  if (!b) return first ? say("This block: none", `No block of “${w.name}” is planned from now on`) : null;
  const r = readBlockLength(text, b, now.minute);
  const which = `${day(b.date, ctx.today)} ${toClock(b.start)}`;
  if (!r.ok) return first ? say(`This block (${which}): ${text.trim()}`, r.error) : null;
  const by = r.minutes - (b.end - b.start);
  if (!by) return first ? say(`This block (${which}): ${fmtH(r.minutes / 60)}`, "That's what it is now") : null;
  const end = b.start + r.minutes;
  return {
    first,
    row: {
      key: "cur-block",
      group,
      label: `This block: until ${end >= 24 * 60 ? "24:00" : toClock(end)} (${fmtH(r.minutes / 60)}, ${fmtH(Math.abs(by) / 60)} ${by > 0 ? "longer" : "shorter"})`,
      meta: `${which}, now ${fmtH((b.end - b.start) / 60)} · only this block, not the task`,
      onPick: () => (ctx.close(), void ctx.blockTime!.change(w.id, b, { ...b, end })),
    },
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "10-12", "10:30-12", "10:00–11:30" → ["10:00", "12:00"] */
function looseRange(t: string, overnight = false): [string, string] | null {
  const m = t.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return null;
  const a = Number(m[1]) * 60 + Number(m[2] ?? 0);
  const b = Number(m[3]) * 60 + Number(m[4] ?? 0);
  if (Number(m[1]) > 23 || Number(m[3]) > 24 || (b <= a && !overnight)) return null;
  return [`${pad(Math.floor(a / 60))}:${pad(a % 60)}`, `${pad(Math.floor(b / 60))}:${pad(b % 60)}`];
}

/**
 * What can be done to an event (Tab on it), on its next day: cancel it, move it, work during it, put it
 * back, or change its hours every week. Typing gives the argument: "10-12" moves it (that day, or every
 * week), "sun" or "Dec 14" moves it to that day ("sun 10-12": and its time), "50%" or "30m" says how much
 * of it you work.
 */
export function eventActionRows(e: CalendarEvent, text: string, ctx: PaletteCtx, back: () => void, on?: ISODate): PaletteRow[] {
  const { today, inputs } = ctx;
  // the occurrence the row showed, else the next one
  const date = on ?? nextOccurrence(e, inputs, today);
  const links = projectRows({ kind: "event", id: e.id }, e.title, text, ctx, back);
  if (!date) return links;
  const when = day(date, today);
  const changed = changedOn(inputs, e.id, date);
  const act = (key: string, label: string, run: () => void, opts: { stay?: boolean; meta?: string; danger?: boolean } = {}): PaletteRow => ({
    key: `ev-${key}`,
    group: `Actions · ${e.title} ${when}`,
    label,
    meta: opts.meta,
    danger: opts.danger,
    onPick: () => {
      run();
      if (opts.stay) back();
    },
  });
  const apply = (edit: ScheduleEdit) => () => {
    ctx.update((d) => {
      applyEdit(d, edit, uid);
      // a change to today (moved to or from it too) re-plans the rest of today
      if (date === today || (edit.kind === "day" && edit.to === today)) d.replanFrom = today;
    });
    ctx.say(`${describeEdit(inputs, edit)}. Undo brings it back.`);
  };
  const t = text.trim();
  // "cycle 6", "cycle from Dec 24"
  if (/^cycle\s+\S/i.test(t) && e.cycle) return cycleRows(e, t, ctx, act);
  const out: PaletteRow[] = [];
  // the typed argument first: a day ("sun", "tomorrow", "Dec 14"), maybe with a time after it
  const words = t.split(/\s+/).filter(Boolean);
  const dayRange = words.length > 1 ? looseRange(words[words.length - 1], !!e.endDay) : null;
  const dayText = (dayRange ? words.slice(0, -1) : words).join(" ");
  const typedDay = dayText ? readDate(dayText, today) : null;
  if (typedDay) {
    // a weekday alone: the closest one to this occurrence ("sun" for Saturday's ride is the day after)
    const wd = parseDay(dayText);
    const ahead = wd === null ? 0 : (wd - weekdayIndex(date) + 7) % 7;
    const to = wd === null ? typedDay : addDays(date, ahead > 3 ? ahead - 7 : ahead);
    const problem = to === date ? `It's on ${day(to, today)} already.` : moveDayProblem(inputs, e.id, date, to);
    const at = dayRange ? ` at ${dayRange[0]}–${dayRange[1]}` : "";
    out.push(
      problem
        ? act("day", `Move it to ${day(to, today)}${at}`, () => ctx.say(problem), { meta: problem })
        : act("day", `Move it to ${day(to, today)}${at}, ${when} only`, apply({ kind: "day", eventId: e.id, date, to, ...(dayRange && { start: dayRange[0], end: dayRange[1] }) }), { stay: true }),
    );
  }
  const range = looseRange(t, !!e.endDay);
  if (range) {
    out.push(act("move", `Move it to ${range[0]}–${range[1]}, ${when} only`, apply({ kind: "time", eventId: e.id, date, start: range[0], end: range[1], scope: "one" }), { stay: true }));
    if (!e.date) out.push(act("hours", `Change its hours to ${range[0]}–${range[1]}, every ${WEEKDAY_SHORT[weekdayIndex(date)]} from ${formatShort(date)}`, apply({ kind: "time", eventId: e.id, date, start: range[0], end: range[1], scope: "following" }), { stay: true }));
  }
  // "leave 18:00", "set off 7": that day's trips around it
  const theDay = dayTrips(inputs, date);
  const trips = [...theDay.at.values()].filter((x) => x.eventId === e.id);
  const tripTyped = t.match(/^(leave|stay\s+until|set\s+off)\s+(?:at\s+)?(\d{1,2}(?::?\d{2})?)$/i);
  if (tripTyped) {
    const field = /^set/i.test(tripTyped[1]) ? "setOff" : "leave";
    const trip = trips.find((x) => x.field === field);
    const minute = tripTime(tripTyped[2]);
    if (trip && minute !== null) {
      const problem = tripProblem(inputs, date, trip, minute);
      const label = `${field === "leave" ? `Leave ${trip.from}` : `Set off for ${trip.to}`} at ${toClock(minute)}, ${when} only`;
      out.push(problem ? act("trip", label, () => ctx.say(problem), { meta: problem }) : act("trip", label, apply({ kind: "trip", eventId: e.id, date, [field]: minute === trip.usual ? null : toClock(minute) }), { stay: true }));
    }
  }
  const amt = t.match(/^(\d+)\s*(%|m|min|h)$/i);
  if (amt) {
    const n = Number(amt[1]);
    const unit = amt[2].toLowerCase();
    if (unit !== "%" || (n >= 5 && n <= 100))
      out.push(act("free-n", `Work during it, ${unit === "%" ? `${n}%` : `${unit === "h" ? n * 60 : n}m`} of it, ${when}`, apply({ kind: "free", eventId: e.id, date, ...(unit === "%" ? (n < 100 ? { share: n / 100 } : {}) : { minutes: Math.max(5, unit === "h" ? n * 60 : n) }) }), { stay: true }));
  }
  // on a List day it takes that much of the hours instead; for every time, too
  const takes = amt && hasListDays(inputs) && !/%/.test(amt[2]) ? takesTyped(t, eventLength(e)) : null;
  const setTakes = (v: Takes, onDay: boolean) => () => {
    ctx.update((d) => {
      if (onDay) setTakesOn(d, e.id, originOf(d, e.id, date), v);
      else setEventTakes(d.events.find((x) => x.id === e.id)!, v);
      if (date === today) d.replanFrom = today;
    });
    ctx.say(`${e.title} takes ${v === "none" ? "nothing" : v === "all" ? "all its time" : v === "usual" ? "what of it is in your work hours" : fmtMin(v)} from ${onDay ? when : "every List day it's on"}. Undo brings it back.`);
  };
  if (takes !== null) {
    if (isListDay(inputs, date)) out.push(act("takes-n", `It takes ${t} of the day, ${when} only`, setTakes(takes, true), { stay: true }));
    if (!e.date) out.push(act("takes-every", `It takes ${t} of every List day it's on`, setTakes(takes, false), { stay: true }));
  }
  // typed as a task line ("Pack 1h day before start"): make it with the event, from now on
  const mk = t ? parseGen(t) : null;
  if (mk && typeof mk !== "string")
    out.push(
      act("make", `Make “${mk.name}” (${genToText(mk).slice(mk.name.length + 1)}) with ${e.title}`, () => {
        ctx.update((d) => void addGenerator(d.events.find((x) => x.id === e.id)!, mk));
        ctx.say(`${e.title} now makes “${mk.name}”. Undo brings it back.`);
      }, { stay: true }),
    );
  if (out.length) return out;
  const list: PaletteRow[] = [];
  if (e.generates?.length) list.push(act("marks", "Show every block of what it makes", () => (ctx.close(), setMarks({ kind: "event", id: e.id }))));
  if (ctx.onOpenEvent) list.push(act("open", "Open it", () => (ctx.close(), ctx.onOpenEvent!(e.id, date))));
  list.push(act("cancel", `Cancel it, ${when} only`, apply({ kind: "cancel", eventId: e.id, date, scope: "one" }), { stay: true, danger: true }));
  list.push(act("move-hint", `Move it, ${when} only`, () => ctx.say("Type its new time, like 10-12 or 10:30-12:00."), { meta: "type its new time, like 10-12" }));
  list.push(act("day-hint", `Move it to another day, ${when} only`, () => ctx.say("Type its new day, like sun, tomorrow or Dec 14 (and a time after it, like sun 10-12)."), { meta: "type its new day, like sun" }));
  list.push(act("work", `Work during it, ${when}`, apply({ kind: "free", eventId: e.id, date }), { stay: true, meta: "or type 50% / 30m" }));
  for (const x of trips)
    list.push(
      x.field === "leave"
        ? act("trip-leave", `Leave ${x.from} at…, ${when} only`, () => ctx.say("Type when you leave, like leave 18:00."), { meta: `now ${toClock(x.at)}; type leave 18:00` })
        : act("trip-off", `Set off for it at…, ${when} only`, () => ctx.say("Type when you set off, like set off 8:30."), { meta: `now ${toClock(x.at)}; type set off ${toClock(Math.max(0, x.at - 30))}` }),
    );
  const between = theDay.between.get(e.id);
  if (between) list.push(act("trip-home", `${between.on ? "Stay out after it" : "Go home after it, and back out"}, ${when}`, apply({ kind: "trip", eventId: e.id, date, home: !between.on }), { stay: true, meta: `home ${toClock(between.from)}–${toClock(between.to)}` }));
  if (hasListDays(inputs))
    list.push(act("takes", eventTakesOf(e) === "none" ? "On List days: takes what of it is in your work hours" : "On List days: takes nothing", setTakes(eventTakesOf(e) === "none" ? "usual" : "none", false), { stay: true, meta: "or type how much, like 30m" }));
  if (!e.date) list.push(act("hours-hint", "Change its hours every week", () => ctx.say("Type its new time, like 10-12: it's offered for every week too."), { meta: "type its new time, like 10-12" }));
  list.push(act("make-hint", "Make a task with it", () => ctx.say("Type the task, like Pack 1h day before start, or Review notes 30m day after end."), { meta: "type it, like Pack 1h day before start" }));
  for (const [k, g] of (e.generates ?? []).entries())
    list.push(
      act(`unmake-${genTag(g, k)}`, `Stop making “${g.name}”`, () => {
        ctx.update((d) => {
          const x = d.events.find((y) => y.id === e.id);
          if (!x) return;
          x.generates = withGenIds(x.generates).filter((_, i) => i !== k);
          if (!x.generates.length) delete x.generates;
        });
        ctx.say(`${e.title} no longer makes “${g.name}”. Undo brings it back.`);
      }, { stay: true, danger: true, meta: genToText(g).slice(g.name.length + 1) }),
    );
  if (e.generates?.length)
    list.push(act("unmake-all", "Stop it making tasks", () => {
      ctx.update((d) => void delete d.events.find((x) => x.id === e.id)?.generates);
      ctx.say(`${e.title} makes no tasks now. Undo brings them back.`);
    }, { stay: true, danger: true }));
  list.push(...cycleRows(e, "", ctx, act));
  for (const word of [e.kind, e.category].filter((w): w is string => !!w?.trim()).slice(0, 1))
    list.push(act("colour", `Colour ${word} events…`, () => ctx.setQuery?.(`>colour ${word}`), { meta: "and their days" }));
  if (changed) list.push(act("restore", `Back to normal, ${when}`, apply({ kind: "restore", eventId: e.id, date }), { stay: true }));
  return t ? [...ranked(list, t, (x) => [x.label]), ...links] : [...list, ...links];
}

/**
 * Set or clear the project of an event, a marker or a reminder (Tab on its row): one row per project (typed text
 * narrows them), and "Remove from project" when it has one. Planning ignores it (project-link.ts).
 */
export function projectRows(ref: Linkable, title: string, text: string, ctx: PaletteCtx, back: () => void): PaletteRow[] {
  const { inputs } = ctx;
  const e = ref.kind === "event" ? inputs.events.find((x) => x.id === ref.id) : undefined;
  const m = ref.kind === "marker" ? inputs.markers.find((x) => x.id === ref.id) : undefined;
  const r = ref.kind === "reminder" ? inputs.reminders.find((x) => x.id === ref.id) : undefined;
  const now = e ? eventProject(inputs, e) : m ? markerProject(inputs, m) : r ? reminderProject(inputs, r) : undefined;
  const act = (key: string, label: string, projectId: string | null, say: string, danger = false): PaletteRow => ({
    key: `pl-${ref.kind}-${key}`,
    group: `Project · ${title}`,
    label,
    danger,
    onPick: () => {
      ctx.update((d) => void setProjectLink(d, ref, projectId));
      ctx.say(`${say} Undo brings it back.`);
      back();
    },
  });
  const out = inputs.work
    .filter((w) => isProject(inputs.work, w) && w.id !== now?.id)
    .map((w): PaletteRow => ({ ...act(w.id, `Set its project: ${w.name}`, w.id, `“${title}” belongs to ${w.name}.`), color: w.color }));
  const t = text.trim();
  const rows = t ? ranked(out, t, (x) => [x.label]) : out;
  if (linkOf(inputs, ref) !== undefined || now) rows.push(act("clear", `Remove it from its project${now ? ` (${now.name})` : ""}`, null, `“${title}” belongs to no project.`, true));
  return rows;
}

/** A marker's or a reminder's row in the palette: Tab lists its project actions. */
export function linkItemRows(text: string, ctx: PaletteCtx): PaletteRow[] {
  const { inputs } = ctx;
  const out: PaletteRow[] = [];
  for (const m of ranked(inputs.markers, text, (x) => [x.title, x.kind], 4))
    out.push({ key: `mk-${m.id}`, group: "Markers", label: m.title, meta: `${m.kind} · ${formatShort(m.date)} · Tab: project`, itemId: `mk:${m.id}`, onPick: () => (ctx.close(), ctx.onShowDay?.(m.date)) });
  for (const r of ranked(inputs.reminders, text, (x) => [inputs.markers.find((m) => m.id === x.on)?.title ?? inputs.work.find((w) => w.id === x.on)?.name ?? ""], 3)) {
    const name = inputs.markers.find((m) => m.id === r.on)?.title ?? inputs.work.find((w) => w.id === r.on)?.name ?? "reminder";
    out.push({ key: `rm-${r.id}`, group: "Reminders", label: `Reminder: ${name}`, meta: "Tab: project", itemId: `rm:${r.id}`, onPick: () => ctx.close() });
  }
  return out;
}
