//! Token encryption for stored Microsoft sessions.
//!
//! The AES key lives in the Windows Credential Manager (keyring crate). Tokens
//! are encrypted with XChaCha20-Poly1305 and stored as `nonce:ciphertext` hex.
//! Electron's safeStorage (DPAPI) uses a different format, so an account saved
//! by the old launcher must sign in again once.

use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand::RngCore;

const SERVICE: &str = "dev.dragclient.launcher";
const ACCOUNT: &str = "token-key";

pub trait TokenCrypto: Send + Sync {
    fn encrypt(&self, value: &str) -> Result<String, String>;
    fn decrypt(&self, value: &str) -> Result<String, String>;
}

pub struct KeyringCrypto;

#[cfg(windows)]
impl KeyringCrypto {
    fn key() -> Result<[u8; 32], String> {
        let entry = keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())?;
        if let Ok(stored) = entry.get_password() {
            if let Ok(bytes) = hex::decode(stored.trim()) {
                if bytes.len() == 32 {
                    let mut key = [0u8; 32];
                    key.copy_from_slice(&bytes);
                    return Ok(key);
                }
            }
        }
        let mut key = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut key);
        entry
            .set_password(&hex::encode(key))
            .map_err(|e| e.to_string())?;
        Ok(key)
    }
}

#[cfg(windows)]
impl TokenCrypto for KeyringCrypto {
    fn encrypt(&self, value: &str) -> Result<String, String> {
        let key = Self::key()?;
        let cipher = XChaCha20Poly1305::new((&key).into());
        let mut nonce = [0u8; 24];
        rand::thread_rng().fill_bytes(&mut nonce);
        let encrypted = cipher
            .encrypt(XNonce::from_slice(&nonce), value.as_bytes())
            .map_err(|e| e.to_string())?;
        Ok(format!("{}:{}", hex::encode(nonce), hex::encode(encrypted)))
    }

    fn decrypt(&self, value: &str) -> Result<String, String> {
        let (nonce_hex, data_hex) = value
            .split_once(':')
            .ok_or_else(|| "unsupported token format".to_string())?;
        let nonce = hex::decode(nonce_hex).map_err(|e| e.to_string())?;
        let data = hex::decode(data_hex).map_err(|e| e.to_string())?;
        if nonce.len() != 24 {
            return Err("bad token nonce".to_string());
        }
        let key = Self::key()?;
        let cipher = XChaCha20Poly1305::new((&key).into());
        let plain = cipher
            .decrypt(XNonce::from_slice(&nonce), data.as_ref())
            .map_err(|e| e.to_string())?;
        String::from_utf8(plain).map_err(|e| e.to_string())
    }
}

#[cfg(not(windows))]
impl TokenCrypto for KeyringCrypto {
    fn encrypt(&self, _value: &str) -> Result<String, String> {
        Err("the system credential store is only wired up on Windows".to_string())
    }

    fn decrypt(&self, _value: &str) -> Result<String, String> {
        Err("the system credential store is only wired up on Windows".to_string())
    }
}
