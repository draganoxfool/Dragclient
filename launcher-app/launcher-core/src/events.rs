use std::sync::Arc;

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProgressEvent {
    pub stage: String,
    pub percent: u32,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StatusEvent {
    pub state: String,
    pub text: String,
}

pub type ProgressFn = Arc<dyn Fn(ProgressEvent) + Send + Sync>;
pub type StatusFn = Arc<dyn Fn(StatusEvent) + Send + Sync>;
pub type LogFn = Arc<dyn Fn(String) + Send + Sync>;

pub fn report_progress(on_progress: &Option<ProgressFn>, stage: &str, percent: f64, text: impl Into<String>) {
    if let Some(callback) = on_progress {
        callback(ProgressEvent {
            stage: stage.to_string(),
            percent: crate::util::clamp_percent(percent),
            text: text.into(),
        });
    }
}
