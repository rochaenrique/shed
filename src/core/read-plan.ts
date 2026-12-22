import { migrate } from "./migrate";
import { PlanInputSchema, SCHEMA_VERSION, type PlanInput } from "./schema";

/**
 * Reads a stored plan (a synced version, a file): checked and migrated by the schema, keeping the fields this
 * build doesn't know. The desktop and the phone are different builds and share plans by sync; the schema alone
 * drops what it doesn't list, so an edit on the older one would come back without the newer one's fields.
 */
export function readPlanInput(raw: unknown): { ok: true; value: PlanInput } | { ok: false; error: string } {
  const m = migrate(raw);
  const r = PlanInputSchema.safeParse(m);
  if (!r.success) return { ok: false, error: `${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}` };
  // only within one format version: another version's extra fields may mean something else
  if (isObj(m) && m.schemaVersion === SCHEMA_VERSION) keepUnknown(m, r.data);
  return { ok: true, value: r.data };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Puts back into `read` (freshly parsed, so its own copy) what the schema left out of `raw`. */
function keepUnknown(raw: unknown, read: unknown): void {
  if (Array.isArray(raw) && Array.isArray(read)) {
    if (raw.length === read.length) raw.forEach((x, i) => keepUnknown(x, read[i]));
  } else if (isObj(raw) && isObj(read)) {
    for (const k of Object.keys(raw)) {
      if (k === "__proto__") continue;
      if (!Object.hasOwn(read, k)) {
        if (raw[k] !== undefined) read[k] = structuredClone(raw[k]);
      } else keepUnknown(raw[k], read[k]);
    }
  }
}
