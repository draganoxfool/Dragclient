pub mod accounts;
pub mod auth;
pub mod cosmetics;
pub mod crypto;
pub mod errors;
pub mod events;
pub mod external_mods;
pub mod fabric;
pub mod http;
pub mod java;
pub mod launch;
pub mod mods;
pub mod paths;
pub mod releases;
pub mod skin;
pub mod util;
pub mod versions;
pub mod zip;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde_json::Value;

use crate::accounts::{AccountStore, LaunchAccount};
use crate::crypto::TokenCrypto;
use crate::errors::{as_core_error, CoreError, CoreResult, UNKNOWN};
use crate::events::{report_progress, LogFn, ProgressFn, StatusEvent, StatusFn};
use crate::fabric::LoaderInstall;
use crate::launch::{build_command, launch_game, redact_args, BuildContext, LaunchAccount as CmdAccount, LaunchGameOptions};
#[allow(unused_imports)]
use crate::accounts::LaunchAccount as _LaunchAccount;
use crate::paths::Paths;
use crate::versions::VanillaInstall;

pub const VERSION: &str = "1.8.9";

#[derive(Clone)]
pub struct Core {
    pub paths: Paths,
    pub crypto: Option<Arc<dyn TokenCrypto>>,
    pub game_running: Arc<AtomicBool>,
    pub log: LogFn,
}

#[derive(Clone, Default)]
pub struct InstallOptions {
    pub version: String,
    pub java_path: Option<String>,
    pub asset_concurrency: usize,
    pub on_progress: Option<ProgressFn>,
}

pub struct Installed {
    pub version: String,
    pub java_path: PathBuf,
    pub java_component: String,
    pub client_jar: PathBuf,
    pub main_class: String,
    pub loader_version: String,
    pub libraries: usize,
    pub assets_index: String,
    pub vanilla: VanillaInstall,
    pub loader: LoaderInstall,
}

#[derive(Clone, Default)]
pub struct PlayOptions {
    pub account_id: Option<String>,
    pub app_id: Option<String>,
    pub java_path: Option<String>,
    pub mod_jar_path: Option<String>,
    pub memory_mb: Option<u32>,
    pub dry_run: bool,
    pub asset_concurrency: usize,
    pub jvm_args: Vec<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub on_progress: Option<ProgressFn>,
    pub on_status: Option<StatusFn>,
    pub on_log: Option<LogFn>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PlayOutcome {
    pub pid: Option<u32>,
    pub command: Vec<String>,
    #[serde(skip_serializing)]
    pub raw_command: Vec<String>,
    pub java_path: String,
    pub main_class: String,
    pub memory_mb: u32,
    pub dry_run: bool,
}

impl Core {
    pub fn new(data_dir: impl Into<PathBuf>, crypto: Option<Arc<dyn TokenCrypto>>, log: LogFn) -> Self {
        Self {
            paths: Paths::new(data_dir),
            crypto,
            game_running: Arc::new(AtomicBool::new(false)),
            log,
        }
    }

    pub fn log_line(&self, line: impl AsRef<str>) {
        (self.log)(line.as_ref().to_string());
    }

    pub fn store(&self) -> AccountStore {
        AccountStore::load(&self.paths, self.crypto.clone())
    }

    fn emit_status(on_status: &Option<StatusFn>, state: &str, text: impl Into<String>) {
        if let Some(callback) = on_status {
            callback(StatusEvent {
                state: state.to_string(),
                text: text.into(),
            });
        }
    }

