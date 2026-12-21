use std::path::PathBuf;
use std::sync::Arc;

use serde_json::Value;

use crate::errors::{CoreError, CoreResult, NETWORK, UNKNOWN};
use crate::events::{report_progress, ProgressFn};
use crate::http;
use crate::paths::Paths;
use crate::util;
use crate::zip;

pub const META: &str = "https://meta.legacyfabric.net/v2/versions/loader";
pub const DEFAULT_LOADER: &str = "0.18.3";
const MIN_LOADER_MAJOR: u32 = 0;
const MIN_LOADER_MINOR: u32 = 16;

pub fn version_at_least(version: &str, major: u32, minor: u32) -> bool {
    let parts: Vec<u32> = version
        .split('.')
        .map(|part| part.parse::<u32>().unwrap_or(0))
        .collect();
    let first = parts.first().copied().unwrap_or(0);
    let second = parts.get(1).copied().unwrap_or(0);
    if first != major {
        return first > major;
    }
    second >= minor
}

pub async fn latest_stable_loader() -> CoreResult<Option<String>> {
    let list = http::get_json(&format!("{META}/1.8.9")).await?;
    let candidates: Vec<String> = list
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|entry| {
            let loader = entry.get("loader")?;
            let stable = loader.get("stable").and_then(|v| v.as_bool()).unwrap_or(false);
            let version = loader.get("version").and_then(|v| v.as_str())?;
            if stable && version_at_least(version, MIN_LOADER_MAJOR, MIN_LOADER_MINOR) {
                Some(version.to_string())
            } else {
                None
            }
        })
        .collect();
    Ok(candidates.into_iter().next())
}

async fn fetch_profile(
    paths: &Paths,
    version: &str,
    loader_version: &str,
    report: &Option<ProgressFn>,
) -> CoreResult<Value> {
    let cache = paths
        .versions()
        .join(format!("loader-{version}"))
        .join(format!("profile-{loader_version}.json"));
    let result: CoreResult<Value> = async {
        report_progress(report, "fabric", 10.0, format!("Reading Legacy Fabric {loader_version}"));
        let profile = http::get_json(&format!("{META}/{version}/{loader_version}/profile/json")).await?;
        let _ = util::write_json_atomic(&cache, &profile);
        Ok(profile)
    }
    .await;
    match result {
        Ok(profile) => Ok(profile),
        Err(error) => {
            if let Some(cached) = util::read_json(&cache) {
                if cached.get("mainClass").and_then(|v| v.as_str()).is_some() {
                    report_progress(report, "fabric", 50.0, format!("Using the saved Legacy Fabric {loader_version} profile"));
                    return Ok(cached);
                }
            }
            Err(error)
        }
    }
}

async fn resolve_profile(paths: &Paths, version: &str, report: &Option<ProgressFn>) -> CoreResult<Value> {
    let cache = paths
        .versions()
        .join(format!("loader-{version}"))
        .join(format!("profile-{DEFAULT_LOADER}.json"));
    if let Some(cached) = util::read_json(&cache) {
        if cached.get("mainClass").and_then(|v| v.as_str()).is_some() {
            report_progress(report, "fabric", 10.0, format!("Using the saved Legacy Fabric {DEFAULT_LOADER} profile"));
            return Ok(cached);
        }
    }
    match fetch_profile(paths, version, DEFAULT_LOADER, report).await {
        Ok(profile) => Ok(profile),
        Err(first_error) => {
            let latest = latest_stable_loader().await.ok().flatten();
            if let Some(latest) = latest.filter(|l| l != DEFAULT_LOADER) {
                if let Ok(profile) = fetch_profile(paths, version, &latest, report).await {
                    return Ok(profile);
                }
            }
            Err(first_error)
        }
    }
}

pub struct LoaderInstall {
    pub id: String,
    pub loader_version: String,
    pub main_class: String,
    pub libraries: Vec<PathBuf>,
    pub natives_dir: PathBuf,
    pub jvm_args: Vec<Value>,
    pub game_args: Vec<Value>,
}

