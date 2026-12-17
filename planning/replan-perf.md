# Re-plan performance: analysis and profile (9 Dec 2026)

Measured on the real plan (20 days, 80 scheduled items, 51 pins, 608 versions, 31 MB file) and on
synthetic 2× / 3× copies of it (k back-to-back copies: k× the horizon and k× the work).
Tool: `npm run profile -- <plan.shed.json> [--scale 1,2,3] [--reps 5]`; in the app, `__shedProf = true`
in the console, then read `__shedProfLog`.

## 1. How a re-plan happens today

```
any edit (a keystroke in a name, a drag, a check-in)
  └─ update(mutator)                       use-planner.ts   main thread
       structuredClone(head inputs) → mutator → H.commit (a new full snapshot in the tree)
  └─ setTree → the whole Planner re-renders with new `inputs`
  ├─ after 300 ms: save the WHOLE tree + log (all 608 snapshots)    main thread
  │     desktop: JSON.stringify 31 MB → Tauri IPC → write file
  │     browser: IndexedDB put (structured clone of the tree)
  └─ after 150 ms: schedule(inputs, log)                           MAIN THREAD except HiGHS
        parse (zod) → solveInput (read log) → compile → buildModel (LP text)
        → worker: HiGHS MILP           (a newer edit terminates the worker: 4 MB WASM reloads)
        → quantize → layoutDay per day → buckets/issues → overcommit → explain
     └─ setSched → the whole Planner re-renders again
```

Nothing asks whether the edit can change the plan: a name, a colour or a note costs the same as
an estimate. Undo re-solves a state that was solved a second ago. Sync (when on) also runs on every
tree change, but it sends only new versions.

## 2. The cases profiled

| # | case | kind | what it must redo, at least |
|---|------|------|------------------------------|
| 1 | no change (re-solve the same input: undo, refocus) | none | nothing |
| 2 | rename a task, one keystroke | cosmetic | the rows showing the name |
| 3 | edit a task's notes | cosmetic | the notes field |
| 4 | change a task's colour | cosmetic | that task's blocks |
| 5 | estimate +1h | model | the plan |
| 6 | deadline −2 days | model | the plan |
| 7 | add a dependency | model | the plan |
| 8 | add a new 2h task | model | the plan |
| 9 | Big 3: mark for today | model | the plan |
| 10 | pin 1h today | model | the plan |
| 11 | day hours: set today to 8h | model | the plan |
| 12 | plan option: mixing 0.5 → 0.8 | model | the plan |
| 13 | check in 30m today | log | the plan |
| 14 | mark a task done | log | the plan |
| 15 | per-edit app costs: commit, save, load | app | the new version only |
| 16 | the same at 2× and 3× size | scale | |

## 3. Results

### Engine (Node, warm, median of 5; the browser worker is within ~±30% of this)

| scale | days | items | free cells | binaries | LP | root LP alone | compile | buildModel | MILP solve | post (layout+explain) | **total** |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1× | 20 | 80 | 253 | 415 | 104 KB | 16 ms | 23–43 ms | 3–7 ms | 30–61 ms | 10–25 ms | **67–153 ms** |
| 2× | 40 | 206 | 1302 | 1697 | 437 KB | 123 ms | 310–810 ms | 20–50 ms | 1.7–4.0 s | 40–200 ms | **2.3–5.1 s** |
| 3× | 60 | 359 | 2940 | 3668 | 977 KB | 193 ms | 1.4–3.7 s | 36–113 ms | 2.5–9.3 s (limit 8 s) | 70–230 ms | **4.1–13.6 s** |

At 1× the cosmetic cases (2–4) cost the same as "no change", 67 ms, all of it wasted.

Where compile's time goes (1× → 3×): `compile.deps` 10 ms → 1.4 s, `compile.expand` 8 → 54 ms.
`post.explain` is 8 ms at 1× for ~80 lines of text.

### App (production build in Chrome, the real plan, typing 6 characters in a task name)

