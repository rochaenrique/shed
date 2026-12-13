//! shed's desktop shell: one window around the static web app (`out/`),
//! with plans kept as files in the app's data folder instead of IndexedDB.
//!
//! - The page reads and writes those files through the `store_*` commands
//!   (names only, never paths), and hears `store-changed` when a file changes
//!   from outside the app (the local MCP server, a sync tool, an editor).
//! - A tray icon shows today's next block (the page sends it with
//!   `set_tray_status`); closing the window hides it there, so notifications
//!   keep coming; Quit is in the tray menu and the File menu.
//! - Ctrl+Alt+Space anywhere opens a small capture window (`/capture`), which
//!   sends its line to the main window, where the plan is.
//! - Ctrl+Alt+T or a left click on the tray toggles Peek today (`/peek`), a
//!   read-only glance at the day; the main window sends it the data, and a
//!   click in it opens the main window at that block (`peek-open`).
//! - Native menus send their item's id to the page (`menu` event).
//! - A `.shed` file opened with the app (at launch or while it runs) goes to
//!   the page as `open-file`, which imports it as the Import button does.
//! - The planner can solve with a native HiGHS (`solve_lp`, src/solver.rs) instead of
//!   the WASM one; the page chooses, and falls back to WASM if it isn't built in.

mod solver;
mod store;

use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const TRAY: &str = "main-tray";
const CAPTURE: &str = "capture";
pub const CAPTURE_KEYS: &str = "Ctrl+Alt+Space";
const PEEK: &str = "peek";
pub const PEEK_KEYS: &str = "Ctrl+Alt+T";
const PEEK_W: f64 = 380.0;
const PEEK_H: f64 = 520.0;

/// Where Peek opens ("tray" or "center"), as the page's settings say.
struct PeekAt(Mutex<String>);

/// A plan file the app was opened with, until the page asks for it.
#[derive(Default)]
struct Opened(Mutex<Option<String>>);

fn show(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}

fn capture_window(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
  if let Some(w) = app.get_webview_window(CAPTURE) {
    return Ok(w);
  }
  WebviewWindowBuilder::new(app, CAPTURE, WebviewUrl::App("capture".into()))
    .title("Add a task — shed")
    .inner_size(620.0, 112.0)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .center()
    .visible(false)
    .build()
}

/// The capture window, in front and ready to type.
fn quick_capture(app: &AppHandle) {
  match capture_window(app) {
    Ok(w) => {
      let _ = w.center();
      let _ = w.show();
      let _ = w.set_focus();
    }
    Err(e) => log::warn!("capture window: {e}"),
  }
}

fn peek_window(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
  if let Some(w) = app.get_webview_window(PEEK) {
    return Ok(w);
  }
  WebviewWindowBuilder::new(app, PEEK, WebviewUrl::App("peek".into()))
    .title("Today — shed")
    .inner_size(PEEK_W, PEEK_H)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .build()
}

/// Bottom right of the work area (above the taskbar, by the tray), or centered.
fn place_peek(app: &AppHandle, w: &tauri::WebviewWindow) {
  let at = app.state::<PeekAt>().0.lock().unwrap().clone();
  if at == "center" {
    let _ = w.center();
    return;
  }
  let monitor = w.current_monitor().ok().flatten().or_else(|| app.primary_monitor().ok().flatten());
  if let Some(m) = monitor {
    let area = m.work_area();
    let scale = m.scale_factor();
    let (ww, wh) = ((PEEK_W * scale) as i32, (PEEK_H * scale) as i32);
    let margin = (12.0 * scale) as i32;
    let x = area.position.x + area.size.width as i32 - ww - margin;
    let y = area.position.y + area.size.height as i32 - wh - margin;
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
  }
}

/// Peek today: shown if hidden, hidden if shown.
fn toggle_peek(app: &AppHandle) {
  match peek_window(app) {
    Ok(w) => {
      if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
        return;
      }
      place_peek(app, &w);
      let _ = w.show();
      let _ = w.set_focus();
      let _ = app.emit_to(PEEK, "peek-shown", ());
    }
    Err(e) => log::warn!("peek window: {e}"),
  }
}

/// The page's setting for where Peek opens.
#[tauri::command]
fn set_peek_position(at: String, state: tauri::State<'_, PeekAt>) {
  *state.0.lock().unwrap() = if at == "center" { "center".into() } else { "tray".into() };
}

