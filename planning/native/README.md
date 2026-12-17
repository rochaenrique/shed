# Native solver and a binary plan file: measured (11 Dec 2026)

Prototypes only; the app is unchanged. Machine: the dev laptop (6 cores), Windows, MSVC.

## 1. Native HiGHS against the WASM build

`dump-lps.ts` writes the LPs a re-plan sends to HiGHS (the 8-week fixture, three edits of it,
the 3-week fixture) with the WASM solve time (highs-js 1.16, warm, median of 5). `bench/` solves
the same files with HiGHS 1.16.0 built from source through the `highs-sys` crate.

    npx jiti planning/native/dump-lps.ts
    cd planning/native/bench
    CMAKE_GENERATOR="Visual Studio 18 2026" cargo run --release -- solve ../lps

**Build trap:** without `CMAKE_GENERATOR` set, the `cmake` crate overwrites
`CMAKE_CXX_FLAGS_RELEASE` for the Visual Studio generator and drops `/O2`. HiGHS then
builds unoptimised and solves 5× slower than WASM (8 s against 1.8 s).

| model | WASM | native, 1 thread | native, all threads | race of 4 seeds | started from its own plan |
|---|---|---|---|---|---|
| 8 weeks (450 KB LP, 1632 binaries) | 1254 ms | 1389 ms | 1370 ms | 1962 ms | 243 ms |
| 3 weeks (127 KB LP) | 71 ms | 78 ms | 77 ms | 87 ms | 20 ms |

- **Native is not faster.** HiGHS's MIP is branchy, memory-bound code, and WASM (V8's
  optimising compiler) runs it at native speed here. Reading the LP text: 7 ms.
- **Threads don't help.** The plan is found at the first node; HiGHS's parallelism is in the
  tree search, which never starts. Four racing seeds slow each other down.
- **Where the time goes** (HiGHS log, 8 weeks):
  - 0.23 s presolve (5614 rows → 3061);
  - 0.3 s to the first LP bound (gap 4.9%);
  - 1.1 s of cut rounds and sub-MIP heuristics to get the gap under 1%.
- **The whole re-plan** (`prof-long.ts`): solve 1268 ms of 1354. Compile, model, layout and
  explanations together are about 85 ms.

**Starting from the plan before an edit** (native only: `Highs_setSparseSolution`, matched by
column name):

| edit | cold, 1% gap | warm, 1% gap | warm, 0.1% gap |
|---|---|---|---|
| a task +2 h | 1383 ms | 240 ms, same plan | 240 ms, same plan |
| a day off | 1385 ms | 233 ms, **+11 200** objective | 1305 ms, best plan |
| a new 3 h task | 1575 ms | 250 ms, **+9 000** objective | 1409 ms, better plan |

The start is accepted at once whenever it is within the 1% gap. That's fast, but it keeps a
plan that the cold solve beats by about 10 quarter-hours of shortfall. With a gap tight enough
to stop that, the warm start saves nothing.

**Found on the way, worth fixing on its own:**
- `mip_rel_gap` 1% is relative to the whole objective. On this plan that is 12.2 M, mostly
  unavoidable shortfall.
- So 1% allows 122 000 units: up to about 30 h of shortfall (1000 a quarter hour) that
  HiGHS may legally leave in the plan.
- Cold solves happen to land within 33 units today. A warm start shows the risk is real.
- The absolute gap of 8 (solver.ts) is the one that means what the comment says.

## 2. A binary plan file ("SHB1") against today's JSON

The file: `bench/src/store.rs` (writer and reader) and `shb.ts` (the same reader in the page).
- Every string (keys, names, ids) is stored once and referred to by number.
- Values are tagged.
- A node table points at each version.
- The current version is kept in full, so opening it reads one value.