| | ms |
|---|---|
| render after each keystroke (whole Planner) | 63–80 |
| re-plan on the main thread (compile + model + post) | ~80 |
| HiGHS in the worker | 76 |
| render after the new schedule arrives | **317** |
| save (IndexedDB, whole tree) | **270–330** |
| save on the desktop: JSON.stringify of 31 MB (Node) | 130, then 31 MB over IPC and a file write |
| load at start: JSON.parse + validatePlan | 110 + 510 |
| HiGHS cold start (paid again after each cancelled solve) | 25–130 |

So at today's size, typing a name feels slow because of rendering and saving. The solver adds little.
At 2–3× size the solver and compile take over and the app stops being usable.

## 4. Theoretical best, per case

Bounds are the work the data requires on this machine: data sizes × ~10–100 ns per element for JS
loops, ~1 GB/s for producing text, and the solver's root LP relaxation as the floor of any MILP solve.

| case | must do | bound | today (1×) | today (3×) |
|---|---|---|---|---|
| no change / undo | look up the last result | < 0.1 ms (hash of the LP or of the inputs) | 67 ms + renders | 7 s |
| cosmetic (2–4) | change one string, render its rows, write ~100 B | < 1 ms | 70 ms/keystroke + 67 + 317 + 300 | 11–13 s |
| model / log edits (5–14) | compile O(cells + edges), LP text, MILP, layout, render what changed | compile ~1–2 ms, LP text ~1 ms (1×) / ~5 ms (3×), MILP ≥ root LP: **16 ms (1×), 193 ms (3×)** | 95–153 ms + 317 render | 4–9 s |
| save after any edit | write the new version only | < 1 ms (one snapshot ~25 KB, or a diff of ~100 B) | 130–330 ms, growing with every version | same |
| load | read the head and its log | ~5 ms (head only), history read lazily | ~620 ms | same |

The gap between the root LP and the MILP (16 → 30–60 ms at 1×, 123 ms → 2–4 s at 2×) is
branch-and-bound. That is where the solver time goes as plans grow.

## 5. What makes it slow, ranked by how much it costs the feel

1. **Every edit re-plans.** There is no "can this change the plan?" check and no result cache. Names,
   colours, notes and undo all pay for a full solve and the re-render after it.
2. **Rendering cascades.** A tree change re-renders the whole Planner (60–80 ms per keystroke), and every
   new `Schedule` object re-renders everything again (317 ms), even when the plan came out the same.
3. **Saving rewrites the whole history on every edit.** That's 608 full snapshots (31 MB), stringified or cloned
   on the main thread, and it grows with every version for as long as the plan is used.
4. **The engine runs on the main thread.** Only HiGHS is in the worker. Compile, model and post-processing
   (40–80 ms at 1×, seconds at 3×) block input.
5. **Algorithmic hot spots**, all quadratic or worse in the number of tasks:
   - `work.ts`: `orderTree` rescans the whole list for each node (O(n²)), and `scheduledIn` calls it
     once per authored link, so `flattenDeps` is about O(links × n²). That's `compile.deps`.
   - `inherited` / `ancestors` build a Map on each call, so `flattenWork` is O(n²).
   - `formatShort` builds a new `Intl` formatter on each call (most of `explain`).
   - The UI's `badDependency` runs `flattenDeps` twice per candidate in the Waits-for picker.
6. **Cancelling a solve kills the worker**, so the next solve reloads and recompiles the 4 MB WASM.
7. **The MILP's branch-and-bound grows superlinearly** with binaries: 415 → 1697 → 3668 binaries take
   30 ms → 2–4 s → the 8 s limit.

## 6. Proposed order of work

A. **Don't re-plan when the plan can't change**
   1. A result cache keyed by a hash of the LP text (LRU, about 16 entries). Names never reach the LP, so
      renames, colours, notes and undo skip HiGHS, and it is correct by construction (HiGHS is deterministic).
   2. A cheaper key before that: the inputs with name, colour, notes and link left out, plus the log and
      `now`. On a hit, reuse the last schedule and only refresh its labels. No compile, no model.
   3. Keep the `Schedule`'s identity (and its days' and buckets' identities) when they came out equal,
      so views don't re-render.

