use std::fs;
use std::path::{Path, PathBuf};

use crate::util;

/// All filesystem locations used by the core, derived from one data folder.
#[derive(Clone, Debug)]
pub struct Paths {
    pub data_dir: PathBuf,
}

pub fn default_data_dir() -> PathBuf {
    if cfg!(target_os = "windows") {
        let app_data = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home_dir().join("AppData").join("Roaming"));
        app_data.join(".dragclient")
    } else if cfg!(target_os = "macos") {
        home_dir().join("Library").join("Application Support").join("dragclient")
    } else {
        home_dir().join(".dragclient")
    }
}

pub fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn temp_dir() -> PathBuf {
    std::env::var_os("TEMP")
        .or_else(|| std::env::var_os("TMP"))
        .or_else(|| std::env::var_os("TMPDIR"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
}

/// Prefer the new client data folder, keep using a legacy one until it is migrated.
pub fn resolve_client_data(instance: &Path) -> PathBuf {
    let modern = instance.join("dragclient");
    let legacy = instance.join("coolclient");
    if modern.exists() {
        return modern;
    }
    if legacy.exists() {
        return legacy;
    }
    modern
}

impl Paths {
    pub fn new(data_dir: impl Into<PathBuf>) -> Self {
        let data_dir = data_dir.into();
        util::mkdirp(&data_dir);
        Self { data_dir }
    }

    fn join(&self, parts: &[&str]) -> PathBuf {
        let mut path = self.data_dir.clone();
        for part in parts {
            path.push(part);
        }
        path
    }

    pub fn launcher_config(&self) -> PathBuf {
        self.join(&["launcher.json"])
    }
    pub fn accounts(&self) -> PathBuf {
        self.join(&["accounts.json"])
    }
    pub fn skin_cache(&self) -> PathBuf {
        self.join(&["skin-cache"])
    }
    pub fn runtime(&self) -> PathBuf {
        self.join(&["runtime"])
    }
    pub fn versions(&self) -> PathBuf {
        self.join(&["versions"])
    }
    pub fn libraries(&self) -> PathBuf {
        self.join(&["libraries"])
    }
    pub fn assets(&self) -> PathBuf {
        self.join(&["assets"])
    }
    pub fn instances(&self) -> PathBuf {
        self.join(&["instances"])
    }
    pub fn instance(&self) -> PathBuf {
        self.join(&["instances", "1.8.9"])
    }
    pub fn mods(&self) -> PathBuf {
        self.instance().join("mods")
    }
    pub fn instance_logs(&self) -> PathBuf {
        self.instance().join("logs")
    }
    pub fn game_log(&self) -> PathBuf {
        self.instance_logs().join("launcher.log")
    }
    pub fn client_data(&self) -> PathBuf {
        resolve_client_data(&self.instance())
    }
    pub fn natives(&self) -> PathBuf {
        self.join(&["versions", "1.8.9", "natives"])
    }
    pub fn version_dir(&self, id: &str) -> PathBuf {
        self.versions().join(id)
    }
    pub fn libraries_dir(&self) -> PathBuf {
        self.libraries()
    }

    /// Moves an old `<instance>/coolclient` folder to `<instance>/dragclient` once.
    pub fn migrate_legacy_client_data(&self) -> bool {
        let instance = self.instance();
        let modern = instance.join("dragclient");
        let legacy = instance.join("coolclient");
        if modern.exists() || !legacy.exists() {
            return false;
        }
        if fs::rename(&legacy, &modern).is_err() {
            util::mkdirp(&modern);
            for name in [
                "profiles",
                "client.json",
                "cosmetics.json",
                "cosmetics",
                "waypoints.json",
                "skyboxes",
            ] {
                let source = legacy.join(name);
                if source.exists() {
                    util::copy_tree(&source, &modern.join(name));
                }
            }
        }
        true
    }
}
