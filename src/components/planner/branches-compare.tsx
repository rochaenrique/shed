"use client";

import { changeDates } from "@/core/accept";
import { ArrowLeft, Check, Download, GitBranch, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { branchLog, comparePlans, comparePlansSolved, describeDiff, lineHistory, taskDiffs, takeTask, unnamedLines } from "@/core/branches";
import { formatShort, todayISO } from "@/core/dates";
import * as H from "@/core/history";
import type { LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import { resolveHorizon } from "@/core/horizon";
import { coarseFor } from "@/core/coarse";
import { planNow } from "@/core/replan";
import { createEngine } from "@/lib/engine-client";
import { type Engine } from "@/logic/host";
import { cn } from "@/lib/utils";
import type { Mutator } from "@/logic/session";
import { useToday } from "./use-now";

type Act = (fn: (t: H.VersionTree) => H.VersionTree) => void;

// one engine for comparisons, apart from the one planning the current branch
let compareEngine: Engine | null = null;
const engineForCompare = () => (compareEngine ??= createEngine());

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

const MINE = "bg-sky-400/80";
const THEIRS = "bg-amber-400/80";

/**
 * Your plan and another branch's, side by side (TODO branching v2): hours
 * per week, per task, what's on other days, and the tasks set up differently
 * there, each of which you can take into yours (one undo step each).
 */
export function CompareView({ tree, name, sched, fullLog, update, act, onBack }: { tree: H.VersionTree; name: string; sched: Schedule | null; fullLog: LogEntry[]; update: (m: Mutator, key?: string) => void; act: Act; onBack: () => void }) {
  // both as read (a rolling end computed from today), so taking a part compares and copies like with like
  const theirsInputs = resolveHorizon(tree.nodes[tree.branches[name]].inputs, todayISO());
  const mineInputs = resolveHorizon(H.headNode(tree).inputs, todayISO());
  const [theirs, setTheirs] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const today = useToday();
  // their plan, solved with their accepted plan (the shared log otherwise)
  const theirLog = useMemo(() => branchLog(H.checkout(tree, name), fullLog), [tree, name, fullLog]);
  useEffect(() => {
    let alive = true;
    const t = new Date();
    engineForCompare()
      .run({ inputs: theirsInputs, log: theirLog, now: planNow(today, t.getHours() * 60 + t.getMinutes()), ...(coarseFor(theirsInputs, today) && { coarse: coarseFor(theirsInputs, today) }) })
      .then((s) => alive && (setTheirs(s), setError(null)))
      .catch((e) => alive && (e as Error).message !== "cancelled" && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [theirsInputs, theirLog, today]);

  const cmp = useMemo(() => (sched && theirs ? comparePlansSolved(sched, theirs, today) : null), [sched, theirs, today]);
  const diffs = useMemo(() => taskDiffs(mineInputs, theirsInputs), [mineInputs, theirsInputs]);
  const max = cmp ? Math.max(1, ...cmp.weeks.flatMap((w) => [w.mine, w.theirs])) : 1;
  const mineName = tree.currentBranch ?? "yours";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button size="icon-xs" variant="ghost" aria-label="Back to branches" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <h3 className="min-w-0 flex-1 truncate font-medium">
          <span className="text-sky-200">{mineName}</span> <span className="text-muted-foreground">vs</span> <span className="text-amber-200">{name}</span>
        </h3>
        <Button size="xs" variant="outline" onClick={() => act((t) => H.checkout(t, name))}>
          <Check /> Switch to {name}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">From today on. Both are planned with the same log; each with its own accepted plan. Overall: {describeDiff(comparePlans(mineInputs, theirsInputs))}.</p>

      {error && <p className="text-xs text-red-300">Couldn&apos;t plan {name}: {error}</p>}
      {!cmp && !error && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Planning {name}…
        </p>
      )}

      {cmp && (
        <section className="flex flex-col gap-1.5" aria-label="Hours per week">
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">Hours per week</span>
            <span className="flex items-center gap-1">
              <span className={cn("inline-block h-2 w-3 rounded-sm", MINE)} /> {mineName}
            </span>
            <span className="flex items-center gap-1">
              <span className={cn("inline-block h-2 w-3 rounded-sm", THEIRS)} /> {name}
            </span>
          </div>
          {cmp.weeks.map((w) => (
            <div key={w.week} className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-2 text-[11px] tabular-nums">
              <span className="text-muted-foreground">{formatShort(w.week)}</span>
              <div className="flex flex-col gap-0.5" title={`${mineName} ${fmtH(w.mine)} · ${name} ${fmtH(w.theirs)}`}>
                <div className={cn("h-2 rounded-sm", MINE)} style={{ width: `${(w.mine / max) * 100}%` }} />
                <div className={cn("h-2 rounded-sm", THEIRS)} style={{ width: `${(w.theirs / max) * 100}%` }} />
              </div>
              <span className={cn("text-right", Math.abs(w.theirs - w.mine) >= 0.25 ? "text-foreground" : "text-muted-foreground")}>
                {Math.abs(w.theirs - w.mine) < 0.25 ? "same" : `${w.theirs > w.mine ? "+" : "−"}${fmtH(Math.abs(w.theirs - w.mine))}`}
              </span>
            </div>
          ))}
        </section>
      )}

      {cmp && cmp.tasks.length > 0 && (
        <section className="flex flex-col gap-1" aria-label="Hours per task">
          <span className="text-[11px] font-medium">Hours per task (only where they differ)</span>
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
            <span className="text-muted-foreground">task</span>
            <span className="text-right text-sky-200/80">{mineName}</span>
            <span className="text-right text-amber-200/80">{name}</span>
            {(more ? cmp.tasks : cmp.tasks.slice(0, 12)).map((x) => (
              <Row key={x.id} label={x.label} mine={x.mine} theirs={x.theirs} mineShort={x.mineShort} theirsShort={x.theirsShort} />
            ))}
          </div>
          {cmp.tasks.length > 12 && (
            <button type="button" className="self-start text-[11px] text-muted-foreground underline hover:text-foreground" onClick={() => setMore((m) => !m)}>
              {more ? "Show fewer" : `Show ${cmp.tasks.length - 12} more`}
            </button>
          )}
        </section>
      )}

      {cmp && cmp.moved.length > 0 && (
        <section className="flex flex-col gap-1" aria-label="What's on other days">
          <span className="text-[11px] font-medium">On other days in {name}</span>
          <ul className="flex flex-col gap-0.5 text-[11px]">
            {cmp.moved.slice(0, 10).map((c) => (
              <li key={c.workId} className="truncate">
                <span>{sched?.buckets.find((b) => b.id === c.workId)?.label ?? c.name}</span>:{" "}
                <span className="text-muted-foreground tabular-nums">{[...c.less.map((x) => `−${fmtH(x.hours)} ${changeDates(x)}`), ...c.more.map((x) => `+${fmtH(x.hours)} ${changeDates(x)}`)].join(", ")}</span>
              </li>
            ))}
            {cmp.moved.length > 10 && <li className="text-muted-foreground">and {cmp.moved.length - 10} more</li>}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-1" aria-label="Set up differently">
        <span className="text-[11px] font-medium">Set up differently in {name}</span>
        {diffs.length === 0 && <span className="text-[11px] text-muted-foreground">Every task is set up the same (or only in yours).</span>}
        <ul className="flex flex-col gap-1">
          {diffs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1 text-xs">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{d.name}</span>
                <span className="text-[11px] text-muted-foreground">{d.kind === "added" ? `only in ${name}` : d.fields.join(", ")}</span>
              </span>
              <Button size="xs" variant="outline" title={`Make it as it is in ${name} (one undo step)`} onClick={() => update((p) => takeTask(p, theirsInputs, d.id))}>
                <Download /> Take {d.kind === "added" ? "it" : "theirs"}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Row({ label, mine, theirs, mineShort, theirsShort }: { label: string; mine: number | null; theirs: number | null; mineShort: number; theirsShort: number }) {
  const cell = (h: number | null, short: number) => (h === null ? <span className="text-muted-foreground">—</span> : <span>{fmtH(h)}{short >= 0.25 && <span className="text-red-300"> ({fmtH(short)} short)</span>}</span>);
  return (
    <>
      <span className="truncate">{label}</span>
      <span className="text-right">{cell(mine, mineShort)}</span>
      <span className="text-right">{cell(theirs, theirsShort)}</span>
    </>
  );
}

/**
 * The versions on your line, newest first, with what each changed; any of
 * them can start a branch. Below, lines no branch points at (made after an
 * undo, reachable today only by redo), each of which can become a branch.
 */
export function HistoryView({ tree, act }: { tree: H.VersionTree; act: Act }) {
  const [limit, setLimit] = useState(40);
  const [naming, setNaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const versions = useMemo(() => lineHistory(tree, limit), [tree, limit]);
  const lost = useMemo(() => unnamedLines(tree), [tree]);
  const head = H.headNode(tree).inputs;
  const total = H.ancestry(tree, tree.head).length;
  const from = tree.currentBranch ?? undefined;

  const startBranch = (at: string, checkout: boolean) => {
    const n = name.trim();
    if (!n || tree.branches[n]) return;
    act((t) => {
      const made = H.createBranch(t, n, at, Date.now(), { from, checkout: false });
      return checkout ? H.checkout(made, n) : made;
    });
    setNaming(null);
    setName("");
  };
  const nameBox = (at: string, checkout: boolean, ok: string) => (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        startBranch(at, checkout);
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setNaming(null);
          }
        }}
        placeholder="branch name"
        aria-label="Branch name"
        className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-xs"
      />
      <Button type="submit" size="xs" disabled={!name.trim() || !!tree.branches[name.trim()]}>
        {ok}
      </Button>
    </form>
  );

  return (
    <div className="flex flex-col gap-3 text-xs">
      <p className="text-muted-foreground">Your line, newest first ({total} versions). Start a branch from any of them: you switch to it, and this branch stays as it is.</p>
      <ol className="flex flex-col" aria-label="Versions">
        {versions.map((v, i) => (
          <li key={v.id} className="flex flex-col gap-1 border-l border-border py-1 pl-3">
            <div className="flex items-start gap-2">
              <span className={cn("-ml-[17px] mt-1 size-2 shrink-0 rounded-full", i === 0 ? "bg-sky-400" : "bg-border")} />
              <span className="min-w-0 flex-1">
                <span className="block">{v.change}</span>
                <span className="text-[11px] text-muted-foreground">
                  {ago(v.createdAt)}
                  {v.tips.length > 0 && <> · tip of {v.tips.join(", ")}</>}
                  {v.forks > 0 && <> · {v.forks} other line{v.forks === 1 ? "" : "s"} start here</>}
                </span>
              </span>
              {i > 0 && naming !== v.id && (
                <Button size="xs" variant="ghost" title="A new branch from this version" onClick={() => (setNaming(v.id), setName(""))}>
                  <GitBranch /> Branch
                </Button>
              )}
            </div>
            {naming === v.id && nameBox(v.id, true, "Start")}
          </li>
        ))}
      </ol>
      {versions.length < total && (
        <button type="button" className="self-start text-muted-foreground underline hover:text-foreground" onClick={() => setLimit((l) => l + 60)}>
          Show older versions
        </button>
      )}

      {lost.length > 0 && (
        <section className="flex flex-col gap-1.5" aria-label="Lines without a branch">
          <span className="font-medium">Lines without a branch ({lost.length})</span>
          <p className="text-muted-foreground">Edits made after an undo, reachable only by redo. Make one a branch to keep it and switch to it any time.</p>
          <ul className="flex flex-col gap-1">
            {lost.slice(0, 8).map((l) => (
              <li key={l.tip} className="flex flex-col gap-1 rounded-md border border-border/60 px-2 py-1.5">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block">Compared with yours: {describeDiff(comparePlans(head, tree.nodes[l.tip].inputs))}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {ago(l.editedAt)} · {l.versions} version{l.versions === 1 ? "" : "s"}
                    </span>
                  </span>
                  {naming !== l.tip && (
                    <Button size="xs" variant="outline" onClick={() => (setNaming(l.tip), setName(""))}>
                      <GitBranch /> Make a branch
                    </Button>
                  )}
                </div>
                {naming === l.tip && nameBox(l.tip, false, "Create")}
              </li>
            ))}
          </ul>
          {lost.length > 8 && <span className="text-muted-foreground">and {lost.length - 8} older ones</span>}
        </section>
      )}
    </div>
  );
}
