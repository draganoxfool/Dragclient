use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;

use crate::util;

/// Extracts a ZIP file (store or deflate) to `dest_dir`.
///
/// `exclude` entries are path prefixes from the version JSON's `extract.exclude`
/// (usually "META-INF/"). Entries that would land outside `dest_dir` are skipped.
pub fn extract_zip_file(file: &Path, dest_dir: &Path, exclude: &[String]) -> Result<usize, String> {
    let bytes = fs::read(file).map_err(|e| e.to_string())?;
    extract_zip_bytes(&bytes, dest_dir, exclude)
}

pub fn extract_zip_bytes(bytes: &[u8], dest_dir: &Path, exclude: &[String]) -> Result<usize, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| "Not a ZIP archive".to_string())?;
    let root = dest_dir.to_path_buf();
    util::mkdirp(&root);
    let mut written = 0usize;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|e| e.to_string())?;
        let name = entry.name().replace('\\', "/");
        if name.is_empty() || name.ends_with('/') || entry.is_dir() {
            continue;
        }
        if exclude
            .iter()
            .any(|prefix| name == *prefix || name.starts_with(prefix.as_str()))
        {
            continue;
        }
        let Some(target) = entry.enclosed_name().map(|p| root.join(p)) else {
            // Zip-slip guard.
            continue;
        };
        if let Some(parent) = target.parent() {
            util::mkdirp(parent);
        }
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(|e| e.to_string())?;
        fs::write(&target, data).map_err(|e| e.to_string())?;
        written += 1;
    }
    Ok(written)
}
