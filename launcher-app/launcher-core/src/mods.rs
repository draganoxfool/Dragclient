use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use serde_json::{json, Value};

use crate::errors::{CoreError, CoreResult, UNKNOWN};
use crate::events::LogFn;
use crate::paths::Paths;
use crate::util;

const CATALOG_TEXT: &str = include_str!("../../data/modules.json");
const GAME_RUNNING_MESSAGE: &str = "Close Minecraft before you change mods.";

static CATALOG: OnceLock<Value> = OnceLock::new();

pub fn is_stale_jar(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with("dragclient-") && lower.ends_with(".jar")
}

/// The generated module catalogue (see tools/generate-modules.js).
pub fn catalog() -> CoreResult<&'static Value> {
    let value = CATALOG.get_or_init(|| {
        serde_json::from_str::<Value>(CATALOG_TEXT).unwrap_or(Value::Null)
    });
    let has_modules = value
        .get("modules")
        .and_then(|v| v.as_array())
        .map(|m| !m.is_empty())
        .unwrap_or(false);
    if !has_modules {
        return Err(CoreError::new(
            UNKNOWN,
            "The module list is missing or damaged. Reinstall Drag Client.",
        ));
    }
    Ok(value)
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncResult {
    pub path: String,
    pub changed: bool,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RemoveResult {
    pub dir: String,
    pub removed: Vec<String>,
}

/// Copies a Drag Client jar into the 1.8.9 mods folder. Existing copies are
/// compared by SHA-256, stale dragclient-*.jar files are removed, and the copy
/// is atomic so the game never sees a half-written mod.
pub async fn sync(paths: &Paths, jar_path: &str) -> CoreResult<SyncResult> {
    if jar_path.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "No Drag Client jar was selected. Choose a jar in Settings first.",
        ));
    }
    let source = std::path::PathBuf::from(jar_path);
    if !util::exists(&source) {
        return Err(CoreError::new(
            UNKNOWN,
            format!("The Drag Client jar was not found at \"{}\".", source.display()),
        ));
    }
    let mods_dir = paths.mods();
    util::mkdirp(&mods_dir);
    let base = util::file_name(&source);
    let dest_name = if is_stale_jar(&base) {
        base
    } else {
        "dragclient-1.8.9.jar".to_string()
    };
    let dest = mods_dir.join(&dest_name);
    let hash = util::sha256_file(&source).map_err(|e| {
        CoreError::new(UNKNOWN, format!("The Drag Client jar could not be read. ({e})"))
    })?;

    let mut changed = false;
    let up_to_date = util::exists(&dest)
        && util::sha256_file(&dest).map(|h| h == hash).unwrap_or(false);
    if !up_to_date {
        let temp = std::path::PathBuf::from(format!("{}.tmp", dest.display()));
        std::fs::copy(&source, &temp).map_err(|e| {
            CoreError::new(
                UNKNOWN,
                format!("The Drag Client jar could not be copied into the mods folder. Close the game and try again. ({e})"),
            )
        })?;
        if std::fs::rename(&temp, &dest).is_err() {
            let _ = std::fs::remove_file(&temp);
            return Err(CoreError::new(
                UNKNOWN,
                "The Drag Client jar could not be copied into the mods folder. Close the game and try again.",
            ));
        }
        changed = true;
    }

    if let Ok(entries) = std::fs::read_dir(&mods_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_stale_jar(&name) {
                continue;
            }
            let full = entry.path();
            if full == dest {
                continue;
            }
            let _ = std::fs::remove_file(full);
        }
    }

    Ok(SyncResult {
        path: dest.to_string_lossy().into_owned(),
        changed,
        sha256: hash,
    })
}

/// Removes every Drag Client jar from the instance mods folder.
pub fn remove(paths: &Paths, game_running: &AtomicBool) -> CoreResult<RemoveResult> {
    if game_running.load(Ordering::SeqCst) {
        return Err(CoreError::new(UNKNOWN, GAME_RUNNING_MESSAGE));
    }
    let mods_dir = paths.mods();
    let mut removed = Vec::new();
    let Ok(entries) = std::fs::read_dir(&mods_dir) else {
        return Ok(RemoveResult {
            dir: mods_dir.to_string_lossy().into_owned(),
            removed,
        });
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_stale_jar(&name) {
            continue;
        }
        match std::fs::remove_file(entry.path()) {
            Ok(_) => removed.push(name),
            Err(error) => {
                return Err(CoreError::new(
                    UNKNOWN,
                    format!("The Drag Client jar \"{name}\" could not be removed. Close Minecraft and try again. ({error})"),
                ));
            }
        }
    }
    Ok(RemoveResult {
        dir: mods_dir.to_string_lossy().into_owned(),
        removed,
    })
}

/// Deletes the installed Drag Client jar and copies the bundled jar again.
pub async fn reinstall(paths: &Paths, jar_path: &str, game_running: &AtomicBool) -> CoreResult<SyncResult> {
    if game_running.load(Ordering::SeqCst) {
        return Err(CoreError::new(UNKNOWN, GAME_RUNNING_MESSAGE));
    }
    if jar_path.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "No Drag Client jar was selected. Choose a jar in Settings first.",
        ));
    }
    remove(paths, game_running)?;
    sync(paths, jar_path).await
}

pub fn profile_name(name: &str) -> CoreResult<String> {
    let text = name.trim();
    if text.is_empty()
        || text == "."
        || text == ".."
        || text.chars().any(|c| "\\/:*?\"<>|".contains(c))
    {
        return Err(CoreError::new(UNKNOWN, format!("Invalid profile name \"{name}\".")));
    }
    Ok(text.to_string())
}

