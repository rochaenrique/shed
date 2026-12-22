import { formatShort } from "@/core/dates";
import type { Work } from "@/core/schema";
import { fieldInfo, fieldProblem, fieldText, readField, TASK_FIELDS, typedField, type TaskField } from "@/core/task-fields";
import type { PaletteCtx } from "./palette-rows";
import type { ListExtra } from "./task-list";

/** The word that starts a field's line ("due fri"). */
const WORD: Record<TaskField, string> = { deadline: "due", start: "start", length: "length", priority: "priority", when: "when", minSession: "min", maxPerDay: "max" };

/**
 * A task's fields as palette rows, for one task (Tab on it, `$`) or several selected ones (`$`), as one Undo. With a
 * value typed ("2h", "due fri", "p2"), `typed` is the row that sets it; `list` is every field with what it is now, and
 * picking one starts its line in the box (`start`: what goes before it there).
 */
export function fieldRows(tasks: Work[], text: string, ctx: PaletteCtx, opts: { group: string; done: () => void; start?: string; fields?: TaskField[] }): { typed: { row: ListExtra; ok: boolean } | null; list: ListExtra[] } {
  const { inputs, today } = ctx;
  const infos = TASK_FIELDS.filter((f) => !opts.fields || opts.fields.includes(f.field));
  const can = (f: TaskField) => tasks.filter((w) => !fieldProblem(f, w, inputs.work));
  const show = (f: TaskField, v: string) => ((f === "deadline" || f === "start") && v ? formatShort(v) : v);
  const now = (f: TaskField) => {
    const values = new Set(can(f).map((w) => fieldText(f, w)));
    return values.size > 1 ? "now different on each" : [...values][0] ? `now ${show(f, [...values][0])}` : "";
  };
  const list = infos
    .filter((f) => can(f.field).length)
    .map(({ field, label, example, hint }): ListExtra => ({
      key: `field-${field}`,
      group: opts.group,
      label: `${label}…`,
      meta: [now(field), `type ${WORD[field]} ${example}`].filter(Boolean).join(" · "),
      onPick: () => {
        if (ctx.setQuery) ctx.setQuery(`${opts.start ?? ""}${WORD[field]} `);
        else ctx.say(hint);
      },
    }));
  const named = typedField(text);
  if (!named?.value || !infos.some((f) => f.field === named.field)) return { typed: null, list };
  const { field, value } = named;
  const { label, hint } = fieldInfo(field);
  const fit = can(field);
  const problem = fit.length ? null : fieldProblem(field, tasks[0], inputs.work);
  // read for each: a date can't follow the task's own
  const reads = fit.map((w) => readField(field, value, { input: inputs, today }, w.id));
  const bad = reads.find((r) => !r.ok);
  const error = problem ?? (bad && !bad.ok ? bad.error : null);
  const r = reads[0];
  if (error !== null || !r?.ok) return { typed: { ok: false, row: { key: `field-${field}`, group: opts.group, label: `${label}: ${value}`, meta: problem ?? hint, onPick: () => ctx.say(error ?? hint) } }, list };
  const what = fit.length > 1 ? `${fit.length} tasks` : `“${fit[0].name}”`;
  const left = tasks.length - fit.length;
  return {
    typed: {
      ok: true,
      row: {
        key: `field-${field}`,
        group: opts.group,
        label: r.said ? `${label}: ${r.said}` : `${label}: none`,
        // one block of it is changed by "+30m" or "until 15:00"
        meta: [field === "length" ? (fit.length > 1 ? "the tasks', not a block's" : "the whole task, not one block") : "", now(field), left ? `${left} left out: they can't have one` : ""].filter(Boolean).join(" · ") || undefined,
        onPick: () => {
          const ids = new Set(fit.map((w) => w.id));
          ctx.update((d) => d.work.forEach((x) => ids.has(x.id) && r.apply(x)));
          ctx.say(r.said ? `${label} of ${what}: ${r.said}.` : `No ${label.toLowerCase()} of its own on ${what} now.`);
          opts.done();
        },
      },
    },
    list,
  };
}
