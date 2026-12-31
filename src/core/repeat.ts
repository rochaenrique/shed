import { addDays, daysBetweenInclusive, weekdayIndex, type ISODate } from "./dates";
import { genName } from "./gen-name";
import { addToCell, aggregateName, type Lazy } from "./lazy";
import { hasOwnTime } from "./work";
import type { Demand, Lock, PlanInput, Work } from "./schema";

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

const FROM_DONE = "from when it's done";
/** "…, from when it's done", "from done", "desde que lo hago": the next one counts from when this one was ticked (reminders). */
export const FROM_DONE_WORDS = String.raw`(?:(?:counted\s+)?(?:from|since|after)\s+(?:(?:when|the day)\s+)?(?:(?:it['’]?s|it\s+is|it\s+was|i)\s+)?(?:done|ticked|did\s+it)|(?:contando\s+)?desde\s+que\s+(?:(?:lo|la)\s+(?:hago|haga|hice)|se\s+(?:hace|haga|hizo)|est[eé]\s+hech[oa]))`;
const FROM_DONE_END = new RegExp(String.raw`(?:\s*,\s*|\s+)${FROM_DONE_WORDS}$`, "i");

/** The repeat on its own dates: what a planned task can have. */
export function onItsDates(r: Repeat): Repeat {
  const { fromDone: _, ...rest } = r;
  void _;
  return rest;
}

/** "every 10 days", "every 2 weeks, on the day", "every day, within 2 days", "every 10 days, from when it's done". */
export function repeatText(r: Repeat): string {
  if (r.fromDone) return r.weekdays?.length ? repeatText(onItsDates(r)) : `${repeatText(onItsDates(r))}, ${FROM_DONE}`;
  if (r.weekdays?.length) {
    const days = weekdaysText(r.weekdays);
    const weeks = Math.max(1, Math.round(r.every / 7));
    const base = weeks === 1 ? days : `${days}, every ${weeks} weeks`;
    return r.window ? `${base}, within ${r.window} day${r.window === 1 ? "" : "s"}` : base;
  }
  const every = r.every === 1 ? "every day" : r.every % 7 === 0 ? (r.every === 7 ? "every week" : `every ${r.every / 7} weeks`) : `every ${r.every} days`;
  if (r.window === undefined) return every;
  return `${every}, ${r.window === 0 ? "on the day" : `within ${r.window} day${r.window === 1 ? "" : "s"}`}`;
}

/** Reads "every 10 days", "every 2w", "every week, on the day", "cada 10 días, en 3 días", "every 10 days, from when it's done". */
export function parseRepeat(raw: string): Repeat | string {
  const t = raw.trim().toLowerCase();
  const fromDone = t.match(FROM_DONE_END);
  if (fromDone) {
    const r = parseRepeat(t.slice(0, fromDone.index));
    if (typeof r === "string") return r;
    return r.weekdays ? `Weekdays stay on their days: "${FROM_DONE}" goes with "every 10 days".` : { ...r, fromDone: true };
  }
  const wd = parseWeekdays(t);
  if (wd) return { every: 7, window: 0, weekdays: wd };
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
  const last = w.deadline && w.deadline < horizon.end ? w.deadline : horizon.end;
  // an occurrence whose window still reaches into the plan counts
  return occurrences(w.repeat, w.start ?? horizon.start, last).filter((d) => addDays(d, windowOf(w.repeat!)) >= horizon.start);
}

/** The days a repeat happens on from `first` (its start) to `last`. */
export function occurrences(r: Repeat, first: ISODate, last: ISODate): ISODate[] {
  const out: ISODate[] = [];
  if (r.weekdays?.length) {
    const weeks = Math.max(1, Math.round(r.every / 7));
    const monday = addDays(first, -weekdayIndex(first));
    // while loops: Turbopack leaves an imported call unrewritten in the update of a `for (let a, b; …)` loop
    let d = first;
    let i = 0;
    while (d <= last && i++ < 10000) {
      const week = Math.floor((daysBetweenInclusive(monday, d) - 1) / 7);
      if (week % weeks === 0 && r.weekdays.includes(weekdayIndex(d))) out.push(d);
      d = addDays(d, 1);
    }
    return out;
  }
  let d = first;
  let i = 0;
  while (d <= last && i++ < 10000) {
    out.push(d);
    d = addDays(d, r.every);
  }
  return out;
}

const windowOf = (r: Repeat) => r.window ?? (r.weekdays?.length ? 0 : r.every - 1);

const DAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_NAMES_ES = ["lun", "mar", "mi", "jue", "vie", "sab", "dom"];

function weekdaysText(ds: number[]): string {
  const s = [...ds].sort().join(",");
  if (s === "0,1,2,3,4,5,6") return "daily";
  if (s === "0,1,2,3,4") return "weekdays";
  return `every ${[...ds].sort().map((d) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]).join(", ")}`;
}

