use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{Emitter, State};

#[cfg(target_os = "windows")]
use tauri::Manager;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const APP_ID: &str = "com.replay.library";
const APP_EXE_NAME: &str = "REPLAY.exe";
const UNINSTALLER_EXE_NAME: &str = "REPLAY-Uninstall.exe";

const EMBEDDED_PAYLOAD_GZ: &[u8] = include_bytes!("../payload/replay.exe.gz");
const EMBEDDED_MANIFEST_JSON: &str = include_str!("../payload/manifest.json");

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PayloadManifest {
    version: String,
    uncompressed_bytes: u64,
    sha256: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallerContext {
    version: String,
    arch: String,
    mode: String,
    silent: bool,
    passive: bool,
    auto_relaunch: bool,
    default_install_dir: String,
    installed_version: Option<String>,
    payload_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    phase: String,
    percent: u8,
    detail: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallOptions {
    install_dir: String,
    create_desktop_shortcut: bool,
    launch_on_finish: bool,
    is_update: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UninstallOptions {
    install_dir: String,
    remove_user_data: bool,
}

#[derive(Debug, Clone)]
struct CliConfig {
    mode: String,
    silent: bool,
    passive: bool,
    auto_relaunch: bool,
    custom_dir: Option<String>,
}

fn parse_manifest() -> PayloadManifest {
    serde_json::from_str(EMBEDDED_MANIFEST_JSON).unwrap_or_else(|_| PayloadManifest {
        version: env!("CARGO_PKG_VERSION").to_string(),
        uncompressed_bytes: 0,
        sha256: String::new(),
    })
}

fn parse_cli_args() -> CliConfig {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut mode = "install".to_string();
    let mut silent = false;
    let mut passive = false;
    let mut auto_relaunch = false;
    let mut custom_dir: Option<String> = None;

    let mut i = 0;
    while i < args.len() {
        let raw = args[i].trim();
        let upper = raw.to_ascii_uppercase();
        if upper == "/ARGS" {
            break; // Remaining arguments belong to REPLAY, never the installer.
        }
        if upper == "/S" || upper == "--SILENT" || upper == "-S" {
            silent = true;
        } else if upper == "/P" || upper == "--PASSIVE" || upper == "-P" {
            passive = true;
        } else if upper == "/UPDATE" || upper == "--UPDATE" {
            mode = "update".to_string();
        } else if upper == "/R" || upper == "--RELAUNCH" {
            auto_relaunch = true;
        } else if upper == "--UNINSTALL" || upper == "/UNINSTALL" || upper == "/U" {
            mode = "uninstall".to_string();
        } else if upper.starts_with("/D=") {
            let val = raw[3..].trim().trim_matches('"').to_string();
            if !val.is_empty() {
                custom_dir = Some(val);
            }
        } else if upper == "--DIR" && i + 1 < args.len() {
            let val = args[i + 1].trim().trim_matches('"').to_string();
            if !val.is_empty() {
                custom_dir = Some(val);
            }
            i += 1;
        } else if upper.starts_with("--DIR=") {
            let val = raw[6..].trim().trim_matches('"').to_string();
            if !val.is_empty() {
                custom_dir = Some(val);
            }
        }
        i += 1;
    }

    CliConfig {
        mode,
        silent,
        passive,
        auto_relaunch,
        custom_dir,
    }
}

fn default_install_dir() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return PathBuf::from(local_app_data)
                .join("Programs")
                .join("REPLAY");
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        return PathBuf::from(home).join("REPLAY");
    }
    PathBuf::from("REPLAY")
}

fn expand_env_dir(raw: &str) -> PathBuf {
    let trimmed = raw.trim().trim_matches('"');
    if let Some(rest) = trimmed
        .strip_prefix("%LOCALAPPDATA%\\")
        .or_else(|| trimmed.strip_prefix("%localappdata%\\"))
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local_app_data).join(rest);
        }
    }
    if let Some(rest) = trimmed
        .strip_prefix("%USERPROFILE%\\")
        .or_else(|| trimmed.strip_prefix("%userprofile%\\"))
    {
        if let Ok(profile) = std::env::var("USERPROFILE") {
            return PathBuf::from(profile).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

#[cfg(target_os = "windows")]
fn read_existing_install_info() -> (Option<String>, Option<String>) {
    use winreg::enums::*;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let subkey = format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{APP_ID}");
    if let Ok(key) = hkcu.open_subkey(&subkey) {
        let dir: Option<String> = key.get_value("InstallLocation").ok();
        let ver: Option<String> = key.get_value("DisplayVersion").ok();
        return (dir, ver);
    }
    (None, None)
}

#[cfg(not(target_os = "windows"))]
fn read_existing_install_info() -> (Option<String>, Option<String>) {
    (None, None)
}

#[cfg(target_os = "windows")]
fn stop_running_replay_processes() {
    for image in [APP_EXE_NAME, "replay.exe"] {
        let mut cmd = Command::new("taskkill");
        cmd.args(["/F", "/IM", image]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
    std::thread::sleep(std::time::Duration::from_millis(320));
}

#[cfg(not(target_os = "windows"))]
fn stop_running_replay_processes() {}

#[cfg(target_os = "windows")]
fn create_windows_shortcut(link_path: &Path, target_exe: &Path, work_dir: &Path) -> Result<(), String> {
    if let Some(parent) = link_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Falha ao preparar pasta de atalho: {e}"))?;
    }

    let script = concat!(
        "$shell = New-Object -ComObject WScript.Shell; ",
        "$sc = $shell.CreateShortcut($env:REPLAY_LINK_PATH); ",
        "$sc.TargetPath = $env:REPLAY_TARGET_PATH; ",
        "$sc.WorkingDirectory = $env:REPLAY_WORK_DIR; ",
        "$sc.IconLocation = ($env:REPLAY_TARGET_PATH + ',0'); ",
        "$sc.Description = 'REPLAY — Biblioteca Pessoal de Jogos e Animes'; ",
        "$sc.Save()"
    );

    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script]);
    cmd.env("REPLAY_LINK_PATH", link_path);
    cmd.env("REPLAY_TARGET_PATH", target_exe);
    cmd.env("REPLAY_WORK_DIR", work_dir);
    cmd.creation_flags(CREATE_NO_WINDOW);

    let status = cmd
        .status()
        .map_err(|e| format!("Falha ao executar PowerShell para criar atalho: {e}"))?;

    if !status.success() {
        return Err("Não foi possível criar o atalho no Windows.".to_string());
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn get_windows_desktop_dir() -> Option<PathBuf> {
    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        "[Environment]::GetFolderPath('Desktop')",
    ]);
    cmd.creation_flags(CREATE_NO_WINDOW);
    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if path.is_empty() {
        None
    } else {
        Some(PathBuf::from(path))
    }
}

#[cfg(target_os = "windows")]
fn create_all_shortcuts(install_dir: &Path, create_desktop: bool) -> Result<(), String> {
    let exe_path = install_dir.join(APP_EXE_NAME);
    if let Ok(app_data) = std::env::var("APPDATA") {
        let start_menu_link = PathBuf::from(app_data)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("REPLAY.lnk");
        create_windows_shortcut(&start_menu_link, &exe_path, install_dir)?;
    }

    if create_desktop {
        if let Some(desktop) = get_windows_desktop_dir() {
            let desktop_link = desktop.join("REPLAY.lnk");
            create_windows_shortcut(&desktop_link, &exe_path, install_dir)?;
        }
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn create_all_shortcuts(_install_dir: &Path, _create_desktop: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
fn remove_all_shortcuts() {
    if let Ok(app_data) = std::env::var("APPDATA") {
        let start_menu_link = PathBuf::from(app_data)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("REPLAY.lnk");
        let _ = fs::remove_file(start_menu_link);
    }
    if let Some(desktop) = get_windows_desktop_dir() {
        let _ = fs::remove_file(desktop.join("REPLAY.lnk"));
    }
}

#[cfg(not(target_os = "windows"))]
fn remove_all_shortcuts() {}

#[cfg(target_os = "windows")]
fn write_uninstall_registry(install_dir: &Path, version: &str, size_kb: u32) -> Result<(), String> {
    use winreg::enums::*;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let subkey = format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{APP_ID}");
    let (key, _) = hkcu
        .create_subkey(&subkey)
        .map_err(|e| format!("Falha ao registrar aplicativo no Windows: {e}"))?;

    let exe_path = install_dir.join(APP_EXE_NAME);
    let uninstaller_path = install_dir.join(UNINSTALLER_EXE_NAME);
    let install_location = install_dir.display().to_string();
    let display_icon = format!("{},0", exe_path.display());
    let uninstall_cmd = format!(
        "\"{}\" --uninstall --dir \"{}\"",
        uninstaller_path.display(),
        install_location
    );
    let quiet_uninstall_cmd = format!("{uninstall_cmd} /S");

    key.set_value("DisplayName", &"REPLAY").ok();
    key.set_value("DisplayVersion", &version).ok();
    key.set_value("Publisher", &"REPLAY").ok();
    key.set_value("DisplayIcon", &display_icon).ok();
    key.set_value("InstallLocation", &install_location).ok();
    key.set_value("UninstallString", &uninstall_cmd).ok();
    key.set_value("QuietUninstallString", &quiet_uninstall_cmd).ok();
    key.set_value("EstimatedSize", &size_kb).ok();
    key.set_value("NoModify", &1u32).ok();
    key.set_value("NoRepair", &1u32).ok();
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn write_uninstall_registry(_install_dir: &Path, _version: &str, _size_kb: u32) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
fn remove_uninstall_registry() {
    use winreg::enums::*;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let subkey = format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{APP_ID}");
    let _ = hkcu.delete_subkey_all(&subkey);
}

#[cfg(not(target_os = "windows"))]
fn remove_uninstall_registry() {}

fn launch_executable(install_dir: &Path) -> Result<(), String> {
    let exe_path = install_dir.join(APP_EXE_NAME);
    if !exe_path.exists() {
        return Err(format!("Executável não encontrado em {}", exe_path.display()));
    }
    let mut cmd = Command::new(&exe_path);
    cmd.current_dir(install_dir);
    cmd.spawn()
        .map_err(|e| format!("Não foi possível abrir o REPLAY: {e}"))?;
    Ok(())
}

fn emit_progress<F>(callback: &F, phase: &str, percent: u8, detail: Option<String>)
where
    F: Fn(ProgressPayload),
{
    callback(ProgressPayload {
        phase: phase.to_string(),
        percent,
        detail,
    });
}

fn perform_install_core<F>(options: &InstallOptions, manifest: &PayloadManifest, on_progress: F) -> Result<PathBuf, String>
where
    F: Fn(ProgressPayload),
{
    let install_dir = expand_env_dir(&options.install_dir);
    if install_dir.as_os_str().is_empty() {
        return Err("Pasta de instalação inválida.".to_string());
    }

    if manifest.version != env!("CARGO_PKG_VERSION") || manifest.sha256.len() != 64 {
        return Err("Pacote inválido. Baixe novamente o instalador do REPLAY.".into());
    }
    if options.is_update {
        // The updater exits after spawning us. Never force-close other sessions.
        emit_progress(&on_progress, "closing_app", 15, None);
        std::thread::sleep(std::time::Duration::from_millis(500));
    } else {
        emit_progress(&on_progress, "preparing", 12, None);
        stop_running_replay_processes();
    }

    fs::create_dir_all(&install_dir)
        .map_err(|e| format!("Não foi possível criar a pasta de instalação: {e}"))?;

    emit_progress(&on_progress, "extracting", 22, None);

    let target_exe = install_dir.join(APP_EXE_NAME);
    let temp_exe = install_dir.join(format!("{APP_EXE_NAME}.tmp"));

    let mut decoder = GzDecoder::new(EMBEDDED_PAYLOAD_GZ);
    let mut out_file = File::create(&temp_exe)
        .map_err(|e| format!("Falha ao gravar arquivo temporário do aplicativo: {e}"))?;

    let mut buffer = [0u8; 64 * 1024];
    let mut written: u64 = 0;
    let total = manifest.uncompressed_bytes.max(1);
    let mut last_percent: u8 = 22;

    loop {
        let n = decoder
            .read(&mut buffer)
            .map_err(|e| format!("Falha ao descompactar pacote do REPLAY: {e}"))?;
        if n == 0 {
            break;
        }
        out_file
            .write_all(&buffer[..n])
            .map_err(|e| format!("Falha ao gravar REPLAY.exe: {e}"))?;
        written += n as u64;

        let pct = 22 + (((written.min(total) * 56) / total) as u8);
        if pct >= last_percent + 3 {
            last_percent = pct;
            emit_progress(&on_progress, "extracting", pct.min(78), None);
        }
    }

    out_file
        .flush()
        .map_err(|e| format!("Falha ao finalizar gravação de REPLAY.exe: {e}"))?;
    drop(out_file);

    // Verify the file on disk before replacing the previous installation.
    let bytes = fs::read(&temp_exe).map_err(|e| format!("Falha ao verificar REPLAY.exe: {e}"))?;
    let hash: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if !bytes.starts_with(b"MZ") || written != manifest.uncompressed_bytes || hash != manifest.sha256 {
        let _ = fs::remove_file(&temp_exe);
        return Err("O arquivo do REPLAY não corresponde ao instalador. Baixe o pacote novamente.".into());
    }
    drop(bytes);
    fs::rename(&temp_exe, &target_exe)
        .map_err(|e| format!("Não foi possível instalar REPLAY.exe (feche o aplicativo se estiver aberto): {e}"))?;

    // Copy current installer binary into install dir as native REPLAY-Uninstall.exe
    if let Ok(current_exe) = std::env::current_exe() {
        let uninstaller_dest = install_dir.join(UNINSTALLER_EXE_NAME);
        if current_exe != uninstaller_dest {
            let _ = fs::copy(&current_exe, &uninstaller_dest);
        }
    }

    emit_progress(&on_progress, "shortcuts", 86, None);
    create_all_shortcuts(&install_dir, options.create_desktop_shortcut)?;

    emit_progress(&on_progress, "registering", 94, None);
    let size_kb = ((written / 1024).max(1024)) as u32;
    write_uninstall_registry(&install_dir, &manifest.version, size_kb)?;

    if options.launch_on_finish {
        launch_executable(&install_dir)?;
    }
    emit_progress(&on_progress, "complete", 100, None);

    Ok(install_dir)
}

fn perform_uninstall_core<F>(options: &UninstallOptions, on_progress: F) -> Result<(), String>
where
    F: Fn(ProgressPayload),
{
    let install_dir = expand_env_dir(&options.install_dir);

    emit_progress(&on_progress, "closing_app", 20, None);
    stop_running_replay_processes();

    emit_progress(&on_progress, "removing_files", 58, None);
    remove_all_shortcuts();

    let exe_path = install_dir.join(APP_EXE_NAME);
    if exe_path.exists() {
        let _ = fs::remove_file(&exe_path);
    }

    if options.remove_user_data {
        for env_var in ["APPDATA", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(env_var) {
                let data_dir = PathBuf::from(base).join(APP_ID);
                if data_dir.exists() {
                    let _ = fs::remove_dir_all(&data_dir);
                }
            }
        }
    }

    emit_progress(&on_progress, "cleaning_data", 88, None);
    remove_uninstall_registry();

    // Schedule clean removal of REPLAY-Uninstall.exe and empty install folder after exit
    #[cfg(target_os = "windows")]
    {
        if let Ok(current_exe) = std::env::current_exe() {
            if current_exe.starts_with(&install_dir) {
                let mut cmd = Command::new("cmd");
                cmd.args([
                    "/C",
                    "ping",
                    "127.0.0.1",
                    "-n",
                    "3",
                    ">",
                    "nul",
                    "&",
                    "rmdir",
                    "/S",
                    "/Q",
                ]);
                cmd.arg(&install_dir);
                cmd.creation_flags(CREATE_NO_WINDOW);
                let _ = cmd.spawn();
            } else {
                let _ = fs::remove_dir_all(&install_dir);
            }
        }
    }

    emit_progress(&on_progress, "complete", 100, None);
    Ok(())
}

#[tauri::command]
fn get_installer_context(state: State<'_, InstallerContext>) -> InstallerContext {
    state.inner().clone()
}

#[tauri::command]
fn pick_install_dir(initial_dir: String) -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let expanded = expand_env_dir(&initial_dir);
        let script = concat!(
            "Add-Type -AssemblyName System.Windows.Forms; ",
            "$dlg = New-Object System.Windows.Forms.FolderBrowserDialog; ",
            "$dlg.Description = 'Escolha a pasta para instalar o REPLAY'; ",
            "$dlg.ShowNewFolderButton = $true; ",
            "if (Test-Path $env:REPLAY_INIT_DIR) { $dlg.SelectedPath = $env:REPLAY_INIT_DIR }; ",
            "if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }"
        );
        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ]);
        cmd.env("REPLAY_INIT_DIR", expanded);
        cmd.creation_flags(CREATE_NO_WINDOW);
        let output = cmd.output().ok()?;
        if !output.status.success() {
            return None;
        }
        let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if chosen.is_empty() {
            None
        } else {
            Some(chosen)
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = initial_dir;
        None
    }
}

#[tauri::command]
async fn run_install(app: tauri::AppHandle, options: InstallOptions) -> Result<String, String> {
    let manifest = parse_manifest();
    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let dir = perform_install_core(&options, &manifest, |progress| {
            let _ = app_handle.emit("installer-progress", progress);
        })?;
        Ok::<String, String>(dir.display().to_string())
    })
    .await
    .map_err(|e| format!("Falha interna durante a instalação: {e}"))?
}

