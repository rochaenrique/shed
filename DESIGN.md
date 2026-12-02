# Time Allocation Planner — Design Reference

> Status: pre-implementation. This document records decisions made before any code or UI.
> It is the reference to build against; update it when a decision changes.

## 1. Problem

Not a to-do list and not a calendar. The app answers: **given how much time I have and what I need (or want) to spend it on, how should I divide that time across a fixed horizon?**

Canonical case: a university student with ~3 weeks of holiday plus the gaps between final exams. Each exam has a syllabus (topics), past exams and problem sets; subjects differ in difficulty, volume (credits) and personal priority. Availability varies (trip days, family dinners, "80% of days are full days"). Output: a week-by-week (down to day / hour / 15-min) plan of how much time goes to each subject, and what % of each subject should be done by when.

Other cases: tech project features/bugs; "X hours a week on a side project"; "X hours this month — what is that per week?".

### Landscape (researched 2026-11-28)

| Category | Examples | Gap vs. this app |
|---|---|---|
| Study-plan calculators | Pearson, RemNote, iiENSTITU, AI study-plan generators | Single weight (difficulty share of total hours); binary availability; no per-subject deadlines; no demand/priority split; no statistical availability. |
| AI auto-schedulers | Motion, Reclaim, Akiflow, Sunsama | Task-first slot placement into a calendar. No budgets, no horizon feasibility, no week-level allocation. |
| Time budget / tracking | Everhour, Harvest, Time Budget Mobile | Backward-looking (track vs. budget); team/billing-oriented. |

**Niche:** a capacity-aware, multi-deadline, weight-separated allocator that answers "does it fit, and how do I split it?" in either direction (time needed or time available).

## 2. Core principles

1. **The scheduler is a pure function:** `Inputs → Schedule`. Deterministic, reproducible, versioned.
2. **Clean math, AI only at the edges.** LLMs help *build inputs* (parse natural language, estimate hours from a syllabus) and *explain outputs*. They never do the allocation.
3. **Re-planning is just scheduling again** with updated inputs (actuals, locks, changed demand). The hard part is UX for expressing the change, not the algorithm.
4. **Outputs can become inputs** via *locks*. Architecture must never prevent "keep this plan, change only X".
5. **Pluggable algorithms** behind a `Solver` interface.
6. **Local-first.** No backend for now; all data in the browser.

## 3. Domain model

### 3.1 Horizon
- `start`, `end` (fixed end date always exists; for "ongoing" use cases it is just set far out).
- Base resolution for the solver: **day**. Display resolutions: 15 min / hour / day / week (aggregations of the same result).

### 3.2 Capacity (time available)
Built as **layers**, evaluated in order into a per-day capacity (and optionally per-day time windows):

1. **Weekday template** — e.g. Mon 6 h, Tue 4 h, Sat 3 h, Sun 0 h.
2. **Date exceptions** — set / add / subtract on specific dates or ranges (trip Dec 12–15 → 0 h; dinner Dec 20 → −2 h).
3. **Statistical rules** — capacity known only approximately:
   - "N occurrences of X over range" (3 family dinners at −2 h each, dates unknown)
   - "P% of days are full days, the rest are reduced to Y"
4. **Modifiers** (quick, global transforms; see §3.5).

**Uncertainty stance (decided):** statistical rules are applied as **expected value** (smeared across eligible days). Conservatism is expressed by adding a **buffer modifier**, not by a separate mode. The UI should surface a risk indicator: "in a bad case, subject X is ~N h short".

Users may specify availability *either* concretely or statistically, or mix both.

### 3.3 Buckets (what time goes to)
A bucket is an exam, project, activity, etc.

- `window`: `[start, deadline]` — time for a bucket can only be allocated inside its window. Between-exam periods fall out naturally: after exam 1's deadline, capacity flows to the remaining buckets.
- `demand` — one of:
  - `fixed(hours)` — "needs 40 h"
  - `derived` — units × per-unit estimate (12 topics × 2 h + 5 past exams × 3 h), scaled by **difficulty × volume** (multiplicative). **Credits are a stand-in for volume.** Collapses to a single hours figure before the solver; the distinction exists only in the UI path.
  - `share(weight)` — supply-driven: a share of whatever capacity is left after fixed demands.
  - `rate(hours / period)` — "6 h/week", "20 h/month" (converted per week/day).
  - `fill(slotRule)` — dynamic: "whatever is left on Tuesdays goes to X".
- `priority` — **kept separate from demand** (decided). Demand factors (difficulty, volume, credits) say *how much it needs*; priority ("I want to do better here") says *who gets surplus* and *who gets cut* when infeasible. The split is cheap in code and easy to collapse later if needed.
- `sessionRules`:
  - `minSession` (sensible default, e.g. 45 min; avoids 15-min fragments)
  - `maxPerDay`
  - `mixing` — preference between big single-topic blocks (low context switching) and many small interleaved sessions. Configurable globally and per bucket.
- Optional `subunits` (topics, past exams) for progress targets ("by end of week 2: 45% of Physics").

**Mixed plans are first-class:** fixed-demand buckets and share/fill buckets coexist; share/fill absorb residual capacity.

### 3.4 Locks & actuals
- **Lock:** a fixed allocation (bucket, day, hours) — from an accepted schedule or set manually. Part of the input.
- **Actual:** logged time spent (bucket, day, hours). Past days are locked to actuals on re-plan. Since schema v3, actuals are not part of the input: they are read from the plan's **log** (§5.2).
- **Re-plan** = horizon start moves to today, past locked to actuals, remaining demand = demand − done, solve again.
- v1: basic logging of what happened. Later: integrations, AI-assisted input of changes ("Physics is smaller now", "lost Thursday").

### 3.5 Modifiers
Quick global/per-bucket transforms the user can toggle instead of editing many entries. The input "draws a picture"; modifiers reshape it.
- **Buffer** — reserve X% (or X h/week) of capacity unallocated.
- **Ramp-up** — increasing intensity toward each deadline (optional; default off — shape follows user input directly).
- **Review block** — extends study time before a deadline (optional; default off). Implemented as extra demand concentrated in the last N days of the window.
- **Mixing level** — global default for §3.3 `mixing`.

Modifiers compile into constraints/objective terms; they never mutate the user's base input.

### 3.6 Work: composition and dependencies (decided and built 2026-11-29)
Buckets become **work**: one entity for an exam, a project, a task or a habit. A piece of work can contain other work and can depend on other work. Nothing depends on anything by default.

