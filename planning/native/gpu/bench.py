"""Simplex, IPM and PDLP (CPU, or GPU on a GPU build) on each model's LP relaxation, the whole MIP,
and the app's relax-and-fix with the switches locked from each relaxation.
  <venv>/python -I planning/native/gpu/bench.py <models dir> [rounds]
Writes <models dir>/../results.json. The models come from export.ts."""
import json, os, statistics, sys, tempfile, time

import highspy

MODELS = ["week8", "jan-feb28", "jan-mar31"]
LIMIT = 120.0
dir_ = sys.argv[1]
rounds = int(sys.argv[2]) if len(sys.argv) > 2 else 3

LOOSE = {"primal_feasibility_tolerance": 1e-4, "dual_feasibility_tolerance": 1e-4, "pdlp_optimality_tolerance": 1e-4}
TIGHT = {"primal_feasibility_tolerance": 1e-6, "dual_feasibility_tolerance": 1e-6, "pdlp_optimality_tolerance": 1e-6}
LP_RUNS = {
    "simplex": {"solver": "simplex"},
    "ipm": {"solver": "ipm"},
    "cupdlp 1e-4": {"solver": "pdlp", **LOOSE},
    "cupdlp 1e-6": {"solver": "pdlp", **TIGHT},
    "hipdlp 1e-4": {"solver": "hipdlp", **LOOSE},
    "hipdlp 1e-6": {"solver": "hipdlp", **TIGHT},
}


def solve(path, options, off=(), log=None):
    h = highspy.Highs()
    h.setOptionValue("output_flag", log is not None)
    if log:
        h.setOptionValue("log_to_console", False)
        h.setOptionValue("log_file", log)
    h.setOptionValue("time_limit", LIMIT)
    for k, v in options.items():
        if h.setOptionValue(k, v) != highspy.HighsStatus.kOk:
            raise SystemExit(f"option refused: {k} = {v}")
    h.readModel(path)
    names = list(h.getLp().col_names_)
    if off:
        for j, n in enumerate(names):
            if n in off:
                h.changeColBounds(j, 0.0, 0.0)
    t = time.perf_counter()
    h.run()
    ms = (time.perf_counter() - t) * 1e3
    info = h.getInfo()
    x = dict(zip(names, h.getSolution().col_value))
    return {
        "ms": ms,
        "status": h.modelStatusToString(h.getModelStatus()),
        "objective": info.objective_function_value,
        "primalInf": info.max_primal_infeasibility,
        "iterations": {
            "simplex": info.simplex_iteration_count,
            "ipm": info.ipm_iteration_count,
            "pdlp": info.pdlp_iteration_count,
        },
    }, x


def unpaid(x):
    """work left unpaid, in quanta (schedule.ts unpaidQuanta)"""
    return sum(v for k, v in x.items() if k[:2] in ("s_", "k_", "r_"))


def median(runs):
    r = dict(runs[-1])
    r["ms"] = statistics.median(a["ms"] for a in runs)
    r["all"] = [round(a["ms"]) for a in runs]
    return r


results = {"highs": highspy.Highs().version(), "rounds": rounds}
for name in MODELS:
    whole = os.path.join(dir_, f"{name}.lp")
    relaxed = os.path.join(dir_, f"{name}.relaxed.lp")
    info = json.load(open(os.path.join(dir_, f"{name}.json")))
    mip_opts = {"mip_abs_gap": float(info["absGap"]), "mip_rel_gap": 0.0, "mip_heuristic_run_feasibility_jump": False}
    lp = {k: [] for k in LP_RUNS}
    sols = {}
    mip = []
    # interleaved, so the laptop's drifting clock hits every method alike
    for _ in range(rounds):
        for k, opts in LP_RUNS.items():
            r, sols[k] = solve(relaxed, opts)
            lp[k].append(r)
        r, x = solve(whole, mip_opts)
        r["unpaid"] = unpaid(x)
        mip.append(r)
    out = {"info": info, "lp": {}, "mip": median(mip), "relaxFix": {}}
    exact = out_obj = None
    for k in LP_RUNS:
        r = median(lp[k])
        x = sols[k]
        ys = [v for n, v in x.items() if n.startswith("y_")]
        r["switches"] = len(ys)
        r["zeros"] = sum(1 for v in ys if abs(v) < 1e-9)
        r["unpaid"] = unpaid(x)
        out["lp"][k] = r
    exact = out["lp"]["simplex"]["objective"]
    for k in LP_RUNS:
        out["lp"][k]["objectiveError"] = out["lp"][k]["objective"] - exact
        # the app's relax-and-fix (schedule.ts solveModel), with this relaxation's zeros locked off
        off = {n for n, v in sols[k].items() if n.startswith("y_") and abs(v) < 1e-9}
        if not off:
            continue
        runs = []
        for _ in range(rounds):
            r, x = solve(whole, mip_opts, off)
            r["unpaid"] = unpaid(x)
            runs.append(r)
        r = median(runs)
        r["locked"] = len(off)
        r["fallback"] = not (r["status"] == "Optimal" and r["unpaid"] <= out["lp"][k]["unpaid"] + 0.5)
        out["relaxFix"][k] = r
    # one logged run of each method: presolved size, where the MIP's time goes, CPU or GPU
    logs = os.path.join(dir_, "..", "logs")
    os.makedirs(logs, exist_ok=True)
    for k, opts in [*LP_RUNS.items(), ("mip", mip_opts)]:
        path = os.path.join(logs, f"{name}.{k.replace(' ', '-')}.log")
        if os.path.exists(path):
            os.remove(path)
        solve(whole if k == "mip" else relaxed, opts, log=path)
    results[name] = out
    json.dump(results, open(os.path.join(dir_, "..", "results.json"), "w"), indent=1)

    print(f"\n== {name}: {info['days']} days, {info['binaries']} binaries, gap {info['absGap']}")
    for k, r in out["lp"].items():
        print(f"  LP  {k:<12} {r['ms']:8.0f} ms  {r['status']:<20} obj err {r['objectiveError']:+12.2f}  inf {r['primalInf']:.1e}  zeros {r['zeros']}/{r['switches']}  it {r['iterations']}")
    m = out["mip"]
    print(f"  MIP whole       {m['ms']:8.0f} ms  {m['status']:<20} obj {m['objective']:.0f}  unpaid {m['unpaid']:.0f}")
    for k, r in out["relaxFix"].items():
        total = out["lp"][k]["ms"] + r["ms"]
        print(f"  R&F {k:<12} {r['ms']:8.0f} ms (+LP = {total:.0f})  {r['status']:<10} obj {r['objective']:.0f}  unpaid {r['unpaid']:.0f}  locked {r['locked']}  fallback {r['fallback']}")
    sys.stdout.flush()