#[tauri::command]
async fn run_uninstall(app: tauri::AppHandle, options: UninstallOptions) -> Result<(), String> {
    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        perform_uninstall_core(&options, |progress| {
            let _ = app_handle.emit("installer-progress", progress);
        })
    })
    .await
    .map_err(|e| format!("Falha interna durante a desinstalação: {e}"))?
}

#[tauri::command]
fn launch_installed_app(install_dir: String) -> Result<(), String> {
    let dir = expand_env_dir(&install_dir);
    launch_executable(&dir)
}

#[cfg(target_os = "windows")]
fn apply_windows11_rounded_corners(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    };

    if let Ok(hwnd) = window.hwnd() {
        let preference = DWMWCP_ROUND;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0 as _,
                DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                &preference as *const _ as *const core::ffi::c_void,
                core::mem::size_of_val(&preference) as u32,
            );
        }
    }
}

pub fn run() {
    let cli = parse_cli_args();
    let manifest = parse_manifest();
    let (existing_dir, existing_version) = read_existing_install_info();

    // A signed auto-update must stay with the registered custom installation.
    if cli.silent && cli.mode == "update" {
        let valid = existing_dir.as_deref().map(Path::new).is_some_and(|dir| {
            dir.is_absolute() && dir.join(APP_EXE_NAME).is_file()
                && dir.join(UNINSTALLER_EXE_NAME).is_file()
        });
        if !valid || cli.custom_dir.is_some() {
            eprintln!("Instalação do REPLAY não identificada.");
            std::process::exit(1);
        }
    }
    let resolved_dir = cli
        .custom_dir
        .clone()
        .or(existing_dir)
        .unwrap_or_else(|| default_install_dir().display().to_string());

    // Headless silent mode (`/S`): perform install/update/uninstall without spawning a window
    if cli.silent {
        if cli.mode == "uninstall" {
            let _ = perform_uninstall_core(
                &UninstallOptions {
                    install_dir: resolved_dir,
                    remove_user_data: false,
                },
                |_| {},
            );
        } else {
            if let Err(err) = perform_install_core(
                &InstallOptions {
                    install_dir: resolved_dir,
                    create_desktop_shortcut: cli.mode != "update",
                    launch_on_finish: cli.auto_relaunch,
                    is_update: cli.mode == "update",
                },
                &manifest,
                |_| {},
            ) {
                eprintln!("{err}");
                std::process::exit(1);
            }
        }
        return;
    }

    let context = InstallerContext {
        version: manifest.version,
        arch: std::env::consts::ARCH.to_string(),
        mode: cli.mode,
        silent: cli.silent,
        passive: cli.passive,
        auto_relaunch: cli.auto_relaunch,
        default_install_dir: resolved_dir,
        installed_version: existing_version,
        payload_bytes: manifest.uncompressed_bytes,
    };

    tauri::Builder::default()
        .manage(context)
        .setup(|app| {
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("installer") {
                apply_windows11_rounded_corners(&window);
            }
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_installer_context,
            pick_install_dir,
            run_install,
            run_uninstall,
            launch_installed_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running REPLAY installer");
}
