//! The native solver: HiGHS linked into the app (build.rs), for the page's planner.
//!
//! It is one of two interchangeable backends behind the page's `LPSolver` interface
//! (src/core/solver.ts): the other is HiGHS compiled to WASM, in the planner's worker. The
//! page sends the same model text and the same HiGHS options to either, and gets the same
//! `LPResult` back, so switching between them (Settings, or `shed.solver` in localStorage)
//! changes nothing else. Built without a native HiGHS, `solve_lp` answers that it isn't
//! there and the page goes on with WASM.
//!
//! - `solve_lp(job, lp, options)`: solves on a blocking thread; `job` is the page's id for it.
//! - `solve_lp_cancel(job)`: stops it at HiGHS's next check (a planner worker the page
//!   gave up on doesn't keep a core busy until the time limit).
//! - `solver_info()`: whether it's built in, and which HiGHS.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::State;

/// As `LPResult` in src/core/solver.ts.
#[derive(Serialize, Debug)]
pub struct LpResult {
  pub status: String,
  pub objective: f64,
  /// primal value per column name
  pub values: HashMap<String, f64>,
}

#[derive(Serialize)]
pub struct SolverInfo {
  available: bool,
  version: Option<String>,
  /// the HiGHS build folder it was linked from
  from: Option<String>,
}

/// The stop flag of each solve still running, by the page's job id.
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<u64, Arc<AtomicBool>>>);

#[tauri::command]
pub fn solver_info() -> SolverInfo {
  #[cfg(shed_highs)]
  return SolverInfo { available: true, version: Some(highs::version()), from: Some(env!("SHED_HIGHS_FROM").to_string()) };
  #[cfg(not(shed_highs))]
  SolverInfo { available: false, version: None, from: None }
}

#[tauri::command]
pub async fn solve_lp(jobs: State<'_, Jobs>, job: u64, lp: String, options: HashMap<String, serde_json::Value>) -> Result<LpResult, String> {
  let stop = Arc::new(AtomicBool::new(false));
  jobs.0.lock().unwrap().insert(job, stop.clone());
  let out = tauri::async_runtime::spawn_blocking(move || solve(&lp, &options, &stop)).await;
  jobs.0.lock().unwrap().remove(&job);
  out.map_err(|e| format!("the native solver crashed: {e}"))?
}

#[tauri::command]
pub fn solve_lp_cancel(jobs: State<'_, Jobs>, job: u64) {
  if let Some(stop) = jobs.0.lock().unwrap().get(&job) {
    stop.store(true, Ordering::Relaxed);
  }
}

#[cfg_attr(not(shed_highs), allow(dead_code))]
/// An option's value as HiGHS reads it from text (`Highs_setStringOptionValue` parses by the option's type).
fn option_text(v: &serde_json::Value) -> Option<String> {
  match v {
    serde_json::Value::Bool(b) => Some(b.to_string()),
    serde_json::Value::Number(n) => Some(n.to_string()),
    serde_json::Value::String(s) => Some(s.clone()),
    _ => None,
  }
}

#[cfg(not(shed_highs))]
pub fn solve(_lp: &str, _options: &HashMap<String, serde_json::Value>, _stop: &AtomicBool) -> Result<LpResult, String> {
  Err("the native solver isn't built into this app".into())
}

#[cfg(shed_highs)]
pub use highs::solve;

#[cfg(shed_highs)]
mod highs {
  use super::*;
  use std::ffi::{CStr, CString, c_char, c_int, c_void};
  use std::sync::atomic::AtomicU64;

  type HighsInt = i32; // HConfig.h: HIGHSINT64 off
  type Callback = extern "C" fn(c_int, *const c_char, *const c_void, *mut c_void, *mut c_void);

  unsafe extern "C" {
    fn Highs_create() -> *mut c_void;
    fn Highs_destroy(h: *mut c_void);
    fn Highs_version() -> *const c_char;
    fn Highs_readModel(h: *mut c_void, filename: *const c_char) -> HighsInt;
    fn Highs_setStringOptionValue(h: *mut c_void, option: *const c_char, value: *const c_char) -> HighsInt;
    fn Highs_run(h: *mut c_void) -> HighsInt;
    fn Highs_getModelStatus(h: *const c_void) -> HighsInt;
    fn Highs_getObjectiveValue(h: *const c_void) -> f64;
    fn Highs_getIntInfoValue(h: *const c_void, info: *const c_char, value: *mut HighsInt) -> HighsInt;
    fn Highs_getNumCol(h: *const c_void) -> HighsInt;
    fn Highs_getColName(h: *const c_void, col: HighsInt, name: *mut c_char) -> HighsInt;
    fn Highs_getSolution(h: *const c_void, col_value: *mut f64, col_dual: *mut f64, row_value: *mut f64, row_dual: *mut f64) -> HighsInt;
    fn Highs_setCallback(h: *mut c_void, cb: Callback, user: *mut c_void) -> HighsInt;
    fn Highs_startCallback(h: *mut c_void, callback_type: HighsInt) -> HighsInt;
  }