Measured on the January draft: 952 versions, 3.09 MB as today's v3 JSON (deltas), a copy.

    npx jiti planning/native/load-bench.ts <file.shed.json>
    cargo run --release -- store <file.shed.json> <unpacked.json> <out.shb>
    npx jiti planning/native/shb-bench.ts <file.shed.json> <file.shb>

**Today's open**, all in the page:

| step | time |
|---|---|
| read the file | 3.7 ms |
| `JSON.parse` | 7.3 ms |
| rebuild versions from deltas | 25 ms |
| schema check of every version | **264 ms** |
| **total** | **313 ms** |

- The "trusted" path (check only the current version) doesn't apply. This file's schema
  stamp is from an older build, so every version is checked again on every open.
- On the desktop, the 3 MB also crosses from Rust as a JSON string: about 4 ms to encode and
  3 ms to decode, on top.

**SHB1:**

| | Rust | page (JS) |
|---|---|---|
| file size | 0.59 MB (19% of the JSON) | |
| open + current version | 0.23 ms (0.39 ms with the disk read) | 0.20 ms |
| + tree and log | 1.9 ms | 0.86 ms |
| decode every version | 15.5 ms (serde `Value`s) | 2.5 ms |
| parse today's JSON, for comparison | 24.7 ms (serde_json) | 7.4 ms (`JSON.parse`) |
| save (encode everything) | 34 ms | |

Plus about 1.2 ms to schema-check the current version.

- **Open becomes about 2 ms instead of 313 ms,** whichever side reads it. What matters is
  that the format lets the reader take only the current version and leave the rest unread.
  The earlier history can be decoded when history or undo needs it.
- **Reading it in JavaScript costs the same as in Rust here.** The bytes go to the page
  as-is (a Tauri `ipc::Response` arrives as an ArrayBuffer, with no JSON). Rust would only
  pay off if Rust itself used the plan (the MCP server, the solver input).
- **Rust's general-purpose JSON parser is 3× slower than the browser's `JSON.parse`** (both
  native code). Text JSON was never slow; checking every version on open was.

## 3. Why the 8-week model is slow (11 Dec 2026, later)

Native bench, 1 thread, median of 3. **Caveat:** these ran while a background session's tests
shared the CPU, so single numbers can be off by about 20%.

**Comparing at the same quality.** With today's 1% gap, a variant can look fast only because
HiGHS stopped at a worse plan (+40 000). So the variants below were compared with
`mip_abs_gap` 500 and `mip_rel_gap` 0: within half a quarter-hour of shortfall of the best plan.

| variant (8 weeks) | solve | objective |
|---|---|---|
| as today | 1409 ms | 12 208 197 |
| no daily pace rows (dv) | 2753 ms | (different model) |
| no weekly pace rows (pc) | 1026 ms | |
| no switch costs | 1417 ms | |
| no minimum-session rows | 1447 ms | |
| no minimums over 15 min | 1163 ms | |
| minimums only in the next 7 days | 1263 ms | |
| no "after" links | 1358 ms | |
| **relax-and-fix** (lock the switches that the fractional solve leaves at 0) | **705 ms** | 12 208 214 |

- **No single kind of rule is the slow part.** The time is HiGHS's search for a good plan at the
  first node (sub-MIP heuristics); its first plan is 3.8–4.9% off.
- **Options don't help:** none of eleven settings (heuristic effort, symmetry, presolve, RINS/RENS,
  cut rounds, restarts, simplex strategy) moved the time by more than about 20%.
- **HiGHS 1.16's parallel workers only search the tree**, which these models never reach.
- **Handing the model over** costs about 45 ms in all: 20 ms to build the LP text, 21 ms for WASM
  HiGHS to read it, 2 ms for the answer.

**Switches** (`switches.ts`):
- 1495 session switches; every one has a cost (0.75–3.75); 801 also carry a minimum over 15 min.
- 137 "done" switches for "after" links.
- The plan turns on 341 of the 1495.
- In the fractional solve (35 ms native), 1064 come out at exactly 0 and none at 1. 1047 of those
  1064 are 0 in the plan too.
