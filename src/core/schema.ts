import { z } from "zod";
import { migrate } from "./migrate";

/**
 * Plan input schema (see DESIGN.md §3). This is the *only* thing the scheduler
 * reads, and the only thing version history stores. Bump SCHEMA_VERSION and
 * add a migration in `migrate.ts` whenever the shape changes.
 */
export const SCHEMA_VERSION = 3;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
/** Time of day, "HH:MM" (24h). "24:00" is the end of the day. */
export const clockTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/, "expected HH:MM");
const hours = z.number().min(0).max(24);
/** A day planned at clock times, or by hours and an order (day-kind.ts). */
const dayKind = z.enum(["list", "timeline"]);

export const HorizonSchema = z.object({
  start: isoDate,
  end: isoDate,
  /**
   * The end moves with the date: today + 2 years (horizon.ts). `end` then keeps the last fixed end as stored;
   * what reads the plan reads it resolved (resolveHorizon).
   */
  rolling: z.literal(true).optional(),
});

/** Concrete, dated change to capacity. `set` replaces, `add` offsets (may be negative), `mul` scales. */
export const ExceptionSchema = z.object({
  id: z.string(),
  from: isoDate,
  to: isoDate,
  /** `windows`: the day's free time is exactly these clock windows (TODO 30); `value` is unused */
  op: z.enum(["set", "add", "mul", "windows"]),
  value: z.number(),
  label: z.string().default(""),
  /** "HH:MM-HH:MM" each, for op `windows` */
  windows: z.array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d-(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/)).optional(),
  /** IANA time zone the day is lived in ("America/Sao_Paulo"); times that day are read and shown in it */
  tz: z.string().optional(),
});

/**
 * A fixed timed block that takes time off capacity (TODO 4, 4b, 5): a class,
 * a meeting, a flight. One-off (`date`) or repeating (`weekdays` between
 * `from` and `to`, default the whole plan). Buffers (minutes) block time
 * before and after it, drawn lighter. The solver never sees events, only the
 * hours they leave.
 */
export const EventSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** free text: class, meeting, travel, exam, …; holidays cancel by category */
  category: z.string().default(""),
  start: clockTime,
  end: clockTime,
  date: isoDate.optional(),
  /**
   * A one-off event across days (a night flight): it ends this many days after its date, at `end` (that day's
   * local clock). Laid out as one part per day (events.ts `spanDays`); nothing else can have it.
   */
  endDay: z.number().int().min(1).max(14).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  /**
   * The project this event belongs to (a top-level group, by name; TODO 27).
   * What it generates goes into that project unless a generator names others.
   */
  project: z.string().optional(),
  /**
   * The project this event is linked to, by id (core/project-link.ts): for grouping, colour and navigation (an
   * exam listed with its project's tasks). Unlike `project` it is not a series and generates nothing; the
   * solver never sees it.
   */
  projectId: z.string().optional(),
  /** where it happens: one of the plan's places (its project's usual place when unset) */
  place: z.string().optional(),
  /**
   * What kind of occurrence this is by default ("theory", "lab"); rules pick
   * occurrences by kind (TODO A). Series in the same project can change it.
   */
  kind: z.string().optional(),
  /** Drawn as a small flag at its start in the Routine calendar, so a short or tight event stays readable (display only). */
  marker: z.boolean().optional(),
  /**
   * Every N days instead of on weekdays (gym every two days), counted from `anchor`; without one, from the
   * start of the range its routine follows that day (a routine's event), else from `from` or the plan's start.
   */
  everyDays: z.number().int().min(1).max(365).optional(),
  anchor: isoDate.optional(),
  /**
   * One thing in a cycle of N days (cycle.ts): the cycle's name and which of its days this is (0 = the first).
   * With `everyDays` = the cycle's length and `anchor` = the cycle's start + `day`; only editing reads it.
   */
  cycle: z.object({ name: z.string().min(1), day: z.number().int().min(0).max(364) }).optional(),
  /**
   * The routine it belongs to (routines.ts): it happens only on days that follow that routine. Unset: plan-wide
   * (every day, unless a routine on that day pauses it).
   */
  routine: z.string().optional(),
  /** minutes blocked before / after (commute, prep) */
  before: z.number().int().min(0).max(720).optional(),
  after: z.number().int().min(0).max(720).optional(),
  /**
   * A flexible event (a routine: lunch, dinner, the gym): its time is the
   * preferred one, and each day it moves up to `earlier` / `later` minutes to
   * the closest free time around fixed events and their buffers. A one-off
   * time change fixes it for that day. Not work.
   */
  flex: z.object({ earlier: z.number().int().min(0).max(720), later: z.number().int().min(0).max(720) }).optional(),
  /**
   * What a repeating event could give when time is tight (event-give.ts): nothing, down to `min` minutes, or down to
   * `min` times a week. `rank`: which gives first (1). Only for Review's numbers: the plan never uses it. Unset: not decided.
   */
  give: z.object({ how: z.enum(["never", "shorter", "skip"]), min: z.number().int().min(0).max(24 * 60).optional(), rank: z.number().int().min(1).optional() }).optional(),
  /**
   * Happens right after other events: after each one that day whose title
   * contains `match` or whose category is it ("a shower after every bike
   * ride"), `gap` minutes later. On a day without one it keeps its own time
   * (and flex), unless `only`: then its start–end is just its length and it
   * happens only after them. Its days (weekdays, dates) still limit it.
   */
  follows: z.object({ match: z.string().min(1), gap: z.number().int().min(0).max(240).optional(), only: z.boolean().optional() }).optional(),
  /**
   * At its own time, it would rather come right after the day's last event
   * matching this (title contains / category is: "class"), if that is within
   * how far it may move. A routine's hint ("shower after school").
   */
  prefersAfter: z.string().min(1).optional(),
  /** What it takes from a List day's hours wherever it is in the day: its own length, or this many minutes. Unset: what of it is in the day's work hours. */
  takes: z.union([z.literal("all"), z.number().int().min(1).max(24 * 60)]).optional(),
  /** it takes nothing from a List day (a field of its own: an older build couldn't read another word in `takes`) */
  takesNothing: z.literal(true).optional(),
  /**
   * Work each occurrence generates (TODO 8, 12): prep the day before, a review
   * within 2 days after. Days are relative to the occurrence (negative = before).
   * Cancelled or replaced occurrences generate nothing.
   */
  generates: z
    .array(
      z.object({
        /** stable name for the ids of its tasks (`event@date#id`): rows can be removed or reordered without moving logged time. Unset: its position */
        id: z.string().optional(),
        /** which edge of the event the days count from; "start" with the same day means before it starts (TODO: event-generated tasks) */
        edge: z.enum(["start", "end"]).optional(),
        name: z.string(),
        hours: z.number().min(0),
        min: z.number().min(0).optional(),
        max: z.number().min(0).optional(),
        from: z.number().int().min(-60).max(60),
        to: z.number().int().min(-60).max(60),
        when: z.enum(["morning", "afternoon", "evening"]).optional(),
        /** one task per project (top-level group by name) instead of one under the event */
        projects: z.array(z.string()).optional(),
        /**
         * Ends at the next occurrence instead of `to` days (TODO B): the next one of
         * this kind in the same project (any kind when unset), the day before
         * ("until next theory") or that day (`on`: "due next lab").
         */
        until: z.object({ kind: z.string().optional(), on: z.boolean().optional() }).optional(),
        /** the occurrence's topic goes into the name (TODO E) */
        topic: z.boolean().optional(),
      }),
    )
    .optional(),
});