B. **Move the whole engine into the worker.** Put compile, model, solve and post there, so the main thread only
   gets the result. Keep the worker alive across superseded solves: drop stale results by sequence
   number and keep a second, pre-warmed worker for when one must be killed.

C. **Fix the quadratic spots** (`orderTree`, `scheduledIn`, `flattenDeps`, `inherited`, `formatShort`,
   `badDependency`) with indexes built once per compile. This takes compile to O(cells + edges), about 1–5 ms.

D. **Save only what changed.** Store versions one per record or file and append the new one (IndexedDB:
   one row per node; desktop: an append-only log of nodes plus a small head file). Saving drops to the
   size of one version, and loading reads the head first.

E. **Rendering:** measure per component with the React profiler. Re-render a typed name only in its own
   row and the blocks showing it, and split the Planner so `inputs` and `sched` changes reach only their
   own views.

F. **The solver at scale**, after A–E:
   - fewer binaries: drop `y` where the minimum session is one quantum, and merge equal cells;
   - exact days only for the next ~2 weeks, with later weeks aggregated (one cell per item per week, then split);
   - give HiGHS the previous solution as a start (needs `setSolution` in the HiGHS build);
   - time limits that scale with size.

## 7. Done: steps A, B, C (and A3) — 9 Dec 2026

| change | where |
|---|---|
| Request cache (LRU 16): inputs + log + time + options → the last `Schedule`. Undo, redo and "nothing changed" are a lookup, with no debounce. The time is rounded up to the quarter hour (`planNow`), the only precision compile reads, so a hit lasts up to 15 min. | `core/replan.ts`, `lib/engine-client.ts` |
| Model cache (LRU 16, keyed by a 106-bit hash of the LP text + options): renames, colours and notes reuse the solve (the LP has no names; a test checks it on the real run). | `core/replan.ts` `cachedSolver`, in the worker |
| `shareSchedule`: a new plan keeps the old one's objects where they came out equal; if only `solveMs` differs, the old schedule itself comes back (React skips the render). | `core/replan.ts`, `use-planner.ts` |
| The whole engine (parse → compile → model → HiGHS → layout → explain) in a bundled module worker. At most one job per worker; a newer request waits for a short one (keeping the warm solver and its cache) and replaces anything queued; a job running > 400 ms is killed and a warm spare takes over. | `lib/engine.worker.ts`, `lib/engine-client.ts` (replaces `solver-worker-client.ts` and `public/solver-worker.js`) |
| Quadratic spots: child index for `orderTree` / `subtreeIds` / `rollup`, memoised `scheduledIn` and subtrees inside `flattenDeps`, one id map for `inherited` in `flattenWork`, `formatShort` without `Intl`. | `core/work.ts`, `core/dates.ts` |

Measured after (same machine, same plan):

| | before | after |
|---|---|---|
| compile, 1× / 3× (Node) | 23–43 ms / 1.4–3.7 s | 7–13 ms / 65–86 ms |
| explain, 1× / 3× | 8 ms / 70 ms | 0.1 ms / 0.4 ms |
| rename, per pause in typing (Chrome) | ~80 ms main thread + 76 ms solve + 317 ms render | 0 ms engine on the main thread; 38 ms in the worker, solve skipped; 46 ms render |
| undo / redo (Chrome) | full re-plan + 317 ms render | cached: 0 ms, then a 37–48 ms render |
| model edit (Chrome) | ~80 ms main thread + solve | ~0 ms main thread; 30–70 ms in the worker |

Still on the main thread: the render per keystroke (43–71 ms), the save (195–220 ms), the schedule render (~40–50 ms).

## 8. The fuller plan, from here

In order of what the user feels, each with its target.

