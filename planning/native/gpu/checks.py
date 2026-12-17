"""Two checks beside bench.py: does asking for PDLP change a MIP solve at all, and is the Mar 31
MIP's slow native time down to threads or to the search path (the seed).
  <venv>/python -I planning/native/gpu/checks.py <models dir>"""
import os, sys, tempfile, time

import highspy

dir_ = sys.argv[1]


def mip(name, extra):
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    refused = []
    for k, v in {"time_limit": 120.0, "mip_abs_gap": 45.0, "mip_rel_gap": 0.0, "mip_heuristic_run_feasibility_jump": False, **extra}.items():
        if h.setOptionValue(k, v) != highspy.HighsStatus.kOk:
            refused.append(f"{k}={v}")
    h.readModel(os.path.join(dir_, f"{name}.lp"))
    t = time.perf_counter()
    h.run()
    i = h.getInfo()
    print(f"{name:<10} {str(extra):<34} {(time.perf_counter() - t) * 1e3:7.0f} ms  obj {i.objective_function_value:.1f}  "
          f"nodes {i.mip_node_count}  simplex it {i.simplex_iteration_count}  pdlp it {i.pdlp_iteration_count}  refused {refused}", flush=True)


for extra in [{}, {"solver": "pdlp"}, {"mip_lp_solver": "pdlp"}]:
    mip("week8", extra)
for extra in [{}, {"threads": 1, "parallel": "off"}, {"random_seed": 1}, {"random_seed": 2}, {"random_seed": 3}]:
    # threads is fixed per process once HiGHS has run
    highspy.Highs.resetGlobalScheduler(True)
    mip("jan-mar31", extra)
