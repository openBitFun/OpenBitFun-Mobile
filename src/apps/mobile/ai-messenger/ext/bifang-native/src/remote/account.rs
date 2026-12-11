//! Relay HTTP account authentication (unified GitHub + Email-code via OpenBitFun identity
//! authority) and same-account device directory client.

use crate::remote::crypto::public_key_base64;
use anyhow::{anyhow, ensure, Result};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use uuid::Uuid;

pub const DEFAULT_RELAY_URL: &str = "https://remote.openbitfun.com/relay?v=1.0.10";
pub const CLIENT_PROTOCOL_VERSION: u32 = 2;
pub const CLIENT_VERSION: &str = "openbitfun-mobile-bifang/0.1.0";
pub const DEVICE_KIND_MOBILE: &str = "mobile";
const LIVE_RELAY_ENDPOINT_PATHS: &[&str] = &["/relay", "/v/1.0.2"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedAccountMeta {
    pub relay_url: String,
    pub user_id: String,
    pub login: String,
    pub device_id: String,
    pub device_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStartResponse {
    pub transaction_id: String,
    pub transaction_secret: String,
    pub verification_url: String,
    pub user_code: Option<String>,
    pub interval_seconds: u64,
    pub expires_in_seconds: u64,
}

impl AuthStartResponse {
    fn from_wire(value: &serde_json::Value) -> Result<Self> {
        let transaction_id = value["transactionId"]
            .as_str()
            .or_else(|| value["transaction_id"].as_str())
            .ok_or_else(|| anyhow!("missing transactionId in auth start response"))?
            .to_string();
        let transaction_secret = value["transactionSecret"]
            .as_str()
            .or_else(|| value["transaction_secret"].as_str())
            .ok_or_else(|| anyhow!("missing transactionSecret in auth start response"))?
            .to_string();
        let verification_url = value["authorizationUrl"]
            .as_str()
            .or_else(|| value["verificationUrl"].as_str())
            .or_else(|| value["verificationUri"].as_str())
            .or_else(|| value["authUrl"].as_str())
            .or_else(|| value["url"].as_str())
            .filter(|url| !url.trim().is_empty())
            .ok_or_else(|| anyhow!("登录服务未提供登录地址，请重试。"))?
            .to_string();
        let user_code = value["userCode"]
            .as_str()
            .or_else(|| value["user_code"].as_str())
            .map(str::to_string);
        let interval_seconds = value["pollIntervalSeconds"]
            .as_u64()
            .or_else(|| value["intervalSeconds"].as_u64())
            .or_else(|| value["interval"].as_u64())
            .unwrap_or(3)
            .clamp(2, 15);
        let expires_in_seconds = value["expiresInSeconds"]
            .as_u64()
            .or_else(|| value["expiresIn"].as_u64())
            .unwrap_or(600);
        Ok(AuthStartResponse {
            transaction_id,
            transaction_secret,
            verification_url,
            user_code,
            interval_seconds,
            expires_in_seconds,
        })
    }
}

pub fn authorized_access_token(payload: &serde_json::Value) -> Result<&str> {
    [payload.pointer("/tokens/accessToken"), payload.get("accessToken"), payload.get("access_token")]
        .into_iter()
        .flatten()
        .filter_map(serde_json::Value::as_str)
        .find(|token| !token.trim().is_empty())
        .ok_or_else(|| anyhow!("登录服务未返回有效凭据，请重新登录。"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthPollResponse {
    pub status: String,
    pub completed: bool,
    pub account: Option<PersistedAccountMeta>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayDeviceEntry {
    #[serde(alias = "device_id")]
    pub device_id: String,
    #[serde(alias = "device_name")]
    pub device_name: String,
    #[serde(default)]
    #[serde(alias = "device_kind")]
    pub device_kind: Option<String>,
    #[serde(default)]
    #[serde(alias = "device_alias")]
    pub device_alias: Option<String>,
    #[serde(default)]
    #[serde(alias = "device_model")]
    pub device_model: Option<String>,
    #[serde(default)]
    #[serde(alias = "device_os")]
    pub device_os: Option<String>,
    #[serde(default)]
    #[serde(alias = "device_os_version")]
    pub device_os_version: Option<String>,
    #[serde(default, rename = "client_version", alias = "clientVersion")]
    pub device_client_version: Option<String>,
    #[serde(default, rename = "client_protocol", alias = "clientProtocol")]
    pub device_client_protocol: Option<u32>,
    #[serde(default)]
    pub compatible: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
    #[serde(default)]
    #[serde(alias = "last_seen_at")]
    pub last_seen_at: Option<i64>,
}

impl RelayDeviceEntry {
    pub fn display_name(&self) -> String {
        self.device_alias
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&self.device_name)
            .to_string()
    }

    pub fn platform_label(&self) -> String {
        let os = self
            .device_os
            .as_deref()
            .unwrap_or("")
            .to_ascii_lowercase();
        if os.contains("mac") || os.contains("darwin") {
            "macOS".to_string()
        } else if os.contains("win") {
            "Windows".to_string()
        } else if os.contains("linux") {
            "Linux".to_string()
        } else {
            "电脑".to_string()
        }
    }

    pub fn is_online(&self) -> bool {
        self.online.unwrap_or(true)
    }

    pub fn is_compatible(&self) -> bool {
        self.compatible.unwrap_or(true)
    }

    pub fn is_host_candidate(&self, local_device_id: &str) -> bool {
        if self.device_id == local_device_id {
            return false;
        }
        match self.device_kind.as_deref().map(str::trim) {
            Some("desktop" | "cli") => true,
            None | Some("") => !matches!(
                self.device_name.trim().to_ascii_lowercase().as_str(),
                "harmonyos phone" | "harmonyos watch" | "openbitfun mobile · 毕方"
            ),
            _ => false,
        }
    }
}

#[derive(Deserialize)]
struct AuthTokenResponse {
    token: String,
    user_id: String,
}

#[derive(Deserialize)]
struct PeerKeyResponse {
    device_id: String,
    public_key: String,
}

#[derive(Deserialize)]
struct ErrorBody {
    error: String,
    #[serde(default)]
    retry_after_secs: Option<i64>,
}

pub fn validate_relay_base_url(relay_url: &str) -> Result<reqwest::Url> {
    let mut url = reqwest::Url::parse(relay_url.trim())
        .map_err(|e| anyhow!("invalid relay URL: {e}"))?;
    ensure!(
        matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
            && url.fragment().is_none(),
        "relay URL must be an http(s) address without credentials or fragment"
    );
    if let Some(query) = url.query() {
        let mut parts = query.split('&');
        let version = parts.next().and_then(|p| p.strip_prefix("v="));
        let extra = parts.next();
        ensure!(
            extra.is_none()
                && version.is_some_and(|v| {
                    !v.is_empty()
                        && v.len() <= 32
                        && v.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
                }),
            "relay URL may only carry a single v=<version> query parameter"
        );
        url.set_query(None);
    }
    Ok(url)
}

pub fn uses_device_network(value: &str) -> bool {
    validate_relay_base_url(value).is_ok_and(|url| url.scheme() == "https"
        && url.host_str() == Some("remote.openbitfun.com") && url.port().is_none()
        && LIVE_RELAY_ENDPOINT_PATHS.contains(&url.path().trim_end_matches('/')))
}

pub fn unauthorized(error: &anyhow::Error) -> bool {
    error.downcast_ref::<reqwest::Error>().and_then(reqwest::Error::status) == Some(reqwest::StatusCode::UNAUTHORIZED)
}

pub fn is_retired_official_relay(value: &str) -> bool {
    let Ok(current) = reqwest::Url::parse(DEFAULT_RELAY_URL) else {
        return false;
    };
    let Ok(url) = validate_relay_base_url(value) else {
        return false;
    };
    if url.scheme() != "https" || url.host_str() != current.host_str() || url.port().is_some() {
        return false;
    }
    let path = url.path().trim_end_matches('/');
    let current_path = current.path().trim_end_matches('/');
    if LIVE_RELAY_ENDPOINT_PATHS.contains(&path) {
        return false;
    }
    path != current_path
        && path
            .strip_prefix("/v/")
            .is_some_and(|ver| !ver.is_empty() && !ver.contains('/'))
}

pub fn build_http_client() -> Result<reqwest::Client> {
    crate::runtime::ensure_rustls_provider();
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| anyhow!("build relay http client: {e}"))
}

#[derive(Clone)]
pub struct RelayHttpClient {
    http: reqwest::Client,
}

impl RelayHttpClient {
    pub fn new() -> Result<Self> {
        Ok(Self {
            http: build_http_client()?,
        })
    }

    pub fn raw_client(&self) -> &reqwest::Client {
        &self.http
    }

    fn endpoint(relay_url: &str, path: &str) -> Result<reqwest::Url> {
        let mut url = validate_relay_base_url(relay_url)?;
        let base_path = url.path().trim_end_matches('/').to_string();
        url.set_path(&format!("{base_path}{path}"));
        Ok(url)
    }

    async fn read_error(resp: reqwest::Response) -> anyhow::Error {
        if resp.status() == reqwest::StatusCode::UNAUTHORIZED { return resp.error_for_status().unwrap_err().into(); }
        let status = resp.status();
        let body = resp.bytes().await.unwrap_or_default();
        if let Ok(err) = serde_json::from_slice::<ErrorBody>(&body) {
            if let Some(retry) = err.retry_after_secs {
                return anyhow!("{} (HTTP {}, retry in {}s)", err.error, status, retry);
            }
            return anyhow!("{} (HTTP {})", err.error, status);
        }
        anyhow!("Relay returned HTTP {status}")
    }

    /// Starts unified OpenBitFun login (GitHub + Email verification code) via `methods=all`.
    pub async fn start_auth(&self, relay_url: &str) -> Result<AuthStartResponse> {
        let mut url = if uses_device_network(relay_url) {
            reqwest::Url::parse(&format!("{}/auth/desktop/start", super::link::IDENTITY))?
        } else { Self::endpoint(relay_url, "/api/auth/github/start")? };
        url.set_query(Some("methods=all"));
        let resp = self.http.post(url).send().await?;
        if !resp.status().is_success() {
            return Err(Self::read_error(resp).await);
        }
        let value: serde_json::Value = resp.json().await?;
        AuthStartResponse::from_wire(&value)
    }

    /// Polls the unified login transaction. Returns raw authority payload containing
    /// `status` (`"pending"` / `"completed"` / `"expired"` / `"denied"`) and `accessToken`.
    pub async fn poll_auth(
        &self,
        relay_url: &str,
        transaction_id: &str,
        transaction_secret: &str,
    ) -> Result<serde_json::Value> {
        let url = if uses_device_network(relay_url) {
            reqwest::Url::parse(&format!("{}/auth/desktop/poll", super::link::IDENTITY))?
        } else { Self::endpoint(relay_url, "/api/auth/github/poll")? };
        let resp = self
            .http
            .post(url)
            .json(&serde_json::json!({
                "transactionId": transaction_id,
                "transactionSecret": transaction_secret
            }))
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(Self::read_error(resp).await);
        }
        Ok(resp.json().await?)
    }

    /// Exchanges an OpenBitFun identity access token for a device-scoped Relay Bearer token,
    /// registering this handset's X25519 public key in the account directory.
    pub async fn login_device(
        &self,
        relay_url: &str,
        access_token: &str,
        device_id: &str,
        device_name: &str,
        device_secret: &[u8; 32],
    ) -> Result<(String, String)> {
        let url = Self::endpoint(relay_url, "/api/auth/login")?;
        let (device_os, device_model) = local_device_metadata();
        let body = serde_json::json!({
            "access_token": access_token,
            "device_id": device_id,
            "device_name": device_name,
            "device_kind": DEVICE_KIND_MOBILE,
            "public_key": public_key_base64(device_secret),
            "request_id": Uuid::new_v4().to_string(),
            "clientVersion": CLIENT_VERSION,
            "clientProtocol": CLIENT_PROTOCOL_VERSION,
            "device_os": device_os,
            "device_model": device_model,
        });
        let resp = self.http.post(url).json(&body).send().await?;
        if !resp.status().is_success() {
            return Err(Self::read_error(resp).await);
        }
        let auth: AuthTokenResponse = resp.json().await?;
        Ok((auth.token, auth.user_id))
    }

    pub async fn logout(&self, relay_url: &str, token: &str) -> Result<()> {
        let url = Self::endpoint(relay_url, "/api/auth/logout")?;
        let _ = self.http.post(url).bearer_auth(token).send().await;
        Ok(())
    }

    pub async fn list_devices(
        &self,
        relay_url: &str,
        token: &str,
    ) -> Result<Vec<RelayDeviceEntry>> {
        let url = Self::endpoint(relay_url, "/api/devices")?;
        let resp = self.http.get(url).bearer_auth(token).send().await?;
        if !resp.status().is_success() {
            return Err(Self::read_error(resp).await);
        }
        Ok(resp.json().await?)
    }

    pub async fn fetch_peer_public_key(
        &self,
        relay_url: &str,
        token: &str,
        target_device_id: &str,
    ) -> Result<[u8; 32]> {
        let path = format!("/api/devices/{}/key", urlencoding::encode(target_device_id));
        let url = Self::endpoint(relay_url, &path)?;
        let resp = self.http.get(url).bearer_auth(token).send().await?;
        if !resp.status().is_success() {
            return Err(Self::read_error(resp).await);
        }
        let peer: PeerKeyResponse = resp.json().await?;
        ensure!(
            peer.device_id == target_device_id,
            "relay returned a different device identity"
        );
        crate::remote::crypto::parse_key_32(&peer.public_key)
    }
}

fn local_device_metadata() -> (&'static str, &'static str) {
    #[cfg(target_os = "ios")]
    {
        ("iOS", "iPhone")
    }
    #[cfg(target_os = "android")]
    {
        ("Android", "Android Phone")
    }
    #[cfg(target_os = "macos")]
    {
        ("macOS", "Mac")
    }
    #[cfg(not(any(target_os = "ios", target_os = "android", target_os = "macos")))]
    {
        ("Mobile", "OpenBitFun Mobile")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_unified_login_and_legacy_responses() {
        let mut start = serde_json::json!({
            "transactionId": "id", "transactionSecret": "secret", "pollIntervalSeconds": 5,
            "authorizationUrl": "https://auth.openbitfun.com/sign-in#example"
        });
        let parsed = AuthStartResponse::from_wire(&start).unwrap();
        assert_eq!(parsed.verification_url, "https://auth.openbitfun.com/sign-in#example");
        assert_eq!(parsed.interval_seconds, 5);
        start.as_object_mut().unwrap().remove("authorizationUrl");
        assert!(AuthStartResponse::from_wire(&start).is_err());
        start["verificationUrl"] = "https://example.org/sign-in".into();
        assert!(AuthStartResponse::from_wire(&start).is_ok());
        for reply in [serde_json::json!({"tokens": {"accessToken": "token"}}),
                      serde_json::json!({"accessToken": "token"}), serde_json::json!({"access_token": "token"})] {
            assert_eq!(authorized_access_token(&reply).unwrap(), "token");
        }
        assert!(authorized_access_token(&serde_json::json!({"tokens": {}})).is_err());
    }

    #[test]
    fn reads_device_directory_and_filters_controller_rows() {
        let rows: Vec<RelayDeviceEntry> = serde_json::from_value(serde_json::json!([
            {"device_id":"host","device_name":"Work","device_alias":"Office","device_os":"Darwin","device_kind":"desktop","online":true},
            {"device_id":"cli","device_name":"Runner","device_kind":"cli","online":false},
            {"device_id":"other","device_name":"Phone","device_kind":"mobile"},
            {"deviceId":"self","deviceName":"My phone"},
            {"device_id":"legacy","device_name":"Old computer"}
        ])).unwrap();
        let hosts: Vec<_> = rows.iter().filter(|r| r.is_host_candidate("self")).collect();
        assert_eq!(hosts.len(), 3);
        assert_eq!(hosts[0].display_name(), "Office");
        assert_eq!(hosts[0].platform_label(), "macOS");
        assert!(!hosts[1].is_online());
        assert!(hosts[2].is_online());
    }

    #[test]
    fn validates_and_normalizes_relay_urls() {
        let parsed = validate_relay_base_url(DEFAULT_RELAY_URL).unwrap();
        assert_eq!(parsed.as_str(), "https://remote.openbitfun.com/relay");
        assert!(!is_retired_official_relay(DEFAULT_RELAY_URL));
        assert!(!is_retired_official_relay("https://remote.openbitfun.com/v/1.0.2"));
        assert!(is_retired_official_relay("https://remote.openbitfun.com/v/0.9.0"));
        assert!(validate_relay_base_url("https://user:pass@remote.openbitfun.com/relay").is_err());
        assert!(validate_relay_base_url("https://remote.openbitfun.com/relay?foo=bar").is_err());
    }
}