**P1. Typing and editing (render per keystroke 43–71 ms → < 5 ms)**
1. Keep identities across edits: `update()` clones the whole head (`structuredClone`), so every task object is new after
   every edit and every row re-renders. Run `shareEqual(prevInputs, nextInputs)` after the mutator (≈0.5 ms) so only the
   edited task, its list and the root change.
2. Text fields (names, notes) hold their own state while typing and commit on a short idle (≈250 ms) or on blur, still
   under one coalesce key. A keystroke then re-renders one input.
3. React Profiler on (behind `__shedProf`), then split the Planner where it re-renders too much: context or props split
   by `inputs` / `sched` / `log`; long lists (the task tree, ~180 rows) virtualised or with memoised rows.
   Target: an edit re-renders only views reading what changed.

**P2. Saving and loading (save 195–330 ms per edit → < 5 ms; load ~620 ms → < 50 ms)**
1. Know what changed: `H.commit` marks new and replaced nodes (a coalesced edit replaces the head node).
2. Browser: one IndexedDB row per node (`[planId, nodeId]`) plus a small head row; save puts only the dirty rows.
   Load reads the head row and its node first and shows it, then the rest.
3. Desktop: keep `<planId>.shed.json` readable by the MCP server and sync, but write it off the main thread and less often
   (stringify in a worker; or an append-only `.shed.log` of nodes written per edit, folded into the `.shed.json` at idle and on close).
   Check the outside-change watcher (`mergeOutside`) against the new write pattern.
4. Smaller history: store a node as a diff against its parent, with a full snapshot every ~50 versions. 608 × 25 KB
   becomes roughly 1–2 MB; that also shrinks sync's uploads.
5. Validate only the head on load (`validatePlan` is 330–510 ms for all 608 versions); the history is checked lazily when a
   version is opened.

**P3. First plan on screen at start-up (now: load + cold worker + solve)**
1. Save the last `Schedule` with the plan (and its request key). Show it at once on start-up; when the key matches the
   current state there is nothing to solve.
2. Start the worker (and HiGHS) while the plan loads, not after.

**P4. The engine at 1× (worker 30–70 ms for a model edit)**
Worth doing only after P1–P3; it runs off the main thread now.
1. `compile.expand` (5–9 ms): generated and repeated work recomputed every time; memoise per work item by its own fields.
2. Layout only the days whose allocation changed (cache per day by its inputs), and keep those days' objects so their
   views don't redraw.
3. `buildModel` (3–6 ms): build the LP text from cached per-bucket pieces.

**P5. The solver at scale (2× 1.7–4 s, 3× 2.5–9 s; root LP 123 / 193 ms)**
1. Fewer binaries: no `y` where the minimum session is one quantum; frozen and past days as constants rather than columns;
   merge cells that can't differ.
2. Rolling horizon: exact days for the next ~14 days, a weekly cell per item after that (spread over the week's days by
   layout). That caps binaries near today's 1× size for any length of plan.
3. Two-stage answer: a quick solve (gap 5%, ~300 ms limit) shown at once, then the refined one, with "refining…" in the status.
4. Warm start from the previous solution. highs-js 1.x exposes no `setSolution`; it needs a custom HiGHS WASM build or a
   newer binding. Prototype it and measure before committing to it.
5. Time limit and gaps scaled to the size, so a big plan never hits the 8 s wall.

**P6. Keep it fast**
1. Benchmarks with budgets in tests: compile of the 3× synthetic plan < 150 ms, explain < 5 ms, LP cache hit on rename;
   these catch a quadratic coming back.
2. `npm run profile` stays the tool for engine changes; `__shedProfLog` for the app. Add the cached path and the worker's
   own timings to the profile output.
3. Smaller leftovers at 3×: `edfCheck` 22 ms (filters all items per deadline), `travelWarnings` 15 ms, `post.quantize` 13 ms
   (string keys per cell), `rankBy` (`indexOf` per item).

Suggested next: P1.1 + P1.2 (small, and they fix the per-keystroke cost), then P2 (the save is now the biggest
cost of every edit), then P3, then P5 before plans grow past ~4 weeks.

