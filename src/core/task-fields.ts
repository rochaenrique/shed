import { readFieldRef, refText, setDay } from "./date-ref";
import { withTime } from "./due-time";
import { formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "./dates";
import type { DateRef, PlanInput, Work } from "./schema";
import { formatHours, readWhen } from "./text-format";
import { readLength } from "./time-math";
import { compileCapacity } from "./compile";
import { daysWords, setNoLength, setWorkDays, sureLength, workDaysHours } from "./rough-length";
import { readPart, setPart, waitTotal, type Part } from "./part-wait";
import { hasChildren } from "./work";

/**
 * A task's common fields read from typed text, for the commands on the selected tasks ("Length of the task…") and
 * for the palette's actions on one ("2h", "due fri", "priority 2"). Text in, a change out; nothing here writes the plan.
 */
export type TaskField = "deadline" | "start" | "length" | "priority" | "when" | "minSession" | "maxPerDay" | "waitPart";
export interface FieldInfo {
  field: TaskField;
  /** as said in rows and dialogs */
  label: string;
  /** the words that name it when typed: "due fri", "max 2h" */
  words: RegExp;
  hint: string;
  example: string;
}
export const TASK_FIELDS: readonly FieldInfo[] = [
  { field: "deadline", label: "Deadline", words: /^(?:deadline|due|by)\b\s*/i, hint: "A day (fri, Dec 14, in 2 weeks), with a time if it has one (fri 18:00), or what it follows (the day before Exam).", example: "fri" },
  { field: "start", label: "Start", words: /^(?:starts?|from)\b\s*/i, hint: "The first day it can be worked on: a day (mon, Dec 14) or what it follows (Exam + 1 day).", example: "mon" },
  { field: "length", label: "Length", words: /^(?:length|how long|takes|time)\b\s*/i, hint: "How much time it needs, like 2h, 45m or 30m * 5; “2 work days”, or “no length” when you can't say.", example: "2h" },
  { field: "priority", label: "Priority", words: /^(?:(?:priority|prio)\b|p(?=\s*[x×]?\s*\.?\d))\s*[x×]?\s*/i, hint: "0.2 to 3; 1 is normal. Lower is cut first, higher gets spare time first.", example: "2" },
  { field: "when", label: "Time of day", words: /^(?:when|time of day)\b\s*/i, hint: "morning, afternoon, evening, or a range like 18:00-22:00.", example: "morning" },
  { field: "minSession", label: "Min session", words: /^(?:min(?:imum)?(?: session)?|at least)\b\s*/i, hint: "The shortest session for it, like 30m.", example: "30m" },
  { field: "maxPerDay", label: "Max per day", words: /^(?:max(?:imum)?(?: per day)?|at most)\b\s*/i, hint: "Never more than this on one day, like 2h.", example: "2h" },
  { field: "waitPart", label: "Waits for only", words: /^waits?(?: for)?(?: only)?\b\s*/i, hint: "How much of what it waits for has to be planned before it can start: 50%, half or 2h. A percentage becomes hours right away and stays at them. “all” waits for all of it.", example: "50%" },
];
export const fieldInfo = (f: TaskField) => TASK_FIELDS.find((x) => x.field === f)!;

/** `said`: the value in words ("Fri Jan 15", "2h"), or null when it takes the field away. */
export type FieldRead = { ok: true; said: string | null; apply: (w: Work) => void; /** what a day follows */ ref?: DateRef } | { ok: false; error: string };
type Ctx = { input: PlanInput; today: ISODate };

const CLEAR = /^(?:none|no|clear|any(?: time)?|default|remove|-)$/i;
/** "2 work days", "2 full work days", "1.5 workdays" */
export const WORK_DAYS = /^(\d+(?:[.,]\d+)?)\s*(?:full\s+)?work\s?days?$/i;
export const NO_LENGTH = /^(?:no length|unknown|no idea|\?)$/i;
const MIN = 0.25;

/** Why a task can't have this field changed here, or null when it can. */
export function fieldProblem(field: TaskField, w: Work, work: Work[]): string | null {
  if (w.reminder) return `“${w.name}” is a reminder: it isn't planned.`;
  if (field === "waitPart") return w.after?.length ? null : `“${w.name}” waits for nothing.`;
  if (field !== "length") return null;
  if (hasChildren(work, w.id)) return `“${w.name}” gets its time from its parts.`;
  if (w.demand.kind === "derived" || w.demand.kind === "share" || w.demand.kind === "fill") return `“${w.name}” has no single length: change its time in More settings.`;
  return null;
}

/** Reads a value for a field of a task (its id: a date can't follow the task's own). */
export function readField(field: TaskField, raw: string, ctx: Ctx, workId?: string): FieldRead {
  const text = raw.trim();
  const { label, hint } = fieldInfo(field);
  if (!text) return { ok: false, error: hint };
  const rough = field === "length" && (NO_LENGTH.test(text) || WORK_DAYS.test(text));
  if (rough && ctx.input.work.some((w) => w.id === workId && w.repeat)) return { ok: false, error: "What repeats needs its hours for each time, like 2h." };
  if (rough && NO_LENGTH.test(text)) return { ok: true, said: "no length", apply: setNoLength };
  const days = rough ? text.match(WORK_DAYS) : null;
  if (days) {
    const n = Number(days[1].replace(",", "."));
    if (!(n >= 0.25 && n <= 365)) return { ok: false, error: `${label}: a quarter of a day to 365 days.` };
    const all = compileCapacity(ctx.input);
    return { ok: true, said: daysWords(n), apply: (w) => setWorkDays(w, n, workDaysHours(n, w, all) ?? n * 8) };
  }
  if (field === "waitPart") {
    const { work } = ctx.input;
    const all = CLEAR.test(text) ? "all" : text;
    const parts = (work.find((w) => w.id === workId)?.after ?? []).map((id) => readPart(all, waitTotal(work, id)));
    const bad = parts.find((p) => typeof p === "string");
    if (typeof bad === "string") return { ok: false, error: bad };
    const [one] = parts as (Part | null)[];
    return {
      ok: true,
      said: one ? `${formatHours(one.hours)}${one.percent ? ` (${one.percent}%)` : ""}` : null,
      apply: (w) => {
        for (const id of w.after ?? []) {
          const p = readPart(all, waitTotal(work, id));
          if (typeof p !== "string") setPart(w, id, p && { ...p, ...(w.afterPart?.[id]?.first && { first: true }) });
        }
      },
    };
  }
  if (CLEAR.test(text)) {
    if (field === "length") return { ok: false, error: "A task needs a length. “no length” when you can't say." };
    return { ok: true, said: null, apply: (w) => (field === "deadline" || field === "start" ? setDay(w, field, undefined) : void delete w[field]) };
  }
  if (field === "deadline" || field === "start") {
    const r = readFieldRef(text, { ...ctx, due: field === "deadline" }, workId ? { id: workId, field } : undefined);
    if (!r.ok) return r;
    if (!r.date) return { ok: false, error: hint };
    const { date, ref, time } = r;
    return { ok: true, said: withTime(ref ? formatShort(date) : date === ctx.today ? "today" : `${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)}`, time) + (ref ? `, following ${refText(ref, ctx.input)}` : ""), apply: (w) => setDay(w, field, date, ref, time), ref };
  }
  if (field === "priority") {
    const n = Number(text.replace(",", ".").replace(/^[x×]/, ""));
    if (!Number.isFinite(n) || n < 0.2 || n > 3) return { ok: false, error: `${label}: 0.2 to 3 (1 is normal).` };
    const v = Math.round(n * 10) / 10;
    return { ok: true, said: `×${v}`, apply: (w) => void (w.priority = v) };
  }
  if (field === "when") {
    const v = readWhen(text);
    return v ? { ok: true, said: v, apply: (w) => void (w.when = v) } : { ok: false, error: `${label}: ${hint}` };
  }
  const r = readLength(text, "h", ["m", "h"]);
  if (!r.ok) return r;
  const h = r.minutes / 60;
  if (h < MIN) return { ok: false, error: `${label}: at least 15m.` };
  if (field === "length")
    return {
      ok: true,
      said: formatHours(h),
      // one with so much a week or a month keeps that, with this much
      apply: (w) => {
        sureLength(w);
        w.demand = w.demand.kind === "fixed" || w.demand.kind === "rate" ? { ...w.demand, hours: h } : { kind: "fixed", hours: h };
      },
    };
  if (h > 24) return { ok: false, error: `${label}: at most 24h.` };
  // a whole day is no limit
  if (field === "maxPerDay") return { ok: true, said: h >= 24 ? null : formatHours(h), apply: (w) => void (h >= 24 ? delete w.maxPerDay : (w.maxPerDay = h)) };
  return { ok: true, said: formatHours(h), apply: (w) => void (w.minSession = h) };
}

/** A field's value as it could be typed ("" when the task has none of its own). */
export function fieldText(field: TaskField, w: Work): string {
  if (field === "deadline") return w.deadline ? withTime(w.deadline, w.deadlineTime) : "";
  if (field === "start") return w.start ?? "";
  if (field === "length" && (w.noLength || w.workDays)) return w.noLength ? "no length" : daysWords(w.workDays!);
  if (field === "length") return w.demand.kind === "fixed" || w.demand.kind === "rate" ? formatHours(w.demand.hours) : "";
  if (field === "when") return w.when ?? "";
  if (field === "priority") return w.priority === undefined ? "" : String(w.priority);
  if (field === "waitPart") {
    // several, not the same: none to show
    const all = new Set((w.after ?? []).map((id) => w.afterPart?.[id]).map((p) => (p ? (p.percent ? `${p.percent}%` : formatHours(p.hours)) : "all")));
    return all.size === 1 ? [...all][0] : "";
  }
  return w[field] === undefined ? "" : formatHours(w[field]);
}

/**
 * The field a typed line is about: named ("due fri", "priority 2", "max 2h"), or plain from its shape ("2h" is a
 * length, "morning" or "18-22" a time of day). A bare day isn't here: it could be the deadline or the start.
 */
export function typedField(text: string): { field: TaskField; value: string } | null {
  const t = text.trim();
  // "time of day evening" before "time 2h"
  for (const f of [...TASK_FIELDS].sort((a) => (a.field === "when" ? -1 : 0))) {
    const m = t.match(f.words);
    if (m) return { field: f.field, value: t.slice(m[0].length) };
  }
  if (readWhen(t)) return { field: "when", value: t };
  if (NO_LENGTH.test(t) || WORK_DAYS.test(t)) return { field: "length", value: t };
  // a length has its unit, or is h:mm: a bare "2" says nothing
  if (/\d\s*(?:h|m|min|mins|hours?|hrs?|minutes?)(?:\b|\d)/i.test(t) && readLength(t, "h", ["m", "h"]).ok) return { field: "length", value: t };
  return null;
}
