use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::TokenCrypto;
use crate::errors::{CoreError, CoreResult, AUTH_EXPIRED, UNKNOWN};
use crate::paths::Paths;
use crate::util;

fn valid_offline_name(name: &str) -> bool {
    let len = name.len();
    (3..=16).contains(&len)
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PublicAccount {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub uuid: String,
    pub active: bool,
    #[serde(rename = "skinUrl", default, skip_serializing_if = "Option::is_none")]
    pub skin_url: Option<String>,
    #[serde(rename = "skinVariant", default, skip_serializing_if = "Option::is_none")]
    pub skin_variant: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AccountRecord {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub uuid: String,
    #[serde(rename = "accessToken", default, skip_serializing_if = "Option::is_none")]
    pub access_token: Option<String>,
    #[serde(rename = "refreshToken", default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enc: Option<bool>,
    #[serde(rename = "expiresAt", default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    #[serde(rename = "appId", default, skip_serializing_if = "Option::is_none")]
    pub app_id: Option<String>,
    #[serde(rename = "skinUrl", default, skip_serializing_if = "Option::is_none")]
    pub skin_url: Option<String>,
    #[serde(rename = "skinVariant", default, skip_serializing_if = "Option::is_none")]
    pub skin_variant: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Clone, Debug)]
pub struct LaunchAccount {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub uuid: String,
    pub active: bool,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub expires_at: i64,
    pub app_id: Option<String>,
}

#[derive(Clone, Debug)]
pub struct NewTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: i64,
}

#[derive(Clone, Debug)]
pub struct MicrosoftProfile {
    pub name: String,
    pub uuid: String,
    pub skin_url: Option<String>,
    pub skin_variant: Option<String>,
}

fn public_account(record: &AccountRecord, selected_id: Option<&str>) -> PublicAccount {
    PublicAccount {
        id: record.id.clone(),
        kind: record.kind.clone(),
        name: record.name.clone(),
        uuid: record.uuid.clone(),
        active: Some(record.id.as_str()) == selected_id,
        skin_url: record.skin_url.clone(),
        skin_variant: record.skin_variant.clone(),
    }
}

/// accounts.json store. Access/refresh tokens never leave this module: callers
/// only ever see { id, type, name, uuid, active }.
pub struct AccountStore {
    paths: Paths,
    crypto: Option<Arc<dyn TokenCrypto>>,
    pub records: Vec<AccountRecord>,
    pub selected: Option<String>,
}

