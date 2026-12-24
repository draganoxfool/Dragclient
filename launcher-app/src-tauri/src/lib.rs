//! Drag Client launcher: Tauri 2 shell + Rust core.
//!
//! The renderer (../renderer) talks to this file through commands. Privileged
//! work (files, downloads, launching, token storage) lives in `launcher-core`.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command as StdCommand;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use launcher_core::accounts::AccountStore;
use launcher_core::auth::{self, DeviceCode};
use launcher_core::crypto::{KeyringCrypto, TokenCrypto};
use launcher_core::errors::{CoreError, AUTH_DECLINED};
use launcher_core::events::{LogFn, ProgressFn, StatusEvent, StatusFn};
use launcher_core::http;
use launcher_core::mods as mods_lib;
use launcher_core::{cosmetics, external_mods, releases, skin, util, Core, PlayOptions, VERSION};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

const GITHUB_REPO: &str = "draganoxfool/Dragclient";
const GITHUB_LATEST_RELEASE: &str = "https://api.github.com/repos/draganoxfool/Dragclient/releases/latest";
const UPDATE_INTERVAL_MS: u64 = 6 * 60 * 60 * 1000;
const LAUNCHER_USER_AGENT: &str = "DragClient-Launcher";
const BUNDLED_MS_APP_ID: &str = match option_env!("MS_APP_ID") {
    Some(value) => value,
    None => "",
};

static JWT_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b").unwrap()
});
static HEX_COLOR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#[0-9a-fA-F]{6}$").unwrap());

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ------------------------------------------------------------------ settings

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    accent: String,
    bg_motion: bool,
    reduce_motion: bool,
    ui_scale: u32,
    ms_app_id: String,
    memory_mb: u32,
    java_path: Option<String>,
    mod_jar_path: Option<String>,
    auto_update: bool,
    show_my_skin: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            accent: "#ffffff".to_string(),
            bg_motion: true,
            reduce_motion: false,
            ui_scale: 100,
            ms_app_id: String::new(),
            memory_mb: 3072,
            java_path: None,
            mod_jar_path: None,
            auto_update: false,
            show_my_skin: true,
        }
    }
}

fn clean_settings(raw: &Value) -> Settings {
    let mut next = Settings::default();
    let Some(map) = raw.as_object() else {
        return next;
    };
    if let Some(accent) = map.get("accent").and_then(|v| v.as_str()) {
        if HEX_COLOR.is_match(accent) {
            next.accent = accent.to_string();
        }
    }
    if let Some(value) = map.get("bgMotion").and_then(|v| v.as_bool()) {
        next.bg_motion = value;
    }
    if let Some(value) = map.get("reduceMotion").and_then(|v| v.as_bool()) {
        next.reduce_motion = value;
    }
    if let Some(value) = map.get("uiScale").and_then(|v| v.as_f64()) {
        if value.is_finite() {
            next.ui_scale = (value.round() as i64).clamp(50, 200) as u32;
        }
    }
    if let Some(value) = map.get("msAppId").and_then(|v| v.as_str()) {
        next.ms_app_id = value.trim().chars().take(100).collect();
    }
    if let Some(value) = map.get("memoryMb").and_then(|v| v.as_f64()) {
        if value.is_finite() {
            next.memory_mb = (value.round() as i64).clamp(512, 16384) as u32;
        }
    }
    if let Some(value) = map.get("javaPath").and_then(|v| v.as_str()) {
        if !value.trim().is_empty() {
            next.java_path = Some(value.trim().to_string());
        }
    }
    if let Some(value) = map.get("modJarPath").and_then(|v| v.as_str()) {
        if !value.trim().is_empty() {
            next.mod_jar_path = Some(value.trim().to_string());
        }
    }
    if let Some(value) = map.get("autoUpdate").and_then(|v| v.as_bool()) {
        next.auto_update = value;
    }
    if let Some(value) = map.get("showMySkin").and_then(|v| v.as_bool()) {
        next.show_my_skin = value;
    }
    next
}

// -------------------------------------------------------------------- update

#[derive(Clone, Debug, Serialize, Deserialize)]
struct UpdateState {
    #[serde(rename = "type")]
    kind: String,
    ok: bool,
    available: bool,
    current: String,
    version: String,
    percent: f64,
    error: Option<String>,
}

impl UpdateState {
    fn idle() -> Self {
        Self {
            kind: "idle".to_string(),
            ok: true,
            available: false,
            current: env!("CARGO_PKG_VERSION").to_string(),
            version: String::new(),
            percent: 0.0,
            error: None,
        }
    }
}

// --------------------------------------------------------------------- state

struct AppState {
    core: Core,
    data_dir: PathBuf,
    settings: Mutex<Settings>,
    status: Mutex<StatusEvent>,
    update: Mutex<UpdateState>,
    update_downloading: AtomicBool,
    update_downloaded: AtomicBool,
    pending_update_version: Mutex<String>,
    pending_installer: Mutex<Option<PathBuf>>,
    auth_cancel: Mutex<Option<Arc<AtomicBool>>>,
    auth_active: AtomicBool,
    hidden_for_game: AtomicBool,
    delete_data_on_exit: AtomicBool,
}

