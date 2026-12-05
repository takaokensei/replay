#[cfg(any(target_os = "linux", target_os = "windows"))]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|_app| {
            // Remove the native OS titlebar on Linux & Windows so REPLAY renders
            // integrated macOS-style traffic-light controls inside the floating Tahoe chrome.
            // macOS keeps its authentic native overlay traffic lights via tauri.conf.json.
            #[cfg(any(target_os = "linux", target_os = "windows"))]
            if let Some(window) = _app.get_webview_window("main") {
                let _ = window.set_decorations(false);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running REPLAY Tauri application");
}
