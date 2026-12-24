import { addDays, type ISODate } from "./dates";
import { SCHEMA_VERSION, type PlanInput } from "./schema";

/** The canonical case from DESIGN §1: finals after ~3 weeks of holiday. */
export function studentExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "Finals",
    horizon: { start, end: d(34) },
    capacity: {
      weekday: [7, 7, 7, 7, 6, 4, 2],
      exceptions: [
        { id: "trip", from: d(8), to: d(10), op: "set", value: 0, label: "Trip" },
        { id: "exam1", from: d(21), to: d(21), op: "set", value: 2, label: "Exam day" },
        { id: "exam2", from: d(27), to: d(27), op: "set", value: 2, label: "Exam day" },
      ],
      stats: [
        { id: "dinners", kind: "occurrences", count: 3, hoursEach: 2, from: d(0), to: d(20), label: "Family dinners" },
        { id: "full", kind: "fraction", fullFraction: 0.8, reducedHours: 3, from: d(0), to: d(34), label: "Most days are full days" },
      ],
    },
    work: [
      {
        id: "calc",
        name: "Calculus II",
        color: "#60a5fa",
        deadline: d(21),
        priority: 1.5,
        demand: {
          kind: "derived",
          items: [
            { id: "t", label: "Topics", units: 10, hoursPerUnit: 2.5 },
            { id: "e", label: "Past exams", units: 4, hoursPerUnit: 3 },
          ],
          difficulty: 1.3,
          volume: 1.2,
        },
      },
      {
        id: "phys",
        name: "Physics",
        color: "#f472b6",
        deadline: d(27),
        priority: 1,
        demand: {
          kind: "derived",
          items: [
            { id: "t", label: "Topics", units: 8, hoursPerUnit: 2 },
            { id: "e", label: "Past exams", units: 3, hoursPerUnit: 3 },
          ],
          difficulty: 1.1,
          volume: 1,
        },
      },
      {
        id: "hist",
        name: "History of Science",
        color: "#fbbf24",
        deadline: d(33),
        priority: 0.8,
        demand: { kind: "fixed", hours: 20 },
      },
      {
        id: "proj",
        name: "Side project",
        color: "#34d399",
        priority: 1,
        demand: { kind: "share", weight: 1 },
      },
    ],
    modifiers: {
      buffer: 0.1,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [],
    events: [],
    eventChanges: [],
    holidays: [],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
  };
}

export function emptyPlan(start: ISODate): PlanInput {
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "New plan",
    horizon: { start, end: addDays(start, 27) },
    capacity: { weekday: [4, 4, 4, 4, 4, 2, 0], exceptions: [], stats: [] },
    work: [],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [],
    events: [],
    eventChanges: [],
    holidays: [],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
  };
}

/**
 * A month of evenings and weekends split between a software release, a course
 * and habits. Shows nested work (DESIGN §3.6): parts, a part of a part,
 * inherited deadlines and priority, a parent with time of its own, and
 * dependencies: fixes wait for the audit, client work waits for the fixes and
 * runs in order, the build waits for the fixes.
 */