/** A change to one occurrence of a repeating event (TODO 4b): cancel it, move it, or replace it. */
export const EventChangeSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  /** the occurrence's own date (where it usually falls): the change is kept under it even when `day` moves it */
  date: isoDate,
  cancel: z.boolean().optional(),
  /**
   * Moved to another day ("the big ride on Sunday this week"): it happens on this date instead of `date`, at its
   * time (or `start`–`end`), and what it generates follows it. Unset: on `date`.
   */
  day: isoDate.optional(),
  start: clockTime.optional(),
  end: clockTime.optional(),
  /** of an event across days, this change's own: it ends this many days after it starts (0: the same day, a test in its slot) */
  endDay: z.number().int().min(0).max(14).optional(),
  /** replace: the slot stays taken under another title / category (an exam in a class slot) */
  title: z.string().optional(),
  category: z.string().optional(),
  /**
   * From this time on it still happens but doesn't take your time: you can
   * work during it (a class you only half need). The rest of it gets planned.
   */
  free: clockTime.optional(),
  /**
   * How much of that time you can really work (a class or lunch rarely gives the whole hour): a share
   * (0.5: half of it) or a length in minutes. The planner counts only that much; the work may land
   * anywhere during it. Unset: all of it.
   */
  freeShare: z.number().min(0.05).max(1).optional(),
  freeMinutes: z.number().int().min(5).max(24 * 60).optional(),
  /** where it is, that day only; unset: where it always is */
  place: z.string().optional(),
  /** what it takes from a List day, that day only (`CalendarEvent.takes`) */
  takes: z.union([z.enum(["all", "none"]), z.number().int().min(1).max(24 * 60)]).optional(),
  /** `free` is on a later day of an event across days: this many days after it starts */
  freeDay: z.number().int().min(1).max(14).optional(),
  /**
   * The trips around it, that day only (events.ts `trip`, places.ts `commutesFor`): when you set off for it, if
   * earlier than just in time; until when you stay at its place after it; and home in between, when there's
   * more away from home later that day. What can't be (leaving before it ends) changes nothing.
   */
  setOff: clockTime.optional(),
  leave: clockTime.optional(),
  homeAfter: z.literal(true).optional(),
});

/** A typical week: work window hours per weekday (Monday first), an optional grid, work hours. As in `capacity`. */
export const WeekSchema = z.object({
  weekday: z.array(hours).length(7),
  weekGrid: z.array(z.string().regex(/^[01]{48}$/)).length(7).optional(),
  workCap: z.array(hours.nullable()).length(7).optional(),
});

/**
 * A routine (routines.ts): a typical week with its own events, place and time zone, followed over date ranges
 * (`PlanInput.ranges`). The plan's own typical week (`capacity`) is the "Default" routine, followed on days no
 * range covers. Projects, tasks and the log stay plan-wide.
 */
export const RoutineSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** unset: the Default routine's week */
  week: WeekSchema.optional(),
  /** where you are (shown with the day); unset: the range around it, if any */
  place: z.string().optional(),
  /** IANA zone its days are lived in, as a dated change's `tz`; unset: the range around it, if any */
  tz: z.string().optional(),
  /** plan-wide events it cancels on its days, by category or event id (bike while in Brazil), as a holiday does */
  pauses: z.array(z.string()).optional(),
  /** its days are List days, or Timeline days (day-kind.ts); unset: as the range around it, else the plan's usual */
  dayKind: dayKind.optional(),
});

/** Dates that follow a routine. A range inside another wins on its days; partial overlaps need a choice (`overlaps`). */
export const RoutineRangeSchema = z.object({
  id: z.string(),
  routine: z.string(),
  from: isoDate,
  to: isoDate,
  label: z.string().optional(),
  /** a trip's travel days: free time on the first day only from this time, on the last day only until this one */
  arrive: clockTime.optional(),
  leave: clockTime.optional(),
  /** a trip: no packing task wanted (the suggestion was turned down) */
  noPacking: z.boolean().optional(),
});

