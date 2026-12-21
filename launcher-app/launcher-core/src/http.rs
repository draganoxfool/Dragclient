use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use reqwest::header::RANGE;
use reqwest::{Client, Method, Response};
use serde_json::Value;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::errors::{CoreError, CoreResult, HASH_MISMATCH, NETWORK};
use crate::util;

pub fn version() -> String {
    for key in ["DRAGCLIENT_VERSION", "GITHUB_REF_NAME"] {
        if let Ok(raw) = std::env::var(key) {
            if let Some(clean) = normalize_tag(&raw) {
                return clean;
            }
        }
    }
    env!("CARGO_PKG_VERSION").to_string()
}

fn normalize_tag(raw: &str) -> Option<String> {
    let text = raw
        .trim()
        .strip_prefix("refs/tags/")
        .unwrap_or(raw.trim())
        .trim_start_matches(['v', 'V']);
    let parts: Vec<&str> = text.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    if parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())) {
        Some(text.to_string())
    } else {
        None
    }
}

pub fn user_agent() -> String {
    format!("DragClientLauncher/{}", version())
}

pub const DEFAULT_TIMEOUT_MS: u64 = 5 * 60 * 1000;

fn client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .connect_timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new())
    })
}

pub fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .unwrap_or_else(|| url.to_string())
}

pub fn network_error(url: &str, detail: &str) -> CoreError {
    let suffix = if detail.is_empty() {
        String::new()
    } else {
        format!(": {detail}")
    };
    CoreError::new(
        NETWORK,
        format!(
            "Could not reach {}{}. Check your internet connection and try again.",
            host_of(url),
            suffix
        ),
    )
}

#[derive(Clone)]
pub struct RequestOpts {
    pub method: Method,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub retries: u32,
    pub timeout_ms: u64,
    pub user_agent: String,
}

impl Default for RequestOpts {
    fn default() -> Self {
        Self {
            method: Method::GET,
            headers: Vec::new(),
            body: None,
            retries: 3,
            timeout_ms: DEFAULT_TIMEOUT_MS,
            user_agent: user_agent(),
        }
    }
}

impl RequestOpts {
    pub fn get() -> Self {
        Self::default()
    }

    pub fn header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }

    pub fn body(mut self, body: String) -> Self {
        self.body = Some(body);
        self
    }

    pub fn method(mut self, method: Method) -> Self {
        self.method = method;
        self
    }

    pub fn retries(mut self, retries: u32) -> Self {
        self.retries = retries;
        self
    }

    pub fn timeout_ms(mut self, timeout_ms: u64) -> Self {
        self.timeout_ms = timeout_ms;
        self
    }

    pub fn user_agent(mut self, user_agent: &str) -> Self {
        self.user_agent = user_agent.to_string();
        self
    }
}

/// Sends a request, retrying transient failures (transport errors and 5xx).
pub async fn request(url: &str, opts: RequestOpts) -> CoreResult<Response> {
    let retries = opts.retries.max(1);
    let mut last: Option<String> = None;
    for attempt in 0..retries {
        let mut builder = client()
            .request(opts.method.clone(), url)
            .timeout(Duration::from_millis(opts.timeout_ms))
            .header("User-Agent", &opts.user_agent);
        for (name, value) in &opts.headers {
            builder = builder.header(name.as_str(), value.as_str());
        }
        if let Some(body) = &opts.body {
            builder = builder.body(body.clone());
        }
        match builder.send().await {
            Ok(response) => {
                if response.status().as_u16() >= 500 && attempt + 1 < retries {
                    last = Some(format!("HTTP {}", response.status().as_u16()));
                    util::sleep_ms(400 * (attempt as u64 + 1)).await;
                    continue;
                }
                return Ok(response);
            }
            Err(error) => {
                last = Some(error.to_string());
                if attempt + 1 < retries {
                    util::sleep_ms(400 * (attempt as u64 + 1)).await;
                }
            }
        }
    }
    Err(network_error(url, last.as_deref().unwrap_or("")))
}

