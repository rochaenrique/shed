use std::path::PathBuf;

fn main() {
  native_highs();
  tauri_build::build()
}

/// Links a native HiGHS for the `solve_lp` command (src/solver.rs), when one is there, and shed's own
/// solver on top of it when that is built too.
///
/// - `SHED_HIGHS_DIR`: a HiGHS CMake build folder (static, `Release/bin/highs.lib` and
///   `highs_extras.lib`). By default the shed-solver fork next to this repo:
///   `../../shed-solver/build/highs-opt`. Point it at `build/highs-ref` for HiGHS as is.
/// - `SHED_HIGHS=off`, or no library found: the app builds without it, `solve_lp` answers
///   that it isn't there, and the page plans with the WASM solver as before.
fn native_highs() {
  println!("cargo::rustc-check-cfg=cfg(shed_highs)");
  println!("cargo::rustc-check-cfg=cfg(shed_solve)");
  println!("cargo::rerun-if-env-changed=SHED_HIGHS_DIR");
  println!("cargo::rerun-if-env-changed=SHED_HIGHS");
  if std::env::var("SHED_HIGHS").is_ok_and(|v| v == "off") {
    return;
  }
  let dir = match std::env::var("SHED_HIGHS_DIR") {
    Ok(d) => PathBuf::from(d),
    Err(_) => PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../shed-solver/build/highs-opt"),
  };
  let bin = dir.join("Release").join("bin");
  let main_lib = bin.join("highs.lib");
  let extras = bin.join("highs_extras.lib");
  println!("cargo::rerun-if-changed={}", main_lib.display());
  if !main_lib.exists() {
    println!("cargo::warning=no native HiGHS at {}: the app plans with the WASM solver", main_lib.display());
    return;
  }
  println!("cargo::rustc-link-search=native={}", bin.display());
  println!("cargo::rustc-link-lib=static=highs");
  if extras.exists() {
    println!("cargo::rustc-link-lib=static=highs_extras");
  }
  println!("cargo::rustc-cfg=shed_highs");
  println!("cargo::rustc-env=SHED_HIGHS_FROM={}", dir.display());
  shed_solver(&dir);
}

/// shed's own solver (backend "shed"): `shed_solve.lib` from shed-solver's `build.bat lib`, on top of
/// the same HiGHS. `SHED_SOLVE_LIB` names the file; by default it sits beside the HiGHS build folder.
fn shed_solver(highs_dir: &std::path::Path) {
  println!("cargo::rerun-if-env-changed=SHED_SOLVE_LIB");
  let lib = std::env::var("SHED_SOLVE_LIB").map(PathBuf::from).unwrap_or_else(|_| highs_dir.join("../shed_solve.lib"));
  println!("cargo::rerun-if-changed={}", lib.display());
  if !lib.exists() {
    println!("cargo::warning=no shed_solve.lib at {}: the \"shed\" solver isn't built in", lib.display());
    return;
  }
  println!("cargo::rustc-link-search=native={}", lib.parent().unwrap().display());
  println!("cargo::rustc-link-lib=static=shed_solve");
  println!("cargo::rustc-cfg=shed_solve");
}
