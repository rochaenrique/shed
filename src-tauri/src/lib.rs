//! shed's desktop shell: one window around the static web app (`out/`),
//! with plans kept as files in the app's data folder instead of IndexedDB.
//!
//! The page reads and writes those files through the `store_*` commands
//! (names only, never paths), and hears `store-changed` when a file changes
//! from outside the app (the local MCP server, a sync tool, an editor).

mod store;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // a second launch focuses the open window instead of opening another
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
      }
    }))
    // remembers the window's size and place
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      let dir = app.path().app_data_dir()?.join("plans");
      let store = store::Store::open(app.handle().clone(), dir)?;
      app.manage(store);
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![store::store_dir, store::store_read, store::store_write, store::store_list])
    .run(tauri::generate_context!())
    .expect("error while running shed");
}