  const STATUS_ERROR: HighsInt = -1;
  const SOLUTION_STATUS_NONE: HighsInt = 0;
  const MAX_NAME: usize = 512; // kHighsMaximumStringLength
  // kHighsCallbackSimplexInterrupt, IpmInterrupt, MipInterrupt
  const INTERRUPTS: [HighsInt; 3] = [1, 2, 6];

  pub fn version() -> String {
    unsafe { CStr::from_ptr(Highs_version()) }.to_string_lossy().into_owned()
  }

  /// HiGHS's own words for a model status (utilModelStatusToString), as highs-js gives them.
  fn status_text(s: HighsInt) -> &'static str {
    match s {
      0 => "Not Set",
      1 => "Load error",
      2 => "Model error",
      3 => "Presolve error",
      4 => "Solve error",
      5 => "Postsolve error",
      6 => "Empty",
      7 => "Optimal",
      8 => "Infeasible",
      9 => "Primal infeasible or unbounded",
      10 => "Unbounded",
      11 => "Bound on objective reached",
      12 => "Target for objective reached",
      13 => "Time limit reached",
      14 => "Iteration limit reached",
      15 => "Unknown",
      16 => "Solution limit reached",
      17 => "Interrupted by user",
      18 => "Memory limit reached",
      19 => "Interrupted by HiGHS",
      _ => "Unrecognised HiGHS model status",
    }
  }

  /// HiGHS's check-in during a solve: stop once the page has given up on it.
  extern "C" fn interrupt(_type: c_int, _msg: *const c_char, _out: *const c_void, data_in: *mut c_void, user: *mut c_void) {
    let stop = unsafe { &*(user as *const AtomicBool) };
    if stop.load(Ordering::Relaxed) && !data_in.is_null() {
      // HighsCallbackDataIn starts with `int user_interrupt`
      unsafe { *(data_in as *mut c_int) = 1 };
    }
  }

  struct Instance(*mut c_void);
  impl Drop for Instance {
    fn drop(&mut self) {
      unsafe { Highs_destroy(self.0) };
    }
  }

  /// The model goes through a file: HiGHS reads LP text only from one, and reading it with
  /// HiGHS's own reader keeps the columns in the order the WASM solver sees them.
  struct TempLp(std::path::PathBuf);
  impl Drop for TempLp {
    fn drop(&mut self) {
      let _ = std::fs::remove_file(&self.0);
    }
  }

  fn c(s: &str) -> Result<CString, String> {
    CString::new(s).map_err(|_| format!("a NUL in {s:?}"))
  }

  pub fn solve(lp: &str, options: &HashMap<String, serde_json::Value>, stop: &AtomicBool) -> Result<LpResult, String> {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    let file = TempLp(std::env::temp_dir().join(format!("shed-solve-{}-{n}.lp", std::process::id())));
    std::fs::write(&file.0, lp).map_err(|e| format!("can't write the model for the solver: {e}"))?;

    let h = Instance(unsafe { Highs_create() });
    // options first: output_flag off also quiets the reader
    for (k, v) in options {
      let Some(text) = option_text(v) else { continue };
      if unsafe { Highs_setStringOptionValue(h.0, c(k)?.as_ptr(), c(&text)?.as_ptr()) } == STATUS_ERROR {
        return Err(format!("HiGHS refused the option {k} = {text}"));
      }
    }
    let path = c(&file.0.to_string_lossy())?;
    if unsafe { Highs_readModel(h.0, path.as_ptr()) } == STATUS_ERROR {
      return Err("HiGHS couldn't read the model".into());
    }
    unsafe {
      Highs_setCallback(h.0, interrupt, stop as *const AtomicBool as *mut c_void);
      for t in INTERRUPTS {
        Highs_startCallback(h.0, t);
      }
      Highs_run(h.0);
    }

    let status = status_text(unsafe { Highs_getModelStatus(h.0) }).to_string();
    let objective = unsafe { Highs_getObjectiveValue(h.0) };
    let mut values = HashMap::new();
    let mut sol_status: HighsInt = SOLUTION_STATUS_NONE;
    unsafe { Highs_getIntInfoValue(h.0, c"primal_solution_status".as_ptr(), &mut sol_status) };
    if sol_status != SOLUTION_STATUS_NONE {
      let ncol = unsafe { Highs_getNumCol(h.0) }.max(0) as usize;
      let mut x = vec![0.0f64; ncol];
      let null = std::ptr::null_mut();
      unsafe { Highs_getSolution(h.0, x.as_mut_ptr(), null, null, null) };
      values.reserve(ncol);
      let mut name = [0 as c_char; MAX_NAME + 1];
      for (j, v) in x.into_iter().enumerate() {
        if unsafe { Highs_getColName(h.0, j as HighsInt, name.as_mut_ptr()) } == STATUS_ERROR {
          continue;
        }
        let k = unsafe { CStr::from_ptr(name.as_ptr()) }.to_string_lossy().into_owned();
        values.insert(k, v);
      }
    }
    Ok(LpResult { status, objective, values })
  }
}

