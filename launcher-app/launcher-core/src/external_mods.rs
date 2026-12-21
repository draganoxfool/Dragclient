//! Optional third-party performance mods for Minecraft 1.8.9 / Legacy Fabric.
//!
//! Nothing is bundled with the launcher: each jar is downloaded from its official
//! Modrinth file URL on an explicit user action, verified against a pinned
//! SHA-1 + size from `data/external-mods.json`, cached, then copied into the
//! instance mods folder. Cached jars make installs work offline after the first
//! download.
//!
//! Only files whose name matches a catalogue entry are ever touched. Jars the
//! player added by hand are never moved, renamed or deleted.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, OnceLock};

use regex::Regex;
use serde_json::{json, Map, Value};

use crate::errors::{CoreError, CoreResult, HASH_MISMATCH, NETWORK, UNKNOWN};
use crate::events::LogFn;
use crate::http;
use crate::paths::Paths;
use crate::util;

const CATALOG_TEXT: &str = include_str!("../../data/external-mods.json");
const GAME_RUNNING_MESSAGE: &str = "Close Minecraft before you change mods.";
const CDN: &str = "https://cdn.modrinth.com/data";

static CATALOG: OnceLock<Value> = OnceLock::new();
static OPTIFINE_LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)href=['"](?:https?://optifine\.net/)?(downloadx\?[^'"]+)['"]"#).unwrap());

pub fn catalog() -> CoreResult<&'static Value> {
    let value = CATALOG.get_or_init(|| serde_json::from_str::<Value>(CATALOG_TEXT).unwrap_or(Value::Null));
    let ok = value
        .get("mods")
        .and_then(|v| v.as_array())
        .map(|m| !m.is_empty())
        .unwrap_or(false);
    if !ok {
        return Err(CoreError::new(
            UNKNOWN,
            "The optional mod list is missing or damaged. Reinstall Drag Client.",
        ));
    }
    Ok(value)
}

fn cache_dir(paths: &Paths) -> PathBuf {
    let game = catalog()
        .ok()
        .and_then(|c| c.get("gameVersion").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .unwrap_or_else(|| "1.8.9".to_string());
    paths.data_dir.join("cache").join("mods").join(game)
}

fn disabled_dir(paths: &Paths) -> PathBuf {
    paths.instance().join("mods-disabled")
}

fn record_file(paths: &Paths) -> PathBuf {
    paths.data_dir.join("safe-mode.json")
}

pub fn download_url(module: &Value) -> String {
    if let Some(page) = module.get("downloadPage").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
        return page.to_string();
    }
    let project = module.get("projectId").and_then(|v| v.as_str()).unwrap_or("");
    let version = module.get("versionId").and_then(|v| v.as_str()).unwrap_or("");
    let file = module.get("file").and_then(|v| v.as_str()).unwrap_or("");
    format!("{CDN}/{project}/versions/{version}/{file}")
}

/// Turns a catalogue download page into the direct jar URL.
async fn resolve_download_url(module: &Value) -> CoreResult<String> {
    let page_url = download_url(module);
    let Some(_) = module.get("downloadPage").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
        return Ok(page_url);
    };
    let name = module.get("name").and_then(|v| v.as_str()).unwrap_or("The mod");
    let opts = http::RequestOpts::get().header("Referer", "https://optifine.net/downloads");
    let response = http::request(&page_url, opts).await?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(CoreError::new(
            NETWORK,
            format!("{name} download page could not be loaded (HTTP {status})."),
        ));
    }
    let html = response.text().await.map_err(|e| http::network_error(&page_url, &e.to_string()))?;
    let Some(caps) = OPTIFINE_LINK.captures(&html) else {
        return Err(CoreError::new(
            NETWORK,
            format!("{name} download link was not found on its page."),
        ));
    };
    let link = &caps[1];
    let base = url::Url::parse(&page_url).map_err(|e| http::network_error(&page_url, &e.to_string()))?;
    let resolved = base.join(link).map_err(|e| http::network_error(&page_url, &e.to_string()))?;
    Ok(resolved.to_string())
}

