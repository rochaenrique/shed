"""Other MIP solvers on the LPs a re-plan sends to HiGHS (planning/native/lps), same quality bar:
within 500 objective units of the best plan (mip_abs_gap 500, no relative gap), 30 s limit.
  <venv>/python -I planning/native/other_solvers.py planning/native/lps [solver ...]"""
import json, os, re, subprocess, sys, tempfile, time

ABS, LIMIT = 500.0, 30.0
lp_dir = sys.argv[1]
only = set(sys.argv[2:])


def highs(path, threads=1):
    import highspy
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    for k, v in [("mip_abs_gap", ABS), ("mip_rel_gap", 0.0), ("time_limit", LIMIT)]:
        h.setOptionValue(k, v)
    h.readModel(path)
    t = time.perf_counter()
    h.run()
    return time.perf_counter() - t, h.getInfo().objective_function_value, str(h.getModelStatus())


def scip(path, threads=1):
    from pyscipopt import Model
    m = Model()
    m.hideOutput()
    m.readProblem(path)
    m.setParam("limits/absgap", ABS)
    m.setParam("limits/gap", 0.0)
    m.setParam("limits/time", LIMIT)
    t = time.perf_counter()
    m.optimize()
    return time.perf_counter() - t, m.getObjVal() if m.getNSols() else float("nan"), m.getStatus()


def cbc(path, threads=1, obj_hint=None):
    """CBC through OR-Tools' MPSolver: its gap is relative only, so 500 over today's objective"""
    from ortools.linear_solver import pywraplp
    from ortools.linear_solver.python import model_builder as mb
    m = mb.Model()
    m.import_from_mps_file(mps(path))
    s = pywraplp.Solver.CreateSolver("CBC")
    s.LoadModelFromProto(m.export_to_proto())
    s.SetTimeLimit(int(LIMIT * 1000))
    p = pywraplp.MPSolverParameters()
    p.SetDoubleParam(p.RELATIVE_MIP_GAP, ABS / abs(obj_hint or 1e9))
    t = time.perf_counter()
    st = s.Solve(p)
    dt = time.perf_counter() - t
    return dt, s.Objective().Value() if st in (0, 1) else float("nan"), {0: "optimal", 1: "feasible", 2: "infeasible", 6: "not solved"}.get(st, st)


def ortools(engine, workers):
    def run(path, threads=1):
        from ortools.linear_solver.python import model_builder as mb
        m = mb.Model()
        m.import_from_mps_file(mps(path))
        s = mb.Solver(engine)
        s.set_time_limit_in_seconds(LIMIT)
        if engine == "sat":
            s.set_solver_specific_parameters(f"num_workers:{workers} absolute_gap_limit:{ABS} relative_gap_limit:0")
        t = time.perf_counter()
        st = s.solve(m)
        dt = time.perf_counter() - t
        return dt, s.objective_value if st in (mb.SolveStatus.OPTIMAL, mb.SolveStatus.FEASIBLE) else float("nan"), str(st)
    return run


def mps(path):
    """the same model as MPS (written by HiGHS), for solvers that don't read this LP dialect"""
    out = os.path.join(tempfile.gettempdir(), "shed-" + os.path.basename(path)[:-3].replace("~", "_") + ".mps")
    if not os.path.exists(out):
        import highspy
        h = highspy.Highs()
        h.setOptionValue("output_flag", False)
        h.readModel(path)
        h.writeModel(out)
    return out


solvers = {
    "highs": highs,
    "scip": scip,
    "cbc": cbc,
    "cpsat-1": ortools("sat", 1),
    "cpsat-8": ortools("sat", 8),
}
files = sorted(f for f in os.listdir(lp_dir) if f.endswith(".lp"))
for f in files:
    meta = json.load(open(os.path.join(lp_dir, f[:-3] + ".json")))
    print(f"== {f}  (HiGHS WASM today: {meta['wasmMs']:.0f} ms, obj {meta['objective']:.1f})", flush=True)
    for name, fn in solvers.items():
        if only and name not in only:
            continue
        try:
            dt, obj, st = fn(os.path.join(lp_dir, f), obj_hint=meta["objective"]) if name == "cbc" else fn(os.path.join(lp_dir, f))
            print(f"   {name:<9} {dt*1000:8.0f} ms  obj {obj:14.1f}  {st}", flush=True)
        except Exception as e:  # a solver that can't read or solve the model
            print(f"   {name:<9} failed: {str(e)[:200]}", flush=True)