fn redact_jwt(text: &str) -> String {
    JWT_PATTERN.replace_all(text, "********").into_owned()
}

fn make_logger(data_dir: PathBuf) -> LogFn {
    Arc::new(move |line: String| {
        let safe = redact_jwt(&line);
        let stamp = chrono_now();
        let entry = format!("[{stamp}] {safe}\n");
        let _ = OpenOptions::new()
            .create(true)
            .append(true)
            .open(data_dir.join("launcher.log"))
            .and_then(|mut file| file.write_all(entry.as_bytes()));
        eprintln!("{}", entry.trim_end());
    })
}

fn chrono_now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // ISO-like UTC stamp; only for the launcher log.
    let days = secs / 86400;
    let rem = secs % 86400;
    let (h, m, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    format!("{days}d {h:02}:{m:02}:{s:02}Z")
}

fn data_dir_from_args() -> PathBuf {
    let args: Vec<String> = std::env::args().collect();
    if let Some(index) = args.iter().position(|a| a == "--data-dir") {
        if let Some(value) = args.get(index + 1) {
            return PathBuf::from(value);
        }
    }
    launcher_core::paths::default_data_dir()
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show_window(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.hidden_for_game.store(false, Ordering::SeqCst);
    }
    if let Some(win) = main_window(app) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

// ------------------------------------------------------------------ helpers

fn is_portable() -> bool {
    std::env::var_os("PORTABLE_EXECUTABLE_DIR").is_some()
}

fn is_packaged() -> bool {
    !cfg!(debug_assertions)
}

fn exe_dir() -> Option<PathBuf> {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()))
}

fn uninstaller_path() -> Option<PathBuf> {
    if !is_packaged() || is_portable() {
        return None;
    }
    let directory = exe_dir()?;
    ["uninstall.exe", "Uninstall Drag Client.exe", "Uninstall.exe"]
        .into_iter()
        .map(|name| directory.join(name))
        .find(|candidate| candidate.is_file())
}

fn maintenance_info(state: &AppState) -> Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "packaged": is_packaged(),
        "portable": is_portable(),
        "canUninstall": uninstaller_path().is_some(),
        "canReinstallLauncher": is_packaged() && !is_portable(),
        "gameRunning": state.core.game_running.load(Ordering::SeqCst),
    })
}

