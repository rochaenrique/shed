import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "./dates";
import type { PlanInput, Work } from "./schema";

/**
 * Repeating tasks (TODO: "do this at night every 10 days"): a task with
 * `repeat: { every: 10 }` is a template. Each occurrence (from its start, or
 * the plan's, every N days until its deadline or the plan's end) becomes its
 * own task inside it, with the template's length and session rules (they are
 * inherited), from that day until the next one (or within `window` days).
 * The template itself gets no time of its own.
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

/** The occurrences of every repeating task, as tasks inside their template. */
export function repeatedWork(input: Pick<PlanInput, "work" | "horizon">): Work[] {
  const out: Work[] = [];
  for (const w of input.work) {
    if (!w.repeat || w.demand.kind !== "fixed") continue;
    const end = w.deadline && w.deadline < input.horizon.end ? w.deadline : input.horizon.end;
    for (const date of repeatDates(w, input.horizon)) {
      const due = addDays(date, windowOf(w.repeat));
      out.push({
        id: `${w.id}@${date}`,
        parent: w.id,
        name: `${w.name} ${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)}`,
        color: w.color,
        start: date < input.horizon.start ? input.horizon.start : date,
        deadline: due > end ? end : due,
        demand: { ...w.demand },
      });
    }
  }
  return out;
}

/** The template keeps its settings for its occurrences but has no time of its own. */
export function asTemplate(w: Work): Work {
  if (!w.repeat || w.demand.kind !== "fixed") return w;
  return { ...w, demand: { kind: "fixed", hours: 0 } };
}