fn find(id: &str) -> CoreResult<Value> {
    catalog()?
        .get("mods")
        .and_then(|v| v.as_array())
        .and_then(|list| list.iter().find(|m| m.get("id").and_then(|v| v.as_str()) == Some(id)))
        .cloned()
        .ok_or_else(|| CoreError::new(UNKNOWN, format!("There is no optional mod called \"{id}\".")))
}

fn mods_path(paths: &Paths, module: &Value) -> PathBuf {
    paths.mods().join(module.get("file").and_then(|v| v.as_str()).unwrap_or(""))
}

fn verified(file: &Path, module: &Value) -> bool {
    if !util::exists(file) {
        return false;
    }
    if util::size_of(file) != module.get("size").and_then(|v| v.as_i64()).unwrap_or(-1) {
        return false;
    }
    let expected = module.get("sha1").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
    util::sha1_file(file).map(|actual| actual == expected).unwrap_or(false)
}

fn copy_atomic(source: &Path, dest: &Path) -> CoreResult<()> {
    if let Some(parent) = dest.parent() {
        util::mkdirp(parent);
    }
    let temp = PathBuf::from(format!("{}.tmp", dest.display()));
    std::fs::copy(source, &temp).map_err(|_| {
        CoreError::new(
            UNKNOWN,
            "The mod could not be copied into the mods folder. Close the game and try again.",
        )
    })?;
    if std::fs::rename(&temp, dest).is_ok() {
        return Ok(());
    }
    let _ = std::fs::remove_file(dest);
    if std::fs::rename(&temp, dest).is_ok() {
        return Ok(());
    }
    let _ = std::fs::remove_file(&temp);
    Err(CoreError::new(
        UNKNOWN,
        "The mod could not be copied into the mods folder. Close the game and try again.",
    ))
}

fn read_settings(paths: &Paths) -> Value {
    match util::read_json(&paths.launcher_config()) {
        Some(value) if value.is_object() => value,
        _ => json!({}),
    }
}

fn write_settings(paths: &Paths, patch: &Value) -> CoreResult<Value> {
    let mut data = read_settings(paths);
    if let (Some(target), Some(source)) = (data.as_object_mut(), patch.as_object()) {
        for (k, v) in source {
            target.insert(k.clone(), v.clone());
        }
    }
    util::write_json_atomic(&paths.launcher_config(), &data)
        .map_err(|e| CoreError::new(UNKNOWN, format!("The launcher settings could not be saved. ({e})")))?;
    Ok(data)
}

pub fn safe_mode_get(paths: &Paths) -> bool {
    read_settings(paths).get("safeMode").and_then(|v| v.as_bool()) == Some(true)
}

fn assert_not_running(game_running: &AtomicBool) -> CoreResult<()> {
    if game_running.load(Ordering::SeqCst) {
        return Err(CoreError::new(UNKNOWN, GAME_RUNNING_MESSAGE));
    }
    Ok(())
}

/// The catalogue merged with what is actually on disk. Read-only.
pub fn list(paths: &Paths) -> CoreResult<Vec<Value>> {
    let data = catalog()?;
    let safe = safe_mode_get(paths);
    let mods = data.get("mods").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    Ok(mods
        .iter()
        .map(|module| {
            let file = module.get("file").and_then(|v| v.as_str()).unwrap_or("");
            let dest = paths.mods().join(file);
            let cached = cache_dir(paths).join(file);
            let installed = util::exists(&dest);
            json!({
                "id": module.get("id").cloned().unwrap_or(Value::Null),
                "name": module.get("name").cloned().unwrap_or(Value::Null),
                "version": module.get("version").cloned().unwrap_or(Value::Null),
                "description": module.get("description").cloned().unwrap_or(Value::Null),
                "authors": module.get("authors").cloned().unwrap_or_else(|| json!([])),
                "license": module.get("license").cloned().unwrap_or(Value::Null),
                "licenseUrl": module.get("licenseUrl").cloned().unwrap_or(Value::Null),
                "source": module.get("source").cloned().unwrap_or(Value::Null),
                "project": module.get("project").cloned().unwrap_or(Value::Null),
                "file": file,
                "size": module.get("size").cloned().unwrap_or(Value::Null),
                "requiresRestart": module.get("requiresRestart").and_then(|v| v.as_bool()).unwrap_or(true),
                "requires": module.get("requires").and_then(|v| v.as_array()).cloned().unwrap_or_default(),
                "installed": installed,
                "enabled": installed,
                "cached": util::exists(&cached),
                "safeMode": safe,
            })
        })
        .collect())
}

