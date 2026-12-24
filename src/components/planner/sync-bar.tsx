"use client";

import { Button } from "@/components/ui/button";
import type { VersionTree } from "@/core/history";
import { deleteBranch, takeWaiting, waitingBranches } from "@/logic/branches";

/** Asks the header to open the Branches panel (to compare). */
export const OPEN_BRANCHES_EVENT = "shed:open-branches";

/**
 * What another device changed that waits on a branch ("main · Phone"): when
 * both changed the same branch, or in "keep them in a branch" mode. Use it
 * (when it's only ahead of yours), Compare (Branches), or Dismiss.
 */
export function SyncBar({ tree, act }: { tree: VersionTree; act: (fn: (t: VersionTree) => VersionTree) => void }) {
  const waiting = waitingBranches(tree);
  if (!waiting.length) return null;
  return (
    <div role="status" className="flex flex-col border-b border-border bg-violet-500/10 text-xs text-violet-100">
      {waiting.map((w) => (
        <div key={w.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
          <span className="min-w-0 flex-1">
            <b className="font-medium">{w.device}</b> changed <b className="font-medium">{w.of}</b>: {w.ahead ? "it's ahead of yours and" : "both of you changed it, so theirs"} waits on &quot;{w.name}&quot;.
          </span>
          {w.ahead && (
            <Button size="xs" onClick={() => act((t) => takeWaiting(t, w.name))} title={`Move ${w.of} to what ${w.device} has`}>
              Use it
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => window.dispatchEvent(new Event(OPEN_BRANCHES_EVENT))} title="Compare in Branches, and take parts">
            Compare
          </Button>
          <Button size="xs" variant="ghost" onClick={() => act((t) => deleteBranch(t, w.name))} title="Remove the branch (its versions stay in the history)">
            Dismiss
          </Button>
        </div>
      ))}
    </div>
  );
}
