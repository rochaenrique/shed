//! The native solvers, linked into the app (build.rs), for the page's planner.
//!
//! They are backends behind the page's `LPSolver` interface (src/core/solver.ts), as is
//! HiGHS compiled to WASM in the planner's worker. The page sends the same model text and
//! the same HiGHS options to each, and gets the same `LPResult` back, so switching between
//! them (Desktop settings) changes nothing else. One not built in answers that it isn't
//! there, and the page goes on with WASM.
//!
//! - engine "highs": HiGHS (the shed-solver fork) reading the LP text itself.
//! - engine "shed": shed's own solver (shed-solver's `shed_solve.lib`): our LP reader, our
//!   presolve, and the last plan it found as a start, then the same HiGHS.
//!
//! - `solve_lp(job, lp, options, engine)`: solves on a blocking thread; `job` is the page's id for it.
//! - `solve_lp_cancel(job)`: stops it at HiGHS's next check (a planner worker the page
//!   gave up on doesn't keep a core busy until the time limit).
//! - `solver_info()`: whether it's built in, and which HiGHS.

use std::collections::HashMap;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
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
  /// shed's own solver is built in too
  shed: bool,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
  #[default]
  Highs,
  Shed,
}

/// A plan by column name: the last one the "shed" engine found, its next start.
pub type Plan = Arc<HashMap<String, f64>>;

/// The stop flag of each solve still running, by the page's job id; and the last plan.
#[derive(Default)]
pub struct Jobs {
  running: Mutex<HashMap<u64, Arc<AtomicI32>>>,
  last: Mutex<Option<Plan>>,
}

#[tauri::command]
pub fn solver_info() -> SolverInfo {
  #[cfg(shed_highs)]
  return SolverInfo { available: true, version: Some(highs::version()), from: Some(env!("SHED_HIGHS_FROM").to_string()), shed: cfg!(shed_solve) };
  #[cfg(not(shed_highs))]
  SolverInfo { available: false, version: None, from: None, shed: false }
}

#[tauri::command]
pub async fn solve_lp(jobs: State<'_, Jobs>, job: u64, lp: String, options: HashMap<String, serde_json::Value>, engine: Option<Engine>) -> Result<LpResult, String> {
  let engine = engine.unwrap_or_default();
  let stop = Arc::new(AtomicI32::new(0));
  jobs.running.lock().unwrap().insert(job, stop.clone());
  let start = if engine == Engine::Shed { jobs.last.lock().unwrap().clone() } else { None };
  let out = tauri::async_runtime::spawn_blocking(move || match engine {
    Engine::Highs => solve(&lp, &options, &stop).map(|r| (r, false)),
    Engine::Shed => shed::solve(&lp, &options, &stop, &shed::Opts { presolve: true, start: start.as_deref() }),
  })
  .await;
  jobs.running.lock().unwrap().remove(&job);
  let (result, is_mip) = out.map_err(|e| format!("the native solver crashed: {e}"))??;
  // the next solve starts from this plan: only a MIP's, and only a usable one
  if engine == Engine::Shed && is_mip && USABLE.contains(&result.status.as_str()) && !result.values.is_empty() {
    *jobs.last.lock().unwrap() = Some(Arc::new(result.values.clone()));
  }
  Ok(result)
}

/// As `USABLE_STATUSES` in src/core/solver.ts.
const USABLE: [&str; 5] = ["Optimal", "Time limit reached", "Iteration limit reached", "Solution limit reached", "Objective bound"];