**Two relations, never mixed:**
- **Composition (tree)**: a piece of work is a list of smaller work. Leaves carry demand; a parent's demand is the sum of its children plus an optional **own time** (integration, overhead) that the engine treats as one more hidden leaf. Derived demand items (topics, past exams) are the same idea and can later be promoted to real children.
- **Dependencies (DAG)**: "B starts after A is done". An edge that would create a cycle is refused with a reason. A parent can be marked **in order**, which is shorthand for a chain between its children, not a separate concept.

**Flattening (the engine sees only leaves and leaf → leaf edges):**

| Authored | Engine |
|---|---|
| A → group G | every leaf of G waits for A |
| group G → B | B waits for every leaf of G |
| group G → group H | every leaf of H waits for every leaf of G |
| G in order | leaf₁ → leaf₂ → … |
| window, priority, finish early, essential, session rules on G | inherited by its leaves unless a leaf sets its own (tightest deadline wins) |

The UI stays readable ("Projetos waits for Estabilizar") while the solver has no hierarchy to reason about. Small ready leaves naturally fill small gaps while bigger work waits on its prerequisites.

**Engine changes:**
- Leaves with dependents get binary `done[a,d]` with `Σ_{t≤d} x[a,t] ≥ demand[a]·done[a,d]`; a dependent may get hours on day d only if all prerequisites are done by d: `x[b,d] ≤ cap[d]·done[a,d]`. Same-day chains are allowed; L2 orders the sessions within the day.
- Earliest start / latest finish from the DAG (forward/backward pass over demands vs. capacity) fix most `done` binaries before solving, keeping the model small.
- Feasibility becomes a **critical-path** check: the longest chain must fit before its deadline, not just the total hours. Explanations name the chain ("Projetos can't start before Thu: it waits on Estabilizar (9h), which waits on Conferir").
- Filling small gaps well eventually needs slot-level scheduling (the week grid provides slots); daily quanta are good enough to start.

**UI:**
- **Outline** is the primary editor: Tab / Shift+Tab nest, an "after" chip per row picks prerequisites, a parent's menu toggles "in order". Scales to hundreds of items and works on narrow screens.
- **Graph** is a view you can also wire in (§3.7).
- **Text**: the subjects text format grows indentation for children, `after: <name>` and `in order: yes`.

**Schema:** a v2 schema (`work` replaces `buckets`, with `parent` and `after` references) and a v1 → v2 migration so stored plans and exported files keep loading.

**Later (agreed, not now):** partial dependencies ("start once A is 50% done") and lags ("2 days after A") as edge options; **affinity** ("prefer the same day / context as X") as a soft preference, separate from hard dependencies and generalising today's mixing setting.

### 3.7 Graph view of work (decided and built 2026-11-29)
A picture of how work hangs together and the quickest way to draw links. Names, hours and dates stay in the outline; the graph only edits links.

**Placement.** A **Graph** tab next to Weeks / Days / Explanation. It takes the full width of the results area, and an expand button gives it the whole main area. Below the desktop breakpoint it is view-only (pan and zoom); links are edited in the outline there.

**What it shows.**
- One node per piece of work: colour, name, planned / needed hours, and what the last solve says about it: *starts Dec 10 · done Dec 19*, *short 2h*, *spare time*, or *not scheduled*.
- Parents are boxes around their parts and can be collapsed into one node with the total; links into a collapsed group attach to the box.
- Edges are the links as authored (one arrow for "Projects per client after Stabilize"), not the flattened leaf edges. Parents with parts in order show dashed arrows between consecutive parts; they follow the parent's switch and cannot be deleted one by one.
- The **critical chain** is highlighted: starting from the item that finishes last (or a short one), follow "waited on" back through the plan. It is the same chain the explanation names.
- Layout is left to right in dependency order (ELK layered, groups nested), computed fresh every time; no positions are stored, so the picture can't go stale and nothing is added to the schema.

**Editing.**
- Drag from a node's right handle to another node to make the second wait for the first. While dragging, nodes that can't be linked (loops, own parent or parts, spare-time work) are dimmed and refuse the drop; the rules are `badDependency`, as in the outline picker.
- Select an arrow and press Delete (or click its ×) to remove a link.
- Clicking a node selects it in both views: the sidebar switches to Work, expands its ancestors, scrolls to the row and opens its details. Selecting a row in the outline highlights its node.
- Every change goes through the normal update path, so undo/redo and history work.

**Build.** `core/graph.ts` (pure, tested) turns work + the last schedule + the collapsed set into nodes, edges, statuses and the critical chain. `lib/graph-layout.ts` runs ELK. `graph-view.tsx` renders with React Flow (`@xyflow/react` 13) and is loaded only when the tab opens (`next/dynamic`), so the rest of the app doesn't pay for it. Schedule results gain each item's start day, done day and the prerequisite it actually waited on.

**Later.** A calendar axis (Gantt-like) as an alternative layout; creating and renaming items from the graph.

## 4. Scheduling engine

### 4.1 Pipeline
```
Inputs ──► compile ──► model build ──► solve (L1) ──► layout (L2) ──► Schedule ──► views + explanation
          (layers,      (MILP)          daily hours     intra-day
           modifiers,                   per bucket      15-min slots
           statistics →
           expected capacity)
```

### 4.2 Two-level solve (decided)
Minimum session length and mixing require integer variables (MILP). At 15-min resolution the model is too large for in-browser solving (~60 days × 10 buckets × 64 slots ≈ 38k integers), so:

- **L1 — daily MILP:** variables `x[b,d]` = hours of bucket b on day d; binary `y[b,d]` = bucket active on day d.
  - capacity: `Σ_b x[b,d] ≤ cap[d]`
  - window: `x[b,d] = 0` outside window
  - min session: `minSession·y[b,d] ≤ x[b,d] ≤ cap[d]·y[b,d]`
  - demand: `Σ_d x[b,d] + short[b] ≥ demand[b]` (shortfall variable → feasibility report)
  - locks: `x[b,d] = lock[b,d]`
  - objective: minimise priority-weighted shortfall ≫ smoothness/shape deviation (ramp etc.) + mixing penalty (`Σ_b y[b,d]` or its inverse) ; share buckets maximise weighted residual use.
- **L2 — intra-day layout:** pack each day's hours into time slots (heuristic or tiny per-day solve), respecting minSession and mixing.
- **Solver:** HiGHS via `highs-js` (WASM), run in a **Web Worker**. Behind a `Solver` interface so other algorithms (greedy, water-filling, heuristics) can be plugged in.

### 4.3 Feasibility
EDF-style check: for every deadline, cumulative demand due ≤ cumulative capacity up to it. Reported in plain language ("You are 14 h short for Calculus by Jan 20"), together with the shortfall variables from L1.

### 4.4 Output
- Allocation matrix bucket × day (+ intra-day layout).
- Aggregations: 15 min / hour / day / week.
- Progress targets per bucket (cumulative % by date).
- Natural-language explanation (template-based first; LLM-enhanced later).

