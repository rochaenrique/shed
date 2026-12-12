"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A compact list for the sidebar: one line per item, click a line to edit it
 * (one open at a time), and long lists fold after a few lines. A new item
 * (the list grew) opens by itself.
 */
export function FoldList<T extends { id: string }>({
  items,
  summary,
  render,
  noun,
  limit = 5,
}: {
  items: T[];
  /** the one-line view */
  summary: (item: T) => ReactNode;
  /** the editor, shown when the line is open */
  render: (item: T) => ReactNode;
  /** plural, for "Show 4 more events" */
  noun: string;
  limit?: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [ids, setIds] = useState(() => items.map((x) => x.id));
  // a new item opens by itself (and stays visible)
  const now = items.map((x) => x.id);
  if (now.join() !== ids.join()) {
    setIds(now);
    const added = now.filter((x) => !ids.includes(x));
    if (added.length === 1) {
      setOpen(added[0]);
      if (now.indexOf(added[0]) >= limit) setAll(true);
    }
  }
  const shown = all ? items : items.slice(0, limit);
  return (
    <div className="flex flex-col" data-keylist>
      {shown.map((item) => {
        const isOpen = open === item.id;
        return (
          <div key={item.id} className={cn("flex flex-col", isOpen && "my-1")}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : item.id)}
              className={cn("flex min-w-0 items-center gap-1.5 rounded px-1 py-1 text-left text-xs hover:bg-muted/60", isOpen && "bg-muted/40")}
            >
              {isOpen ? <ChevronDown className="size-3 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-3 shrink-0 text-muted-foreground" />}
              <span className="flex min-w-0 flex-1 items-center gap-1.5">{summary(item)}</span>
            </button>
            {isOpen && <div className="pt-1">{render(item)}</div>}
          </div>
        );
      })}
      {items.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className="self-start px-1 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
          {all ? "Show fewer" : `Show ${items.length - limit} more ${noun}`}
        </button>
      )}
    </div>
  );
}
