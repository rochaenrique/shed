"use client";

import { FileText, Home, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parsePlacesText, placeOf, placesToText, travelMinutes } from "@/core/places";
import type { PlanInput } from "@/core/schema";
import { DurationField, SectionTitle } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "./use-planner";

type Place = NonNullable<PlanInput["places"]>[number];

/**
 * Places (core/places.ts): where things happen and how long it takes to get
 * between them. With them set, each day starts and ends at home and shed adds
 * the commutes between events at different places.
 */
export function PlacesSection({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [asText, setAsText] = useState(false);
  const places = inputs.places ?? [];
  const setPlaces = (fn: (ps: Place[], d: PlanInput) => void, key?: string) =>
    update((d) => {
      const ps = d.places ?? [];
      fn(ps, d);
      if (ps.length) d.places = ps;
      else {
        delete d.places;
        delete d.travel;
      }
    }, key);
  const rename = (from: string, to: string) =>
    setPlaces((ps, d) => {
      const p = ps.find((x) => x.name === from);
      if (!p) return;
      p.name = to;
      for (const t of d.travel ?? []) {
        if (t.a === from) t.a = to;
        if (t.b === from) t.b = to;
      }
      for (const e of d.events) if (e.place === from) e.place = to;
    }, `pl-name-${from}`);
  const setTravel = (a: string, b: string, minutes: number | null) =>
    update((d) => {
      const list = (d.travel ?? []).filter((t) => !((t.a === a && t.b === b) || (t.a === b && t.b === a)));
      if (minutes !== null) list.push({ a, b, minutes });
      if (list.length) d.travel = list;
      else delete d.travel;
    }, `tr-${a}-${b}`);
  const pairs = places.flatMap((p, i) => places.slice(i + 1).map((q) => [p.name, q.name] as const));

  return (
    <section className="flex flex-col gap-2" data-jump="places">
      <SectionTitle
        info={"Where things happen and how long it takes to get between them. With places set, each day starts and ends at home, and shed adds the commute between events at different places (pick a place on an event, or a project's usual place). Lunch at home then waits until you're back."}
        action={
          <div className="flex gap-1">
            <Button size="xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} onClick={() => setAsText((v) => !v)} title="View and edit places as text">
              <FileText /> Text
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setAsText(false);
                setPlaces((ps) => {
                  const name = ps.length === 0 ? "home" : `place ${ps.length + 1}`;
                  ps.push({ name, ...(ps.length === 0 && { home: true }) });
                });
              }}
            >
              <Plus /> Add
            </Button>
          </div>
        }
      >
        Places
      </SectionTitle>
      {asText ? (
        <TextSource
          label="Places as text"
          rows={4}
          source={placesToText(inputs)}
          parse={parsePlacesText}
          toText={(v) => placesToText(v)}
          onValid={(v) =>
            update((d) => {
              if (v.places.length) d.places = v.places;
              else delete d.places;
              if (v.travel.length) d.travel = v.travel;
              else delete d.travel;
            }, "text-places")
          }
          hint={
            <>
              One place per line: <code>home (home)</code>, <code>uni</code>. Travel times: <code>uni - home: 1h</code>.
            </>
          }
        />
      ) : (
        <>
          {places.length === 0 && <p className="text-xs text-muted-foreground">Add home, then the places you go to (uni, work, the gym) and how long it takes to get there.</p>}
          {places.map((p) => (
            <div key={p.name} className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={p.home ? `${p.name} is home` : `Make ${p.name} home`}
                title={p.home ? "Home: where each day starts and ends" : "Make this home"}
                onClick={() => setPlaces((ps) => ps.forEach((x) => (x.home = x.name === p.name || undefined)))}
                className={p.home ? "text-emerald-300" : "text-muted-foreground/50 hover:text-foreground"}
              >
                <Home className="size-3.5" />
              </button>
              <Input className="h-7 min-w-0 flex-1 px-2 text-sm" defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && rename(p.name, e.target.value.trim())} aria-label="Place" />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete ${p.name}`}
                onClick={() =>
                  setPlaces((ps, d) => {
                    ps.splice(
                      ps.findIndex((y) => y.name === p.name),
                      1,
                    );
                    d.travel = (d.travel ?? []).filter((t) => t.a !== p.name && t.b !== p.name);
                  })
                }
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {pairs.length > 0 && (
            <>
              <span className="text-xs font-medium text-muted-foreground">Travel times</span>
              {pairs.map(([a, b]) => {
                const m = travelMinutes(inputs, a, b);
                return (
                  <div key={`${a}|${b}`} className="flex items-center gap-1.5 text-xs">
                    <span className="min-w-0 flex-1 truncate">
                      {a} ↔ {b}
                    </span>
                    {m === undefined ? (
                      <button type="button" onClick={() => setTravel(a, b, 30)} className="h-7 rounded-md border border-dashed border-border px-2 text-muted-foreground hover:text-foreground" aria-label={`Set travel time ${a} to ${b}`}>
                        not set
                      </button>
                    ) : (
                      <>
                        <DurationField unit="m" value={m} onChange={(v) => setTravel(a, b, Math.round(v))} min={0} max={600} presets={[10, 15, 30, 45, 60, 90]} className="w-20" aria-label={`Travel time ${a} to ${b}`} />
                        <button type="button" onClick={() => setTravel(a, b, null)} className="text-[11px] text-muted-foreground hover:text-foreground" aria-label={`Clear travel time ${a} to ${b}`}>
                          clear
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Where an event is: one of the plan's places, or (empty) its project's usual
 * place. A value that isn't a place (from before places, like a room) shows as
 * such, with a way to make it one.
 */
export function PlaceSelect({
  inputs,
  value,
  onChange,
  project,
  update,
  className,
}: {
  inputs: PlanInput;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  /** the event's project, for "its usual place" */
  project?: string;
  update?: (m: Mutator, key?: string) => void;
  className?: string;
}) {
  const places = inputs.places ?? [];
  const usual = project ? placeOf(inputs, (inputs.series ?? []).find((s) => s.project === project)?.place) : undefined;
  const known = !value || !!placeOf(inputs, value);
  return (
    <span className="inline-flex items-center gap-1">
      <select
        value={known ? (placeOf(inputs, value) ?? "") : `?${value}`}
        onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value.replace(/^\?/, ""))}
        className={className ?? "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground"}
        aria-label="Place"
        title="Where it happens: commutes are counted from it"
      >
        <option value="">{project ? (usual ? `at ${usual} (project's)` : "no place") : "no place"}</option>
        {places.map((p) => (
          <option key={p.name} value={p.name}>
            at {p.name}
          </option>
        ))}
        {!known && <option value={`?${value}`}>{value} (not a place)</option>}
      </select>
      {!known && update && (
        <button
          type="button"
          className="text-[11px] text-amber-300 underline"
          title="Add it to your places (then set its travel times)"
          onClick={() => update((d) => void (d.places = [...(d.places ?? []), { name: value!.trim(), ...(!(d.places ?? []).length && { home: true }) }]))}
        >
          add as place
        </button>
      )}
    </span>
  );
}