/** The user's choice for two ranges that partly overlap: on the shared days, follow the first, the second, or neither (empty). */
export const RoutineOverlapSchema = z.object({
  /** range ids; `a` starts first */
  a: z.string(),
  b: z.string(),
  pick: z.enum(["first", "second", "neither"]),
});

/** A date range that cancels events of the given categories (TODO 4b): no classes over Christmas. */
export const HolidaySchema = z.object({
  id: z.string(),
  from: isoDate,
  to: isoDate,
  categories: z.array(z.string()),
  label: z.string().default(""),
});

/**
 * Something dated to remember (TODO R4.1): a deadline, a holiday, an exam day.
 * No duration, never scheduled. A task's deadline may follow it (`deadlineMarker`).
 */
export const MarkerSchema = z.object({
  id: z.string(),
  date: isoDate,
  time: clockTime.optional(),
  title: z.string(),
  kind: z.enum(["deadline", "holiday", "exam", "other"]).default("other"),
  /** the project it is linked to (id; core/project-link.ts): grouping and navigation only */
  projectId: z.string().optional(),
});

/**
 * A date written relative to another dated thing (core/date-ref.ts, DESIGN §3.8): a marker's date, an event's
 * (an occurrence's), or a task's deadline or start, plus or minus whole days. Stored by id, so it follows the
 * target when it moves or is renamed; the text form ("the day before Exam") is written from it.
 */
export const DateRefSchema = z.object({
  kind: z.enum(["marker", "event", "task"]),
  id: z.string(),
  /** a task's deadline (default) or start */
  edge: z.enum(["start", "end"]).optional(),
  /** an event: that occurrence (its own date); unset: the one-off's date, or the next occurrence from today */
  on: isoDate.optional(),
  /** whole days from the target's date, negative = before; unset: 0 */
  days: z.number().int().min(-3650).max(3650).optional(),
});

/**
 * A date written from a stretch of days (trips.ts): a routine's dates (a trip), a holiday or a labelled change, by id,
 * from its first day (default) or its last. Kept beside `DateRefSchema`, not as one more of its kinds: a build from
 * before it would refuse the whole plan over an unknown kind; this way it keeps the date and goes on.
 */
export const PeriodRefSchema = z.object({
  kind: z.literal("period"),
  id: z.string(),
  edge: z.enum(["start", "end"]).optional(),
  days: z.number().int().min(-3650).max(3650).optional(),
});

/** Nudges before a marker or a task's deadline (TODO R4.1): "14d, 2d, same day". Shown in Today until ticked. */
export const ReminderSchema = z.object({
  id: z.string(),
  /** a marker id or a work id */
  on: z.string(),
  /** days before, 0 = the day itself */
  offsets: z.array(z.number().int().min(0).max(365)),
  /** the project it is linked to (id); unset: its target's (core/project-link.ts) */
  projectId: z.string().optional(),
});

/** A tiny daily habit (TODO 21, R4.1): ticked off, never planned; its minutes come off each day. */
export const ChecklistItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  minutes: z.number().int().min(0).max(240),
  weekdays: z.array(z.number().int().min(0).max(6)),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

/** What one rule generates, the same shape as an event's `generates` items. */
const GeneratorSchema = z.object({
  id: z.string().optional(),
  edge: z.enum(["start", "end"]).optional(),
  name: z.string(),
  hours: z.number().min(0),
  min: z.number().min(0).optional(),
  max: z.number().min(0).optional(),
  from: z.number().int().min(-60).max(60),
  to: z.number().int().min(-60).max(60),
  when: z.enum(["morning", "afternoon", "evening"]).optional(),
  projects: z.array(z.string()).optional(),
  until: z.object({ kind: z.string().optional(), on: z.boolean().optional() }).optional(),
  topic: z.boolean().optional(),
});

/**
 * A project's repeating events as one series (TODO A, C, E): which kind each
 * occurrence is, and rules that generate work for occurrences of a kind.
 * Generic: classes (theory / lab), meetings, rides, tutoring sessions.
 */
export const SeriesSchema = z.object({
  id: z.string(),
  /** the project (top-level group, by name) whose events this covers */
  project: z.string(),
  /** kind by position in the week: ["theory", "lab"] = 1st of the week theory, 2nd lab */
  byPosition: z.array(z.string()).optional(),
  /** kind from a date on (optionally only on a weekday): "from 2026-12-10: Fri theory" */
  changes: z.array(z.object({ from: isoDate, to: isoDate.optional(), weekday: z.number().int().min(0).max(6).optional(), kind: z.string() })).optional(),
  /** the term's sessions in order (TODO E): kind and topic, one per occurrence, skipping cancelled ones */
  sequence: z.array(z.object({ kind: z.string().optional(), topic: z.string().optional() })).optional(),
  /** where this project's events usually are (a place), when an event doesn't say */
  place: z.string().optional(),
  /** how this project's generated tasks show their occurrence, overriding the plan's `generatedNames` */
  generatedNames: z.enum(["none", "date", "week", "weekdates"]).optional(),
  /** what each occurrence of a kind (or any, without `kind`) generates */
  rules: z.array(z.object({ kind: z.string().optional(), generates: GeneratorSchema })).default([]),
});

/** Approximate capacity knowledge, applied as expected value (DESIGN §3.2). */
export const StatRuleSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string(),
    kind: z.literal("occurrences"),
    /** e.g. 3 family dinners */
    count: z.number().min(0),
    /** hours lost per occurrence (positive number = hours removed) */
    hoursEach: z.number().min(0),
    from: isoDate,
    to: isoDate,
    label: z.string().default(""),
  }),
  z.object({
    id: z.string(),
    kind: z.literal("fraction"),
    /** fraction of days that are full days, 0..1 */
    fullFraction: z.number().min(0).max(1),
    /** capacity on a non-full day */
    reducedHours: hours,
    from: isoDate,
    to: isoDate,
    label: z.string().default(""),
  }),
]);