export function projectExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "App release",
    horizon: { start, end: d(27) },
    capacity: {
      weekday: [3, 3, 3, 3, 3, 6, 3],
      exceptions: [{ id: "conf", from: d(10), to: d(10), op: "set", value: 0, label: "Conference" }],
      stats: [{ id: "calls", kind: "occurrences", count: 2, hoursEach: 2, from: d(0), to: d(27), label: "Client calls" }],
    },
    work: [
      // own time: 2h of release checklist on top of the parts
      { id: "app", name: "App v2 launch", color: "#60a5fa", deadline: d(25), priority: 1.5, demand: fixed(2) },
      { id: "audit", parent: "app", name: "Audit existing features", color: "#60a5fa", deadline: d(6), demand: fixed(6) },
      { id: "stab", parent: "app", name: "Stabilize", color: "#60a5fa", after: ["audit"], demand: fixed(0) },
      { id: "login", parent: "stab", name: "Fix login bugs", color: "#60a5fa", demand: fixed(4) },
      { id: "search", parent: "stab", name: "Speed up search", color: "#60a5fa", demand: fixed(5) },
      { id: "offline", parent: "stab", name: "Offline mode edge cases", color: "#60a5fa", demand: fixed(6) },
      { id: "settings", parent: "stab", name: "Settings screen polish", color: "#60a5fa", priority: 0.7, demand: fixed(3) },
      { id: "clients", parent: "app", name: "Projects per client", color: "#a78bfa", after: ["stab"], inOrder: true, demand: fixed(0) },
      { id: "pages", parent: "clients", name: "Pages", color: "#a78bfa", demand: fixed(6) },
      { id: "auth", parent: "clients", name: "Sign-in", color: "#a78bfa", demand: fixed(4) },
      { id: "store", parent: "clients", name: "Saving and loading", color: "#a78bfa", demand: fixed(6) },
      { id: "build", parent: "app", name: "Release build", color: "#22d3ee", deadline: d(20), after: ["stab"], demand: fixed(4) },
      { id: "course", name: "Data visualization course", color: "#fbbf24", demand: { kind: "rate", hours: 3, per: "week" } },
      { id: "health", name: "Health", color: "#34d399", priority: 1.2, minSession: 0.5, demand: fixed(0) },
      { id: "gym", parent: "health", name: "Gym", color: "#34d399", demand: { kind: "rate", hours: 3, per: "week" } },
      { id: "run", parent: "health", name: "Running", color: "#34d399", demand: { kind: "rate", hours: 2, per: "week" } },
      { id: "read", name: "Reading", color: "#f472b6", priority: 0.6, demand: { kind: "share", weight: 1 } },
    ],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [],
    events: [],
    eventChanges: [],
    holidays: [],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
  };
}

/**
 * Two weeks with more work than time (TODO 16): an exam, a report, a weekly
 * side project and chores. The overcommit summary shows the total short, the
 * cuts by group and fixes to apply (more hours, a lower rate, a later deadline).
 */
export function overloadExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "Too much (overcommit)",
    horizon: { start, end: d(13) },
    capacity: { weekday: [3, 3, 3, 3, 2, 4, 2], exceptions: [], stats: [] },
    work: [
      { id: "exam", name: "Statistics exam", color: "#60a5fa", deadline: d(8), priority: 2, demand: fixed(0) },
      { id: "ex-topics", parent: "exam", name: "Topics", color: "#60a5fa", demand: fixed(12) },
      { id: "ex-past", parent: "exam", name: "Past papers", color: "#60a5fa", demand: fixed(8) },
      { id: "report", name: "Lab report", color: "#f472b6", deadline: d(11), priority: 1, demand: fixed(10) },
      { id: "side", name: "Side project", color: "#34d399", priority: 0.7, demand: { kind: "rate", hours: 6, per: "week" } },
      { id: "chores", name: "Chores", color: "#fbbf24", essential: true, priority: 0.5, demand: { kind: "rate", hours: 2, per: "week" } },
    ],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [],
    events: [],
    eventChanges: [],
    holidays: [],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
  };
}

/**
 * Two class weeks and a week off (TODO P1): classes with a commute before and
 * after, an exam that replaces one class, a holiday that cancels the third
 * week's classes, tutoring that must stay whole in the evening, and a timed pin.
 */
