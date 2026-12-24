# Plan: the app's logic apart from its UI

Written 23 Dec 2026, from the code at `3fdfec6`. **Approved** by the user the same day; steps 0 and 1 were done the same day, and no code has moved yet. The wish and its rules are in `TODO.md`, "Separate the app logic, the engine and the UI".

**The goal:** everything shed knows and does works without React, a page or a window, so a native UI can sit on the same logic. **The rule:** the app does exactly the same after every step.

## What is there now

| Part | Size, without tests | State |
|---|---|---|
| `src/core` | 107 files, 27k lines | Clean. No React, imports nothing above it (one test does) |
| `src/lib` | 25 files, 2.4k lines | Storage, workers, sync, settings kept on the device. Six files hold a React hook beside plain code |
| `src/components/planner` | 116 files, 32k lines | Logic and drawing mixed; 85 files run core code themselves, and about 210 places write an edit to the plan inline |
| `src/mcp` | 5 files, 0.7k lines | Has its own way to load, edit and plan, next to the app's |

Where the logic sits, hardest first:

1. **The session**, `use-planner.ts` (606 lines): the version tree, the log, undo, saving, merging outside edits, planning, instant plans, Accept while refining. All in React state, refs and 16 effects, so the order things happen in is React's.
2. **What commands do**, `planner.tsx` lines 520–930: one function for almost every command of the palette. It changes the plan, opens views and moves the focus, often in the same branch.
3. **The big views:** Today (2.5k lines), Tasks (1.8k), Calendar (1.2k), the task panel (1.1k), Weekly routine (1k). Core already gives them their main rows (`dayOverview`, `insights`); the rest, and nearly all edits, are in them.
4. **Already easy:** the selection, marks, layouts, keymap and filters are plain stores with a small React hook on top. `commands.ts`, `lister.ts` and `lib/dock.ts` have no React at all.

**The main gap: tests.** No component test renders the planner or `usePlanner`. Of the palette's 207 commands, about 35 are run by their title in a browser test; some others only by their key. So "exactly the same" can't be checked today for most commands. That comes first.

## Where it ends up

```
src/core     the engine: plan in, schedule out              (as now)
src/logic    the app: session, commands, selection, keys,
             what each view shows and which edits it can make   (new)
src/lib      this platform: files, IndexedDB, workers, Tauri    (as now)
src/components   React: draws what logic gives, sends commands
src/mcp      uses logic, like any other UI
```

- It is called `logic` because `src/app` is already Next.js's folder for pages.
- Imports go one way: components → logic → core. Logic doesn't import `src/lib`: it is given storage, the engine, a clock and device settings when it starts, so a native app or a test can give it others.
- **A view's query** is a function: plan, schedule, log, now and what's open go in; rows with their texts, colours and allowed actions come out. No pixels, no classes.
- **An edit** is a named function in logic, not a change written inside a button.
- **What only a screen can do** (open a view, focus a field, ask a question) comes out of a command as a request, such as "show Review at Backlog". Each UI carries it out its own way.
- Components may still use core's types and its small text helpers for dates and lengths.

## How every step goes

1. **Test first.** Tests of what is about to move are written against the old code and committed passing.
2. **Move, nothing else.** Same results, texts, order and timing. A bug found on the way goes in `TODO.md` and is fixed in a commit of its own, before or after.
3. **All the checks:** types, lint, engine, UI and browser tests, speed budgets.
4. **Compare with the version before:** pictures of every layout with the example plans at a fixed time, and the time from an edit to the screen.
5. **One commit per move**, so one can be undone alone. If a step can't be made the same, it is undone and split.

The installed app changes only when the user installs a new build. `desktop-stable` stays on the last one they said works.

## The steps

### 0. A safety net (no code moves)
- **Every command:** a test runs each of the 207 on a fixed plan and compares what changed (plan, log, selection, layout, what was opened) with a saved result from today's code. Those that need the desktop, a file or a network are listed by name with the reason. A new command without a saved result fails.
- **The session:** tests of `usePlanner` with a pretend engine and storage: several changes in one undo step; typing joined into one; undo showing the plan as it was; a rename that doesn't re-plan; Accept while refining; an outside edit arriving during one of yours; saving on leaving; midnight.
- **Pictures and times:** a script for the comparison in point 4, kept on this machine (fonts differ between computers), with today's as the start.
- **Done when:** breaking a command or an undo rule on purpose makes a test fail.
- **Done (23 Dec 2026).** Commands: `src/test/command-cases.ts` runs 202 of the 207 in the whole app (`src/test/app.tsx`), those that act on a task also with nothing selected; 5 belong to the desktop app, and 6 show nothing in a page without sizes, each listed with its reason. The session: `session.test.tsx`. Pictures and times: `npm run pictures`; the 32 pictures of that day's build are the same as v0.1.0's, to the pixel. Eleven things broken on purpose, in the commands and in the session, each failed a test.
- **What it can't see:** scrolling and sizes (the browser tests do), the solver's own plans (the engine tests do), and the native windows.