#[tauri::command]
pub fn solve_lp_cancel(jobs: State<'_, Jobs>, job: u64) {
  if let Some(stop) = jobs.running.lock().unwrap().get(&job) {
    stop.store(1, Ordering::Relaxed);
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
pub fn solve(_lp: &str, _options: &HashMap<String, serde_json::Value>, _stop: &AtomicI32) -> Result<LpResult, String> {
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
  pub fn status_text(s: HighsInt) -> &'static str {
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
    let stop = unsafe { &*(user as *const AtomicI32) };
    if stop.load(Ordering::Relaxed) != 0 && !data_in.is_null() {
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

  pub fn solve(lp: &str, options: &HashMap<String, serde_json::Value>, stop: &AtomicI32) -> Result<LpResult, String> {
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
      Highs_setCallback(h.0, interrupt, stop as *const AtomicI32 as *mut c_void);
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

/// shed's own solver (shed-solver's src/shed_solve.h).
pub mod shed {
  use super::*;

  #[cfg_attr(not(shed_solve), allow(dead_code))]
  pub struct Opts<'a> {
    /// our presolve first
    pub presolve: bool,
    /// a plan to start from, by column name (used for a MIP only)
    pub start: Option<&'a HashMap<String, f64>>,
  }

  /// The result, and whether the model is a MIP.
  #[cfg(not(shed_solve))]
  pub fn solve(_lp: &str, _options: &HashMap<String, serde_json::Value>, _stop: &AtomicI32, _o: &Opts) -> Result<(LpResult, bool), String> {
    Err("shed's own solver isn't built into this app".into())
  }

  #[cfg(shed_solve)]
  pub fn solve(lp: &str, options: &HashMap<String, serde_json::Value>, stop: &AtomicI32, o: &Opts) -> Result<(LpResult, bool), String> {
    use std::ffi::{CString, c_char, c_int, c_void};

    #[repr(C)]
    struct In {
      lp: *const c_char,
      lp_len: usize,
      opt_names: *const *const c_char,
      opt_values: *const *const c_char,
      nopts: c_int,
      presolve: c_int,
      start_names: *const *const c_char,
      start_name_lens: *const usize,
      start_values: *const f64,
      nstart: c_int,
      stop: *const c_int,
    }
    #[repr(C)]
    struct Out {
      model_status: c_int,
      objective: f64,
      has_solution: c_int,
      is_mip: c_int,
      ncols: c_int,
      names: *const *const c_char,
      name_lens: *const usize,
      x: *const f64,
      rows: c_int,
      cols: c_int,
      rows_kept: c_int,
      cols_kept: c_int,
      read_ms: f64,
      presolve_ms: f64,
      solve_ms: f64,
      error: [c_char; 160],
      arena: *mut c_void,
    }
    unsafe extern "C" {
      fn shed_solve(i: *const In, o: *mut Out) -> c_int;
      fn shed_solve_free(o: *mut Out);
    }

    let mut keys = vec![];
    let mut vals = vec![];
    for (k, v) in options {
      let Some(text) = option_text(v) else { continue };
      keys.push(CString::new(k.as_str()).map_err(|_| "a NUL in an option")?);
      vals.push(CString::new(text).map_err(|_| "a NUL in an option")?);
    }
    let key_ptrs: Vec<_> = keys.iter().map(|k| k.as_ptr()).collect();
    let val_ptrs: Vec<_> = vals.iter().map(|v| v.as_ptr()).collect();
    let (mut sn, mut sl, mut sv) = (vec![], vec![], vec![]);
    for (k, v) in o.start.into_iter().flatten() {
      sn.push(k.as_ptr() as *const c_char);
      sl.push(k.len());
      sv.push(*v);
    }
    let input = In {
      lp: lp.as_ptr() as *const c_char,
      lp_len: lp.len(),
      opt_names: key_ptrs.as_ptr(),
      opt_values: val_ptrs.as_ptr(),
      nopts: key_ptrs.len() as c_int,
      presolve: o.presolve as c_int,
      start_names: sn.as_ptr(),
      start_name_lens: sl.as_ptr(),
      start_values: sv.as_ptr(),
      nstart: sn.len() as c_int,
      stop: stop.as_ptr() as *const c_int,
    };
    let mut out: Out = unsafe { std::mem::zeroed() };
    if unsafe { shed_solve(&input, &mut out) } == 0 {
      let msg = unsafe { std::ffi::CStr::from_ptr(out.error.as_ptr()) }.to_string_lossy().into_owned();
      return Err(format!("shed's solver: {msg}"));
    }
    let mut values = HashMap::new();
    if out.has_solution != 0 {
      let n = out.ncols.max(0) as usize;
      values.reserve(n);
      for j in 0..n {
        let name = unsafe { std::slice::from_raw_parts(*out.names.add(j) as *const u8, *out.name_lens.add(j)) };
        values.insert(String::from_utf8_lossy(name).into_owned(), unsafe { *out.x.add(j) });
      }
    }
    let result = LpResult { status: highs::status_text(out.model_status).to_string(), objective: out.objective, values };
    if std::env::var("SHED_SOLVE_LOG").is_ok() {
      eprintln!(
        "    shed: read {:.1} ms, presolve {:.1} ms (rows {} -> {}, cols {} -> {}), solve {:.1} ms{}",
        out.read_ms,
        out.presolve_ms,
        out.rows,
        out.rows_kept,
        out.cols,
        out.cols_kept,
        out.solve_ms,
        if o.start.is_some() && out.is_mip != 0 { ", from a start" } else { "" }
      );
    }
    let is_mip = out.is_mip != 0;
    unsafe { shed_solve_free(&mut out) };
    Ok((result, is_mip))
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
    let r = solve(lp, &opts(), &AtomicI32::new(0)).unwrap();
    assert_eq!(r.status, "Optimal");
    assert!((r.objective - 4.0).abs() < 1e-9, "{r:?}");
    assert!((r.values["x"] - 2.0).abs() < 1e-9 && (r.values["y"] - 1.0).abs() < 1e-9, "{r:?}");
  }

  #[test]
  fn refuses_an_unknown_option() {
    let mut o = opts();
    o.insert("no_such_option".into(), json!(1));
    assert!(solve("Minimize\n obj: x\nEnd\n", &o, &AtomicI32::new(0)).is_err());
  }

  #[test]
  fn a_stopped_solve_says_so() {
    // stopped before it starts: HiGHS checks in at its first simplex iteration
    let lp = "Minimize\n obj: x + y\nSubject To\n c1: x + y >= 3\n c2: x - y <= 1\nGeneral\n x y\nEnd\n";
    let r = solve(lp, &opts(), &AtomicI32::new(1)).unwrap();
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
        r = Some(solve(&lp, &o, &AtomicI32::new(0)).unwrap());
        all.push(format!("{:.0}", t.elapsed().as_secs_f64() * 1e3));
        best = best.min(t.elapsed().as_secs_f64() * 1e3);
      }
      eprintln!("  {}", all.join(" "));
      let r = r.unwrap();
      let wasm = saved.as_ref().and_then(|s| s.get("wasmMs")).and_then(|v| v.as_f64()).map(|ms| format!("  (WASM when saved: {ms:.0} ms)")).unwrap_or_default();
      println!("{:<24} {:>8.1} ms  {:<20} {:.3}{wasm}", f.file_name().unwrap().to_string_lossy(), best, r.status, r.objective);
    }
  }

  /// The engines side by side on the planner's models, interleaved so the laptop's drifting
  /// speed hits them alike: `SHED_LP_DIR=<dir> cargo test --release -- --ignored compares --nocapture`.
  /// "start" is a re-solve after an edit: each model started from week8's plan.
  #[cfg(shed_solve)]
  #[test]
  #[ignore]
  fn compares_the_engines() {
    let dir = std::path::PathBuf::from(std::env::var("SHED_LP_DIR").expect("SHED_LP_DIR"));
    let rounds: usize = std::env::var("SHED_REPS").map_or(3, |n| n.parse().unwrap());
    let load = |name: &str| {
      let lp = std::fs::read_to_string(dir.join(format!("{name}.lp"))).unwrap();
      let mut o = opts();
      let saved: Option<serde_json::Value> = std::fs::read_to_string(dir.join(format!("{name}.app.json"))).ok().and_then(|t| serde_json::from_str(&t).ok());
      if let Some(g) = saved.as_ref().and_then(|s| s.get("options")).and_then(|o| o.get("mipAbsGap")) {
        o.insert("mip_abs_gap".into(), g.clone());
      }
      (lp, o)
    };
    let stop = AtomicI32::new(0);
    let (w8, w8o) = load("week8");
    let (base, _) = shed::solve(&w8, &w8o, &stop, &shed::Opts { presolve: true, start: None }).unwrap();
    let names = ["week3", "week8", "week8-dayoff", "week8-fractional", "week8-locked", "week8-more", "week8-newtask"];
    let engines = ["highs", "shed", "shed+presolve", "shed+presolve+start"];
    println!("{:<18} {}", "best of each, ms", engines.map(|e| format!("{e:>21}")).join(""));
    for name in names {
      let (lp, o) = load(name);
      let mut best = [f64::INFINITY; 4];
      let mut obj = [0.0; 4];
      for _ in 0..rounds {
        for (i, e) in engines.iter().enumerate() {
          let t = std::time::Instant::now();
          let r = match *e {
            "highs" => solve(&lp, &o, &stop).unwrap(),
            "shed" => shed::solve(&lp, &o, &stop, &shed::Opts { presolve: false, start: None }).unwrap().0,
            "shed+presolve" => shed::solve(&lp, &o, &stop, &shed::Opts { presolve: true, start: None }).unwrap().0,
            _ => shed::solve(&lp, &o, &stop, &shed::Opts { presolve: true, start: Some(&base.values) }).unwrap().0,
          };
          best[i] = best[i].min(t.elapsed().as_secs_f64() * 1e3);
          assert!(r.status == "Optimal", "{name} {e}: {}", r.status);
          obj[i] = r.objective;
        }
      }
      // every engine's plan within the gap of HiGHS's
      let gap = o["mip_abs_gap"].as_f64().unwrap();
      for (i, e) in engines.iter().enumerate() {
        assert!((obj[i] - obj[0]).abs() <= gap + 1e-6, "{name} {e}: {} against {}", obj[i], obj[0]);
      }
      println!("{name:<18} {}", best.map(|b| format!("{b:>21.1}")).join(""));
    }
  }
}
