import { isDate, WEEKDAY_SHORT } from "./dates";
import { eventsToText, parseClockTime, parseEventsText, parseWeekdays, weekdaysToText } from "./events-text";
import { DEFAULT_ROUTINE, DEFAULT_ROUTINE_NAME, orderPair } from "./routines";
import type { CalendarEvent, Horizon, PlanInput, Routine, RoutineOverlap, RoutineRange, Week } from "./schema";
import { parseWeekText, validZone, weekToText, type ParseResult } from "./text-format";

/**
 * The `# routines` section of the plan's text (routines.ts). One block per routine, its name on a line of
 * its own and the rest indented:
 *
 *   Brazil
 *     at: Sao Paulo
 *     tz: America/Sao_Paulo
 *     days: list
 *     pauses: bike, "Ride Bullet"
 *     daily 08:00-23:00
 *     Sat, Sun 10:00-14:00, at most 3h
 *     every 2 days 18:00-19:00 gym: Gym, flex ±2h
 *     from 2026-12-20 17:00 to 2027-01-06 12:30, Trip to Brazil
 *   overlap Semester 1 & Semester 2: Semester 2
 *
 * - `at:` its place; `tz:` its zone; `days:` List days or Timeline days (day-kind.ts); `pauses:` plan-wide events it cancels, by category, or an event by its
 *   title in quotes.
 * - Week lines (days, then the window or hours, as in `# week`): its typical week. None: the Default week.
 * - Event lines (as in `# events`): events that happen only on its days.
 * - `from … to …`: the dates that follow it, with the times you arrive and leave on a trip's travel days
 *   and a label; "no packing" when a trip needs no packing task.
 * - `overlap A & B: A` (or `: neither`): for two ranges that partly overlap, which one the shared days
 *   follow. A routine with several ranges is named with the range's dates: `Semester 2026-09-01..2027-01-31`.
 */


/** A week as lines with the days that share a spec together: "Mon-Fri 08:00-18:00", "Sat, Sun off". */
export function routineWeekToText(week: Week): string[] {
  const lines = weekToText({ ...week, exceptions: [], stats: [] }).split("\n");
  const specs = lines.map((l) => l.slice(l.indexOf(" ") + 1));
  const groups = new Map<string, number[]>();
  specs.forEach((sp, d) => groups.set(sp, [...(groups.get(sp) ?? []), d]));
  return [...groups].map(([sp, ds]) => `${weekdaysToText(ds)} ${sp}`);
}

// "Mon, Wed", "Mon-Fri", "daily", "weekdays", "weekends" and then a week spec: off, hours, or clock windows, with "at most 5h"
const WEEK_LINE =
  /^((?:daily|weekdays|weekends|every day|(?:[a-z]{3,9}(?:\s*-\s*[a-z]{3,9})?)(?:\s*,\s*[a-z]{3,9}(?:\s*-\s*[a-z]{3,9})?)*))\s+((?:off|-|0|\d+(?:[.,]\d+)?\s*h(?:\s*\d+\s*m?)?|\d+\s*m(?:in)?|\d{1,2}(?::\d{2})?\s*-\s*\d{1,2}(?::\d{2})?(?:\s*,\s*\d{1,2}(?::\d{2})?\s*-\s*\d{1,2}(?::\d{2})?)*)(?:\s*,?\s*(?:at most|max|up to)\s+\S+)?)$/i;

/** A week line, or null when the line is something else (an event). */
function weekLine(t: string): { days: number[]; spec: string } | null {
  const m = t.match(WEEK_LINE);
  if (!m) return null;
  const days = parseWeekdays(m[1]);
  return days ? { days, spec: m[2] } : null;
}

const rangeRef = (r: RoutineRange, routines: Routine[], ranges: RoutineRange[]) => {
  const name = routines.find((x) => x.id === r.routine)?.name ?? r.routine;
  return ranges.filter((x) => x.routine === r.routine).length > 1 ? `${name} ${r.from}..${r.to}` : name;
};

