import { readArchiveAfter } from "./archive";
import { isDate } from "./dates";
import { parsePlacesText, placesToText } from "./places";
import { colorRulesToText, parseColorRulesText } from "./color-rules";
import { eventChangesToText, eventsToText, holidaysToText, parseClockTime, parseEventChangesText, parseEventsText, parseHolidaysText } from "./events-text";
import { parseSeriesText, seriesToText } from "./series-text";
import { daysToText, parseDaysText } from "./days-text";
import { parseRoutinesText, routinesToText } from "./routines-text";
import { projectFinder, textProjects } from "./project-tag";
import { checklistToText, markersToText, parseChecklistText, parseMarkersText, parseRemindersText, remindersToText } from "./markers";
import { SCHEMA_VERSION, type Lock, type Modifiers, type PlanInput, type Work } from "./schema";
import {
  exceptionsToText,
  formatHours,
  parseExceptionsText,
  parseHours,
  parseStatsText,
  parseWeekText,
  parseWorkText,
  statsToText,
  weekToText,
  slugId,
  taskRefs,
  workRefs,
  workToText,
  type ParseResult,
} from "./text-format";

/**
 * Whole-plan text (TODO 19): one text with a section per part of the plan,
 * each parsed by that part's own parser. Printing then parsing gives the same
 * plan (ids aside). Used by "Copy plan as text" / "Paste plan" and by
 * `scripts/plan.ts`, so agents and quick checks can drive shed by text.
 *
 *   # plan
 *   name: Finals
 *   dates: 2026-12-07 to 2027-01-10
 *   buffer: 10%
 *   min session: 45m
 *   mixing: 0.5
 *   review: +20%, last 2 days
 *   ramp-up: 1
 *   re-plan from: 2026-12-10
 *   # week
 *   Mon 7h
 *   # changes
 *   2026-12-24..2026-12-26 off Christmas
 *   # approximate
 *   3 x 2h Family dinners
 *   # work
 *   Calculus II
 *     time: 40h
 *   # pins
 *   2026-12-08 2h Calculus II
 */

export const SECTIONS = ["plan", "week", "routines", "days", "places", "events", "recurring", "event changes", "holidays", "changes", "approximate", "checklist", "markers", "colours", "work", "reminders", "pins"] as const;
export type Section = (typeof SECTIONS)[number];

// "# classes" was the recurring section's first name; it still reads
const HEADER = new RegExp(`^#\\s*(${[...SECTIONS, "classes"].join("|")})\\s*$`, "i");

