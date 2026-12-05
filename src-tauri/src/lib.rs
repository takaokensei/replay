#[cfg(any(target_os = "linux", target_os = "windows"))]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .setup(|_app| {
            // Remove the native OS titlebar on Linux & Windows so REPLAY renders
            // a dedicated macOS-style custom window titlebar with functional
            // traffic-light controls. macOS retains native OS overlay traffic lights.
            #[cfg(any(target_os = "linux", target_os = "windows"))]
            if let Some(window) = _app.get_webview_window("main") {
                let _ = window.set_decorations(false);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running REPLAY Tauri application");
}
