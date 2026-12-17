# HiGHS on a GPU: not worth it (17 Dec 2026)

**Verdict: a GPU can't improve the MIP time, on desktop only or anywhere else.** GPU solving in
HiGHS is PDLP, which solves LPs only. These models' LP relaxation already takes 40–90 ms with
simplex, 0.4–3% of the MIP solve. PDLP on the CPU is slower than simplex on all three sizes.
**No GPU was timed:** this laptop has none that HiGHS supports.

## Hardware and HiGHS GPU support

- **This laptop:** Ryzen 5 PRO 215 (6 cores), AMD Radeon 740M (integrated, gfx1103), 15 GB.
  No NVIDIA GPU, no `nvidia-smi`, no `nvcc`. CMake 4.4 is there.
- **What HiGHS offers** ([GPU guide](https://github.com/ERGO-Code/HiGHS/blob/master/docs/src/guide/gpu.md),
  [solvers](https://github.com/ERGO-Code/HiGHS/blob/master/docs/src/solvers.md)):
  `solver=pdlp` (cuPDLP-C) and `solver=hipdlp` (HiPDLP). NVIDIA: `-DCUPDLP_GPU=ON` with the
  CUDA Toolkit, both solvers, Linux and Windows. AMD: `-DHIPDLP_HIP=ON` with ROCm, HiPDLP only
  (new in 1.16). Both mean building from source; the `highspy` wheel used here runs PDLP on the CPU.
- **The 740M:** AMD's [Windows HIP SDK list](https://rocm.docs.amd.com/projects/install-on-windows/en/latest/reference/system-requirements.html)
  doesn't include it, and HiGHS's [HIP build notes](https://github.com/ERGO-Code/HiGHS/blob/master/docs/src/installation.md)
  only show Linux. Not tried: it would mean installing ROCm on an unsupported chip.
- **MIP:** `solver` doesn't apply to a MIP and `mip_lp_solver` refuses `pdlp`. Checked
  (`checks.py`): with `solver=pdlp` on the 8-week MIP, PDLP never runs.

## Numbers

HiGHS 1.16.1 (`highspy`), the app's MIP options (`mip_abs_gap` 45, no relative gap, no
feasibility jump), median of 3 interleaved runs. `1e-4` and `1e-6` are the PDLP primal, dual and
optimality tolerances; `1e-4` is what HiGHS recommends for PDLP.

| | 8 weeks (fixture) | Jan draft to Feb 28 | Jan draft to Mar 31 |
|---|---|---|---|
| days / binaries | 56 / 1632 | 91 / 2801 | 122 / 3529 |
| rows / columns / nonzeros | 5.6k / 8.1k / 22k | 9.8k / 12k / 35k | 12k / 15k / 44k |
| **LP relaxation** | | | |
| simplex | **40 ms** | **73 ms** | **90 ms** |
| IPM | 234 ms | 439 ms | 648 ms |
| cuPDLP-C CPU, 1e-4 | 67 ms | 559 ms (Unknown) | 342 ms (Unknown) |
| cuPDLP-C CPU, 1e-6 | 292 ms | 610 ms | 408 ms |
| HiPDLP CPU, 1e-4 | 48 ms | 74 ms (Unknown) | 281 ms (Unknown) |
| HiPDLP CPU, 1e-6 | 109 ms | 162 ms | 376 ms |
| PDLP GPU | not run | not run | not run |
| **MIP** | | | |
| whole, native | 1.25 s | 4.6 s | 25 s (see below) |
| whole, WASM (highs-js 1.16.0, one run) | 1.22 s | 4.5 s | 7.6 s |
| simplex LP as a share of the native MIP | 3% | 1.6% | 0.4% |

- **"Unknown"**: PDLP says optimal, then HiGHS rejects it after postsolve. The app's
  relax-and-fix treats anything but Optimal as a failure and solves the whole model.
- **PDLP accuracy:** at `1e-4` the objective is off by up to 33 units (8 weeks; the gap is 45),
  at `1e-6` by 0.01.
- **The Mar 31 MIP is path luck.** Seeds and thread settings gave 1 to 576 nodes and a 6× spread
  in wall time (11 to 69 s, `checks.py`). Don't read native against WASM on that column.
- **The laptop was busy** (57% load from other processes when checked). The same path took twice
  as long in `checks.py` as in `bench.py`, so compare only within one run.

## Where PDLP could have helped: relax-and-fix

It's the one place the app solves a relaxation on a long plan. PDLP ends inside the optimal face
rather than at a corner, so fewer switches come out at exactly 0 and fewer get locked.

| LP used for the locks (8 weeks) | switches locked (of 1495) | LP + locked MIP |
|---|---|---|
| simplex | 1065 | **550 ms** |
| IPM | 1067 | 782 ms |
| cuPDLP-C 1e-4 | 852 | 773 ms |
| cuPDLP-C 1e-6 | 979 | 794 ms |
| HiPDLP 1e-4 | 933 | 604 ms |
| HiPDLP 1e-6 | 979 | 611 ms |

So PDLP loses here too. A GPU would only shorten the LP part, which simplex does in 40 ms.
The same goes for the relaxed plan shown after a time-out.

## Found on the way: relax-and-fix never passes its guard on the January drafts

Native, with simplex locks. The guard (`schedule.ts` `solveModel`) rejects a locked plan that
leaves more unpaid than the fractional one:

| unpaid quarter hours | 8 weeks | to Feb 28 | to Mar 31 |
|---|---|---|---|
| fractional | 292 | 0 | 5 |
| locked | 292 | 4 | 9 |
| whole model | 292 | 2 | 7 |

- On the January drafts even the whole model's plan is above the fractional one, so the guard
  can't pass whatever is locked. The LP and locked solves (0.75 s and 0.9 s natively) are then
  wasted before the full solve starts.
- The guard is right to reject these locked plans: their objective is about 15 000 worse.
- The full solve gets only what's left of the 8 s limit. For Mar 31 that's likely too little
  (not tested through `schedule()`).

## Next steps

1. **Drop the GPU idea.** Revisit only if the LPs grew by orders of magnitude. HiGHS's own guide
   says a GPU pays off only for large LPs.
2. **Desktop-only GPU build: no.** It would add a source build and a vendor runtime to ship, help
   only some GPUs, and leave the MIP time unchanged. Phone and browser can't use it at all.
3. **The time is in the MIP search** (cut rounds and sub-MIP heuristics): a smaller model,
   better starts, or relax-and-fix that works on long drafts.
4. **For relax-and-fix (not tried):** when the guard fires, free only the switches of the unpaid
   tasks instead of solving the whole model.

## Files and rerunning

- `export.ts`: builds the models into `models/` and times WASM. It reads the January draft from
  a temp folder that may be cleared; pass another path as the first argument.
- `bench.py`: the tables above (`results.json`, one log per method in `logs/`).
- `checks.py`: PDLP on a MIP, and the Mar 31 seeds.

```sh
npx jiti planning/native/gpu/export.ts
python -m venv <venv> && <venv>/Scripts/python -m pip install highspy==1.16.1
<venv>/Scripts/python -I planning/native/gpu/bench.py planning/native/gpu/models 3
<venv>/Scripts/python -I planning/native/gpu/checks.py planning/native/gpu/models
```
