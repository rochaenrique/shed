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
    buckets: [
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
    actuals: [],
  };
}

export function emptyPlan(start: ISODate): PlanInput {
  return {
    schemaVersion: SCHEMA_VERSION,
    name: "New plan",
    horizon: { start, end: addDays(start, 27) },
    capacity: { weekday: [4, 4, 4, 4, 4, 2, 0], exceptions: [], stats: [] },
    buckets: [],
    modifiers: {
      buffer: 0,
      rampUp: { enabled: false, strength: 1 },
      review: { enabled: false, days: 2, extra: 0.2 },
      mixing: 0.5,
      minSession: 0.75,
    },
    locks: [],
    actuals: [],
  };
}
