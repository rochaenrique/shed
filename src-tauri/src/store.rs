//! Plan files: one folder, flat names (`<planId>.shed.json`, `meta.json`).
//!
//! - Writes go to a hidden temp file that then replaces the real one, so a
//!   crash mid-write never leaves half a plan.
//! - A watcher reports files changed by anything else. What the app itself
//!   wrote or read is remembered by hash, so its own saves are not echoed back.
//! - A guarded write refuses to replace a file that changed since the app
//!   last read or wrote it (`"changed"`): the page then merges and saves again,
//!   so an edit from outside (the MCP server) is never overwritten.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, State};

pub struct Store {
  dir: PathBuf,
  /// last content the app itself read or wrote, per file
  known: Arc<Mutex<HashMap<String, u64>>>,
  _watcher: RecommendedWatcher,
}

fn hash(s: &str) -> u64 {
  let mut h = DefaultHasher::new();
  s.hash(&mut h);
  h.finish()
}

/// A plain file name in the folder: no paths, no hidden or temp files.
fn check_name(name: &str) -> Result<(), String> {
  let ok = !name.is_empty() && name.len() <= 200 && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
  if ok { Ok(()) } else { Err(format!("not a plan file name: {name}")) }
}

impl Store {
  pub fn open(app: AppHandle, dir: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
    fs::create_dir_all(&dir)?;
    let known: Arc<Mutex<HashMap<String, u64>>> = Arc::default();
    let mine = known.clone();
    // last content reported per file, so one change is reported once
    let reported: Mutex<HashMap<String, u64>> = Mutex::default();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
      let Ok(ev) = res else { return };
      if !matches!(ev.kind, EventKind::Create(_) | EventKind::Modify(_)) {
        return;
      }
      for path in ev.paths {
        let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_owned) else { continue };
        if check_name(&name).is_err() {
          continue;
        }
        // a file being replaced can be briefly unreadable: the next event has it
        let Ok(text) = fs::read_to_string(&path) else { continue };
        let h = hash(&text);
        if mine.lock().unwrap().get(&name) == Some(&h) {
          continue; // the app's own write (or what it already read)
        }
        {
          let mut r = reported.lock().unwrap();
          if r.get(&name) == Some(&h) {
            continue;
          }
          r.insert(name.clone(), h);
        }
        let _ = app.emit("store-changed", name);
      }
    })?;
    watcher.watch(&dir, RecursiveMode::NonRecursive)?;
    Ok(Self { dir, known, _watcher: watcher })
  }
}

/// Where the plans are (shown in the app, for backups).
#[tauri::command]
pub fn store_dir(store: State<'_, Store>) -> String {
  store.dir.display().to_string()
}

#[tauri::command]
pub fn store_read(store: State<'_, Store>, name: String) -> Result<Option<String>, String> {
  check_name(&name)?;
  match fs::read_to_string(store.dir.join(&name)) {
    Ok(text) => {
      store.known.lock().unwrap().insert(name, hash(&text));
      Ok(Some(text))
    }
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// Writes a file. `guard`: only if it's still what the app last read or wrote
/// (else `Err("changed")`, and nothing is written).
#[tauri::command]
pub fn store_write(store: State<'_, Store>, name: String, text: String, guard: Option<bool>) -> Result<(), String> {
  check_name(&name)?;
  let path = store.dir.join(&name);
  let tmp = store.dir.join(format!(".{name}.tmp"));
  let mut known = store.known.lock().unwrap();
  if guard.unwrap_or(false) {
    if let Ok(now) = fs::read_to_string(&path) {
      if known.get(&name) != Some(&hash(&now)) {
        return Err("changed".into());
      }
    }
  }
  // remembered first: the watcher may see the new file before this returns
  known.insert(name, hash(&text));
  drop(known);
  let write = || -> std::io::Result<()> {
    let mut f = fs::File::create(&tmp)?;
    f.write_all(text.as_bytes())?;
    f.sync_all()?;
    drop(f);
    // replaces the old file in one step (MoveFileEx with REPLACE_EXISTING on Windows)
    fs::rename(&tmp, &path)
  };
  write().map_err(|e| {
    let _ = fs::remove_file(&tmp);
    e.to_string()
  })
}

/// The plan files there, newest first.
#[tauri::command]
pub fn store_list(store: State<'_, Store>) -> Result<Vec<String>, String> {
  let mut files: Vec<(std::time::SystemTime, String)> = fs::read_dir(&store.dir)
    .map_err(|e| e.to_string())?
    .filter_map(|e| e.ok())
    .filter_map(|e| {
      let name = e.file_name().to_str()?.to_owned();
      if check_name(&name).is_err() {
        return None;
      }
      Some((e.metadata().ok()?.modified().ok()?, name))
    })
    .collect();
  files.sort_by(|a, b| b.0.cmp(&a.0));
  Ok(files.into_iter().map(|(_, n)| n).collect())
}