export function planToText(input: PlanInput): string {
  // a rolling end moves with the date, so nothing is "the whole plan": every date range is written out
  const p = input.horizon.rolling ? { ...input, horizon: { ...input.horizon, end: "9999-12-31" } } : input;
  const m = p.modifiers;
  const plan = [
    `name: ${p.name}`,
    ...(p.horizon.rolling ? [`start: ${p.horizon.start}`, "end: rolling"] : [`dates: ${p.horizon.start} to ${p.horizon.end}`]),
    `buffer: ${+(m.buffer * 100).toFixed(2)}%`,
    `min session: ${formatHours(m.minSession)}`,
    `mixing: ${m.mixing}`,
    `review: ${m.review.enabled ? `+${+(m.review.extra * 100).toFixed(2)}%, last ${m.review.days} days` : "off"}`,
    `ramp-up: ${m.rampUp.enabled ? m.rampUp.strength : "off"}`,
    ...(p.replanFrom ? [`re-plan from: ${p.replanFrom}`] : []),
    ...(p.planAhead ? ["plan past days: yes"] : []),
    ...(p.coarse && p.coarse !== "auto" ? [`far days by week: ${p.coarse === "always" ? "always" : "off"}`] : []),
    ...(p.archiveAfter ? [`archive finished work after: ${p.archiveAfter === "never" ? "never" : `${p.archiveAfter} days`}`] : []),
    ...(p.staleAfter ? [`untouched tasks are listed after: ${p.staleAfter === "never" ? "never" : `${p.staleAfter} days`}`] : []),
    ...(p.generatedNames && p.generatedNames !== "date" ? [`generated names: ${p.generatedNames}`] : []),
  ];
  const refs = taskRefs(p.work);
  const pins = p.locks.map((l) => `${l.date}${l.start ? ` ${l.start}` : ""} ${formatHours(l.hours)} ${refs.get(l.workId) ?? l.workId}`);
  const parts: [Section, string][] = [
    ["plan", plan.join("\n")],
    ["week", weekToText(p.capacity)],
    // other routines than the typical week, with their events and dates
    ["routines", routinesToText(p)],
    ["days", daysToText(p)],
    ["places", placesToText(p)],
    // events of a project are printed with its classes block, a routine's with the routine
    ["events", eventsToText(p.events.filter((e) => !e.project && !e.routine), p.horizon, p.work)],
    ["recurring", seriesToText(p)],
    ["event changes", eventChangesToText(p.eventChanges, p.events)],
    ["holidays", holidaysToText(p.holidays)],
    ["changes", exceptionsToText(p.capacity.exceptions)],
    ["approximate", statsToText(p.capacity.stats, p.horizon)],
    ["checklist", checklistToText(p.checklist)],
    ["markers", markersToText(p.markers, p.work)],
    ["colours", colorRulesToText(p.colorRules ?? [])],
    ["work", workToText(p.work, p.markers, { ids: true, events: p.events, plan: p })],
    ["reminders", remindersToText(p.reminders, p)],
    ["pins", pins.join("\n")],
  ];
  return parts
    .filter(([s, body]) => body.trim() || s === "plan" || s === "week" || s === "work")
    .map(([s, body]) => `# ${s}\n${body}`.trimEnd())
    .join("\n\n")
    .concat("\n");
}

/** Splits a plan text into sections, keeping each section's first line number (1-based). */
function splitSections(text: string): { sections: Map<Section, { body: string; line: number }>; errors: string[] } {
  const sections = new Map<Section, { body: string; line: number }>();
  const errors: string[] = [];
  let cur: { name: Section; lines: string[]; line: number } | null = null;
  const flush = () => {
    if (!cur) return;
    if (sections.has(cur.name)) errors.push(`Line ${cur.line - 1}: "# ${cur.name}" appears twice.`);
    sections.set(cur.name, { body: cur.lines.join("\n"), line: cur.line });
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const h = raw.trim().match(HEADER);
    if (h) {
      flush();
      const sec = h[1].toLowerCase();
      cur = { name: (sec === "classes" ? "recurring" : sec) as Section, lines: [], line: i + 2 };
      return;
    }
    if (!cur) {
      if (raw.trim()) errors.push(`Line ${i + 1}: text before the first section; start with "# plan".`);
      return;
    }
    (cur as { lines: string[] }).lines.push(raw);
  });
  flush();
  return { sections, errors };
}

/** "Line 3: …" from a section parser → "Line 14: …" in the whole text. */
const shift = (errors: string[], first: number) => errors.map((e) => e.replace(/^Line (\d+)/, (_, n) => `Line ${Number(n) + first - 1}`));

export interface PlanTextOptions {
  /** a plan to take ids and defaults from (paste over the current plan) */
  base?: PlanInput;
  palette: string[];
  newId: () => string;
}