/// Downloads (or reuses a cached copy) and installs one catalogue mod.
pub async fn install(
    paths: &Paths,
    id: &str,
    game_running: &AtomicBool,
    log: &Option<LogFn>,
    depth: u32,
) -> CoreResult<Value> {
    assert_not_running(game_running)?;
    if depth > 8 {
        return Err(CoreError::new(UNKNOWN, "The optional mod list has a dependency loop."));
    }
    let module = find(id)?;
    let mut dependencies = Vec::new();
    for dependency in module.get("requires").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
        if let Some(dep_id) = dependency.as_str() {
            let result = Box::pin(install(paths, dep_id, game_running, log, depth + 1)).await?;
            dependencies.push(result.get("id").cloned().unwrap_or(Value::Null));
        }
    }
    let name = module.get("name").and_then(|v| v.as_str()).unwrap_or(id).to_string();
    let version = module.get("version").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let dest = mods_path(paths, &module);
    if verified(&dest, &module) {
        return Ok(json!({
            "id": id,
            "installed": true,
            "changed": false,
            "fromCache": true,
            "dependencies": dependencies,
        }));
    }

    let cache = cache_dir(paths).join(module.get("file").and_then(|v| v.as_str()).unwrap_or(""));
    let mut from_cache = verified(&cache, &module);
    if !from_cache {
        util::mkdirp(&cache_dir(paths));
        if let Some(callback) = log {
            callback(format!("[core] Downloading optional mod {name} {version}"));
        }
        let url = resolve_download_url(&module).await?;
        let sha1 = module.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string());
        let size = module.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        http::download(&url, &cache, sha1.as_deref(), size, 3)
            .await
            .map_err(|error| {
                if error.code == HASH_MISMATCH || error.code == NETWORK {
                    error
                } else {
                    CoreError::new(
                        NETWORK,
                        format!("{name} could not be downloaded. Check your internet connection and try again. ({})", error.message),
                    )
                }
            })?;
        from_cache = verified(&cache, &module);
        if !from_cache {
            return Err(CoreError::new(
                HASH_MISMATCH,
                format!("{name} did not match its pinned checksum. The download was discarded."),
            ));
        }
    }

    copy_atomic(&cache, &dest)?;
    Ok(json!({
        "id": id,
        "installed": true,
        "changed": true,
        "fromCache": from_cache,
        "dependencies": dependencies,
    }))
}

/// Removes one catalogue jar. Also clears a safe-mode copy, if present.
pub fn remove(paths: &Paths, id: &str, game_running: &AtomicBool) -> CoreResult<Value> {
    assert_not_running(game_running)?;
    let module = find(id)?;
    let name = module.get("name").and_then(|v| v.as_str()).unwrap_or(id).to_string();
    let file = module.get("file").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let targets = [mods_path(paths, &module), disabled_dir(paths).join(&file)];
    let mut changed = false;
    for target in targets {
        if !util::exists(&target) {
            continue;
        }
        match std::fs::remove_file(&target) {
            Ok(_) => changed = true,
            Err(error) => {
                return Err(CoreError::new(
                    UNKNOWN,
                    format!("{name} could not be removed. Close the game and try again. ({error})"),
                ));
            }
        }
    }
    forget_moved(paths, &[file]);
    Ok(json!({ "id": id, "installed": false, "changed": changed }))
}

pub async fn set_enabled(paths: &Paths, id: &str, enabled: bool, game_running: &AtomicBool) -> CoreResult<Value> {
    if enabled {
        install(paths, id, game_running, &None, 0).await
    } else {
        remove(paths, id, game_running)
    }
}