export const CapacitySchema = z.object({
  /** Hours per weekday, Monday first. */
  weekday: z.array(hours).length(7),
  /**
   * Work hours: at most this much work per weekday (null = no limit), inside
   * what the work window (`weekday` / `weekGrid`) leaves after events and
   * commutes. Separates *when* work may happen from *how much*. Known changes
   * still have the final say on a date.
   */
  workCap: z.array(hours.nullable()).length(7).optional(),
  /**
   * Optional typical-week grid (see week-grid.ts): 7 strings of 48 half-hour
   * cells. When present, `weekday` is derived from it and kept in sync.
   * Additive and optional, so existing v1 plans stay valid.
   */
  weekGrid: z.array(z.string().regex(/^[01]{48}$/)).length(7).optional(),
  exceptions: z.array(ExceptionSchema).default([]),
  stats: z.array(StatRuleSchema).default([]),
});

export const DemandItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  units: z.number().min(0),
  hoursPerUnit: z.number().min(0),
  /** range per unit (TODO 1b): `10 topics x 1h-2h`; hoursPerUnit is the planned value */
  minPerUnit: z.number().min(0).optional(),
  maxPerUnit: z.number().min(0).optional(),
});

/** How much a bucket needs. `share` and `fill` are elastic (supply-driven). */
export const DemandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("fixed"),
    /** the planned amount */
    hours: z.number().min(0),
    /**
     * Range estimate (TODO 1b): the plan may shrink it down to `min` when time
     * is tight (only below `min` is it short). `max` only stops locked or logged
     * hours up to it from counting as overshoot. Clamped around `hours` in compile.
     */
    min: z.number().min(0).optional(),
    max: z.number().min(0).optional(),
  }),
  z.object({
    kind: z.literal("derived"),
    items: z.array(DemandItemSchema),
    /** multiplier, 1 = normal */
    difficulty: z.number().min(0).default(1),
    /** multiplier, 1 = normal; credits are a stand-in for volume */
    volume: z.number().min(0).default(1),
  }),
  z.object({
    kind: z.literal("rate"),
    hours: z.number().min(0),
    per: z.enum(["week", "month"]),
    /**
     * Weekly totals (TODO 11, 18): each calendar week is its own target (partial
     * weeks prorated) instead of one total over the window. Weeks only.
     */
    each: z.boolean().optional(),
    /** range per period, as in range estimates: below min is short, above planned is spare time */
    min: z.number().min(0).optional(),
    max: z.number().min(0).optional(),
  }),
  z.object({ kind: z.literal("share"), weight: z.number().min(0) }),
  z.object({
    kind: z.literal("fill"),
    /** weekday indices (Mon = 0) whose leftover goes to this bucket */
    weekdays: z.array(z.number().int().min(0).max(6)),
  }),
]);

/**
 * One item of a task's checklist (core/steps.ts). With `max` it is a bar (slide 30 of 40), else something to tick.
 * `counted`: the maximum is what the task's length counts ("40 slides × 3m"); `max` is the last it had.
 */
export const StepSchema = z.object({
  id: z.string(),
  name: z.string(),
  max: z.number().positive().optional(),
  counted: z.literal(true).optional(),
  /** how long it takes, when you say; all of its bar */
  hours: z.number().positive().optional(),
});
export const StepsSchema = z.object({
  items: z.array(StepSchema),
  /** on a repeating task: each occurrence starts it again, or it carries on. Unset: a list does, one bar alone doesn't */
  again: z.boolean().optional(),
  /** when it was made: check-ins before it don't count as "not marked" */
  since: isoDate.optional(),
});
export type Step = z.infer<typeof StepSchema>;
export type Steps = z.infer<typeof StepsSchema>;