## 9. Done: P1–P6, with what was measured — 9 Dec 2026

Rule for this round: profile first, change only what the profile showed as slow. Every number below comes from the real
plan (608 versions, ~180 tasks). It was run in a production build with `SHED_PROFILE=1 next build --profile`, driven by
`scripts/profile-app.mjs` (headless Chrome over CDP: typing, undo, a model edit, a reload, with CPU profiles resolved
through source maps), or in Node by `npm run profile` / `npm run perf:check`.

### Results

| | before | after |
|---|---|---|
| keystroke in a task name, key → next frame | 62 ms median, 84 max (each key an edit) | **15 ms** median, 23 max (field only) |
| the edit, once typing pauses (300 ms) | — | 35 ms, then the replan in the worker |
| an edit's render (`edit → rendered`) | 62 ms | 28 ms |
| save per edit | 274–341 ms (Dexie structured clone of the tree) | **13–14 ms** |
| first save after a load | 208 ms | 14–21 ms (encoded in idle time after the load) |
| load (read + parse + check) | 444 ms | **54 ms** |
| plan on screen, from page start | 590 ms | **176 ms** |
| first replan after a load | 300 ms | **107 ms** |

### What was done, and why (the measurement that led to it)

**P1, typing.** The CPU profile of a keystroke showed three costs:
- **The closed plan-text dialog** (22 ms). `parsePlanText` ran on every render, and `workRef` made it O(n³).
  - It now computes only while open.
  - `workRefs()` gives every reference in O(n), and `parsePins` uses maps.
- **The closed task browser** (11 ms). It built `taskRows` (→ generated work → day layouts) on every render. It now builds
  only while open.
- **The outline (WorkPanel)** (20–29 ms):
  - `generatedSummary` went through `labeledOccurrences` → `layDay`, now cached per identity of the calendar inputs
    (generate.ts).
  - Each row was inline JSX, re-rendered for every edit. Rows are now a memoised `WorkRow`:
    - handlers take the row's id, so they stay stable;
    - the next block is passed as text;
    - lookups (parents, depth, results, refs) are indexed once per render instead of a scan per row.
  - `shareEqual` in `update()` keeps unchanged tasks as the same objects, so the memo holds.
- **Typing itself** (P1.2):
  - Names (outline, task panel, reminders, plan name) and notes now use `useDraftText` (use-draft-text.ts). The field
    keeps the text and commits after a 300 ms pause, on blur, before Enter/Tab/Alt-moves, or when it unmounts.
  - A keystroke no longer makes a version, a save or a replan.
  - The name field never saves an empty name; the field keeps showing what was typed.
- **`requestKey`** (`JSON.stringify` of the whole request) ran more than once per request (engine `cached` + `run`), so it
  is now kept per request object.
- **Not done (P1.3, splitting the Planner by context):** after the above, `render Planner` is ~19 ms per edit, and an edit
  is now once per pause, not once per key. Not worth the churn today.

**P2, saving and loading.**
- **Save (format v3).** Dexie's structured clone of the whole tree, 31 MB of version copies, was the cost. The record is
  now one string, the plan file in format v3 (`exportPlanJSON`).
  - Each version is stored as a delta from its parent (delta.ts), with a full copy every 64 versions down a line or where
    the delta is at least half the plan.
  - Each version's JSON is cached per node and parent, so a save encodes only new versions.
  - The real plan: 31.7 MB → 1.37 MB, decoded in 3.6 ms with an exact round trip.
  - Older versions are encoded in idle time after a load (`warmExport`).
