"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { windowToText, type Generator } from "@/core/generate";
import type { PlanInput, Series } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DurationField, InfoTip } from "./fields";
import { uid } from "@/logic/ids";
import { PlaceSelect } from "./places-section";
import type { Mutator } from "@/logic/session";

/** A rule's window as one choice; anything else keeps its own text as "custom". */
const WINDOWS: { key: string; label: string; set: Pick<Generator, "from" | "to" | "until"> }[] = [
  { key: "before1", label: "the day before", set: { from: -1, to: -1, until: undefined } },
  { key: "before3", label: "within 3 days before", set: { from: -3, to: -1, until: undefined } },
  { key: "same", label: "the same day", set: { from: 0, to: 0, until: undefined } },
  { key: "after1", label: "the day after", set: { from: 1, to: 1, until: undefined } },
  { key: "after2", label: "within 2 days after", set: { from: 0, to: 2, until: undefined } },
  { key: "after7", label: "within a week after", set: { from: 0, to: 7, until: undefined } },
  { key: "untilSame", label: "until the next of this kind", set: { from: 0, to: 7, until: { kind: "*" } } },
  { key: "untilAny", label: "until the next one", set: { from: 0, to: 7, until: {} } },
  { key: "dueSame", label: "after, due at the next of this kind", set: { from: 0, to: 7, until: { kind: "*", on: true } } },
  { key: "dueAny", label: "after, due at the next one", set: { from: 0, to: 7, until: { on: true } } },
];

function windowKey(g: Generator, kind: string | undefined): string {
  if (g.until) {
    const same = g.until.kind !== undefined && g.until.kind === kind;
    if (g.until.kind !== undefined && !same) return "custom";
    return `${g.until.on ? "due" : "until"}${same ? "Same" : "Any"}`;
  }
  return WINDOWS.find((w) => !w.set.until && w.set.from === g.from && w.set.to === g.to)?.key ?? "custom";
}

function applyWindow(g: Generator, key: string, kind: string | undefined): Generator {
  const w = WINDOWS.find((x) => x.key === key);
  if (!w) return g;
  const next: Generator = { ...g, from: w.set.from, to: w.set.to };
  delete next.until;
  if (w.set.until) {
    const k = w.set.until.kind === "*" ? kind : undefined;
    next.until = { ...(k && { kind: k }), ...(w.set.until.on && { on: true }) };
  }
  return next;
}

const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

/**
 * A project's recurring setup as form fields (TODO C): the category of its
 * times, the kinds by week, and rules for what each occurrence generates.
 * Edits the plan directly (one undo step each).
 */