const workFields = {
  id: z.string(),
  name: z.string(),
  color: z.string(),
  /**
   * On this date, not before this time (minutes since midnight): a task made
   * "after" a class can't go before the class ends that day. Set on generated
   * tasks only.
   */
  notBefore: z.object({ date: isoDate, minute: z.number().int().min(0).max(1440) }).optional(),
  /** Allocation window. Omitted start = horizon start; omitted deadline = horizon end. */
  start: isoDate.optional(),
  deadline: isoDate.optional(),
  /**
   * The time on the deadline day it must be done by (due-time.ts): that day it only uses free time before it.
   * Typed, or read from what the deadline follows (an event's start). Unset: the whole day. Not used without `deadline`.
   */
  deadlineTime: clockTime.optional(),
  /** Plan to be done this many days before the deadline; the deadline itself stays as shown. Unset = inherited, else 0. */
  finishEarly: z.number().int().min(0).optional(),
  /** Must-do: cut only after every non-essential item, whatever the priorities. Unset = inherited, else false. */
  essential: z.boolean().optional(),
  demand: DemandSchema,
  /** Hours. Falls back to modifiers.minSession. */
  minSession: z.number().min(0).optional(),
  maxPerDay: hours.optional(),
  /**
   * Spaced sittings (TODO "Before more days" D2): at most one day with time for it in any `spread`
   * days in a row ("every 2 days" = never two days running), for flashcard reviews. The length of a
   * sitting is `maxPerDay` / `sitting`. Inherited.
   */
  spread: z.number().int().min(2).max(30).optional(),
  /** 0 = big blocks, 1 = interleaved. Falls back to modifiers.mixing. */
  mixing: z.number().min(0).max(1).optional(),
  /**
   * Time of day it should happen (TODO P1): "morning" | "afternoon" | "evening"
   * or "HH:MM-HH:MM". A preference for the day layout only. Unset = inherited.
   */
  when: z.string().regex(/^(?:morning|afternoon|evening|(?:[01]\d|2[0-3]):[0-5]\d-(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00))$/).optional(),
  /**
   * How long one sitting is (TODO 14), hours: a day's time for it is never
   * split below `min`, and only split above `max`. Unset = inherited.
   */
  sitting: z.object({ min: z.number().min(0).max(24), max: z.number().min(0).max(24) }).optional(),
  /**
   * Repeats every N days (core/repeat.ts): this task becomes a template and
   * each occurrence its own task inside it, from that day until the next one,
   * or within `window` days (0 = on the day). With `weekdays` it happens on
   * those days of the week (0 = Monday), every `every / 7` weeks (on the day
   * unless `window` says otherwise). Not inherited.
   */
  repeat: z
    .object({
      every: z.number().int().min(1).max(365),
      window: z.number().int().min(0).max(365).optional(),
      weekdays: z.array(z.number().int().min(0).max(6)).min(1).optional(),
      /**
       * A reminder every N days: the next one counts from the day it was ticked, late or early, instead of
       * staying on its dates (reminders.ts). Only read on a reminder without weekdays; unset: on its dates.
       */
      fromDone: z.boolean().optional(),
    })
    .optional(),
  /**
   * On a repeating task or a part of a repeating group (core/repeat.ts): each
   * time, ask `ahead` days before to pick the day and time it happens (the
   * mentoring session); picking pins that occurrence. Not inherited.
   */
  pickDay: z.object({ ahead: z.number().int().min(0).max(60) }).optional(),
  /**
   * A task that happens at a time you set (a meeting that is work), instead of
   * the planner choosing (core/set-time.ts). The rare case: most tasks have no
   * `setTime`. With `date` and `start` it is held there for its whole length;
   * without `start` you pick the time later (on `date`, or within its window),
   * and you're asked `remind` days before. Fixed-length tasks only. Not inherited.
   */
  setTime: z.object({ date: isoDate.optional(), start: clockTime.optional(), remind: z.number().int().min(0).max(60).optional() }).optional(),
  /**
   * Where it happens (`at:` in text): one of the plan's places. Several = not
   * decided yet (picked with the time); until then the longest round trip
   * from home is reserved. Not inherited.
   */
  places: z.array(z.string().min(1)).optional(),
  /**
   * Which days it may be planned on, by where you are (`where:` in text): routine names or places
   * ("home", "Madrid", "Default"). A day matches when its routine's name or place is one of them; days
   * with no routine place are at home. Unset = anywhere. Inherited.
   */
  where: z.array(z.string().min(1)).optional(),
  /**
   * Commutes it can be done on, one direction each (`at: uni - home` in text, both ways): the work
   * time the plan gives those commutes (`commuteWork`) goes only to tasks that list them. It can
   * still be done anywhere else, as before. Not inherited.
   */
  commutes: z.array(z.object({ from: z.string().min(1), to: z.string().min(1) })).optional(),
  /** on a repeating task: how its copies show their occurrence, overriding the plan's `generatedNames` */
  generatedNames: z.enum(["none", "date", "week", "weekdates"]).optional(),
  /**
   * Task status (TODO R4.1; what each means everywhere: core/task-state.ts). Only `next` (the default) is planned: `inbox` is
   * not triaged yet, `backlog` is someday, `dropped` is kept for the record.
   * Done is not a status: it is a mark in the log. Unset = inherited, else next.
   */
  status: z.enum(["inbox", "backlog", "next", "dropped"]).optional(),
  /**
   * Preferred hours per weekday (TODO 11): the ideal pace follows these instead
   * of spreading evenly; 0 = rather not that day. Soft: the weekly total wins.
   */
  prefer: z.array(z.object({ weekday: z.number().int().min(0).max(6), hours: z.number().min(0).max(24) })).optional(),
  /** Free notes and a link, shown in the details and on Today. */
  notes: z.string().optional(),
  link: z.string().optional(),
  /** Nobody knows how long: `demand` (1h) is a guess to plan with, and it gets more until it's ticked (core/rough-length.ts). Not inherited. */
  noLength: z.literal(true).optional(),
  /** "2 full work days": the hours of that many of your days; `demand` keeps what it last gave (core/rough-length.ts). Not inherited. */
  workDays: z.number().min(0.25).max(365).optional(),
};

/**
 * A piece of work (DESIGN §3.6): an exam, a project, a task, a habit. Work can
 * contain other work through `parent`. A parent's time is the sum of its parts
 * plus its own `demand` ("own time", usually 0h). Window, priority and session
 * rules left unset are inherited from the nearest ancestor that sets them.
 * Sibling order is the order in the `work` array.
 */
