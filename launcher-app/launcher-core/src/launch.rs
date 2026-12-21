use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, LazyLock, Mutex};

use chrono::TimeZone;
use regex::Regex;
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;

use crate::errors::{CoreError, CoreResult, UNKNOWN};
use crate::events::LogFn;
use crate::fabric::LoaderInstall;
use crate::http::version;
use crate::paths::Paths;
use crate::util;

const MAX_LOG_BYTES: u64 = 8 * 1024 * 1024;

static VAR_PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\$\{([a-zA-Z_]+)\}").unwrap());
static EVENT_ATTR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(logger|timestamp|level|thread)="([^"]*)""#).unwrap());
static CDATA: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)<log4j:(Message|Throwable)><!\[CDATA\[(.*?)]]></log4j:(Message|Throwable)>").unwrap()
});

pub struct LaunchAccount {
    pub name: String,
    pub uuid: String,
    pub access_token: String,
    pub kind: String,
}

pub fn substitute(value: &str, vars: &HashMap<String, String>) -> String {
    VAR_PATTERN
        .replace_all(value, |caps: &regex::Captures| {
            let key = &caps[1];
            match vars.get(key) {
                Some(replacement) => replacement.clone(),
                None => caps[0].to_string(),
            }
        })
        .into_owned()
}

pub fn expand(list: &[Value], vars: &HashMap<String, String>, features: &HashMap<String, bool>) -> Vec<String> {
    let mut out = Vec::new();
    for item in list {
        match item {
            Value::String(text) => out.push(substitute(text, vars)),
            Value::Object(map) => {
                let mut matched = true;
                if let Some(rules) = map.get("rules").and_then(|v| v.as_array()) {
                    if !rules.is_empty() {
                        let mut result = false;
                        for rule in rules {
                            let mut ok = true;
                            if let Some(os) = rule.get("os") {
                                if let Some(name) = os.get("name").and_then(|v| v.as_str()) {
                                    if name != util::os_name() {
                                        ok = false;
                                    }
                                }
                                if ok {
                                    if let Some(arch) = os.get("arch").and_then(|v| v.as_str()) {
                                        let actual = util::arch_name();
                                        ok = if arch == "x86" {
                                            actual == "x86"
                                        } else {
                                            actual == arch
                                        };
                                    }
                                }
                            }
                            if ok {
                                if let Some(feature_map) = rule.get("features").and_then(|v| v.as_object()) {
                                    for (key, value) in feature_map {
                                        let have = features.get(key).copied().unwrap_or(false);
                                        if have != value.as_bool().unwrap_or(false) {
                                            ok = false;
                                        }
                                    }
                                }
                            }
                            if ok {
                                result = rule.get("action").and_then(|v| v.as_str()) == Some("allow");
                            }
                        }
                        matched = result;
                    }
                }
                if !matched {
                    continue;
                }
                match map.get("value") {
                    Some(Value::Array(values)) => {
                        for value in values {
                            if let Some(text) = value.as_str() {
                                out.push(substitute(text, vars));
                            }
                        }
                    }
                    Some(Value::String(text)) => out.push(substitute(text, vars)),
                    _ => {}
                }
            }
            _ => {}
        }
    }
    out
}

/// group:artifact[:classifier] of a libraries/<path> file, for de-duplication.
pub fn artifact_key(file: &Path, libraries_dir: &Path) -> String {
    let relative = match file.strip_prefix(libraries_dir) {
        Ok(rel) => rel.to_string_lossy().replace('\\', "/"),
        Err(_) => return file.to_string_lossy().into_owned(),
    };
    let parts: Vec<&str> = relative.split('/').collect();
    if parts.len() < 4 {
        return relative;
    }
    let version = parts[parts.len() - 2];
    let artifact = parts[parts.len() - 3];
    let group = parts[..parts.len() - 3].join(".");
    let base = parts[parts.len() - 1].trim_end_matches(".jar");
    let prefix = format!("{artifact}-{version}-");
    let classifier = base.strip_prefix(&prefix).unwrap_or("");
    if classifier.is_empty() {
        format!("{group}:{artifact}")
    } else {
        format!("{group}:{artifact}:{classifier}")
    }
}

pub fn merge_classpath(
    loader_libraries: &[PathBuf],
    vanilla_libraries: &[PathBuf],
    client_jar: Option<&Path>,
    libraries_dir: &Path,
) -> Vec<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    let mut merged = Vec::new();
    for file in loader_libraries.iter().chain(vanilla_libraries.iter()) {
        let key = artifact_key(file, libraries_dir);
        if seen.insert(key) {
            merged.push(file.clone());
        }
    }
    if let Some(client_jar) = client_jar {
        merged.push(client_jar.to_path_buf());
    }
    merged
}

