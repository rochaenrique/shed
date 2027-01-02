"use client";

import { Play, Square, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { runCommandOn } from "@/logic/commands";
import { animationNamed } from "@/logic/drawings";
import { closeGarageView, openGarageView, type GarageView } from "@/logic/garage-view";
import type { Shown } from "@/logic/progress-animation";
import { Picture, PictureMenu, PictureText, type PictureHandle } from "./progress-animation";

/** A drawing over the whole window: to touch what is in it, and to see it all again. (The car's is garage-large.tsx, where one can walk.) */
export function DrawingLarge({ view, shown, inputs, log }: { view: GarageView; shown: Shown; inputs: PlanInput; log: LogEntry[] }) {
  const { project, asked } = view;
  const picture = useRef<PictureHandle>(null);
  const all = useRef<HTMLDivElement>(null);
  const [replaying, setReplaying] = useState(false);
  const carryOut = useEffectEvent((what: NonNullable<GarageView["asked"]>["what"]) => {
    if (what === "replay") picture.current?.hand({ do: "replay", on: !replaying });
    all.current?.focus();
  });
  useEffect(() => {
    if (asked) carryOut(asked.what);
  }, [asked]);
  const of = shown.day ? "day" : "project";
  return (
    <Dialog open onOpenChange={(open) => !open && closeGarageView()}>
      <DialogContent ref={all} initialFocus={all} showCloseButton={false} className="inset-0 top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-2 overflow-hidden rounded-none border-0 bg-background p-2 sm:max-w-none" data-testid="drawing-large">
        <DialogTitle className="sr-only">
          {animationNamed(shown.animation).name}: {shown.name}
        </DialogTitle>
        <div className="min-h-0 flex-1">
          <Picture ref={picture} place="large" shown={shown} onReplaying={setReplaying} />
        </div>
        <Button size="icon-sm" variant="secondary" className="absolute top-3 right-3" aria-label="Close" title="Close (Esc)" onClick={closeGarageView}>
          <X />
        </Button>
        <div className="mx-auto flex w-full max-w-3xl shrink-0 flex-wrap items-center gap-2 px-2 pb-1 text-xs">
          <div className="min-w-60 flex-1">
            <PictureText shown={shown} onOpen={(id) => (closeGarageView(), runCommandOn("task-open", id))}>
              <PictureMenu inputs={inputs} log={log} />
            </PictureText>
          </div>
          <Button size="xs" variant="outline" onClick={() => openGarageView(project, "replay")} title={replaying ? `Back to where the ${of} is` : `All of it again, up to where the ${of} is`}>
            {replaying ? <Square /> : <Play />} {replaying ? "Stop playing" : "Play from the start"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