export const WorkSchema = z.object({
  ...workFields,
  /**
   * A reminder (core/reminders.ts): something to see and tick off in Today,
   * never planned (its length, sessions and time are ignored). `minutes` come
   * off each day it's due, like the old daily checklist. Repeats, start,
   * deadline, waits for and done work as for any task.
   */
  reminder: z
    .object({
      minutes: z.number().int().min(0).max(240).optional(),
      /** "keep it for 5 days": gone after its deadline, ticked or not */
      ends: z.literal(true).optional(),
    })
    .optional(),
  /** id of the containing work; omitted = top level */
  parent: z.string().optional(),
  /**
   * Ids of work that must be finished before this can start (DESIGN §3.6).
   * On a group it applies to every part; pointing at a group waits for all of
   * its parts. Same-day is allowed: the day layout puts the prerequisite first.
   */
  after: z.array(z.string()).optional(),
  /**
   * Of these in `after`, only this much has to be planned before it can start (DESIGN §3.6): hours of the task, or of
   * everything in the group together. More than there is = all of it. `percent` is what was typed; the hours count.
   * `first`: once they are in, this goes before the rest of it.
   */
  afterPart: z.record(z.string(), z.object({ hours: z.number().positive(), percent: z.number().positive().max(100).optional(), first: z.boolean().optional() })).optional(),
  /** What you tick off or move along yourself (core/steps.ts). Nothing to the planner, and how far it is is in the log. Not inherited. */
  steps: StepsSchema.optional(),
  /** Parts are done one after another, in the listed order. */
  inOrder: z.boolean().optional(),
  /**
   * A repeating group with its parts in order: each occurrence starts without
   * waiting for the one before to be done. Unset = it waits, so a missed week
   * holds up every later one.
   */
  overlap: z.boolean().optional(),
  /** Who gets surplus / who gets cut. Kept separate from demand (DESIGN §3.3). Unset = inherited, else 1. */
  priority: z.number().min(0).optional(),
  /**
   * The deadline follows this marker's date (TODO R4.1); overrides `deadline`. Older plans: it reads as
   * `deadlineRef: { kind: "marker", id }` (date-ref.ts `refOf`) and is never written by new edits.
   */
  deadlineMarker: z.string().optional(),
  /** The deadline / the start follows another dated thing (DateRefSchema); `deadline` / `start` keep the last date it gave. */
  deadlineRef: DateRefSchema.optional(),
  startRef: DateRefSchema.optional(),
  /** The same for a stretch of days (a trip): instead of `deadlineRef` / `startRef`, never beside it (date-ref.ts `putRef`). */
  deadlinePeriod: PeriodRefSchema.optional(),
  startPeriod: PeriodRefSchema.optional(),
  /** Once a day's "Big 3" (removed 13 Dec 2026): read so older plans still load, and not used. */
  today: isoDate.optional(),
  /**
   * Done once its time is over (a meeting: there's nothing to finish after
   * it). See core/done-when-over.ts. Not inherited; a repeat's copies have it.
   */
  doneWhenOver: z.boolean().optional(),
  /** Top level only (archive.ts): put away by hand on this day, before its days were up. */
  archived: isoDate.optional(),
  /** Top level only: brought back from the archive on this day; its days count from here. */
  restored: isoDate.optional(),
  /** Looked at and kept on this day (stale.ts): its days untouched count from here. Only Review reads it. */
  kept: isoDate.optional(),
  /**
   * The picture its progress is shown with: "car" (logic/progress-animation.ts). Any word, so a plan with one from a
   * newer app still opens. On the project alone: not inherited, and nothing in the plan depends on it.
   */
  animation: z.string().optional(),
});

/**
 * What the engine schedules: one leaf of the work tree, with everything
 * inherited already resolved (see `flattenWork` in work.ts). Not stored.
 */
export const BucketSchema = z.object({
  ...workFields,
  priority: z.number().min(0).default(1),
  today: isoDate.optional(),
});

export const ModifiersSchema = z.object({
  /** fraction of capacity left unallocated, 0..0.9 */
  buffer: z.number().min(0).max(0.9).default(0),
  rampUp: z.object({ enabled: z.boolean(), strength: z.number().min(0).max(3) }).default({ enabled: false, strength: 1 }),
  review: z
    .object({ enabled: z.boolean(), days: z.number().int().min(1), extra: z.number().min(0).max(2) })
    .default({ enabled: false, days: 2, extra: 0.2 }),
  /** 0 = big blocks, 1 = interleaved */
  mixing: z.number().min(0).max(1).default(0.5),
  /** default minimum session, hours */
  minSession: z.number().min(0).default(0.75),
  /**
   * When today's laid-out plan may change on its own (the accepted plan's blocks; DESIGN §4.5): never (only
   * Re-plan from now / Accept changes), ask (keep it and offer a re-plan that fits better), when it fits
   * better (less outside free time), or always. `beforeStart`: freely before the day's first free time
   * starts (nothing of it has begun). Unset: better, with beforeStart.
   */
  today: z.object({ changes: z.enum(["never", "ask", "better", "always"]), beforeStart: z.boolean() }).optional(),
});

/** A fixed allocation: from an accepted schedule, a manual pin, or a logged actual. */
export const AllocationSchema = z.object({
  /** a leaf of the work tree, or a parent (its own time) */
  workId: z.string(),
  date: isoDate,
  hours: hours,
});

/** A pin: an allocation, optionally at a time of day (TODO 23); the day layout puts it there. */
export const LockSchema = AllocationSchema.extend({
  start: clockTime.optional(),
  /** made by this slot (removed with it) */
  slot: z.string().optional(),
});

/**
 * A time range on one day that you chose to change (see slots.ts): the tasks switched on share it, those switched off
 * stay out of it, and shed fills what's left; or no work there at all. Stays grouped until removed.
 */
export const SlotSchema = z.object({
  id: z.string(),
  date: isoDate,
  start: clockTime,
  end: clockTime,
  kind: z.enum(["focus", "split", "clear", "free"]),
  /** switched on, in order; `minutes` and `start` are set by you, unset = shed decides */
  tasks: z.array(z.object({ workId: z.string(), minutes: z.number().min(0).optional(), start: clockTime.optional() })).optional(),
  /** switched off: kept out of the range, and the most each may get that day now */
  skip: z.array(z.object({ workId: z.string(), max: z.number().min(0) })).optional(),
});