- For the 694 switches whose minimum is one quantum, the minimum row is implied (the switch costs
  something), so it can go; it changes nothing measurable.

**Relax-and-fix**, all fixtures:

| plan | relax-and-fix | as today (abs 500) |
|---|---|---|
| long | 705 ms, +17 | 1417 ms |
| long, a day off | 638 ms | 2388 ms |
| long, +2 h | 713 ms | 1866 ms |
| long, a new task | 878 ms, +35 | 1648 ms |
| **real (3 weeks)** | **804 ms, +5 007** | **74 ms** |

On the 3-week plan it is slower and loses about 5 quarter-hours: a switch locked at 0 was needed.
So it needs a guard before it's usable: lock only far days, or only where the fractional x is 0
too, or fall back to the full model when shortfall rises.

**The 12.2 M objective** is the fixture, not the model. Tasks due Dec 2–9 have no logged hours
(the scrub dropped them), so on "today" Dec 11 their shortfall is unavoidable.

**Not tried yet:** other solvers (SCIP, CBC, OR-Tools CP-SAT). Installing them from PyPI into
a scratch environment was waiting for the user's approval.

## 4. Other solvers (11 Dec 2026)

`other_solvers.py`, in a scratch venv: highspy 1.16.1, PySCIPOpt 6.3, CBC through OR-Tools'
MPSolver, OR-Tools 9.15 CP-SAT. Same models (as MPS where a solver can't read the LP dialect),
gap 500, 30 s limit.

| model | HiGHS | SCIP | CBC | CP-SAT, 1 worker | CP-SAT, 8 workers |
|---|---|---|---|---|---|
| 8 weeks | **1.48 s** | 5.17 s | 2.99 s | 30 s limit, +17 500 | 7.92 s |
| 8 weeks, a day off | **2.00 s** | 25.4 s | 3.04 s | 30 s limit, +48 000 | 6.09 s |
| 8 weeks, +2 h | **1.37 s** | 4.81 s | 2.77 s | 30 s limit | 4.07 s |
| 8 weeks, a new task | **2.52 s** | 7.64 s | 4.12 s | 30 s limit | 8.96 s |
| 3 weeks | 132 ms | 79 ms | 212 ms | 13.6 s | 49 ms, +79 |

- **HiGHS is the fastest on every 8-week model,** usually 2–3× ahead of the next one.
- **CP-SAT** is only competitive with 8 cores, and still 3–6× slower there.
- **SCIP** wins only on the small plan.
- **Switching solvers isn't the lever.** Gurobi or CPLEX might be faster, but they're commercial
  and can't ship in the app.

## 5. Relax-and-fix with guards, in the app's solver (WASM), against a best-known plan (`rnf.ts`)

The best-known plan is a solve with gap 1 and a 60 s limit: 38 s to prove on the 8-week plan,
time limit on two edits. Today's solve uses the app's new gap (45 on 8 weeks).

| 8 weeks (and edits) | time | points over best | hours short | sittings ≠ best |
|---|---|---|---|---|
| today | 1.19–1.25 s | 3–15 | same as best | 17–48 of ~341 |
| lock all zeros | 0.58–0.74 s | 31–45 | same | 56–75 |
| lock zeros 14+ days out | 0.89–1.01 s | 24–33 | same | 53–56 |

3 weeks:
- **Today:** 66 ms, the best plan.
- **Lock all zeros:** 659 ms, and 0.5 h more shortfall (+5 007 points).
- **Fallback** (a full solve when more is unpaid than in the fractional plan): catches it, but takes 731 ms.
- **14+ days out:** 77 ms, the best plan.

A point is a quarter hour of pace drift, a third of a day touched, or half a quarter hour of a
stability move. So 30–45 points over 8 weeks is a different, near-equal arrangement, not lost work.