/// Fetches the official Legacy Fabric profile for 1.8.9, downloads its
/// libraries and unpacks the patched LWJGL natives over the vanilla ones.
pub async fn install_loader(
    paths: &Paths,
    version: &str,
    report: &Option<ProgressFn>,
) -> CoreResult<LoaderInstall> {
    let profile = resolve_profile(paths, version, report).await.map_err(|error| {
        CoreError::new(
            NETWORK,
            format!(
                "Could not download the Legacy Fabric loader profile. Check your connection and try again. ({})",
                error.message
            ),
        )
    })?;
    let main_class = profile
        .get("mainClass")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            CoreError::new(UNKNOWN, "The Legacy Fabric loader profile is incomplete. Try installing again.")
        })?
        .to_string();

    struct Task {
        url: String,
        dest: PathBuf,
        sha1: Option<String>,
        size: u64,
    }
    struct NativeJar {
        file: PathBuf,
        exclude: Vec<String>,
    }
    let mut libraries: Vec<PathBuf> = Vec::new();
    let mut natives: Vec<NativeJar> = Vec::new();
    let mut tasks: Vec<Task> = Vec::new();

    for lib in profile.get("libraries").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
        let name = lib.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let repo = lib
            .get("url")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("https://maven.fabricmc.net/");
        let base = if repo.ends_with('/') {
            repo.to_string()
        } else {
            format!("{repo}/")
        };
        let sha1 = lib.get("sha1").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(|s| s.to_string());
        let size = lib.get("size").and_then(|v| v.as_u64()).unwrap_or(0);

        if let Some(natives_map) = lib.get("natives").and_then(|v| v.as_object()) {
            let Some(classifier) = natives_map.get(util::os_name()).and_then(|v| v.as_str()) else {
                continue;
            };
            let resolved = classifier.replace("${arch}", if cfg!(target_arch = "x86") { "32" } else { "64" });
            let relative = match util::maven_path(&format!("{name}:{resolved}")) {
                Ok(path) => path,
                Err(_) => continue,
            };
            let dest = paths.libraries().join(&relative);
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
            natives.push(NativeJar {
                file: dest.clone(),
                exclude,
            });
            tasks.push(Task {
                url: format!("{base}{relative}"),
                dest,
                sha1,
                size,
            });
            continue;
        }

        let Ok(relative) = util::maven_path(name) else {
            continue;
        };
        let dest = paths.libraries().join(&relative);
        libraries.push(dest.clone());
        tasks.push(Task {
            url: format!("{base}{relative}"),
            dest,
            sha1,
            size,
        });
    }

    if !tasks.is_empty() {
        let profile_id = profile.get("id").and_then(|v| v.as_str()).unwrap_or("");
        report_progress(report, "fabric", 20.0, format!("Downloading Legacy Fabric {profile_id}").trim().to_string());
        let progress = report.clone();
        http::run_pool(
            tasks,
            6,
            move |task| async move {
                http::download(&task.url, &task.dest, task.sha1.as_deref(), task.size, 3)
                    .await
                    .map(|_| ())
            },
            Some(Arc::new(move |done, total| {
                report_progress(
                    &progress,
                    "fabric",
                    20.0 + (done as f64 / total as f64) * 70.0,
                    format!("Legacy Fabric {done}/{total}"),
                );
            })),
        )
        .await?;
    }

    let natives_dir = paths.version_dir(version).join("natives");
    for native in &natives {
        if let Err(error) = zip::extract_zip_file(&native.file, &natives_dir, &native.exclude) {
            return Err(CoreError::new(
                UNKNOWN,
                format!(
                    "A Legacy Fabric native library could not be unpacked ({}). Delete the libraries folder and try again. ({error})",
                    util::file_name(&native.file)
                ),
            ));
        }
    }

    let args = profile.get("arguments").cloned().unwrap_or(Value::Null);
    let jvm_args = args.get("jvm").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let game_args = args.get("game").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    report_progress(report, "fabric", 100.0, "Legacy Fabric ready");
    let id = profile
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("fabric-loader-{DEFAULT_LOADER}-{version}"));
    let loader_version = id
        .strip_prefix("fabric-loader-")
        .unwrap_or(&id)
        .trim_end_matches(&format!("-{version}"))
        .to_string();
    Ok(LoaderInstall {
        id,
        loader_version,
        main_class,
        libraries,
        natives_dir,
        jvm_args,
        game_args,
    })
}