export function parsePlanText(text: string, opts: PlanTextOptions): ParseResult<PlanInput> {
  const { sections, errors } = splitSections(text);
  const base = opts.base;
  const get = (s: Section) => sections.get(s) ?? { body: "", line: 1 };

  // # plan
  const head = parsePlanSection(get("plan").body, get("plan").line, base);
  errors.push(...head.errors);
  const horizon = head.horizon ?? base?.horizon;
  if (!sections.has("plan")) errors.push(`Missing "# plan" with at least "dates: 2026-12-07 to 2027-01-10".`);
  if (!horizon) return { ok: false, errors: errors.length ? errors : ["The plan needs dates."] };

  // # week
  let weekday = base?.capacity.weekday ?? [0, 0, 0, 0, 0, 0, 0];
  let weekGrid = base?.capacity.weekGrid;
  let workCap = base?.capacity.workCap;
  if (sections.has("week")) {
    const w = parseWeekText(get("week").body);
    if (w.ok) [weekday, weekGrid, workCap] = [w.value.weekday, w.value.weekGrid, w.value.workCap];
    else errors.push(...shift(w.errors, get("week").line));
  }
  // a "#SO" at the end of an event, marker or reminder names a project of the plan being edited, or of this text (project-tag.ts)
  const { find, settle } = textProjects(base?.work ?? [], get("work").body);
  // ids are taken by position from the events this section prints (a project's events print with its classes)
  const ev = parseEventsText(get("events").body, (base?.events ?? []).filter((e) => !e.project && !e.routine), opts.newId, find);
  if (!ev.ok) errors.push(...shift(ev.errors, get("events").line));
  const cl = parseSeriesText(get("recurring").body, { events: base?.events ?? [], series: base?.series ?? [], horizon }, opts.newId);
  if (!cl.ok) errors.push(...shift(cl.errors, get("recurring").line));
  const planWide = [...(ev.ok ? ev.value : []), ...(cl.ok ? cl.value.events : [])];
  const rt = parseRoutinesText(get("routines").body, base ?? {}, horizon, planWide, opts.newId);
  if (!rt.ok) errors.push(...shift(rt.errors, get("routines").line));
  const events = [...planWide, ...(rt.ok ? rt.value.events : [])];
  const ec = parseEventChangesText(get("event changes").body, base?.eventChanges ?? [], events, opts.newId);
  if (!ec.ok) errors.push(...shift(ec.errors, get("event changes").line));
  const dy = parseDaysText(get("days").body, base?.dayKinds ?? [], opts.newId);
  if (!dy.ok) errors.push(...shift(dy.errors, get("days").line));
  const pl = parsePlacesText(get("places").body);
  if (!pl.ok) errors.push(...shift(pl.errors, get("places").line));
  const hol = parseHolidaysText(get("holidays").body, base?.holidays ?? [], opts.newId);
  if (!hol.ok) errors.push(...shift(hol.errors, get("holidays").line));
  const ex = parseExceptionsText(get("changes").body, base?.capacity.exceptions ?? [], opts.newId);
  if (!ex.ok) errors.push(...shift(ex.errors, get("changes").line));
  const st = parseStatsText(get("approximate").body, base?.capacity.stats ?? [], horizon, opts.newId);
  if (!st.ok) errors.push(...shift(st.errors, get("approximate").line));
  const ck = parseChecklistText(get("checklist").body, base?.checklist ?? [], opts.newId);
  if (!ck.ok) errors.push(...shift(ck.errors, get("checklist").line));
  const mk = parseMarkersText(get("markers").body, base?.markers ?? [], opts.newId, find);
  if (!mk.ok) errors.push(...shift(mk.errors, get("markers").line));
  const markers = mk.ok ? mk.value : [];
  const cr = parseColorRulesText(get("colours").body, base?.colorRules ?? [], opts.newId);
  if (!cr.ok) errors.push(...shift(cr.errors, get("colours").line));
  // new items get ids from their path, so removing one doesn't shift the others (TODO 29)
  const taken = new Set((base?.work ?? []).map((w) => w.id));
  const workId = (path?: string[]) => {
    if (!path) return opts.newId();
    const slug = slugId(path);
    let id = slug;
    for (let k = 2; taken.has(id); k++) id = `${slug}-${k}`;
    taken.add(id);
    return id;
  };
  const wk = parseWorkText(get("work").body, base?.work ?? [], opts.palette, workId, markers, events, {
    ...(rt.ok && { routines: rt.value.routines, ranges: rt.value.ranges }),
    holidays: hol.ok ? hol.value : [],
    exceptions: ex.ok ? ex.value : [],
    places: pl.ok ? pl.value.places : [],
  });
  if (!wk.ok) errors.push(...shift(wk.errors, get("work").line));
  const work = wk.ok ? wk.value : [];
  const rm = parseRemindersText(get("reminders").body, base?.reminders ?? [], { markers, work }, opts.newId, projectFinder(work));
  if (!rm.ok) errors.push(...shift(rm.errors, get("reminders").line));
  const pins = parsePins(get("pins").body, get("pins").line, work, new Set(events.map((e) => e.id)));
  errors.push(...pins.errors);
  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      schemaVersion: SCHEMA_VERSION,
      name: head.name ?? base?.name ?? "Plan",
      horizon,
      capacity: { weekday, ...(weekGrid && { weekGrid }), ...(workCap && { workCap }), exceptions: ex.ok ? ex.value : [], stats: st.ok ? st.value : [] },
      work,
      modifiers: head.modifiers,
      // a pin a slot made stays that slot's (matched on its day, time, hours and task)
      locks: pins.locks.map((l) => {
        const was = base?.locks.find((x) => x.slot && x.workId === l.workId && x.date === l.date && x.start === l.start && Math.abs(x.hours - l.hours) < 1e-6);
        return was ? { ...l, slot: was.slot } : l;
      }),
      events: settle(events, work),
      eventChanges: ec.ok ? ec.value : [],
      holidays: hol.ok ? hol.value : [],
      // not in the text: kept from the plan being edited
      ...(base?.dismissed?.length && { dismissed: base.dismissed }),
      ...(base?.lengths?.length && { lengths: base.lengths }),
      ...(base?.slots?.length && { slots: base.slots }),
      ...(base?.dayOrders?.length && { dayOrders: base.dayOrders }),
      ...(dy.ok && dy.value.dayKind && { dayKind: dy.value.dayKind }),
      ...(dy.ok && dy.value.dayKinds.length && { dayKinds: dy.value.dayKinds }),
      ...(dy.ok && dy.value.keepHours && { keepHours: true as const }),
      ...(pl.ok && pl.value.places.length && { places: pl.value.places }),
      ...(pl.ok && pl.value.travel.length && { travel: pl.value.travel }),
      ...(pl.ok && pl.value.commuteWork.length && { commuteWork: pl.value.commuteWork }),
      markers: settle(markers, work),
      ...(cr.ok && cr.value.length && { colorRules: cr.value }),
      reminders: rm.ok ? rm.value : [],
      checklist: ck.ok ? ck.value : [],
      series: cl.ok ? cl.value.series : [],
      ...(head.replanFrom && { replanFrom: head.replanFrom }),
      ...(head.planAhead && { planAhead: true }),
      ...(head.coarse && head.coarse !== "auto" && { coarse: head.coarse }),
      ...(head.archiveAfter && { archiveAfter: head.archiveAfter }),
      ...(head.staleAfter && { staleAfter: head.staleAfter }),
      ...(head.generatedNames && { generatedNames: head.generatedNames }),
      ...(rt.ok && rt.value.defaultName && { defaultRoutineName: rt.value.defaultName }),
      ...(rt.ok && rt.value.routines.length && { routines: rt.value.routines }),
      ...(rt.ok && rt.value.ranges.length && { ranges: rt.value.ranges }),
      ...(rt.ok && rt.value.overlaps.length && { overlaps: rt.value.overlaps }),
    },
  };
}