fn default_jar(state: &AppState, app: &AppHandle) -> Option<PathBuf> {
    let settings = lock(&state.settings).clone();
    if let Some(configured) = settings.mod_jar_path.filter(|p| Path::new(p).is_file()) {
        return Some(PathBuf::from(configured));
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(resources) = app.path().resource_dir() {
        candidates.push(resources.join("dragclient.jar"));
        // 2.26.0 installers placed ../ resources under _up_/build/.
        candidates.push(resources.join("_up_").join("build").join("dragclient.jar"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("dragclient.jar"));
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(app_dir) = manifest_dir.parent() {
        candidates.push(app_dir.join("build").join("dragclient.jar"));
    }
    if let Some(root) = manifest_dir.parent().and_then(|p| p.parent()) {
        candidates.push(root.join("platform").join("v1_8_9").join("build").join("libs"));
    }
    for candidate in candidates {
        if candidate.is_file() {
            return Some(candidate);
        }
        if candidate.is_dir() {
            let mut jars: Vec<PathBuf> = fs::read_dir(&candidate)
                .map(|entries| {
                    entries
                        .flatten()
                        .map(|e| e.path())
                        .filter(|p| {
                            util::file_name(p).to_lowercase().starts_with("dragclient-")
                                && util::file_name(p).to_lowercase().ends_with(".jar")
                        })
                        .collect()
                })
                .unwrap_or_default();
            jars.sort_by_key(|p| std::cmp::Reverse(fs::metadata(p).and_then(|m| m.modified()).ok()));
            if let Some(jar) = jars.into_iter().next() {
                return Some(jar);
            }
        }
    }
    None
}

fn active_profile(state: &AppState) -> String {
    let file = state.core.paths.client_data().join("client.json");
    util::read_json(&file)
        .and_then(|data| data.get("profile").and_then(|v| v.as_str()).map(|s| s.trim().to_string()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Default".to_string())
}

fn set_status(app: &AppHandle, state: &AppState, next_state: &str, text: impl Into<String>) {
    let status = StatusEvent {
        state: next_state.to_string(),
        text: text.into(),
    };
    *lock(&state.status) = status.clone();
    let _ = app.emit("drag:status", status.clone());
    if next_state == "playing" {
        if let Some(win) = main_window(app) {
            if win.is_visible().unwrap_or(false) {
                state.hidden_for_game.store(true, Ordering::SeqCst);
                let _ = win.hide();
            }
        }
    } else if (next_state == "idle" || next_state == "error") && state.hidden_for_game.swap(false, Ordering::SeqCst) {
        show_window(app);
    }
}

fn settings_value(state: &AppState) -> Value {
    serde_json::to_value(lock(&state.settings).clone()).unwrap_or_else(|_| json!({}))
}

fn save_settings(state: &AppState) -> Result<(), String> {
    let value = settings_value(state);
    util::write_json_atomic(&state.core.paths.launcher_config(), &value)
        .map_err(|e| format!("The launcher settings could not be saved. ({e})"))
}

fn state_payload(state: &AppState) -> Value {
    let status = lock(&state.status).clone();
    let settings = lock(&state.settings).clone();
    let update = lock(&state.update).clone();
    let accounts = state.core.store().list();
    let mods = mods_lib::list(&state.core.paths).unwrap_or_default();
    let cosmetics = cosmetics::list(&state.core.paths);
    let mods_on = mods
        .iter()
        .filter(|m| m.get("enabled").and_then(|v| v.as_bool()) == Some(true))
        .count();
    let cosmetics_worn = cosmetics
        .iter()
        .filter(|c| c.get("equipped").and_then(|v| v.as_bool()) == Some(true))
        .count();
    json!({
        "version": VERSION,
        "launcherVersion": env!("CARGO_PKG_VERSION"),
        "status": status,
        "accounts": accounts,
        "settings": settings,
        "bundledMicrosoftSignIn": !BUNDLED_MS_APP_ID.is_empty(),
        "setup": {
            "version": VERSION,
            "profile": active_profile(state),
            "modsOn": mods_on,
            "cosmeticsWorn": cosmetics_worn,
            "memoryMb": settings.memory_mb,
        },
        "update": update,
        "maintenance": maintenance_info(state),
    })
}

// -------------------------------------------------------------------- update

fn set_update(app: &AppHandle, state: &AppState, patch: Value) -> Value {
    let mut guard = lock(&state.update);
    let mut value = serde_json::to_value(guard.clone()).unwrap_or_else(|_| json!({}));
    if let (Some(target), Some(source)) = (value.as_object_mut(), patch.as_object()) {
        for (key, item) in source {
            target.insert(key.clone(), item.clone());
        }
    }
    target_current(&mut value);
    if let Ok(next) = serde_json::from_value::<UpdateState>(value) {
        *guard = next.clone();
        let _ = app.emit("drag:update", next.clone());
        return serde_json::to_value(next).unwrap_or_else(|_| json!({}));
    }
    json!({})
}

fn target_current(value: &mut Value) {
    if let Some(map) = value.as_object_mut() {
        map.insert("current".to_string(), json!(env!("CARGO_PKG_VERSION")));
    }
}

async fn github_json(url: &str) -> Result<Value, String> {
    let opts = http::RequestOpts::get()
        .header("accept", "application/vnd.github+json")
        .user_agent(LAUNCHER_USER_AGENT)
        .timeout_ms(20000);
    let response = http::request(url, opts).await.map_err(|e| e.message)?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        return Err(format!("GitHub answered HTTP {status}."));
    }
    response.json::<Value>().await.map_err(|e| e.to_string())
}

async fn github_text(url: &str) -> Result<String, String> {
    let opts = http::RequestOpts::get()
        .header("accept", "text/plain")
        .user_agent(LAUNCHER_USER_AGENT)
        .timeout_ms(20000);
    let response = http::request(url, opts).await.map_err(|e| e.message)?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        return Err(format!("The release checksum file answered HTTP {status}."));
    }
    response.text().await.map_err(|e| e.to_string())
}

async fn latest_release() -> Result<Value, String> {
    match github_json(GITHUB_LATEST_RELEASE).await {
        Ok(release) => Ok(release),
        Err(error) => {
            let list = github_json(&format!(
                "https://api.github.com/repos/{GITHUB_REPO}/releases?per_page=10"
            ))
            .await?;
            let newest = list
                .as_array()
                .and_then(|items| items.iter().find(|r| r.get("draft").and_then(|v| v.as_bool()) != Some(true)))
                .cloned();
            newest.ok_or(error)
        }
    }
}

async fn download_release_installer(
    app: &AppHandle,
    state: &AppState,
    release: &Value,
    event: &str,
    action: Option<&str>,
) -> Result<(PathBuf, String, String), String> {
    let setup_asset = releases::installer_asset(release).cloned();
    let checksums = releases::checksums_asset(release).cloned();
    let Some(setup_asset) = setup_asset else {
        return Err("The latest GitHub release does not contain a launcher installer yet.".to_string());
    };
    let Some(checksums) = checksums else {
        return Err("The latest GitHub release does not contain SHA256SUMS.txt, so the installer cannot be verified.".to_string());
    };
    let download_url = setup_asset
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "The latest GitHub release has no installer URL.".to_string())?;
    let checksums_url = checksums
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "The release checksum file has no URL.".to_string())?;
    let sums = releases::parse_checksums(&github_text(checksums_url).await?);
    let name = util::file_name(Path::new(download_url));
    let expected = sums
        .get(&name)
        .cloned()
        .ok_or_else(|| format!("SHA256SUMS.txt has no entry for {name}."))?;
    let directory = launcher_core::paths::temp_dir().join("dragclient-installers");
    util::mkdirp(&directory);
    let destination = directory.join(&name);
    if util::exists(&destination)
        && util::sha256_file(&destination).map(|h| h == expected).unwrap_or(false)
    {
        return Ok((destination, release_version(release), name));
    }

    let emit_progress = |percent: f64, text: &str| {
        let mut payload = json!({
            "action": action, "state": "downloading", "percent": percent, "text": text,
            "type": "progress", "ok": true, "available": true, "percent": percent, "error": null,
        });
        if action.is_none() {
            payload = json!({
                "type": "progress", "ok": true, "available": true,
                "percent": percent, "error": null,
            });
        }
        let _ = app.emit(event, payload);
    };
    if action.is_some() {
        emit_progress(0.0, "Looking up the latest installer");
    }
    let partial = PathBuf::from(format!("{}.part", destination.display()));
    let opts = http::RequestOpts::get()
        .header("accept", "application/octet-stream")
        .user_agent(LAUNCHER_USER_AGENT)
        .timeout_ms(10 * 60 * 1000)
        .retries(1);
    let result: Result<(), String> = async {
        let response = http::request(download_url, opts).await.map_err(|e| e.message)?;
        let status = response.status().as_u16();
        if !(200..300).contains(&status) {
            return Err(format!("The installer download answered HTTP {status}."));
        }
        emit_progress(10.0, "Downloading the launcher installer");
        let bytes = response.bytes().await.map_err(|e| e.to_string())?;
        fs::write(&partial, &bytes).map_err(|e| e.to_string())?;
        emit_progress(99.0, "Downloading the launcher installer");
        let actual = util::sha256_file(&partial).map_err(|e| e.to_string())?;
        if actual != expected {
            return Err("The downloaded installer failed its checksum check.".to_string());
        }
        fs::rename(&partial, &destination).map_err(|e| e.to_string())?;
        Ok(())
    }
    .await;
    if let Err(error) = result {
        let _ = fs::remove_file(&partial);
        return Err(error);
    }
    emit_progress(100.0, "Installer ready");
    let _ = state;
    Ok((destination, release_version(release), name))
}

fn release_version(release: &Value) -> String {
    release
        .get("tag_name")
        .and_then(|v| v.as_str())
        .or_else(|| release.get("name").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string()
}

async fn check_for_updates_impl(app: AppHandle, state: &AppState) -> Value {
    if !is_packaged() {
        return set_update(
            &app,
            state,
            json!({ "type": "unavailable", "ok": false, "available": false, "error": "Updates are checked in the installed launcher." }),
        );
    }
    if is_portable() {
        return set_update(
            &app,
            state,
            json!({ "type": "unavailable", "ok": false, "available": false, "error": "Automatic updates are not available in the portable build. Download the latest setup from GitHub Releases." }),
        );
    }
    if state.update_downloaded.load(Ordering::SeqCst) || state.update_downloading.load(Ordering::SeqCst) {
        return serde_json::to_value(lock(&state.update).clone()).unwrap_or_else(|_| json!({}));
    }
    set_update(&app, state, json!({ "type": "checking", "ok": true, "available": false, "error": null }));
    let release = match latest_release().await {
        Ok(release) => release,
        Err(error) => {
            (state.core.log)(format!("[updater] check failed: {error}"));
            return set_update(&app, state, json!({ "type": "error", "ok": false, "available": false, "error": error }));
        }
    };
    let tag = release_version(&release);
    let current = env!("CARGO_PKG_VERSION").to_string();
    if !releases::is_newer_version(&tag, &current) {
        return set_update(&app, state, json!({ "type": "latest", "ok": true, "available": false, "version": current, "error": null }));
    }
    *lock(&state.pending_update_version) = tag.clone();
    state.update_downloaded.store(false, Ordering::SeqCst);
    state.update_downloading.store(false, Ordering::SeqCst);
    let payload = set_update(
        &app,
        state,
        json!({ "type": "available", "ok": true, "available": true, "version": tag, "percent": 0.0, "error": null }),
    );
    if lock(&state.settings).auto_update {
        let app_handle = app.clone();
        let state_ptr = app.state::<AppState>();
        let _ = state_ptr;
        // The background download needs the same state; run it through the app handle.
        tauri::async_runtime::spawn(async move {
            let state = app_handle.state::<AppState>();
            start_update_download(app_handle.clone(), &state, release).await;
        });
    }
    payload
}

async fn start_update_download(app: AppHandle, state: &AppState, release: Value) {
    if state.update_downloading.swap(true, Ordering::SeqCst) || state.update_downloaded.load(Ordering::SeqCst) {
        return;
    }
    let version = lock(&state.pending_update_version).clone();
    set_update(
        &app,
        state,
        json!({ "type": "downloading", "ok": true, "available": true, "version": version, "percent": 0.0, "error": null }),
    );
    match download_release_installer(&app, state, &release, "drag:update", None).await {
        Ok((path, version, _name)) => {
            state.update_downloading.store(false, Ordering::SeqCst);
            state.update_downloaded.store(true, Ordering::SeqCst);
            *lock(&state.pending_installer) = Some(path);
            set_update(
                &app,
                state,
                json!({ "type": "downloaded", "ok": true, "available": true, "version": version, "percent": 100.0, "error": null }),
            );
            (state.core.log)(format!("[updater] {version} downloaded; it will install when Drag Client closes"));
        }
        Err(error) => {
            state.update_downloading.store(false, Ordering::SeqCst);
            (state.core.log)(format!("[updater] download failed: {error}"));
            set_update(&app, state, json!({ "type": "error", "ok": false, "available": false, "error": error }));
        }
    }
}

fn spawn_detached(path: &Path) {
    let mut command = StdCommand::new(path);
    command
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    if let Err(error) = command.spawn() {
        eprintln!("[maintenance] Program failed to start ({}): {error}", path.display());
    }
}

// ------------------------------------------------------------------ commands

#[tauri::command]
fn win_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_maximize(window: WebviewWindow) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn win_close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_zoom(window: WebviewWindow, factor: f64) -> Result<(), String> {
    if !factor.is_finite() || !(0.5..=2.0).contains(&factor) {
        return Ok(());
    }
    window.set_zoom(factor).map_err(|e| e.to_string())
}

#[tauri::command]
fn win_start_drag(window: WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_hide_to_tray(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.hidden_for_game.store(true, Ordering::SeqCst);
    if let Some(window) = main_window(&app) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn clipboard_write(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
fn shell_open_folder(app: AppHandle, state: State<'_, AppState>) -> Option<String> {
    let target = state.data_dir.clone();
    util::mkdirp(&target);
    match app.opener().open_path(target.to_string_lossy().into_owned(), None::<&str>) {
        Ok(_) => None,
        Err(error) => Some(error.to_string()),
    }
}

#[tauri::command]
fn shell_open_logs(app: AppHandle, state: State<'_, AppState>) -> Option<String> {
    let logs = state.core.paths.instance_logs();
    util::mkdirp(&logs);
    match app.opener().open_path(logs.to_string_lossy().into_owned(), None::<&str>) {
        Ok(_) => None,
        Err(error) => Some(error.to_string()),
    }
}

#[tauri::command]
fn drag_state(state: State<'_, AppState>) -> Value {
    state_payload(&state)
}

#[tauri::command]
async fn drag_play(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let current = lock(&state.status).clone();
    if ["installing", "launching", "playing"].contains(&current.state.as_str()) {
        return Ok(json!(current));
    }
    let Some(jar) = default_jar(&state, &app) else {
        set_status(&app, &state, "error", "The Drag Client mod is missing. Reinstall the launcher.");
        return Ok(json!(lock(&state.status).clone()));
    };
    set_status(&app, &state, "installing", "Preparing Minecraft 1.8.9");
    if let Err(error) = mods_lib::sync(&state.core.paths, &jar.to_string_lossy()).await {
        set_status(&app, &state, "error", error.message);
        return Ok(json!(lock(&state.status).clone()));
    }

    let settings = lock(&state.settings).clone();
    let core = state.core.clone();
    let app_handle = app.clone();
    let paths = core.paths.clone();
    let progress_app = app.clone();
    let on_progress: Option<ProgressFn> = Some(Arc::new(move |event| {
        let _ = progress_app.emit("drag:progress", event);
    }));
    let status_app = app.clone();
    let on_status: Option<StatusFn> = Some(Arc::new(move |event| {
        let Some(state) = status_app.try_state::<AppState>() else {
            return;
        };
        *lock(&state.status) = event.clone();
        let _ = status_app.emit("drag:status", event.clone());
        if event.state == "playing" {
            if let Some(win) = main_window(&status_app) {
                if win.is_visible().unwrap_or(false) {
                    state.hidden_for_game.store(true, Ordering::SeqCst);
                    let _ = win.hide();
                }
            }
        } else if (event.state == "idle" || event.state == "error")
            && state.hidden_for_game.swap(false, Ordering::SeqCst)
        {
            show_window(&status_app);
        }
    }));
    let log_app = app.clone();
    let on_log: Option<LogFn> = Some(Arc::new(move |line: String| {
        let Some(state) = log_app.try_state::<AppState>() else {
            return;
        };
        let logs = state.core.paths.instance_logs();
        util::mkdirp(&logs);
        let _ = OpenOptions::new()
            .create(true)
            .append(true)
            .open(logs.join("game.log"))
            .and_then(|mut file| writeln!(file, "{line}"));
    }));

    tauri::async_runtime::spawn(async move {
        let options = PlayOptions {
            mod_jar_path: Some(jar.to_string_lossy().into_owned()),
            memory_mb: Some(settings.memory_mb),
            java_path: settings.java_path.clone(),
            app_id: Some(settings.ms_app_id.clone()).filter(|a| !a.is_empty()),
            on_progress,
            on_status,
            on_log,
            ..Default::default()
        };
        let _ = paths;
        if let Err(error) = core.play(options).await {
            (core.log)(format!("[core] launch failed: {}", error.message));
            let _ = app_handle.emit("drag:status", lock(&app_handle.state::<AppState>().status).clone());
        }
    });

    Ok(json!(lock(&state.status).clone()))
}

#[tauri::command]
fn drag_accounts_list(state: State<'_, AppState>) -> Value {
    json!(state.core.store().list())
}

#[tauri::command]
fn drag_accounts_add_offline(state: State<'_, AppState>, name: String) -> Result<Value, String> {
    let mut store = state.core.store();
    store.add_offline(&name).map_err(|e| e.message)?;
    Ok(json!(store.list()))
}

#[tauri::command]
fn drag_accounts_remove(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    let mut store = state.core.store();
    store.remove(&id).map_err(|e| e.message)?;
    Ok(json!(store.list()))
}

#[tauri::command]
fn drag_accounts_active(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    let mut store = state.core.store();
    store.set_active(&id).map_err(|e| e.message)?;
    Ok(json!(store.list()))
}

async fn start_microsoft(app: AppHandle, state: &AppState) -> Result<Value, String> {
    if state.auth_active.swap(true, Ordering::SeqCst) {
        return Ok(json!({ "started": true }));
    }
    let settings = lock(&state.settings).clone();
    let app_id = if !settings.ms_app_id.is_empty() {
        settings.ms_app_id.clone()
    } else {
        BUNDLED_MS_APP_ID.to_string()
    };
    if app_id.is_empty() {
        state.auth_active.store(false, Ordering::SeqCst);
        return Err("Microsoft sign-in needs an Azure app ID. Add one in Settings, or use an offline account.".to_string());
    }
    let device: DeviceCode = match auth::request_device_code(&app_id).await {
        Ok(device) => device,
        Err(error) => {
            state.auth_active.store(false, Ordering::SeqCst);
            return Err(error.message);
        }
    };
    let cancel = Arc::new(AtomicBool::new(false));
    *lock(&state.auth_cancel) = Some(cancel.clone());
    let _ = app.emit(
        "drag:auth",
        json!({ "userCode": device.user_code, "verificationUri": device.verification_uri }),
    );
    let app_handle = app.clone();
    let core = state.core.clone();
    let bundled = BUNDLED_MS_APP_ID.to_string();
    let custom_app_id = settings.ms_app_id.clone();
    tauri::async_runtime::spawn(async move {
        let result = auth::poll_for_token(&app_id, &device, cancel).await;
        let state = app_handle.state::<AppState>();
        state.auth_active.store(false, Ordering::SeqCst);
        *lock(&state.auth_cancel) = None;
        match result {
            Ok(login) => {
                let mut store = core.store();
                let app_value = if app_id.is_empty() { None } else { Some(app_id.as_str()) };
                match store.upsert_microsoft(&login.account, &login.tokens, app_value) {
                    Ok(_) => {
                        let _ = app_handle.emit("drag:auth", json!({ "done": true }));
                    }
                    Err(error) => {
                        let _ = app_handle.emit("drag:auth", json!({ "error": error.message }));
                    }
                }
            }
            Err(error) => {
                if error.code == AUTH_DECLINED {
                    let _ = app_handle.emit("drag:auth", json!({ "done": true }));
                } else {
                    let mut message = error.message.clone();
                    if custom_app_id.is_empty()
                        && !bundled.is_empty()
                        && error.code != "UNKNOWN"
                    {
                        message.push_str(" If the bundled sign-in app does not work, paste your own Microsoft app ID in Settings and try again.");
                    }
                    let _ = app_handle.emit("drag:auth", json!({ "error": message }));
                }
            }
        }
    });
    Ok(json!({ "started": true }))
}

#[tauri::command]
async fn drag_accounts_add_microsoft(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let state_ptr: &AppState = &state;
    start_microsoft(app, state_ptr).await
}

#[tauri::command]
fn drag_accounts_cancel_microsoft(app: AppHandle, state: State<'_, AppState>) -> Value {
    if let Some(cancel) = lock(&state.auth_cancel).take() {
        cancel.store(true, Ordering::SeqCst);
    }
    state.auth_active.store(false, Ordering::SeqCst);
    let _ = app.emit("drag:auth", json!({ "done": true }));
    json!({ "started": false })
}

#[tauri::command]
fn drag_settings_get(state: State<'_, AppState>) -> Value {
    settings_value(&state)
}

#[tauri::command]
fn drag_settings_set(state: State<'_, AppState>, patch: Value) -> Result<Value, String> {
    let current = settings_value(&state);
    let mut merged = current;
    if let (Some(target), Some(source)) = (merged.as_object_mut(), patch.as_object()) {
        for (key, value) in source {
            target.insert(key.clone(), value.clone());
        }
    }
    let next = clean_settings(&merged);
    *lock(&state.settings) = next;
    save_settings(&state)?;
    Ok(settings_value(&state))
}

#[tauri::command]
fn drag_mods_list(state: State<'_, AppState>) -> Result<Value, String> {
    mods_lib::list(&state.core.paths)
        .map(|list| json!(list))
        .map_err(|e| e.message)
}

#[tauri::command]
fn drag_mods_toggle(state: State<'_, AppState>, id: String, enabled: bool) -> Result<Value, String> {
    let log = Some(state.core.log.clone());
    mods_lib::toggle(&state.core.paths, &id, enabled, &state.core.game_running, &log)
        .map(|list| json!(list))
        .map_err(|e| e.message)
}

#[tauri::command]
fn drag_mods_external_list(state: State<'_, AppState>) -> Result<Value, String> {
    external_mods::list(&state.core.paths)
        .map(|list| json!(list))
        .map_err(|e| e.message)
}

#[tauri::command]
async fn drag_mods_external_install(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Value, String> {
    let app_handle = app.clone();
    let state_ptr: &AppState = &state;
    drop(app_handle);
    external_mods::install(
        &state_ptr.core.paths,
        &id,
        &state_ptr.core.game_running,
        &Some(state_ptr.core.log.clone()),
        0,
    )
    .await
    .map_err(|e| e.message)
}

#[tauri::command]
fn drag_mods_external_remove(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    external_mods::remove(&state.core.paths, &id, &state.core.game_running).map_err(|e| e.message)
}

#[tauri::command]
fn drag_mods_external_safe_mode_get(state: State<'_, AppState>) -> bool {
    external_mods::safe_mode_get(&state.core.paths)
}

#[tauri::command]
fn drag_mods_external_safe_mode_set(state: State<'_, AppState>, enabled: bool) -> Result<bool, String> {
    external_mods::safe_mode_set(&state.core.paths, enabled, &state.core.game_running).map_err(|e| e.message)
}

#[tauri::command]
fn drag_cosmetics_list(state: State<'_, AppState>) -> Value {
    json!(cosmetics::list(&state.core.paths))
}

#[tauri::command]
fn drag_cosmetics_equip(state: State<'_, AppState>, id: String, equipped: bool) -> Result<Value, String> {
    cosmetics::equip(&state.core.paths, &id, equipped)
        .map(|list| json!(list))
        .map_err(|e| e.message)
}

#[tauri::command]
async fn drag_account_skin(state: State<'_, AppState>) -> Result<Value, String> {
    if !lock(&state.settings).show_my_skin {
        return Ok(Value::Null);
    }
    let mut store = state.core.store();
    match skin::account_skin(&state.core.paths, &mut store, None).await {
        Ok(Some(payload)) => Ok(payload),
        Ok(None) => Ok(Value::Null),
        Err(error) => {
            (state.core.log)(format!("[skin] preview skin unavailable: {}", error.message));
            Ok(Value::Null)
        }
    }
}

#[tauri::command]
fn drag_folder(state: State<'_, AppState>) -> String {
    state.data_dir.to_string_lossy().into_owned()
}

#[tauri::command]
async fn drag_update_check(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let state_ptr: &AppState = &state;
    Ok(check_for_updates_impl(app, state_ptr).await)
}

#[tauri::command]
async fn drag_update_install(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    if !state.update_downloaded.load(Ordering::SeqCst) {
        return Err("No downloaded update is ready yet.".to_string());
    }
    if state.core.game_running.load(Ordering::SeqCst) {
        return Err("Close Minecraft before restarting to update.".to_string());
    }
    let Some(installer) = lock(&state.pending_installer).clone() else {
        return Err("No downloaded update is ready yet.".to_string());
    };
    let version = lock(&state.pending_update_version).clone();
    (state.core.log)(format!("[updater] restarting to install {version}"));
    spawn_detached(&installer);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        handle.exit(0);
    });
    Ok(json!({ "started": true, "version": version }))
}

#[tauri::command]
fn drag_maintenance(state: State<'_, AppState>) -> Value {
    maintenance_info(&state)
}

#[tauri::command]
async fn drag_maintenance_reinstall_mod(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let Some(jar) = default_jar(&state, &app) else {
        return Err("The bundled Drag Client jar is missing. Reinstall the launcher.".to_string());
    };
    let result = mods_lib::reinstall(&state.core.paths, &jar.to_string_lossy(), &state.core.game_running)
        .await
        .map_err(|e| e.message)?;
    (state.core.log)(format!("[maintenance] Reinstalled the Drag Client jar at {}", result.path));
    let mut value = serde_json::to_value(result).map_err(|e| e.to_string())?;
    if let Some(map) = value.as_object_mut() {
        map.insert("ok".to_string(), json!(true));
    }
    Ok(value)
}

#[tauri::command]
async fn drag_maintenance_reinstall_launcher(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    if state.core.game_running.load(Ordering::SeqCst) {
        return Err("Close Minecraft before reinstalling the launcher.".to_string());
    }
    if !is_packaged() {
        return Err("Reinstalling the launcher is only available in the installed build.".to_string());
    }
    if is_portable() {
        return Err("Use the portable exe or download the latest setup from GitHub Releases.".to_string());
    }
    let _ = app.emit(
        "drag:maintenance",
        json!({ "action": "reinstall-launcher", "state": "downloading", "percent": 0, "text": "Looking up the latest installer" }),
    );
    let release = latest_release().await?;
    let (path, version, _name) =
        download_release_installer(&app, &state, &release, "drag:maintenance", Some("reinstall-launcher"))
            .await?;
    (state.core.log)(format!("[maintenance] Starting launcher installer {}", path.display()));
    let _ = app.emit(
        "drag:maintenance",
        json!({ "action": "reinstall-launcher", "state": "launching", "percent": 100, "text": "Starting the installer" }),
    );
    spawn_detached(&path);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        handle.exit(0);
    });
    Ok(json!({ "ok": true, "version": version, "path": path.to_string_lossy() }))
}

#[tauri::command]
async fn drag_maintenance_uninstall(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Option<Value>,
) -> Result<Value, String> {
    let Some(uninstaller) = uninstaller_path() else {
        return Err("Uninstall is only available in the installed launcher. Delete the portable exe by hand.".to_string());
    };
    if state.core.game_running.load(Ordering::SeqCst) {
        return Err("Close Minecraft before uninstalling Drag Client.".to_string());
    }
    let opts = options.unwrap_or_else(|| json!({}));
    if opts.get("removeMod").and_then(|v| v.as_bool()) != Some(false) {
        let result = mods_lib::remove(&state.core.paths, &state.core.game_running).map_err(|e| e.message)?;
        (state.core.log)(format!(
            "[maintenance] Removed {} Drag Client jar(s) from {}",
            result.removed.len(),
            result.dir
        ));
    }
    state
        .delete_data_on_exit
        .store(opts.get("removeData").and_then(|v| v.as_bool()) == Some(true), Ordering::SeqCst);
    let _ = app.emit(
        "drag:maintenance",
        json!({ "action": "uninstall", "state": "launching", "percent": 100, "text": "Starting the uninstaller" }),
    );
    (state.core.log)(format!("[maintenance] Starting uninstaller {}", uninstaller.display()));
    spawn_detached(&uninstaller);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        handle.exit(0);
    });
    Ok(json!({ "started": true }))
}

