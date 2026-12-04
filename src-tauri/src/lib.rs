//! shed's desktop shell: one window around the static web app (`out/`),
//! with plans kept as files in the app's data folder instead of IndexedDB.
//!
//! - The page reads and writes those files through the `store_*` commands
//!   (names only, never paths), and hears `store-changed` when a file changes
//!   from outside the app (the local MCP server, a sync tool, an editor).
//! - A tray icon shows today's next block (the page sends it with
//!   `set_tray_status`); closing the window hides it there, so notifications
//!   keep coming; Quit is in the tray menu.
//! - Ctrl+Alt+Space anywhere brings the window up on Add a task
//!   (`quick-capture` event).

mod store;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const TRAY: &str = "main-tray";
pub const CAPTURE_KEYS: &str = "Ctrl+Alt+Space";

fn show(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}

fn quick_capture(app: &AppHandle) {
  show(app);
  let _ = app.emit("quick-capture", ());
}

/// The tray's tooltip: today's next block, as the page sees it.
#[tauri::command]
fn set_tray_status(app: AppHandle, text: String) {
  if let Some(tray) = app.tray_by_id(TRAY) {
    let tip: String = text.chars().take(120).collect();
    let _ = tray.set_tooltip(Some(if tip.is_empty() { "shed".to_string() } else { format!("shed · {tip}") }));
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let capture = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
  tauri::Builder::default()
    // a second launch focuses the open window instead of opening another
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show(app)))
    // remembers the window's size and place
    .plugin(tauri_plugin_window_state::Builder::default().build())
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
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      let dir = app.path().app_data_dir()?.join("plans");
      let store = store::Store::open(app.handle().clone(), dir)?;
      app.manage(store);

      // another app may own the keys: shed still runs, without the hotkey
      if let Err(e) = app.global_shortcut().register(capture) {
        log::warn!("{CAPTURE_KEYS} not available: {e}");
      }

      let open = MenuItem::with_id(app, "open", "Open shed", true, None::<&str>)?;
      let add = MenuItem::with_id(app, "add", format!("Add a task…  ({CAPTURE_KEYS})"), true, None::<&str>)?;
      let login = CheckMenuItem::with_id(app, "login", "Start at login", true, app.autolaunch().is_enabled().unwrap_or(false), None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit shed", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&open, &add, &PredefinedMenuItem::separator(app)?, &login, &PredefinedMenuItem::separator(app)?, &quit])?;
      let login_item = login.clone();
      TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().cloned().expect("the app has an icon"))
        .tooltip("shed")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, ev| match ev.id().as_ref() {
          "open" => show(app),
          "add" => quick_capture(app),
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
      if std::env::args().any(|a| a == "--minimized") {
        if let Some(w) = app.get_webview_window("main") {
          let _ = w.hide();
        }
      }
      Ok(())
    })
    // closing the window keeps shed in the tray (Quit is in its menu)
    .on_window_event(|window, event| {
      if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
      }
    })
    .invoke_handler(tauri::generate_handler![store::store_dir, store::store_read, store::store_write, store::store_list, set_tray_status])
    .run(tauri::generate_context!())
    .expect("error while running shed");
}
