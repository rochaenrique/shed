//! shed's desktop shell: one window around the static web app (`out/`),
//! with plans kept as files in the app's data folder instead of IndexedDB.
//!
//! - The page reads and writes those files through the `store_*` commands
//!   (names only, never paths), and hears `store-changed` when a file changes
//!   from outside the app (the local MCP server, a sync tool, an editor).
//! - A tray icon shows today's next block (the page sends it with
//!   `set_tray_status`); closing the window hides it there, so notifications
//!   keep coming; Quit is in the tray menu and the page's File menu.
//! - Ctrl+Alt+Space anywhere opens a small capture window (`/capture`), which
//!   sends its line to the main window, where the plan is.
//! - Ctrl+Alt+T or a left click on the tray toggles Peek today (`/peek`), a
//!   read-only glance at the day; the main window sends it the data, and a
//!   click in it opens the main window at that block (`peek-open`).
//! - A small window (`/now`) stays over the others with what is on now; the main window says
//!   when it shows (`show_small_window`), and it never takes the keyboard.
//! - The main window has no system title bar or menus: the page draws its own (menu-bar.tsx), whose
//!   window commands come back here (`quit_app`) or go through the window API.
//! - A `.shed` file opened with the app (at launch or while it runs) goes to
//!   the page as `open-file`, which imports it as the Import button does.
//! - The planner can solve with a native HiGHS (`solve_lp`, src/solver.rs) instead of
//!   the WASM one; the page chooses, and falls back to WASM if it isn't built in.

mod solver;
mod store;

use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const TRAY: &str = "main-tray";
const CAPTURE: &str = "capture";
pub const CAPTURE_KEYS: &str = "Ctrl+Alt+Space";
const PEEK: &str = "peek";
pub const PEEK_KEYS: &str = "Ctrl+Alt+T";
const PEEK_W: f64 = 380.0;
const PEEK_H: f64 = 520.0;
const NOW: &str = "now";
const NOW_W: f64 = 312.0;
const NOW_H: f64 = 84.0;
/// How small and how large it can be dragged (the page has the same: src/logic/small-window.ts).
const NOW_LEAST: (f64, f64) = (160.0, 48.0);
const NOW_MOST: (f64, f64) = (640.0, 400.0);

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

/// The small window with what is on now: over the others, never with the keyboard.
fn now_window(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
  if let Some(w) = app.get_webview_window(NOW) {
    return Ok(w);
  }
  WebviewWindowBuilder::new(app, NOW, WebviewUrl::App("now".into()))
    .title("On now — shed")
    .inner_size(NOW_W, NOW_H)
    .min_inner_size(NOW_LEAST.0, NOW_LEAST.1)
    .max_inner_size(NOW_MOST.0, NOW_MOST.1)
    .resizable(true)
    .maximizable(false)
    .minimizable(false)
    .decorations(false)
    // the page paints its own rounded card, see-through as set; the system's shadow would draw a square edge around it
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .focusable(false)
    .visible(false)
    .build()
}

/// A size within what it can be.
fn now_size(size: Option<(f64, f64)>) -> (f64, f64) {
  let (w, h) = size.unwrap_or((NOW_W, NOW_H));
  (w.clamp(NOW_LEAST.0, NOW_MOST.0), h.clamp(NOW_LEAST.1, NOW_MOST.1))
}

/// Where it was dragged to (`at`, physical pixels) if a screen is still there, else bottom right of the work area.
fn place_now(app: &AppHandle, w: &tauri::WebviewWindow, at: Option<(i32, i32)>, size: (f64, f64)) {
  if let Some((x, y)) = at {
    let there = |m: &tauri::Monitor| {
      let (p, s) = (m.position(), m.size());
      // enough of it on that screen to take hold of
      x + 40 >= p.x && y >= p.y && x + 40 < p.x + s.width as i32 && y + 20 < p.y + s.height as i32
    };
    if app.available_monitors().map(|l| l.iter().any(there)).unwrap_or(false) {
      let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
      return;
    }
  }
  if let Some(m) = app.primary_monitor().ok().flatten() {
    let area = m.work_area();
    let scale = m.scale_factor();
    let x = area.position.x + area.size.width as i32 - ((size.0 + 12.0) * scale) as i32;
    let y = area.position.y + area.size.height as i32 - ((size.1 + 12.0) * scale) as i32;
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
  }
}

/// In or out of sight without a word to the window you work in: the toolkit's own `show` puts a window in front.
#[cfg(windows)]
fn set_shown(w: &tauri::WebviewWindow, shown: bool) {
  #[link(name = "user32")]
  unsafe extern "system" {
    fn ShowWindow(window: *mut std::ffi::c_void, how: i32) -> i32;
  }
  const HIDE: i32 = 0;
  const SHOW_BEHIND_THE_KEYS: i32 = 4; // SW_SHOWNOACTIVATE
  if let Ok(h) = w.hwnd() {
    // SAFETY: the handle is this window's own, and it is only ever hidden, never closed
    unsafe { ShowWindow(h.0 as _, if shown { SHOW_BEHIND_THE_KEYS } else { HIDE }) };
  }
}
#[cfg(not(windows))]
fn set_shown(w: &tauri::WebviewWindow, shown: bool) {
  let _ = if shown { w.show() } else { w.hide() };
}

/// Shows or hides the small window, as the main window says. It is made the first time it is needed
/// (async: a window made in a plain command would block the thread that has to make it).
#[tauri::command]
async fn show_small_window(app: AppHandle, show: bool, at: Option<(i32, i32)>, size: Option<(f64, f64)>) {
  if !show {
    if let Some(w) = app.get_webview_window(NOW) {
      set_shown(&w, false);
    }
    return;
  }
  match now_window(&app) {
    Ok(w) => {
      if !w.is_visible().unwrap_or(false) {
        let size = now_size(size);
        let _ = w.set_size(tauri::LogicalSize::new(size.0, size.1));
        place_now(&app, &w, at, size);
        set_shown(&w, true);
      }
    }
    Err(e) => log::warn!("small window: {e}"),
  }
}

/// Its usual size again, from Desktop settings or the palette.
#[tauri::command]
fn resize_small_window(app: AppHandle, size: (f64, f64)) {
  if let Some(w) = app.get_webview_window(NOW) {
    let (width, height) = now_size(Some(size));
    let _ = w.set_size(tauri::LogicalSize::new(width, height));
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

/// Quit from the page (File → Quit, its key, or the tray's once the plan is saved): the window's × only hides it, as the tray keeps shed running.
#[tauri::command]
fn quit_app(app: AppHandle) {
  app.exit(0);
}

/// Quit from the tray: the page saves what was just changed, then calls `quit_app`. One that doesn't answer is not waited for.
fn save_and_quit(app: &AppHandle) {
  let _ = app.emit_to("main", "menu", "quit");
  let app = app.clone();
  std::thread::spawn(move || {
    std::thread::sleep(std::time::Duration::from_secs(4));
    app.exit(0);
  });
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
    // remembers the main window's size and place (the others place themselves)
    .plugin(tauri_plugin_window_state::Builder::default().with_denylist(&[CAPTURE, PEEK, NOW]).build())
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
          "quit" => save_and_quit(app),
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
    .invoke_handler(tauri::generate_handler![store::store_dir, store::store_read, store::store_read_bytes, store::store_write, store::store_write_bytes, store::store_list, set_tray_status, take_opened_file, set_peek_position, show_small_window, resize_small_window, show_main, set_hotkeys, quit_app, solver::solve_lp, solver::solve_lp_cancel, solver::solver_info])
    .run(tauri::generate_context!())
    .expect("error while running shed");
}
