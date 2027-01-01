import { eventProject, markerProject, reminderProject, setProjectLink } from "@/core/project-link";
import type { PlanInput } from "@/core/schema";
import { projectsOf } from "./task-facts";
import { routineRows } from "./routines";
import { editEvent, setEventPlace } from "./setup-events";
import { categoriesOfEvents } from "./setup-lists";
import { daysBeforeText, editMarker, KINDS_OF_MARKER, readDays, remindBefore } from "./setup-markers";

/**
 * What several picked rows of the Setup lists can be given together (docs/rows-everywhere.md): the fields all of them
 * have. Each says what they have now, and gives one value to all of them as one edit.
 */

export interface RowRef {
  kind: "event" | "marker" | "reminder" | "range";
  id: string;
}
export interface ManyField {
  id: string;
  label: string;
  /** what all of them have ("" is none); null: not the same */
  value: string | null;
  /** to choose from; without them it is typed */
  options?: { value: string; label: string }[];
  /** offered while typing */
  suggest?: string[];
  placeholder?: string;
  /** why what was typed can't be given */
  wrong?: (value: string) => string | null;
  give: (d: PlanInput, value: string) => void;
}

interface Field extends Omit<ManyField, "value" | "give"> {
  of: (id: string) => string;
  set: (d: PlanInput, id: string, value: string) => void;
}

function fieldsOf(inputs: PlanInput, kind: RowRef["kind"]): Field[] {
  const project = (of: Field["of"], link: "event" | "marker" | "reminder"): Field => ({
    id: "project",
    label: "Project",
    options: [{ value: "", label: "no project" }, ...projectsOf(inputs.work).map((p) => ({ value: p.id, label: p.name }))],
    of,
    set: (d, id, v) => void setProjectLink(d, { kind: link, id }, v || null),
  });
  /** The days before that something reminds; `on`: the marker or the task it counts back from. */
  const remind = (on: (id: string) => string | undefined): Field => ({
    id: "remind",
    label: "Remind, days before",
    placeholder: "7, 1",
    wrong: (v) => (readDays(v).length || !v.trim() ? null : "Days before, like 7, 1."),
    of: (id) => daysBeforeText(inputs.reminders.find((r) => r.on === on(id))?.offsets ?? []),
    set: (d, id, v) => {
      const to = on(id);
      if (to) remindBefore(d, to, readDays(v));
    },
  });
  if (kind === "event") {
    const of = (id: string) => inputs.events.find((e) => e.id === id)!;
    const places = (inputs.places ?? []).map((p) => p.name);
    return [
      { id: "category", label: "Category", placeholder: "class", suggest: categoriesOfEvents(inputs), of: (id) => of(id).category, set: (d, id, v) => editEvent(d, id, (x) => void (x.category = v.trim())) },
      project((id) => eventProject(inputs, of(id))?.id ?? "", "event"),
      ...(places.length ? [{ id: "place", label: "Place", options: [{ value: "", label: "as its project" }, ...places.map((p) => ({ value: p, label: p }))], of: (id: string) => of(id).place ?? "", set: (d: PlanInput, id: string, v: string) => editEvent(d, id, (x) => setEventPlace(x, v)) }] : []),
    ];
  }
  if (kind === "marker") {
    const of = (id: string) => inputs.markers.find((m) => m.id === id)!;
    return [
      { id: "kind", label: "Kind", options: KINDS_OF_MARKER.map((k) => ({ value: k, label: k })), of: (id) => of(id).kind, set: (d, id, v) => editMarker(d, id, (x) => void (x.kind = v as typeof x.kind)) },
      project((id) => markerProject(inputs, of(id))?.id ?? "", "marker"),
      remind((id) => id),
    ];
  }
  if (kind === "reminder") {
    const of = (id: string) => inputs.reminders.find((r) => r.id === id)!;
    return [project((id) => reminderProject(inputs, of(id))?.id ?? "", "reminder"), remind((id) => inputs.reminders.find((r) => r.id === id)?.on)];
  }
  return [
    {
      id: "routine",
      label: "Follows",
      options: routineRows(inputs).map((r) => ({ value: r.id, label: r.name })),
      of: (id) => inputs.ranges!.find((g) => g.id === id)!.routine,
      set: (d, id, v) => d.ranges?.forEach((g) => g.id === id && (g.routine = v)),
    },
  ];
}

/** The fields every one of these has. `rows`: with an undefined for one that can only be deleted with the others. */
export function manyFields(inputs: PlanInput, rows: (RowRef | undefined)[]): ManyField[] {
  if (!rows.length || rows.some((r) => !r)) return [];
  const refs = rows as RowRef[];
  const by = new Map([...new Set(refs.map((r) => r.kind))].map((k) => [k, fieldsOf(inputs, k)]));
  const field = (r: RowRef, id: string) => by.get(r.kind)!.find((f) => f.id === id);
  return by
    .get(refs[0].kind)!
    .filter((f) => refs.every((r) => field(r, f.id)))
    .map(({ of: _of, set: _set, ...f }) => {
      void _of;
      void _set;
      const now = new Set(refs.map((r) => field(r, f.id)!.of(r.id)));
      return { ...f, value: now.size === 1 ? [...now][0] : null, give: (d: PlanInput, v: string) => refs.forEach((r) => field(r, f.id)!.set(d, r.id, v)) };
    });
}