pub fn safe_mode_set(paths: &Paths, enabled: bool, game_running: &AtomicBool) -> CoreResult<bool> {
    assert_not_running(game_running)?;
    write_settings(paths, &json!({ "safeMode": enabled }))?;
    if !enabled {
        restore(paths);
    }
    Ok(enabled)
}

fn read_record(paths: &Paths) -> Vec<String> {
    util::read_json(&record_file(paths))
        .and_then(|data| data.get("moved").and_then(|v| v.as_array()).cloned())
        .map(|list| {
            list.into_iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .filter(|name| Path::new(name).file_name().map(|n| n.to_string_lossy() == name.as_str()).unwrap_or(false))
                .collect()
        })
        .unwrap_or_default()
}

fn write_record(paths: &Paths, moved: &[String]) {
    if moved.is_empty() {
        let _ = std::fs::remove_file(record_file(paths));
        return;
    }
    let _ = util::write_json_atomic(&record_file(paths), &json!({ "moved": moved }));
}

fn forget_moved(paths: &Paths, files: &[String]) {
    let moved = read_record(paths);
    if moved.is_empty() {
        return;
    }
    let next: Vec<String> = moved
        .into_iter()
        .filter(|name| !files.iter().any(|f| f == name))
        .collect();
    if next.len() != files.len().min(next.len()) || !next.is_empty() {
        write_record(paths, &next);
    }
}

pub struct PrepareResult {
    pub safe_mode: bool,
    pub moved: Vec<String>,
}

/// Called right before the game starts. In safe mode, catalogue jars are moved
/// to `mods-disabled/` so the client launches with none of them. Anything moved
/// by an earlier crashed session is restored first.
pub fn prepare_launch(paths: &Paths, log: &Option<LogFn>) -> CoreResult<PrepareResult> {
    restore(paths);
    if !safe_mode_get(paths) {
        return Ok(PrepareResult {
            safe_mode: false,
            moved: Vec::new(),
        });
    }
    let mods = paths.mods();
    let disabled = disabled_dir(paths);
    util::mkdirp(&disabled);
    let mut moved = Vec::new();
    for module in catalog()?.get("mods").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
        let file = module.get("file").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let from = mods.join(&file);
        if !util::exists(&from) {
            continue;
        }
        if let Err(error) = std::fs::rename(&from, disabled.join(&file)) {
            let name = module.get("name").and_then(|v| v.as_str()).unwrap_or(&file);
            return Err(CoreError::new(
                UNKNOWN,
                format!("{name} could not be moved aside for safe mode. Close the game and try again. ({error})"),
            ));
        }
        moved.push(file);
    }
    write_record(paths, &moved);
    if !moved.is_empty() {
        if let Some(callback) = log {
            callback(format!(
                "[core] Safe mode: moved {} optional mod(s) to {}",
                moved.len(),
                disabled.display()
            ));
        }
    }
    Ok(PrepareResult {
        safe_mode: true,
        moved,
    })
}

/// Puts safe-mode jars back. Missing files are skipped, never recreated.
pub fn restore(paths: &Paths) -> Vec<String> {
    let moved = read_record(paths);
    if moved.is_empty() {
        return Vec::new();
    }
    let mods = paths.mods();
    let disabled = disabled_dir(paths);
    let mut restored = Vec::new();
    for name in &moved {
        let from = disabled.join(name);
        let to = mods.join(name);
        if !util::exists(&from) || util::exists(&to) {
            continue;
        }
        util::mkdirp(&mods);
        if std::fs::rename(&from, &to).is_ok() {
            restored.push(name.clone());
        }
    }
    let left: Vec<String> = moved
        .iter()
        .filter(|name| !restored.contains(name) && util::exists(&disabled.join(name)))
        .cloned()
        .collect();
    write_record(paths, &left);
    restored
}

#[allow(dead_code)]
fn _keep(map: Map<String, Value>) -> Map<String, Value> {
    map
}