export function classWeeksExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "Class weeks (events)",
    horizon: { start, end: d(20) },
    capacity: { weekday: [9, 9, 9, 9, 8, 6, 4], exceptions: [], stats: [] },
    events: [
      { id: "calc", title: "Calculus II", category: "class", start: "09:00", end: "10:30", weekdays: [0, 2], before: 30 },
      { id: "phys", title: "Physics", category: "class", start: "11:00", end: "13:00", weekdays: [1, 3], before: 30, after: 30 },
      { id: "lab", title: "Physics lab", category: "class", start: "15:00", end: "17:00", weekdays: [3] },
      { id: "team", title: "Project meeting", category: "meeting", start: "18:00", end: "19:00", weekdays: [4] },
      { id: "dinner", title: "Family dinner", category: "", start: "20:00", end: "22:30", date: d(12) },
    ],
    eventChanges: [{ id: "exam", eventId: "calc", date: d(9), title: "Calculus II midterm", category: "exam" }],
    holidays: [{ id: "break", from: d(14), to: d(20), categories: ["class"], label: "Reading week" }],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
    work: [
      { id: "calc-prep", name: "Calculus midterm prep", color: "#60a5fa", deadline: d(8), priority: 2, sitting: { min: 1, max: 2 }, demand: fixed(10) },
      { id: "phys-sets", name: "Physics problem sets", color: "#f472b6", demand: { kind: "rate", hours: 4, per: "week" } },
      { id: "tutor", name: "Tutoring", color: "#34d399", when: "evening", sitting: { min: 1.5, max: 1.5 }, demand: { kind: "rate", hours: 3, per: "week" } },
      { id: "essay", name: "History essay", color: "#fbbf24", deadline: d(18), when: "morning", demand: fixed(12) },
      { id: "flash", name: "Flashcards", color: "#a78bfa", deadline: d(7), demand: fixed(2) },
    ],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [{ workId: "flash", date: d(1), hours: 0.75, start: "07:30" }],
  };
}

/**
 * One working week as a daily planner (TODO P2): tasks with a status (an
 * inbox item and a backlog item aren't planned), a
 * task with notes and a link, a meeting, and a timed pin from quick capture.
 * Open Today to check blocks off and re-plan from now.
 */
export function dailyExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "This week (daily loop)",
    horizon: { start, end: d(6) },
    capacity: { weekday: [7, 7, 7, 7, 6, 3, 2], exceptions: [], stats: [] },
    events: [
      { id: "standup", title: "Team sync", category: "meeting", start: "10:00", end: "10:30", weekdays: [0, 1, 2, 3, 4] },
      { id: "gym", title: "Gym", category: "sport", start: "18:30", end: "19:30", weekdays: [0, 2, 4] },
    ],
    eventChanges: [],
    holidays: [],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
    work: [
      { id: "proposal", name: "Grant proposal", color: "#60a5fa", deadline: d(3), priority: 2, sitting: { min: 1.5, max: 3 }, demand: fixed(9), notes: "Budget table and the two-page summary.", link: "https://example.org/grant" },
      { id: "reviews", name: "Code reviews", color: "#f472b6", demand: { kind: "rate", hours: 4, per: "week" } },
      { id: "admin", name: "Admin", color: "#fbbf24", essential: true, demand: fixed(0) },
      { id: "taxes", parent: "admin", name: "File expenses", color: "#fbbf24", deadline: d(4), demand: fixed(1) },
      { id: "super", parent: "admin", name: "Ir al super", color: "#fbbf24", deadline: d(2), demand: fixed(1.25) },
      { id: "bank", parent: "admin", name: "Llamar al banco", color: "#fbbf24", status: "inbox", demand: fixed(0.5) },
      { id: "course", name: "Online course", color: "#34d399", status: "backlog", demand: fixed(10) },
      { id: "reading", name: "Reading", color: "#a78bfa", priority: 0.5, demand: { kind: "share", weight: 1 } },
    ],
    modifiers: {
      buffer: 0.1,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.5,
    },
    locks: [{ workId: "super", date: d(2), hours: 1.25, start: "20:00" }],
  };
}

/**
 * Deadlines you only need to remember, nudges and tiny habits (TODO P3):
 * markers (a submission, an exam, a holiday) that are never planned as work,
 * tasks whose deadlines follow a marker, reminders 2 weeks / 2 days / the day
 * before, a daily checklist whose minutes come off each day, and an inbox and
 * a backlog for the weekly review.
 */
