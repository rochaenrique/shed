//! Native HiGHS on the LPs a re-plan sends to the WASM solver (planning/native/dump-lps.ts).
//!   cargo run --release -- solve <dir-of-lps>
use std::ffi::CString;
use std::os::raw::c_void;
use std::path::Path;
use std::time::Instant;

use highs_sys::*;

mod store;

fn c(s: &str) -> CString {
  CString::new(s).unwrap()
}

struct Model {
  h: *mut c_void,
}
unsafe impl Send for Model {}

impl Model {
  fn new(lp: &Path, opts: &serde_json::Value, extra: &[(&str, &str)]) -> (Model, f64) {
    unsafe {
      let h = Highs_create();
      Highs_setBoolOptionValue(h, c("output_flag").as_ptr(), std::env::var("LOG").is_ok() as i32);
      Highs_setDoubleOptionValue(h, c("time_limit").as_ptr(), opts["timeLimitSec"].as_f64().unwrap_or(8.0));
      Highs_setDoubleOptionValue(h, c("mip_rel_gap").as_ptr(), std::env::var("REL_GAP").ok().and_then(|v| v.parse().ok()).unwrap_or(opts["mipRelGap"].as_f64().unwrap_or(0.01)));
      Highs_setDoubleOptionValue(h, c("mip_abs_gap").as_ptr(), std::env::var("ABS_GAP").ok().and_then(|v| v.parse().ok()).unwrap_or(opts["mipAbsGap"].as_f64().unwrap_or(8.0)));
      let env_opts = std::env::var("OPTS").unwrap_or_default();
      for kv in env_opts.split(',').filter(|s| !s.is_empty()) {
        let (k, v) = kv.split_once('=').unwrap();
        Highs_setStringOptionValue(h, c(k).as_ptr(), c(v).as_ptr());
        let _ = Highs_setOptionValue(h, c(k).as_ptr(), c(v).as_ptr());
      }
      for (k, v) in extra {
        Highs_setOptionValue(h, c(k).as_ptr(), c(v).as_ptr());
      }
      let t = Instant::now();
      let st = Highs_readModel(h, c(lp.to_str().unwrap()).as_ptr());
      assert!(st != -1, "can't read {lp:?}");
      (Model { h }, t.elapsed().as_secs_f64() * 1e3)
    }
  }
  fn run(&self) -> (f64, String, f64) {
    unsafe {
      let t = Instant::now();
      Highs_run(self.h);
      let ms = t.elapsed().as_secs_f64() * 1e3;
      let status = Highs_getModelStatus(self.h);
      // 7 optimal, 13 time limit (HiGHS's kHighsModelStatus*)
      let s = match status { 7 => "Optimal".to_string(), 13 => "Time limit".to_string(), n => format!("status {n}") };
      (ms, s, Highs_getObjectiveValue(self.h))
    }
  }
  fn solution(&self) -> Vec<f64> {
    unsafe {
      let n = Highs_getNumCol(self.h) as usize;
      let mut col = vec![0.0; n];
      let mut dual = vec![0.0; n];
      let m = Highs_getNumRow(self.h) as usize;
      let (mut rv, mut rd) = (vec![0.0; m], vec![0.0; m]);
      Highs_getSolution(self.h, col.as_mut_ptr(), dual.as_mut_ptr(), rv.as_mut_ptr(), rd.as_mut_ptr());
      col
    }
  }
  fn names(&self) -> Vec<String> {
    unsafe {
      let n = Highs_getNumCol(self.h);
      (0..n)
        .map(|i| {
          let mut buf = vec![0 as std::os::raw::c_char; 512];
          Highs_getColName(self.h, i, buf.as_mut_ptr());
          std::ffi::CStr::from_ptr(buf.as_ptr()).to_string_lossy().into_owned()
        })
        .collect()
    }
  }
  /// another model's plan as this one's start, matched by column name (missing ones left open)
  fn set_start_by_name(&self, names: &[String], vals: &[f64]) -> usize {
    let (mut idx, mut v) = (vec![], vec![]);
    unsafe {
      for (n, x) in names.iter().zip(vals) {
        let mut i = 0;
        if Highs_getColByName(self.h, c(n).as_ptr(), &mut i) == 0 {
          idx.push(i);
          v.push(*x);
        }
      }
      Highs_setSparseSolution(self.h, idx.len() as _, idx.as_ptr(), v.as_ptr());
    }
    idx.len()
  }
  fn set_start(&self, col: &[f64]) {
    unsafe {
      Highs_setSolution(self.h, col.as_ptr(), std::ptr::null(), std::ptr::null(), std::ptr::null());
    }
  }
}
impl Drop for Model {
  fn drop(&mut self) {
    unsafe { Highs_destroy(self.h) }
  }
}

fn median(mut xs: Vec<f64>) -> f64 {
  xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
  xs[xs.len() / 2]
}

fn time<T>(label: &str, reps: usize, mut f: impl FnMut() -> T) -> T {
  let mut out = f();
  let mut xs = vec![];
  for _ in 0..reps {
    let t = Instant::now();
    out = f();
    xs.push(t.elapsed().as_secs_f64() * 1e3);
  }
  println!("{label:<56} {:>8.2} ms", median(xs));
  out
}