- **Load.** The in-app split was:

  | step | ms |
  |---|---|
  | IndexedDB read | 4 |
  | `JSON.parse` | 10 |
  | decode | 28 |
  | schema check of all 608 versions | **435** |

  - The app's own copy now carries a schema stamp: `SCHEMA_VERSION` plus a hash of the schema's JSON Schema (`schemaStamp()`,
    7 ms once).
  - When the stamp matches this build, only the current version goes through the schema; every version still gets the
    structural checks. 435 → ~15 ms.
  - This applies only to IndexedDB (`importPlanJSON(text, { trusted: true })` in db.ts). Imported files and the desktop's
    `.shed.json` (edited from outside: merges, the MCP server) are always checked in full.
- **Not done:**
  - P2.2, one IndexedDB row per version: v3 plus the per-node cache made the save 14 ms, so the rows aren't needed.
  - P2.3, the desktop write: it uses the same v3 text, so it got the same gain.

**P3, start-up.**
- The plan now loads in 54 ms (P2), so the first replan was what showed: 300 ms, of which ~75 ms was spawning the worker
  and loading HiGHS after the load.
- The engine now spawns its worker when the planner mounts (`createEngine({ eager: true })`), in parallel with the load.
  300 → 107 ms.
- **Not done (P3.1, saving the last schedule):** a stored schedule is only valid for the same request key, which includes
  `now` rounded to 15 min. It would help only reloads within the same 15 minutes, and it would be a second thing to keep
  in step with the plan. Not worth it at 107 ms.

**P4, the engine at 1×.** Warm worker total 35–56 ms for a model edit, off the main thread. Not a problem today; nothing
was done.

**P5, the solver at scale.**
- Measured with `npm run profile -- --scale 1,2,3` (synthetic: the plan stretched to 40 and 60 days):
  - 2×: compile 5–8 ms, `buildModel` 15–45 ms, **solve 2.1–5.0 s** (root LP alone 41 ms);
  - 3×: root LP 153 ms, and the MIP longer still.
- The cost is the binaries (1,217 at 2×, 2,728 at 3×), not our code.
- The real plan is 19 days (1×, solve ~50 ms warm), so this is not a problem today, and nothing was changed.
- The engine already stops a long solve when a newer request comes in, and a spare worker takes over.
- Trigger to start P5: real plans past ~4 weeks, or a warm solve over ~1 s. Start with P5.1/P5.2 (fewer binaries, rolling
  horizon).

**P6, keeping it fast.**
- `npm run perf:check` (scripts/perf-budget.ts) times the fixed paths on the fixture against budgets of about 3× today:
  - replan without cache;
  - replan through the LP cache (a rename);
  - first save of 600 versions, and the save after one edit;
  - trusted load, and full-check load.
- It also times `flattenWork` and `workToText` at n and 4n tasks and fails if they grow like n² (ratio > 8). On its first
  run that check found `workToText` quadratic (ratio 9.9: `depthOf` / `hasChildren` / `workPath` per item). It now indexes
  once: ratio 1.7.
- Today's numbers:

  | check | ms |
  |---|---|
  | replan, no cache | 114 |
  | replan, rename (LP cache) | 9 |
  | first save | 60 |
  | save after one edit | 0.8 |
  | trusted load | 24 |
  | full-check load | 385 |

- `scripts/profile-app.mjs <plan.shed.json> [--cpu typeName] [--shot out.png]` is the tool for app-side changes. Its
  scenarios: typeName, undo, reload, estimate. Timings come from the `Zone` profiler wrappers (prof-zone.tsx) and
  `profReport`.

### Decisions

- **Only exact caches.** No "cosmetic edit" shortcut that skips the engine for a rename: names feed the engine (a project's
  name picks its place in set-time.ts; markers match by name). The LP cache makes a rename's solve free anyway.
- **File format v3.** Older builds can't open a v3 file (they read v1/v2). v1/v2 files still import. The MCP server uses
  the same `importPlanJSON` / `exportPlanJSON`, so it reads and writes v3.
- **Trust only the app's own storage** for the head-only check (above).

### Left

- `render Planner` ~19 ms per edit (now once per pause): split by context if it ever shows.
- `render WorkPanel` on a new schedule ~12–16 ms: rows whose numbers changed re-render, as they should.
- P5 when plans grow (trigger above).