/// The keys for Quick add and Peek from any app: the defaults, then the page's (Keyboard shortcuts).
struct HotKeys(Mutex<(Shortcut, Shortcut)>);

/// New keys for Quick add and Peek ("CommandOrControl+Alt+Space"). Each that can't be read or is
/// taken by another app keeps its old keys; the answer says which, for the page to show.
#[tauri::command]
fn set_hotkeys(app: AppHandle, capture: String, peek: String, keys: tauri::State<'_, HotKeys>) -> Vec<String> {
  let mut problems = Vec::new();
  let mut now = keys.0.lock().unwrap();
  let wanted = [(&capture, now.0, "quick add"), (&peek, now.1, "peek")];
  let mut next = [now.0, now.1];
  for (i, (text, old, what)) in wanted.into_iter().enumerate() {
    let Ok(new) = text.parse::<Shortcut>() else {
      problems.push(format!("{what}: can't use {text}"));
      continue;
    };
    if new == old {
      continue;
    }
    let _ = app.global_shortcut().unregister(old);
    if let Err(e) = app.global_shortcut().register(new) {
      problems.push(format!("{what}: {text} is taken ({e})"));
      let _ = app.global_shortcut().register(old);
      continue;
    }
    next[i] = new;
  }
  *now = (next[0], next[1]);
  problems
}

/// Peek's click: the main window in front (it then shows the block).
#[tauri::command]
fn show_main(app: AppHandle) {
  show(&app);
}

/// The plan file among a launch's arguments (`shed.exe "C:\…\My plan v3.shed"`).
fn opened_file(args: &[String]) -> Option<String> {
  let path = args.iter().skip(1).find(|a| {
    let l = a.to_lowercase();
    l.ends_with(".shed") || l.ends_with(".shed.json")
  })?;
  std::fs::read_to_string(path).map_err(|e| log::warn!("can't read {path}: {e}")).ok()
}

/// The page asks once it's ready: the file the app was started with, if any.
#[tauri::command]
fn take_opened_file(opened: tauri::State<'_, Opened>) -> Option<String> {
  opened.0.lock().unwrap().take()
}

/// The tray's tooltip: today's next block, as the page sees it.
#[tauri::command]
fn set_tray_status(app: AppHandle, text: String) {
  if let Some(tray) = app.tray_by_id(TRAY) {
    let tip: String = text.chars().take(120).collect();
    let _ = tray.set_tooltip(Some(if tip.is_empty() { "shed".to_string() } else { format!("shed · {tip}") }));
  }
}

