"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { colorName, colourWords, RULE_COLORS } from "@/core/color-rules";
import type { ColorRule, PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { InfoTip } from "./fields";
import { uid } from "@/logic/ids";
import { actionOf } from "@/logic/keymap";
import type { Mutator } from "@/logic/session";

const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";
const focusSoon = (selector: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());

/** The Calendar: "exams are red" (core/color-rules.ts). Folded until asked for. */
export function ColorRulesPanel({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const rules = inputs.colorRules ?? [];
  const change = (fn: (list: ColorRule[]) => ColorRule[], key?: string) =>
    update((d) => {
      const next = fn(d.colorRules ?? []);
      if (next.length) d.colorRules = next;
      else delete d.colorRules;
    }, key);
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= rules.length) return;
    const id = rules[i].id;
    const at = (document.activeElement as HTMLElement | null)?.getAttribute("aria-label");
    change((list) => {
      const out = [...list];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });
    if (at) focusSoon(`[data-rule="${CSS.escape(id)}"] [aria-label="${CSS.escape(at)}"]`);
  };
  // the next rule's bin has the keys after a delete (else the one before, else Add a rule)
  const remove = (i: number) => {
    const next = rules[i + 1] ?? rules[i - 1];
    change((list) => list.filter((x) => x.id !== rules[i].id));
    focusSoon(next ? `[data-rule="${CSS.escape(next.id)}"] [data-delete]` : "[data-add-rule]");
  };
  return (
    <details className="rounded-md border border-border/70 px-2 py-1 text-xs" data-jump="colours">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Colour rules{rules.length ? ` (${rules.length})` : ""}
      </summary>
      <div className="mt-1 flex flex-col gap-1">
        <p className="flex items-center gap-1 text-muted-foreground">
          Colour what matches, and the days it is on.
          <InfoTip>A kind is an event&apos;s category or kind, or a marker&apos;s (exam, class, meeting). The first rule that matches wins; Alt+Up and Alt+Down reorder. Only colours: planning is unchanged.</InfoTip>
        </p>
        <datalist id="colour-words">
          {colourWords(inputs.events, inputs.markers).map((w) => (
            <option key={w} value={w} />
          ))}
        </datalist>
        {rules.map((r, i) => {
          const set = (p: Partial<ColorRule>, key?: string) => change((list) => list.map((x) => (x.id === r.id ? { ...x, ...p } : x)), key);
          return (
            <div
              key={r.id}
              data-rule={r.id}
              className="flex flex-wrap items-center gap-1"
              onKeyDown={(e) => {
                const a = actionOf(e.nativeEvent, "grid");
                if (a !== "grid-move-up" && a !== "grid-move-down") return;
                e.preventDefault();
                e.stopPropagation();
                move(i, a === "grid-move-up" ? -1 : 1);
              }}
            >
              <select value={r.by} onChange={(e) => set({ by: e.target.value as ColorRule["by"] })} className={input} aria-label="Matched by">
                <option value="kind">Kind</option>
                <option value="title">Title contains</option>
              </select>
              <input
                list={r.by === "kind" ? "colour-words" : undefined}
                defaultValue={r.match}
                key={`${r.id}-${r.match}`}
                onBlur={(e) => e.target.value.trim() && set({ match: e.target.value.trim() })}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.value.trim() && set({ match: e.currentTarget.value.trim() })}
                className={cn(input, "w-32")}
                aria-label="Matches"
              />
              <span className="inline-block size-3 shrink-0 rounded-sm" style={{ background: r.color }} />
              <select value={r.color} onChange={(e) => set({ color: e.target.value })} className={input} aria-label="Colour">
                {!RULE_COLORS.some(([, h]) => h === r.color) && <option value={r.color}>{colorName(r.color)}</option>}
                {RULE_COLORS.map(([n, h]) => (
                  <option key={h} value={h}>
                    {n}
                  </option>
                ))}
              </select>
              <Button size="icon-xs" variant="ghost" aria-label="Earlier rule" title="Wins over the ones below (Alt+Up)" disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp />
              </Button>
              <Button size="icon-xs" variant="ghost" aria-label="Later rule" title="Alt+Down" disabled={i === rules.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown />
              </Button>
              <Button size="icon-xs" variant="ghost" aria-label={`Delete the rule for ${r.match}`} data-delete onClick={() => remove(i)}>
                <Trash2 />
              </Button>
            </div>
          );
        })}
        <Button
          size="xs"
          variant="ghost"
          className="self-start"
          data-add-rule
          onClick={() => {
            const id = uid();
            change((list) => [...list, { id, by: "kind", match: "exam", color: RULE_COLORS[list.length % RULE_COLORS.length][1] }]);
            focusSoon(`[data-rule="${id}"] [aria-label="Matches"]`);
          }}
        >
          <Plus /> Add a rule
        </Button>
      </div>
    </details>
  );
}
