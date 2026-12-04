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
  return tidyReminders(checklistToReminders(dropRooms(p)));
}

/**
 * A reminder takes no planned time (only its own minutes), so a length left
 * from when it was a planned task goes; and a repeating one that ends the day
 * it starts (a task's due date carried over as "until") repeats with no end.
 */
function tidyReminders(p: Raw): Raw {
  if (!Array.isArray(p.work) || !p.work.some((w) => isObj(w) && isObj(w.reminder))) return p;
  const work = p.work.map((w) => {
    if (!isObj(w) || !isObj(w.reminder)) return w;
    const d = w.demand;
    let out = w;
    if (!isObj(d) || d.kind !== "fixed" || d.hours !== 0) out = { ...out, demand: { kind: "fixed", hours: 0 } };
    if (isObj(out.repeat) && typeof out.deadline === "string" && out.deadline === out.start) {
      const { deadline: _d, ...rest } = out;
      void _d;
      out = rest;
    }
    return out;
  });
  return { ...p, work };
}

/**
 * The daily checklist became reminders: each item is a task marked as a
 * reminder, repeating on its weekdays, with its minutes. It keeps its id,
 * so the ticks already in the log still count.
 */
function checklistToReminders(p: Raw): Raw {
  if (!Array.isArray(p.checklist) || p.checklist.length === 0) return p;
  const work = Array.isArray(p.work) ? [...p.work] : [];
  const taken = new Set(work.map((w) => (isObj(w) ? w.id : undefined)));
  for (const c of p.checklist) {
    if (!isObj(c) || typeof c.id !== "string") continue;
    const weekdays = Array.isArray(c.weekdays) && c.weekdays.length ? c.weekdays : [0, 1, 2, 3, 4, 5, 6];
    const minutes = typeof c.minutes === "number" && c.minutes > 0 ? Math.round(c.minutes) : undefined;
    work.push({
      id: taken.has(c.id) ? `check-${c.id}` : c.id,
      name: typeof c.title === "string" && c.title.trim() ? c.title : "Reminder",
      color: "#a3a3a3",
      demand: { kind: "fixed", hours: 0 },
      reminder: minutes ? { minutes } : {},
      repeat: { every: 7, window: 0, weekdays },
      ...(typeof c.from === "string" && { start: c.from }),
      ...(typeof c.to === "string" && { deadline: c.to }),
    });
  }
  return { ...p, work, checklist: [] };
}

/**
 * Rooms are gone (places only): an event whose place was a room listed under
 * a place now says that place; the places lose their room lists.
 */
function dropRooms(p: Raw): Raw {
  if (!Array.isArray(p.places) || !p.places.some((x) => isObj(x) && Array.isArray(x.rooms))) return p;
  const roomOf = new Map<string, string>();
  for (const pl of p.places) if (isObj(pl) && Array.isArray(pl.rooms)) for (const r of pl.rooms) if (typeof r === "string") roomOf.set(r.trim().toLowerCase(), String(pl.name));
  const events = Array.isArray(p.events)
    ? p.events.map((e) => (isObj(e) && typeof e.place === "string" && roomOf.has(e.place.trim().toLowerCase()) ? { ...e, place: roomOf.get(e.place.trim().toLowerCase()) } : e))
    : p.events;
  const places = p.places.map((pl) => (isObj(pl) ? (({ rooms: _r, ...rest }) => (void _r, rest))(pl) : pl));
  return { ...p, places, ...(events !== undefined && { events }) };
}
