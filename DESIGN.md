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
- **Actual:** logged time spent (bucket, day, hours). Past days are locked to actuals on re-plan.
- **Re-plan** = horizon start moves to today, past locked to actuals, remaining demand = demand − done, solve again.
- v1: basic logging of what happened. Later: integrations, AI-assisted input of changes ("Physics is smaller now", "lost Thursday").

### 3.5 Modifiers
Quick global/per-bucket transforms the user can toggle instead of editing many entries. The input "draws a picture"; modifiers reshape it.
- **Buffer** — reserve X% (or X h/week) of capacity unallocated.
- **Ramp-up** — increasing intensity toward each deadline (optional; default off — shape follows user input directly).
- **Review block** — extends study time before a deadline (optional; default off). Implemented as extra demand concentrated in the last N days of the window.
- **Mixing level** — global default for §3.3 `mixing`.

Modifiers compile into constraints/objective terms; they never mutate the user's base input.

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
- **Layout:** timeline-centred workbench (mix of "workbench" and "timeline-first"). Left inspector with *Subjects* / *Availability* tabs; main area = modifier chips → feasibility banner → shared day timeline (capacity + allocation on one axis) → results (Weeks / Days heatmap / Explanation) + day detail.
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
| Text views | "Text" toggles on Typical week, Known changes, Approximate and Subjects show a live, editable text form (`core/text-format.ts`). Valid text applies on every keystroke (coalesced into one version); invalid text shows line-numbered errors and applies nothing. Week lines are `Mon 7h` / `Mon 09:00-12:00, 13:00-17:00` / `Sun off`; any range makes it a calendar grid (hour-only days get a 09:00 block). Known changes are `<date>[..<date>] off|= 2h|+1h|-2h|x0.5 [label]` per line (ids kept by position; painted days are not shown and are preserved). Approximate rules are `[<date>..<date>] 3 x 2h [label]` or `80% full, rest 3h [label]`; without dates a rule covers the whole horizon. Subjects are a name line + indented `key: value` lines (`time:` required). Subjects keep their ids by name, then by position (renames keep logged hours). Printing then parsing is lossless (tested). |
| Sidebar | Desktop sidebar width is resizable by dragging the separator (280px to 60% of the window), arrow keys step 16px, double-click resets to 22rem; width saved in localStorage. |
| Day layout (L2) | Abstract day timeline (offsets from start of study time, not clock times). Blocks → one session per bucket; interleaved → ~1–2 h pieces round-robin, never below min session. |

## 10. Open items
- Branch **compare view** and history **tree view** (data model ready).
- Risk indicator for approximate rules ("bad case: X h short").
- Clock-time day windows for L2 (e.g. "study 9:00–13:00").
- Objective weight tuning; possibly lexicographic solve (shortfall first, then shape).
- How `fill` and `share` interact when both target the same residual (v0.1: fill wins on its weekdays).
- Progress targets per sub-item (topics, past exams), not just per bucket.
- Locks UI ("keep this week as is"), accepted-schedule snapshot.
- AI input layer (NL → rules, syllabus → derived demand).