/** "events of kind exam are red" (color-rules.ts): colours what it matches and the days it is on. Display only. */
export const ColorRuleSchema = z.object({
  id: z.string(),
  /** "kind": an event's category or kind, or a marker's kind; "title": the title contains it */
  by: z.enum(["kind", "title"]),
  match: z.string().min(1),
  color: z.string().regex(/^#[0-9a-f]{6}$/),
});

/** Days switched by hand to List days or Timeline days (day-kind.ts); the last one covering a day wins. */
export const DaySwitchSchema = z.object({
  id: z.string(),
  from: isoDate,
  to: isoDate,
  kind: dayKind,
  /** a List day's hours for work; unset: what its week gives. Kept while it is a Timeline day */
  hours: hours.optional(),
  /** hours kept beyond them, when a task was added and nothing should move */
  over: hours.optional(),
});

/** A List day's own order: `first`, the tasks put on top by hand; `last`, those skipped for now. */
export const DayOrderSchema = z.object({ date: isoDate, first: z.array(z.string()), last: z.array(z.string()).optional() });

const PlanInputObject = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  name: z.string(),
  horizon: HorizonSchema,
  capacity: CapacitySchema,
  work: z.array(WorkSchema),
  modifiers: ModifiersSchema,
  locks: z.array(LockSchema).default([]),
  slots: z.array(SlotSchema).optional(),
  events: z.array(EventSchema).default([]),
  eventChanges: z.array(EventChangeSchema).default([]),
  holidays: z.array(HolidaySchema).default([]),
  markers: z.array(MarkerSchema).default([]),
  reminders: z.array(ReminderSchema).default([]),
  /** older plans only: the daily checklist became reminders (migrate.ts); always empty after loading */
  checklist: z.array(ChecklistItemSchema).default([]),
  series: z.array(SeriesSchema).default([]),
  /**
   * Re-plan point: days before this are fixed to what the log says happened.
   * Days before today are always settled this way (see `settledBefore`); this
   * only matters for "re-plan from now" on today (the rest of today from now).
   */
  replanFrom: isoDate.optional(),
  /**
   * Plan past days too (what-if planning over dates already gone): without
   * it, once today is inside the plan, days before today are what the log
   * says and every change re-plans from today.
   */
  planAhead: z.boolean().optional(),
  /**
   * Far days by week (a two-level horizon, coarse.ts `coarseFor`): days far out are planned as weeks and
   * four-week runs, repeats there summed. "auto" (unset): when the plan reaches more than six weeks past
   * today; "always"; "off": every day planned one by one, however long the plan.
   */
  coarse: z.enum(["auto", "always", "off"]).optional(),
  /** Finished work leaves the views and the planning after this many days (archive.ts); unset: 30 */
  archiveAfter: z.union([z.number().int().min(1).max(3650), z.literal("never")]).optional(),
  /** An open task untouched for this many days is listed as going stale (stale.ts); unset: 15 */
  staleAfter: z.union([z.number().int().min(1).max(3650), z.literal("never")]).optional(),
  /** Exams (ids of markers and events) you said need no work: they aren't brought up as having none linked (exam-work.ts) */
  noExamWork: z.array(z.string()).optional(),
  /** Places (core/places.ts): where things happen. The one marked `home` is where each day starts and ends. */
  places: z.array(z.object({ name: z.string().min(1), home: z.boolean().optional() })).optional(),
  /** travel minutes between two places, either direction */
  travel: z.array(z.object({ a: z.string(), b: z.string(), minutes: z.number().int().min(0).max(1440) })).optional(),
  /**
   * Work you can do on a commute, one direction ("uni → home: work 30m"): that much of the trip is
   * time to work, only for tasks allowed on that commute (`Work.commutes`). Text: in Places.
   */
  commuteWork: z.array(z.object({ from: z.string(), to: z.string(), minutes: z.number().int().min(5).max(1440) })).optional(),
  /** generated tasks removed one by one ("prep@2026-12-08#s0:SO"): not made again; a removed group takes its parts */
  dismissed: z.array(z.string()).optional(),
  /** one occurrence of a repeating or generated task that needs another length than the others (block-length.ts), by its id */
  lengths: z.array(z.object({ workId: z.string(), hours: z.number().min(0) })).optional(),
  /** how generated tasks show their occurrence in their name (core/gen-name.ts); default "date" */
  generatedNames: z.enum(["none", "date", "week", "weekdates"]).optional(),
  /** routines besides the Default one (`capacity`'s week), and the dates that follow them (routines.ts) */
  routines: z.array(RoutineSchema).optional(),
  /** the Default routine's name, when the user renamed it ("Madrid"); its events have `routine: "default"` */
  defaultRoutineName: z.string().min(1).optional(),
  ranges: z.array(RoutineRangeSchema).optional(),
  overlaps: z.array(RoutineOverlapSchema).optional(),
  /** colour rules, first match wins (color-rules.ts) */
  colorRules: z.array(ColorRuleSchema).optional(),
  /** the usual kind of day (unset: timeline), and the days switched by hand (day-kind.ts) */
  dayKind: dayKind.optional(),
  dayKinds: z.array(DaySwitchSchema).optional(),
  /** display only: no plan is made again for it */
  dayOrders: z.array(DayOrderSchema).optional(),
  /** say when fewer hours were worked than the List days had (List days only) */
  keepHours: z.literal(true).optional(),
});

