"use client";

import { Search } from "lucide-react";
import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Work } from "@/core/schema";
import { WorkTree, type WorkTreeHandle } from "./work-tree";

/**
 * Move to…: choose where a task goes in the tree, its parent and its place among the parent's
 * parts. The search points at tasks (it doesn't hide the rest); Enter puts it inside the
 * pointed task, last; Above / Inside / Below on a row for the exact place.
 * `id` is the task being placed ("new" for one not made yet: nothing is greyed out); `ids` when
 * several selected tasks go together (they land one after another, in their order).
 */
export function PlaceDialog({
  open,
  onOpenChange,
  work,
  id,
  ids,
  name,
  onPlace,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  work: Work[];
  id: string;
  ids?: string[];
  name: string;
  onPlace: (parent: string | undefined, before: string | undefined) => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<[number, number]>([-1, 0]);
  const tree = useRef<WorkTreeHandle>(null);
  const place = (parent: string | undefined, before: string | undefined) => {
    onPlace(parent, before);
    onOpenChange(false);
    setQ("");
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[8vh] flex max-h-[84vh] translate-y-0 flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{ids && ids.length > 1 ? `Move ${ids.length} tasks to…` : `Move “${name || "the task"}” to…`}</DialogTitle>
          <DialogDescription>Pick a task: Above, Inside (as its last part) or Below. Enter puts it inside the one pointed at. Its own parts move with it.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => tree.current?.key(e)} placeholder="Find a project or task" aria-label="Find where to put it" className="h-9 pl-8" />
          {q.trim() && <span className="absolute top-1/2 right-2 -translate-y-1/2 text-xs text-muted-foreground">{found[1] ? `${found[0] + 1} of ${found[1]}` : "no match"}</span>}
        </div>
        <WorkTree ref={tree} work={work} query={q} placing={{ ids: ids?.length ? ids : [id], onPlace: place }} onMatches={(a, t) => setFound([a, t])} className="min-h-0 flex-1" />
      </DialogContent>
    </Dialog>
  );
}
