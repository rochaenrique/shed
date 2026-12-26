<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# shed

A time planner for one person: you say what time you have and what needs it, and a solver decides how many hours go to which task on each day. Tasks are planned by the scheduler by default; a fixed day or time is an exception the user opts into. In the UI and the plan text, "at" means a place, never a time.

## Where things are

- `src/core/`: the engine, no React (schema, compile, solver model, day layout, the plan's text format). `src/logic/`: what the app does, without React or a page (being filled, step by step: `docs/app-layer-plan.md`). `src/components/planner/`: the UI. `src/lib/`: browser adapters. `src-tauri/`: the desktop app. `e2e/`: Playwright.
- `DESIGN.md`: how it works and why. Update the matching section when behaviour changes.
- `TODO.md`: open work and what the user decided, with dates. It is long: search it for the section you need. The user and other threads edit it too, so commit only your own changes to it.

## Branches

- `main` is the desktop app. It can be pushed and is never deployed; `vercel.json` turns that off, so keep the file.
- `npm run desktop:build` on `main` always gives the installer of the newest app (user, 23 Dec 2026), in `src-tauri/target/release/bundle/nsis/`: keep `main` building. Its version is the one in `package.json`, which the installer reads; a release raises it first (`package-lock.json` and `src-tauri/Cargo.toml` too).
- `web` is the phone version, an older UI in its own worktree. A push there goes live, so push it only when the user asks for that. Changes the phone needs are ported by hand.
- The GitHub repository is public: nothing personal in code, fixtures, screenshots or commit messages.

## Checks

| What | Command |
|---|---|
| Types | `npm run typecheck` |
| Lint | `npx eslint src e2e scripts` (`npm run lint` also reads the ignored files in `planning/`, which can fail here and not in CI) |
| Engine tests | `npx vitest run --project core` (`--shard=1/2` and `2/2` side by side) |
| UI tests | `npx vitest run --project ui` |
| Speed budgets | `npm run perf:check` |
| The app with no page | `npm run day`: a morning of commands and what every view shows, in Node, to read (its test is in the engine tests) |
| Browser tests | `npm run build`, then `npm run e2e` (it serves the last build, so an old build tests old code) |
| Pictures and times | `npm run build`, then `npm run pictures`: every layout with every example plan, and key to screen, against the ones saved on this machine (`npm run pictures:save`, from the version to compare with). For changes that must look the same |
| Desktop installer | `npm run desktop:build` |

While working, run the tests of what you touched. Before a commit, run everything but the pictures and the installer; CI runs the same. Tests have a 5 s limit that a loaded machine can exceed: rerun a timeout alone before treating it as a failure, and don't run the build next to the UI tests.

For a UI change, also look at it in a browser with one of the example plans, and say what you saw. The browser can't show the desktop-only parts (native menus, plan files, the native solver, capture and Peek windows): say when those are untested.

Never open the user's own plan or their installed app: it is their working day.

## Conventions

- No Prettier: the repository has no config for it, and running it rewrites whole files. Match the surrounding style, long lines included.
- Every action in the UI (button, toggle, hover control) also has a palette command in `src/logic/commands.ts`. What each command does to a fixed plan is saved (`commands-1..4.test.tsx`, `src/test/command-cases.ts`): after adding or changing one, run them with `-u` and read the difference before committing it.
- Picking a task is always the shared `TaskList` (`task-list.tsx`: search, what's left, due, next block), never a plain `<select>` of names (user, 26 Dec 2026). When some tasks are likelier, they go first under their own heading (`groupBy`).
- One set of moving keys works in every view. A new view uses `data-keylist` rows or `actionOf(e, "list")` instead of reading arrow keys itself.
- Ask before removing or hiding part of the UI to make the keyboard work better, and say what is lost.
- Find things by id, not by name: two tasks can share a name.
- Imports go components → logic → core, and core and logic use nothing of the browser, Node or React: storage, the clock and the like are passed in. The lint and `npm run typecheck` check it (`scripts/layers.mjs`, `tsconfig.logic.json`). A component asks `src/logic` instead of running core code: a view has a module there with what it shows and the changes it makes.
- The solver stays linear, with no binary per occurrence. New features belong in compile, the day layout or the UI.

## Working with the user

- The user often sends several things in one message: a bug, an idea, a question. Do all of them, and account for each in the reply.
- "Add it to the to-do" means write it down and don't build it. A `TODO.md` entry has: the ask, how it works today (checked in the code), what was agreed, "Done when" (something that can be checked), and what is still to decide.
- When a request leaves a choice open, take the option that fits these rules, and say which one you took. Ask first only when the answers lead to clearly different work, or when the step is hard to undo.
- Ask questions numbered, each with a recommended answer, so the user can reply "1. yes, 2. no".
- For a bug, find the cause and add a test that fails without the fix.
- End a round of work with what changed as the user will see it, how to try it, what wasn't tested, and where it is (committed, pushed, installer built).
