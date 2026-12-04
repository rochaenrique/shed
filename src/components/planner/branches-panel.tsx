"use client";

import { Check, Columns2, Copy, Crown, GitBranch, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { comparePlans, describeDiff, lineStats } from "@/core/branches";
import { OTHER_BRANCH } from "@/core/handoff";
import * as H from "@/core/history";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import { cn } from "@/lib/utils";
import { CompareView, HistoryView } from "./branches-compare";
import type { Mutator } from "./use-planner";

type Act = (fn: (t: H.VersionTree) => H.VersionTree) => void;

/** "just now", "5 min ago", "3 h ago", "Dec 2" */
function ago(ms: number, now = Date.now()): string {
  const m = Math.round((now - ms) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A branch name typed in place: Enter saves, Esc cancels. */
function NameInput({ initial, taken, onSave, onCancel, ok }: { initial: string; taken: (n: string) => boolean; onSave: (n: string) => void; onCancel: () => void; ok: string }) {
  const [v, setV] = useState(initial);
  const name = v.trim();
  const error = !name ? "Give it a name." : name !== initial && taken(name) ? `"${name}" already exists.` : null;
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!error) onSave(name);
      }}
    >
      <div className="flex items-center gap-1">
        <input
          autoFocus
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onCancel();
            }
          }}
          placeholder="lighter week"
          aria-label="Branch name"
          className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-sm"
        />
        <Button type="submit" size="xs" disabled={!!error}>
          {ok}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {error && name && <span className="text-xs text-red-300">{error}</span>}
    </form>
  );
}

/**
 * Branches: other versions of the plan to try things in, side by side with
 * the page (like the task panel). Check-ins and done marks are shared; each
 * branch has its own accepted plan. Nothing here deletes versions.
 */
