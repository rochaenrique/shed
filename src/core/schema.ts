import { z } from "zod";

/**
 * Plan input schema (see DESIGN.md §3). This is the *only* thing the scheduler
 * reads, and the only thing version history stores. Bump SCHEMA_VERSION and
 * add a migration in `migrate.ts` whenever the shape changes.
 */
export const SCHEMA_VERSION = 1;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
const hours = z.number().min(0).max(24);

export const HorizonSchema = z.object({
  start: isoDate,
  end: isoDate,
});

/** Concrete, dated change to capacity. `set` replaces, `add` offsets (may be negative), `mul` scales. */
export const ExceptionSchema = z.object({
  id: z.string(),
  from: isoDate,
  to: isoDate,
  op: z.enum(["set", "add", "mul"]),
  value: z.number(),
  label: z.string().default(""),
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
});

/** How much a bucket needs. `share` and `fill` are elastic (supply-driven). */
export const DemandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fixed"), hours: z.number().min(0) }),
  z.object({
    kind: z.literal("derived"),
    items: z.array(DemandItemSchema),
    /** multiplier, 1 = normal */
    difficulty: z.number().min(0).default(1),
    /** multiplier, 1 = normal; credits are a stand-in for volume */
    volume: z.number().min(0).default(1),
  }),
  z.object({ kind: z.literal("rate"), hours: z.number().min(0), per: z.enum(["week", "month"]) }),
  z.object({ kind: z.literal("share"), weight: z.number().min(0) }),
  z.object({
    kind: z.literal("fill"),
    /** weekday indices (Mon = 0) whose leftover goes to this bucket */
    weekdays: z.array(z.number().int().min(0).max(6)),
  }),
]);

export const BucketSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  /** Allocation window. Omitted start = horizon start; omitted deadline = horizon end. */
  start: isoDate.optional(),
  deadline: isoDate.optional(),
  demand: DemandSchema,
  /** Who gets surplus / who gets cut. Kept separate from demand (DESIGN §3.3). 1 = normal. */
  priority: z.number().min(0).default(1),
  /** Hours. Falls back to modifiers.minSession. */
  minSession: z.number().min(0).optional(),
  maxPerDay: hours.optional(),
  /** 0 = big blocks, 1 = interleaved. Falls back to modifiers.mixing. */
  mixing: z.number().min(0).max(1).optional(),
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
});

/** A fixed allocation: from an accepted schedule, a manual pin, or a logged actual. */
export const AllocationSchema = z.object({
  bucketId: z.string(),
  date: isoDate,
  hours: hours,
});

export const PlanInputSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  name: z.string(),
  horizon: HorizonSchema,
  capacity: CapacitySchema,
  buckets: z.array(BucketSchema),
  modifiers: ModifiersSchema,
  locks: z.array(AllocationSchema).default([]),
  actuals: z.array(AllocationSchema).default([]),
  /** Re-plan point: days before this are fixed to `actuals`. Omitted = no re-planning. */
  replanFrom: isoDate.optional(),
});

export type Horizon = z.infer<typeof HorizonSchema>;
export type CapacityException = z.infer<typeof ExceptionSchema>;
export type StatRule = z.infer<typeof StatRuleSchema>;
export type Capacity = z.infer<typeof CapacitySchema>;
export type DemandItem = z.infer<typeof DemandItemSchema>;
export type Demand = z.infer<typeof DemandSchema>;
export type Bucket = z.infer<typeof BucketSchema>;
export type Modifiers = z.infer<typeof ModifiersSchema>;
export type Allocation = z.infer<typeof AllocationSchema>;
export type PlanInput = z.infer<typeof PlanInputSchema>;
