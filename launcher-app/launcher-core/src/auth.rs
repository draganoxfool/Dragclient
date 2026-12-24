use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde_json::{json, Value};

use crate::accounts::{MicrosoftProfile, NewTokens};
use crate::errors::{CoreError, CoreResult, AUTH_DECLINED, AUTH_EXPIRED, NETWORK, NO_OWNERSHIP, NOT_APPROVED, UNKNOWN};
use crate::http;
use crate::util;

pub const OAUTH: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
pub const SCOPE: &str = "XboxLive.signin offline_access";

pub const NOT_APPROVED_MESSAGE: &str = "This Microsoft app isn't approved for Minecraft yet. Request approval at aka.ms/mce-reviewappid, or use an offline account.";
pub const NO_OWNERSHIP_MESSAGE: &str = "This Microsoft account does not own Minecraft: Java Edition. Use an account that owns the game, or use an offline account.";
pub const DECLINED_MESSAGE: &str = "Microsoft sign-in was cancelled. You can try again, or use an offline account.";
pub const EXPIRED_MESSAGE: &str = "Your Microsoft session expired. Sign in again to play online.";

#[derive(Clone, Debug)]
pub struct LoginResult {
    pub account: MicrosoftProfile,
    pub tokens: NewTokens,
}

#[derive(Clone, Debug)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

pub fn dash_uuid_for_test(raw: &str) -> String {
    util::dash_uuid(raw)
}

fn xsts_message(code: i64) -> &'static str {
    match code {
        2148916233 => "This Microsoft account has no Xbox profile. Sign in at minecraft.net once, then try again.",
        2148916235 => "Xbox Live is not available in your country.",
        2148916236 | 2148916237 => "This account needs adult verification before it can play Minecraft.",
        2148916238 => "This is a child account. An adult must add it to a Microsoft Family first.",
        _ => "Xbox Live sign-in failed. Try again, or use an offline account.",
    }
}

/// Runs the Xbox Live -> XSTS -> Minecraft chain for an OAuth access token.
pub async fn login_to_minecraft(ms_token: &str, ms_response: &Value) -> CoreResult<LoginResult> {
    let xbl_body = json!({
        "Properties": {
            "AuthMethod": "RPS",
            "SiteName": "user.auth.xboxlive.com",
            "RpsTicket": format!("d={ms_token}"),
        },
        "RelyingParty": "http://auth.xboxlive.com",
        "TokenType": "JWT",
    });
    let xbl_response =
        http::post_json("https://user.auth.xboxlive.com/user/authenticate", &xbl_body, 2).await?;
    let xbl_status = xbl_response.status().as_u16();
    if xbl_status != 200 {
        if xbl_status == 401 {
            return Err(CoreError::new(
                AUTH_EXPIRED,
                "Xbox Live rejected this Microsoft session. Sign in again.",
            ));
        }
        return Err(CoreError::new(
            UNKNOWN,
            "Xbox Live sign-in failed. Try again, or use an offline account.",
        ));
    }
    let xbl = http::response_json(xbl_response).await;
    let xbl_token = xbl.get("Token").and_then(|v| v.as_str()).unwrap_or("");
    let uhs = xbl
        .pointer("/DisplayClaims/xui/0/uhs")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if xbl_token.is_empty() || uhs.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "Xbox Live returned an incomplete sign-in response. Try again.",
        ));
    }

    let xsts_body = json!({
        "Properties": {
            "SandboxId": "RETAIL",
            "UserTokens": [xbl_token],
        },
        "RelyingParty": "rp://api.minecraftservices.com/",
        "TokenType": "JWT",
    });
    let xsts_response =
        http::post_json("https://xsts.auth.xboxlive.com/xsts/authorize", &xsts_body, 2).await?;
    if xsts_response.status().as_u16() != 200 {
        let body = http::response_json(xsts_response).await;
        let code = body.get("XErr").and_then(|v| v.as_i64()).unwrap_or(0);
        return Err(CoreError::new(UNKNOWN, xsts_message(code)));
    }
    let xsts = http::response_json(xsts_response).await;
    let xsts_token = xsts.get("Token").and_then(|v| v.as_str()).unwrap_or("");
    if xsts_token.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "Xbox Live returned an incomplete sign-in response. Try again.",
        ));
    }

    let login_body = json!({
        "identityToken": format!("XBL3.0 x={uhs};{xsts_token}"),
    });
    let login_response = http::post_json(
        "https://api.minecraftservices.com/authentication/login_with_xbox",
        &login_body,
        2,
    )
    .await?;
    let login_status = login_response.status().as_u16();
    if login_status == 403 || login_status == 401 {
        return Err(CoreError::new(NOT_APPROVED, NOT_APPROVED_MESSAGE));
    }
    if login_status == 429 {
        return Err(CoreError::new(
            NETWORK,
            "Minecraft is rate-limiting sign-in right now. Wait a minute and try again.",
        ));
    }
    if login_status != 200 {
        return Err(CoreError::new(
            UNKNOWN,
            format!(
                "Minecraft sign-in failed (HTTP {login_status}). Try again, or use an offline account."
            ),
        ));
    }
    let minecraft = http::response_json(login_response).await;
    let access_token = minecraft
        .get("access_token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if access_token.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "Minecraft did not return a session. Try again.",
        ));
    }

    let profile_opts = http::RequestOpts::get()
        .header("Authorization", &format!("Bearer {access_token}"))
        .retries(2);
    let profile_response =
        http::request("https://api.minecraftservices.com/minecraft/profile", profile_opts).await?;
    let profile_status = profile_response.status().as_u16();
    if profile_status == 404 {
        return Err(CoreError::new(NO_OWNERSHIP, NO_OWNERSHIP_MESSAGE));
    }
    if profile_status != 200 {
        return Err(CoreError::new(
            UNKNOWN,
            format!("Could not read your Minecraft profile (HTTP {profile_status}). Try again."),
        ));
    }
    let profile = http::response_json(profile_response).await;
    let profile_id = profile.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let profile_name = profile.get("name").and_then(|v| v.as_str()).unwrap_or("");
    if profile_id.is_empty() || profile_name.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "Minecraft returned an incomplete profile. Try again.",
        ));
    }

    let uuid = util::dash_uuid(profile_id);
    let (skin_url, skin_variant) = match crate::skin::profile_skin(&profile) {
        Some((url, variant)) => (Some(url), Some(variant)),
        None => (None, None),
    };
    let expires_in = minecraft
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .filter(|v| *v != 0)
        .unwrap_or(86400);
    Ok(LoginResult {
        account: MicrosoftProfile {
            name: profile_name.to_string(),
            uuid: uuid.clone(),
            skin_url,
            skin_variant,
        },
        tokens: NewTokens {
            access_token,
            refresh_token: ms_response
                .get("refresh_token")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string()),
            expires_at: util::now_ms() + expires_in * 1000,
        },
    })
}

