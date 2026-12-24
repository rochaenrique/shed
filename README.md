# shed

[![CI](https://github.com/rochaenrique/shed/actions/workflows/ci.yml/badge.svg)](https://github.com/rochaenrique/shed/actions/workflows/ci.yml)

**shed** is a time-allocation planner. It isn't a to-do list or a calendar: it answers *"given how much time I have and what I need to spend it on, how should I divide it?"*

Describe your availability (a typical week, trips and busy days, or approximations like "80% of days are full days") and what needs your time: exams, projects, tasks, habits, and anything split into parts. Each can be fixed hours, estimated from content (topics × hours × difficulty), a weekly rate, or a share of whatever time is left. shed builds a plan with a mixed-integer solver that respects deadlines, minimum session lengths and how much you like to mix subjects. It tells you plainly when something doesn't fit ("Calculus is 8h short by Dec 21").

Plans are versioned like git: undo never loses work, and you can branch alternatives. Everything runs in your browser and nothing leaves your machine.

New to the app? Click **Tutorial** in the header for a one-minute guided tour. The **Examples** menu loads a student's finals or a software release split into nested work. The **Graph** tab shows how work connects and lets you draw what waits for what.

Typical week, known changes, approximate rules and work can also be edited as plain text (the **Text** buttons), so you can paste them from anywhere:

Typical week:

```text
Mon 09:00-12:00, 14:00-18:00
Tue 6h30
Sun off
```

Work (indent to split it into parts; parents add up their parts; `after:` and `in order:` say what has to be done first):

```text
Calculus II
  time: 10 topics x 2h30 + 4 past exams x 3h
  difficulty: 1.3
  deadline: 2026-12-21

Thesis
  deadline: 2027-01-10
  Research
    time: 6h/week
  Writing
    after: Calculus II
    in order: yes
    Chapter 1
      time: 8h
    Chapter 2
      time: 10h
```

Design reference: [DESIGN.md](DESIGN.md).

## Run

```bash
npm install      # also copies the HiGHS WASM solver into public/highs
npm run dev      # http://localhost:3000
npm test         # engine tests (vitest, HiGHS in Node)
```

## Layout

- `src/core/` — pure engine: schema (zod), compile (capacity layers, demand), L1 MILP model, L2 day layout, scheduler, version tree.
- `src/logic/` — what the app does, without React or a page (being filled: [the plan](docs/app-layer-plan.md)).
- `src/lib/` — browser adapters: solver Web Worker client, IndexedDB (Dexie).
- `src/components/planner/` — UI.
- `public/solver-worker.js` — classic worker running HiGHS.

All data stays in the browser (IndexedDB). Export/import a plan with its full history as JSON from the header.
