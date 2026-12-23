import { formatShort } from "@/core/dates";
import { setDay } from "@/core/date-ref";
import { withTime } from "@/core/due-time";
import { refChoices } from "@/core/ref-choices";
import type { Work } from "@/core/schema";
import { fieldInfo, fieldProblem, fieldText, readField, TASK_FIELDS, typedField, type TaskField } from "@/core/task-fields";
import type { PaletteCtx } from "./palette-rows";
import type { ListExtra } from "./task-list";

/** The word that starts a field's line ("due fri"). */
const WORD: Record<TaskField, string> = { deadline: "due", start: "start", length: "length", priority: "priority", when: "when", minSession: "min", maxPerDay: "max" };

/**
 * A task's fields as palette rows, for one task (Tab on it, `$`) or several selected ones (`$`), as one Undo. With a
 * value typed ("2h", "due fri", "p2"), `typed` is the row that sets it; `list` is every field with what it is now, and
 * picking one starts its line in the box (`start`: what goes before it there). `names`: for a deadline or start, the
 * exams, events, markers and tasks it could follow by what is typed ("due the day before cal"; "due" alone: what
 * comes next): Enter follows one, Tab only fills in its name.
 */
export function fieldRows(tasks: Work[], text: string, ctx: PaletteCtx, opts: { group: string; done: () => void; start?: string; fields?: TaskField[] }): { typed: { row: ListExtra; ok: boolean } | null; names: ListExtra[]; list: ListExtra[] } {
  const { inputs, today } = ctx;
  const infos = TASK_FIELDS.filter((f) => !opts.fields || opts.fields.includes(f.field));
  const can = (f: TaskField) => tasks.filter((w) => !fieldProblem(f, w, inputs.work));
  const show = (f: TaskField, v: string) => ((f === "deadline" || f === "start") && v ? withTime(formatShort(v.slice(0, 10)), v.slice(11)) : v);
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
  if (!named || !infos.some((f) => f.field === named.field)) return { typed: null, names: [], list };
  const { field, value } = named;
  const { label, hint } = fieldInfo(field);
  const fit = can(field);
  const who = fit.length > 1 ? `${fit.length} tasks` : `“${fit[0]?.name}”`;
  const set = (apply: (w: Work) => void) => {
    const ids = new Set(fit.map((w) => w.id));
    ctx.update((d) => d.work.forEach((x) => ids.has(x.id) && apply(x)));
  };
  const day = field === "deadline" || field === "start" ? field : null;
  const choices = day && fit.length ? refChoices(value, { input: inputs, today, field: day, ids: fit.map((w) => w.id) }) : { list: [] };
  const names = choices.list.map((c): { id: string; name: string; on?: string; row: ListExtra } => {
    const on = withTime(formatShort(c.date), c.time);
    return {
      id: `${c.kind}:${c.id}`,
      name: c.name,
      on: c.ref.on,
      row: {
        key: `name-${c.kind}-${c.id}${c.ref.on ? `-${c.ref.on}` : ""}`,
        group: `${label}: follow one of these`,
        label: `${c.name} · ${withTime(formatShort(c.at), c.atTime)} → ${field === "deadline" ? "due" : "starts"} ${on}`,
        meta: c.what,
        ...(ctx.setQuery && { complete: () => ctx.setQuery!(`${opts.start ?? ""}${text.slice(0, text.length - value.length).trimEnd()} ${c.text}`) }),
        onPick: () => {
          set((w) => setDay(w, day!, c.date, c.ref, c.time));
          ctx.say(`${label} of ${who}: ${on}, following ${c.name}.`);
          opts.done();
        },
      },
    };
  });
  if (!value) return { typed: null, names: names.map((n) => n.row), list };
  const problem = fit.length ? null : fieldProblem(field, tasks[0], inputs.work);
  // read for each: a date can't follow the task's own
  const reads = fit.map((w) => readField(field, value, { input: inputs, today }, w.id));
  const bad = reads.find((r) => !r.ok);
  const error = problem ?? (bad && !bad.ok ? bad.error : null);
  const r = reads[0];
  if (error !== null || !r?.ok) return { typed: { ok: false, row: { key: `field-${field}`, group: opts.group, label: `${label}: ${value}`, meta: problem ?? (choices.none ? `nothing is called “${choices.none}”: no event, marker or task` : hint), onPick: () => ctx.say(error ?? hint) } }, names: names.map((n) => n.row), list };
  const left = tasks.length - fit.length;
  // the thing it already reads as isn't listed again: its whole name typed keeps the row that says what is set, a part of it the one with the name
  // (a class and the midterm in its place are two rows of one event)
  const alike = r.ref ? names.filter((n) => n.id === `${r.ref!.kind}:${r.ref!.id}` && (!r.ref!.on || n.on === r.ref!.on)) : [];
  const same = alike.find((n) => value.toLowerCase().includes(n.name.toLowerCase())) ?? alike[0];
  const whole = !!same && value.toLowerCase().includes(same.name.toLowerCase());
  // (one that repeats: both, as the whole name follows its next one, whichever that is, and the row this one)
  const rolls = whole && r.ref?.kind === "event" && !r.ref.on && !!same.on;
  const others = names.filter((n) => !whole || rolls || n !== same).map((n) => n.row);
  if (same && !whole) return { typed: null, names: others, list };
  return {
    names: others,
    typed: {
      ok: true,
      row: {
        key: `field-${field}`,
        group: opts.group,
        label: r.said ? `${label}: ${r.said}` : `${label}: none`,
        // one block of it is changed by "+30m" or "until 15:00"
        meta: [rolls ? "always its next one" : "", field === "length" ? (fit.length > 1 ? "the tasks', not a block's" : "the whole task, not one block") : "", now(field), left ? `${left} left out: they can't have one` : ""].filter(Boolean).join(" · ") || undefined,
        onPick: () => {
          set(r.apply);
          ctx.say(r.said ? `${label} of ${who}: ${r.said}.` : `No ${label.toLowerCase()} of its own on ${who} now.`);
          opts.done();
        },
      },
    },
    list,
  };
}