const DEFAULT_MODIFIERS: Modifiers = {
  buffer: 0,
  rampUp: { enabled: false, strength: 1 },
  review: { enabled: false, days: 2, extra: 0.2 },
  mixing: 0.5,
  minSession: 0.75,
};

function parsePlanSection(body: string, first: number, base?: PlanInput) {
  const errors: string[] = [];
  const modifiers: Modifiers = structuredClone(base?.modifiers ?? DEFAULT_MODIFIERS);
  let name: string | undefined;
  let horizon: PlanInput["horizon"] | undefined;
  let start: string | undefined;
  let end: string | undefined;
  let replanFrom: string | undefined;
  let planAhead = false;
  let archiveAfter: PlanInput["archiveAfter"];
  let staleAfter: PlanInput["staleAfter"];
  let coarse: "auto" | "always" | "off" | undefined;
  let generatedNames: "none" | "date" | "week" | "weekdates" | undefined;
  body.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${first + i}`;
    const kv = t.match(/^([a-z -]+?)\s*:\s*(.*)$/i);
    if (!kv) return void errors.push(`${at}: expected "key: value", e.g. "dates: 2026-12-07 to 2027-01-10".`);
    const [key, v] = [kv[1].toLowerCase(), kv[2].trim()];
    switch (key) {
      case "name":
        name = v;
        return;
      case "dates": {
        const m = v.match(/^(\S+)\s*(?:to|\.\.)\s*(\S+)$/i);
        if (!m || !isDate(m[1]) || !(isDate(m[2]) || /^rolling$/i.test(m[2]))) return void errors.push(`${at}: dates look like "2026-12-07 to 2027-01-10".`);
        [start, end] = [m[1], m[2].toLowerCase()];
        return;
      }
      case "start":
        if (!isDate(v)) return void errors.push(`${at}: start takes a date, e.g. 2026-12-07.`);
        start = v;
        return;
      case "end":
        if (!isDate(v) && !/^rolling$/i.test(v)) return void errors.push(`${at}: end is a date or "rolling" (two years ahead, moving with the date).`);
        end = v.toLowerCase();
        return;
      case "buffer": {
        const m = v.match(/^(\d+(?:\.\d+)?)\s*%?$/);
        if (!m || Number(m[1]) > 90) return void errors.push(`${at}: buffer is a percentage from 0% to 90%.`);
        modifiers.buffer = Number(m[1]) / 100;
        return;
      }
      case "min session": {
        const h = parseHours(v);
        if (h === null || h > 24) return void errors.push(`${at}: can't read "${v}" as hours, e.g. 45m.`);
        modifiers.minSession = h;
        return;
      }
      case "mixing": {
        const x = Number(v);
        if (!(x >= 0 && x <= 1)) return void errors.push(`${at}: mixing is a number from 0 (big blocks) to 1 (interleaved).`);
        modifiers.mixing = x;
        return;
      }
      case "review": {
        if (/^off$/i.test(v)) return void (modifiers.review.enabled = false);
        const m = v.match(/^\+?(\d+(?:\.\d+)?)\s*%\s*,?\s*(?:in\s+the\s+)?last\s+(\d+)\s+days?$/i);
        if (!m) return void errors.push(`${at}: review looks like "+20%, last 2 days" or "off".`);
        modifiers.review = { enabled: true, extra: Number(m[1]) / 100, days: Math.max(1, Number(m[2])) };
        return;
      }
      case "ramp-up":
      case "ramp up": {
        if (/^off$/i.test(v)) return void (modifiers.rampUp.enabled = false);
        const x = Number(v);
        if (!(x >= 0 && x <= 3)) return void errors.push(`${at}: ramp-up is "off" or a strength from 0 to 3.`);
        modifiers.rampUp = { enabled: true, strength: x };
        return;
      }
      case "generated names":
        if (!/^(none|date|week|weekdates)$/i.test(v)) return void errors.push(`${at}: generated names is date, week, weekdates or none.`);
        generatedNames = v.toLowerCase() as "none" | "date" | "week" | "weekdates";
        return;
      case "far days by week":
        if (!/^(auto|always|off)$/i.test(v)) return void errors.push(`${at}: far days by week is auto, always or off.`);
        coarse = v.toLowerCase() as "auto" | "always" | "off";
        return;
      case "archive finished work after": {
        const n = readArchiveAfter(v);
        if (!n) return void errors.push(`${at}: archive finished work after takes a number of days, or never.`);
        archiveAfter = n;
        return;
      }
      case "untouched tasks are listed after": {
        const n = readArchiveAfter(v);
        if (!n) return void errors.push(`${at}: untouched tasks are listed after takes a number of days, or never.`);
        staleAfter = n;
        return;
      }
      case "plan past days":
        if (!/^(yes|no)$/i.test(v)) return void errors.push(`${at}: plan past days is yes or no.`);
        planAhead = /^yes$/i.test(v);
        return;
      case "re-plan from":
      case "replan from":
        if (!isDate(v)) return void errors.push(`${at}: re-plan from takes a date, e.g. 2026-12-10.`);
        replanFrom = v;
        return;
      default:
        errors.push(`${at}: unknown setting "${kv[1]}". Known: name, dates, start, end, buffer, min session, mixing, review, ramp-up, re-plan from, plan past days, far days by week, generated names.`);
    }
  });
  // "start:" or "end:" alone change that one of the plan being edited
  const from = start ?? base?.horizon.start;
  const to = end ?? (base?.horizon.rolling ? "rolling" : base?.horizon.end);
  if ((start || end) && from && to) {
    // a rolling end keeps the last fixed end as its stored one (horizon.ts)
    if (to === "rolling") horizon = { start: from, end: base?.horizon.end ?? from, rolling: true };
    else if (to < from) errors.push(`Line ${first}: the plan ends before it starts.`);
    else horizon = { start: from, end: to };
  }
  return { name, horizon, modifiers, replanFrom, planAhead, coarse, archiveAfter, staleAfter, generatedNames, errors };
}