    pub async fn install(&self, options: InstallOptions) -> CoreResult<Installed> {
        let version = if options.version.is_empty() {
            VERSION.to_string()
        } else {
            options.version.clone()
        };
        if version != VERSION {
            return Err(CoreError::new(
                UNKNOWN,
                format!("Drag Client only supports Minecraft {VERSION}; {version} is not implemented."),
            ));
        }
        let vanilla =
            versions::install_vanilla(&self.paths, &version, &options.on_progress, options.asset_concurrency).await?;
        let component = vanilla
            .json
            .pointer("/javaVersion/component")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("jre-legacy")
            .to_string();
        let java_path = java::ensure_java(
            &self.paths,
            options.java_path.as_deref(),
            &component,
            &options.on_progress,
        )
        .await?;
        let loader = fabric::install_loader(&self.paths, &version, &options.on_progress).await?;
        Ok(Installed {
            version,
            java_path,
            java_component: component,
            client_jar: vanilla.client_jar.clone(),
            main_class: loader.main_class.clone(),
            loader_version: loader.loader_version.clone(),
            libraries: loader.libraries.len() + vanilla.classpath.len(),
            assets_index: vanilla.asset_index.clone(),
            vanilla,
            loader,
        })
    }

    pub async fn play(&self, options: PlayOptions) -> CoreResult<PlayOutcome> {
        let status = options.on_status.clone();
        let report = options.on_progress.clone();
        let result = self.play_inner(&options).await;
        match result {
            Ok(outcome) => Ok(outcome),
            Err(error) => {
                let _ = external_mods::restore(&self.paths);
                let message = error.message.clone();
                Self::emit_status(&status, "error", message);
                Err(error)
            }
        }
        .map(|outcome| {
            let _ = report;
            outcome
        })
    }