export function routinesToText(p: Pick<PlanInput, "events" | "horizon"> & Partial<Pick<PlanInput, "routines" | "ranges" | "overlaps" | "defaultRoutineName">>): string {
  const routines = p.routines ?? [];
  const ranges = p.ranges ?? [];
  const out: string[] = [];
  // the Default routine: its name when renamed, and the events only its days have (its week is "# week")
  const ownDefault = p.events.filter((e) => e.routine === DEFAULT_ROUTINE && !e.project);
  if (p.defaultRoutineName || ownDefault.length) {
    out.push(p.defaultRoutineName ? `${p.defaultRoutineName} (default)` : DEFAULT_ROUTINE_NAME);
    if (ownDefault.length) out.push(...eventsToText(ownDefault, p.horizon).split("\n").map((l) => `  ${l}`));
  }
  for (const r of routines) {
    out.push(r.name);
    if (r.place) out.push(`  at: ${r.place}`);
    if (r.tz) out.push(`  tz: ${r.tz}`);
    if (r.dayKind) out.push(`  days: ${r.dayKind}`);
    if (r.pauses?.length) out.push(`  pauses: ${r.pauses.map((x) => { const isCategory = p.events.some((y) => y.category.trim().toLowerCase() === x.trim().toLowerCase());
          const e = isCategory ? undefined : p.events.find((y) => y.id === x);
          return e ? `"${e.title}"` : x; }).join(", ")}`);
    if (r.week) out.push(...routineWeekToText(r.week).map((l) => `  ${l}`));
    const evs = p.events.filter((e) => e.routine === r.id && !e.project);
    if (evs.length) out.push(...eventsToText(evs, p.horizon).split("\n").map((l) => `  ${l}`));
    for (const g of ranges.filter((x) => x.routine === r.id))
      out.push(`  from ${g.from}${g.arrive ? ` ${g.arrive}` : ""} to ${g.to}${g.leave ? ` ${g.leave}` : ""}${g.label ? `, ${g.label}` : ""}${g.noPacking ? ", no packing" : ""}`);
  }
  for (const o of p.overlaps ?? []) {
    const [a, b] = [ranges.find((x) => x.id === o.a), ranges.find((x) => x.id === o.b)];
    if (!a || !b) continue;
    const win = o.pick === "neither" ? "neither" : rangeRef(o.pick === "first" ? a : b, routines, ranges);
    out.push(`overlap ${rangeRef(a, routines, ranges)} & ${rangeRef(b, routines, ranges)}: ${win}`);
  }
  return out.join("\n");
}

export interface ParsedRoutines {
  /** the Default routine's new name ("Madrid (default)"); unset: "Default" */
  defaultName?: string;
  routines: Routine[];
  ranges: RoutineRange[];
  overlaps: RoutineOverlap[];
  /** the routines' own events (`routine` set) */
  events: CalendarEvent[];
}

/**
 * Parses the section. Ids come from the plan being edited: a routine by its name, a range by its dates (else
 * its place among the routine's ranges), events by their place in the routine's list (as `# events` does).
 * `planEvents`: the plan-wide events, for pauses that name one by its title.
 */
