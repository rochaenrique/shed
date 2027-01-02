"use client";

import { Popover } from "@base-ui/react/popover";
import { Ban, ChevronDown, Shuffle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ANIMATIONS, type AnimationId } from "@/logic/drawings";

const tile = "flex flex-col items-center gap-1 rounded-md border border-transparent p-1 text-center text-[11px] leading-tight outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring";
const square = "flex aspect-square w-full items-center justify-center overflow-hidden rounded bg-muted/50";

/** One picture of each, to pick from; the first is what the place has besides them. */
export function PictureTiles({ label, value, first, onPick }: { label: string; value: string | null; first: { id: string; name: string; title: string; icon: "none" | "random" }[]; onPick: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-4 gap-0.5" data-roving>
      {ANIMATIONS.map((a) => (
        <button key={a.id} type="button" role="radio" aria-checked={value === a.id} aria-label={a.name} title={a.about} onClick={() => onPick(a.id)} className={cn(tile, value === a.id && "border-sky-400/70 bg-muted/60")}>
          <span className={square}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small file of the app itself */}
            <img src={`/drawings/${a.id}.webp`} alt="" width={96} height={96} loading="lazy" className="size-full object-cover" />
          </span>
          {a.name}
        </button>
      ))}
      {first.map((a) => (
        <button key={a.id} type="button" role="radio" aria-checked={value === a.id} aria-label={a.name} title={a.title} onClick={() => onPick(a.id)} className={cn(tile, value === a.id && "border-sky-400/70 bg-muted/60")}>
          <span className={cn(square, "text-muted-foreground")}>{a.icon === "none" ? <Ban className="size-5" /> : <Shuffle className="size-5" />}</span>
          {a.name}
        </button>
      ))}
    </div>
  );
}

/** A project's picture: the one it has, and pressed, all of them. */
export function PicturePicker({ value, onPick }: { value: AnimationId | null; onPick: (to: AnimationId | "random" | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button size="xs" variant="outline" className="self-start" aria-label={`Picture: ${ANIMATIONS.find((a) => a.id === value)?.name ?? "none"}`} title="Pick the picture that shows this project's progress" />}>
        {ANIMATIONS.find((a) => a.id === value)?.name ?? "Pick a picture"}
        <ChevronDown />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-[120]">
          <Popover.Popup className="w-80 max-w-[calc(100vw-1rem)] rounded-md border border-border bg-popover p-2 shadow-xl outline-none" aria-label="Pick a picture">
            <PictureTiles
              label="Progress animation"
              value={value ?? "none"}
              first={[
                { id: "random", name: "Any", title: "One at random", icon: "random" },
                { id: "none", name: "None", title: "No picture for this project", icon: "none" },
              ]}
              onPick={(id) => {
                onPick(id === "none" ? null : (id as AnimationId | "random"));
                setOpen(false);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
