use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use serde_json::Value;

use crate::errors::{CoreError, CoreResult, NETWORK, UNKNOWN};
use crate::events::{report_progress, ProgressFn};
use crate::http;
use crate::paths::Paths;
use crate::util;
use crate::zip;

pub const VERSION_MANIFEST: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
pub const RESOURCES: &str = "https://resources.download.minecraft.net/";

pub fn default_features() -> HashMap<String, bool> {
    let mut features = HashMap::new();
    for key in [
        "is_demo_user",
        "has_custom_resolution",
        "has_quick_plays_support",
        "is_quick_play_singleplayer",
        "is_quick_play_multiplayer",
        "is_quick_play_realms",
    ] {
        features.insert(key.to_string(), false);
    }
    features
}

fn feature(features: &HashMap<String, bool>, key: &str) -> bool {
    features.get(key).copied().unwrap_or(false)
}

pub fn rule_matches(rule: &Value, features: &HashMap<String, bool>) -> bool {
    if let Some(os) = rule.get("os").filter(|v| v.is_object()) {
        if let Some(name) = os.get("name").and_then(|v| v.as_str()) {
            if name != util::os_name() {
                return false;
            }
        }
        if let Some(arch) = os.get("arch").and_then(|v| v.as_str()) {
            let actual = util::arch_name();
            let matches = if arch == "x86" {
                actual == "x86"
            } else {
                actual == arch
            };
            if !matches {
                return false;
            }
        }
        if let Some(version) = os.get("version").and_then(|v| v.as_str()) {
            let ok = regex::Regex::new(version)
                .map(|re| re.is_match(util::os_name()))
                .unwrap_or(false);
            if !ok {
                return false;
            }
        }
    }
    if let Some(feature_map) = rule.get("features").and_then(|v| v.as_object()) {
        for (key, value) in feature_map {
            let have = feature(features, key);
            let want = value.as_bool().unwrap_or(false);
            if have != want {
                return false;
            }
        }
    }
    true
}

/// Evaluates Mojang's allow/disallow rule lists.
pub fn allowed(rules: Option<&Value>, features: &HashMap<String, bool>) -> bool {
    let Some(items) = rules.and_then(|v| v.as_array()) else {
        return true;
    };
    if items.is_empty() {
        return true;
    }
    let mut result = false;
    for rule in items {
        if rule_matches(rule, features) {
            result = rule.get("action").and_then(|v| v.as_str()) == Some("allow");
        }
    }
    result
}

pub fn native_classifier(lib: &Value) -> Option<String> {
    let value = lib.get("natives")?.get(util::os_name())?.as_str()?;
    Some(value.replace("${arch}", if cfg!(target_arch = "x86") { "32" } else { "64" }))
}

pub async fn version_json(paths: &Paths, id: &str, report: &Option<ProgressFn>) -> CoreResult<Value> {
    let cache = paths.version_dir(id).join(format!("{id}.json"));
    if let Some(cached) = util::read_json(&cache) {
        if cached.get("id").and_then(|v| v.as_str()) == Some(id) {
            report_progress(report, "manifest", 100.0, format!("Using the saved {id} version file"));
            return Ok(cached);
        }
    }

    report_progress(report, "manifest", 5.0, "Reading the Minecraft version list");
    let manifest = http::get_json(VERSION_MANIFEST).await?;
    let entry = manifest
        .get("versions")
        .and_then(|v| v.as_array())
        .and_then(|list| list.iter().find(|v| v.get("id").and_then(|i| i.as_str()) == Some(id)))
        .cloned()
        .ok_or_else(|| {
            CoreError::new(UNKNOWN, format!("Minecraft {id} is not in Mojang's version list."))
        })?;

    report_progress(report, "manifest", 40.0, format!("Downloading the {id} version file"));
    http::download(
        entry.get("url").and_then(|v| v.as_str()).unwrap_or(""),
        &cache,
        entry.get("sha1").and_then(|v| v.as_str()),
        entry.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
        3,
    )
    .await?;
    let json = util::read_json(&cache).filter(|j| j.get("id").and_then(|v| v.as_str()) == Some(id)).ok_or_else(|| {
        CoreError::new(UNKNOWN, format!("Mojang's {id} version file could not be read. Try again."))
    })?;
    report_progress(report, "manifest", 100.0, format!("{id} version file ready"));
    Ok(json)
}

pub struct VanillaInstall {
    pub id: String,
    pub json: Value,
    pub client_jar: PathBuf,
    pub classpath: Vec<PathBuf>,
    pub natives_dir: PathBuf,
    pub logging_arg: Option<String>,
    pub asset_index: String,
    pub assets_root: PathBuf,
    pub virtual_assets: bool,
}

struct DownloadTask {
    url: String,
    dest: PathBuf,
    sha1: Option<String>,
    size: u64,
}

