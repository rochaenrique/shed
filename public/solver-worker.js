/* Classic worker: runs HiGHS off the main thread. Message in: {id, lp, options}. Out: {id, result} | {id, error}. */
importScripts("/highs/highs.js");
let highsPromise = null;
function getHighs() {
  // `Module` is the global loader defined by highs.js
  highsPromise ??= Module({ locateFile: (f) => "/highs/" + f });
  return highsPromise;
}
self.onmessage = async (e) => {
  const { id, lp, options } = e.data;
  try {
    const highs = await getHighs();
    const res = highs.solve(lp, {
      time_limit: (options && options.timeLimitSec) || 8,
      mip_rel_gap: (options && options.mipRelGap) || 0.01,
      // defaults come from DEFAULT_ABS_GAP in src/core/solver.ts via the client
      mip_abs_gap: (options && options.mipAbsGap) || 0,
      output_flag: false,
    });
    const values = {};
    for (const k in res.Columns) values[k] = res.Columns[k].Primal || 0;
    self.postMessage({ id, result: { status: res.Status, objective: res.ObjectiveValue, values } });
  } catch (err) {
    // a failed HiGHS instance can be left in a bad state; reload on next call
    highsPromise = null;
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
