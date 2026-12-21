use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::Value;

use crate::errors::{CoreError, CoreResult, JAVA_MISSING, UNKNOWN};
use crate::events::{report_progress, ProgressFn};
use crate::http;
use crate::paths::Paths;
use crate::util;

pub const RUNTIME_INDEX: &str = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

pub fn executable_candidates(root: &Path) -> Vec<PathBuf> {
    if cfg!(target_os = "windows") {
        vec![root.join("bin").join("javaw.exe"), root.join("bin").join("java.exe")]
    } else if cfg!(target_os = "macos") {
        vec![
            root.join("jre.bundle").join("Contents").join("Home").join("bin").join("java"),
            root.join("Contents").join("Home").join("bin").join("java"),
            root.join("bin").join("java"),
        ]
    } else {
        vec![root.join("bin").join("java")]
    }
}

pub fn find_executable(root: &Path) -> Option<PathBuf> {
    executable_candidates(root)
        .into_iter()
        .find(|candidate| util::exists(candidate))
}

/// Returns a Java 8 executable. An explicit `java_path` wins; otherwise Mojang's
/// official `jre-legacy` runtime is downloaded into <dataDir>/runtime.
pub async fn ensure_java(
    paths: &Paths,
    java_path: Option<&str>,
    component: &str,
    on_progress: &Option<ProgressFn>,
) -> CoreResult<PathBuf> {
    if let Some(java_path) = java_path.filter(|p| !p.is_empty()) {
        let candidate = PathBuf::from(java_path);
        if util::exists(&candidate) {
            return Ok(candidate);
        }
        return Err(CoreError::new(
            JAVA_MISSING,
            format!(
                "Java was not found at \"{}\". Fix the Java path in Settings, or clear it to let Drag Client download Java 8.",
                candidate.display()
            ),
        ));
    }

    let component = if component.is_empty() { "jre-legacy" } else { component };
    let root = paths.runtime().join(component);
    let marker = root.join(".dragclient-complete");

    let existing = find_executable(&root);
    if let Some(existing) = existing {
        if util::exists(&marker) {
            return Ok(existing);
        }
        let _ = std::fs::remove_file(&marker);
    }

    let result = download_runtime(paths, component, &root, &marker, on_progress).await;
    match result {
        Ok(exe) => Ok(exe),
        Err(error) if error.code == JAVA_MISSING => Err(error),
        Err(error) => Err(CoreError::new(
            JAVA_MISSING,
            format!(
                "Java 8 is required for Minecraft 1.8.9, but it could not be downloaded. {} Install Java 8 and set its path in Settings, or try again.",
                error.message
            ),
        )),
    }
}

async fn download_runtime(
    paths: &Paths,
    component: &str,
    root: &Path,
    marker: &Path,
    on_progress: &Option<ProgressFn>,
) -> CoreResult<PathBuf> {
    let _ = paths;
    report_progress(on_progress, "java", 0.0, "Downloading Java 8 for Minecraft 1.8.9");
    let all = http::get_json(RUNTIME_INDEX).await?;
    let platform = util::platform_key();
    let entries = all
        .get(platform)
        .and_then(|p| p.get(component))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if entries.is_empty() {
        return Err(CoreError::new(
            JAVA_MISSING,
            format!(
                "Mojang does not offer a Java 8 runtime for this system ({platform}). Install Java 8 and set its path in Settings."
            ),
        ));
    }

    let manifest_info = &entries[0]["manifest"];
    let manifest_url = manifest_info
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if manifest_url.is_empty() {
        return Err(CoreError::new(
            JAVA_MISSING,
            "Mojang's Java runtime manifest could not be read. Try again, or set a Java 8 path in Settings.",
        ));
    }
    let manifest_file = root.join(".dragclient-runtime.json");
    http::download(
        manifest_url,
        &manifest_file,
        manifest_info.get("sha1").and_then(|v| v.as_str()),
        manifest_info.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
        3,
    )
    .await?;
    let manifest = util::read_json(&manifest_file).ok_or_else(|| {
        CoreError::new(
            JAVA_MISSING,
            "Mojang's Java runtime manifest could not be read. Try again, or set a Java 8 path in Settings.",
        )
    })?;
    let files = manifest
        .get("files")
        .and_then(|v| v.as_object())
        .ok_or_else(|| {
            CoreError::new(
                JAVA_MISSING,
                "Mojang's Java runtime manifest could not be read. Try again, or set a Java 8 path in Settings.",
            )
        })?;

    util::mkdirp(root);
    struct Task {
        url: String,
        dest: PathBuf,
        sha1: Option<String>,
        size: u64,
    }
    let mut tasks: Vec<Task> = Vec::new();
    for (name, entry) in files {
        let dest = root.join(name.replace('\\', "/"));
        let kind = entry.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if kind == "directory" {
            util::mkdirp(&dest);
        } else if kind == "file" {
            let raw = &entry["downloads"]["raw"];
            let raw = if raw.is_object() { raw } else { &entry["downloads"]["raw"] };
            let url = raw.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if url.is_empty() {
                continue;
            }
            tasks.push(Task {
                url: url.to_string(),
                dest,
                sha1: raw.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string()),
                size: raw.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
            });
        }
        // "link" entries are a macOS/Linux optimisation; files are present anyway.
    }

    let count = tasks.len();
    report_progress(on_progress, "java", 5.0, format!("Downloading Java 8 ({count} files)"));
    let progress = on_progress.clone();
    let result = http::run_pool(
        tasks,
        8,
        move |task| async move {
            http::download(&task.url, &task.dest, task.sha1.as_deref(), task.size, 3)
                .await
                .map(|_| ())
        },
        Some(Arc::new(move |done, total| {
            report_progress(
                &progress,
                "java",
                5.0 + (done as f64 / total as f64) * 90.0,
                format!("Java 8 {done}/{total}"),
            );
        })),
    )
    .await;
    if let Err(error) = result {
        return Err(CoreError::new(JAVA_MISSING, error.message));
    }

    let Some(exe) = find_executable(root) else {
        return Err(CoreError::new(
            JAVA_MISSING,
            "Java 8 downloaded but its executable is missing. Delete the runtime folder and try again, or set a Java path in Settings.",
        ));
    };
    let _ = std::fs::write(marker, format!("{component}\n"));
    report_progress(on_progress, "java", 100.0, "Java 8 ready");
    Ok(exe)
}

#[allow(dead_code)]
fn _keep_value(_: Value) {}
