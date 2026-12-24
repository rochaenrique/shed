"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Generator } from "@/core/generate";
import type { PlanInput, Series } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DurationField, InfoTip } from "./fields";
import { addRule, projectSetup, ruleWindow, seriesFor, setCategory, setKindsByWeek, setRuleHours, setRuleKind, setRuleWindow, type ProjectRule } from "@/logic/project-rules";
import { PlaceSelect } from "./places-section";
import type { Mutator } from "@/logic/session";

const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

/**
 * A project's recurring setup as form fields (TODO C): the category of its
 * times, the kinds by week, and rules for what each occurrence generates.
 * Edits the plan directly (one undo step each).
 */
export function ProjectRules({ inputs, project, update }: { inputs: PlanInput; project: string; update: (m: Mutator, key?: string) => void }) {
  const { series, hasEvents, kinds, category } = projectSetup(inputs, project);
  const withSeries = (fn: (s: Series) => void, key?: string) => update((d) => void fn(seriesFor(d, project)), key);

  return (
    <div className="flex flex-col gap-2 text-xs" aria-label={`${project} rules`}>
      <label className="flex items-center gap-1.5 text-muted-foreground">
        Category
        <input
          aria-label="Category"
          placeholder="class, meeting…"
          value={category}
          onChange={(e) => update((d) => setCategory(d, project, e.target.value), `pr-cat-${project}`)}
          className={cn(input, "w-28")}
          disabled={!hasEvents}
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
          onBlur={(e) => withSeries((s) => setKindsByWeek(s, e.target.value))}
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
        const when = ruleWindow(r);
        const setRule = (fn: (x: ProjectRule) => void, key?: string) => withSeries((s) => fn(s.rules[i]), key);
        return (
          <div key={i} className="flex flex-col gap-1 rounded-md border border-border/60 p-1.5" aria-label={`Rule ${i + 1}`}>
            <div className="flex items-center gap-1">
              <select
                aria-label="For which occurrences"
                value={r.kind ?? ""}
                onChange={(e) => setRule((x) => setRuleKind(x, e.target.value))}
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
                onChange={(v) => setRule((x) => setRuleHours(x, v), `pr-h-${project}-${i}`)}
                className="w-20"
              />
              <select aria-label="When" value={when.value} onChange={(e) => setRule((x) => setRuleWindow(x, e.target.value))} className={cn(input, "min-w-0 flex-1")}>
                {when.choices.map((w) => (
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
        onClick={() => withSeries((s) => addRule(s, kinds))}
      >
        <Plus /> Add a rule
      </Button>
    </div>
  );
}