export function remindersExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "Deadlines and habits (markers)",
    horizon: { start, end: d(27) },
    capacity: { weekday: [4, 4, 4, 4, 3, 5, 2], exceptions: [], stats: [] },
    events: [],
    eventChanges: [],
    holidays: [],
    markers: [
      { id: "pregame", date: d(9), title: "Prac Ágiles Pregame due", kind: "deadline" },
      { id: "plan-globales", date: d(13), title: "Plan Globales review", kind: "other" },
      { id: "xmas", date: d(17), title: "Christmas Eve", kind: "holiday" },
      { id: "exam", date: d(20), time: "09:00", title: "Calculus final", kind: "exam" },
    ],
    reminders: [
      { id: "r-pregame", on: "pregame", offsets: [14, 2, 0] },
      { id: "r-exam", on: "exam", offsets: [7, 1] },
    ],
    checklist: [],
    series: [],
    work: [
      // reminders: ticked in Today, never planned; their minutes come off the day
      { id: "cal", name: "Contar calorías", color: "#a3a3a3", reminder: { minutes: 5 }, repeat: { every: 7, window: 0, weekdays: [0, 1, 2, 3, 4, 5, 6] }, demand: fixed(0) },
      { id: "aligner", name: "Change aligners", color: "#a3a3a3", reminder: {}, repeat: { every: 10 }, demand: fixed(0) },
      { id: "plan", name: "Plan tomorrow", color: "#a3a3a3", reminder: { minutes: 10 }, repeat: { every: 7, window: 0, weekdays: [6] }, demand: fixed(0) },
      { id: "prac", name: "Prac Ágiles", color: "#60a5fa", deadlineMarker: "pregame", deadline: d(9), priority: 1.5, demand: fixed(8) },
      { id: "calc", name: "Calculus final prep", color: "#f472b6", deadlineMarker: "exam", deadline: d(20), finishEarly: 1, demand: fixed(16) },
      { id: "side", name: "Side project", color: "#34d399", priority: 0.7, demand: { kind: "rate", hours: 3, per: "week" } },
      { id: "dentist", name: "Book dentist", color: "#fbbf24", status: "inbox", demand: fixed(0.25) },
      { id: "blog", name: "Write a blog post", color: "#a78bfa", status: "backlog", demand: fixed(4) },
    ],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [],
  };
}

/**
 * Routines (TODO P4): habits held to a weekly range with preferred days
 * (bike 12–14h a week, rides Mon/Thu/Sat, Sunday off; a side project
 * 6–8h a week), and work generated from the timetable: prep the evening
 * before each class, a review within 2 days after, and cooking 1–3 days
 * before uni days. The holiday in week 3 cancels classes, so nothing is
 * generated for them. Exam prep uses a range per unit.
 */
export function routinesExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "Routines (habits, generated work)",
    horizon: { start, end: d(20) },
    capacity: { weekday: [8, 8, 8, 8, 7, 9, 5], exceptions: [], stats: [] },
    events: [
      {
        id: "calc",
        title: "Calculus",
        category: "class",
        start: "09:00",
        end: "11:00",
        weekdays: [1, 2],
        generates: [
          { name: "prep", hours: 0.25, from: -1, to: -1, when: "evening" },
          { name: "review", hours: 1.25, min: 0.5, max: 2, from: 0, to: 2 },
        ],
      },
      { id: "uni", title: "Uni day", category: "class", start: "13:00", end: "17:00", weekdays: [1, 2], generates: [{ name: "cook", hours: 1.5, from: -3, to: -1 }] },
    ],
    eventChanges: [],
    holidays: [{ id: "hol", from: d(14), to: d(20), categories: ["class"], label: "Holidays" }],
    markers: [],
    reminders: [],
    checklist: [],
    series: [],
    work: [
      {
        id: "bike",
        name: "Bike",
        color: "#34d399",
        priority: 1.5,
        sitting: { min: 1, max: 5 },
        prefer: [{ weekday: 0, hours: 3 }, { weekday: 3, hours: 2.5 }, { weekday: 5, hours: 5 }, { weekday: 6, hours: 0 }],
        demand: { kind: "rate", hours: 13, per: "week", each: true, min: 12, max: 14 },
      },
      { id: "side", name: "Side project", color: "#a78bfa", demand: { kind: "rate", hours: 7, per: "week", each: true, min: 6, max: 8 } },
      {
        id: "exam",
        name: "Statistics exam",
        color: "#60a5fa",
        deadline: d(18),
        priority: 2,
        demand: { kind: "derived", items: [{ id: "t", label: "topics", units: 8, hoursPerUnit: 1.5, minPerUnit: 1, maxPerUnit: 2 }], difficulty: 1, volume: 1 },
      },
    ],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.5,
    },
    locks: [],
  };
}