pub struct BuildContext<'a> {
    pub version_json: &'a Value,
    pub loader: Option<&'a LoaderInstall>,
    pub client_jar: Option<&'a Path>,
    pub vanilla_classpath: &'a [PathBuf],
    pub natives_dir: &'a Path,
    pub assets_root: &'a Path,
    pub assets_index: &'a str,
    pub game_dir: &'a Path,
    pub client_data: &'a Path,
    pub java_path: &'a str,
    pub memory_mb: u32,
    pub account: &'a LaunchAccount,
    pub logging_arg: Option<&'a str>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub extra_jvm_args: &'a [String],
}

pub struct BuiltCommand {
    pub command: Vec<String>,
    pub java_path: String,
    pub jvm_args: Vec<String>,
    pub game_args: Vec<String>,
    pub main_class: String,
    pub classpath: Vec<PathBuf>,
    pub cwd: PathBuf,
    pub memory_mb: u32,
}

pub fn build_command(ctx: &BuildContext<'_>, paths: &Paths) -> CoreResult<BuiltCommand> {
    let json = ctx.version_json;
    let libraries_dir = paths.libraries();
    let game_dir = ctx.game_dir.to_path_buf();
    let client_data = ctx.client_data.to_path_buf();
    let natives_dir = ctx.natives_dir.to_path_buf();
    let assets_root = ctx.assets_root.to_path_buf();
    let assets_index = if ctx.assets_index.is_empty() {
        json.get("assets")
            .and_then(|v| v.as_str())
            .or_else(|| json.get("id").and_then(|v| v.as_str()))
            .unwrap_or("1.8.9")
            .to_string()
    } else {
        ctx.assets_index.to_string()
    };
    let memory_mb = ctx.memory_mb.max(512);
    let loader_libraries: Vec<PathBuf> = ctx
        .loader
        .map(|loader| loader.libraries.clone())
        .unwrap_or_default();
    let classpath = merge_classpath(&loader_libraries, ctx.vanilla_classpath, ctx.client_jar, &libraries_dir);
    let cp = classpath
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join(";");
    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let cp = cp.replace(';', sep);

    let mut vars: HashMap<String, String> = HashMap::new();
    let mut set = |key: &str, value: String| {
        vars.insert(key.to_string(), value);
    };
    set("auth_player_name", ctx.account.name.clone());
    set(
        "version_name",
        json.get("id").and_then(|v| v.as_str()).unwrap_or("1.8.9").to_string(),
    );
    set("game_directory", game_dir.to_string_lossy().into_owned());
    set("assets_root", assets_root.to_string_lossy().into_owned());
    set("game_assets", assets_root.to_string_lossy().into_owned());
    set("assets_index_name", assets_index);
    set("auth_uuid", util::undash_uuid(&ctx.account.uuid));
    set("auth_access_token", ctx.account.access_token.clone());
    set("auth_session", ctx.account.access_token.clone());
    set(
        "user_type",
        if ctx.account.kind == "microsoft" { "msa" } else { "legacy" }.to_string(),
    );
    set("version_type", "Drag Client".to_string());
    set("user_properties", "{}".to_string());
    set("natives_directory", natives_dir.to_string_lossy().into_owned());
    set("launcher_name", "dragclient-launcher".to_string());
    set("launcher_version", version());
    set("classpath", cp.clone());
    set("classpath_separator", sep.to_string());
    set("library_directory", libraries_dir.to_string_lossy().into_owned());
    set("clientid", String::new());
    set("auth_xuid", String::new());
    set("resolution_width", ctx.width.unwrap_or(854).to_string());
    set("resolution_height", ctx.height.unwrap_or(480).to_string());

    let mut features = crate::versions::default_features();
    let custom_resolution = ctx.width.is_some() && ctx.height.is_some();
    features.insert("has_custom_resolution".to_string(), custom_resolution);

    let mut jvm_args = vec![
        format!("-Xmx{memory_mb}M"),
        format!("-Xms{}M", memory_mb.min(1024)),
        "-XX:+UnlockExperimentalVMOptions".to_string(),
        "-XX:+UseG1GC".to_string(),
        "-XX:G1NewSizePercent=20".to_string(),
        "-XX:G1ReservePercent=20".to_string(),
        "-XX:MaxGCPauseMillis=50".to_string(),
        "-XX:G1HeapRegionSize=32M".to_string(),
        format!("-Djava.library.path={}", natives_dir.display()),
        "-Dfile.encoding=UTF-8".to_string(),
        format!("-Ddragclient.dataDir={}", client_data.display()),
        format!("-Dcoolclient.dataDir={}", client_data.display()),
    ];
    if let Some(logging_arg) = ctx.logging_arg {
        jvm_args.push(logging_arg.to_string());
    }

    let mut json_jvm: Vec<String> = Vec::new();
    if let Some(list) = json.pointer("/arguments/jvm").and_then(|v| v.as_array()) {
        json_jvm = expand(list, &vars, &features);
        jvm_args.extend(json_jvm.clone());
    }
    let has_classpath = json_jvm.iter().any(|arg| arg == "-cp" || arg == "-classpath") || json_jvm.iter().any(|arg| arg == &cp);
    if !has_classpath {
        jvm_args.push("-cp".to_string());
        jvm_args.push(cp);
    }
    if let Some(loader) = ctx.loader {
        jvm_args.extend(expand(&loader.jvm_args, &vars, &features));
    }
    for extra in ctx.extra_jvm_args {
        jvm_args.push(extra.clone());
    }

    let mut game_args: Vec<String> = Vec::new();
    if let Some(list) = json.pointer("/arguments/game").and_then(|v| v.as_array()) {
        game_args = expand(list, &vars, &features);
    } else if let Some(text) = json.get("minecraftArguments").and_then(|v| v.as_str()) {
        game_args = text
            .split_whitespace()
            .map(|arg| substitute(arg, &vars))
            .collect();
    }
    if let Some(loader) = ctx.loader {
        game_args.extend(expand(&loader.game_args, &vars, &features));
    }

    let main_class = ctx
        .loader
        .map(|loader| loader.main_class.clone())
        .filter(|s| !s.is_empty())
        .or_else(|| json.get("mainClass").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .unwrap_or_else(|| "net.minecraft.client.main.Main".to_string());
    let java_path = if ctx.java_path.is_empty() {
        "java".to_string()
    } else {
        ctx.java_path.to_string()
    };
    let mut command = vec![java_path.clone()];
    command.extend(jvm_args.clone());
    command.push(main_class.clone());
    command.extend(game_args.clone());

    Ok(BuiltCommand {
        command,
        java_path,
        jvm_args,
        game_args,
        main_class,
        classpath,
        cwd: game_dir,
        memory_mb,
    })
}

/// Replaces every occurrence of a secret with asterisks.
pub fn redact_text(text: &str, secrets: &[&str]) -> String {
    let mut output = text.to_string();
    for secret in secrets {
        if secret.len() < 4 {
            continue;
        }
        output = output.replace(secret, "********");
    }
    output
}

/// Args with the session token masked; safe to write to launcher.log.
pub fn redact_args(args: &[String], token: Option<&str>) -> Vec<String> {
    let secrets: Vec<&str> = match token {
        Some(token) if !token.is_empty() && token != "0" => vec![token],
        _ => Vec::new(),
    };
    args.iter().map(|arg| redact_text(arg, &secrets)).collect()
}

/// Turns 1.8.9's XMLLayout events into readable one-or-more-line messages.
pub fn format_event(xml: &str) -> String {
    let mut attrs: HashMap<String, String> = HashMap::new();
    for caps in EVENT_ATTR.captures_iter(xml) {
        attrs.insert(caps[1].to_string(), caps[2].to_string());
    }
    let mut prefix = String::new();
    if let Some(timestamp) = attrs.get("timestamp").and_then(|t| t.parse::<i64>().ok()) {
        if let Some(date) = chrono::Local.timestamp_millis_opt(timestamp).single() {
            prefix.push_str(&format!("[{}] ", date.format("%H:%M:%S")));
        }
    }
    prefix.push_str(&format!(
        "[{}/{}] ",
        attrs.get("thread").cloned().unwrap_or_else(|| "?".to_string()),
        attrs.get("level").cloned().unwrap_or_else(|| "INFO".to_string())
    ));
    if let Some(logger) = attrs.get("logger") {
        let short = logger.rsplit('.').next().unwrap_or(logger);
        prefix.push_str(&format!("({short}) "));
    }
    let messages: Vec<String> = CDATA
        .captures_iter(xml)
        .map(|caps| caps[2].trim().to_string())
        .collect();
    if messages.is_empty() {
        return prefix.trim().to_string();
    }
    messages
        .into_iter()
        .map(|message| format!("{prefix}{message}"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn rotate_log(file: &Path) {
    if let Ok(meta) = fs::metadata(file) {
        if meta.len() > MAX_LOG_BYTES {
            let backup = PathBuf::from(format!("{}.1", file.display()));
            let _ = fs::remove_file(&backup);
            let _ = fs::rename(file, &backup);
        }
    }
}

pub struct LogWriter {
    file: fs::File,
    on_log: Option<LogFn>,
    secrets: Vec<String>,
    pending: String,
    event: Option<Vec<String>>,
}

impl LogWriter {
    pub fn new(file: &Path, on_log: Option<LogFn>, secrets: &[&str]) -> Self {
        if let Some(parent) = file.parent() {
            util::mkdirp(parent);
        }
        rotate_log(file);
        let handle = OpenOptions::new()
            .create(true)
            .append(true)
            .open(file)
            .unwrap_or_else(|_| {
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(crate::paths::temp_dir().join("dragclient-game.log"))
                    .expect("log file")
            });
        Self {
            file: handle,
            on_log,
            secrets: secrets
                .iter()
                .filter(|s| !s.is_empty() && **s != "0")
                .map(|s| s.to_string())
                .collect(),
            pending: String::new(),
            event: None,
        }
    }

    fn emit(&mut self, line: &str) {
        if line.is_empty() {
            return;
        }
        let secret_refs: Vec<&str> = self.secrets.iter().map(|s| s.as_str()).collect();
        let safe = redact_text(line, &secret_refs);
        let _ = writeln!(self.file, "{safe}");
        if let Some(callback) = &self.on_log {
            callback(safe);
        }
    }

    fn handle_line(&mut self, line: &str) {
        let trimmed = line.trim();
        if self.event.is_none() && trimmed.starts_with("<log4j:Event") {
            self.event = Some(Vec::new());
        }
        if let Some(event) = self.event.as_mut() {
            event.push(line.to_string());
            if line.contains("</log4j:Event>") {
                let joined = event.join("\n");
                self.event = None;
                let formatted = format_event(&joined);
                for part in formatted.split('\n') {
                    self.emit(part);
                }
            }
            return;
        }
        self.emit(line);
    }

    pub fn write_chunk(&mut self, text: &str) {
        self.pending.push_str(text);
        while let Some(index) = self.pending.find('\n') {
            let line = self.pending[..index].trim_end_matches('\r').to_string();
            self.pending.drain(..index + 1);
            self.handle_line(&line);
        }
    }

    pub fn close(&mut self) {
        if !self.pending.is_empty() {
            let line = self.pending.trim_end_matches('\r').to_string();
            self.pending.clear();
            self.handle_line(&line);
        }
        let _ = self.file.flush();
    }
}

pub struct LaunchGameOptions {
    pub java_path: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub client_data: PathBuf,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub on_log: Option<LogFn>,
}

pub struct GameHandle {
    pub pid: Option<u32>,
    pub exit: oneshot::Receiver<std::io::Result<std::process::ExitStatus>>,
}

async fn read_stream<R: tokio::io::AsyncRead + Unpin>(stream: R, writer: Arc<Mutex<LogWriter>>) {
    let mut reader = BufReader::new(stream);
    let mut buf: Vec<u8> = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let text = String::from_utf8_lossy(&buf);
                if let Ok(mut guard) = writer.lock() {
                    guard.write_chunk(&text);
                }
            }
        }
    }
}

/// Spawns the game with piped output, streams stdout/stderr to the instance log
/// and returns a handle whose `exit` receiver resolves when Java stops.
pub async fn launch_game(paths: &Paths, opts: LaunchGameOptions) -> CoreResult<GameHandle> {
    let game_dir = opts.cwd.clone();
    util::mkdirp(&game_dir);
    util::mkdirp(&game_dir.join("mods"));
    util::mkdirp(&game_dir.join("logs"));
    util::mkdirp(&opts.client_data);

    let secrets: Vec<&str> = [
        opts.access_token.as_deref().unwrap_or(""),
        opts.refresh_token.as_deref().unwrap_or(""),
    ]
    .into_iter()
    .filter(|s| !s.is_empty())
    .collect();
    let writer = Arc::new(Mutex::new(LogWriter::new(&paths.game_log(), opts.on_log.clone(), &secrets)));

    let mut command = Command::new(&opts.java_path);
    command
        .args(&opts.args)
        .current_dir(&game_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|error| {
        CoreError::new(
            UNKNOWN,
            format!("Minecraft could not start. Could not start Java: {error}"),
        )
    })?;
    let pid = child.id();
    let out_task = child.stdout.take().map(|stream| {
        let writer = writer.clone();
        tokio::spawn(read_stream(stream, writer))
    });
    let err_task = child.stderr.take().map(|stream| {
        let writer = writer.clone();
        tokio::spawn(read_stream(stream, writer))
    });
    let (tx, rx) = oneshot::channel();
    tokio::spawn(async move {
        let status = child.wait().await;
        if let Some(task) = out_task {
            let _ = task.await;
        }
        if let Some(task) = err_task {
            let _ = task.await;
        }
        if let Ok(mut guard) = writer.lock() {
            guard.close();
        }
        let _ = tx.send(status);
    });
    Ok(GameHandle { pid, exit: rx })
}