/// Active profile from client.json. Falls back to "default", like the game.
pub fn active_profile(paths: &Paths) -> String {
    let file = paths.client_data().join("client.json");
    let Some(data) = util::read_json(&file) else {
        return "default".to_string();
    };
    data.get("profile")
        .and_then(|v| v.as_str())
        .and_then(|name| profile_name(name).ok())
        .unwrap_or_else(|| "default".to_string())
}

pub fn profile_file(paths: &Paths, name: &str) -> CoreResult<std::path::PathBuf> {
    Ok(paths
        .client_data()
        .join("profiles")
        .join(format!("{}.json", profile_name(name)?)))
}

struct ProfileFile {
    name: String,
    file: std::path::PathBuf,
    data: Value,
}

/// Reads the active profile for writing. A malformed file is moved aside instead
/// of losing the user's other modules and settings.
fn read_profile_for_write(paths: &Paths, log: &Option<LogFn>) -> CoreResult<ProfileFile> {
    let name = active_profile(paths);
    let file = profile_file(paths, &name)?;
    let text = match std::fs::read_to_string(&file) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => {
            return Err(CoreError::new(
                UNKNOWN,
                format!("The profile \"{name}\" could not be read. Close the game and try again. ({error})"),
            ));
        }
    };
    let Some(text) = text else {
        return Ok(ProfileFile {
            name,
            file,
            data: json!({ "version": 1, "modules": {} }),
        });
    };
    let mut data = serde_json::from_str::<Value>(&text).ok();
    if !data.as_ref().map(|v| v.is_object()).unwrap_or(false) {
        let backup = format!("{}.corrupt-{}", file.display(), util::now_ms());
        let _ = std::fs::copy(&file, &backup);
        if let Some(callback) = log {
            callback(format!(
                "[core] Profile \"{name}\" was damaged. Saved a copy at {backup} and started a new one."
            ));
        }
        data = Some(json!({ "version": 1, "modules": {} }));
    }
    let mut data = data.unwrap();
    if !data.get("modules").map(|v| v.is_object()).unwrap_or(false) {
        data["modules"] = json!({});
    }
    Ok(ProfileFile { name, file, data })
}

fn public_entry(module: &Value, profile: &Value) -> Value {
    let id = module.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let category = module.get("category").and_then(|v| v.as_str()).unwrap_or("");
    let toggleable = module.get("toggleable").and_then(|v| v.as_bool()).unwrap_or(true);
    let saved = profile.get("modules").and_then(|m| m.get(id));
    let enabled = if category == "client" || !toggleable {
        true
    } else {
        saved
            .and_then(|s| s.get("enabled"))
            .and_then(|v| v.as_bool())
            .unwrap_or_else(|| module.get("defaultEnabled").and_then(|v| v.as_bool()).unwrap_or(false))
    };
    json!({
        "id": id,
        "name": module.get("name").cloned().unwrap_or(Value::Null),
        "description": module.get("description").cloned().unwrap_or(Value::Null),
        "category": category,
        "enabled": enabled,
    })
}

/// Reads the active profile without changing anything; bad files look empty.
fn read_profile(paths: &Paths) -> Value {
    let Ok(file) = profile_file(paths, &active_profile(paths)) else {
        return json!({ "modules": {} });
    };
    let Some(data) = util::read_json(&file) else {
        return json!({ "modules": {} });
    };
    if !data.is_object() {
        return json!({ "modules": {} });
    }
    if !data.get("modules").map(|v| v.is_object()).unwrap_or(false) {
        return json!({ "modules": {} });
    }
    data
}

/// Modules and their saved on/off state, merged with the catalogue defaults.
pub fn list(paths: &Paths) -> CoreResult<Vec<Value>> {
    let entry = catalog()?;
    let profile = read_profile(paths);
    let modules = entry.get("modules").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    Ok(modules.iter().map(|module| public_entry(module, &profile)).collect())
}

/// Turns one module on or off in the active profile. Every other module and every
/// other key in the profile is kept. Refuses while the game is running.
pub fn toggle(
    paths: &Paths,
    id: &str,
    enabled: bool,
    game_running: &AtomicBool,
    log: &Option<LogFn>,
) -> CoreResult<Vec<Value>> {
    if game_running.load(Ordering::SeqCst) {
        return Err(CoreError::new(UNKNOWN, GAME_RUNNING_MESSAGE));
    }
    let entry = catalog()?;
    let Some(module) = entry
        .get("modules")
        .and_then(|v| v.as_array())
        .and_then(|list| list.iter().find(|m| m.get("id").and_then(|v| v.as_str()) == Some(id)))
        .cloned()
    else {
        return Err(CoreError::new(UNKNOWN, format!("There is no module called \"{id}\".")));
    };
    let category = module.get("category").and_then(|v| v.as_str()).unwrap_or("");
    let toggleable = module.get("toggleable").and_then(|v| v.as_bool()).unwrap_or(true);
    let name = module.get("name").and_then(|v| v.as_str()).unwrap_or(id);
    if category == "client" || !toggleable {
        return Err(CoreError::new(
            UNKNOWN,
            format!("\"{name}\" holds the client settings and cannot be turned off."),
        ));
    }

    let mut profile = read_profile_for_write(paths, log)?;
    let modules = profile.data["modules"].as_object_mut().unwrap();
    let mut next = match modules.get(id) {
        Some(Value::Object(map)) => map.clone(),
        _ => serde_json::Map::new(),
    };
    next.insert("enabled".to_string(), Value::Bool(enabled));
    modules.insert(id.to_string(), Value::Object(next));
    util::write_json_atomic(&profile.file, &profile.data).map_err(|error| {
        CoreError::new(
            UNKNOWN,
            format!(
                "The module could not be saved in profile \"{}\". Close the game and try again. ({error})",
                profile.name
            ),
        )
    })?;
    list(paths)
}