/** Older plans are migrated on the way in (migrate.ts), so any stored or exported plan parses. */
export const PlanInputSchema = z.preprocess(
  migrate,
  PlanInputObject.superRefine((p, ctx) => {
    const ids = new Set<string>();
    p.work.forEach((w, i) => {
      if (ids.has(w.id)) ctx.addIssue({ code: "custom", path: ["work", i, "id"], message: `duplicate work id "${w.id}"` });
      ids.add(w.id);
    });
    const parentOf = new Map(p.work.map((w) => [w.id, w.parent]));
    p.work.forEach((w, i) => {
      if (w.parent === undefined) return;
      if (!ids.has(w.parent)) return ctx.addIssue({ code: "custom", path: ["work", i, "parent"], message: `parent "${w.parent}" not found` });
      // walk up; a cycle never reaches the top
      let at: string | undefined = w.parent;
      for (let steps = 0; at !== undefined; steps++) {
        if (at === w.id || steps > p.work.length)
          return ctx.addIssue({ code: "custom", path: ["work", i, "parent"], message: `"${w.name}" is inside itself` });
        at = parentOf.get(at);
      }
    });
    const evIds = new Set(p.events.map((e) => e.id));
    p.events.forEach((e, i) => {
      if (e.date === undefined && !e.weekdays?.length && !e.everyDays) ctx.addIssue({ code: "custom", path: ["events", i], message: `"${e.title}" needs a date, weekdays or every N days` });
      if (e.endDay && (e.date === undefined || e.follows || e.flex)) ctx.addIssue({ code: "custom", path: ["events", i, "endDay"], message: `"${e.title}" ends on another day: only an event on one date, at a set time, can` });
      else if (!e.endDay && e.end !== "24:00" && e.end <= e.start) ctx.addIssue({ code: "custom", path: ["events", i, "end"], message: `"${e.title}" ends before it starts` });
    });
    const markerIds = new Set(p.markers.map((m) => m.id));
    p.work.forEach((w, i) => {
      if (w.deadlineMarker && !markerIds.has(w.deadlineMarker)) ctx.addIssue({ code: "custom", path: ["work", i, "deadlineMarker"], message: `"${w.name}" follows a missing marker` });
    });
    p.reminders.forEach((r, i) => {
      if (!markerIds.has(r.on) && !ids.has(r.on)) ctx.addIssue({ code: "custom", path: ["reminders", i, "on"], message: "reminder points at nothing" });
    });
    p.eventChanges.forEach((c, i) => {
      if (!evIds.has(c.eventId)) ctx.addIssue({ code: "custom", path: ["eventChanges", i, "eventId"], message: `change on ${c.date} points at a missing event` });
    });
    // dependency cycles are not rejected here (a tree edit can create one); the engine drops them with a warning
    p.work.forEach((w, i) =>
      w.after?.forEach((a, j) => {
        if (!ids.has(a)) ctx.addIssue({ code: "custom", path: ["work", i, "after", j], message: `"${w.name}" waits for "${a}", which does not exist` });
      }),
    );
  }),
);

export type Horizon = z.infer<typeof HorizonSchema>;
export type CapacityException = z.infer<typeof ExceptionSchema>;
export type StatRule = z.infer<typeof StatRuleSchema>;
export type Capacity = z.infer<typeof CapacitySchema>;
export type DemandItem = z.infer<typeof DemandItemSchema>;
export type Demand = z.infer<typeof DemandSchema>;
export type Bucket = z.infer<typeof BucketSchema>;
export type Work = z.infer<typeof WorkSchema>;
export type Modifiers = z.infer<typeof ModifiersSchema>;
export type Allocation = z.infer<typeof AllocationSchema>;
export type Lock = z.infer<typeof LockSchema>;
export type Slot = z.infer<typeof SlotSchema>;
export type CalendarEvent = z.infer<typeof EventSchema>;
export type EventChange = z.infer<typeof EventChangeSchema>;
export type Holiday = z.infer<typeof HolidaySchema>;
export type DayKind = z.infer<typeof dayKind>;
export type DaySwitch = z.infer<typeof DaySwitchSchema>;
export type DayOrder = z.infer<typeof DayOrderSchema>;
export type ColorRule = z.infer<typeof ColorRuleSchema>;
export type Marker = z.infer<typeof MarkerSchema>;
/** What a date can follow, as the app reads it; how it is stored: date-ref.ts `putRef`. */
export type DateRef = Omit<z.infer<typeof DateRefSchema>, "kind"> & { kind: z.infer<typeof DateRefSchema>["kind"] | "period" };
export type Reminder = z.infer<typeof ReminderSchema>;
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;
export type Series = z.infer<typeof SeriesSchema>;
export type Week = z.infer<typeof WeekSchema>;
export type Routine = z.infer<typeof RoutineSchema>;
export type RoutineRange = z.infer<typeof RoutineRangeSchema>;
export type RoutineOverlap = z.infer<typeof RoutineOverlapSchema>;
export type PlanInput = z.infer<typeof PlanInputSchema>;
/** What compile reads: the plan setup plus what the log says happened (log.ts). */
export type SolveInput = PlanInput & {
  actuals: Allocation[];
  /** work marked done, and the date */
  done?: Map<string, string>;
  /** `${ref}@${date}` ticked (log.ts): a reminder counted from when it's done has its next days from them (reminders.ts) */
  ticks?: Set<string>;
  /** check-ins at a clock time, for the day layout: `${workId}|${date}` → blocks */
  blocks?: Map<string, { start: number; hours: number }[]>;
  /** hours checked in with no time on the day (ticked early, log.ts `free`): `${workId}|${date}` → hours, not laid out again */
  loose?: Map<string, number>;
  /** hours really worked per date (log.ts `workedOn`): a minute spent on two tasks at once counts once, time on no task counts */
  worked?: Map<string, number>;
  /** blocks skipped ("not now"), in minutes: `${workId}|${date}` → when the task isn't planned that day (core/skip.ts) */
  skips?: Map<string, [number, number][]>;
  /** the accepted plan: hours and blocks (start in minutes) per `${workId}|${date}` */
  accepted?: {
    from: string;
    to?: string;
    hours: Map<string, number>;
    blocks: Map<string, { start: number; hours: number }[]>;
    /** with a two-level horizon (coarse.ts): the near window's last day then, and the far cells (log.ts Accepted.near, .cells) */
    near?: string;
    cells?: { from: string; to: string }[];
  };
  /** the current time; used when re-planning from today (replanFrom = now.date) */
  now?: { date: string; minute: number };
};
/** A plan whose days' hours are worked out: with the ticks and today, for reminders counted from when they're done. */
export type DayInput = PlanInput &
  Pick<SolveInput, "ticks" | "now"> & {
    /** reminders' minutes by date, when the caller has them already (event-give.ts asks about the same days many times) */
    reminded?: ReadonlyMap<string, number>;
  };