export function ProjectRules({ inputs, project, update }: { inputs: PlanInput; project: string; update: (m: Mutator, key?: string) => void }) {
  const series = inputs.series.find((s) => s.project === project);
  const mine = inputs.events.filter((e) => e.project === project);
  const kinds = [
    ...new Set([...(series?.byPosition ?? []), ...mine.map((e) => e.kind).filter((k): k is string => !!k), ...(series?.rules ?? []).map((r) => r.kind).filter((k): k is string => !!k)]),
  ];
  const category = mine.length && mine.every((e) => e.category === mine[0].category) ? mine[0].category : "";
  const withSeries = (fn: (s: Series) => void, key?: string) =>
    update((d) => {
      let s = d.series.find((x) => x.project === project);
      if (!s) {
        s = { id: uid(), project, rules: [] };
        d.series.push(s);
      }
      fn(s);
    }, key);

  return (
    <div className="flex flex-col gap-2 text-xs" aria-label={`${project} rules`}>
      <label className="flex items-center gap-1.5 text-muted-foreground">
        Category
        <input
          aria-label="Category"
          placeholder="class, meeting…"
          value={category}
          onChange={(e) => update((d) => d.events.filter((x) => x.project === project).forEach((x) => (x.category = e.target.value.trim())), `pr-cat-${project}`)}
          className={cn(input, "w-28")}
          disabled={mine.length === 0}
        />
        <InfoTip>Holidays cancel events by category (“no class”), so give all of a course&apos;s times the same one.</InfoTip>
      </label>
      <label className="flex items-center gap-1.5 text-muted-foreground">
        Kinds by week
        <input
          aria-label="Kinds by week"
          placeholder="theory, lab"
          defaultValue={(series?.byPosition ?? []).join(", ")}
          key={`${project}|${(series?.byPosition ?? []).join()}`}
          onBlur={(e) =>
            withSeries((s) => {
              const k = e.target.value
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean);
              if (k.length) s.byPosition = k;
              else delete s.byPosition;
            })
          }
          className={cn(input, "flex-1")}
        />
        <InfoTip>The 1st, 2nd… time of each week is this kind (it wins over the kind on each time). Leave empty to use each time&apos;s own kind.</InfoTip>
      </label>

      {(inputs.places?.length ?? 0) > 0 && (
        <label className="flex items-center gap-1.5 text-muted-foreground">
          Usually at
          <PlaceSelect
            inputs={inputs}
            value={series?.place}
            onChange={(v) =>
              withSeries((s) => {
                if (v) s.place = v;
                else delete s.place;
              })
            }
          />
          <InfoTip>Where this project&apos;s events are unless one says otherwise: commutes are counted from it.</InfoTip>
        </label>
      )}
      <label className="flex items-center gap-1.5 text-muted-foreground">
        Generated names
        <select
            aria-label="Names of its copies"
            value={series?.generatedNames ?? ""}
            onChange={(e) => withSeries((s) => {
                const v = e.target.value as "date" | "week" | "weekdates" | "none" | "";
                if (v) s.generatedNames = v;
                else delete s.generatedNames;
              })}
            className="h-7 rounded-md border border-input bg-input/30 px-1.5 text-xs text-foreground"
            title="How each copy shows its date after the ↻"
          >
            <option value="">names: plan default</option>
            <option value="date">names: ↻ Tue Dec 8</option>
            <option value="week">names: ↻ W50</option>
            <option value="weekdates">names: ↻ 7–13/12</option>
            <option value="none">names: ↻ only</option>
          </select>
      </label>
      <span className="text-muted-foreground">Each occurrence makes</span>
      {(series?.rules ?? []).length === 0 && <p className="text-[11px] text-muted-foreground">Nothing yet.</p>}
      {(series?.rules ?? []).map((r, i) => {
        const g = r.generates;
        const wk = windowKey(g, r.kind);
        const setRule = (fn: (x: { kind?: string; generates: Generator }) => void, key?: string) => withSeries((s) => fn(s.rules[i]), key);
        return (
          <div key={i} className="flex flex-col gap-1 rounded-md border border-border/60 p-1.5" aria-label={`Rule ${i + 1}`}>
            <div className="flex items-center gap-1">
              <select
                aria-label="For which occurrences"
                value={r.kind ?? ""}
                onChange={(e) =>
                  setRule((x) => {
                    const was = windowKey(x.generates, x.kind);
                    if (e.target.value) x.kind = e.target.value;
                    else delete x.kind;
                    x.generates = applyWindow(x.generates, was, x.kind);
                  })
                }
                className={input}
              >
                <option value="">each one</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    each {k}
                  </option>
                ))}
              </select>
              <input aria-label="Task" value={g.name} placeholder="task (prep, review…)" onChange={(e) => setRule((x) => (x.generates.name = e.target.value), `pr-name-${project}-${i}`)} className={cn(input, "min-w-0 flex-1")} />
              <Button size="icon-xs" variant="ghost" aria-label={`Delete rule ${g.name}`} className="hover:text-red-300" onClick={() => withSeries((s) => s.rules.splice(i, 1))}>
                <Trash2 />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <DurationField
                aria-label="How long"
                value={g.hours}
                min={0}
                onChange={(v) =>
                  setRule((x) => {
                    x.generates.hours = v;
                    delete x.generates.min;
                    delete x.generates.max;
                  }, `pr-h-${project}-${i}`)
                }
                className="w-20"
              />
              <select aria-label="When" value={wk} onChange={(e) => setRule((x) => (x.generates = applyWindow(x.generates, e.target.value, x.kind)))} className={cn(input, "min-w-0 flex-1")}>
                {wk === "custom" && <option value="custom">{g.until ? `until next ${g.until.kind}` : windowToText(g.from, g.to)}</option>}
                {WINDOWS.filter((w) => r.kind || !w.key.endsWith("Same")).map((w) => (
                  <option key={w.key} value={w.key}>
                    {w.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Time of day"
                value={g.when ?? ""}
                onChange={(e) =>
                  setRule((x) => {
                    if (e.target.value) x.generates.when = e.target.value as Generator["when"];
                    else delete x.generates.when;
                  })
                }
                className={input}
              >
                <option value="">any time</option>
                <option value="morning">morning</option>
                <option value="afternoon">afternoon</option>
                <option value="evening">evening</option>
              </select>
            </div>
          </div>
        );
      })}
      <Button
        size="xs"
        variant="outline"
        className="self-start"
        onClick={() => withSeries((s) => s.rules.push({ ...(kinds.length === 1 && { kind: kinds[0] }), generates: { name: "review", hours: 0.5, from: 0, to: 2 } }))}
      >
        <Plus /> Add a rule
      </Button>
    </div>
  );
}