/// The main window's menus. Items without a predefined action send their id to the page.
/// Shortcuts are shown, not registered: the page already handles its keys, and a menu
/// accelerator would take Ctrl+Z from text fields.
fn app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
  let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
  let sep = || PredefinedMenuItem::separator(app);
  let file = Submenu::with_items(
    app,
    "File",
    true,
    &[
      &item("add", &format!("Add a task…\t{CAPTURE_KEYS}"))?,
      &sep()?,
      &item("import", "Import plan…")?,
      &item("export", "Export plan…")?,
      &sep()?,
      &item("settings", "Settings…")?,
      &sep()?,
      &item("close", "Close window")?,
      &item("quit", "Quit shed")?,
    ],
  )?;
  let edit = Submenu::with_items(
    app,
    "Edit",
    true,
    &[
      &item("undo", "Undo\tCtrl+Z")?,
      &item("redo", "Redo\tCtrl+Y")?,
      &sep()?,
      &PredefinedMenuItem::cut(app, None)?,
      &PredefinedMenuItem::copy(app, None)?,
      &PredefinedMenuItem::paste(app, None)?,
      &PredefinedMenuItem::select_all(app, None)?,
    ],
  )?;
  let view = Submenu::with_items(
    app,
    "View",
    true,
    &[&item("view-today", "Layout 1\tAlt+1")?, &item("view-plan", "Layout 2\tAlt+2")?, &item("view-schedule", "Layout 3\tAlt+3")?, &item("view-review", "Layout 4\tAlt+4")?, &sep()?, &item("search", "Search tasks…\tCtrl+K")?],
  )?;
  let help = Submenu::with_items(app, "Help", true, &[&item("tutorial", "Guided tour")?, &item("keys", "Keyboard shortcuts…")?, &PredefinedMenuItem::about(app, Some("About shed"), None)?])?;
  Menu::with_items(app, &[&file, &edit, &view, &help])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let capture = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
  let peek = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyT);
  tauri::Builder::default()
    // a second launch focuses the open window (and hands over the file it was given)
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      show(app);
      if let Some(text) = opened_file(&args) {
        let _ = app.emit_to("main", "open-file", text);
      }
    }))
    // remembers the main window's size and place (the capture and peek windows place themselves)
    .plugin(tauri_plugin_window_state::Builder::default().with_denylist(&[CAPTURE, PEEK]).build())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, sc, ev| {
          if ev.state() != ShortcutState::Pressed {
            return;
          }
          let (capture, peek) = *app.state::<HotKeys>().0.lock().unwrap();
          if sc == &capture {
            quick_capture(app);
          } else if sc == &peek {
            toggle_peek(app);
          }
        })
        .build(),
    )
    .manage(Opened::default())
    .manage(solver::Jobs::default())
    .manage(PeekAt(Mutex::new("tray".into())))
    .manage(HotKeys(Mutex::new((capture, peek))))
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      let dir = app.path().app_data_dir()?.join("plans");
      let store = store::Store::open(app.handle().clone(), dir)?;
      app.manage(store);

      // started by opening a plan file: the page takes it when it's ready
      let args: Vec<String> = std::env::args().collect();
      *app.state::<Opened>().0.lock().unwrap() = opened_file(&args);

      // another app may own the keys: shed still runs, without the hotkey
      if let Err(e) = app.global_shortcut().register(capture) {
        log::warn!("{CAPTURE_KEYS} not available: {e}");
      }
      if let Err(e) = app.global_shortcut().register(peek) {
        log::warn!("{PEEK_KEYS} not available: {e}");
      }
      // ready before they're first needed, so they open at once
      let _ = capture_window(app.handle());
      let _ = peek_window(app.handle());

      if let Some(main) = app.get_webview_window("main") {
        main.set_menu(app_menu(app.handle())?)?;
        main.on_menu_event(|w, ev| {
          let app = w.app_handle();
          match ev.id().as_ref() {
            "quit" => app.exit(0),
            "close" => {
              let _ = w.hide();
            }
            "add" => quick_capture(app),
            id => {
              let _ = app.emit_to("main", "menu", id.to_string());
            }
          }
        });
      }

      let open = MenuItem::with_id(app, "open", "Open shed", true, None::<&str>)?;
      let add = MenuItem::with_id(app, "add", format!("Add a task…  ({CAPTURE_KEYS})"), true, None::<&str>)?;
      let peek_item = MenuItem::with_id(app, "peek", format!("Peek today  ({PEEK_KEYS})"), true, None::<&str>)?;
      let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
      let login = CheckMenuItem::with_id(app, "login", "Start at login", true, app.autolaunch().is_enabled().unwrap_or(false), None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit shed", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&open, &peek_item, &add, &PredefinedMenuItem::separator(app)?, &settings, &login, &PredefinedMenuItem::separator(app)?, &quit])?;
      let login_item = login.clone();
      TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().cloned().expect("the app has an icon"))
        .tooltip("shed")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, ev| match ev.id().as_ref() {
          "open" => show(app),
          "add" => quick_capture(app),
          "peek" => toggle_peek(app),
          "settings" => {
            show(app);
            let _ = app.emit_to("main", "menu", "settings");
          }
          "login" => {
            let al = app.autolaunch();
            let on = al.is_enabled().unwrap_or(false);
            let _ = if on { al.disable() } else { al.enable() };
            let _ = login_item.set_checked(al.is_enabled().unwrap_or(!on));
          }
          "quit" => app.exit(0),
          _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
          // a left click peeks at today (Open shed is in the menu)
          if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
            toggle_peek(tray.app_handle());
          }
        })
        .build(app)?;

      // started at login: stay in the tray until opened
      if args.iter().any(|a| a == "--minimized") {
        if let Some(w) = app.get_webview_window("main") {
          let _ = w.hide();
        }
      }
      Ok(())
    })
    // closing a window keeps shed in the tray (Quit is in its menu)
    .on_window_event(|window, event| {
      if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
      }
    })
    .invoke_handler(tauri::generate_handler![store::store_dir, store::store_read, store::store_read_bytes, store::store_write, store::store_write_bytes, store::store_list, set_tray_status, take_opened_file, set_peek_position, show_main, set_hotkeys, solver::solve_lp, solver::solve_lp_cancel, solver::solver_info])
    .run(tauri::generate_context!())
    .expect("error while running shed");
}
