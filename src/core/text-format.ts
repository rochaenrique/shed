import { daysWords } from "./rough-length";
import { addDays, isDate, WEEKDAY_SHORT, type ISODate } from "./dates";
import type { CalendarEvent, CapacityException, DateRef, Demand, Horizon, Marker, PlanInput, StatRule, Work } from "./schema";
import { putRef, readDateRef, refOf, refWriter, resolveDateRefs } from "./date-ref";
import type { TripPlan } from "./trips";
import { withTime } from "./due-time";
import { todayISO } from "./dates";
import { CELL_HOURS, CELLS_PER_DAY, cellLabel, dayRanges, gridFromWeekday, gridToWeekday, type WeekGrid } from "./week-grid";
import { parsePickDay, parseRepeat, pickDayText, repeatText } from "./repeat";
import { parsePlaces, parseSetTime, placesText, setTimeText } from "./set-time";
import { parseRoute, routesText } from "./places";
import { readSteps, stepsText } from "./steps";
import { partText, readPart, setPart, splitPart, waitTotal } from "./part-wait";
import { ancestors, flattenDeps, hasOwnTime, orderTree } from "./work";
import { isQuoted, keepIds, keyOf, readName, writeName } from "./text-ids";

/**
 * Plain-text form of the typical week, capacity changes and work, for pasting from other
 * tools and quick editing. Deliberately small and line-based; errors name the
 * line and what was expected. Printing then parsing returns the same data.
 *
 * Typical week — one line per day, either total hours or time ranges:
 *   Mon 7h            Tue 6h30          Sun off
 *   Mon 09:00-12:00, 13:00-17:00        Sat 10-14
 * If any day uses ranges the week becomes a calendar; days given as hours then
 * get one block starting at 09:00. Missing days are 0h.
 *
 * Work — a name line, then indented `key: value` lines; parts are name lines
 * indented under their parent (see the work section below):
 *   Calculus II
 *     time: 10 topics x 2h30 + 4 past exams x 3h
 *     difficulty: 1.3
 *     deadline: 2026-12-21
 * A deadline may have a time of day: `deadline: 2026-12-21 18:00`.
 * time forms: `40h` · `5h/week` · `20h/month` · `share 2` · `leftover Tue, Thu`
 *   · `<n> <label> x <hours> + …` (from content).
 */

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

// ───────────────────────── hours ─────────────────────────

/** "7h", "6h30", "45m", "2.5h", "2.5" → hours. null if unreadable. */
export function parseHours(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  let m = s.match(/^(\d+(?:\.\d+)?)h?$/);
  if (m) return Number(m[1]);
  m = s.match(/^(\d+)h(\d{1,2})m?$/);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = s.match(/^(\d+)m(in)?$/);
  if (m) return Number(m[1]) / 60;
  return null;
}

/** A time of day ("morning", "18-22", "18:00-22:00") as a task's `when`, or null. */
export function readWhen(raw: string): string | null {
  const v = raw.trim().toLowerCase().replace(/\s+/g, "").replace("–", "-");
  if (["morning", "afternoon", "evening"].includes(v)) return v;
  const r = v.match(/^(\d{1,2}(?::\d{2})?)-(\d{1,2}(?::\d{2})?)$/);
  if (!r) return null;
  const clock = (x: string) => {
    const [h, m = "0"] = x.split(":");
    return Number(h) * 60 + Number(m) <= 24 * 60 && Number(m) < 60 ? `${h.padStart(2, "0")}:${m.padStart(2, "0")}` : null;
  };
  const [a, b] = [clock(r[1]), clock(r[2])];
  return a && b && a < b ? `${a}-${b}` : null;
}

/** Exact, parseable hours: 7 → "7h", 6.5 → "6h30", 0.75 → "45m", 2.4 → "2.4h". */
export function formatHours(h: number): string {
  const mins = Math.round(h * 60);
  if (Math.abs(mins - h * 60) > 1e-6) return `${+h.toFixed(4)}h`;
  const H = Math.floor(mins / 60);
  const M = mins % 60;
  if (H === 0) return `${M}m`;
  return M ? `${H}h${String(M).padStart(2, "0")}` : `${H}h`;
}

// ───────────────────────── typical week ─────────────────────────

const DAY_ALIASES: Record<string, number> = Object.fromEntries(
  WEEKDAY_SHORT.flatMap((d, i) => {
    const full = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"][i];
    return [
      [d.toLowerCase(), i],
      [full, i],
    ];
  }),
);

export function parseDay(raw: string): number | null {
  return DAY_ALIASES[raw.trim().toLowerCase()] ?? null;
}

export function weekToText(capacity: PlanInput["capacity"]): string {
  // ", at most 5h": the day's work hours (a cap inside the window)
  const cap = (d: number) => {
    const c = capacity.workCap?.[d];
    return c === null || c === undefined ? "" : `, at most ${formatHours(c)}`;
  };
  if (capacity.weekGrid) {
    return capacity.weekGrid
      .map((day, d) => {
        const ranges = dayRanges(day);
        return `${WEEKDAY_SHORT[d]} ${ranges.length ? ranges.map(([a, b]) => `${cellLabel(a)}-${cellLabel(b)}`).join(", ") : "off"}${cap(d)}`;
      })
      .join("\n");
  }
  return capacity.weekday.map((h, d) => `${WEEKDAY_SHORT[d]} ${h > 0 ? formatHours(h) : "off"}${cap(d)}`).join("\n");
}

/** "9", "09:30", "24:00" → cell index (half hours). null if not on the half hour. */
function parseClock(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 24 || min >= 60 || (h === 24 && min > 0) || min % 30 !== 0) return null;
  return (h * 60 + min) / (CELL_HOURS * 60);
}

export function parseWeekText(text: string): ParseResult<{ weekday: number[]; weekGrid?: WeekGrid; workCap?: (number | null)[] }> {
  const errors: string[] = [];
  const hours: (number | null)[] = Array(7).fill(null);
  const caps: (number | null)[] = Array(7).fill(null);
  const ranges: ([number, number][] | null)[] = Array(7).fill(null);

  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.replace(/#.*/, "").trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const m = t.match(/^(\S+)\s*:?\s*(.*)$/)!;
    const d = parseDay(m[1].replace(/:$/, ""));
    if (d === null) return void errors.push(`${at}: "${m[1]}" is not a day (use Mon, Tue, … or Monday, …).`);
    if (hours[d] !== null || ranges[d] !== null) return void errors.push(`${at}: ${WEEKDAY_SHORT[d]} appears twice.`);
    let spec = m[2].trim().toLowerCase();
    // ", at most 5h" (or "max 5h"): the day's work hours
    const cm = spec.match(/,?\s*(?:at most|max|up to)\s+(\S+)\s*$/);
    if (cm) {
      const c = parseHours(cm[1]);
      if (c === null || c > 24) return void errors.push(`${at}: can't read "${cm[1]}" as work hours, e.g. at most 5h.`);
      caps[d] = c;
      spec = spec.slice(0, cm.index).trim();
    }
    if (spec === "" || spec === "off" || spec === "-" || spec === "0") return void (hours[d] = 0);

    if (spec.includes("-")) {
      const out: [number, number][] = [];
      for (const part of spec.split(",")) {
        const [a, b, extra] = part.split("-");
        const ca = parseClock(a ?? "");
        const cb = parseClock(b ?? "");
        if (extra !== undefined || ca === null || cb === null)
          return void errors.push(`${at}: can't read "${part.trim()}" (use times like 09:00-12:30, on the hour or half hour).`);
        if (cb <= ca) return void errors.push(`${at}: "${part.trim()}" ends before it starts.`);
        out.push([ca, cb]);
      }
      ranges[d] = out;
      return;
    }
    const h = parseHours(spec);
    if (h === null || h > 24) return void errors.push(`${at}: can't read "${m[2].trim()}" (use hours like 7h, 6h30, or ranges like 09:00-13:00, or "off").`);
    hours[d] = h;
  });

  if (errors.length) return { ok: false, errors };

  const weekdayFromHours = hours.map((h) => h ?? 0);
  const workCap = caps.some((c) => c !== null) ? { workCap: caps } : {};
  if (ranges.every((r) => r === null)) return { ok: true, value: { weekday: weekdayFromHours, ...workCap } };

  // calendar mode: ranges as given; hour-only days get a 09:00 block
  const seeded = gridFromWeekday(weekdayFromHours);
  const grid = seeded.map((row, d) => {
    const r = ranges[d];
    if (!r) return row;
    const cells = Array(CELLS_PER_DAY).fill("0");
    for (const [a, b] of r) for (let c = a; c < b; c++) cells[c] = "1";
    return cells.join("");
  });
  return { ok: true, value: { weekday: gridToWeekday(grid), weekGrid: grid, ...workCap } };
}

