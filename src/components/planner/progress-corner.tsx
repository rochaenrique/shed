"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { canDraw } from "@/lib/garage/client";
import { inSight } from "@/lib/pictures";
import { runCommandOn } from "@/logic/commands";
import { cornerDone, cornerNow, cornerWanted, garageView, onCorner, onGarageView, playInCorner } from "@/logic/garage-view";
import { sawLog, type Here } from "@/logic/progress-play";
import { Picture, PictureMenu, PictureText, usePlaysFrom, useShown } from "./progress-animation";

/**
 * What was just logged, playing in a small picture in the corner when none is in sight (DESIGN.md §8.11): it comes up,
 * plays and goes by itself. It takes no keys and covers no button for long. Here too, always there: what a log plays is
 * worked out as the log changes (logic/progress-play.ts), whatever is on screen.
 */
export function ProgressCorner({ inputs, sched, log }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[] }) {
  const was = useRef<Here | null>(null);
  useEffect(() => {
    const here = { inputs, sched, log };
    const play = sawLog(was.current, here);
    was.current = here;
    if (play.length && cornerWanted() && canDraw() && !garageView()) playInCorner(play.filter((p) => !inSight(p)));
  }, [inputs, sched, log]);
  const project = useSyncExternalStore(onCorner, cornerNow, () => null);
  const large = useSyncExternalStore(onGarageView, garageView, () => null);
  return project && <Corner key={project} project={project} away={!!large} inputs={inputs} sched={sched} log={log} />;
}

/** It stays this long once it has played, ms. */
const STAYS = 2400;
function Corner({ project, away, inputs, sched, log }: Here & { project: string; /** the large view is open: it plays there */ away: boolean }) {
  const shown = useShown({ inputs, sched, log }, project);
  // nothing left to play: it has played, here or elsewhere, or it was undone
  const played = usePlaysFrom(project) === null;
  const [held, setHeld] = useState(false);
  const gone = away || !shown;
  useEffect(() => {
    if (gone) return cornerDone(project);
    if (!played || held) return;
    const t = setTimeout(() => cornerDone(project), STAYS);
    return () => clearTimeout(t);
  }, [gone, played, held, project]);
  if (gone) return null;
  return (
    <section
      className="fixed right-3 bottom-12 z-40 flex w-[min(24rem,calc(100vw-1.5rem))] animate-in flex-col gap-1.5 rounded-lg border border-border bg-popover p-1.5 shadow-xl fade-in slide-in-from-bottom-4"
      aria-label="Progress animation"
      data-testid="progress-corner"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
    >
      <Picture place="corner" shown={shown} onFailed={() => cornerDone(project)} onPress={() => runCommandOn("garage-open", project)} className="aspect-[16/9] rounded-md" />
      <div className="px-1 pb-0.5">
        <PictureText shown={shown} onOpen={(id) => runCommandOn("task-open", id)}>
          <span className="-my-1 flex">
            <PictureMenu inputs={inputs} log={log} />
            <Button size="icon-xs" variant="ghost" aria-label="Close the picture" title="Close it (it goes by itself)" onClick={() => cornerDone(project)}>
              <X />
            </Button>
          </span>
        </PictureText>
      </div>
    </section>
  );
}
