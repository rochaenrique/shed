"use client";

import { FileText, Home, Plus, Trash2 } from "lucide-react";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PlanInput } from "@/core/schema";
import { DurationField, SectionTitle } from "./fields";
import { TextSource } from "./text-source";
import { addPlace, addPlaceNamed, makeHome, placeField, placeLoss, placesText, readPlaces, removePlace, renamePlace, setCommuteWork, setPlaces, setTravel, travelRows } from "@/logic/places";
import { confirmIt } from "@/logic/questions";
import type { Mutator } from "@/logic/session";

/**
 * Places (core/places.ts): where things happen and how long it takes to get
 * between them. With them set, each day starts and ends at home and shed adds
 * the commutes between events at different places.
 */
export function PlacesSection({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [asText, setAsText] = useState(false);
  const places = inputs.places ?? [];
  const rename = (from: string, to: string) => update((d) => renamePlace(d, from, to), `pl-name-${from}`);
  const travel = (a: string, b: string, minutes: number | null) => update((d) => setTravel(d, a, b, minutes), `tr-${a}-${b}`);
  const work = (from: string, to: string, minutes: number | null) => update((d) => setCommuteWork(d, from, to, minutes), `cw-${from}-${to}`);
  // nothing there: it just goes (Undo brings it back)
  const remove = async (name: string) => {
    const loss = placeLoss(inputs, name);
    if (!loss || (await confirmIt({ ...loss, ok: "Remove", danger: true }))) update((d) => removePlace(d, name));
  };
  const trips = travelRows(inputs);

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
                update(addPlace);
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
          source={placesText(inputs)}
          parse={readPlaces}
          toText={placesText}
          onValid={(v) => update((d) => setPlaces(d, v), "text-places")}
          hint={
            <>
              One place per line: <code>home (home)</code>, <code>uni</code>. Travel times: <code>uni - home: 1h</code>. Work you can do on a commute: <code>uni -&gt; home: work 30m</code> (one way), or <code>uni - home: 1h, work 30m</code> (both); tasks say <code>at: uni - home</code> to be done there.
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
                onClick={() => update((d) => makeHome(d, p.name))}
                className={p.home ? "text-emerald-300" : "text-muted-foreground/50 hover:text-foreground"}
              >
                <Home className="size-3.5" />
              </button>
              <Input className="h-7 min-w-0 flex-1 px-2 text-sm" defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && rename(p.name, e.target.value.trim())} aria-label="Place" />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete ${p.name}`}
                onClick={() => void remove(p.name)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {trips.length > 0 && (
            <>
              <span className="text-xs font-medium text-muted-foreground">Travel times</span>
              {trips.map(({ a, b, minutes: m, ways }) => {
                return (
                  <Fragment key={`${a}|${b}`}>
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="min-w-0 flex-1 truncate">
                      {a} ↔ {b}
                    </span>
                    {m === undefined ? (
                      <button type="button" onClick={() => travel(a, b, 30)} className="h-7 rounded-md border border-dashed border-border px-2 text-muted-foreground hover:text-foreground" aria-label={`Set travel time ${a} to ${b}`}>
                        not set
                      </button>
                    ) : (
                      <>
                        <DurationField unit="m" value={m} onChange={(v) => travel(a, b, Math.round(v))} min={0} max={600} presets={[10, 15, 30, 45, 60, 90]} className="w-20" aria-label={`Travel time ${a} to ${b}`} />
                        <button type="button" onClick={() => travel(a, b, null)} className="text-[11px] text-muted-foreground hover:text-foreground" aria-label={`Clear travel time ${a} to ${b}`}>
                          clear
                        </button>
                      </>
                    )}
                  </div>
                  {!!m && (
                    <div className="flex flex-wrap items-center gap-1.5 pl-3 text-[11px] text-muted-foreground">
                      <span title="How much of the trip you can really work (reading on the train). Only tasks you allow on that commute (their At field) get it.">work on the way</span>
                      {ways.map(({ from, to, work: wm }) => {
                        return (
                          <span key={`${from}>${to}`} className="flex items-center gap-1">
                            {from} → {to}
                            {wm > 0 ? (
                              <>
                                <DurationField unit="m" value={wm} onChange={(v) => work(from, to, Math.min(m, Math.round(v)))} min={0} max={m} presets={[15, 30, 45, 60]} className="w-16" aria-label={`Work on the way ${from} to ${to}`} />
                                <button type="button" onClick={() => work(from, to, null)} className="hover:text-foreground" aria-label={`No work on the way ${from} to ${to}`}>
                                  none
                                </button>
                              </>
                            ) : (
                              <button type="button" onClick={() => work(from, to, Math.min(m, 30))} className="rounded-md border border-dashed border-border px-1.5 hover:text-foreground" aria-label={`Set work on the way ${from} to ${to}`}>
                                none
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  </Fragment>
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
  const { usual, known, place } = placeField(inputs, value, project);
  return (
    <span className="inline-flex items-center gap-1">
      <select
        value={known ? (place ?? "") : `?${value}`}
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
          onClick={() => update((d) => addPlaceNamed(d, value!))}
        >
          add as place
        </button>
      )}
    </span>
  );
}