// ───────────────────────── known changes ─────────────────────────
//
// One change per line: dates, what happens to the hours, optional label.
//   2026-12-08..2026-12-10 off Trip      (off = set to 0h)
//   2026-12-21 = 2h Exam day             (= sets the day's hours)
//   2026-12-24 -2h Family dinner         (+/- adds or removes hours)
//   2026-12-31 x0.5 New year             (x scales the day's hours)

export function exceptionsToText(exceptions: CapacityException[]): string {
  return exceptions
    .map((e) => {
      const dates = e.from === e.to ? e.from : `${e.from}..${e.to}`;
      const op =
        e.op === "windows"
          ? `= ${(e.windows ?? []).join(", ")}`
          : e.op === "set"
            ? e.value === 0
              ? "off"
              : `= ${formatHours(e.value)}`
            : e.op === "add"
              ? `${e.value < 0 ? "-" : "+"}${formatHours(Math.abs(e.value))}`
              : `x${e.value}`;
      const zone = e.tz ? ` @${e.tz}` : "";
      return `${dates} ${op}${zone}${e.label ? ` ${e.label}` : ""}`;
    })
    .join("\n");
}

/** An IANA zone the runtime knows. */
export function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** A label as a key (moved dates keep their id); an empty label matches nothing, or a new unnamed line would take a deleted one's id. */
let unnamed = 0;
const labelKey = (x: { label: string }) => (x.label ? keyOf("label", x.label) : `\u0000${++unnamed}`);

