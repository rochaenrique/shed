# shed

A time-allocation planner: tell it how much time you have and what you need (or want) to spend it on, and it divides that time across your horizon — week by week, day by day, down to 15-minute sessions — and tells you whether it fits.

Design reference: [DESIGN.md](DESIGN.md).

## Run

```bash
npm install      # also copies the HiGHS WASM solver into public/highs
npm run dev      # http://localhost:3000
npm test         # engine tests (vitest, HiGHS in Node)
```

## Layout

- `src/core/` — pure engine: schema (zod), compile (capacity layers, demand), L1 MILP model, L2 day layout, scheduler, version tree.
- `src/lib/` — browser adapters: solver Web Worker client, IndexedDB (Dexie).
- `src/components/planner/` — UI.
- `public/solver-worker.js` — classic worker running HiGHS.

All data stays in the browser (IndexedDB). Export/import a plan with its full history as JSON from the header.