pub async fn request_device_code(app_id: &str) -> CoreResult<DeviceCode> {
    let response = http::post_form(
        &format!("{OAUTH}/devicecode"),
        &[("client_id", app_id.to_string()), ("scope", SCOPE.to_string())],
        2,
    )
    .await?;
    let status = response.status().as_u16();
    let body = http::response_json(response).await;
    if status != 200 {
        return Err(CoreError::new(
            UNKNOWN,
            "Microsoft refused the sign-in request. Check the Microsoft app ID in Settings, then try again.",
        ));
    }
    let device_code = body.get("device_code").and_then(|v| v.as_str()).unwrap_or("");
    let user_code = body.get("user_code").and_then(|v| v.as_str()).unwrap_or("");
    if device_code.is_empty() || user_code.is_empty() {
        return Err(CoreError::new(
            UNKNOWN,
            "Microsoft returned an incomplete sign-in code. Try again.",
        ));
    }
    Ok(DeviceCode {
        device_code: device_code.to_string(),
        user_code: user_code.to_string(),
        verification_uri: body
            .get("verification_uri")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("https://www.microsoft.com/link")
            .to_string(),
        expires_in: body.get("expires_in").and_then(|v| v.as_u64()).filter(|v| *v != 0).unwrap_or(900),
        interval: body.get("interval").and_then(|v| v.as_u64()).filter(|v| *v != 0).unwrap_or(5),
    })
}

pub async fn poll_for_token(
    app_id: &str,
    device: &DeviceCode,
    cancelled: Arc<AtomicBool>,
) -> CoreResult<LoginResult> {
    let deadline = util::now_ms() + (device.expires_in as i64) * 1000;
    let mut interval = device.interval.max(1) * 1000;
    while util::now_ms() < deadline {
        if cancelled.load(Ordering::SeqCst) {
            return Err(CoreError::new(AUTH_DECLINED, DECLINED_MESSAGE));
        }
        util::sleep_ms(interval).await;
        if cancelled.load(Ordering::SeqCst) {
            return Err(CoreError::new(AUTH_DECLINED, DECLINED_MESSAGE));
        }
        let response = http::post_form(
            &format!("{OAUTH}/token"),
            &[
                (
                    "grant_type",
                    "urn:ietf:params:oauth:grant-type:device_code".to_string(),
                ),
                ("client_id", app_id.to_string()),
                ("device_code", device.device_code.clone()),
            ],
            2,
        )
        .await?;
        let status = response.status().as_u16();
        let body = http::response_json(response).await;
        if status == 200 {
            if let Some(access) = body.get("access_token").and_then(|v| v.as_str()) {
                return login_to_minecraft(access, &body).await;
            }
        }
        match body.get("error").and_then(|v| v.as_str()).unwrap_or("") {
            "authorization_pending" => continue,
            "slow_down" => {
                interval += 5000;
                continue;
            }
            "authorization_declined" | "access_denied" => {
                return Err(CoreError::new(AUTH_DECLINED, DECLINED_MESSAGE));
            }
            "expired_token" => {
                return Err(CoreError::new(
                    AUTH_EXPIRED,
                    "The Microsoft sign-in code expired. Start sign-in again.",
                ));
            }
            _ => {
                return Err(CoreError::new(
                    UNKNOWN,
                    "Microsoft sign-in failed. Try again, or use an offline account.",
                ));
            }
        }
    }
    Err(CoreError::new(
        AUTH_EXPIRED,
        "The Microsoft sign-in code expired. Start sign-in again.",
    ))
}

/// Refreshes an expired Microsoft session through the OAuth refresh token.
pub async fn refresh_microsoft(app_id: &str, refresh_token: &str) -> CoreResult<LoginResult> {
    if app_id.is_empty() || refresh_token.is_empty() {
        return Err(CoreError::new(AUTH_EXPIRED, EXPIRED_MESSAGE));
    }
    let response = http::post_form(
        &format!("{OAUTH}/token"),
        &[
            ("grant_type", "refresh_token".to_string()),
            ("client_id", app_id.to_string()),
            ("refresh_token", refresh_token.to_string()),
            ("scope", SCOPE.to_string()),
        ],
        2,
    )
    .await?;
    let status = response.status().as_u16();
    let body = http::response_json(response).await;
    let access = body.get("access_token").and_then(|v| v.as_str()).unwrap_or("");
    if status != 200 || access.is_empty() {
        return Err(CoreError::new(AUTH_EXPIRED, EXPIRED_MESSAGE));
    }
    login_to_minecraft(access, &body).await
}