/** Ids are kept by content (text-ids.ts), so editing, inserting or moving a line keeps each one's identity. */
export function parseExceptionsText(text: string, existing: CapacityException[], newId: () => string): ParseResult<CapacityException[]> {
  const errors: string[] = [];
  const out: CapacityException[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.replace(/#.*/, "").trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    // clock windows, optionally in a time zone: 2026-11-30 = 10:00-11:00, 21:00-23:00 @America/Sao_Paulo Plane (TODO 30)
    const w = t.match(/^(\S+?)(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?\s+=\s*((?:\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*,?\s*)+)(?:@(\S+))?\s*(.*)$/i);
    if (w) {
      const [, from, toRaw, list, tz, label = ""] = w;
      const to = toRaw ?? from;
      if (!isDate(from) || !isDate(to) || to < from) return void errors.push(`${at}: dates must look like 2026-12-24 (a range ends after it starts).`);
      const windows: string[] = [];
      for (const part of list.split(",").map((x) => x.trim()).filter(Boolean)) {
        const r = part.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
        const pad = (h: string, m: string) => `${h.padStart(2, "0")}:${m}`;
        if (!r || Number(r[1]) > 23 || Number(r[3]) > 24 || Number(r[2]) > 59 || Number(r[4]) > 59) return void errors.push(`${at}: can't read "${part}" as a window like 21:00-23:00.`);
        const [a, b] = [pad(r[1], r[2]), pad(r[3], r[4])];
        if (b <= a) return void errors.push(`${at}: the window ${part} ends before it starts.`);
        windows.push(`${a}-${b}`);
      }
      if (tz && !validZone(tz)) return void errors.push(`${at}: "${tz}" isn't a time zone; use a name like America/Sao_Paulo or Europe/Madrid.`);
      out.push({ id: "", from, to, op: "windows", value: 0, label: label.trim(), windows, ...(tz && { tz }) });
      return;
    }
    const m = t.match(/^(\S+?)(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?\s+(off|=\s*\S+|[+-]\s*\S+|[x×*]\s*\S+)(?:\s+(.*))?$/i);
    if (!m) return void errors.push(`${at}: expected "<date>[..<date>] <change> [label]", e.g. 2026-12-24 -2h Dinner or 2026-12-08..2026-12-10 off Trip.`);
    const [, from, toRaw, change, label = ""] = m;
    const to = toRaw ?? from;
    if (!isDate(from) || !isDate(to)) return void errors.push(`${at}: dates must look like 2026-12-24.`);
    if (to < from) return void errors.push(`${at}: the range ends before it starts.`);

    const c = change.toLowerCase().replace(/\s+/g, "");
    let op: CapacityException["op"];
    let value: number | null;
    if (c === "off") [op, value] = ["set", 0];
    else if (c[0] === "=") [op, value] = ["set", parseHours(c.slice(1))];
    else if (c[0] === "+" || c[0] === "-") {
      const h = parseHours(c.slice(1));
      [op, value] = ["add", h === null ? null : c[0] === "-" ? -h : h];
    } else {
      const n = Number(c.slice(1));
      [op, value] = ["mul", c.length > 1 && Number.isFinite(n) && n >= 0 ? n : null];
    }
    if (value === null || (op === "set" && value > 24))
      return void errors.push(`${at}: can't read "${change}". Use off, = 2h, +1h, -2h30 or x0.5.`);
    out.push({ id: "", from, to, op, value, label: label.trim() });
  });
  if (errors.length) return { ok: false, errors };
  // ids by content (an inserted line doesn't shift the others'; painted days keep their "paint-" ids)
  const what = (c: CapacityException) => keyOf(c.op, c.value, c.windows ?? [], c.tz ?? "");
  return { ok: true, value: keepIds(out, existing, [(c) => keyOf(c.from, c.to, what(c), c.label), (c) => keyOf(c.from, c.to, c.label), (c) => keyOf(c.from, c.to), labelKey], newId) };
}

// ───────────────────────── approximate rules ─────────────────────────
//
// One rule per line, optionally preceded by a date range (default: the whole plan):
//   3 x 2h Family dinners                (3 events costing 2h each)
//   80% full, rest 3h                    (80% of days are full; the others have 3h)
//   2026-12-14..2026-12-20 2 x 1h30 Gym

export function statsToText(stats: StatRule[], horizon: Horizon): string {
  return stats
    .map((r) => {
      const whole = r.from === horizon.start && r.to === horizon.end;
      const dates = whole ? "" : `${r.from === r.to ? r.from : `${r.from}..${r.to}`} `;
      const rule = r.kind === "occurrences" ? `${r.count} x ${formatHours(r.hoursEach)}` : `${+(r.fullFraction * 100).toFixed(2)}% full, rest ${formatHours(r.reducedHours)}`;
      return `${dates}${rule}${r.label ? ` ${r.label}` : ""}`;
    })
    .join("\n");
}

/** Ids are kept by position so editing a line keeps its identity. */
export function parseStatsText(text: string, existing: StatRule[], horizon: Horizon, newId: () => string): ParseResult<StatRule[]> {
  const errors: string[] = [];
  const out: StatRule[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    let t = line.replace(/#.*/, "").trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    let from = horizon.start;
    let to = horizon.end;
    const dm = t.match(/^(\d\S*?)(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?\s+(.*)$/i);
    if (dm && /^\d{4}-|\//.test(dm[1])) {
      [from, to] = [dm[1], dm[2] ?? dm[1]];
      if (!isDate(from) || !isDate(to)) return void errors.push(`${at}: dates must look like 2026-12-24.`);
      if (to < from) return void errors.push(`${at}: the range ends before it starts.`);
      t = dm[3];
    }
    const id = "";
    const occ = t.match(/^(\d+(?:\.\d+)?)\s*[x×*]\s*(\S+)(?:\s+(.*))?$/i);
    if (occ) {
      const h = parseHours(occ[2]);
      if (h === null || h > 24) return void errors.push(`${at}: can't read "${occ[2]}" as hours, e.g. 2h or 1h30.`);
      return void out.push({ id, kind: "occurrences", count: Number(occ[1]), hoursEach: h, from, to, label: (occ[3] ?? "").trim() });
    }
    const frac = t.match(/^(\d+(?:\.\d+)?)\s*%\s*(?:of\s+days\s+)?(?:are\s+)?full(?:\s+days?)?\s*[,;]?\s*(?:rest|else|otherwise|others)\s+(\S+)(?:\s+(.*))?$/i);
    if (frac) {
      const p = Number(frac[1]);
      if (p > 100) return void errors.push(`${at}: ${p}% is more than 100%.`);
      const h = parseHours(frac[2]);
      if (h === null || h > 24) return void errors.push(`${at}: can't read "${frac[2]}" as hours, e.g. 3h.`);
      return void out.push({ id, kind: "fraction", fullFraction: p / 100, reducedHours: h, from, to, label: (frac[3] ?? "").trim() });
    }
    errors.push(`${at}: expected "3 x 2h Dinners" or "80% full, rest 3h" (dates in front are optional).`);
  });
  if (errors.length) return { ok: false, errors };
  // ids by content: the whole rule, then its dates and label, then its label
  const all = (r: StatRule) => JSON.stringify(Object.entries(r).filter(([k]) => k !== "id").sort(([a], [b]) => (a < b ? -1 : 1)));
  return { ok: true, value: keepIds(out, existing, [all, (r) => keyOf(r.from, r.to, r.label), (r) => keyOf(r.kind, r.label)], newId) };
}

// ───────────────────────── work ─────────────────────────
//
// A name line, then its details as indented `key: value` lines. Work inside
// other work is a name line indented under its parent:
//   Estabilizar
//     deadline: 2026-12-21
//     Gizmo
//       time: 1h
//     Paleta UX
//       time: 3h
// `time:` is required for work without parts; on a parent it is optional own
// time on top of its parts. Unset settings are inherited from the parent.

const NO_LENGTH_TEXT = "no length";
const KEYS = ["time", "after", "in order", "overlap", "deadline", "finish early", "start", "priority", "essential", "difficulty", "volume", "color", "min session", "max per day", "spread", "mixing", "when", "sitting", "repeat", "reminder", "pick day", "set time", "done when over", "archived", "restored", "kept", "animation", "checklist", "checklist starts", "at", "where", "study", "names", "status", "big 3", "notes", "link", "prefer", "id"] as const;

/** How `after:` names an item: its name, or Parent/Name when the name is not unique. */
export function workRef(work: Work[], id: string): string {
  const w = work.find((x) => x.id === id);
  if (!w) return id;
  const same = work.filter((x) => x.name.toLowerCase() === w.name.toLowerCase()).length;
  return same > 1 ? [...ancestors(work, id).reverse(), w].map((x) => x.name).join("/") : w.name;
}

/** `workRef` of every item at once (id → ref), in O(n) instead of O(n) per item. */
export function workRefs(work: Work[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const w of work) count.set(w.name.toLowerCase(), (count.get(w.name.toLowerCase()) ?? 0) + 1);
  const byId = new Map(work.map((w) => [w.id, w]));
  const out = new Map<string, string>();
  for (const w of work) out.set(w.id, (count.get(w.name.toLowerCase()) ?? 0) > 1 ? [...ancestors(work, w.id, byId).reverse(), w].map((x) => x.name).join("/") : w.name);
  return out;
}
type Key = (typeof KEYS)[number];

/** A name that would read as a detail line ("time: x"), a comment ("# work", "a # b") or a quoted name. */
const oddName = (name: string) => /^(?:big 3|[a-z][a-z ]*?)\s*:/.test(name) || /^#|\s#(?=\s|$)/.test(name);

/**
 * Every item's reference as text (id → ref): its name, Parent/Name when it isn't unique, or `task@id` when neither
 * would read back as this one (twins in one group, no name, a "/" or, in a `list`, a comma in it).
 */
export function taskRefs(work: Work[], list = false): Map<string, string> {
  const refs = workRefs(work);
  const count = new Map<string, number>();
  for (const r of refs.values()) count.set(r.toLowerCase(), (count.get(r.toLowerCase()) ?? 0) + 1);
  const names = new Map<string, number>();
  for (const w of work) names.set(w.name.toLowerCase(), (names.get(w.name.toLowerCase()) ?? 0) + 1);
  const paths = work.filter((w) => refs.get(w.id) !== w.name || w.name.includes("/")).map((w) => refs.get(w.id)!.toLowerCase());
  for (const w of work) {
    const r = refs.get(w.id)!;
    const l = r.toLowerCase();
    const path = r !== w.name;
    if (!w.name || /(^|\s)#(?=\s|$)/.test(r) || r !== r.trim() || /["\n\r\t]/.test(r) || w.name.includes("/") || (list && r.includes(",")) || count.get(l)! > 1 || (!path && names.get(l)! > 1) || (path && paths.filter((p) => p.endsWith(`/${l}`)).length > 0)) refs.set(w.id, `task@${w.id}`);
  }
  return refs;
}

/** A stable id from a task's path: "SO/Prep Thu 3 Dec" → "so/prep-thu-3-dec" (TODO 29). */
export function slugId(path: string[]): string {
  return path
    .map((p) =>
      p
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "x",
    )
    .join("/");
}

/** The path of names from the top-level project down to the item. */
export function workPath(work: Work[], id: string): string[] {
  const byId = new Map(work.map((w) => [w.id, w]));
  const out: string[] = [];
  for (let w = byId.get(id); w; w = w.parent ? byId.get(w.parent) : undefined) out.unshift(w.name);
  return out;
}

const notesLine = (notes: string) => notes.replace(/\s*\n\s*/g, " / ");

/** The plan's stretches of days (trips.ts), for the dates that follow one: the tasks' text is read and written with them. */
const periodsOf = (p: TripPlan | undefined) => ({ routines: p?.routines, ranges: p?.ranges, holidays: p?.holidays, places: p?.places, exceptions: p?.exceptions ?? p?.capacity?.exceptions });

/** `ids`: also print each item's id when it isn't the one its path would give (whole-plan text, so a re-parse keeps ids). */
export function workToText(work: Work[], markers: Marker[] = [], opts: { ids?: boolean; events?: CalendarEvent[]; plan?: TripPlan } = {}): string {
  const dated = { ...periodsOf(opts.plan), markers, work, events: opts.events ?? [] };
  const refText = refWriter(dated);
  // a reference that gives no date (its target was deleted, a circle) wouldn't read back, and would keep the whole
  // text from loading: the date the task keeps is written instead
  const lost = new Set(resolveDateRefs(dated, todayISO()).problems.map((p) => `${p.field}:${p.id}`));
  const blocks: string[] = [];
  const refs = taskRefs(work, true);
  // twins in one group are told apart by their ids
  const twins = new Map<string, number>();
  const twinKey = (w: Work) => `${w.parent ?? ""}\u0000${w.name.toLowerCase()}`;
  for (const w of work) twins.set(twinKey(w), (twins.get(twinKey(w)) ?? 0) + 1);
  // indexed once: per-item lookups in the whole list made this O(n²) (scripts/perf-budget.ts)
  const byId = new Map(work.map((w) => [w.id, w]));
  const parents = new Set(work.flatMap((w) => (w.parent !== undefined ? [w.parent] : [])));
  const path = (id: string) => {
    const out: string[] = [];
    for (let x = byId.get(id), n = 0; x && n <= work.length; x = x.parent !== undefined ? byId.get(x.parent) : undefined, n++) out.unshift(x.name);
    return out;
  };
  for (const w of orderTree(work)) {
    const pad = "  ".repeat(path(w.id).length - 1);
    const lines = [pad + writeName(w.name, oddName)];
    const kv = (k: string, v: string | number) => lines.push(`${pad}  ${k}: ${v}`);
    if (!parents.has(w.id) || hasOwnTime(w)) kv("time", w.noLength ? `${NO_LENGTH_TEXT}${w.demand.kind === "fixed" && w.demand.hours !== 1 ? `, plan ${formatHours(w.demand.hours)}` : ""}` : w.workDays ? `${daysWords(w.workDays)}, now ${demandToText(w.demand)}` : demandToText(w.demand));
    if (w.demand.kind === "derived") {
      if (w.demand.difficulty !== 1) kv("difficulty", w.demand.difficulty);
      if (w.demand.volume !== 1) kv("volume", w.demand.volume);
    }
    const st = lost.has(`start:${w.id}`) ? undefined : refOf(w, "start");
    if (st) kv("start", refText(st));
    else if (w.start) kv("start", w.start);
    const dl = lost.has(`deadline:${w.id}`) ? undefined : refOf(w, "deadline");
    // a marker's own date keeps its older "@Marker" form
    const mk = dl?.kind === "marker" && !dl.days ? markers.find((m) => m.id === dl.id && !!m.title.trim() && !/(^|\s)#(?=\s|$)/.test(m.title) && markers.filter((x) => x.title.trim() === m.title.trim()).length === 1) : undefined;
    if (mk) kv("deadline", `@${mk.title.trim()}`);
    else if (dl) kv("deadline", refText(dl));
    else if (w.deadline) kv("deadline", withTime(w.deadline, w.deadlineTime));
    if (w.finishEarly !== undefined) kv("finish early", `${w.finishEarly}d`);
    if (w.priority !== undefined) kv("priority", w.priority);
    if (w.essential !== undefined) kv("essential", w.essential ? "yes" : "no");
    if (w.minSession !== undefined) kv("min session", formatHours(w.minSession));
    if (w.maxPerDay !== undefined) kv("max per day", formatHours(w.maxPerDay));
    if (w.spread !== undefined) kv("spread", `every ${w.spread} days`);
    if (w.mixing !== undefined) kv("mixing", w.mixing);
    if (w.when !== undefined) kv("when", w.when);
    if (w.sitting !== undefined) kv("sitting", w.sitting.min === w.sitting.max ? formatHours(w.sitting.min) : `${formatHours(w.sitting.min)}-${formatHours(w.sitting.max)}`);
    if (w.repeat) kv("repeat", repeatText(w.repeat));
    if (w.reminder) kv("reminder", `${w.reminder.minutes ? `${w.reminder.minutes}m` : "yes"}${w.reminder.ends ? ", then gone" : ""}`);
    if (w.pickDay) kv("pick day", pickDayText(w.pickDay));
    if (w.setTime) kv("set time", setTimeText(w.setTime));
    if (w.doneWhenOver) kv("done when over", "yes");
    if (w.archived) kv("archived", w.archived);
    if (w.restored) kv("restored", w.restored);
    if (w.kept) kv("kept", w.kept);
    if (w.animation) kv("animation", w.animation);
    if (w.where?.length) kv("where", w.where.join(", "));
    if (w.places?.length || w.commutes?.length) kv("at", [...(w.places?.length ? [placesText(w.places)] : []), ...routesText(w.commutes ?? [])].join(" or "));
    if (w.generatedNames) kv("names", w.generatedNames);
    if (w.prefer?.length) kv("prefer", [...w.prefer].sort((a, b) => a.weekday - b.weekday).map((p) => `${WEEKDAY_SHORT[p.weekday]} ${p.hours ? formatHours(p.hours) : "off"}`).join(", "));
    if (w.status !== undefined) kv("status", w.status);
    if (w.steps?.items.length) kv("checklist", stepsText(w.steps, formatHours));
    if (w.steps?.items.length && w.steps.again !== undefined) kv("checklist starts", w.steps.again ? "again" : "where it was");
    if (w.notes) kv("notes", notesLine(w.notes));
    if (w.link) kv("link", w.link);
    if (w.after?.length) kv("after", w.after.map((a) => (w.afterPart?.[a] ? partText(w.afterPart[a], refs.get(a) ?? a) : (refs.get(a) ?? a))).join(", "));
    if (w.inOrder) kv("in order", "yes");
    if (w.overlap) kv("overlap", "yes");
    kv("color", w.color);
    if ((opts.ids && w.id !== slugId(path(w.id))) || !w.name || twins.get(twinKey(w))! > 1) kv("id", w.id);
    // a blank line between top-level work only, so a tree reads as one block
    blocks.push((w.parent === undefined && blocks.length ? "\n" : "") + lines.join("\n"));
  }
  return blocks.join("\n");
}

function demandToText(d: Demand): string {
  switch (d.kind) {
    case "fixed":
      return d.min !== undefined || d.max !== undefined
        ? `${formatHours(Math.min(d.min ?? d.hours, d.hours))}-${formatHours(Math.max(d.max ?? d.hours, d.hours))}, plan ${formatHours(d.hours)}`
        : formatHours(d.hours);
    case "rate": {
      const lo = Math.min(d.min ?? d.hours, d.hours);
      const hi = Math.max(d.max ?? d.hours, d.hours);
      const amount = lo === d.hours && hi === d.hours ? formatHours(d.hours) : `${formatHours(lo)}-${formatHours(hi)}`;
      const plan = (lo !== d.hours || hi !== d.hours) && Math.abs(d.hours - Math.round(((lo + hi) / 2) * 4) / 4) > 1e-9 ? `, plan ${formatHours(d.hours)}` : "";
      return `${amount}/${d.per}${d.each ? " each week" : ""}${plan}`;
    }
    case "share":
      return `share ${d.weight}`;
    case "fill":
      return `leftover ${d.weekdays.map((w) => WEEKDAY_SHORT[w]).join(", ") || "none"}`;
    case "derived":
      return (
        d.items
          .map((it) => {
            const lo = it.minPerUnit ?? it.hoursPerUnit;
            const hi = it.maxPerUnit ?? it.hoursPerUnit;
            const per = lo === it.hoursPerUnit && hi === it.hoursPerUnit ? formatHours(it.hoursPerUnit) : `${formatHours(lo)}-${formatHours(hi)}`;
            return `${it.units} ${it.label} x ${per}`;
          })
          .join(" + ") || "0h"
      );
  }
}

function parseDemand(raw: string, at: string, errors: string[]): Demand | null {
  const s = raw.trim();
  const lower = s.toLowerCase();
  let m = lower.match(/^share\s+(\d+(?:\.\d+)?)$/);
  if (m) return { kind: "share", weight: Number(m[1]) };
  m = lower.match(/^leftover\s*(.*)$/);
  if (m) {
    const days = m[1].split(/[,\s]+/).filter(Boolean).map(parseDay);
    if (days.some((d) => d === null)) return void errors.push(`${at}: "leftover" needs weekdays, e.g. leftover Tue, Thu.`), null;
    return { kind: "fill", weekdays: [...new Set(days as number[])].sort() };
  }
  // a rate: "5h/week", "13h/week each week", "14h-16h/week each week", "…, plan 15h"
  m = lower.match(/^(.+?)\s*(?:\/|per\s+)(week|month)(\s+each\s+week)?(?:\s*,\s*plan\s+(\S+))?$/);
  if (m) {
    const r = m[1].match(/^(\S+?)\s*-\s*(\S+)$/);
    const [lo, hi] = r ? [parseHours(r[1]), parseHours(r[2])] : [parseHours(m[1]), parseHours(m[1])];
    if (lo === null || hi === null || lo > hi) return void errors.push(`${at}: can't read "${m[1]}" as hours or a range like 14h-16h.`), null;
    const plan = m[4] !== undefined ? parseHours(m[4]) : Math.round(((lo + hi) / 2) * 4) / 4;
    if (plan === null || plan < lo || plan > hi) return void errors.push(`${at}: a range needs min ≤ plan ≤ max.`), null;
    if (m[3] && m[2] !== "week") return void errors.push(`${at}: "each week" goes with /week.`), null;
    return { kind: "rate", hours: plan, per: m[2] as "week" | "month", ...(m[3] && { each: true }), ...(lo < plan && { min: lo }), ...(hi > plan && { max: hi }) };
  }
  const h = parseHours(s);
  if (h !== null) return { kind: "fixed", hours: h };

  // range estimate: "30m-2h" (planned = the middle) or "30m-2h, plan 1h"
  m = s.match(/^([^,]+?)\s*-\s*([^,]+?)(?:\s*,\s*plan\s+(.+))?$/i);
  const [lo, hi] = m ? [parseHours(m[1]), parseHours(m[2])] : [null, null];
  if (m && lo !== null && hi !== null) {
    const plan = m[3] !== undefined ? parseHours(m[3]) : Math.round(((lo + hi) / 2) * 4) / 4;
    if (plan === null) return void errors.push(`${at}: can't read "${m[3]}" as hours.`), null;
    if (lo > hi || plan < lo || plan > hi) return void errors.push(`${at}: a range needs min ≤ plan ≤ max, e.g. 30m-2h, plan 1h.`), null;
    return { kind: "fixed", hours: plan, min: lo, max: hi };
  }

  // from content: "10 topics x 2h30 + 4 past exams x 3h"
  const items = [];
  for (const part of s.split("+")) {
    const im = part.trim().match(/^(\d+(?:\.\d+)?)\s+(.+?)\s*[x×*]\s*(\S+?)(?:\s*-\s*(\S+))?$/i);
    const lo = im ? parseHours(im[3]) : null;
    const hi = im?.[4] !== undefined ? parseHours(im[4]) : lo;
    if (!im || lo === null || hi === null || hi < lo)
      return void errors.push(`${at}: can't read "${part.trim()}". Use 40h, 5h/week, share 2, leftover Tue, or "10 topics x 2h + 3 exams x 1h-3h".`), null;
    // a range per unit plans the middle (TODO 1b)
    const per = Math.round(((lo + hi) / 2) * 4) / 4;
    items.push({ id: `i${items.length}`, label: im[2], units: Number(im[1]), hoursPerUnit: per, ...(lo < per && { minPerUnit: lo }), ...(hi > per && { maxPerUnit: hi }) });
  }
  return { kind: "derived", items, difficulty: 1, volume: 1 };
}

/**
 * Work is matched to `existing` so ids (and therefore logged hours and locks)
 * survive a text edit: by id, by name under the same parent, by a name that is
 * unique anywhere, then one renamed item (the only difference left) keeps its id.
 * New work gets a fresh id and its parent's colour (or a palette colour).
 */
/**
 * `newId` gets the new item's path (project down to the item), so callers
 * without a base plan can give ids that don't shift when another item is
 * removed (TODO 29). An `id:` line keeps an explicit id.
 */
/**
 * Legacy `study:` line. The study-plan UI is gone, but plan text written with the shorthand must still
 * load: it makes the parts once, and they are written out as ordinary parts afterwards (never as `study:`).
 */
interface StudyKit {
  sections: number;
  /** hours per section */
  write: number;
  review: number;
  problems?: number;
  past?: { count: number; hours: number };
  /** the exam's date; everything is due the day before */
  exam: ISODate;
  today: ISODate;
}

function studyParts(parent: Pick<Work, "id" | "color">, k: StudyKit, newId: () => string): Work[] {
  const last = addDays(k.exam, -1);
  const clamp = (d: ISODate) => (d < k.today ? k.today : d > last ? last : d);
  const pastFrom = clamp(addDays(k.exam, -((k.past?.count ?? 0) + 1)));
  const writeBy = clamp(addDays(k.exam, -Math.max(4, 2 * k.sections, (k.past?.count ?? 0) + 3)));
  const reviewFrom = clamp(addDays(writeBy, 1));
  const part = (name: string, hours: number, extra: Partial<Work>): Work => ({ id: newId(), name, color: parent.color, parent: parent.id, demand: { kind: "fixed", hours }, ...extra });
  const out: Work[] = [];
  for (let i = 1; i <= k.sections; i++) {
    if (k.write > 0) out.push(part(`Flashcards writing: section ${i}`, k.write, { deadline: writeBy, minSession: 0.5 }));
    if ((k.problems ?? 0) > 0) out.push(part(`Problems: section ${i}`, k.problems!, { deadline: writeBy, minSession: 0.75 }));
  }
  for (let i = 1; i <= k.sections; i++)
    if (k.review > 0) out.push(part(`Flashcards review: section ${i}`, k.review, { start: reviewFrom, deadline: last, minSession: 0.25, maxPerDay: 0.75, spread: 2, mixing: 1 }));
  for (let i = 1; i <= (k.past?.count ?? 0); i++) {
    const h = k.past!.hours;
    out.push(part(`Past exam ${i}`, h, { start: pastFrom, deadline: last, minSession: h, sitting: { min: h, max: h } }));
  }
  return out;
}

/**
 * "5 sections, write 2h, review 2h, problems 1h, 3 past exams 1h30, exam 2027-01-14" (any order; sections,
 * one of write / review / problems and the exam are needed). An error message when it can't be read.
 */
function parseStudy(v: string): Omit<StudyKit, "today"> | string {
  const k: Partial<Omit<StudyKit, "today">> = {};
  for (const part of v.split(/\s*[,;]\s*/).filter(Boolean)) {
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^(\d+)\s+sections?$/i))) k.sections = Number(m[1]);
    else if ((m = part.match(/^(write|writing|review|reviews|reviewing|problems)\s+(.+)$/i))) {
      const h = parseHours(m[2]);
      if (h === null) return `can't read "${m[2]}" as hours per section.`;
      const key = m[1].toLowerCase().startsWith("writ") ? "write" : m[1].toLowerCase().startsWith("rev") ? "review" : "problems";
      k[key] = h;
    } else if ((m = part.match(/^(\d+)\s+past\s+exams?\s+(.+)$/i))) {
      const h = parseHours(m[2]);
      if (h === null) return `can't read "${m[2]}" as a past exam's length.`;
      k.past = { count: Number(m[1]), hours: h };
    } else if ((m = part.match(/^exam\s+(\d{4}-\d{2}-\d{2})$/i)) && isDate(m[1])) k.exam = m[1];
    else return `can't read "${part}"; write like "5 sections, write 2h, review 2h, 3 past exams 1h30, exam 2027-01-14".`;
  }
  if (!k.sections || k.sections > 50) return "say how many sections (1 to 50), like \"5 sections\".";
  if (!k.exam) return "say the exam's date, like \"exam 2027-01-14\".";
  return { sections: k.sections, write: k.write ?? 0, review: k.review ?? 0, ...(k.problems && { problems: k.problems }), ...(k.past && { past: k.past }), exam: k.exam };
}

export function parseWorkText(text: string, existing: Work[], palette: string[], newId: (path?: string[]) => string, markers: Marker[] = [], events: CalendarEvent[] = [], plan?: TripPlan): ParseResult<Work[]> {
  const errors: string[] = [];
  type Draft = { name: string; line: number; indent: number; parent?: Draft; fields: Partial<Record<Key, { value: string; line: number }>>; hasParts: boolean };
  const drafts: Draft[] = [];
  const open: Draft[] = []; // the current line's ancestors

  text.split(/\r?\n/).forEach((line, i) => {
    // a comment is a line that starts with "#", or " # " after something: "Quiz #3", "C#" and a link's "#part" are not (and a note is kept whole)
    const raw = (/^\s+(?:notes|link|checklist)\s*:/.test(line) || isQuoted(line) ? line : line.replace(/^\s*#.*|\s#(?=\s|$).*/, "")).replace(/\t/g, "  ");
    if (!raw.trim()) return;
    const at = `Line ${i + 1}`;
    const indent = raw.length - raw.trimStart().length;
    const t = raw.trim();
    while (open.length && open[open.length - 1].indent >= indent) open.pop();
    const owner = open[open.length - 1];

    // an indented `key: value` with a lowercase key is a detail line; anything else is a name
    const m = t.match(/^(big 3|[a-z][a-z ]*?)\s*:\s*(.*)$/);
    if (m && indent > 0) {
      const key = m[1] as Key;
      if (!KEYS.includes(key)) return void errors.push(`${at}: unknown key "${m[1]}"; expected "key: value" with key one of ${KEYS.join(", ")}.`);
      if (!owner) return void errors.push(`${at}: start with a name (not indented) before its details.`);
      if (owner.fields[key]) return void errors.push(`${at}: "${key}" given twice for ${owner.name}.`);
      owner.fields[key] = { value: m[2].trim(), line: i + 1 };
      return;
    }
    if (indent > 0 && !owner) return void errors.push(`${at}: start with a name (not indented) before its details.`);
    const d: Draft = { name: readName(t), line: i + 1, indent, parent: owner, fields: {}, hasParts: false };
    if (owner) owner.hasParts = true;
    drafts.push(d);
    open.push(d);
  });

  // identity
  const byId = new Map(existing.map((w) => [w.id, w]));
  const lower = (s: string) => s.toLowerCase();
  const used = new Set<string>();
  const match = new Map<Draft, Work>();
  const claim = (d: Draft, w: Work | undefined) => {
    if (w && !used.has(w.id) && !match.has(d)) {
      match.set(d, w);
      used.add(w.id);
    }
  };
  const parentName = (w: Work) => (w.parent !== undefined ? lower(byId.get(w.parent)?.name ?? "") : undefined);
  // an explicit id wins: the item with that id, or a new item keeping it
  const explicit = new Map<Draft, string>();
  for (const d of drafts) {
    const v = d.fields.id?.value.trim();
    if (!v) continue;
    if (!/^[\w.:@#/-]+$/.test(v)) errors.push(`Line ${d.fields.id!.line}: an id is letters, digits and - _ . : / only.`);
    else if ([...explicit.values()].includes(v)) errors.push(`Line ${d.fields.id!.line}: the id "${v}" is used twice.`);
    else {
      explicit.set(d, v);
      const w = byId.get(v);
      if (w) claim(d, w);
    }
  }
  for (const d of drafts) if (!match.has(d)) claim(d, existing.find((w) => !used.has(w.id) && lower(w.name) === lower(d.name) && parentName(w) === (d.parent && lower(d.parent.name))));
  // moved to another parent: only a name that is one task's on both sides ("Read" under two courses is two tasks)
  const left = new Map<string, Work[]>();
  for (const w of existing) if (!used.has(w.id)) left.set(lower(w.name), [...(left.get(lower(w.name)) ?? []), w]);
  const mine = new Map<string, number>();
  for (const d of drafts) if (!match.has(d)) mine.set(lower(d.name), (mine.get(lower(d.name)) ?? 0) + 1);
  for (const d of drafts) if (!match.has(d) && !explicit.has(d) && mine.get(lower(d.name)) === 1 && left.get(lower(d.name))?.length === 1) claim(d, left.get(lower(d.name))![0]);
  // renamed in place: only when it is the one difference left. By position alone, another plan's text would take
  // this plan's ids, and their logged time with them (the user, 22 Dec 2026: match by name)
  const ordered = orderTree(existing);
  const fresh = drafts.filter((d) => !match.has(d) && !explicit.has(d));
  if (fresh.length === 1 && drafts.length === existing.length && match.size === drafts.length - 1 && drafts.length > 1) claim(fresh[0], ordered[drafts.indexOf(fresh[0])]);

  const ids = new Map<Draft, string>();
  const pathOf = (d: Draft): string[] => (d.parent ? [...pathOf(d.parent), d.name] : [d.name]);
  for (const d of drafts) ids.set(d, explicit.get(d) ?? match.get(d)?.id ?? newId(pathOf(d)));

  const siblingNames = new Map<Draft | undefined, Set<string>>();
  const out: Work[] = [];
  // what a date can point at: the markers, the events and the items of this text (names and places only)
  const refLines = new Map<string, { start: number; deadline: number }>();
  const refInput = { ...periodsOf(plan), markers, events, work: drafts.map((d) => ({ id: ids.get(d)!, name: d.name, parent: d.parent ? ids.get(d.parent) : undefined })) as unknown as Work[] };
  for (const dr of drafts) {
    const at = (k: Key) => `Line ${dr.fields[k]!.line}`;
    const names = siblingNames.get(dr.parent) ?? new Set<string>();
    siblingNames.set(dr.parent, names);
    // (one with an id of its own is told apart by it)
    if (!explicit.has(dr) && names.has(lower(dr.name))) errors.push(`Line ${dr.line}: two items ${dr.parent ? `in ${dr.parent.name} ` : ""}are called "${dr.name}".`);
    names.add(lower(dr.name));

    let demand: Demand | null;
    let rough: Pick<Work, "noLength" | "workDays"> = {};
    // "no length", "2 work days, now 12h": hours worked out as the plan goes (rough-length.ts)
    const guess = dr.fields.time?.value.trim().match(/^no length(?:\s*,\s*plan\s+(\S+))?$/i);
    const wd = dr.fields.time?.value.trim().match(/^(\d+(?:\.\d+)?)\s*(?:full\s+)?work\s?days?(?:\s*,\s*now\s+(\S+))?$/i);
    if (guess || wd) {
      const given = (guess ?? wd)!.at(-1);
      const h = given === undefined || (wd && !wd[2]) ? (wd ? Number(wd[1]) * 8 : 1) : parseHours(given);
      if (h === null || (wd && !(Number(wd[1]) >= 0.25 && Number(wd[1]) <= 365))) {
        errors.push(`${at("time")}: time is "no length", or work days like "2 work days".`);
        continue;
      }
      demand = { kind: "fixed", hours: h };
      rough = guess ? { noLength: true } : { workDays: Number(wd![1]) };
    } else if (dr.fields.time) demand = parseDemand(dr.fields.time.value, at("time"), errors);
    else if (dr.hasParts || dr.fields.study) demand = { kind: "fixed", hours: 0 };
    else {
      errors.push(`Line ${dr.line}: ${dr.name} needs a "time:" line (e.g. time: 20h) or parts indented under it.`);
      continue;
    }
    if (!demand) continue;

    const num = (k: Key, min = 0, max = Infinity): number | undefined => {
      const f = dr.fields[k];
      if (!f) return undefined;
      const n = Number(f.value);
      if (f.value === "" || !Number.isFinite(n) || n < min || n > max) {
        errors.push(`${at(k)}: ${k} must be a number${max < Infinity ? ` from ${min} to ${max}` : ` ≥ ${min}`}.`);
        return undefined;
      }
      return n;
    };
    const hrs = (k: Key): number | undefined => {
      const f = dr.fields[k];
      if (!f) return undefined;
      const h = parseHours(f.value);
      if (h === null || h > 24) errors.push(`${at(k)}: ${k} must be hours like 45m or 1h30.`);
      return h ?? undefined;
    };
    const date = (k: Key): string | undefined => {
      const f = dr.fields[k];
      if (!f) return undefined;
      if (!isDate(f.value)) errors.push(`${at(k)}: ${k} must be a date like 2026-12-21.`);
      return f.value;
    };

    if (demand.kind === "derived") {
      demand.difficulty = num("difficulty") ?? 1;
      demand.volume = num("volume") ?? 1;
    } else {
      for (const k of ["difficulty", "volume"] as const) if (dr.fields[k]) errors.push(`${at(k)}: ${k} only applies to "time: <n> <label> x <hours>".`);
    }
    const color = dr.fields.color?.value;
    if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) errors.push(`${at("color")}: color must look like #60a5fa.`);

    const prev = match.get(dr);
    const parentWork = dr.parent ? out.find((w) => w.id === ids.get(dr.parent!)) : undefined;
    const w: Work = {
      id: ids.get(dr)!,
      name: dr.name,
      color: color ?? prev?.color ?? parentWork?.color ?? palette[out.filter((x) => x.parent === undefined).length % palette.length],
      demand,
      ...rough,
    };
    if (dr.parent) w.parent = ids.get(dr.parent);
    // `deadline: @Marker title` (or any reference: "the day before Exam") follows another date
    const dayRef = (k: "start" | "deadline"): { date?: ISODate; time?: string; ref?: DateRef } => {
      const f = dr.fields[k];
      if (!f) return {};
      const v = f.value.trim();
      if (k === "deadline" && v.startsWith("@")) {
        const m = markers.find((x) => x.title.trim() === v.slice(1).trim());
        if (!m) errors.push(`${at(k)}: no marker called "${v.slice(1).trim()}".`);
        return m ? { ref: { kind: "marker", id: m.id } } : {};
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        if (!isDate(v)) errors.push(`${at(k)}: ${k} must be a date like 2026-12-21.`);
        return { date: v };
      }
      const r = readDateRef(v, { input: refInput, due: k === "deadline" });
      if (!r.ok) {
        errors.push(`${at(k)}: ${r.error === "Not a day yet." || r.error === "Type a day." ? `${k} must be a date like 2026-12-21, or follow one ("the day before Exam").` : r.error}`);
        return {};
      }
      return r.ref ? { ref: r.ref } : { date: r.date ?? undefined, time: r.time };
    };
    const priority = num("priority", 0);
    const startDay = dayRef("start");
    const deadlineDay = dayRef("deadline");
    refLines.set(w.id, { start: dr.fields.start?.line ?? 0, deadline: dr.fields.deadline?.line ?? 0 });
    // a marker's own date stays the older `deadlineMarker` (one alias, the same stored plan as ever); the rest are references
    const plainMarker = deadlineDay.ref?.kind === "marker" && !deadlineDay.ref.days ? markers.find((m) => m.id === deadlineDay.ref!.id) : undefined;
    if (plainMarker) {
      w.deadlineMarker = plainMarker.id;
      w.deadline = plainMarker.date;
    } else if (deadlineDay.ref) putRef(w, "deadline", deadlineDay.ref);
    if (startDay.ref) putRef(w, "start", startDay.ref);
    const start = startDay.date;
    const deadline = deadlineDay.date;
    if (priority !== undefined) w.priority = priority;
    if (start) w.start = start;
    if (deadline) w.deadline = deadline;
    if (deadline && deadlineDay.time) w.deadlineTime = deadlineDay.time;
    const rm = dr.fields.reminder;
    if (rm) {
      // "yes, then gone": over after its deadline, ticked or not
      const ends = /,\s*then gone$/i.test(rm.value.trim());
      const v = rm.value.trim().toLowerCase().replace(/,\s*then gone$/, "");
      const h = parseHours(v);
      if (v === "yes" || v === "true") w.reminder = {};
      else if (v !== "no" && v !== "false") {
        if (h === null || h * 60 > 240) errors.push(`${at("reminder")}: reminder is yes, no or how long it takes (like 5m).`);
        else w.reminder = h > 0 ? { minutes: Math.round(h * 60) } : {};
      }
      if (ends && w.reminder) w.reminder.ends = true;
    }
    const es = dr.fields.essential;
    if (es) {
      const v = es.value.toLowerCase();
      if (!["yes", "no", "true", "false"].includes(v)) errors.push(`${at("essential")}: essential must be yes or no.`);
      else w.essential = v === "yes" || v === "true";
    }
    const dwo = dr.fields["done when over"];
    if (dwo) {
      const v = dwo.value.toLowerCase();
      if (!["yes", "no", "true", "false"].includes(v)) errors.push(`${at("done when over")}: done when over must be yes or no.`);
      else if (v === "yes" || v === "true") w.doneWhenOver = true;
    }
    for (const k of ["archived", "restored", "kept"] as const) {
      const f = dr.fields[k];
      if (f && !isDate(f.value)) errors.push(`${at(k)}: ${k} takes a date, e.g. 2026-12-10.`);
      else if (f) w[k] = f.value;
    }
    const an = dr.fields.animation;
    if (an) {
      const v = an.value.trim().toLowerCase();
      if (!/^[a-z][a-z-]*$/.test(v)) errors.push(`${at("animation")}: animation takes one word, e.g. car.`);
      else if (v !== "none") w.animation = v;
    }
    const cl = dr.fields.checklist;
    if (cl?.value) {
      const s = readSteps(cl.value, w, prev?.steps, parseHours);
      if (typeof s === "string") errors.push(`${at("checklist")}: ${s}.`);
      else if (s.items.length) w.steps = s;
    }
    const cs = dr.fields["checklist starts"];
    if (cs) {
      const v = cs.value.trim().toLowerCase();
      if (v !== "again" && v !== "where it was") errors.push(`${at("checklist starts")}: checklist starts takes "again" (each time) or "where it was".`);
      else if (w.steps) w.steps.again = v === "again";
    }
    const fe = dr.fields["finish early"];
    if (fe) {
      const m = fe.value.match(/^(\d+)\s*(?:d|days?)?$/i);
      if (!m) errors.push(`${at("finish early")}: finish early must be whole days like 2d.`);
      else w.finishEarly = Number(m[1]);
    }
    const minSession = hrs("min session");
    const maxPerDay = hrs("max per day");
    const mixing = num("mixing", 0, 1);
    if (minSession !== undefined) w.minSession = minSession;
    if (maxPerDay !== undefined) w.maxPerDay = maxPerDay;
    if (mixing !== undefined) w.mixing = mixing;
    // where: home, Madrid (routine names or places; "anywhere" clears it)
    const wr = dr.fields.where;
    if (wr) {
      const list = wr.value.split(",").map((x) => x.trim()).filter(Boolean);
      if (list.length && !list.some((x) => x.toLowerCase() === "anywhere")) w.where = list;
    }
    // spread: every 2 days (at most one day with time in any 2 days running)
    const sp = dr.fields.spread;
    if (sp) {
      const m = sp.value.trim().match(/^(?:every\s+)?(\d+)\s*(?:d|days?)?$/i);
      if (!m || Number(m[1]) < 2 || Number(m[1]) > 30) errors.push(`${at("spread")}: spread is like "every 2 days" (2 to 30).`);
      else w.spread = Number(m[1]);
    }
    const wh = dr.fields.when;
    if (wh) {
      const v = readWhen(wh.value);
      if (v) w.when = v;
      else errors.push(`${at("when")}: when is morning, afternoon, evening or a time range like 18:00-22:00.`);
    }
    const rp = dr.fields.repeat;
    if (rp) {
      const r = parseRepeat(rp.value);
      if (typeof r === "string") errors.push(`${at("repeat")}: ${r}`);
      else if (r.fromDone && !w.reminder) errors.push(`${at("repeat")}: only a reminder can count from when it's done (add "reminder: yes"); a planned task repeats on its dates.`);
      else w.repeat = r;
    }
    const nm = dr.fields.names;
    if (nm) {
      const v = nm.value.trim().toLowerCase();
      if (v === "date" || v === "week" || v === "weekdates" || v === "none") w.generatedNames = v;
      else errors.push(`${at("names")}: names is date, week, weekdates or none.`);
    }
    const pd = dr.fields["pick day"];
    if (pd) {
      const r = parsePickDay(pd.value);
      if (typeof r === "string") errors.push(`${at("pick day")}: ${r}`);
      else w.pickDay = r;
    }
    const stf = dr.fields["set time"];
    if (stf) {
      const r = parseSetTime(stf.value);
      if (typeof r === "string") errors.push(`${at("set time")}: ${r}`);
      else w.setTime = r;
    }
    const pl = dr.fields.at;
    if (pl) {
      // places, and commutes it can be done on ("uni - home" both ways, "uni -> home" one way)
      const ps: string[] = [];
      const routes: { from: string; to: string }[] = [];
      for (const x of parsePlaces(pl.value)) {
        const r = parseRoute(x);
        if (r) routes.push(...r);
        else ps.push(x);
      }
      if (ps.length) w.places = ps;
      if (routes.length) w.commutes = routes;
    }
    const pf = dr.fields.prefer;
    if (pf) {
      const out: { weekday: number; hours: number }[] = [];
      for (const part of pf.value.split(/\s*,\s*/).filter(Boolean)) {
        const pm = part.match(/^(\S+)\s+(\S+)$/);
        const wd = pm ? parseDay(pm[1]) : null;
        const h = pm ? (/^off$/i.test(pm[2]) ? 0 : parseHours(pm[2])) : null;
        if (wd === null || h === null || h > 24) {
          errors.push(`${at("prefer")}: prefer looks like "Mon 3h, Thu 2h, Sun off".`);
          break;
        }
        out.push({ weekday: wd, hours: h });
      }
      if (out.length) w.prefer = out;
    }
    const stat = dr.fields.status;
    if (stat) {
      const v = stat.value.trim().toLowerCase();
      if (!["inbox", "backlog", "next", "dropped"].includes(v)) errors.push(`${at("status")}: status is inbox, backlog, next or dropped (done is a check-off, not a status).`);
      else w.status = v as Work["status"];
    }
    // "big 3:" from older text (the Big 3 is gone): read and dropped
    date("big 3");
    const notes = dr.fields.notes?.value.trim();
    // one line here: notes nobody edited keep their line breaks
    if (notes) w.notes = prev?.notes && notesLine(prev.notes).trim() === notes ? prev.notes : notes;
    if (dr.fields.link?.value.trim()) w.link = dr.fields.link.value.trim();
    const st = dr.fields.sitting;
    if (st) {
      const parts = st.value.split("-").map((x) => parseHours(x));
      const [lo, hi] = parts.length === 1 ? [parts[0], parts[0]] : parts;
      if (parts.length > 2 || lo === null || hi === null || lo === undefined || hi === undefined || lo > hi || hi > 24)
        errors.push(`${at("sitting")}: sitting is a length like 1h30 or a range like 1h-3h.`);
      else w.sitting = { min: lo, max: hi };
    }
    out.push(w);
    // study: a one-time shorthand that makes the parts (legacy, above); they are written out as parts after
    const sd = dr.fields.study;
    if (sd) {
      const kit = parseStudy(sd.value);
      if (typeof kit === "string") errors.push(`${at("study")}: ${kit}`);
      else if (dr.hasParts) errors.push(`${at("study")}: study makes the parts; ${dr.name} has parts already.`);
      else {
        w.deadline ??= addDays(kit.exam, -1);
        out.push(...studyParts(w, { ...kit, today: "0000-01-01" }, () => newId()));
      }
    }
  }

  // dependencies, once every item exists
  if (errors.length === 0) {
    const workOf = new Map(drafts.map((d) => [d, out.find((w) => w.id === ids.get(d))!]));
    const path = (d: Draft): string => (d.parent ? `${path(d.parent)}/${d.name}` : d.name).toLowerCase();
    const afterLine = new Map<string, number>();
    for (const dr of drafts) {
      const w = workOf.get(dr)!;
      const io = dr.fields["in order"];
      if (io) {
        const v = io.value.toLowerCase();
        if (!["yes", "no", "true", "false"].includes(v)) errors.push(`Line ${io.line}: in order must be yes or no.`);
        else if (v === "yes" || v === "true") {
          if (!dr.hasParts) errors.push(`Line ${io.line}: in order only applies to an item with parts.`);
          else w.inOrder = true;
        }
      }
      const ov = dr.fields.overlap;
      if (ov) {
        const v = ov.value.toLowerCase();
        if (!["yes", "no", "true", "false"].includes(v)) errors.push(`Line ${ov.line}: overlap must be yes or no.`);
        else if (v === "yes" || v === "true") {
          if (!dr.hasParts || !w.repeat || !w.inOrder) errors.push(`Line ${ov.line}: overlap only applies to a repeating group with its parts in order.`);
          else w.overlap = true;
        }
      }
      const af = dr.fields.after;
      if (!af) continue;
      afterLine.set(w.id, af.line);
      const refs: string[] = [];
      for (const raw of af.value.split(",").map((x) => x.trim()).filter(Boolean)) {
        const find = (name: string) => {
          const key = name.toLowerCase().replace(/\s*\/\s*/g, "/");
          const byId = name.match(/^task@(\S+)$/)?.[1];
          return drafts.filter((d) => (byId && [...ids.values()].includes(byId) ? ids.get(d) === byId : key.includes("/") ? path(d) === key || path(d).endsWith(`/${key}`) : d.name.toLowerCase() === key));
        };
        // "2h of Reading" is a part of it, unless something is called that
        const whole = find(raw);
        const part = whole.length ? null : splitPart(raw);
        const hits = part ? find(part.name) : whole;
        if (hits.length === 0) errors.push(`Line ${af.line}: nothing is called "${raw}".`);
        else if (hits.length > 1) errors.push(`Line ${af.line}: more than one item is called "${raw}"; write it as Parent/${raw}.`);
        else if (hits[0] === dr) errors.push(`Line ${af.line}: ${dr.name} can’t wait for itself.`);
        else {
          const id = ids.get(hits[0])!;
          refs.push(id);
          const read = part && readPart(part.amount, waitTotal(out, id));
          if (typeof read === "string") errors.push(`Line ${af.line}: ${read}`);
          else if (read) setPart(w, id, { ...read, ...(part!.percent && { percent: part!.percent }), ...(part!.first && { first: true }) });
        }
      }
      if (refs.length) w.after = [...new Set(refs)];
    }
    if (errors.length === 0)
      for (const d of flattenDeps(out).dropped) {
        const [a, b] = [out.find((w) => w.id === d.a)!, out.find((w) => w.id === d.b)!];
        const line = afterLine.get(a.id) ?? afterLine.get(b.id);
        errors.push(
          `${line ? `Line ${line}` : `${a.name}`}: ${d.why === "nested" ? `${a.name} can’t wait for ${b.name}: one is part of the other.` : `${a.name} and ${b.name} wait for each other.`}`,
        );
      }
  }

  // what the references give (a target without a date, or a circle of tasks, is an error where it was typed)
  const resolved = errors.length ? undefined : resolveDateRefs({ ...periodsOf(plan), markers, events, work: out }, todayISO());
  for (const p of resolved?.problems ?? []) errors.push(`Line ${refLines.get(p.id)?.[p.field] ?? 0}: ${p.error}`);
  return errors.length ? { ok: false, errors } : { ok: true, value: (resolved?.input.work ?? out).map(markerTime) };
}

/** A marker's time is read from the marker, not stored with the task (date-ref.ts setDay). */
function markerTime(w: Work): Work {
  if (!w.deadlineMarker || !w.deadlineTime) return w;
  const { deadlineTime: _, ...rest } = w;
  void _;
  return rest;
}