struct NativeJar {
    file: PathBuf,
    exclude: Vec<String>,
}

/// Installs the vanilla client: version JSON, client jar, rule-filtered
/// libraries, natives (with extract.exclude), log config and assets.
pub async fn install_vanilla(
    paths: &Paths,
    id: &str,
    report: &Option<ProgressFn>,
    asset_concurrency: usize,
) -> CoreResult<VanillaInstall> {
    let json = version_json(paths, id, report).await?;
    let version_dir = paths.version_dir(id);
    util::mkdirp(&version_dir);

    let client = json.get("downloads").and_then(|d| d.get("client")).cloned().unwrap_or(Value::Null);
    let client_url = client.get("url").and_then(|v| v.as_str()).unwrap_or("");
    if client_url.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            format!("Mojang's {id} file has no client download."),
        ));
    }
    let client_jar = version_dir.join(format!("{id}.jar"));
    report_progress(report, "client", 0.0, "Downloading the Minecraft client");
    http::download(
        client_url,
        &client_jar,
        client.get("sha1").and_then(|v| v.as_str()),
        client.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
        3,
    )
    .await?;
    report_progress(report, "client", 100.0, "Minecraft client ready");

    // ------------------------------------------------------------- libraries
    let mut classpath: Vec<PathBuf> = Vec::new();
    let mut native_jars: Vec<NativeJar> = Vec::new();
    let mut downloads: Vec<DownloadTask> = Vec::new();
    let mut library_count = 0usize;
    let features = default_features();

    for lib in json.get("libraries").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
        if !allowed(lib.get("rules"), &features) {
            continue;
        }
        library_count += 1;
        let name = lib.get("name").and_then(|v| v.as_str()).unwrap_or("");
        if let Some(classifier_name) = native_classifier(&lib) {
            let classifier = lib
                .pointer(&format!("/downloads/classifiers/{classifier_name}"))
                .cloned()
                .unwrap_or(Value::Null);
            let url = classifier.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if !url.is_empty() {
                let relative = classifier
                    .get("path")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| util::maven_path(&format!("{name}:{classifier_name}")).ok())
                    .unwrap_or_default();
                let dest = paths.libraries().join(relative);
                let exclude = lib
                    .pointer("/extract/exclude")
                    .and_then(|v| v.as_array())
                    .map(|list| {
                        list.iter()
                            .filter_map(|v| v.as_str().map(|s| s.to_string()))
                            .collect::<Vec<_>>()
                    })
                    .filter(|list| !list.is_empty())
                    .unwrap_or_else(|| vec!["META-INF/".to_string()]);
                native_jars.push(NativeJar {
                    file: dest.clone(),
                    exclude,
                });
                downloads.push(DownloadTask {
                    url: url.to_string(),
                    dest,
                    sha1: classifier.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    size: classifier.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                });
            }
        }
        let artifact = lib.pointer("/downloads/artifact").cloned().unwrap_or(Value::Null);
        let url = artifact.get("url").and_then(|v| v.as_str()).unwrap_or("");
        if !url.is_empty() {
            let relative = artifact
                .get("path")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| util::maven_path(name).ok())
                .unwrap_or_default();
            let dest = paths.libraries().join(relative);
            classpath.push(dest.clone());
            downloads.push(DownloadTask {
                url: url.to_string(),
                dest,
                sha1: artifact.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string()),
                size: artifact.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
            });
        }
    }

    if !downloads.is_empty() {
        report_progress(report, "libraries", 0.0, format!("Downloading {library_count} libraries"));
        let progress = report.clone();
        http::run_pool(
            downloads,
            8,
            move |task| async move {
                http::download(&task.url, &task.dest, task.sha1.as_deref(), task.size, 3)
                    .await
                    .map(|_| ())
            },
            Some(Arc::new(move |done, total| {
                report_progress(
                    &progress,
                    "libraries",
                    (done as f64 / total as f64) * 100.0,
                    format!("Libraries {done}/{total}"),
                );
            })),
        )
        .await?;
        report_progress(report, "libraries", 100.0, "Libraries ready");
    } else {
        report_progress(report, "libraries", 100.0, "No libraries to download");
    }

    // --------------------------------------------------------------- logging
    let mut logging_arg: Option<String> = None;
    let logging = json.pointer("/logging/client").cloned().unwrap_or(Value::Null);
    let log_url = logging.pointer("/file/url").and_then(|v| v.as_str()).unwrap_or("");
    if !log_url.is_empty() {
        let log_id = logging
            .pointer("/file/id")
            .and_then(|v| v.as_str())
            .unwrap_or("client.xml");
        let dest = paths.assets().join("log_configs").join(log_id);
        http::download(
            log_url,
            &dest,
            logging.pointer("/file/sha1").and_then(|v| v.as_str()),
            logging.pointer("/file/size").and_then(|v| v.as_u64()).unwrap_or(0),
            3,
        )
        .await?;
        let argument = logging
            .get("argument")
            .and_then(|v| v.as_str())
            .unwrap_or("-Dlog4j.configurationFile=${path}");
        logging_arg = Some(argument.replace("${path}", &dest.to_string_lossy()));
    }

    // ---------------------------------------------------------------- assets
    let asset_index = json
        .get("assetIndex")
        .filter(|v| v.is_object())
        .cloned()
        .or_else(|| json.get("assets").filter(|v| v.is_object()).cloned())
        .unwrap_or(Value::Null);
    let index_id = asset_index
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(id)
        .to_string();
    let mut assets_root = paths.assets();
    let mut virtual_assets = false;
    let index_url = asset_index.get("url").and_then(|v| v.as_str()).unwrap_or("");
    if !index_url.is_empty() {
        let index_file = paths.assets().join("indexes").join(format!("{index_id}.json"));
        report_progress(report, "assets", 0.0, "Downloading the asset index");
        http::download(
            index_url,
            &index_file,
            asset_index.get("sha1").and_then(|v| v.as_str()),
            asset_index.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
            3,
        )
        .await?;
        let index = util::read_json(&index_file)
            .filter(|v| v.get("objects").map(|o| o.is_object()).unwrap_or(false))
            .ok_or_else(|| CoreError::new(NETWORK, "Minecraft's asset index could not be read. Try again."))?;
        virtual_assets = index
            .get("virtual")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || index
                .get("map_to_resources")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
        let virtual_dir = paths.assets().join("virtual").join(&index_id);
        if virtual_assets {
            assets_root = virtual_dir.clone();
        }

        struct AssetEntry {
            hash: String,
            size: u64,
            dest: PathBuf,
            names: Vec<String>,
        }
        let mut order: Vec<String> = Vec::new();
        let mut by_hash: HashMap<String, AssetEntry> = HashMap::new();
        let objects = index.get("objects").and_then(|v| v.as_object()).cloned().unwrap_or_default();
        let object_count = objects.len();
        for (name, object) in objects {
            let Some(hash) = object.get("hash").and_then(|v| v.as_str()).filter(|h| h.len() >= 2) else {
                continue;
            };
            let entry = by_hash.entry(hash.to_string()).or_insert_with(|| {
                order.push(hash.to_string());
                AssetEntry {
                    hash: hash.to_string(),
                    size: object.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                    dest: paths.assets().join("objects").join(&hash[0..2]).join(hash),
                    names: Vec::new(),
                }
            });
            entry.names.push(name);
        }
        let unique: Vec<AssetEntry> = order
            .into_iter()
            .filter_map(|hash| by_hash.remove(&hash))
            .collect();
        report_progress(report, "assets", 0.0, format!("Downloading {object_count} assets"));
        let progress = report.clone();
        let virtual_dir_for_work = virtual_dir.clone();
        http::run_pool(
            unique,
            if asset_concurrency == 0 { 16 } else { asset_concurrency },
            move |entry| {
                let virtual_dir = virtual_dir_for_work.clone();
                async move {
                    let url = format!("{RESOURCES}{}/{}", &entry.hash[0..2], entry.hash);
                    http::download(&url, &entry.dest, Some(&entry.hash), entry.size, 3).await?;
                    if virtual_assets {
                        for name in &entry.names {
                            let target = virtual_dir.join(name);
                            if util::size_of(&target) != entry.size as i64 {
                                if let Some(parent) = target.parent() {
                                    util::mkdirp(parent);
                                }
                                let _ = std::fs::copy(&entry.dest, &target);
                            }
                        }
                    }
                    Ok(())
                }
            },
            Some(Arc::new(move |done, total| {
                report_progress(
                    &progress,
                    "assets",
                    (done as f64 / total as f64) * 100.0,
                    format!("Assets {done}/{total}"),
                );
            })),
        )
        .await?;
        report_progress(report, "assets", 100.0, "Assets ready");
    } else {
        report_progress(report, "assets", 100.0, "This version has no assets");
    }

    // --------------------------------------------------------------- natives
    let natives_dir = version_dir.join("natives");
    util::delete_tree(&natives_dir);
    util::mkdirp(&natives_dir);
    for native in &native_jars {
        if let Err(error) = zip::extract_zip_file(&native.file, &natives_dir, &native.exclude) {
            return Err(CoreError::new(
                UNKNOWN,
                format!(
                    "A Minecraft native library could not be unpacked ({}). Delete the libraries folder and try again. ({error})",
                    util::file_name(&native.file)
                ),
            ));
        }
    }

    Ok(VanillaInstall {
        id: id.to_string(),
        json,
        client_jar,
        classpath,
        natives_dir,
        logging_arg,
        asset_index: index_id,
        assets_root,
        virtual_assets,
    })
}
