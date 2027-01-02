// Keep feed selection native. The webview receives a Tauri Update resource,
// never the ability to choose an endpoint, key, architecture or installer.
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{Manager, Webview};
use tauri_plugin_updater::UpdaterExt;

const PREVIEW: &str =
    "https://raw.githubusercontent.com/takaokensei/replay/main/updates/preview.json";
const RELEASES: &str = "https://github.com/takaokensei/replay/releases/download/";

fn target() -> Result<&'static str, &'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => {
            let exe = std::env::current_exe().map_err(|_| "installation")?;
            let custom = exe.with_file_name("REPLAY-Uninstall.exe").is_file();
            let nsis = exe.with_file_name("uninstall.exe").is_file();
            match (custom, nsis) {
                (true, false) => Ok("windows-x86_64-custom"),
                (false, true) => Ok("windows-x86_64"),
                _ => Err("installation"),
            }
        }
        ("macos", "aarch64") => Ok("darwin-aarch64"),
        ("macos", "x86_64") => Ok("darwin-x86_64"),
        ("linux", "x86_64") if std::env::var_os("APPIMAGE").is_some() => Ok("linux-x86_64"),
        _ => Err("installation"),
    }
}

#[tauri::command]
pub async fn check_desktop_update(
    webview: Webview,
    preview: bool,
) -> Result<Option<Value>, String> {
    let target = target()?;
    let config = &webview.app_handle().config().plugins.0["updater"];
    if config["pubkey"].as_str().unwrap_or_default().is_empty() {
        return Err("pubkey".into());
    }
    let mut builder = webview
        .updater_builder()
        .target(target)
        .timeout(Duration::from_secs(20));
    if preview {
        builder = builder
            .endpoints(vec![PREVIEW.parse().map_err(|_| "manifest")?])
            .map_err(|_| "manifest")?;
    }
    let Some(update) = builder
        .build()
        .map_err(|_| "manifest")?
        .check()
        .await
        .map_err(|err| err.to_string())?
    else {
        return Ok(None);
    };
    let version = &update.version;
    let channel = if preview { "preview" } else { "stable" };
    let prefix = format!("{RELEASES}v{version}/");
    let url = update.download_url.as_str();
    let name = url.strip_prefix(&prefix).ok_or("manifest")?;
    if update.raw_json["channel"] != channel
        || preview != version.contains('-')
        || (preview && !version.contains("-preview."))
        || name.contains(['/', '?', '#', '%'])
        || !name.ends_with(match target {
            "windows-x86_64-custom" => "-installer.exe",
            "windows-x86_64" => "-setup.exe",
            "linux-x86_64" => ".AppImage",
            _ => ".app.tar.gz",
        })
    {
        return Err("manifest".into());
    }
    let mut metadata = json!({"version":version,"currentVersion":update.current_version,
        "body":update.body,"date":update.raw_json["pub_date"],"rawJson":update.raw_json});
    metadata["rid"] = json!(webview.resources_table().add(update));
    Ok(Some(metadata))
}
