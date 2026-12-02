import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "./dates";
import type { PlanInput, Work } from "./schema";

/**
 * Repeating tasks (TODO: "do this at night every 10 days"): a task with
 * `repeat: { every: 10 }` is a template. Each occurrence (from its start, or
 * the plan's, every N days until its deadline or the plan's end) becomes its
 * own task inside it, with the template's length and session rules (they are
 * inherited), from that day until the next one (or within `window` days).
 * A template with parts repeats the whole group: each occurrence copies the
 * parts (with "in order" and links between them), e.g. a mentoring week of
 * prep → session → plan the next one. The template and its parts get no
 * time of their own.
 */
export type Repeat = NonNullable<Work["repeat"]>;

/** "every 10 days", "every 2 weeks, on the day", "every day, within 2 days". */
export function repeatText(r: Repeat): string {
  const every = r.every === 1 ? "every day" : r.every % 7 === 0 ? (r.every === 7 ? "every week" : `every ${r.every / 7} weeks`) : `every ${r.every} days`;
  if (r.window === undefined) return every;
  return `${every}, ${r.window === 0 ? "on the day" : `within ${r.window} day${r.window === 1 ? "" : "s"}`}`;
}

/** Reads "every 10 days", "every 2w", "every week, on the day", "cada 10 días, en 3 días". */
export function parseRepeat(raw: string): Repeat | string {
  const t = raw.trim().toLowerCase();
  const m = t.match(/^(?:every|cada)\s+(?:(\d+)\s*)?(days?|d|weeks?|w|semanas?|d[ií]as?)(?:\s*,\s*(.+))?$/);
  if (!m) return `"${raw.trim()}" should look like "every 10 days" or "every 2 weeks, on the day".`;
  const n = Number(m[1] ?? 1);
  const every = /^(w|weeks?|semanas?)$/.test(m[2]) ? n * 7 : n;
  if (!Number.isInteger(every) || every < 1 || every > 365) return "Repeat every 1 to 365 days.";
  const r: Repeat = { every };
  if (m[3]) {
    const w = m[3].trim();
    if (/^(on the day|that day|ese d[ií]a|el d[ií]a)$/.test(w)) r.window = 0;
    else {
      const wm = w.match(/^(?:within|en)\s+(\d+)\s*(?:days?|d|d[ií]as?)$/);
      if (!wm) return `"${m[3].trim()}" should be "on the day" or "within 3 days".`;
      r.window = Number(wm[1]);
    }
  }
  return r;
}

/** The dates a repeating task happens on inside the plan. */
export function repeatDates(w: Pick<Work, "repeat" | "start" | "deadline">, horizon: PlanInput["horizon"]): ISODate[] {
  if (!w.repeat) return [];
  const first = w.start ?? horizon.start;
  const last = w.deadline && w.deadline < horizon.end ? w.deadline : horizon.end;
  const out: ISODate[] = [];
  for (let d = first, i = 0; d <= last && i < 400; d = addDays(d, w.repeat.every), i++) {
    // an occurrence whose window still reaches into the plan counts
    if (addDays(d, windowOf(w.repeat)) >= horizon.start) out.push(d);
  }
  return out;
}

const windowOf = (r: Repeat) => r.window ?? r.every - 1;

const dayLabel = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;

/** Ids of the work inside `id` (not itself), parents before their parts. */
function inside(work: Work[], id: string): Work[] {
  const out: Work[] = [];
  const walk = (p: string) => {
    for (const w of work)
      if (w.parent === p) {
        out.push(w);
        walk(w.id);
      }
  };
  walk(id);
  return out;
}

/** The occurrences of every repeating task, as tasks (or groups) inside their template. */
export function repeatedWork(input: Pick<PlanInput, "work" | "horizon">): Work[] {
  const out: Work[] = [];
  for (const w of input.work) {
    if (!w.repeat) continue;
    const parts = inside(input.work, w.id);
    if (!parts.length && w.demand.kind !== "fixed") continue;
    const end = w.deadline && w.deadline < input.horizon.end ? w.deadline : input.horizon.end;
    for (const date of repeatDates(w, input.horizon)) {
      const due = addDays(date, windowOf(w.repeat));
      const copy = (id: string) => `${id}@${date}`;
      const inGroup = new Set(parts.map((x) => x.id));
      out.push({
        id: copy(w.id),
        parent: w.id,
        name: `${w.name} ${dayLabel(date)}`,
        color: w.color,
        start: date < input.horizon.start ? input.horizon.start : date,
        deadline: due > end ? end : due,
        demand: { ...w.demand },
        ...(w.inOrder && { inOrder: true }),
      });
      // the parts, with their order and links kept inside this occurrence; dates come from it
      for (const x of parts) {
        const { start: _s, deadline: _d, deadlineMarker: _m, today: _t, repeat: _r, ...rest } = x;
        void _s;
        void _d;
        void _m;
        void _t;
        void _r;
        out.push({
          ...structuredClone(rest),
          id: copy(x.id),
          parent: copy(x.parent!),
          name: inside(input.work, x.id).length ? x.name : `${x.name} ${dayLabel(date)}`,
          ...(x.after?.length && { after: x.after.map((a) => (inGroup.has(a) ? copy(a) : a)) }),
        });
      }
    }
  }
  return out;
}

/** Work that is a repeating template or a part of one: kept for its settings, planned only through its copies. */
export function templateIds(work: Work[]): Set<string> {
  const out = new Set<string>();
  for (const w of work) if (w.repeat) for (const x of [w, ...inside(work, w.id)]) out.add(x.id);
  return out;
}

/** The plan's work with every template (and its parts) at no time of its own. */
export function asTemplates(work: Work[]): Work[] {
  const t = templateIds(work);
  if (!t.size) return work;
  return work.map((w) => (t.has(w.id) ? { ...w, demand: { kind: "fixed" as const, hours: 0 }, after: undefined, today: undefined } : w));
}

/** The time one occurrence takes: the template's own time plus its parts' (fixed only). */
export function occurrenceHours(work: Work[], id: string): number {
  return [work.find((w) => w.id === id)!, ...inside(work, id)].reduce((s, w) => s + (w?.demand.kind === "fixed" ? w.demand.hours : 0), 0);
}