### 1. The folder and its guard
- `src/logic`, lint rules for the import directions, and a type check of `core` and `logic` without the browser's types, so using the page there is an error.
- The 85 components that run core code are listed as allowed for now. The list can only shrink.
- **Done when:** a wrong import fails the checks. Nothing in the app changes.
- **Done (23 Dec 2026).** The import directions are the lint rule `shed/layers` (`scripts/layers.mjs`): it covers every way to import, relative paths and `import()` too, and which packages core and logic may use. `tsconfig.logic.json` is the type check without the page, part of `npm run typecheck`; what core and logic may use beyond the language is named in `src/logic/any-engine.d.ts`. The list is `scripts/runs-core.mjs`: 83 components, as two of the 85 only use texts for dates and lengths. A file on it that no longer runs core fails the lint until it is taken off. `src/logic/guard.test.ts` tests the guard itself.
- **What it can't see:** core code that reaches a component through `src/lib`. (`lib/db.ts` passed on the reading and writing of plan files, for the header, until step 5.)

### 2. What is plain already
- Selection, marks, picked block, commands list, keymap and modes, lister, layouts, filters and the small device settings: the store goes to `logic`, its hook stays with React.
- **Done when:** none of them imports React, and the names of settings kept on the device are the same (the user's keys and layouts must survive).
- **Done (23 Dec 2026).** The stores are in `src/logic`; React listens through `use-stores.ts`, `use-layouts.ts`, `use-tree-state.ts` and `block-marks.ts`. The logic reads and writes the device through `logic/device.ts`, which the app gives it (`lib/device.ts`). `device.test.tsx` was written against the old code and passes unchanged but for its imports: the names, the exact values, other tabs, and storage that is full. The pomodoro (`lib/pomodoro.ts`) waits for step 5.6, as it also runs a clock and notifies.

### 3. The session
- `usePlanner` becomes `createSession({ storage, engine, clock, settings })`; the hook only listens to it.
- In four commits: loading, saving and merging; undo; planning; the reads (today, archive, colours).
- **The riskiest step.** Today React decides which changes count as one undo step and in which order saving, planning and undo see them. The session has to do so explicitly. React also draws changes from an outside store at once, where some are now allowed to wait (`dock.tsx`, `planner.tsx`), so the times in point 4 matter most here.
- **Done when:** step 0's session tests pass on it with no page, and an edit is as quick as before.
- **Done (23 Dec 2026).** `logic/session.ts`, given its storage, engine, timers and saver by `lib/session-host.ts` (`logic/host.ts` says what it needs). In one commit rather than four: undo, saving and planning share one order of events, and half of it in React would have been a third behaviour. The same 16 promises run on the session alone (`session.test.ts`) and through React. A change is in the plan at once; what follows from it is done once at the end of the turn, which is what makes one click one step. `use-planner.ts` keeps the view as React state, not as an outside store, so the priorities React gives a change are as before.

### 4. Commands
- The function in `planner.tsx` becomes one table in `logic`, moved a group at a time: plan and undo; tasks; blocks and time ranges; Review and lists; layouts and panels; settings.
- The waits that place the focus after the palette closes stay in React, behind the requests.
- **Done when:** `planner.tsx` changes no plan itself, and every saved result of step 0 is the same.
- **Done (23 Dec 2026).** `logic/run-command.ts` is the table, with the tasks' in `task-commands.ts` and the pomodoro's in `pomodoro-commands.ts`; what a block can be asked is `blocks.ts` and `block-time.ts`. A command gets the app as it is now (`Running`) and asks what only a page can do of a `Screen`: open, scroll to, put the keys in a field. `planner.tsx` is that screen, waits included. The app's questions (`questions.ts`), who has Selection (`selection-owner.ts`) and the pomodoro of this device (`pomodoro.ts`) moved with them, as commands use them. All 327 saved results are the same, and `run-command.test.ts` runs commands with no page. Twenty-one commands stay where a plan file, the desktop app or a view's own state is; the test names them.

### 5. Views, one at a time
For each: its query, its named edits, their tests, then the component is only drawing and gestures.

1. **Review:** mostly in core already, so it sets the pattern.
2. **Week, Timeline, Calendar:** mostly reading; moving a block is one shared edit.
3. **Today and Focus:** the most used and the largest. In parts: the rows, the check-ins, the time range, Catch up.
4. **Tasks and the task panel:** most of the edits.
5. **Weekly routine, events, markers, places, Plan settings.**
6. **Palette rows, quick capture, menus, and what is left** (graph, branches, sync, Pomodoro).

- **Done when:** the step 1 list is empty.
- **Done (23 Dec 2026).** The list is empty and gone: no component may run core code now. Each view has its module (or a few) in `src/logic`: `review`, `insights`, `archive`, `event-gives`; `week`, `timeline`, `calendar`, `calendar-edits`, `dates-week`; `today-rows`, `today-checkins`, `today-plan`, `catch-up`, `event-day`, `time-range-panel`; `outline`, `task-tree`, `task-details`, `task-settings`, `task-facts`, `task-edits`; `weekly-routine`, `routines`, `cycles`, `places`, `plan-end`, `setup-lists`; `palette-rows`, `task-browser`, `quick-capture`, `menus`, `branches`, `work-graph`, `plan-files`, `pomodoro-view`. Two modules only pass on core's pure texts and colours: `labels` and `colors`. All six parts were moved at once, and tested together, instead of one at a time.
- **Kept apart, as they were:** Today and Selection log a block a little differently (Today the block's exact length, Selection in quarter hours; 5 minutes is a skip in Today). One shared check-in would change one of them.

### 6. Prove it with no UI
- A script opens a plan, runs a day of commands and reads every view's query, in plain Node with no page.
- The MCP server uses the session and commands, so its own copies go. Its answers stay the same.
- **Done when:** both pass, and `shed-native`'s engine can answer from `logic` in place of the MCP functions it borrows now.
- **Done (23 Dec 2026).** `npm run day` (`src/test/a-day.ts`) opens an example plan in plain Node, goes through a morning by eleven commands (check in, longer, skip, add a part, undo, redo, finish, re-plan…) and says in a line what each of the `VIEWS` shows; a new view without a line there doesn't pass the types. `a-day.test.ts` keeps what comes out. The assistant's tools are `logic/assistant.ts`; its copies of the archive's edit, the new ids, the colours and the done mark are gone (`live-plan.ts` is the one edit it shares with the session). Its answers and what each write leaves in the plan were compared with the version before on the eight example plans: the same, character for character. A copy of `shed-native`'s engine answered from `logic/assistant` as from `mcp/tools`, which stays as a name for it.
- **Not as written:** the tools don't run on a session or on the commands. A session keeps a plan open, saves a moment later and plans from the clock's next quarter hour; a tool reads the file, answers and is done, at the minute it's asked. Commands act on what's selected; a tool names its task. On the session the answers would have changed.

### Then, separately
How a native app runs this logic: inside it (a small JavaScript engine), beside it (today's experiment: about 97 MB and half a second to start), or rewritten in Rust over time. Step 6 gives the first real thing to measure. It is decided with the native experiments, not here.

## Builds to try
An installer after steps 3, 4, 5.3, 5.5 and 6: the points where a mistake would be felt in daily use. The next step waits until the user says that one works.

## What could go wrong
- **Other work in the same files.** Since 20 Dec `planner.tsx` changed in 41 commits and `commands.ts` in 34. A feature built elsewhere while its view moves means redoing one of them.
- **Slower drawing.** The React Compiler skips work when it is given the same objects again; queries must return the same object when nothing changed. Point 4 catches it.
- **Tests that repeat a mistake.** Step 0 saves what the app does today, bugs included. That is what "exactly the same" means; the bugs found are listed.
- **Stopping halfway** is fine: each step leaves a working app, and steps 0 to 4 are worth having without the rest.
- **The phone** (`web`) isn't touched. It can move onto `logic` later.

## Decided (user, 23 Dec 2026: "yes to all")
1. **Where the work lands:** on `main`, step by step. A long-lived branch would drift from the other work, and the installed app is safe either way.
2. **New features meanwhile:** they go on, but not in the view being moved, and none that touch the session or commands during steps 3 and 4.
3. **Step 0 starts alone.** It changes nothing in the app and shows how exact the comparison can be before anything moves.
