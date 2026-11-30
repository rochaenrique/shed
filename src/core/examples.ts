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
  };
}

/** Examples offered in the header, first = the one a new visitor sees. */
export const EXAMPLES = [
  { id: "finals", label: "Finals (student)", make: studentExample },
  { id: "release", label: "App release (nested work)", make: projectExample },
  { id: "overload", label: "Too much work (overcommit)", make: overloadExample },
] as const;
