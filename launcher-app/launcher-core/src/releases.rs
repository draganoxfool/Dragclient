//! Helpers for launcher releases: version comparison, asset selection and checksums.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

static CHECKSUM_LINE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^([a-f0-9]{64})\s+\*?(.+)$").unwrap());

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedVersion {
    pub core: [u64; 3],
    pub pre: Vec<String>,
}

/// Parses `1.2.3`, `v1.2`, `1.2.3-beta.1+meta`. Returns None on bad input.
pub fn parse_version(value: &str) -> Option<ParsedVersion> {
    let text = value.trim().trim_start_matches(['v', 'V']);
    let text = text.split('+').next().unwrap_or(text);
    let (core_part, pre_part) = match text.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (text, None),
    };
    let parts: Vec<&str> = core_part.split('.').collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    let mut core = [0u64; 3];
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() || !part.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        core[index] = part.parse().ok()?;
    }
    let pre = match pre_part {
        Some(pre) if !pre.is_empty() => pre.split('.').map(|s| s.to_string()).collect(),
        Some(_) => return None,
        None => Vec::new(),
    };
    Some(ParsedVersion { core, pre })
}

fn compare_identifiers(a: &str, b: &str) -> i32 {
    let a_number = !a.is_empty() && a.chars().all(|c| c.is_ascii_digit());
    let b_number = !b.is_empty() && b.chars().all(|c| c.is_ascii_digit());
    if a_number && b_number {
        let left: i64 = a.parse().unwrap_or(0);
        let right: i64 = b.parse().unwrap_or(0);
        return (left - right).signum() as i32;
    }
    if a_number {
        return -1;
    }
    if b_number {
        return 1;
    }
    match a.cmp(b) {
        std::cmp::Ordering::Less => -1,
        std::cmp::Ordering::Greater => 1,
        std::cmp::Ordering::Equal => 0,
    }
}

pub fn compare_versions(a: &ParsedVersion, b: &ParsedVersion) -> i32 {
    for index in 0..3 {
        if a.core[index] != b.core[index] {
            return if a.core[index] > b.core[index] { 1 } else { -1 };
        }
    }
    if a.pre.is_empty() && b.pre.is_empty() {
        return 0;
    }
    if a.pre.is_empty() {
        return 1;
    }
    if b.pre.is_empty() {
        return -1;
    }
    let count = a.pre.len().max(b.pre.len());
    for index in 0..count {
        if index >= a.pre.len() {
            return -1;
        }
        if index >= b.pre.len() {
            return 1;
        }
        let diff = compare_identifiers(&a.pre[index], &b.pre[index]);
        if diff != 0 {
            return if diff > 0 { 1 } else { -1 };
        }
    }
    0
}

pub fn is_newer_version(remote: &str, local: &str) -> bool {
    match (parse_version(remote), parse_version(local)) {
        (Some(a), Some(b)) => compare_versions(&a, &b) > 0,
        _ => false,
    }
}

fn asset_named<'a>(release: &'a Value, predicate: impl Fn(&str) -> bool) -> Option<&'a Value> {
    let assets = release.get("assets")?.as_array()?;
    assets.iter().find(|asset| {
        asset
            .get("name")
            .and_then(|v| v.as_str())
            .map(&predicate)
            .unwrap_or(false)
    })
}

pub fn installer_asset(release: &Value) -> Option<&Value> {
    asset_named(release, |name| {
        let lower = name.to_lowercase();
        if !lower.ends_with(".exe") || lower.contains("portable") {
            return false;
        }
        // Electron 1.x names: Drag-Client-Setup-<ver>.exe
        // Tauri 2.x names: Drag.Client_<ver>_x64-setup.exe
        (lower.starts_with("drag-client-setup-") && lower.contains("setup"))
            || ((lower.starts_with("drag.client_") || lower.starts_with("drag client_"))
                && lower.contains("setup"))
    })
}

pub fn checksums_asset(release: &Value) -> Option<&Value> {
    asset_named(release, |name| name.eq_ignore_ascii_case("SHA256SUMS.txt"))
}

pub fn parse_checksums(text: &str) -> HashMap<String, String> {
    let mut sums = HashMap::new();
    for raw in text.lines() {
        let line = raw.trim();
        let Some(caps) = CHECKSUM_LINE.captures(line) else {
            continue;
        };
        let hash = caps[1].to_lowercase();
        let full = caps[2].trim();
        let name = full.split(['/', '\\']).next_back().unwrap_or(full).trim();
        if !name.is_empty() {
            sums.insert(name.to_string(), hash);
        }
    }
    sums
}