/**
 * A semester from a real timetable (TODO A–E): six subjects as projects, their
 * classes from the pasted grid, SO's first class of the week theory and the
 * second a lab (all theory from week 3), rules per kind (prep before theory,
 * review until the next theory, the lab finished by the next lab), every
 * other class with prep and flashcards, a holiday, and SO's first sessions
 * named by a sequence.
 */
export function semesterExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const cls = (id: string, subject: string, weekday: number, from: string, to: string, _room: string, kind?: string) => ({
    id,
    title: subject,
    category: "class",
    project: subject,
    start: from,
    end: to,
    weekdays: [weekday],
    ...(kind && { kind }),
  });
  const project = (id: string, name: string, color: string) => ({ id, name, color, demand: { kind: "fixed" as const, hours: 0 } });
  const every = (project: string) => ({
    id: `s-${project}`,
    project,
    rules: [
      { generates: { name: "prep", hours: 0.25, from: -1, to: -1, when: "evening" as const } },
      { generates: { name: "write flashcards", hours: 0.75, from: 0, to: 2 } },
    ],
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "Semester (classes and rules)",
    horizon: { start, end: d(27) },
    capacity: {
      weekday: [10, 10, 10, 10, 10, 5, 3],
      exceptions: [],
      stats: [],
    },
    events: [
      cls("so-tue", "SO", 1, "09:00", "11:00", "IWM32"),
      cls("so-fri", "SO", 4, "09:00", "11:00", "IWM32"),
      cls("irm-tue", "IRM", 1, "11:00", "13:00", "IWM32"),
      cls("irm-thu", "IRM", 3, "09:00", "11:00", "IWM32"),
      cls("rc-wed", "RC", 2, "09:00", "11:00", "IWM32"),
      cls("rc-fri", "RC", 4, "11:00", "13:00", "IWM32"),
      cls("ips-wed", "IPS", 2, "11:00", "13:00", "IWM32"),
      cls("ips-thu", "IPS", 3, "11:00", "13:00", "IWM32"),
      cls("alp-wed", "ALP", 2, "13:00", "15:00", "IWM32"),
      cls("sd-tue", "SD", 1, "19:00", "21:00", "TIT41"),
      cls("sd-wed", "SD", 2, "17:00", "19:00", "TIT41"),
    ],
    eventChanges: [{ id: "c1", eventId: "rc-wed", date: d(9), cancel: true }],
    holidays: [{ id: "h1", from: d(21), to: d(22), categories: ["class"], label: "Holiday" }],
    markers: [],
    reminders: [],
    checklist: [],
    series: [
      {
        id: "s-SO",
        project: "SO",
        byPosition: ["theory", "lab"],
        changes: [{ from: d(14), kind: "theory" }],
        sequence: [
          { kind: "theory", topic: "Intro" },
          { kind: "lab", topic: "L1 Processes" },
          { kind: "theory", topic: "Scheduling" },
          { kind: "lab", topic: "L2 Threads" },
        ],
        rules: [
          { kind: "theory", generates: { name: "prep", hours: 0.5, from: -1, to: -1, when: "evening" } },
          { kind: "theory", generates: { name: "review", hours: 1, from: 0, to: 7, until: { kind: "theory" } } },
          { kind: "lab", generates: { name: "finish lab", hours: 1, from: 0, to: 7, until: { kind: "lab", on: true } } },
        ],
      },
      every("IRM"),
      every("RC"),
      every("IPS"),
      every("ALP"),
      every("SD"),
    ],
    work: [
      project("so", "SO", "#60a5fa"),
      project("irm", "IRM", "#f472b6"),
      project("rc", "RC", "#34d399"),
      project("ips", "IPS", "#fbbf24"),
      project("alp", "ALP", "#a78bfa"),
      project("sd", "SD", "#22d3ee"),
    ],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.25,
    },
    locks: [],
  };
}

