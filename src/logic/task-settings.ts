import { dueWords, refOf, setDay } from "@/core/date-ref";
import { formatShort, weekdayIndex, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { deadlineTimeOf } from "@/core/markers";
import { onRoute, whereText } from "@/core/places";
import { dueBeforeExam } from "@/core/project-link";
import { countsFromDone, nextDue, setFromDone } from "@/core/reminders";
import { onItsDates } from "@/core/repeat";
import { sureLength } from "@/core/rough-length";
import { routineList } from "@/core/routines";
import { fmtH } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { DEFAULT_REMIND, isTimed, roundTrip, taskPlaces, travelReserve } from "@/core/set-time";
import { inherited } from "@/core/work";
import { followsText } from "./task-facts";

/**
 * One task's settings, as its panel and its details in Tasks show them: what each says now, and the edits, each on the
 * task's own draft `b`. When it happens, where, on which routines' days, its deadline, and what a reminder has instead.
 */

/** A text or a day of the task, taken away when it's emptied. */
export function putOrClear(b: Work, field: "notes" | "link" | "deadline" | "start", value: string) {
  if (value) b[field] = value;
  else delete b[field];
}
export function setDoneWhenOver(b: Work, on: boolean) {
  if (on) b.doneWhenOver = true;
  else delete b.doneWhenOver;
}
/** No deadline of its own, and nothing it follows. */
export const clearDeadline = (b: Work) => setDay(b, "deadline", undefined);

// ───────────────────────── when it happens ─────────────────────────

/** Planned by shed, at a time you set, or at a time you'll pick later (core/set-time.ts). */
export type When = "plan" | "set" | "later";
export const whenOf = (w: Work): When => (!w.setTime ? "plan" : isTimed(w) ? "set" : "later");
/** A day and a time are set: it has no deadline to give. */
export const hasSetDay = (w: Work) => isTimed(w) || !!w.setTime?.date;

export function setWhen(b: Work, when: When, today: ISODate) {
  if (when === "plan") delete b.setTime;
  else if (when === "set") b.setTime = { date: b.setTime?.date ?? b.deadline ?? today, start: b.setTime?.start ?? "17:00" };
  else b.setTime = { ...(b.setTime?.date && { date: b.setTime.date }), ...(b.setTime?.remind !== undefined && { remind: b.setTime.remind }) };
}
export const setTimeDay = (b: Work, date: ISODate) => void (b.setTime = { ...b.setTime, date });
export const setTimeStart = (b: Work, start: string) => void (b.setTime = { ...b.setTime, start });
/** The whole task at a set time: its length is the task's length (minutes since midnight). */
export function setTimeRange(b: Work, r: { start: number; end: number }) {
  b.setTime = { ...b.setTime, start: toClock(r.start) };
  if (b.demand.kind === "fixed") b.demand = { ...b.demand, hours: Math.round(((r.end - r.start) / 60) * 100) / 100 };
}
/** Of a time picked later: whether its day is known already. */
export function knowTheDay(b: Work, known: boolean, today: ISODate) {
  if (known) b.setTime = { ...b.setTime, date: b.deadline ?? today };
  else {
    const { date: _day, ...rest } = b.setTime ?? {};
    void _day;
    b.setTime = rest;
  }
}
/** How many days before you're asked to pick its time. */
export const remindDays = (w: Work) => w.setTime?.remind ?? DEFAULT_REMIND;
export const setRemindDays = (b: Work, days: number) => void (b.setTime = { ...b.setTime, remind: Math.round(days) });

/** A repeating task's: each one's day and time picked by you, asked ahead, instead of planned. */
export function setPickEach(b: Work, pick: boolean) {
  if (pick) b.pickDay = b.pickDay ?? { ahead: DEFAULT_REMIND };
  else delete b.pickDay;
}
export const setPickAhead = (b: Work, days: number) => void (b.pickDay = { ahead: Math.round(days) });

// ───────────────────────── only while a routine is on ─────────────────────────

/** The routines whose days it may be planned on (`where`, its project's unless it has its own), and what that means. */
export function onlyWhile(w: Work, inputs: PlanInput) {
  const own = w.where;
  const from = inherited(inputs.work, w.id, true).where;
  const cur = (own ?? from ?? []).map((x) => x.toLowerCase());
  return {
    routines: routineList(inputs).map((r) => ({ name: r.name, on: cur.includes(r.name.toLowerCase()) })),
    /** what its project says */
    from,
    says: cur.length ? `Only on ${(own ?? from)!.join(" or ")} days${!own && from ? " (from its project)" : ""}.` : "Any day.",
  };
}
/** One routine more or less, starting from what its project says; none left: any day (its project's again). */
export function toggleOnlyWhile(b: Work, routine: string, from: string[] | undefined) {
  const base = b.where ?? from ?? [];
  const same = (x: string) => x.toLowerCase() === routine.toLowerCase();
  const next = base.some(same) ? base.filter((x) => !same(x)) : [...base, routine];
  if (next.length) b.where = next;
  else delete b.where;
}

// ───────────────────────── where it happens ─────────────────────────

/** The plan's places and commutes, which of them it can be done at, and what that means; null in a plan without places. */
export function whereItCanBe(w: Work, inputs: PlanInput) {
  const all = (inputs.places ?? []).map((p) => p.name);
  if (!all.length) return null;
  const mine = taskPlaces(inputs, w);
  const reserve = travelReserve(inputs, w);
  return {
    places: all.map((name) => {
      const back = roundTrip(inputs, name);
      return { name, on: mine.includes(name), trip: back > 0 ? `${fmtH(back / 60)} there and back` : null };
    }),
    commutes: (inputs.commuteWork ?? []).map((c) => ({ from: c.from, to: c.to, on: onRoute(w.commutes, c.from, c.to), time: fmtH(c.minutes / 60) })),
    notes: [
      // a commute adds to where it can be done, it never limits it: say so
      whereText(w.places, w.commutes),
      mine.length > 1 && w.setTime && `Not decided yet: you pick the place with the time.${reserve > 0 ? ` Until then ${fmtH(reserve)} of travel is kept free for it.` : ""}`,
      mine.length > 1 && !w.setTime && "Any of these. Its fixed blocks get commutes to the farthest one.",
      mine.length === 1 && !w.places?.length && "Its project's usual place (where its events are).",
      mine.length === 1 && !w.setTime && "Commutes are added for its set time or fixed blocks.",
    ].filter((x): x is string => !!x),
  };
}
/** One place more or less, starting from its project's usual one; several: not decided yet. */
export function togglePlace(b: Work, place: string, inputs: PlanInput) {
  const cur = taskPlaces(inputs, b);
  const next = cur.includes(place) ? cur.filter((x) => x !== place) : [...cur, place];
  if (next.length) b.places = next;
  else delete b.places;
}
/** Whether it can be done on a commute. */
export function setOnCommute(b: Work, { from, to }: { from: string; to: string }, on: boolean) {
  const cur = b.commutes ?? [];
  const next = on ? [...cur, { from, to }] : cur.filter((r) => !onRoute([r], from, to));
  if (next.length) b.commutes = next;
  else delete b.commutes;
}

// ───────────────────────── its deadline ─────────────────────────

/** What goes with its deadline: the day before its project's exam, to take in one press; what it follows; and the time that gives it. */
export function deadlineNotes(w: Work, inputs: PlanInput, today: ISODate) {
  const exam = w.reminder ? null : dueBeforeExam(inputs, w.id, today);
  const follows = followsText(inputs, w, "deadline");
  const time = follows !== null && w.deadline ? deadlineTimeOf({ ...inputs, now: { date: today } }, w) : undefined;
  return {
    beforeExam: exam && refOf(w, "deadline")?.id !== exam.exam.id ? { label: `Due before ${exam.exam.title} · ${formatShort(exam.exam.date)}`, date: exam.date, ref: exam.ref } : null,
    follows,
    due: time ? dueWords(inputs, w.id, w.deadline!, time) : null,
  };
}
export const dueBefore = (b: Work, exam: NonNullable<ReturnType<typeof deadlineNotes>["beforeExam"]>) => setDay(b, "deadline", exam.date, exam.ref);

// ───────────────────────── a planned task or a reminder ─────────────────────────

/** A reminder (core/reminders.ts) is the same task, seen and ticked in Today, never planned. */
export function setReminder(b: Work, reminder: boolean, today: ISODate) {
  if (reminder) {
    sureLength(b);
    b.reminder = b.reminder ?? {};
    // it takes no planned time (only its own minutes, set below)
    b.demand = { kind: "fixed", hours: 0 };
    // a due date becomes the reminder's day (not a repeat's "until")
    if (b.deadline) {
      const [day, ref] = [b.start ? undefined : b.deadline, b.start ? undefined : refOf(b, "deadline")];
      if (day) setDay(b, "start", day, ref);
      setDay(b, "deadline", undefined);
    }
    // what only planning uses goes; the rest (repeat, dates, waits for) stays
    delete b.setTime;
    delete b.pickDay;
    delete b.today;
    // a reminder is never planned, so it never waits in the inbox
    if (b.status === "inbox" || b.status === "backlog") delete b.status;
    if (b.repeat && !b.start) b.start = today;
  } else {
    // kept for some days: that was the reminder's last day, no deadline
    if (b.reminder?.ends) setDay(b, "deadline", undefined);
    delete b.reminder;
    // a planned task repeats on its dates
    if (b.repeat) b.repeat = onItsDates(b.repeat);
    if (b.demand.kind === "fixed" && b.demand.hours === 0) b.demand = { ...b.demand, hours: 1 };
  }
}

/** How often a reminder comes. */
export type HowOften = "once" | "days" | "weekdays";

/** A reminder's settings, in words. */
export function reminderSettings(w: Work, inputs: PlanInput, today: ISODate, ticks: Set<string>) {
  const r = w.repeat;
  const how: HowOften = !r ? "once" : r.weekdays?.length ? "weekdays" : "days";
  const next = nextDue(w, today, inputs.horizon.start, ticks);
  const fromDone = countsFromDone(w);
  return {
    how,
    /** the next one counts from when it's done, not on its dates */
    fromDone,
    next: how !== "once" && next ? (next < today ? `due since ${formatShort(next)}` : `next ${next === today ? "today" : formatShort(next)}`) : null,
    shows:
      how === "once"
        ? "Shows in Today from its day until you tick it."
        : fromDone
          ? `Shows in Today from its day until you tick it, however late; the next one comes ${r!.every === 1 ? "the day" : `${r!.every} days`} after that.`
          : "Shows in Today on each of its days, and stays until you tick it or the next one is due.",
  };
}
export function setHowOften(b: Work, how: HowOften, today: ISODate) {
  if (how === "once") delete b.repeat;
  else if (how === "days") b.repeat = { every: b.repeat && !b.repeat.weekdays ? b.repeat.every : 7 };
  else b.repeat = { every: 7, window: 0, weekdays: b.repeat?.weekdays ?? [weekdayIndex(b.start ?? today)] };
  if (how !== "once" && !b.start) b.start = today;
}
/** A number of days between two of them it can have. */
export const canBeEvery = (days: number) => days >= 1 && days <= 365;
export const setEvery = (b: Work, days: number) => void (b.repeat = { ...b.repeat!, every: days });
export const setOnWeekdays = (b: Work, weekdays: number[]) => void (b.repeat = { ...b.repeat!, weekdays });
/** The next one counts from when it's done, or stays on its dates. */
export const countFromDone = (b: Work, on: boolean) => setFromDone(b, on);
/** Minutes it can take off its day (0: none). */
export const canTake = (minutes: number) => minutes >= 0 && minutes <= 240;
export const setMinutes = (b: Work, minutes: number) => void (b.reminder = minutes ? { minutes } : {});