    async fn play_inner(&self, options: &PlayOptions) -> CoreResult<PlayOutcome> {
        let status = options.on_status.clone();
        let report = options.on_progress.clone();
        let version = VERSION.to_string();

        self.paths.migrate_legacy_client_data();
        Self::emit_status(&status, "installing", format!("Preparing Minecraft {version}"));

        let store = self.store();
        let selected: LaunchAccount = match options.account_id.as_deref() {
            Some(requested) if !requested.is_empty() => store.get_for_launch(requested)?,
            _ => {
                let active = store.active().ok_or_else(|| {
                    CoreError::new(
                        UNKNOWN,
                        "No account is selected. Add an offline account or sign in with Microsoft first.",
                    )
                })?;
                store.get_for_launch(&active.id)?
            }
        };
        let mut selected = selected;

        if selected.kind == "microsoft" {
            let remaining = selected.expires_at - util::now_ms();
            if selected.expires_at <= 0 || remaining < 5 * 60 * 1000 {
                let app_id = options
                    .app_id
                    .clone()
                    .filter(|a| !a.is_empty())
                    .or_else(|| selected.app_id.clone())
                    .unwrap_or_default();
                report_progress(&report, "launch", 0.0, "Refreshing Microsoft session");
                let refresh_token = selected.refresh_token.clone().unwrap_or_default();
                let refreshed = auth::refresh_microsoft(&app_id, &refresh_token).await?;
                let mut store = self.store();
                store.update_tokens(
                    &selected.id,
                    &refreshed.tokens,
                    if app_id.is_empty() { None } else { Some(app_id.as_str()) },
                )?;
                selected.access_token = Some(refreshed.tokens.access_token.clone());
                selected.refresh_token = refreshed
                    .tokens
                    .refresh_token
                    .clone()
                    .or(selected.refresh_token.clone());
                selected.expires_at = refreshed.tokens.expires_at;
                selected.name = refreshed.account.name.clone();
                selected.uuid = refreshed.account.uuid.clone();
            }
        }

        let installed = self
            .install(InstallOptions {
                version: version.clone(),
                java_path: options.java_path.clone(),
                asset_concurrency: options.asset_concurrency,
                on_progress: report.clone(),
            })
            .await?;

        if let Some(jar) = options.mod_jar_path.as_deref().filter(|j| !j.is_empty()) {
            report_progress(&report, "mod", 0.0, "Syncing Drag Client jar");
            mods::sync(&self.paths, jar).await?;
            report_progress(&report, "mod", 100.0, "Drag Client jar ready");
        }

        // Safe mode moves optional third-party jars aside; restore() runs on exit.
        if !options.dry_run {
            external_mods::prepare_launch(&self.paths, &Some(self.log.clone()))?;
        }

        let memory_mb = options.memory_mb.unwrap_or(3072).max(512);
        let cmd_account = CmdAccount {
            name: selected.name.clone(),
            uuid: selected.uuid.clone(),
            access_token: selected
                .access_token
                .clone()
                .unwrap_or_else(|| "0".to_string()),
            kind: selected.kind.clone(),
        };
        let client_data = self.paths.client_data();
        let instance = self.paths.instance();
        let ctx = BuildContext {
            version_json: &installed.vanilla.json,
            loader: Some(&installed.loader),
            client_jar: Some(&installed.vanilla.client_jar),
            vanilla_classpath: &installed.vanilla.classpath,
            natives_dir: &installed.vanilla.natives_dir,
            assets_root: &installed.vanilla.assets_root,
            assets_index: &installed.vanilla.asset_index,
            game_dir: &instance,
            client_data: &client_data,
            java_path: &installed.java_path.to_string_lossy(),
            memory_mb,
            account: &cmd_account,
            logging_arg: installed.vanilla.logging_arg.as_deref(),
            width: options.width,
            height: options.height,
            extra_jvm_args: &options.jvm_args,
        };
        let built = build_command(&ctx, &self.paths)?;
        let shown = redact_args(&built.command, selected.access_token.as_deref());
        if !options.dry_run {
            self.log_line(format!("[core] {}", shown.join(" ")));
        }

        if options.dry_run {
            Self::emit_status(&status, "idle", "Dry run complete");
            return Ok(PlayOutcome {
                pid: None,
                command: shown,
                raw_command: built.command,
                java_path: installed.java_path.to_string_lossy().into_owned(),
                main_class: built.main_class,
                memory_mb,
                dry_run: true,
            });
        }

        Self::emit_status(&status, "launching", format!("Launching Minecraft {version}"));
        report_progress(&report, "launch", 0.0, "Starting Minecraft");
        let mut args = built.jvm_args.clone();
        args.push(built.main_class.clone());
        args.extend(built.game_args.clone());
        let handle = launch_game(
            &self.paths,
            LaunchGameOptions {
                java_path: built.java_path.clone(),
                args,
                cwd: built.cwd.clone(),
                client_data: client_data.clone(),
                access_token: selected.access_token.clone(),
                refresh_token: selected.refresh_token.clone(),
                on_log: options.on_log.clone(),
            },
        )
        .await?;

        self.game_running.store(true, Ordering::SeqCst);
        report_progress(&report, "launch", 100.0, "Minecraft is running");
        Self::emit_status(&status, "playing", format!("Minecraft {version} is running"));

        let core = self.clone();
        let exit_status = status.clone();
        let pid = handle.pid;
        tokio::spawn(async move {
            let result = handle.exit.await;
            core.game_running.store(false, Ordering::SeqCst);
            external_mods::restore(&core.paths);
            match result {
                Ok(Ok(exit)) => {
                    let code = exit.code();
                    if code == Some(0) || code.is_none() {
                        Core::emit_status(&exit_status, "idle", "Minecraft closed");
                    } else {
                        Core::emit_status(
                            &exit_status,
                            "error",
                            format!(
                                "Minecraft closed unexpectedly (exit code {}).",
                                code.unwrap_or(-1)
                            ),
                        );
                    }
                }
                Ok(Err(error)) => {
                    Core::emit_status(&exit_status, "error", format!("Minecraft closed unexpectedly ({error})."));
                }
                Err(_) => {
                    Core::emit_status(&exit_status, "error", "Minecraft closed unexpectedly.");
                }
            }
        });

        Ok(PlayOutcome {
            pid,
            command: shown,
            raw_command: built.command,
            java_path: installed.java_path.to_string_lossy().into_owned(),
            main_class: built.main_class,
            memory_mb,
            dry_run: false,
        })
    }
}

pub fn value_to_strings(value: &Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(|v| v.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|item| item.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

#[allow(dead_code)]
fn _keep_error(error: &dyn std::fmt::Display) -> CoreError {
    as_core_error(error, UNKNOWN, "Something went wrong.")
}