pub async fn get_json(url: &str) -> CoreResult<Value> {
    let response = request(url, RequestOpts::get()).await?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(network_error(url, &format!("HTTP {status}")));
    }
    let text = response
        .text()
        .await
        .map_err(|e| network_error(url, &e.to_string()))?;
    serde_json::from_str(&text).map_err(|_| network_error(url, "the server returned invalid JSON"))
}

pub async fn post_form(url: &str, form: &[(&str, String)], retries: u32) -> CoreResult<Response> {
    let body = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(form.iter().map(|(k, v)| (*k, v.as_str())))
        .finish();
    let opts = RequestOpts::default()
        .method(Method::POST)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .body(body)
        .retries(retries);
    request(url, opts).await
}

pub async fn post_json(url: &str, value: &Value, retries: u32) -> CoreResult<Response> {
    let opts = RequestOpts::default()
        .method(Method::POST)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(value.to_string())
        .retries(retries);
    request(url, opts).await
}

pub async fn response_json(response: Response) -> Value {
    match response.text().await {
        Ok(text) if !text.is_empty() => serde_json::from_str(&text).unwrap_or_else(|_| Value::Object(Default::default())),
        _ => Value::Object(Default::default()),
    }
}

pub fn is_valid(file: &Path, sha1: Option<&str>, size: u64) -> bool {
    if !util::exists(file) {
        return false;
    }
    if size > 0 && util::size_of(file) != size as i64 {
        return false;
    }
    match sha1 {
        None => util::size_of(file) > 0,
        Some(expected) => match util::sha1_file(file) {
            Ok(actual) => actual.eq_ignore_ascii_case(expected),
            Err(_) => false,
        },
    }
}