## 5. Versioning: history & branching

### 5.1 Decisions
- **Full snapshots, not diffs.** Inputs are KB-sized; snapshots migrate independently; no replay chains. Diffs are computed on demand for display/compare.
- **Store inputs; outputs are derived** and recomputable, with `solverVersion` recorded per node. Exception: **accepted** schedules store their output (needed for locks).
- **Undo-tree (git-like):**
  - Node: `{ id, parentId, inputs, schemaVersion, solverVersion, createdAt, label? }` — immutable.
  - **Branch** = named pointer to a node; `HEAD` = current node.
  - Undo = move HEAD to parent; editing from there creates a sibling. Futures are never deleted.
  - Rapid edits (slider drags) are **coalesced** into a single node (debounce).
- **Schedule branching / compare:** any two (or N) nodes can be displayed side by side and diffed (inputs and outputs). The user can pick one as accepted.

### 5.2 Storage
- **IndexedDB** (via Dexie), not localStorage (5 MB cap, synchronous).
- **zod** schemas with `schemaVersion` + migration functions.
- JSON export/import of a whole plan (incl. tree).
- **Setup and log are stored apart (schema v3, TODO R4.4).** The version tree holds the plan setup. The **log** (`core/log.ts`) holds what happened: check-ins, done marks, ticks, accepted plans. It is append-only, not versioned (a tick never makes a version; undo never undoes a tick), and entries have random ids so two copies merge by union. A mistake is cancelled by a `remove` entry. `viewLog` reads it (latest check-in per work/date/block wins; a day's actual is the sum of its blocks). The schedule is derived from setup + log and never stored. The export file (`format: "shed-tree", version: 2`) carries tree, log and `exportedAt`; v1 files and v2 trees still load, and a v2 tree's logged hours become log entries.

## 6. AI integration (later, edge-only)
- NL → input: "trip Dec 12–15, 3 family dinners, mostly free" → capacity rules.
- Syllabus paste → derived demand estimates.
- Change description → input delta for re-planning.
- Plan explanation.
- All AI output lands as normal, editable, versioned input. Pluggable provider interface.

## 7. Tech stack
- **TypeScript** throughout.
- **Core package** with no UI dependencies: model, compile, solver adapter, explanations. Unit-tested headless.
- **UI:** React + **Next.js** (App Router), client-side only for now (static export viable; no server state).
- Solver in a Web Worker (`highs-js`).
- Persistence: Dexie / IndexedDB.
- Validation: zod.

## 8. UI (decided)
- **Layout:** timeline-centred workbench (mix of "workbench" and "timeline-first"). Left inspector with *Projects* / *Schedule* tabs; main area = modifier chips → feasibility banner → shared day timeline (capacity + allocation on one axis) → results (Weeks / Days heatmap / Explanation) + day detail.
- **Painting:** simple brush on the timeline (set day to N h, or erase). Typing rules and seeing them drawn is a later option.
- **Styling:** Tailwind + shadcn/ui (Base UI flavour), **dark by default**.
- Wizard empty-state, tree/compare views, AI command bar: later.

## 9. Implementation notes (v0.1)
| Area | Decision |
|---|---|
| Layout | `src/core/*` pure TS engine (no React); `src/lib/*` browser adapters (worker solver, Dexie); `src/components/planner/*` UI. |
| Quanta | **L1 works in integer 15-min quanta** (`x` is General, hours = x/4). Every allocation is 15-min aligned by construction; no post-solve rounding drift. |
| Ideal pace | Each fixed bucket's remaining demand is spread over its free window days ∝ capacity (× ramp factor). Share buckets split the leftover by weight; fill buckets own leftover on their weekdays. L1 penalises deviation from this target (abs via u/v). |
| Objective | `1000·priority·shortfall + 100·overshoot + 500·priority·reviewShortfall + 1·dev(fixed) + 0.5·dev(elastic) ± 1.5·(0.5−mixing)·2·sessions − 0.05·elastic use`. Constants in `model.ts › WEIGHTS`. |
| Weekly pace | For fixed buckets, cumulative hours at each week end are tied to the cumulative ideal pace (abs deviation, weight 1 per quantum). Prevents sessions clumping into some weeks when daily shares are below the min session. |
| Min session | `x ≥ m·y`, `x ≤ U·y`, `y` binary; cells whose daily room < m are forced to 0. |
| Re-plan | `replanFrom` freezes earlier days to `actuals` (0 if not logged). Locks fix future cells. Demand stays the total; actuals count toward it. |
| Solver | HiGHS (`highs` npm, WASM). Browser: classic worker `public/solver-worker.js` loads `public/highs/*` (copied by `postinstall`). Node/tests: `solver-node.ts`. Superseded solves terminate the worker. Typical example (35 days × 4 buckets): ~0.2–0.7 s. |
| History | Branch currently checked out **follows HEAD on undo/redo** (it is the user's cursor); other branches never move. Undone versions stay in the tree; redo follows the last-visited child. Edits are coalesced per control (`coalesceKey`, 1.2 s). |
| Validation | Imported files and stored trees go through `validateTree`: structure checks (head, parents) + every node parsed with the plan schema (fills defaults for newer optional fields). Invalid stored trees are skipped, not deleted. |
| Font | JetBrains Mono, bundled via `@fontsource-variable/jetbrains-mono` (no network at build). |
| Storage | Dexie DB `shed`: one record per plan holding the whole tree (`trees`), plus `meta.lastPlanId`. JSON export/import of the full tree. |
| Week grid | Optional `capacity.weekGrid`: 7 strings × 48 half-hour cells (`"0"`/`"1"`), edited in a calendar dialog (drag to paint, toggle/available/busy brush, copy-day and 9–17 shortcuts). Applying it rewrites `capacity.weekday` with the derived hours, so the engine is unchanged. Additive optional field → still schema v1. "Use simple bars" drops the grid and keeps the hours. Groundwork for clock-time sessions in L2. |
| Text views | "Text" toggles on Typical week, Known changes, Approximate and Work show a live, editable text form (`core/text-format.ts`). Valid text applies on every keystroke (coalesced into one version); invalid text shows line-numbered errors and applies nothing. Week lines are `Mon 7h` / `Mon 09:00-12:00, 13:00-17:00` / `Sun off`; any range makes it a calendar grid (hour-only days get a 09:00 block). Known changes are `<date>[..<date>] off|= 2h|+1h|-2h|x0.5 [label]` per line (ids kept by position; painted days are not shown and are preserved). Approximate rules are `[<date>..<date>] 3 x 2h [label]` or `80% full, rest 3h [label]`; without dates a rule covers the whole horizon. Work is a name line + indented `key: value` lines; parts are name lines indented under their parent (`time:` required on items without parts, optional own time on parents; a parent prints no time line unless it has own time). Ids are kept by name under the same parent, then by name anywhere, then by position (renames and moves keep logged hours). Printing then parsing is lossless (tested). |
| Sidebar | A button beside the Projects / Schedule tabs folds the sidebar into a thin rail (a bar on narrow screens) with buttons back to each tab; folded state is remembered (`shed.sidebarCollapsed`) and the panels stay mounted, so open details survive. Revealing work from the graph or the tour unfolds it. Desktop sidebar width is resizable by dragging the separator (280px to 60% of the window), arrow keys step 16px, double-click resets to 22rem; width saved in localStorage. |
| Work tree | Schema v2: `work` (flat list, `parent` links, sibling order = array order) replaces `buckets`; allocations use `workId`. `migrate.ts` runs inside `PlanInputSchema` (zod preprocess), so v1 plans in IndexedDB and old exports load unchanged; the schema rejects missing parents, cycles and duplicate ids. `flattenWork` (`core/work.ts`) gives the engine one bucket per leaf, plus one for a parent with own time (under the parent id), with start (latest), deadline (earliest), priority and session rules inherited; the engine is otherwise untouched. The outline (`work-panel.tsx`) shows totals summed from leaf results; Enter adds the next item, Tab / Shift+Tab nest, Alt+↑↓ reorder; adding the first part moves the parent time into it so a split keeps its total. |
| Small tasks | Many small leaves made the MILP slow to prove optimal (8 s time limit on a 17-item project): when a bucket's even daily share is below its min session, every day choice costs the same. Fixed: (1) `sessionShape` turns such ideal-pace rows into whole sessions every few days (error diffusion on the cumulative target, total kept); (2) HiGHS stops at an absolute gap of 8 objective units (`DEFAULT_ABS_GAP` = 2h of total pace drift; a quantum of shortfall costs 1000, so shortfalls are never traded). The nested example now solves in ~1 s; the student example is unchanged in speed. |
| Dependencies | `after` (ids) and `inOrder` on work, flattened by `flattenDeps` to scheduled-id edges (groups expand to all their scheduled parts). Links to an item's own parent or part, and loops, are dropped with a warning rather than rejected, because a tree edit can create them; the text parser and the outline picker refuse them up front (`badDependency`). Compile resolves edges to bucket indices (links to share / leftover work are ignored: never "done") and runs a forward pass: earliest start = earliest finish of the slowest prerequisite (with all capacity to itself, so optimistic and safe), days before it leave the window. The model adds `done[a,d]` binaries on a running total (`cu`) and gates each successor cell `x ≤ U·done`. Ideal pace with links comes from `simulatePace` (ready work gets its even pace, spare capacity goes to work others wait for), which brought the linked example from an 8 s time-out to ~0.5 s optimal. L2 puts a prerequisite's sessions before its dependents on the same day. Feasibility names the chain (`waitChain`); the explanation says when each item starts and what it waited for. Text: `after: Name, Parent/Name` and `in order: yes`. |
| Graph view | `core/graph.ts` `buildGraph(work, results, dates, collapsed)` → nodes (groups as boxes, collapsed groups as one node, rolled-up hours, status, dates) and edges (authored links and in-order chains, rerouted to collapsed boxes and merged; `ignored` when the engine drops them; `critical` along the "waited on" chain from the short or last-finishing item). Schedule results gained `startDay`, `doneDay`, `waitedOn`. `lib/graph-layout.ts` runs ELK layered RIGHT with `INCLUDE_CHILDREN` (80 between columns, set on every group since ELK reads spacing per container; positions relative to the parent, as React Flow wants). `graph-view.tsx` uses `@xyflow/react` 13 with custom `work` / `box` nodes and a `dep` edge; loaded with `next/dynamic` only when the tab opens. Links: drag from a right dot (valid ends computed once at drag start with `badDependency`; the rest are dimmed and refused); remove: select + Delete or the × on the arrow. Node click → Work tab, ancestors expanded, row scrolled to and details opened (a `reveal` counter, handled as render-time state adjustment). Handles have an 18 px invisible hit area so they stay grabbable when zoomed out. View-only below 1024 px. |
| Finish early | `finishEarly` (whole days, inherited like priority): compile plans the item up to N days before its deadline (`CompiledBucket.to`) and keeps the real date in `deadline`; a margin that would leave no days is ignored with a warning. Text key `finish early: 2d`; a field in the details panel; the timeline shows a lighter triangle on the planned finish next to the deadline marker; the explanation says "(2 days before its Dec 21 deadline)". |
| Range estimates | Fixed demand may carry `min` / `max` around its planned `hours` (text: `30m-2h, plan 1h`; `30m-2h` plans the middle). Compile adds `minDemand` / `maxDemand` (review extra scales all three; the review period must hold the extra on the min). Model: `Σx + s + k − e − o = planned` with shrink `k ≤ planned − min` at `shrinkWeight` (half the lowest priority-weighted shortfall cost, scaled by priority, floor 50), so every item's min beats any item's planned extra; `e ≤ max − planned` is free (locked or logged hours up to max aren't overshoot); nothing is planned above planned. Short = below the min; EDF and window checks use the min; precedence counts work as done once its min is in. Results: `minDemand`, `shrunk`, `slack` per item and `slack` per week (spread by hours), shown in the details panel, the Weeks view and the explanation. Derived demand has no ranges yet. |
| Whole quanta | Compile rounds fixed demand (planned, min, max) up to whole 15-minute quanta (`upToQuantum`) and caps an item's min session at its demand. Before, a 10m item could only be met by overshooting into a 30m session, so in an overcommitted plan it was the worst use of capacity and was cut first. The details panel says "Planned as 15m" when it rounds. |
| Essential work | `essential` (inherited like priority; text `essential: yes`, a switch in the details panel). Shortfall below the min costs `WEIGHTS.shortfall × 20 × priority` instead of `× priority` (`shortfallWeight` in `model.ts`), so essential work is cut only after every non-essential item, with priority still ordering among essentials. `schedule.ts` adds one issue listing fixed items that get no time at all (an error if any is essential) ahead of the per-item shortfalls, which are prefixed "Essential:" when they apply. |
| Overcommit summary | `overcommitSummary` (`core/overcommit.ts`) when anything is short: total short, the earliest deadline where demand passes capacity, cuts grouped by top-level work, and up to three suggested fixes with what each recovers: extra hours on up to 3 days (weekends first, ~3h a day), a lower weekly rate (lowest-priority non-essential), or, when only an early deadline is the problem, moving a deadline to the plan end. Plain arithmetic; tests check each fix reduces the shortfall when applied. Per-item shortfalls and per-deadline gaps fold under it. **Apply** makes one new version. |
| Whole-plan text | `planToText` / `parsePlanText` (`core/plan-text.ts`): sections `# plan`, `# week`, `# changes`, `# approximate`, `# work`, `# pins`, each parsed by its own parser; errors are renumbered to lines of the whole text. Header → **Plan as text** copies it or loads a pasted plan as one version. `npm run plan -- file.plan.txt [--days]` prints the schedule (also reads `.shed.json` exports). `examples/*.plan.txt` are the bundled examples as text. |
| Events | `events` (one-off `date` or repeating `weekdays` between `from`/`to`), `eventChanges` (cancel / move / replace one occurrence) and `holidays` (cancel categories over dates), all top-level in the plan (`core/events.ts`, text in `core/events-text.ts`). Compile expands each date's occurrences and takes them off capacity **before** dated changes: with a week grid only the overlap with available time counts; without one the weekday hours include events, and the rest is laid out from 09:00 around them. Buffers (`before`/`after` minutes) block time too. A replacement keeps its slot through a holiday. The solver never sees events. Edited as text in Schedule → Events; a day's detail can cancel, restore or replace one occurrence. Categories get a colour by name (`core/categories.ts`). Not built yet: hand-picked variants (5) and "arrive at / leave at" (4b). |
| Clock-time day layout (L2) | `layoutDay` places each day's hours at clock times inside the day's free windows (`CompiledDay.windows`, minutes since midnight). Order: timed pins at their time (`locks[].start`), then pieces round-robin by deadline with prerequisites first; items with `when:` (morning / afternoon / evening / `18:00-22:00`, inherited) claim their range first. A day's time for an item stays in **one piece** unless mixing is high (> 0.66) or its `sitting` max (inherited, `sitting: 1h-3h`) is shorter; it is never split below the sitting min, and L1's min session becomes `max(minSession, sitting min)`. Time that doesn't fit is placed after the day and flagged `outside`. Without a week grid the windows are a guess, so preferences and pins may use any time not taken by events (`soft`). |
| Calendar view | Results → **Calendar**: a week at clock times with free windows, events (with buffers) and planned blocks. Dragging a block **moves** it: a timed pin at the new day and time, and untimed pins that hold the item's other hours on both days (0h on the old day), so the solver doesn't put the time back. |
| Daily loop (P2) | Work `status` (inbox / backlog / next / dropped, inherited; only next is planned) and `today` (Big 3 date: a floor of one session that day). Done is a log mark: demand becomes what was logged, nothing after. Today mode (header switch; phones start there): agenda at clock times, check-ins per block (`block: "HH:MM"`, laid out as done pins), Re-plan from now (`replanFrom = today` plus the current time: today keeps check-ins as floors and only plans free time after the next quarter hour), Accept (log `accept` entry), and the changes since. The model pays `WEIGHTS.stability` per quantum away from the accepted plan for items it included; unchanged days keep accepted block times. Quick capture (`core/capture.ts`). Import of the same plan merges (`core/handoff.ts`): logs by id, version trees by node union, a conflict keeps the newer head and the other as branch "other device". PWA: `app/manifest.ts`, `public/sw.js` (production only), icons from `scripts/make-icons.mjs`. |
| Markers, reminders, checklist (P3) | `markers` (dated, never planned; a task's `deadlineMarker` reads its date, resolved at the start of compile), `reminders` (offsets in days before a marker or a task's deadline; `nudgesFor` shows the latest due one until ticked), `checklist` (tiny habits by weekday: their minutes come off each day after events, ticks are log `tick` entries `check:<id>`). Text sections `# markers`, `# reminders`, `# checklist`; editors in Schedule. Today shows markers for the next 3 days, nudges and the checklist; Calendar shows markers in the day header. **Review** mode (`core/review.ts`): planned (accepted plan, else current) vs checked-in hours per top-level area, overdue, inbox triage, backlog, done this week, checklist streaks, next week's markers, accept. |
| Routines (P4) | **Weekly totals:** a rate with `each: true` compiles to one target per calendar week (`CompiledBucket.weeks`, partial weeks prorated) and the model has one demand row per week with its own shortfall / shrink / spare tiers, so one week's surplus never covers another's gap. **Preferences:** `prefer` (weekday → hours) weights the ideal-pace spread instead of capacity. **Generated work** (`core/generate.ts`): an event's `generates` makes one task per occurrence with a window relative to it, ids `eventId@date#n`, under a group per event, added at the start of compile; cancelled or replaced occurrences make none. **Fewer days per item:** the ideal pace is grouped into ~1h30 sittings (`WEIGHTS.sittingHours`, not when dependencies drive the pace or mixing is high) and fixed items that could span days pay `WEIGHTS.dayUsed` per day touched. **Per-unit ranges:** derived items may have `minPerUnit` / `maxPerUnit` (`10 topics x 1h-2h`). |
| Import and export (P5) | **Calendar export** (`core/ics.ts`, header → Send to calendar): RFC 5545 with folding and escaping; events as one VEVENT per occurrence, planned blocks from the accepted plan for the days it covers and the schedule otherwise, markers as all-day (or timed) events with reminders as VALARMs at 09:00 on the day, optional alarms before blocks and events; UIDs `block-work-date-n`, `event-id-date`, `marker-id`; floating local times. **Notion import** (`core/notion-import.ts`, header → Import from Notion): CSV parser, column guess (remembered per header set in localStorage), Notion/Spanish/ISO date formats and `A → B` ranges, estimates parsed (never from dates), rows classified as task / inbox (no estimate) / backlog / marker (planning or reminder names, or a date with no estimate) / done (skipped); one version, under a group per area. |
| Phone (P6) | An **Install** button in the top bar (`InstallButton`: installs via `beforeinstallprompt` where the browser offers it; on iOS explains Share → Add to Home Screen; hidden once installed or dismissed). Check-in buttons are 36px on narrow screens. The Calendar keeps a 36rem minimum width and scrolls sideways; blocks use `touch-action: none` so a finger drag moves them. On screens under 768px the solver stops after 4s with a 3% gap (`solveOptions` in `use-planner.ts`). |
| Today overview | `dayOverview` (`core/today.ts`) feeds the Today screen: done / ahead / planned hours, Now and Next, a one-line day strip with a now marker, the agenda with a now line, each block's task progress ("1h of 6h · 5h left · due Dec 9"), time logged outside the plan (check-ins at a time with no matching block, shown dashed), a Completed list, tasks whose logged time reached the estimate (Done, or +30m / +1h / +2h on a fixed estimate), and, when not already re-planning from today, how far the day is off the plan (blocks past and not checked in, skipped or partial time, time outside the plan) with a Re-plan button. **Log time on something else** records a check-in at a time on any task. **Done tasks are history:** every day holds exactly what was logged, re-plan or not, and the Plan sidebar shows them struck through ("done 1h"); inbox, backlog and dropped items are faded with their status. |
| Today layout | 60% of the page on wide screens (full width on phones), full task names. Order: the timeline first (the agenda, then the summary with the day strip, then completed), Big 3 (a dialog lists every open task by project with time left, due date and time planned that day; at most three), the checklist, Log time on something else, Add a task, then what needs a decision (off-plan warning, catch up, used-up estimates, Re-plan from now), then Accept. Clicking a task opens its details to the side (a bottom sheet on phones) with **Jump to location in plan** (switches to Plan and opens it in the sidebar). **Focus** (a switch, remembered) shows only the task to do: the block on now, else the next one not checked in, else the earliest still open from earlier today, with time left in the block and in the task before its deadline. |
| Quick capture | `core/capture.ts`: length, day, pinned time, `by HH:MM` (also until / before / hasta / antes de; today unless a day is given: due that day, `when: now-HH:MM`, and re-plans from now when it's today), `before / after <task>` (matched to an existing task by name; before adds the new task to the target's `after`), `#Project` (several: one task each), `!`. Without a length, day or link it goes to the inbox. Today's panel shows the understood values as chips and offers buttons for each (they override the text). More in TODO "quick capture". |
| One way to find and create | `task-list.tsx` (`TaskList`, `ProjectList`) is the one list of tasks/projects (rows from `core/task-rows.ts`: project, status, time left, due, today, shortfall; grouped by project; ↑↓ Enter). Used by the task browser, the Big 3 dialog, the before / after picker and the project pickers. `quick-capture.tsx` (`QuickCapture`) is the one way to create a task: Today, the task browser ("Create ‘…’", pre-filled from `similarTask`: same project first, shared words; copies length, project, essential) and + Task in Plan. "Due" is its own field; `due Fri`, `by tomorrow`, `due 2026-12-12` in text. **Autocomplete** like @ mentions: after "before" / "after" the rest of the line filters tasks, after "#" projects (↑↓, Enter / Tab picks, Esc closes). **The search box is the input:** in the task browser, when nothing matches the Add a task options appear under the search box (Enter adds), and Ctrl+Enter switches to add mode at any time (`QuickCapture` in `bare` mode with controlled text and an imperative `submit`). |
| Task browser | `task-browser.tsx`: one searchable list of every task (name, project, notes), opened with Ctrl/Cmd+K, `/` (when not typing) or the search icon in the top bar, from any mode. Filters: open, planned today, overdue, due in 7 days, inbox, backlog, done, dropped, all; and a project. Each row shows project, status, time left, due date (red when overdue), time today and any shortfall, with: Big 3 today (at most three), find in plan (also a click on the name, or Enter on the highlighted row; ↑↓ to move), mark done / reopen, status, delete (confirmed; undo brings it back). |
| Events in a project | An event can name its project (`#SO` after the title in the event line; `project` in the schema). What it generates goes into that project unless a `makes …` option names others, named by its day ("Write flashcards Tue Dec 1"). |
| Recurring events and series | Generic: classes are one case (meetings, rides, tutoring too). Events can have a `kind` (theory, lab) and a `place` (room). A project's **series** (`series[]`, `core/generate.ts` `labeledOccurrences`) labels each occurrence: position in its week, a kind (event default, then `byPosition`, then the `sequence` item, then dated `changes`) and a topic (from the sequence); replaced occurrences aren't part of it. Series **rules** per kind generate tasks like event `generates`, and any generator's window can end at the next occurrence (`until: { kind?, on? }`: "until next theory" = the day before, "due next lab" = that day). Text: one block per project in Schedule → **Recurring** (`category:` once per block, `each:` for rules on every occurrence) and `# recurring` in the whole-plan text (`# classes` still reads; `core/series-text.ts`). **Timetable** (temporary, `timetable-editor.tsx`) edits the same on a weekly grid: pick a project, drag on a day to add a time, click one to change day, hours, kind or room; per project a category, kinds by week and rules as form rows (which occurrences, task, minutes, window, time of day); works on a copy, Save applies it as one undo step. **Paste timetable** (`core/timetable.ts`) reads a grid (weekdays across, hours down, "SO (IWM32)") or lines ("Martes 9-11 SO (IWM32)"), merges consecutive hours, and adds class events per subject project plus optional rules for every class. In Today, an event has **Cancelled / Moved / Replaced** for that day (re-plans today). |
| Projects in the outline | The Plan sidebar is **Projects** (`isProject`: a top-level item with tasks, or an empty top-level group). Projects come first; top-level tasks with time of their own and no parts are listed last under **No project**. Buttons: **+ Project** (an empty group) and **+ Task** (into the selected project, else No project). A task's details have a **Project** picker (move it, or create a new project). |
| Projects | A project is a top-level group (`core/projects.ts`); no new concept in the model. Something for several projects becomes one task per project, each under its project (created if missing), so time, progress and deadlines stay apart: quick capture with several `#tags`, generated work with `#SO #IRM` after a `makes …` option, a Notion row whose area cell lists several areas, and **Split by project…** in the details panel (`planSplit`: each copy gets an even share of the time; logged hours, then pins, are handed out in order up to each copy's length, and the accepted plan's blocks are re-issued the same way, so nothing already in the calendar moves; check-ins move as remove + new log entries; a confirm shows who gets what; a trailing "(SO, IRM)" is dropped from the name). Today shows each block's project as a small label. |
| Catch up | Today (on today only) shows blocks on earlier days since the last re-plan that weren't done, by task (`missedSinceReplan`: not checked in, skipped or partly; a whole-day check-in settles the day), with Re-plan from now, which settles those days and puts the missed time back into the coming days; and overdue tasks (`overdueWork`, shared with Review: deadline passed, still planned, not done) with Done, +1 week and Backlog. |
| Benchmark | `core/fixtures/real-run.json` is the first real run with names replaced (~77 items, 600 binaries). `benchmark.test.ts` prints its solve time; every phase must keep it around a second. |
| Lengths and help | Every length field is a `DurationField` (`fields.tsx`, parser in `core/duration.ts`): text like 1h20m, 45m, 1.5h, 1:30, 2d, 1w 2d (Spanish words too), a bare number in the field's unit; while focused it shows what it read, an error if it can't, and one-click lengths; up/down arrows step; leaving tidies the text. `InfoTip` (an (i) that opens on hover or click) explains settings: `SectionTitle`, `Field` and the modifier chips take an `info` prop. |
| Schedule view | A top-level **Schedule** mode (Today · Plan · Schedule · Review): every day of the plan (and a week either side) with its free hours (amber when the day has its own change), classes and events (struck through when cancelled, amber when replaced by a test), holidays and markers (`core/schedule-edits.ts` `scheduleDays`). Click a class: cancel, other hours or a new room, for this one or *this and every following weekday* (splits the event at the date for that weekday, moving later one-off changes with it), replace it with a test (generates nothing, the rest of the slot is free), back to normal. Click a day: its hours (day off, set, back to normal, trimming a range), holidays, a one-off event, markers with reminders, plan start / end. Drag across days: no events of chosen categories (a holiday), no time or only N h a day, optionally a marker. A command box reads the same as text (`core/schedule-command.ts`: "no class Dec 8", "away Dec 24 - 26", "SO Dec 18 is a 1h test", "IRM from Jan 12 11:00-13:00", "IRM room TIT41 from Jan 12", "exam Jan 20 SO final", "plan ends Jan 31"; ranges like "Dec 9-12", "Dec 22 - Jan 7", Spanish months). Every change is one `ScheduleEdit` applied to the existing lists (holidays, capacity exceptions, event changes, markers, reminders, events, horizon) and previewed first: generated tasks added or removed (split events matched by name) and the change in free hours. |
| Week view | Schedule has two tabs: **Dates** (the calendar above; "Days" or **One week** at clock times, `dates-week.tsx`: the routine as it really falls on those dates, with changes, holidays, routines moved to fit and commutes) and **Routine** (`week-pattern.tsx`, first called Week): what repeats, on one grid (06:00 to 24:00). Free time is the green background: paint or erase it across days (creates `capacity.weekGrid` from the hours per day if there was none; "Use hours per day instead" drops it), or set hours per day when there is no grid. Repeating events and each project's recurring times sit on top in lanes; drag on a day to add one (a recurring time in a project, which creates the project, or a plain event), click one to edit days, hours, category, kind, room and dates, with the project's rules alongside (`project-rules.tsx`, shared form rows). The daily checklist is a row under the days. Every edit is one undo step. It replaced the temporary Timetable dialog; Recurring → Week opens it. |
| Sidebar fallbacks | The Schedule sidebar keeps simple editors as a fallback to the calendar and the text: events, markers (with reminders as days before), reminders on task deadlines and the daily checklist as rows, beside known changes and approximate rules. One-off changes (event, date, cancelled / other hours / replaced by, with a warning when the event doesn't happen that day) and holidays (name, dates, categories to cancel) have rows too. All of these lists use `FoldList`: one line per item, click to open its editor (one at a time, a new item opens by itself), and "Show N more" after five. |
| Generated tasks in Projects | Tasks made by recurring events are never listed one by one in the Projects tree. Each project with some gets one italic line under it: "~3 tasks a week from recurring (prep, review, finish) ~2h30/wk" (an average over the plan; the tooltip names the events, the rules and the totals). Clicking it opens Schedule → Week. |
| Repeating tasks | `repeat: { every: N, window? }` on a task (`core/repeat.ts`): the task is a template and each occurrence (from its Starts, or the plan start, every N days until its Deadline or the plan end) is its own task inside it (`id@date`, made with the other generated work), from that day until the day before the next one, or within `window` days (0 = on the day). Occurrences inherit its session rules and `when`; `withGenerated` gives the template no time of its own. Text key `repeat: every 10 days, on the day`; quick capture reads "every 10 days", "every 2 weeks", "cada 10 días" and "at night" (21:00-24:00), "in the morning"…; a capture date becomes the first day. Task details: Repeats (every N days; before the next one / on the day / within N days). In Projects the template shows "30m each" and one line: "every 10 days: 3 in the plan · next Dec 11". **Repeating groups:** a task with parts can repeat too; each occurrence copies the group and its parts (`part@date`, inside `group@date`), keeping "in order" and links between parts, with the occurrence's dates; the template and its parts get no time (`asTemplates`) and the parts aren't listed in the task browser. A mentoring week = Mentoring (every week, in order): Prep 45m, Session 1h, Plan next 15m. **Pick the day:** `pickDay: { ahead }` on a repeating task or a part of a repeating group (task details "Ask me to pick the day", text `pick day: 3 days ahead`): from `ahead` days before each occurrence until its last day, while it isn't pinned at a time, a "Pick a day" card in Today and Review lists it with its days and a time (`pickDayPrompts`); Pin adds a timed lock on that occurrence's copy (`pinOccurrence`, replacing an earlier pick), and the group's order puts the prep before it. |
| Export file name | The plan export is named "‹plan name› v‹N›.shed.json" (with "(‹branch›)" off main). N is the version's place among all versions in the order they were made, so each version keeps its number and newer edits get higher ones. |
| Planning from today | No re-plan switch: once today is inside the plan, days before today are settled (fixed to the log, 0 if nothing logged) and every change plans from today on (`settledBefore`, used by compile for frozen days, actuals and the accepted plan). An explicit `replanFrom` only matters for "re-plan from now" on today. `planAhead` ("Plan past days too (what-if)" under Schedule → Horizon; text `plan past days: yes`) keeps past days open. The header says "Planning from today". Catch up then lists what the accepted plan had on the last 7 days that isn't logged (`missedFromAccepted`): the time is already back in the plan; **Did it** logs it on those days, **Skip** settles them with a 0 check-in. |
| Flexible events and fixed times | An event with `flex: { earlier, later }` (minutes) is a routine (lunch, dinner, the gym): each day it goes to the free time closest to its preferred time within that range, around fixed events and their buffers and earlier-placed routines (`placeFlexible` in `occurrencesOn`, so capacity, Today and the calendars all agree); with no room it stays put, marked `stuck` (what it overlaps): the plan warns once per routine with its days ("Lunch can't move clear of ALP on Wed Dec 9, … (it may move 60m later), so it overlaps…") and Today shows "overlaps ALP" on it. On the Week grid routines don't take a lane: fixed events keep the full width and a routine over one is drawn on top from a third of the width. A one-off time change fixes it for that day. Text `flex -30m +3h` / `flex ±30m`; "Flexible: may move … earlier, … later" in the Week editor and the event rows; dashed and "~" on the Week grid; "usually 14:00" in Today. **Fix time:** Today's event rows have Fix time (a one-off time), and a task's popover fixes it (or this occurrence) at a day, time and length (a timed lock; Unfix removes it). **Unpicked days wait:** an occurrence that asks to pick its day is held at the end of its window (its last two days, never today while later days remain) until picked (`deferUnpicked`). |
| Generated task names | Every generated task (event rules, repeating tasks and groups) is named with the ↻ mark (`core/gen-name.ts` `genName`): "Prep ↻ Tue Dec 8" (the occurrence's date, the default), "Prep ↻ W50" (its ISO week number), "Prep ↻ 7–13/12" (its week's dates, Monday to Sunday) or "Prep ↻" (no date). Plan setting `generatedNames` ("Generated task names" in Schedule → Recurring and at the foot of Projects; text `generated names: week`), overridden per repeating task (its Repeats field; work text `names: none`) and per project for its recurring events (its rules; block line `names: week`). In Today the ↻ (with its date) is a chip after the name, in rows and in a task's details: it opens what made it (`generatedSource`): the class in Schedule → Dates, or the repeating task in Projects. |
| Work window and work hours | The painted week (or hours per day) is the **work window**: when work may happen; events, routines and commutes cut their own holes, so paint it without gaps for meals. `capacity.workCap` (per weekday, null = no limit) is **how much**: each day plans at most that, inside what the window leaves; known changes still decide a date. Week view: "Work at most" per day, headers "10h window · ≤5h"; Today notes the cap; week text `Mon 09:00-21:00, at most 5h`. |
| Places and commutes | `places` (name, one `home`) and `travel` (minutes between two places, either way) (`core/places.ts`). No rooms: an event's `place` is one of the places (`at uni`), else its project's usual place (`Series.place`: "Usually at" in the project's rules, block line `at: uni`) (`eventPlace`). Old plans: a room listed under a place became that place (`migrate`); other leftover values show as "(not a place)" in the picker, with "add as place". Paste timetable skips rooms. `layDay` lays out each date: changes and holidays, then routines, then commutes (`commutesFor`): each day starts and ends at home; leaving home arrives just in time, leaving elsewhere goes right away, same place = no commute. Commutes block time like events (`withCommutes` in capacity, Today, the calendars). A routine with a place only goes where the trip there and back fits without making the day's travel worse (lunch at home waits until you're back; the gym adds its trips). A routine **at home** never adds a trip home just for itself: if you're out with more there later (lunch between classes), or can't get back in time, it happens where you are at the closest free time (`away: "home"`, "not at home" in Today); dinner after an evening class waits for the trip back. Other routines that can't get there stay put, `stuck`. The Week grid draws commutes from the weekly pattern alone (every repeating event, no date ranges, holidays or one-off changes). Warnings: commutes that don't fit their gap, and travel times not set. UI: Places panel in Schedule (home, travel times; text `# places`: `home (home)`, `uni`, `uni - home: 1h`), a place picker on every event editor (and "Place from this day on" in Schedule → Dates), hatched commutes on the Week grid (on the next such weekday), "⇢ 13:00 home" in the Dates calendar, commute rows in Today. |
| Deleting from Today | Each task block in Today (and a task's details) has a delete button. A normal task is deleted (with a confirm; undo brings it back). A generated task is removed for that occurrence only: its id goes into `dismissed` and it isn't made again (a removed group copy takes its parts); its time frees up. Bring it back from the class's panel in Schedule → Dates ("1 removed · bring back", edit `restore-tasks`) or the repeating task's line in Projects. |
| After the class, really after | A generated task whose window starts on the class's own day gets `notBefore: { date, minute }`: the class's end plus its `after` buffer, or the end of the commute that leaves right after it. Buckets carry it to the day layout (`LayoutCell.notBefore`), which never places that task earlier that day (like a prerequisite). Other days are unchanged. |
| Get ahead | In Today, when nothing is planned and no event is on right now and the free stretch until the next thing is at least 10 minutes (up to 2h when nothing comes later), a card shows "26m free until SD · use it to get ahead" with up to four open tasks with time left (`getAhead` in `core/today.ts`): those it can finish in the gap first, then by deadline. "Do now" pins that much of it at the gap's start (a timed lock), so the plan takes the time off later days. Dismissable for that gap. |
| Short timeline | Today's agenda shows, for today only, up to 3 blocks before now (the current one included) that started in the last 5 hours; the rest sit behind "Show N earlier", and "Show less" folds them back. Everything after now shows. Other days show every block. |
| Work during it | On the event happening now, Today offers "Work during it": a one-off change `free: "HH:MM"` (now, rounded down to 5 minutes; kept alongside a move or replace). The event still happens, keeps its commutes and the tasks it makes, but from then to its end that time is added to the day's windows (`freedSpans`, minus other busy time), whatever the typical day says, and today re-plans. "Busy again" takes it back. As text: `2026-12-02 SD: work from 17:40`, or `… · work from 17:40` after another change. |
| Slots | A range on one day you choose to change (`slots`, core/slots.ts), kept grouped until taken back. Choose it in Today (Slot → click blocks, or From now) or by dragging on empty time in the Plan calendar. Focus / Split: the range's free time (minus events, commutes, cleared slots) goes to one task or is divided in order (even shares, or set minutes), as timed pins tagged `slot`; each task keeps its other hours that day as an untimed pin. Clear: the range is busy time (no work). Free & refill: what was there gets a per-day ceiling (`ceiling` in the model) and is kept out of the range in the layout (`avoid`), so other work fills it. Swap: two ranges trade contents as split slots. Another time: idle time on later days up to the deadline, or another task's block to take. Suggestions come in two lists, that day's tasks and every other open task, ranked by same project, finishable in the slot, short, deadline; one that waits for something unfinished is allowed with a warning. Every change shows a preview first; today's re-plan from now. |
| Examples | Header **Examples** dropdown (`EXAMPLES` in `core/examples.ts`): *Finals* (student, the default), *App release* (nested work, own time on a parent, inherited deadlines and priority, rates inside a parent) and *Too much work* (the overcommit summary) and *Class weeks* (events, an exam replacing a class, a holiday, `when:`, sittings, a timed pin). Loading one is a new version, so undo brings the previous plan back. |
| Day layout (L2) | Replaced by the clock-time layout above (P1). |

## 10. Open items
- Branch **compare view** and history **tree view** (data model ready).
- Risk indicator for approximate rules ("bad case: X h short").
- Clock-time day windows for L2 (e.g. "study 9:00–13:00").
- Objective weight tuning; possibly lexicographic solve (shortfall first, then shape).
- How `fill` and `share` interact when both target the same residual (v0.1: fill wins on its weekdays).
- Progress targets per sub-item (topics, past exams), not just per bucket.
- Locks UI ("keep this week as is"), accepted-schedule snapshot.
- AI input layer (NL → rules, syllabus → derived demand).
- Graph view: calendar (Gantt-like) axis as an alternative layout; creating and renaming items from the graph (§3.7).
- Partial dependencies and lags; affinity (agreed for later, §3.6).