export function parseRoutinesText(
  text: string,
  base: Partial<Pick<PlanInput, "routines" | "ranges" | "overlaps">> & { events?: CalendarEvent[] },
  horizon: Horizon,
  planEvents: CalendarEvent[],
  newId: () => string,
): ParseResult<ParsedRoutines> {
  const errors: string[] = [];
  const routines: Routine[] = [];
  const ranges: RoutineRange[] = [];
  const events: CalendarEvent[] = [];
  const overlapLines: { line: number; a: string; b: string; win: string }[] = [];
  let defaultRename: string | undefined;
  type Block = { r: Routine; first: number; week: string[]; eventLines: { line: number; text: string }[]; ranges: { line: number; g: Omit<RoutineRange, "id" | "routine"> }[] };
  const blocks: Block[] = [];
  let cur: Block | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const at = `Line ${i + 1}`;
    const t = raw.trim();
    if (!/^\s/.test(raw)) {
      const ov = t.match(/^overlap\s+(.+?)\s+&\s+(.+?)\s*:\s*(.+)$/i);
      if (ov) return void overlapLines.push({ line: i + 1, a: ov[1].trim(), b: ov[2].trim(), win: ov[3].trim() });
      // the Default routine's block: "Default", or "Madrid (default)" for a renamed one; only events
      const dm = t.match(/^(.+?)\s*\(default\)$/i);
      if (dm || t.toLowerCase() === DEFAULT_ROUTINE_NAME.toLowerCase()) {
        if (blocks.some((b) => b.r.id === DEFAULT_ROUTINE)) return void errors.push(`${at}: the Default routine is written twice.`);
        if (dm && dm[1].toLowerCase() !== DEFAULT_ROUTINE_NAME.toLowerCase()) defaultRename = dm[1].trim();
        cur = { r: { id: DEFAULT_ROUTINE, name: dm ? dm[1].trim() : DEFAULT_ROUTINE_NAME }, first: i + 1, week: [], eventLines: [], ranges: [] };
        blocks.push(cur);
        return;
      }
      if (blocks.some((b) => b.r.name.toLowerCase() === t.toLowerCase())) return void errors.push(`${at}: there are two routines called "${t}".`);
      const was = (base.routines ?? []).find((r) => r.name.toLowerCase() === t.toLowerCase());
      cur = { r: { id: was?.id ?? newId(), name: t }, first: i + 1, week: [], eventLines: [], ranges: [] };
      blocks.push(cur);
      return;
    }
    if (!cur) return void errors.push(`${at}: start with the routine's name, then its lines indented.`);
    const b: Block = cur;
    if (b.r.id === DEFAULT_ROUTINE && (/^(at|tz|pauses|days)\s*:/i.test(t) || /^from\s+\d/i.test(t) || weekLine(t)))
      return void errors.push(`${at}: the Default routine holds only events here; its week is in "# week", and it has no dates of its own.`);
    const kv = t.match(/^(at|tz|pauses|days)\s*:\s*(.*)$/i);
    if (kv) {
      const v = kv[2].trim();
      const k = kv[1].toLowerCase();
      if (k === "at") {
        if (v) b.r.place = v;
      } else if (k === "tz") {
        if (v && !validZone(v)) return void errors.push(`${at}: "${v}" isn't a time zone; use a name like America/Sao_Paulo.`);
        if (v) b.r.tz = v;
      } else if (k === "days") {
        if (!/^(list|timeline)$/i.test(v)) return void errors.push(`${at}: days is "list" (hours and an order) or "timeline" (clock times).`);
        b.r.dayKind = v.toLowerCase() as "list" | "timeline";
      } else {
        const list: string[] = [];
        for (const part of v.split(/\s*,\s*/).filter(Boolean)) {
          const q = part.match(/^"(.+)"$/);
          if (q) {
            const e = planEvents.find((x) => x.title === q[1]);
            if (!e) return void errors.push(`${at}: no event called "${q[1]}" to pause.`);
            list.push(e.id);
          } else list.push(part);
        }
        if (list.length) b.r.pauses = list;
      }
      return;
    }
    const rg = t.match(/^from\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?\s+(?:to|until|\.\.)\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?\s*(?:,\s*(.*))?$/i);
    if (rg) {
      const [, from, arr, to, lv, rest] = rg;
      if (!isDate(from) || !isDate(to) || to < from) return void errors.push(`${at}: "from ${from} to ${to}" is not a valid date range.`);
      const arrive = arr ? parseClockTime(arr) : undefined;
      const leave = lv ? parseClockTime(lv) : undefined;
      if (arrive === null || leave === null) return void errors.push(`${at}: can't read the arrival or leaving time (like 17:00).`);
      let label: string | undefined;
      let noPacking = false;
      for (const o of (rest ?? "").split(/\s*,\s*/).filter(Boolean)) {
        if (/^no packing$/i.test(o)) noPacking = true;
        else label = label ? `${label}, ${o}` : o;
      }
      b.ranges.push({ line: i + 1, g: { from, to, ...(arrive && { arrive }), ...(leave && { leave }), ...(label && { label }), ...(noPacking && { noPacking }) } });
      return;
    }
    if (weekLine(t)) return void b.week.push(t);
    b.eventLines.push({ line: i + 1, text: t });
  });

  for (const b of blocks) {
    if (b.week.length) {
      // one line per day, as "# week" reads them
      const perDay: string[] = [];
      const seen = new Set<number>();
      for (const l of b.week) {
        const w = weekLine(l)!;
        for (const d of w.days) {
          if (seen.has(d)) {
            errors.push(`Line ${b.first}: ${b.r.name}: ${WEEKDAY_SHORT[d]} appears twice in its week.`);
            continue;
          }
          seen.add(d);
          perDay.push(`${WEEKDAY_SHORT[d]} ${w.spec}`);
        }
      }
      const w = parseWeekText(perDay.join("\n"));
      if (!w.ok) errors.push(...w.errors.map((e) => `Line ${b.first}: ${b.r.name}: ${e.replace(/^Line \d+: /, "")}`));
      else b.r.week = { weekday: w.value.weekday, ...(w.value.weekGrid && { weekGrid: w.value.weekGrid }), ...(w.value.workCap && { workCap: w.value.workCap }) };
    }
    if (b.eventLines.length) {
      const mine = (base.events ?? []).filter((e) => e.routine === b.r.id && !e.project);
      const ev = parseEventsText(b.eventLines.map((x) => x.text).join("\n"), mine, newId);
      if (!ev.ok) errors.push(...ev.errors.map((e) => e.replace(/^Line (\d+)/, (_, n) => `Line ${b.eventLines[Number(n) - 1]?.line ?? b.first}`)));
      else events.push(...ev.value.map((e) => ({ ...e, routine: b.r.id })));
    }
    const was = (base.ranges ?? []).filter((g) => g.routine === b.r.id);
    const used = new Set<string>();
    const byDates = b.ranges.map(({ g }) => was.find((x) => x.from === g.from && x.to === g.to));
    for (const x of byDates) if (x) used.add(x.id);
    b.ranges.forEach(({ g }, k) => {
      const id = byDates[k]?.id ?? was.find((x, j) => j === k && !used.has(x.id))?.id ?? newId();
      used.add(id);
      ranges.push({ id, routine: b.r.id, ...g });
    });
    if (b.r.id !== DEFAULT_ROUTINE) routines.push(b.r);
  }

  // overlap choices: each side a routine's name, with the range's dates when it has several
  const findRange = (ref: string): RoutineRange | string => {
    const m = ref.match(/^(.+?)\s+(\d{4}-\d{2}-\d{2})\s*\.\.\s*(\d{4}-\d{2}-\d{2})$/);
    const name = (m ? m[1] : ref).trim().toLowerCase();
    const r = routines.find((x) => x.name.toLowerCase() === name);
    if (!r) return `no routine called "${m ? m[1] : ref}"`;
    const mine = ranges.filter((g) => g.routine === r.id && (!m || (g.from === m[2] && g.to === m[3])));
    if (mine.length === 1) return mine[0];
    return mine.length ? `${r.name} has several ranges; add the dates, like "${r.name} ${mine[0].from}..${mine[0].to}"` : `${r.name} has no range ${m ? `${m[2]}..${m[3]}` : ""}`.trim();
  };
  const overlaps: RoutineOverlap[] = [];
  for (const o of overlapLines) {
    const [x, y] = [findRange(o.a), findRange(o.b)];
    if (typeof x === "string" || typeof y === "string") {
      errors.push(`Line ${o.line}: ${typeof x === "string" ? x : y}.`);
      continue;
    }
    const [a, b] = orderPair({ ranges }, x, y);
    let pick: RoutineOverlap["pick"];
    if (/^neither$/i.test(o.win)) pick = "neither";
    else {
      const w = o.win === o.a ? x : o.win === o.b ? y : findRange(o.win);
      if (typeof w === "string" || (w !== a && w !== b)) {
        errors.push(`Line ${o.line}: after the colon, name one of the two (or "neither").`);
        continue;
      }
      pick = w === a ? "first" : "second";
    }
    overlaps.push({ a: a.id, b: b.id, pick });
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: { ...(defaultRename && { defaultName: defaultRename }), routines, ranges, overlaps, events } };
}