impl AccountStore {
    pub fn load(paths: &Paths, crypto: Option<Arc<dyn TokenCrypto>>) -> Self {
        let mut store = Self {
            paths: paths.clone(),
            crypto,
            records: Vec::new(),
            selected: None,
        };
        let data = util::read_json(&paths.accounts());
        if let Some(data) = data {
            if let Some(accounts) = data.get("accounts").and_then(|v| v.as_array()) {
                store.selected = data
                    .get("selected")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string());
                let mut records = Vec::new();
                for item in accounts {
                    if let Ok(mut record) = serde_json::from_value::<AccountRecord>(item.clone()) {
                        if record.id.is_empty() || record.uuid.is_empty() || record.name.is_empty() {
                            continue;
                        }
                        if record.kind == "msa" {
                            record.kind = "microsoft".to_string();
                        }
                        records.push(record);
                    }
                }
                store.records = records;
                if !store
                    .records
                    .iter()
                    .any(|r| Some(r.id.as_str()) == store.selected.as_deref())
                {
                    store.selected = store.records.first().map(|r| r.id.clone());
                }
            }
        }
        store
    }

    pub fn save(&self) -> CoreResult<()> {
        let value = json!({
            "selected": self.selected,
            "accounts": self.records,
        });
        util::write_json_atomic(&self.paths.accounts(), &value)
            .map_err(|e| CoreError::new(UNKNOWN, format!("The account list could not be saved. ({e})")))
    }

    pub fn list(&self) -> Vec<PublicAccount> {
        self.records
            .iter()
            .map(|r| public_account(r, self.selected.as_deref()))
            .collect()
    }

    pub fn active(&self) -> Option<PublicAccount> {
        let record = self
            .records
            .iter()
            .find(|r| Some(r.id.as_str()) == self.selected.as_deref())
            .or_else(|| self.records.first())?;
        Some(public_account(record, Some(record.id.as_str())))
    }

    pub fn add_offline(&mut self, name: &str) -> CoreResult<PublicAccount> {
        let clean = name.trim();
        if !valid_offline_name(clean) {
            return Err(CoreError::new(
                UNKNOWN,
                "Names must be 3 to 16 letters, numbers or underscores.",
            ));
        }
        let uuid = util::offline_uuid(clean);
        let id = format!("offline-{uuid}");
        if !self.records.iter().any(|r| r.id == id) {
            self.records.push(AccountRecord {
                id: id.clone(),
                kind: "offline".to_string(),
                name: clean.to_string(),
                uuid,
                access_token: Some("0".to_string()),
                refresh_token: None,
                enc: Some(false),
                expires_at: None,
                app_id: None,
                skin_url: None,
                skin_variant: None,
                extra: Map::new(),
            });
        }
        self.selected = Some(id);
        self.save()?;
        let record = self.records.iter().find(|r| Some(r.id.as_str()) == self.selected.as_deref()).unwrap();
        Ok(public_account(record, self.selected.as_deref()))
    }

    pub fn remove(&mut self, id: &str) -> CoreResult<bool> {
        let Some(index) = self.records.iter().position(|r| r.id == id) else {
            return Ok(false);
        };
        self.records.remove(index);
        if self.selected.as_deref() == Some(id) {
            self.selected = self.records.first().map(|r| r.id.clone());
        }
        self.save()?;
        Ok(true)
    }

    pub fn set_active(&mut self, id: &str) -> CoreResult<PublicAccount> {
        if !self.records.iter().any(|r| r.id == id) {
            return Err(CoreError::new(
                UNKNOWN,
                "That account is no longer in the account list.",
            ));
        }
        self.selected = Some(id.to_string());
        self.save()?;
        let record = self.records.iter().find(|r| r.id == id).unwrap();
        Ok(public_account(record, self.selected.as_deref()))
    }

    fn require_crypto(&self) -> CoreResult<&Arc<dyn TokenCrypto>> {
        self.crypto.as_ref().ok_or_else(|| {
            CoreError::new(
                UNKNOWN,
                "Microsoft tokens need encrypted storage. Restart the launcher, or use an offline account.",
            )
        })
    }

    fn encrypt_token(&self, value: Option<&str>) -> CoreResult<Option<String>> {
        let Some(value) = value else {
            return Ok(None);
        };
        let crypto = self.require_crypto()?;
        match crypto.encrypt(value) {
            Ok(encrypted) => Ok(Some(encrypted)),
            Err(_) => Err(CoreError::new(
                UNKNOWN,
                "Microsoft tokens could not be encrypted with the system credential store. Restart the launcher, or use an offline account.",
            )),
        }
    }

    fn decrypt_token(&self, value: Option<&str>, encrypted: bool) -> CoreResult<Option<String>> {
        let Some(value) = value else {
            return Ok(None);
        };
        if !encrypted {
            return Ok(Some(value.to_string()));
        }
        let crypto = self.require_crypto().map_err(|_| {
            CoreError::new(
                AUTH_EXPIRED,
                "Your saved Microsoft session could not be read. Sign in again to play online.",
            )
        })?;
        crypto.decrypt(value).map(Some).map_err(|_| {
            CoreError::new(
                AUTH_EXPIRED,
                "Your saved Microsoft session could not be read. Sign in again to play online.",
            )
        })
    }

    pub fn upsert_microsoft(
        &mut self,
        profile: &MicrosoftProfile,
        tokens: &NewTokens,
        app_id: Option<&str>,
    ) -> CoreResult<PublicAccount> {
        let id = format!("msa-{}", profile.uuid);
        let record = AccountRecord {
            id: id.clone(),
            kind: "microsoft".to_string(),
            name: profile.name.clone(),
            uuid: profile.uuid.clone(),
            access_token: self.encrypt_token(Some(&tokens.access_token))?,
            refresh_token: self.encrypt_token(tokens.refresh_token.as_deref())?,
            enc: Some(true),
            expires_at: Some(tokens.expires_at),
            app_id: app_id.filter(|a| !a.is_empty()).map(|a| a.to_string()),
            skin_url: profile.skin_url.clone(),
            skin_variant: profile.skin_variant.clone(),
            extra: Map::new(),
        };
        if let Some(index) = self.records.iter().position(|r| r.id == id) {
            self.records[index] = record.clone();
        } else {
            self.records.push(record.clone());
        }
        self.selected = Some(id);
        self.save()?;
        Ok(public_account(&record, self.selected.as_deref()))
    }

    pub fn update_tokens(
        &mut self,
        id: &str,
        tokens: &NewTokens,
        app_id: Option<&str>,
    ) -> CoreResult<bool> {
        let access = self.encrypt_token(Some(&tokens.access_token))?;
        let refresh = match tokens.refresh_token.as_deref() {
            Some(token) => self.encrypt_token(Some(token))?,
            None => None,
        };
        let Some(record) = self.records.iter_mut().find(|r| r.id == id) else {
            return Ok(false);
        };
        record.access_token = access;
        if refresh.is_some() {
            record.refresh_token = refresh;
        }
        record.enc = Some(true);
        record.expires_at = Some(tokens.expires_at);
        if let Some(app_id) = app_id {
            if !app_id.is_empty() {
                record.app_id = Some(app_id.to_string());
            }
        }
        self.save()?;
        Ok(true)
    }

    /// Records the active skin metadata read from the Minecraft profile. Tokens and
    /// any unknown fields from newer mod versions are kept as they are.
    pub fn set_skin(&mut self, id: &str, skin_url: Option<String>, skin_variant: Option<String>) -> CoreResult<bool> {
        let Some(record) = self.records.iter_mut().find(|r| r.id == id) else {
            return Ok(false);
        };
        if record.skin_url == skin_url && record.skin_variant == skin_variant {
            return Ok(true);
        }
        record.skin_url = skin_url;
        record.skin_variant = skin_variant;
        self.save()?;
        Ok(true)
    }

    /// Internal: launch data including the decrypted session. Never expose to callers.
    pub fn get_for_launch(&self, id: &str) -> CoreResult<LaunchAccount> {
        let record = self.records.iter().find(|r| r.id == id).ok_or_else(|| {
            CoreError::new(UNKNOWN, "That account is no longer in the account list.")
        })?;
        let encrypted = record.enc == Some(true);
        Ok(LaunchAccount {
            id: record.id.clone(),
            kind: record.kind.clone(),
            name: record.name.clone(),
            uuid: record.uuid.clone(),
            active: Some(record.id.as_str()) == self.selected.as_deref(),
            access_token: self.decrypt_token(record.access_token.as_deref(), encrypted)?,
            refresh_token: self.decrypt_token(record.refresh_token.as_deref(), encrypted)?,
            expires_at: record.expires_at.unwrap_or(0),
            app_id: record.app_id.clone(),
        })
    }
}
