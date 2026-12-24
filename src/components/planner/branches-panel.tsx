"use client";

import { Check, Columns2, Copy, Crown, GitBranch, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { VersionTree } from "@/core/history";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import { cn } from "@/lib/utils";
import { CompareView, HistoryView } from "./branches-compare";
import type { Mutator } from "@/logic/session";
import { agoText, asDeleted, branchFrom, branchHere, branchNames, branchRows, bringBack, copyName, deleteBranch, type DeletedBranch, diffText, isMain, madeByImport, mainStats, makeMain, moveMainHere, renameBranch, switchTo } from "@/logic/branches";

type Act = (fn: (t: VersionTree) => VersionTree) => void;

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
/** Branches and history: a tab of the dock (the "branches" view; a floating side panel until 13 Dec 2026). */
export function BranchesPanel({ tree, act, sched, fullLog, update }: { tree: VersionTree; act: Act; sched: Schedule | null; fullLog: LogEntry[]; update: (m: Mutator, key?: string) => void }) {
  const [tab, setTab] = useState<"branches" | "history">("branches");
  const [comparing, setComparing] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState<null | { from: string | null }>(null);
  const [deleted, setDeleted] = useState<DeletedBranch | null>(null);
  const current = tree.currentBranch;
  const detached = !current;
  const head = tree.nodes[tree.head].inputs;
  const taken = (n: string) => !!tree.branches[n];

  // main first, then the rest as they were made
  const names = useMemo(() => branchNames(tree.branches), [tree.branches]);
  const rows = useMemo(() => branchRows(tree, names, head), [names, tree, head]);
  const main = mainStats(tree);

  return (
    <aside
      aria-label="Branches"
      className={cn("mx-auto flex flex-col gap-3 p-4 text-sm", comparing ? "max-w-4xl" : "max-w-2xl")}
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="flex items-center gap-1.5 font-medium">
            <GitBranch className="size-4 text-muted-foreground" /> Branches
          </h2>
          <p className="text-xs text-muted-foreground">Other versions of the plan to try things in. Check-ins and done marks are shared; each branch has its own accepted plan. Undo and redo stay inside the branch you&apos;re on.</p>
        </div>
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
            {main ? `: it is ${plural(main.behind, "version")} past where main ${main.ahead ? "split off" : "stopped"}` : ""}. Put it on one before switching, so it can&apos;t get lost.
          </p>
          {creating?.from === null ? (
            <NameInput initial="" taken={taken} ok="Create" onCancel={() => setCreating(null)} onSave={(n) => (act((t) => branchHere(t, n)), setCreating(null))} />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {main && (
                <Button size="xs" onClick={() => act((t) => moveMainHere(t))} title="Main moves to what you see now; nothing is lost (its old place stays in the history)">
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
              initial={creating.from === current ? "" : copyName(tree, creating.from!)}
              taken={taken}
              ok="Create"
              onCancel={() => setCreating(null)}
              onSave={(n) => {
                const from = creating.from!;
                act((t) => branchFrom(t, n, from));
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
              act((t) => bringBack(t, d));
              setDeleted(null);
            }}
          >
            Undo
          </Button>
        </div>
      )}

      <ul className="flex flex-col gap-2" aria-label="All branches" data-keylist>
        {rows.map(({ name, stats, diff }) => {
          const isCurrent = name === current;
          const isTheMain = isMain(name);
          return (
            <li key={name} className={cn("flex flex-col gap-1.5 rounded-md border p-2.5", isCurrent ? "border-sky-400/50 bg-sky-400/[0.05]" : "border-border/60")} aria-current={isCurrent || undefined}>
              {editing === name ? (
                <NameInput
                  initial={name}
                  taken={taken}
                  ok="Rename"
                  onCancel={() => setEditing(null)}
                  onSave={(n) => {
                    if (n !== name) act((t) => renameBranch(t, name, n));
                    setEditing(null);
                  }}
                />
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className={cn("min-w-0 truncate font-medium", isTheMain ? "" : "text-amber-200")}>{name}</span>
                  {isTheMain && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground uppercase">main</span>}
                  {isCurrent && <span className="rounded bg-sky-400/15 px-1 text-[10px] text-sky-200 uppercase">you&apos;re here</span>}
                  <span className="ml-auto flex shrink-0 items-center gap-0.5">
                    <Button size="icon-xs" variant="ghost" aria-label={`Rename ${name}`} title="Rename" onClick={() => setEditing(name)}>
                      <Pencil />
                    </Button>
                    <Button size="icon-xs" variant="ghost" aria-label={`Duplicate ${name}`} title="Duplicate: a new branch at the same place" disabled={detached} onClick={() => setCreating({ from: name })}>
                      <Copy />
                    </Button>
                    {!isTheMain && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Make ${name} main`}
                        title={main ? `Make this main: it and main swap names (main becomes "${name}")` : "Make this main"}
                        onClick={() => act((t) => makeMain(t, name))}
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
                        setDeleted(asDeleted(tree, name));
                        act((t) => deleteBranch(t, name));
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Edited {agoText(stats.editedAt)}
                {!isCurrent && (stats.ahead || stats.behind) ? ` · since it split from where you are: ${plural(stats.ahead, "version")} of its own, ${stats.behind} on yours` : ""}
                {!isCurrent && !stats.ahead && !stats.behind ? " · at the same version as you" : ""}
              </p>
              {diff && <p className="text-xs">Compared with yours: {diffText(diff)}</p>}
              {diff && diff.added.length + diff.removed.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {diff.added.length > 0 && <>Only here: {diff.added.slice(0, 4).join(", ")}{diff.added.length > 4 ? "…" : ""}. </>}
                  {diff.removed.length > 0 && <>Not here: {diff.removed.slice(0, 4).join(", ")}{diff.removed.length > 4 ? "…" : ""}.</>}
                </p>
              )}
              {madeByImport(name) && (
                <p className="text-xs text-muted-foreground">Made by an import when both devices had changed the plan: this is the older of the two. Switch to it to look or copy things over by hand, make it main to use it instead, or delete it.</p>
              )}
              {!isCurrent && (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={detached}
                    title={detached ? "Put what you see on a branch first (above)" : undefined}
                    onClick={() => act((t) => switchTo(t, name))}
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