fn backoff(attempt: u32) -> u64 {
    let base = std::cmp::min(4000u64, 400u64.saturating_mul(1u64 << attempt.min(10)));
    let jitter = (util::now_ms() as u64).wrapping_mul(2654435761) % 200;
    base + jitter
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DownloadResult {
    pub path: String,
    pub skipped: bool,
    pub size: u64,
}

/// Downloads `url` to `dest`, verifying SHA-1 when supplied.
///
/// - Valid files are skipped (safe to call on every launch).
/// - An interrupted `.part` is resumed with a Range request when possible.
/// - Retries network failures with backoff; a bad hash is HASH_MISMATCH.
pub async fn download(
    url: &str,
    dest: &Path,
    sha1: Option<&str>,
    size: u64,
    retries: u32,
) -> CoreResult<DownloadResult> {
    let expected = sha1.map(|s| s.to_lowercase());
    if is_valid(dest, expected.as_deref(), size) {
        return Ok(DownloadResult {
            path: dest.to_string_lossy().into_owned(),
            skipped: true,
            size: util::size_of(dest).max(0) as u64,
        });
    }
    if let Some(parent) = dest.parent() {
        util::mkdirp(parent);
    }
    let part = PathBuf::from(format!("{}.part", dest.display()));
    let retries = retries.max(1);
    let mut last_error = String::new();

    for attempt in 0..retries {
        let mut start: u64 = 0;
        if size > 0 && util::exists(&part) {
            let current = util::size_of(&part);
            if current > 0 && (current as u64) < size {
                start = current as u64;
            } else if current >= size as i64 {
                let _ = std::fs::remove_file(&part);
            }
        }

        let mut opts = RequestOpts::get().retries(1);
        if start > 0 {
            opts = opts.header(RANGE.as_str(), &format!("bytes={start}-"));
        }
        let response = match request(url, opts).await {
            Ok(response) => response,
            Err(error) => {
                last_error = error.message;
                if attempt + 1 < retries {
                    util::sleep_ms(backoff(attempt)).await;
                }
                continue;
            }
        };
        let status = response.status().as_u16();
        if status == 416 {
            let _ = std::fs::remove_file(&part);
            last_error = "HTTP 416 (range not satisfiable)".to_string();
            continue;
        }
        if status != 200 && status != 206 {
            last_error = format!("HTTP {status}");
            if (400..500).contains(&status) {
                break;
            }
            if attempt + 1 < retries {
                util::sleep_ms(backoff(attempt)).await;
            }
            continue;
        }
        if start > 0 && status != 206 {
            // Server ignored Range: restart from zero.
            start = 0;
        }

        let bytes = match response.bytes().await {
            Ok(bytes) => bytes,
            Err(error) => {
                last_error = error.to_string();
                if attempt + 1 < retries {
                    util::sleep_ms(backoff(attempt)).await;
                }
                continue;
            }
        };

        let mut data = if start > 0 {
            std::fs::read(&part).unwrap_or_default()
        } else {
            Vec::new()
        };
        if start > 0 && data.len() as u64 != start {
            start = 0;
            data.clear();
        }
        data.extend_from_slice(&bytes);
        if let Err(error) = std::fs::write(&part, &data) {
            last_error = error.to_string();
            if attempt + 1 < retries {
                util::sleep_ms(backoff(attempt)).await;
            }
            continue;
        }

        let written = data.len() as u64;
        if size > 0 && written != size {
            last_error = format!("expected {size} bytes, got {written}");
            let _ = std::fs::remove_file(&part);
            if attempt + 1 < retries {
                util::sleep_ms(backoff(attempt)).await;
            }
            continue;
        }

        let actual = util::sha1_bytes(&data);
        if let Some(expected) = &expected {
            if &actual != expected {
                let _ = std::fs::remove_file(&part);
                return Err(CoreError::new(
                    HASH_MISMATCH,
                    format!(
                        "A downloaded file from {} was corrupt (checksum mismatch). Delete it and try again.",
                        host_of(url)
                    ),
                ));
            }
        }

        if std::fs::rename(&part, dest).is_err() {
            // Windows occasionally refuses replacing an existing file opened by another process.
            if util::exists(dest) {
                let _ = std::fs::remove_file(dest);
                std::fs::rename(&part, dest).map_err(|e| network_error(url, &e.to_string()))?;
            } else {
                return Err(network_error(url, "the file could not be saved"));
            }
        }
        return Ok(DownloadResult {
            path: dest.to_string_lossy().into_owned(),
            skipped: false,
            size: written,
        });
    }

    Err(network_error(url, &last_error))
}

/// Runs `worker(item)` over `items` with a fixed concurrency limit. The first
/// error aborts scheduling and returns it. `on_progress(done, total)` is called
/// after every successful item.
pub async fn run_pool<T, R, F, Fut>(
    items: Vec<T>,
    limit: usize,
    worker: F,
    on_progress: Option<Arc<dyn Fn(usize, usize) + Send + Sync>>,
) -> CoreResult<Vec<R>>
where
    T: Send + 'static,
    R: Send + 'static,
    F: Fn(T) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = CoreResult<R>> + Send + 'static,
{
    let total = items.len();
    if total == 0 {
        return Ok(Vec::new());
    }
    let workers = limit.max(1).min(total);
    let semaphore = Arc::new(Semaphore::new(workers));
    let mut set: JoinSet<Result<(usize, R), (usize, CoreError)>> = JoinSet::new();
    for (index, item) in items.into_iter().enumerate() {
        let semaphore = semaphore.clone();
        let future = worker(item);
        set.spawn(async move {
            let _permit = semaphore.acquire_owned().await;
            match future.await {
                Ok(value) => Ok((index, value)),
                Err(error) => Err((index, error)),
            }
        });
    }
    let mut results: Vec<Option<R>> = (0..total).map(|_| None).collect();
    let mut done = 0usize;
    while let Some(joined) = set.join_next().await {
        match joined {
            Ok(Ok((index, value))) => {
                results[index] = Some(value);
                done += 1;
                if let Some(callback) = &on_progress {
                    callback(done, total);
                }
            }
            Ok(Err((_, error))) => {
                set.abort_all();
                return Err(error);
            }
            Err(error) => {
                set.abort_all();
                return Err(CoreError::new(
                    "UNKNOWN",
                    format!("A download task failed: {error}"),
                ));
            }
        }
    }
    Ok(results.into_iter().map(|r| r.unwrap_or_else(|| unreachable!())).collect())
}
