use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use md5::{Digest as Md5Digest, Md5};
use serde_json::Value;
use sha1::Sha1;
use sha2::Sha256;

pub fn hex(bytes: &[u8]) -> String {
    hex::encode(bytes)
}

pub fn sha1_bytes(bytes: &[u8]) -> String {
    let mut hash = Sha1::new();
    hash.update(bytes);
    hex::encode(hash.finalize())
}

pub fn sha256_bytes(bytes: &[u8]) -> String {
    let mut hash = Sha256::new();
    hash.update(bytes);
    hex::encode(hash.finalize())
}

pub fn sha1_file(file: &Path) -> std::io::Result<String> {
    Ok(sha1_bytes(&fs::read(file)?))
}

pub fn sha256_file(file: &Path) -> std::io::Result<String> {
    Ok(sha256_bytes(&fs::read(file)?))
}

pub fn exists(file: &Path) -> bool {
    file.is_file()
}

pub fn is_directory(dir: &Path) -> bool {
    dir.is_dir()
}

pub fn size_of(file: &Path) -> i64 {
    fs::metadata(file).map(|m| m.len() as i64).unwrap_or(-1)
}

pub fn mkdirp(dir: &Path) {
    let _ = fs::create_dir_all(dir);
}

pub fn read_json(file: &Path) -> Option<Value> {
    let text = fs::read_to_string(file).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn write_json_atomic(file: &Path, value: &Value) -> std::io::Result<()> {
    if let Some(parent) = file.parent() {
        mkdirp(parent);
    }
    let tmp = PathBuf::from(format!("{}.{}.tmp", file.display(), std::process::id()));
    let mut text = serde_json::to_string_pretty(value).unwrap_or_else(|_| "null".to_string());
    text.push('\n');
    fs::write(&tmp, text)?;
    fs::rename(&tmp, file)
}

pub fn delete_tree(target: &Path) {
    let meta = match fs::symlink_metadata(target) {
        Ok(meta) => meta,
        Err(_) => return,
    };
    if meta.is_dir() && !meta.file_type().is_symlink() {
        if let Ok(entries) = fs::read_dir(target) {
            for entry in entries.flatten() {
                delete_tree(&entry.path());
            }
        }
        let _ = fs::remove_dir(target);
    } else {
        let _ = fs::remove_file(target);
    }
}

pub fn copy_tree(source: &Path, dest: &Path) {
    if source.is_dir() {
        mkdirp(dest);
        if let Ok(entries) = fs::read_dir(source) {
            for entry in entries.flatten() {
                copy_tree(&entry.path(), &dest.join(entry.file_name()));
            }
        }
    } else if source.is_file() {
        if let Some(parent) = dest.parent() {
            mkdirp(parent);
        }
        let _ = fs::copy(source, dest);
    }
}

pub fn os_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

/// Normalises Rust's arches to the values Mojang's rules use.
pub fn arch_name() -> &'static str {
    match std::env::consts::ARCH {
        "x86" => "x86",
        "x86_64" => "x86_64",
        "aarch64" => "arm64",
        other => other,
    }
}

pub fn platform_key() -> &'static str {
    if cfg!(target_os = "windows") {
        if cfg!(target_arch = "aarch64") {
            "windows-arm64"
        } else if cfg!(target_arch = "x86") {
            "windows-x86"
        } else {
            "windows-x64"
        }
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            "mac-os-arm64"
        } else {
            "mac-os"
        }
    } else if cfg!(target_arch = "x86") {
        "linux-i386"
    } else {
        "linux"
    }
}

/// `group:artifact:version[:classifier]` -> relative Maven path.
pub fn maven_path(name: &str) -> Result<String, String> {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return Err(format!("Invalid Maven coordinate: {name}"));
    }
    let (group, artifact, version) = (parts[0], parts[1], parts[2]);
    let classifier = parts.get(3).copied().unwrap_or("");
    let file = if classifier.is_empty() {
        format!("{artifact}-{version}.jar")
    } else {
        format!("{artifact}-{version}-{classifier}.jar")
    };
    Ok(format!(
        "{}/{artifact}/{version}/{file}",
        group.replace('.', "/")
    ))
}

pub fn clamp_percent(value: f64) -> u32 {
    if !value.is_finite() {
        return 0;
    }
    value.round().clamp(0.0, 100.0) as u32
}

/// Same as the game's logger: a v3 UUID from "OfflinePlayer:<name>".
pub fn offline_uuid(name: &str) -> String {
    let mut hash = Md5::new();
    hash.update(format!("OfflinePlayer:{name}").as_bytes());
    let mut bytes: [u8; 16] = hash.finalize().into();
    bytes[6] = (bytes[6] & 0x0f) | 0x30;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let raw = hex::encode(bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &raw[0..8],
        &raw[8..12],
        &raw[12..16],
        &raw[16..20],
        &raw[20..]
    )
}

pub fn undash_uuid(uuid: &str) -> String {
    uuid.replace('-', "")
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub async fn sleep_ms(ms: u64) {
    tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
}

/// File name of a path, as a UTF-8 string.
pub fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub fn dash_uuid(raw: &str) -> String {
    let value = raw.replace('-', "").to_lowercase();
    if value.len() != 32 {
        return raw.to_string();
    }
    format!(
        "{}-{}-{}-{}-{}",
        &value[0..8],
        &value[8..12],
        &value[12..16],
        &value[16..20],
        &value[20..]
    )
}
