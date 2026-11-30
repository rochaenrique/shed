/**
 * Plan input migrations. Runs before schema validation (schema.ts), so plans
 * saved by older versions — in IndexedDB or in exported files — keep loading.
 * Each step takes the previous version's shape and returns the next one.
 * Anything that is not a recognisable older plan is returned unchanged and
 * left for the schema to judge.
 */
type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

/** v1 → v2: `buckets` became `work` (a tree, DESIGN §3.6); allocations point at `workId`. */
function v1to2(p: Raw): Raw {
  const { buckets, locks, actuals, ...rest } = p;
  const alloc = (list: unknown) => (Array.isArray(list) ? list.map((a) => (isObj(a) && "bucketId" in a ? (({ bucketId, ...r }) => ({ ...r, workId: bucketId }))(a) : a)) : list);
  return {
    ...rest,
    schemaVersion: 2,
    work: buckets,
    ...(locks !== undefined && { locks: alloc(locks) }),
    ...(actuals !== undefined && { actuals: alloc(actuals) }),
  };
}

/**
 * v2 → v3: logged hours (`actuals`) moved out of the versioned plan into the
 * plan's log (log.ts). Callers that hold a whole tree turn the head's actuals
 * into log entries first (`actualsToLog`); here they are dropped.
 */
function v2to3(p: Raw): Raw {
  const { actuals: _actuals, ...rest } = p;
  void _actuals;
  return { ...rest, schemaVersion: 3 };
}

const STEPS: Record<number, (p: Raw) => Raw> = { 1: v1to2, 2: v2to3 };

export function migrate(raw: unknown): unknown {
  if (!isObj(raw)) return raw;
  let p = raw;
  while (typeof p.schemaVersion === "number" && STEPS[p.schemaVersion]) p = STEPS[p.schemaVersion](p);
  return p;
}