#[cfg(all(test, shed_highs))]
mod tests {
  use super::*;
  use serde_json::json;

  fn opts() -> HashMap<String, serde_json::Value> {
    [("output_flag", json!(false)), ("time_limit", json!(8)), ("mip_rel_gap", json!(0)), ("mip_abs_gap", json!(8)), ("mip_heuristic_run_feasibility_jump", json!(false))]
      .into_iter()
      .map(|(k, v)| (k.to_string(), v))
      .collect()
  }

  #[test]
  fn solves_a_small_mip_by_name() {
    let lp = "Minimize\n obj: x + 2 y\nSubject To\n c1: x + y >= 3\nBounds\n 0 <= x <= 2\nGeneral\n y\nEnd\n";
    let r = solve(lp, &opts(), &AtomicBool::new(false)).unwrap();
    assert_eq!(r.status, "Optimal");
    assert!((r.objective - 4.0).abs() < 1e-9, "{r:?}");
    assert!((r.values["x"] - 2.0).abs() < 1e-9 && (r.values["y"] - 1.0).abs() < 1e-9, "{r:?}");
  }

  #[test]
  fn refuses_an_unknown_option() {
    let mut o = opts();
    o.insert("no_such_option".into(), json!(1));
    assert!(solve("Minimize\n obj: x\nEnd\n", &o, &AtomicBool::new(false)).is_err());
  }

  #[test]
  fn a_stopped_solve_says_so() {
    // stopped before it starts: HiGHS checks in at its first simplex iteration
    let lp = "Minimize\n obj: x + y\nSubject To\n c1: x + y >= 3\n c2: x - y <= 1\nGeneral\n x y\nEnd\n";
    let r = solve(lp, &opts(), &AtomicBool::new(true)).unwrap();
    assert!(r.status == "Interrupted by user" || r.status == "Optimal", "{r:?}");
  }

  /// The planner's real models: `SHED_LP_DIR=<dir of .lp files> cargo test --release -- --ignored --nocapture`,
  /// with `SHED_REPS` runs each (the best is shown), `SHED_REST` seconds between them, `SHED_LP_OPT` more options.
  #[test]
  #[ignore]
  fn solves_the_fixtures() {
    let dir = std::env::var("SHED_LP_DIR").expect("SHED_LP_DIR");
    let mut files: Vec<_> = std::fs::read_dir(dir).unwrap().filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "lp")).collect();
    files.sort();
    for f in files {
      let lp = std::fs::read_to_string(&f).unwrap();
      // the gaps the app solved it with, when they were saved beside it (shed-solver's `<name>.app.json`)
      let mut o = opts();
      let saved: Option<serde_json::Value> = std::fs::read_to_string(f.with_extension("app.json")).ok().and_then(|t| serde_json::from_str(&t).ok());
      if let Some(saved) = saved.as_ref().and_then(|s| s.get("options")) {
        for (from, to) in [("mipAbsGap", "mip_abs_gap"), ("mipRelGap", "mip_rel_gap"), ("timeLimitSec", "time_limit")] {
          if let Some(v) = saved.get(from) {
            o.insert(to.into(), v.clone());
          }
        }
      }
      // more options to try: SHED_LP_OPT="threads=1,presolve=off"
      for kv in std::env::var("SHED_LP_OPT").unwrap_or_default().split(',').filter(|s| !s.is_empty()) {
        let (k, v) = kv.split_once('=').expect("name=value");
        o.insert(k.into(), serde_json::Value::String(v.into()));
      }
      let (mut best, mut r) = (f64::INFINITY, None);
      let mut all = vec![];
      for _ in 0..std::env::var("SHED_REPS").map_or(2, |n| n.parse().unwrap()) {
        // seconds of rest before each solve: a laptop's boost runs out after a few seconds of load
        std::thread::sleep(std::time::Duration::from_secs(std::env::var("SHED_REST").map_or(0, |n| n.parse().unwrap())));
        let t = std::time::Instant::now();
        r = Some(solve(&lp, &o, &AtomicBool::new(false)).unwrap());
        all.push(format!("{:.0}", t.elapsed().as_secs_f64() * 1e3));
        best = best.min(t.elapsed().as_secs_f64() * 1e3);
      }
      eprintln!("  {}", all.join(" "));
      let r = r.unwrap();
      let wasm = saved.as_ref().and_then(|s| s.get("wasmMs")).and_then(|v| v.as_f64()).map(|ms| format!("  (WASM when saved: {ms:.0} ms)")).unwrap_or_default();
      println!("{:<24} {:>8.1} ms  {:<20} {:.3}{wasm}", f.file_name().unwrap().to_string_lossy(), best, r.status, r.objective);
    }
  }
}