/** `2026-12-08 2h Calculus II`: pin hours of a work item to a date; `2026-12-08 01:00 45m Flashcards` also fixes the time. */
function parsePins(body: string, first: number, work: Work[], eventIds: Set<string>) {
  const errors: string[] = [];
  const locks: Lock[] = [];
  // ref → item, first match wins (as a find over the list did)
  const byRef = new Map<string, Work>();
  for (const [id, ref] of workRefs(work)) if (!byRef.has(ref)) byRef.set(ref, work.find((x) => x.id === id)!);
  const byName = new Map<string, Work>();
  for (const x of work) if (!byName.has(x.name)) byName.set(x.name, x);
  body.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${first + i}`;
    const timed = t.match(/^(\S+)\s+(\d{1,2}:\d{2})\s+(.+)$/);
    const m = (timed ? `${timed[1]} ${timed[3]}` : t).match(/^(\S+)\s+(\S+)\s+(.+)$/);
    if (!m || !isDate(m[1])) return void errors.push(`${at}: a pin looks like "2026-12-08 2h Calculus II" or "2026-12-08 01:00 45m Flashcards".`);
    const start = timed ? parseClockTime(timed[2]) : undefined;
    if (start === null) return void errors.push(`${at}: can't read "${timed![2]}" as a time.`);
    const h = parseHours(m[2]);
    if (h === null || h > 24) return void errors.push(`${at}: can't read "${m[2]}" as hours.`);
    const ref = m[3].trim();
    const given = ref.match(/^task@(\S+)$/)?.[1];
    const w = (given && work.find((x) => x.id === given)) || (byRef.get(ref) ?? byName.get(ref));
    // a generated task prints as its id: a repeat's occurrence "6f3gp6x@2026-11-30", a class's "jlcztw5@2026-12-01#s0:SD"
    const owner = ref.split("@")[0];
    const generated = !w && /^\S+@\d{4}-\d{2}-\d{2}\S*$/.test(ref) && (eventIds.has(owner) || work.some((x) => x.id === owner));
    if (!w && !generated) return void errors.push(`${at}: no work called "${ref}".`);
    locks.push({ workId: w ? w.id : ref, date: m[1], hours: h, ...(start && { start }) });
  });
  return { locks, errors };
}

