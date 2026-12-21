//! User-ready error type shared by every core call.
//!
//! `message` is shown to the player as-is: it must say what failed and what to
//! do about it. `code` is one of the stable contract codes.

use std::fmt;

pub const NOT_APPROVED: &str = "NOT_APPROVED";
pub const NO_OWNERSHIP: &str = "NO_OWNERSHIP";
pub const AUTH_DECLINED: &str = "AUTH_DECLINED";
pub const AUTH_EXPIRED: &str = "AUTH_EXPIRED";
pub const NETWORK: &str = "NETWORK";
pub const HASH_MISMATCH: &str = "HASH_MISMATCH";
pub const JAVA_MISSING: &str = "JAVA_MISSING";
pub const UNKNOWN: &str = "UNKNOWN";

#[derive(Debug, Clone)]
pub struct CoreError {
    pub code: &'static str,
    pub message: String,
}

impl CoreError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for CoreError {}

pub type CoreResult<T> = Result<T, CoreError>;

/// Converts anything thrown by a dependency into a CoreError with a readable message.
pub fn as_core_error<E: fmt::Display>(error: E, fallback_code: &'static str, fallback_message: &str) -> CoreError {
    CoreError::new(fallback_code, format!("{fallback_message} ({error})"))
}