/**
 * Two weeks off (docs/list-days-plan.md): every day a List day of a few hours, with no routine to keep. Tasks with no
 * length yet, one kept on the list for some days, events that take nothing of the hours, and one that does.
 */
export function holidayExample(start: ISODate): PlanInput {
  const d = (n: number) => addDays(start, n);
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  const p = emptyPlan(start);
  return {
    ...p,
    name: "Holiday",
    dayKind: "list",
    horizon: { start, end: d(13) },
    capacity: { ...p.capacity, weekday: [3, 3, 3, 3, 3, 2, 2] },
    modifiers: { ...p.modifiers, minSession: 0.25 },
    events: [
      { id: "cookout", title: "Cookout", category: "family", start: "13:00", end: "18:00", date: d(5) },
      { id: "dinner", title: "Family dinner", category: "family", start: "20:00", end: "22:00", weekdays: [3] },
      { id: "call", title: "Call about the flat", category: "meeting", start: "11:00", end: "11:30", date: d(2), takes: "all" },
    ],
    work: [
      { id: "cook", name: "Cookout", color: "#f97316", deadline: d(5), priority: 1.5, demand: fixed(0) },
      { id: "list", parent: "cook", name: "Say who brings what", color: "#f97316", demand: fixed(0.5) },
      { id: "shop", parent: "cook", name: "Buy food and drinks", color: "#f97316", after: ["list"], demand: fixed(1.5) },
      { id: "yard", parent: "cook", name: "Get the yard ready", color: "#f97316", demand: fixed(2) },
      { id: "gifts", name: "Gifts", color: "#f472b6", deadline: d(9), noLength: true, demand: fixed(1) },
      { id: "shelf", name: "Build the shelf", color: "#60a5fa", demand: fixed(6) },
      { id: "photos", name: "Sort the photos", color: "#a78bfa", priority: 0.7, demand: fixed(5) },
      { id: "novel", name: "Read the novel", color: "#34d399", priority: 0.6, minSession: 0.5, demand: fixed(8) },
      { id: "docs", name: "Renew the passport", color: "#fbbf24", deadline: d(11), demand: fixed(1.5) },
      { id: "water", name: "Water the neighbour's plants", color: "#a3a3a3", reminder: { ends: true }, start, deadline: d(8), demand: fixed(0) },
    ],
  };
}

/** Examples offered in the header, first = the one a new visitor sees. */
export const EXAMPLES = [
  { id: "finals", label: "Finals (student)", make: studentExample },
  { id: "release", label: "App release (nested work)", make: projectExample },
  { id: "overload", label: "Too much work (overcommit)", make: overloadExample },
  { id: "classes", label: "Class weeks (events, clock times)", make: classWeeksExample },
  { id: "daily", label: "This week (daily loop)", make: dailyExample },
  { id: "holiday", label: "Holiday (List days: hours and an order)", make: holidayExample },
  { id: "markers", label: "Deadlines and habits (markers, reminders)", make: remindersExample },
  { id: "routines", label: "Routines (weekly habits, generated work)", make: routinesExample },
  { id: "semester", label: "Semester (classes, kinds and rules)", make: semesterExample },
] as const;