/** "every mon, wed", "mon wed fri", "weekdays", "daily": the weekdays, or null. */
function parseWeekdays(t: string): number[] | null {
  if (/^(daily|every\s+day\s+of\s+the\s+week)$/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  if (/^(weekdays|every\s+weekday|mon-fri)$/.test(t)) return [0, 1, 2, 3, 4];
  const body = t.normalize("NFD").replace(/\p{M}/gu, "").replace(/^(?:every|cada|on)\s+/, "");
  const parts = body.split(/[\s,]+|\band\b|\by\b/).filter(Boolean);
  if (!parts.length) return null;
  const out: number[] = [];
  for (const p of parts) {
    let i = DAY_NAMES.findIndex((n) => p.startsWith(n));
    if (i < 0) i = DAY_NAMES_ES.findIndex((n) => p.startsWith(n));
    if (i < 0) return null;
    if (!out.includes(i)) out.push(i);
  }
  return out.sort();
}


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

/**
 * The occurrences of every repeating task, as tasks (or groups) inside their template. With `lazy`
 * (lazy.ts), those from `lazy.from` on without state of their own are summed per far cell instead.
 */
export function repeatedWork(input: Pick<PlanInput, "work" | "horizon" | "generatedNames">, lazy?: Lazy): Work[] {
  const out: Work[] = [];
  for (const w of input.work) {
    // a reminder repeats in Today (reminders.ts), never as planned tasks
    if (!w.repeat || w.reminder) continue;
    const parts = inside(input.work, w.id);
    if (!parts.length && w.demand.kind !== "fixed") continue;
    const end = w.deadline && w.deadline < input.horizon.end ? w.deadline : input.horizon.end;
    const unit = lazy && occurrenceUnit(input.work, w, parts);
    for (const date of repeatDates(w, input.horizon)) {
      const due = addDays(date, windowOf(w.repeat));
      const copy = (id: string) => `${id}@${date}`;
      const inGroup = new Set(parts.map((x) => x.id));
      const [start, deadline] = [date < input.horizon.start ? input.horizon.start : date, due > end ? end : due];
      // far out and nothing of its own (logged, pinned, done, skipped): summed per cell (lazy.ts)
      if (lazy && unit && start >= lazy.from && !lazy.keep.has(copy(w.id)) && !parts.some((x) => lazy.keep.has(copy(x.id)))) {
        if (unit.length) addToCell(lazy, { series: w.id, id: copy(w.id), base: { parent: w.id, color: w.color }, name: (n, cell) => aggregateName(w.name, n, cell), start, deadline, unit });
        continue;
      }
      out.push({
        id: copy(w.id),
        parent: w.id,
        name: genName(w.name, date, w.generatedNames ?? input.generatedNames),
        color: w.color,
        start,
        deadline,
        demand: { ...w.demand },
        ...(w.inOrder && { inOrder: true }),
      });
      // the parts, with their order and links kept inside this occurrence; dates come from it
      for (const x of parts) {
        const { start: _s, deadline: _d, deadlineTime: _dt, deadlineMarker: _m, today: _t, repeat: _r, pickDay: _p, generatedNames: _g, setTime: _st, ...rest } = x;
        void _g;
        void _st;
        void _s;
        void _d;
        void _dt;
        void _m;
        void _t;
        void _r;
        void _p;
        out.push({
          ...structuredClone(rest),
          id: copy(x.id),
          parent: copy(x.parent!),
          name: inside(input.work, x.id).length ? x.name : genName(x.name, date, w.generatedNames ?? input.generatedNames),
          ...(x.after?.length && { after: x.after.map((a) => (inGroup.has(a) ? copy(a) : a)) }),
          ...(x.afterPart && { afterPart: Object.fromEntries(Object.entries(x.afterPart).map(([a, part]) => [inGroup.has(a) ? copy(a) : a, part])) }),
        });
      }
    }
  }
  return out;
}

/**
 * What one occurrence of `w` plans, for summing far occurrences (lazy.ts): the fixed demands of its
 * tasks that get time (the group itself when it has time of its own, and its parts that aren't groups
 * or have their own), minus parts that aren't `next`. null when it can't be summed: a part that isn't
 * fixed time, or that waits on work outside the occurrence.
 */
function occurrenceUnit(work: Work[], w: Work, parts: Work[]): Extract<Demand, { kind: "fixed" }>[] | null {
  const inGroup = new Set(parts.map((x) => x.id));
  const byId = new Map([w, ...parts].map((x) => [x.id, x]));
  const status = (x: Work): string => {
    for (let at: Work | undefined = x; at; at = at.parent && at.id !== w.id ? byId.get(at.parent) : undefined) if (at.status) return at.status;
    return "next";
  };
  const groups = new Set(parts.map((x) => x.parent));
  const out: Extract<Demand, { kind: "fixed" }>[] = [];
  for (const x of [w, ...parts]) {
    if (x.after?.some((a) => !inGroup.has(a))) return null;
    if (x !== w && x.reminder) return null;
    const planned = x === w ? !parts.length || hasOwnTime(w) : !groups.has(x.id) || hasOwnTime(x);
    if (!planned || (x !== w && status(x) !== "next")) continue;
    if (x.demand.kind !== "fixed") return null;
    out.push(x.demand);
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

// ───────────────────────── pick the day ─────────────────────────

/** "3 days ahead", "on the day", for the work text. */
export const pickDayText = (p: NonNullable<Work["pickDay"]>) => (p.ahead === 0 ? "on the day" : `${p.ahead} day${p.ahead === 1 ? "" : "s"} ahead`);

export function parsePickDay(raw: string): NonNullable<Work["pickDay"]> | string {
  const t = raw.trim().toLowerCase();
  if (/^(yes|on|true)$/.test(t)) return { ahead: 3 };
  if (/^(on the day|that day|0)$/.test(t)) return { ahead: 0 };
  const m = t.match(/^(\d+)\s*(?:d|days?)?(?:\s+ahead|\s+before)?$/);
  if (m && Number(m[1]) <= 60) return { ahead: Number(m[1]) };
  return `"${raw.trim()}" should be like "3 days ahead" or "yes".`;
}

export interface PickPrompt {
  /** the occurrence's copy to pin (e.g. "session@2026-12-14") */
  workId: string;
  /** the task's own name ("Session") and its group's ("Mentoring"), if any */
  name: string;
  group?: string;
  /** the days it can happen on */
  from: ISODate;
  to: ISODate;
  hours: number;
}

/**
 * Occurrences waiting for their day to be picked: of a task (or part) with
 * `pickDay`, from `ahead` days before their first day until their last one,
 * while not pinned at a time yet.
 */
export function pickDayPrompts(input: Pick<PlanInput, "work" | "horizon" | "locks" | "dismissed">, today: ISODate): PickPrompt[] {
  const asks = new Map(input.work.filter((w) => w.pickDay).map((w) => [w.id, w]));
  if (!asks.size) return [];
  const copies = repeatedWork(input);
  const byId = new Map(copies.map((c) => [c.id, c]));
  const out: PickPrompt[] = [];
  for (const c of copies) {
    const at = c.id.lastIndexOf("@");
    const src = asks.get(c.id.slice(0, at));
    if (!src) continue;
    // a part's dates are its group copy's
    let g: Work | undefined = c;
    while (g && !g.deadline) g = g.parent ? byId.get(g.parent) : undefined;
    if (!g?.start || !g.deadline) continue;
    const ahead = src.pickDay!.ahead;
    if (today < addDays(g.start, -ahead) || today > g.deadline) continue;
    if (input.locks.some((l) => l.workId === c.id && l.start)) continue;
    if (input.dismissed?.includes(c.id) || (c.parent && input.dismissed?.includes(c.parent))) continue;
    const top = c.parent && c.parent !== src.id ? byId.get(c.parent) : undefined;
    out.push({
      workId: c.id,
      name: src.name,
      ...(top && { group: top.name }),
      from: g.start,
      to: g.deadline,
      hours: c.demand.kind === "fixed" ? c.demand.hours : 0,
    });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

/** Pins an occurrence at a day and time (replacing an earlier pick). */
export function pinOccurrence(d: Pick<PlanInput, "locks">, workId: string, date: ISODate, start: string, hours: number): void {
  d.locks = d.locks.filter((l) => l.workId !== workId);
  const lock: Lock = { workId, date, hours, start };
  d.locks.push(lock);
}

/**
 * Until its day is picked, an occurrence that asks for one is held at the end
 * of its window (its last two days, never today while later days remain), so
 * it doesn't turn up as today's work; the time stays reserved in that week.
 * Picking pins it where you say.
 */
export function deferUnpicked<T extends Pick<PlanInput, "work" | "locks">>(input: T, today: ISODate | undefined): T {
  const asks = new Set(input.work.filter((w) => w.pickDay && !w.id.includes("@")).map((w) => w.id));
  if (!asks.size) return input;
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const work = input.work.map((w) => {
    const at = w.id.lastIndexOf("@");
    if (at < 0 || !asks.has(w.id.slice(0, at))) return w;
    if (input.locks.some((l) => l.workId === w.id && l.start)) return w;
    // its dates are its own, or its group copy's
    let g: Work | undefined = w;
    while (g && !g.deadline) g = g.parent ? byId.get(g.parent) : undefined;
    if (!g?.deadline) return w;
    const first = g.start ?? g.deadline;
    let start = addDays(g.deadline, -1) > first ? addDays(g.deadline, -1) : first;
    if (today && start <= today && today < g.deadline) start = addDays(today, 1);
    return start > (w.start ?? first) ? { ...w, start } : w;
  });
  return { ...input, work };
}