// --------------------------------------------------------------------- setup

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Drag Client", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon-128.png"))?;
    TrayIconBuilder::with_id("drag-tray")
        .icon(icon)
        .tooltip("Drag Client")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn cleanup_on_exit(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    if !state.delete_data_on_exit.swap(false, Ordering::SeqCst) {
        return;
    }
    util::delete_tree(&state.data_dir);
    (state.core.log)("[maintenance] Removed launcher data".to_string());
    util::delete_tree(&launcher_core::paths::temp_dir().join("dragclient-installers"));
}

pub fn run() {
    let data_dir = data_dir_from_args();
    util::mkdirp(&data_dir);
    let settings = clean_settings(&util::read_json(&data_dir.join("launcher.json")).unwrap_or(Value::Null));
    let crypto: Option<Arc<dyn TokenCrypto>> = Some(Arc::new(KeyringCrypto));
    let core = Core::new(data_dir.clone(), crypto, make_logger(data_dir.clone()));

    let app_state = AppState {
        core,
        data_dir: data_dir.clone(),
        settings: Mutex::new(settings),
        status: Mutex::new(StatusEvent {
            state: "idle".to_string(),
            text: "Minecraft 1.8.9. Ready.".to_string(),
        }),
        update: Mutex::new(UpdateState::idle()),
        update_downloading: AtomicBool::new(false),
        update_downloaded: AtomicBool::new(false),
        pending_update_version: Mutex::new(String::new()),
        pending_installer: Mutex::new(None),
        auth_cancel: Mutex::new(None),
        auth_active: AtomicBool::new(false),
        hidden_for_game: AtomicBool::new(false),
        delete_data_on_exit: AtomicBool::new(false),
    };
    let startup_log: Option<LogFn> = Some(app_state.core.log.clone());

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_window(app);
        }))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .setup(move |app| {
            let handle = app.handle().clone();
            build_tray(&handle)?;
            if let Some(log) = startup_log {
                let state = handle.state::<AppState>();
                let accounts = state.core.store().list().len();
                let modules = mods_lib::list(&state.core.paths).map(|m| m.len()).unwrap_or(0);
                log(format!(
                    "[launcher] Data folder {}; {} account(s), {} modules.",
                    data_dir.display(),
                    accounts,
                    modules
                ));
            }
            // Update timer: first check after 6 s, then every 6 hours, only when auto-update is on.
            let timer_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(6000)).await;
                loop {
                    let enabled = {
                        let state = timer_handle.state::<AppState>();
                        let value = lock(&state.settings).auto_update;
                        value
                    };
                    if enabled {
                        let state = timer_handle.state::<AppState>();
                        let _ = check_for_updates_impl(timer_handle.clone(), &state).await;
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(UPDATE_INTERVAL_MS)).await;
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            win_minimize,
            win_maximize,
            win_close,
            win_zoom,
            win_start_drag,
            win_hide_to_tray,
            clipboard_write,
            shell_open_folder,
            shell_open_logs,
            drag_state,
            drag_play,
            drag_accounts_list,
            drag_accounts_add_offline,
            drag_accounts_remove,
            drag_accounts_active,
            drag_accounts_add_microsoft,
            drag_accounts_cancel_microsoft,
            drag_settings_get,
            drag_settings_set,
            drag_mods_list,
            drag_mods_toggle,
            drag_mods_external_list,
            drag_mods_external_install,
            drag_mods_external_remove,
            drag_mods_external_safe_mode_get,
            drag_mods_external_safe_mode_set,
            drag_cosmetics_list,
            drag_cosmetics_equip,
            drag_account_skin,
            drag_folder,
            drag_update_check,
            drag_update_install,
            drag_maintenance,
            drag_maintenance_reinstall_mod,
            drag_maintenance_reinstall_launcher,
            drag_maintenance_uninstall,
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building Drag Client launcher");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            cleanup_on_exit(handle);
        }
    });
}

#[allow(dead_code)]
fn _keep(_: &AccountStore, _: &CoreError, _: &http::DownloadResult) {}
