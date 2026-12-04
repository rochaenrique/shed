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
//! - Native menus send their item's id to the page (`menu` event).
//! - A `.shed` file opened with the app (at launch or while it runs) goes to
//!   the page as `open-file`, which imports it as the Import button does.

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
    &[&item("view-today", "Today")?, &item("view-plan", "Plan")?, &item("view-schedule", "Schedule")?, &item("view-review", "Review")?, &sep()?, &item("search", "Search tasks…\tCtrl+K")?],
  )?;
  let help = Submenu::with_items(app, "Help", true, &[&item("tutorial", "Guided tour")?, &PredefinedMenuItem::about(app, Some("About shed"), None)?])?;
  Menu::with_items(app, &[&file, &edit, &view, &help])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let capture = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
  tauri::Builder::default()
    // a second launch focuses the open window (and hands over the file it was given)
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      show(app);
      if let Some(text) = opened_file(&args) {
        let _ = app.emit_to("main", "open-file", text);
      }
    }))
    // remembers the main window's size and place (the capture window is always centered)
    .plugin(tauri_plugin_window_state::Builder::default().with_denylist(&[CAPTURE]).build())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, sc, ev| {
          if sc == &capture && ev.state() == ShortcutState::Pressed {
            quick_capture(app);
          }
        })
        .build(),
    )
    .manage(Opened::default())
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
      // ready before it's first needed, so it opens at once
      let _ = capture_window(app.handle());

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
      let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
      let login = CheckMenuItem::with_id(app, "login", "Start at login", true, app.autolaunch().is_enabled().unwrap_or(false), None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit shed", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&open, &add, &PredefinedMenuItem::separator(app)?, &settings, &login, &PredefinedMenuItem::separator(app)?, &quit])?;
      let login_item = login.clone();
      TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().cloned().expect("the app has an icon"))
        .tooltip("shed")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, ev| match ev.id().as_ref() {
          "open" => show(app),
          "add" => quick_capture(app),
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
          if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
            show(tray.app_handle());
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
    .invoke_handler(tauri::generate_handler![store::store_dir, store::store_read, store::store_write, store::store_list, set_tray_status, take_opened_file])
    .run(tauri::generate_context!())
    .expect("error while running shed");
}