export function BranchesPanel({ tree, act, onClose, sched, fullLog, update }: { tree: H.VersionTree; act: Act; onClose: () => void; sched: Schedule | null; fullLog: LogEntry[]; update: (m: Mutator, key?: string) => void }) {
  const [tab, setTab] = useState<"branches" | "history">("branches");
  const [comparing, setComparing] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState<null | { from: string | null }>(null);
  const [deleted, setDeleted] = useState<{ name: string; at: string; info: H.BranchInfo } | null>(null);
  const current = tree.currentBranch;
  const detached = !current;
  const head = H.headNode(tree).inputs;
  const taken = (n: string) => !!tree.branches[n];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // main first, then the rest as they were made
  const names = useMemo(() => Object.keys(tree.branches).sort((a, b) => (a === H.MAIN ? -1 : b === H.MAIN ? 1 : 0)), [tree.branches]);
  const rows = useMemo(
    () =>
      names.map((name) => {
        const stats = lineStats(tree, name);
        const diff = name === current ? null : comparePlans(head, tree.nodes[tree.branches[name]].inputs);
        return { name, stats, diff };
      }),
    [names, tree, current, head],
  );
  const mainStats = tree.branches[H.MAIN] ? lineStats(tree, H.MAIN) : null;

  return (
    <aside
      role="dialog"
      aria-modal={false}
      aria-label="Branches"
      className={cn(
        "fixed inset-x-2 bottom-2 z-40 flex max-h-[80vh] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-4 text-sm shadow-xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-4 sm:max-h-none",
        comparing ? "sm:w-[40rem]" : "sm:w-[26rem]",
      )}
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="flex items-center gap-1.5 font-medium">
            <GitBranch className="size-4 text-muted-foreground" /> Branches
          </h2>
          <p className="text-xs text-muted-foreground">Other versions of the plan to try things in. Check-ins and done marks are shared; each branch has its own accepted plan. Undo and redo stay inside the branch you&apos;re on.</p>
        </div>
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>

      <div className="flex rounded-md bg-muted p-0.5 text-xs" role="tablist" aria-label="Branches or history">
        {(["branches", "history"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => (setTab(k), setComparing(null))}
            className={cn("flex-1 rounded px-2 py-1", tab === k ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            {k === "branches" ? "Branches" : "History"}
          </button>
        ))}
      </div>

      {tab === "history" && <HistoryView tree={tree} act={act} />}
      {tab === "branches" && comparing && tree.branches[comparing] && (
        <CompareView tree={tree} name={comparing} sched={sched} fullLog={fullLog} update={update} act={(fn) => (act(fn), setComparing(null))} onBack={() => setComparing(null)} />
      )}
      {tab === "branches" && !(comparing && tree.branches[comparing]) && (
      <>

      {detached && (
        <div className="flex flex-col gap-2 rounded-md border border-amber-400/40 bg-amber-400/[0.06] p-3 text-xs">
          <p>
            <span className="font-medium text-amber-200">You&apos;re on no branch.</span> What you see isn&apos;t the tip of any branch
            {mainStats ? `: it is ${plural(mainStats.behind, "version")} past where main ${mainStats.ahead ? "split off" : "stopped"}` : ""}. Put it on one before switching, so it can&apos;t get lost.
          </p>
          {creating?.from === null ? (
            <NameInput initial="" taken={taken} ok="Create" onCancel={() => setCreating(null)} onSave={(n) => (act((t) => H.createBranch(t, n)), setCreating(null))} />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tree.branches[H.MAIN] && (
                <Button size="xs" onClick={() => act((t) => H.moveBranch(t, H.MAIN))} title="Main moves to what you see now; nothing is lost (its old place stays in the history)">
                  Move main here
                </Button>
              )}
              <Button size="xs" variant="outline" onClick={() => setCreating({ from: null })}>
                Keep as a new branch…
              </Button>
            </div>
          )}
        </div>
      )}

      {!detached &&
        (creating ? (
          <div className="flex flex-col gap-1 rounded-md border border-border/60 p-2 text-xs text-muted-foreground">
            {creating.from === current ? `A new branch from where you are on "${current}"; you switch to it.` : `A copy of "${creating.from}"; you stay where you are.`}
            <NameInput
              initial={creating.from === current ? "" : H.freeName(tree, `${creating.from} copy`)}
              taken={taken}
              ok="Create"
              onCancel={() => setCreating(null)}
              onSave={(n) => {
                const from = creating.from!;
                act((t) => (from === t.currentBranch ? H.createBranch(t, n) : H.createBranch(t, n, t.branches[from], Date.now(), { from, checkout: false })));
                setCreating(null);
              }}
            />
          </div>
        ) : (
          <Button size="sm" variant="outline" className="self-start" onClick={() => setCreating({ from: current })}>
            <Plus /> New branch from here
          </Button>
        ))}

      {deleted && (
        <div className="flex items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs">
          <span className="flex-1">Deleted &ldquo;{deleted.name}&rdquo; (its versions are still in the history).</span>
          <Button
            size="xs"
            variant="ghost"
            disabled={taken(deleted.name)}
            onClick={() => {
              const d = deleted;
              act((t) => H.restoreBranch(t, d.name, d.at, d.info));
              setDeleted(null);
            }}
          >
            Undo
          </Button>
        </div>
      )}

      <ul className="flex flex-col gap-2" aria-label="All branches">
        {rows.map(({ name, stats, diff }) => {
          const isCurrent = name === current;
          const isMain = name === H.MAIN;
          return (
            <li key={name} className={cn("flex flex-col gap-1.5 rounded-md border p-2.5", isCurrent ? "border-sky-400/50 bg-sky-400/[0.05]" : "border-border/60")} aria-current={isCurrent || undefined}>
              {editing === name ? (
                <NameInput
                  initial={name}
                  taken={taken}
                  ok="Rename"
                  onCancel={() => setEditing(null)}
                  onSave={(n) => {
                    if (n !== name) act((t) => H.renameBranch(t, name, n));
                    setEditing(null);
                  }}
                />
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className={cn("min-w-0 truncate font-medium", isMain ? "" : "text-amber-200")}>{name}</span>
                  {isMain && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground uppercase">main</span>}
                  {isCurrent && <span className="rounded bg-sky-400/15 px-1 text-[10px] text-sky-200 uppercase">you&apos;re here</span>}
                  <span className="ml-auto flex shrink-0 items-center gap-0.5">
                    <Button size="icon-xs" variant="ghost" aria-label={`Rename ${name}`} title="Rename" onClick={() => setEditing(name)}>
                      <Pencil />
                    </Button>
                    <Button size="icon-xs" variant="ghost" aria-label={`Duplicate ${name}`} title="Duplicate: a new branch at the same place" disabled={detached} onClick={() => setCreating({ from: name })}>
                      <Copy />
                    </Button>
                    {!isMain && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Make ${name} main`}
                        title={tree.branches[H.MAIN] ? `Make this main: it and main swap names (main becomes "${name}")` : "Make this main"}
                        onClick={() => act((t) => H.makeMain(t, name))}
                      >
                        <Crown />
                      </Button>
                    )}
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Delete ${name}`}
                      title={isCurrent ? "You're on it: switch to another branch first" : "Delete the name; its versions stay in the history"}
                      disabled={isCurrent}
                      className="hover:text-red-300"
                      onClick={() => {
                        setDeleted({ name, at: tree.branches[name], info: H.branchInfo(tree, name) });
                        act((t) => H.deleteBranch(t, name));
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Edited {ago(stats.editedAt)}
                {!isCurrent && (stats.ahead || stats.behind) ? ` · since it split from where you are: ${plural(stats.ahead, "version")} of its own, ${stats.behind} on yours` : ""}
                {!isCurrent && !stats.ahead && !stats.behind ? " · at the same version as you" : ""}
              </p>
              {diff && <p className="text-xs">Compared with yours: {describeDiff(diff)}</p>}
              {diff && diff.added.length + diff.removed.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {diff.added.length > 0 && <>Only here: {diff.added.slice(0, 4).join(", ")}{diff.added.length > 4 ? "…" : ""}. </>}
                  {diff.removed.length > 0 && <>Not here: {diff.removed.slice(0, 4).join(", ")}{diff.removed.length > 4 ? "…" : ""}.</>}
                </p>
              )}
              {name.startsWith(OTHER_BRANCH) && (
                <p className="text-xs text-muted-foreground">Made by an import when both devices had changed the plan: this is the older of the two. Switch to it to look or copy things over by hand, make it main to use it instead, or delete it.</p>
              )}
              {!isCurrent && (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={detached}
                    title={detached ? "Put what you see on a branch first (above)" : undefined}
                    onClick={() => act((t) => H.checkout(t, name))}
                  >
                    <Check /> Switch to {name}
                  </Button>
                  <Button size="xs" variant="ghost" title="Its plan and yours side by side: hours per week and per task, what moved, and tasks you can take from it" onClick={() => setComparing(name)}>
                    <Columns2 /> Compare
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </>
      )}
    </aside>
  );
}