/// today's JSON file against SHB1, in native code
fn store_bench(json_path: &str, raw_path: &str, out_path: &str) {
  use serde_json::Value;
  let text = std::fs::read_to_string(json_path).unwrap();
  println!("{json_path}: {:.2} MB", text.len() as f64 / 1e6);
  time("read the JSON file", 7, || std::fs::read_to_string(json_path).unwrap().len());
  let file: Value = time("serde_json: parse all of it", 7, || serde_json::from_str::<Value>(&text).unwrap());
  // the head in full (today's file has it as a delta): from the unpacked copy
  let raw: Value = serde_json::from_str(&std::fs::read_to_string(raw_path).unwrap()).unwrap();
  let head = file["tree"]["head"].as_str().unwrap();
  let head_inputs = raw["tree"]["nodes"][head]["inputs"].clone();
  let bytes = time("SHB1: encode (a save)", 7, || store::encode(&file, &head_inputs));
  std::fs::write(out_path, &bytes).unwrap();
  println!("SHB1: {:.2} MB ({:.0}% of the JSON)", bytes.len() as f64 / 1e6, 100.0 * bytes.len() as f64 / text.len() as f64);
  time("SHB1: read the file", 7, || std::fs::read(out_path).unwrap().len());
  let buf = std::fs::read(out_path).unwrap();
  let h = time("SHB1: open + the current version's inputs", 7, || store::Shb::open(&buf).head_inputs());
  assert_eq!(h, head_inputs, "the head must round-trip");
  time("SHB1: open + current version + tree + log", 7, || {
    let f = store::Shb::open(&buf);
    (f.head_inputs(), f.tree_meta(), f.log())
  });
  time("SHB1: decode everything (every version, tree, log)", 7, || {
    let f = store::Shb::open(&buf);
    let all: Vec<_> = (0..f.nodes).map(|i| f.node(i)).collect();
    (all.len(), f.tree_meta(), f.log())
  });
  time("read + open + current version, from disk", 7, || {
    let b = std::fs::read(out_path).unwrap();
    store::Shb::open(&b).head_inputs()
  });
}

fn main() {
  let args: Vec<String> = std::env::args().collect();
  if args[1] == "store" {
    return store_bench(&args[2], &args[3], &args[4]);
  }
  let dir = Path::new(&args[2]);
  let reps: usize = std::env::var("REPS").ok().and_then(|v| v.parse().ok()).unwrap_or(5);
  let mut files: Vec<_> = std::fs::read_dir(dir).unwrap().filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "lp")).collect();
  files.sort();
  // each plain model's plan, for the edits that start from it
  let mut plans: std::collections::HashMap<String, (Vec<String>, Vec<f64>)> = Default::default();
  for lp in files {
    let meta: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(lp.with_extension("json")).unwrap()).unwrap();
    let opts = &meta["options"];
    let name = lp.file_stem().unwrap().to_string_lossy();
    println!("== {name}: wasm {:.0} ms, {} obj {}", meta["wasmMs"].as_f64().unwrap(), meta["status"], meta["objective"]);

    // 1. plain, one thread
    let mut solves = vec![];
    let mut reads = vec![];
    let mut last = None;
    for _ in 0..reps {
      let (m, read) = Model::new(&lp, opts, &[("threads", "1")]);
      let (ms, st, obj) = m.run();
      reads.push(read);
      solves.push(ms);
      last = Some((st, obj, m.solution()));
    }
    let (st, obj, sol) = last.unwrap();
    plans.insert(name.to_string(), ({ let (m, _) = Model::new(&lp, opts, &[]); m.names() }, sol.clone()));
    println!("native, 1 thread:   read {:.1} ms, solve {:.0} ms  ({st}, obj {obj})", median(reads), median(solves.clone()));

    if std::env::var("QUICK").is_ok() {
      continue;
    }
    // 2. all threads
    let mut xs = vec![];
    for _ in 0..reps {
      let (m, _) = Model::new(&lp, opts, &[]);
      xs.push(m.run().0);
    }
    println!("native, threads on: solve {:.0} ms", median(xs));

    // 3. started from the last plan (what an edit that keeps the plan would get)
    let mut xs = vec![];
    for _ in 0..reps {
      let (m, _) = Model::new(&lp, opts, &[("threads", "1")]);
      m.set_start(&sol);
      xs.push(m.run().0);
    }
    println!("native, warm start: solve {:.0} ms", median(xs));

    // 3b. an edit, started from the plan before it
    if let Some(from) = meta["startFrom"].as_str() {
      let (names, vals) = &plans[from];
      let mut xs = vec![];
      let mut matched = 0;
      let mut res = None;
      for _ in 0..reps {
        let (m, _) = Model::new(&lp, opts, &[("threads", "1")]);
        matched = m.set_start_by_name(names, vals);
        let r = m.run();
        xs.push(r.0);
        res = Some((r.1, r.2));
      }
      let (st, obj) = res.unwrap();
      println!("native, from the plan before the edit: solve {:.0} ms ({matched} of {} columns matched; {st}, obj {obj})", median(xs), names.len());
    }

    // 4. a race: 4 seeds at once, the first one done wins
    let mut xs = vec![];
    for _ in 0..reps {
      let t = Instant::now();
      let (tx, rx) = std::sync::mpsc::channel();
      let mut hs = vec![];
      for seed in 0..4 {
        let (m, _) = Model::new(&lp, opts, &[("threads", "1"), ("random_seed", &seed.to_string())]);
        let tx = tx.clone();
        hs.push(std::thread::spawn(move || {
          let r = m.run();
          let _ = tx.send(r.0);
        }));
      }
      let _first = rx.recv().unwrap();
      xs.push(t.elapsed().as_secs_f64() * 1e3);
      for h in hs {
        h.join().unwrap();
      }
    }
    println!("native, race of 4:  first done {:.0} ms (incl. reading 4 models)", median(xs));
  }
}
