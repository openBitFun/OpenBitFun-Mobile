//! Native client for OpenBitFun-Community (`https://community.openbitfun.com` or local dev).
//!
//! Session cookies are kept strictly inside `SecretStore` (0600 sandboxed file on mobile)
//! and never exposed back to JS. Reconnecting uses the same visible GitHub
//! authorization flow as login when the user opens the official community.

mod inbox;
pub(crate) mod push;
mod renewal;

use crate::runtime::ensure_rustls_provider;
use crate::secret_store::SecretStore;
use base64::Engine as _;
use futures::{SinkExt as _, StreamExt as _};
use reqwest::header::{COOKIE, HeaderMap, ORIGIN, SET_COOKIE};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;

pub const DEFAULT_COMMUNITY_URL: &str = "https://community.openbitfun.com";
const SECRET_KEY_SESSION: &str = "community.session.v1";
const PREVIEW_KEY: &str = "community.preview.v1";
// A flag only. Remember an expired official login across restarts until
// the next login attempt or an explicit sign-out.
const RECONNECT_KEY: &str = "community.reconnect.v1";

// An avatar, upload or chat gateway may reject just this one request.
// Only a rejection from /api/state can invalidate a saved login.
const REQUEST_UNAUTHORIZED: &str = "社区暂时无法验证此请求，请稍后重试";
const FLOW_COOKIES: &[&str] = &["__Host-obf_preview_login", "obf_login"];
const SESSION_COOKIES: &[&str] = &["__Host-obf_preview", "obf_session", "obf_local_session"];

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

pub fn normalize_base_url(raw: &str) -> Result<String, String> {
    let mut s = raw.trim().trim_end_matches('/').to_string();
    if s.is_empty() {
        return Ok(DEFAULT_COMMUNITY_URL.to_string());
    }
    if let Some(stripped) = s.strip_suffix("/preview") {
        s = stripped.trim_end_matches('/').to_string();
    }
    let is_https = s.starts_with("https://");
    let is_local_http = s.starts_with("http://127.0.0.1") || s.starts_with("http://localhost");
    if !is_https && !is_local_http {
        return Err("社区地址需使用 https://（本机联调支持 http://127.0.0.1 或 localhost）".to_string());
    }
    let without_scheme = s
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or("");
    if without_scheme.is_empty() || without_scheme.contains('/') || without_scheme.contains(' ') {
        return Err("社区地址格式无效，请填站点根地址（例如 https://community.openbitfun.com）".to_string());
    }
    Ok(s)
}

pub fn is_local_url(base_url: &str) -> bool {
    base_url.starts_with("http://127.0.0.1") || base_url.starts_with("http://localhost")
}

pub fn extract_named_cookie(headers: &HeaderMap, candidates: &[&str]) -> Option<(String, String)> {
    for val in headers.get_all(SET_COOKIE).iter() {
        let Ok(raw) = val.to_str() else {
            continue;
        };
        let Some(first) = raw.split(';').next() else {
            continue;
        };
        let Some((name, value)) = first.trim().split_once('=') else {
            continue;
        };
        let name = name.trim();
        let value = value.trim();
        if !value.is_empty() && candidates.contains(&name) {
            return Some((name.to_string(), value.to_string()));
        }
    }
    None
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedSession {
    #[serde(default)]
    mobile: Option<renewal::Grant>,
    base_url: String,
    cookie_name: String,
    cookie_value: String,
}

#[derive(Clone, PartialEq)]
struct PendingAuthFlow {
    base_url: String,
    cookie_name: String,
    cookie_value: String,
}

// A read-only preview, never a source of permissions, online presence or
// actions. Only these display fields are allowed to reach disk.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommunityPreview {
    name: String,
    members: Vec<String>,
    milestones: Vec<String>,
    issues: Vec<String>,
}

impl CommunityPreview {
    fn from_snapshot(snap: &Value) -> Self {
        let titles = |items: &str, field: &str, limit| {
            snap[items].as_array().into_iter().flatten()
                .filter(|row| row["removed"] != true && row["proposal"].is_null())
                .filter_map(|row| row[field].as_str())
                .map(str::trim)
                .filter(|text| !text.is_empty())
                .take(limit)
                .map(|text| text.chars().take(72).collect::<String>())
                .collect()
        };
        Self {
            name: snap["currentUserName"].as_str().unwrap_or("成员").chars().take(48).collect(),
            members: titles("users", "name", 12),
            milestones: titles("milestones", "title", 3),
            issues: titles("issues", "title", 5),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct CachedPreview {
    // Tied to one origin and login. Never cross the native bridge with this tag.
    session_tag: String,
    saved_at: i64,
    preview: CommunityPreview,
}

impl CachedPreview {
    fn tag(base_url: &str, cookie: &str) -> String {
        use sha2::{Digest, Sha256};
        // The server-generated family survives access rotation, never a new login.
        let binding = renewal::family(cookie).unwrap_or(cookie);
        format!("{:x}", Sha256::digest(format!("{base_url}\n{binding}")))
    }

    fn valid_for(&self, base_url: &str, cookie: &str, now: i64) -> bool {
        (0..12 * 60 * 60 * 1000).contains(&(now.saturating_sub(self.saved_at)))
            && self.session_tag == Self::tag(base_url, cookie)
    }
}

#[derive(Default)]
struct InnerState {
    preview: Option<CachedPreview>,
    inbox: inbox::Cache,
    loaded: bool,
    base_url: String,
    session_cookie: Option<(String, String)>,
    mobile: Option<renewal::Grant>,
    pending_flow: Option<PendingAuthFlow>,
    last_user: Option<(String, String, bool)>,
    im_identity: Option<(String, String)>,
    avatar_cache: HashMap<String, String>,
    file_preview_cache: HashMap<String, String>,
}

const MAX_AVATAR_BYTES: usize = 256 * 1024;
const MAX_CHAT_FILE_BYTES: usize = 4 * 1024 * 1024;

pub fn is_hex32(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn detect_image_mime(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if data.starts_with(b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else if matches!(data.get(4..12), Some(b"ftypavif" | b"ftypavis")) {
        Some("image/avif")
    } else {
        None
    }
}

fn is_valid_chat_filename(name: &str) -> bool {
    !matches!(name.trim(), "" | "." | "..")
        && name.len() <= 255
        && !name.contains(['/', '\\'])
        && !name.chars().any(char::is_control)
}

pub struct CommunityClient {
    secrets: Arc<dyn SecretStore>,
    http: reqwest::Client,
    state: Mutex<InnerState>,
    rotating: tokio::sync::Mutex<()>,
    revoking: tokio::sync::Mutex<()>,
}

async fn check_im_conflict(resp: reqwest::Response) -> Result<reqwest::Response, String> {
    if resp.status().as_u16() != 409 {
        return Ok(resp);
    }
    let body = resp.json::<Value>().await.unwrap_or_default();
    match body["error"].as_str() {
        Some("im_kicked") => Err("im_kicked: 其他设备正在收发消息".to_string()),
        Some("invalid_cursor") => Err("invalid_cursor: 需要刷新会话记录".to_string()),
        _ => Err("社区消息连接暂不可用，请重试".to_string()),
    }
}

fn is_retryable_transport_err(e: &reqwest::Error) -> bool {
    e.is_connect() || e.is_request() || e.is_body()
}

impl InnerState {
    fn matches_session(&self, base_url: &str, cookie: &str) -> bool {
        self.base_url == base_url && self.session_cookie.as_ref()
            .is_some_and(|(name, value)| cookie == format!("{name}={value}"))
    }
}

impl CommunityClient {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        ensure_rustls_provider();
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(12))
            .pool_idle_timeout(Duration::from_secs(15))
            .tcp_keepalive(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            secrets,
            http,
            rotating: tokio::sync::Mutex::new(()),
            revoking: tokio::sync::Mutex::new(()),
            state: Mutex::new(InnerState {
                preview: None,
                inbox: inbox::Cache::default(),
                loaded: false,
                base_url: DEFAULT_COMMUNITY_URL.to_string(),
                session_cookie: None,
                mobile: None,
                pending_flow: None,
                last_user: None,
                im_identity: None,
                avatar_cache: HashMap::new(),
                file_preview_cache: HashMap::new(),
            }),
        }
    }

    fn ensure_loaded(&self) -> Result<(), String> {
        let mut st = self.state.lock().unwrap();
        if st.loaded {
            return Ok(());
        }
        // The protected container can be unavailable during a device lock.
        // Leave the next status check free to retry a failed read.
        let saved = self.secrets.get(SECRET_KEY_SESSION)
            .map_err(|_| "暂时无法读取社区登录状态".to_string())?;
        st.loaded = true;
        if let Some(raw) = saved {
            if let Ok(saved) = serde_json::from_str::<SavedSession>(&raw) {
                if normalize_base_url(&saved.base_url).is_ok()
                    && !saved.cookie_name.is_empty()
                    && !saved.cookie_value.is_empty()
                {
                    st.base_url = saved.base_url;
                    st.mobile = saved.mobile;
                    let cookie = format!("{}={}", saved.cookie_name, saved.cookie_value);
                    if let Ok(Some(raw)) = self.secrets.get(PREVIEW_KEY) {
                        st.preview = serde_json::from_str::<CachedPreview>(&raw).ok()
                            .filter(|entry| entry.valid_for(&st.base_url, &cookie, now_ms()));
                        if st.preview.is_none() {
                            let _ = self.secrets.delete(PREVIEW_KEY);
                        }
                    }
                    st.inbox = inbox::Cache::load(self.secrets.as_ref(), &st.base_url, &cookie);
                    st.session_cookie = Some((saved.cookie_name, saved.cookie_value));
                }
            }
        }
        Ok(())
    }

    #[cfg(test)]
    fn persist_session(&self, base: &str, name: &str, value: &str, flow: Option<&PendingAuthFlow>) -> Result<(), String> {
        self.save_login(base, name, value, flow, None)
    }

    fn save_login(
        &self,
        base_url: &str,
        name: &str,
        value: &str,
        flow: Option<&PendingAuthFlow>,
        mobile: Option<renewal::Grant>,
    ) -> Result<(), String> {
        let mut st = self.state.lock().unwrap();
        if flow.is_some() && st.pending_flow.as_ref() != flow {
            return Err("本次授权已取消".to_string());
        }
        let saved = SavedSession {
            mobile,
            base_url: base_url.to_string(),
            cookie_name: name.to_string(),
            cookie_value: value.to_string(),
        };
        let raw = serde_json::to_string(&saved).map_err(|e| e.to_string())?;
        self.secrets
            .set(SECRET_KEY_SESSION, &raw)
            .map_err(|e| format!("保存社区登录态失败：{e}"))?;
        let _ = self.secrets.delete(RECONNECT_KEY);
        let _ = self.secrets.delete(PREVIEW_KEY);
        st.preview = None;
        let _ = st.inbox.clear(self.secrets.as_ref());
        st.loaded = true;
        st.base_url = base_url.to_string();
        st.last_user = None;
        st.avatar_cache.clear();
        st.file_preview_cache.clear();
        st.mobile = saved.mobile;
        st.session_cookie = Some((name.to_string(), value.to_string()));
        st.pending_flow = None;
        st.im_identity = None;
        Ok(())
    }

    // Only /api/state or a rejected renewal can invalidate login. A delayed
    // response must never discard a newer login or its pending OAuth flow.
    fn clear_session(&self, expected: Option<(&str, &str)>) -> bool {
        let mut st = self.state.lock().unwrap();
        if let Some((base_url, cookie)) = expected {
            if !st.matches_session(base_url, cookie) {
                return false;
            }
            if base_url == DEFAULT_COMMUNITY_URL && st.pending_flow.is_none() {
                let _ = self.secrets.set(RECONNECT_KEY, "1");
            }
        } else {
            let _ = self.secrets.delete(RECONNECT_KEY);
            st.pending_flow = None;
        }
        let _ = self.secrets.delete(SECRET_KEY_SESSION);
        let _ = self.secrets.delete(PREVIEW_KEY);
        st.preview = None;
        let _ = st.inbox.clear(self.secrets.as_ref());
        st.session_cookie = None;
        st.mobile = None;
        st.last_user = None;
        st.im_identity = None;
        st.avatar_cache.clear();
        st.file_preview_cache.clear();
        true
    }

    fn load_creds(&self) -> Result<(String, String), String> {
        self.ensure_loaded()?;
        let st = self.state.lock().unwrap();
        let Some((n, v)) = &st.session_cookie else {
            return Err("unauthorized: 请先登录 OpenBitFun 社区".to_string());
        };
        Ok((st.base_url.clone(), format!("{n}={v}")))
    }

    pub fn status_json(&self) -> Result<String, String> {
        self.ensure_loaded()?;
        let st = self.state.lock().unwrap();
        let (uid, uname, dev) = match &st.last_user {
            Some((id, name, d)) => (Value::String(id.clone()), Value::String(name.clone()), *d),
            None => (Value::Null, Value::Null, false),
        };
        Ok(json!({
            "connected": st.session_cookie.is_some(),
            "preview": st.preview.as_ref().map(|v| &v.preview),
            "previewAt": st.preview.as_ref().map(|v| v.saved_at),
            "cachedInbox": st.inbox.visible(),
            "baseUrl": st.base_url,
            "currentUserId": uid,
            "currentUserName": uname,
            "developer": dev,
            "pendingAuth": st.pending_flow.is_some(),
            "reconnect": st.session_cookie.is_none() && st.pending_flow.is_none()
                && self.secrets.get(RECONNECT_KEY).ok().flatten().as_deref() == Some("1"),
        })
        .to_string())
    }

    pub async fn start_login(&self, raw_url: Option<String>) -> Result<String, String> {
        let base_url = normalize_base_url(raw_url.as_deref().unwrap_or(DEFAULT_COMMUNITY_URL))?;

        let _ = self.secrets.delete(RECONNECT_KEY);
        // Check if local dev instance exposes passwordless test personas
        if is_local_url(&base_url) {
            if let Ok(resp) = self.http.get(format!("{base_url}/api/config")).send().await {
                if resp.status().is_success() {
                    if let Ok(cfg) = resp.json::<Value>().await {
                        if cfg.get("local").and_then(Value::as_bool) == Some(true) {
                            return Ok(json!({
                                "mode": "local",
                                "baseUrl": base_url,
                                "personas": [
                                    { "id": "chenmo", "name": "陈默", "role": "admin" },
                                    { "id": "linche", "name": "林澈", "role": "developer" },
                                    { "id": "suqing", "name": "苏晴", "role": "member" },
                                    { "id": "zhouyu", "name": "周屿", "role": "guest" }
                                ]
                            })
                            .to_string());
                        }
                    }
                }
            }
        }

        let resp = self
            .http
            .post(format!("{base_url}/api/auth/start"))
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .body("{}")
            .send()
            .await
            .map_err(|e| format!("无法连接社区服务：{e}"))?;

        let status = resp.status();
        let headers = resp.headers().clone();
        let body_text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(format!("社区登录初始化失败（HTTP {status}）"));
        }
        let body: Value = serde_json::from_str(&body_text)
            .map_err(|_| "社区登录响应格式无效".to_string())?;
        let url = body
            .get("url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if !url.starts_with("https://github.com/login/oauth/authorize?") {
            return Err("社区返回的授权地址不受支持".to_string());
        }
        let interval = body
            .get("interval")
            .and_then(Value::as_u64)
            .unwrap_or(3)
            .clamp(2, 15) as u32;
        let (cookie_name, cookie_value) = extract_named_cookie(&headers, FLOW_COOKIES)
            .ok_or_else(|| "社区未返回登录会话 Cookie".to_string())?;

        let mut st = self.state.lock().unwrap();
        st.pending_flow = Some(PendingAuthFlow {
            base_url: base_url.clone(),
            cookie_name,
            cookie_value,
        });
        Ok(json!({
            "mode": "github",
            "baseUrl": base_url,
            "url": url,
            "intervalSeconds": interval,
        })
        .to_string())
    }

    pub async fn poll_login(&self) -> Result<String, String> {
        let flow = {
            let st = self.state.lock().unwrap();
            st.pending_flow.clone()
        };
        let Some(flow) = flow else {
            return Ok(json!({ "status": "idle" }).to_string());
        };

        let resp = self
            .http
            .post(format!("{}/api/auth/poll", flow.base_url))
            .header("X-OBF-Mobile", "1")
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .header(COOKIE, format!("{}={}", flow.cookie_name, flow.cookie_value))
            .body("{}")
            .send()
            .await
            .map_err(|e| format!("检查社区登录状态失败：{e}"))?;

        let status = resp.status();
        let headers = resp.headers().clone();
        if matches!(status.as_u16(), 401 | 403) {
            let mut st = self.state.lock().unwrap();
            if st.pending_flow.as_ref() != Some(&flow) {
                return Ok(json!({ "status": "idle" }).to_string());
            }
            st.pending_flow = None;
        }
        if status.as_u16() == 403 {
            return Ok(json!({
                "status": "denied",
                "message": "当前 GitHub 账号暂未在受邀体验名单中"
            })
            .to_string());
        }
        if status.as_u16() == 401 {
            return Ok(json!({
                "status": "expired",
                "message": "GitHub 授权已失效，请重新登录"
            })
            .to_string());
        }
        if !status.is_success() {
            return Err(format!("社区授权校验失败（HTTP {status}）"));
        }
        let body: Value = resp
            .json()
            .await
            .map_err(|_| "社区授权响应解析失败".to_string())?;
        if body.get("pending").and_then(Value::as_bool) == Some(true) {
            return Ok(json!({ "status": "pending" }).to_string());
        }
        if body.get("ok").and_then(Value::as_bool) == Some(true) {
            let (name, value) = extract_named_cookie(&headers, SESSION_COOKIES)
                .ok_or_else(|| "社区未返回有效登录凭证".to_string())?;
            self.save_login(&flow.base_url, &name, &value, Some(&flow), renewal::Grant::from_login(&body, &value)?)?;
            return Ok(json!({
                "status": "authenticated",
                "baseUrl": flow.base_url,
            })
            .to_string());
        }
        Ok(json!({ "status": "pending" }).to_string())
    }

    pub async fn local_login(&self, raw_url: String, persona_id: String) -> Result<String, String> {
        let base_url = normalize_base_url(&raw_url)?;
        if !is_local_url(&base_url) {
            return Err("测试身份登录仅支持本机联调服务".to_string());
        }
        let resp = self
            .http
            .post(format!("{base_url}/api/local"))
            .header("X-OBF-Mobile", "1")
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({ "id": persona_id }))
            .send()
            .await
            .map_err(|e| format!("无法连接本机社区：{e}"))?;
        let status = resp.status();
        let headers = resp.headers().clone();
        if !status.is_success() {
            return Err(format!("本机身份登录失败（HTTP {status}）"));
        }
        let (name, value) = extract_named_cookie(&headers, SESSION_COOKIES)
            .ok_or_else(|| "本机社区未返回会话 Cookie".to_string())?;
        let body: Value = resp.json().await.map_err(|_| "本机社区登录响应无效")?;
        self.save_login(&base_url, &name, &value, None, renewal::Grant::from_login(&body, &value)?)?;
        Ok(json!({
            "status": "authenticated",
            "baseUrl": base_url,
        })
        .to_string())
    }

    pub fn cancel_login(&self) {
        let mut st = self.state.lock().unwrap();
        st.pending_flow = None;
    }

    pub async fn fetch_snapshot(&self, include_issues: bool) -> Result<String, String> {
        let (base_url, mut cookie_hdr) = self.credentials().await?;
        // The full projection embeds every issue's comments, board and decisions.
        // The lobby projection still includes authentication, users, jobs and agent messages.
        let url = if include_issues {
            format!("{base_url}/api/state")
        } else {
            format!("{base_url}/api/state?compact=true&focus=lobby")
        };
        let mut resp = match self.http.get(&url).header(COOKIE, &cookie_hdr).send().await {
            Ok(r) => r,
            Err(e) if is_retryable_transport_err(&e) => self
                .http
                .get(&url)
                .header(COOKIE, &cookie_hdr)
                .send()
                .await
                .map_err(|e2| format!("同步社区状态失败：{e2}"))?,
            Err(e) => return Err(format!("同步社区状态失败：{e}")),
        };

        // Handle a server-side access timeout even when the device clock is behind.
        if resp.status().as_u16() == 401 && renewal::family(&cookie_hdr).is_some() {
            (_, cookie_hdr) = self.renew(&base_url, &cookie_hdr).await?;
            resp = self.http.get(&url).header(COOKIE, &cookie_hdr).send().await
                .map_err(|_| "续期后暂时无法同步社区状态")?;
        }
        if resp.status().as_u16() == 401 {
            if self.clear_session(Some((&base_url, &cookie_hdr))) {
                return Err("unauthorized: 社区会话已到期，请重新连接".to_string());
            }
            return Err("社区账号已切换".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("读取社区状态失败（HTTP {}）", resp.status()));
        }
        let raw_state: Value = resp
            .json()
            .await
            .map_err(|_| "社区状态解析失败".to_string())?;

        // Current servers include the repo in /api/state. Avoid a second
        // round trip on every foreground sync, especially on mobile data.
        let repo = if let Some(repo) = raw_state.get("repo").and_then(Value::as_str) {
            repo.to_owned()
        } else {
            match self.http.get(format!("{base_url}/api/config")).header(COOKIE, &cookie_hdr).send().await {
                Ok(r) if r.status().is_success() => r.json::<Value>().await.ok()
                    .and_then(|v| v.get("repo").and_then(Value::as_str).map(str::to_string))
                    .unwrap_or_else(|| "openBitFun".to_string()),
                _ => "openBitFun".to_string(),
            }
        };

        let is_dev = raw_state
            .get("developer")
            .and_then(Value::as_bool)
            .unwrap_or(false);

        // Older servers ignore compact=true and return the complete snapshot.
        let issues_deferred = is_dev && !include_issues && raw_state.get("issueIndex").is_some();
        let digest_raw = if is_dev && !issues_deferred {
            match self
                .http
                .get(format!("{base_url}/api/issues/digest"))
                .header(COOKIE, &cookie_hdr)
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => r.json::<Value>().await.ok(),
                _ => None,
            }
        } else {
            None
        };

        let mut projected = project_raw_state(&base_url, &repo, &raw_state, digest_raw.as_ref());
        projected["issuesDeferred"] = json!(issues_deferred);
        let uid = projected
            .get("currentUserId")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let uname = projected
            .get("currentUserName")
            .and_then(Value::as_str)
            .unwrap_or("成员")
            .to_string();
        let mut st = self.state.lock().unwrap();
        if !st.matches_session(&base_url, &cookie_hdr) {
            return Err("社区账号已切换".to_string());
        }
        if !uid.is_empty() {
            if st.inbox.data.snapshot(&projected) {
                st.refresh_inbox_avatars();
                st.inbox.save(self.secrets.as_ref(), &base_url, &cookie_hdr);
            }
            st.last_user = Some((uid, uname, is_dev));
            let mut preview = CommunityPreview::from_snapshot(&projected);
            if issues_deferred && let Some(previous) = &st.preview {
                preview.issues.clone_from(&previous.preview.issues);
            }
            let now = now_ms();
            // Background sync runs every ten seconds. Avoid writing for
            // changes to live presence, message counters or timestamps.
            if st.preview.as_ref().is_none_or(|old| {
                old.preview != preview || now.saturating_sub(old.saved_at) >= 15 * 60 * 1000
            }) {
                let entry = CachedPreview {
                    session_tag: CachedPreview::tag(&base_url, &cookie_hdr),
                    saved_at: now,
                    preview,
                };
                if let Ok(raw) = serde_json::to_string(&entry) {
                    if self.secrets.set(PREVIEW_KEY, &raw).is_ok() {
                        st.preview = Some(entry);
                    }
                }
            }
        }
        Ok(projected.to_string())
    }

    pub async fn logout(&self) -> Result<(), String> {
        self.ensure_loaded()?;
        let queued = self.queue_revocation();
        if !matches!(queued, Ok(false)) {
            self.clear_session(None);
            return queued.map(|_| ());
        }
        let creds = {
            let st = self.state.lock().unwrap();
            st.session_cookie
                .as_ref()
                .map(|(n, v)| (st.base_url.clone(), format!("{n}={v}")))
        };
        self.clear_session(None);
        if let Some((base_url, cookie_hdr)) = creds {
            let _ = self
                .http
                .post(format!("{base_url}/api/logout"))
                .header("X-OBF-Client", "community")
                .header("Content-Type", "application/json")
                .header(COOKIE, cookie_hdr)
                .body("{}")
                .send()
                .await;
        }
        Ok(())
    }

    // The gateway only allows a single active Web IM session. Automatic
    // reads and sends must never displace another client.
    pub async fn reconnect_im(&self) -> Result<bool, String> {
        let (base, cookie) = self.credentials().await?;
        self.open_im_session(&base, &cookie, true).await?;
        Ok(true)
    }

    async fn open_im_session(
        &self,
        base_url: &str,
        cookie_hdr: &str,
        reconnect: bool,
    ) -> Result<(String, String), String> {
        if !reconnect && let Some(id) = self.state.lock().unwrap().im_identity.clone() {
            return Ok(id);
        }
        let mut request = self
            .http
            .post(format!("{base_url}/im/session"))
            .header(ORIGIN, base_url)
            .header(COOKIE, cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .body("{}");
        if reconnect {
            request = request.header("X-OBF-Reconnect", "1");
        }
        let resp = request.send().await
            .map_err(|e| format!("连接社区消息服务失败：{e}"))?;
        let resp = check_im_conflict(resp).await?;
        if resp.status().as_u16() == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("社区消息服务不可用（HTTP {}）", resp.status()));
        }
        let body: Value = resp
            .json()
            .await
            .map_err(|_| "社区消息会话响应解析失败".to_string())?;
        let user_id = body
            .get("userID")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let nickname = body
            .get("nickname")
            .and_then(Value::as_str)
            .unwrap_or("成员")
            .to_string();
        if user_id.is_empty() {
            return Err("社区未返回有效的消息身份".to_string());
        }
        let mut st = self.state.lock().unwrap();
        if !st.matches_session(base_url, cookie_hdr) {
            return Err("社区账号已切换".to_string());
        }
        st.im_identity = Some((user_id.clone(), nickname.clone()));
        Ok((user_id, nickname))
    }

    pub async fn fetch_im_index(&self) -> Result<String, String> {
        let (base_url, cookie_hdr) = self.credentials().await?;
        let url = format!("{base_url}/im/index");
        let send_idx = || {
            self.http
                .post(&url)
                .header(ORIGIN, &base_url)
                .header(COOKIE, &cookie_hdr)
                .header("X-OBF-Client", "community")
                .header("Content-Type", "application/json")
                .body("{}")
                .send()
        };
        let resp = match send_idx().await {
            Ok(r) => r,
            Err(e) if is_retryable_transport_err(&e) => send_idx()
                .await
                .map_err(|e2| format!("获取社区未读数失败：{e2}"))?,
            Err(e) => return Err(format!("获取社区未读数失败：{e}")),
        };
        let code = resp.status().as_u16();
        let resp = check_im_conflict(resp).await?;
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("获取社区未读数失败（HTTP {code}）"));
        }
        let body: Value = resp.json().await.map_err(|_| "社区会话列表解析失败".to_string())?;
        let items = body.get("items").and_then(Value::as_array)
            .ok_or_else(|| "社区会话列表缺失".to_string())?;
        self.update_inbox(&base_url, &cookie_hdr, |cache| cache.index(items));
        Ok(json!({ "items": items }).to_string())
    }

    pub async fn fetch_messages(
        &self,
        space: String,
        before: Option<u64>,
        after: Option<u64>,
    ) -> Result<String, String> {
        let space = space.trim().to_string();
        if space.is_empty() || space.len() > 96 {
            return Err("会话标识无效".to_string());
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let mut payload = json!({ "space": space });
        if let Some(b) = before {
            if b > 0 {
                payload["before"] = json!(b);
            }
        } else if let Some(a) = after {
            if a > 0 {
                payload["after"] = json!(a);
            }
        }
        let url = format!("{base_url}/im/history");
        let send_hist = || {
            self.http
                .post(&url)
                .header(ORIGIN, &base_url)
                .header(COOKIE, &cookie_hdr)
                .header("X-OBF-Client", "community")
                .header("Content-Type", "application/json")
                .json(&payload)
                .send()
        };
        let resp = match send_hist().await {
            Ok(r) => r,
            Err(e) if is_retryable_transport_err(&e) => send_hist()
                .await
                .map_err(|e2| format!("读取社区消息失败：{e2}"))?,
            Err(e) => return Err(format!("读取社区消息失败：{e}")),
        };
        let code = resp.status().as_u16();
        let resp = check_im_conflict(resp).await?;
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("读取社区消息失败（HTTP {code}）"));
        }
        let body: Value = resp
            .json()
            .await
            .map_err(|_| "社区消息响应解析失败".to_string())?;
        let newest = body.get("newest").and_then(Value::as_u64).unwrap_or(0);
        let begin = body.get("begin").and_then(Value::as_u64).unwrap_or(0);
        let end = body.get("end").and_then(Value::as_u64).unwrap_or(0);
        let revoke_before = body.get("revokeBefore").and_then(Value::as_i64);
        let messages: Vec<Value> = body
            .get("messages")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .map(|m| {
                        let mut obj = json!({
                            "id": m.get("id").and_then(Value::as_str).unwrap_or(""),
                            "space": m.get("space").and_then(Value::as_str).unwrap_or(&space),
                            "seq": m.get("seq").and_then(Value::as_u64).unwrap_or(0),
                            "senderId": m.get("senderId").and_then(Value::as_str).unwrap_or(""),
                            "time": m.get("time").and_then(Value::as_str).unwrap_or(""),
                            "text": m.get("text").and_then(Value::as_str).unwrap_or(""),
                        });
                        if let Some(ex) = m.get("ex").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                            obj["ex"] = json!(ex);
                        }
                        if let Some(kind) = m.get("kind").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                            obj["kind"] = json!(kind);
                        }
                        obj
                    })
                    .collect()
            })
            .unwrap_or_default();
        if before.unwrap_or(0) == 0 {
            self.update_inbox(&base_url, &cookie_hdr, |cache| {
                cache.history(&space, &messages, after.unwrap_or(0) > 0)
            });
        }
        Ok(json!({
            "space": space,
            "newest": newest,
            "begin": begin,
            "end": end,
            "revokeBefore": revoke_before,
            "messages": messages,
        })
        .to_string())
    }

    pub async fn mark_read(&self, space: String, seq: u64) -> Result<bool, String> {
        if seq == 0 {
            return Ok(true);
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .post(format!("{base_url}/im/read"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({ "space": space, "seq": seq }))
            .send()
            .await
            .map_err(|e| format!("标记已读失败：{e}"))?;
        if resp.status().as_u16() == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if resp.status().is_success() {
            self.update_inbox(&base_url, &cookie_hdr, |cache| cache.read(&space, seq));
            return Ok(true);
        }
        Ok(false)
    }

    pub async fn send_message(
        &self,
        space: String,
        text: String,
        ex: Option<String>,
    ) -> Result<String, String> {
        let space = space.trim().to_string();
        let trimmed = text.trim();
        if space.is_empty() || space.len() > 96 {
            return Err("会话标识无效".to_string());
        }
        if trimmed.is_empty() || trimmed.len() > 2400 {
            return Err("消息不能为空且不超过 2400 字节".to_string());
        }
        let clean_ex = match ex.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(s) => {
                if s.len() > 96 || !s.starts_with("obf:") {
                    return Err("消息扩展标记格式无效".to_string());
                }
                Some(s.to_string())
            }
            None => None,
        };
        let (base_url, cookie_hdr) = self.credentials().await?;
        let (user_id, nickname) = self.open_im_session(&base_url, &cookie_hdr, false).await?;

        let open_resp = self
            .http
            .post(format!("{base_url}/im/open"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({ "space": space }))
            .send()
            .await
            .map_err(|e| format!("打开社区会话失败：{e}"))?;
        let open_resp = check_im_conflict(open_resp).await?;
        if open_resp.status().as_u16() == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !open_resp.status().is_success() {
            return Err(format!("无法进入该会话（HTTP {}）", open_resp.status()));
        }
        let target: Value = open_resp
            .json()
            .await
            .map_err(|_| "社区会话目标解析失败".to_string())?;
        let group_id = target
            .get("groupID")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let recv_id = target
            .get("recvID")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if group_id.is_empty() && recv_id.is_empty() {
            return Err("社区会话缺少接收目标".to_string());
        }

        let ws_base = if let Some(rest) = base_url.strip_prefix("https://") {
            format!("wss://{rest}")
        } else if let Some(rest) = base_url.strip_prefix("http://") {
            format!("ws://{rest}")
        } else {
            return Err("不支持的社区协议".to_string());
        };
        let op_id = uuid::Uuid::new_v4().to_string();
        let ws_url = format!(
            "{ws_base}/im/ws?sendID={}&platformID=5&sdkType=js&isBackground=false&operationID={}",
            urlencoding::encode(&user_id),
            urlencoding::encode(&op_id)
        );
        let mut req = ws_url
            .into_client_request()
            .map_err(|e| format!("构造消息连接请求失败：{e}"))?;
        req.headers_mut().insert(
            ORIGIN,
            reqwest::header::HeaderValue::from_str(&base_url)
                .map_err(|_| "社区 Origin 无效".to_string())?,
        );
        req.headers_mut().insert(
            COOKIE,
            reqwest::header::HeaderValue::from_str(&cookie_hdr)
                .map_err(|_| "社区登录凭证无效".to_string())?,
        );

        let connector = if base_url.starts_with("https://") {
            let mut roots = rustls::RootCertStore::empty();
            roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            let tls_cfg = rustls::ClientConfig::builder()
                .with_root_certificates(roots)
                .with_no_client_auth();
            Some(tokio_tungstenite::Connector::Rustls(Arc::new(tls_cfg)))
        } else {
            None
        };

        let (mut ws, _) = tokio::time::timeout(
            Duration::from_secs(10),
            tokio_tungstenite::connect_async_tls_with_config(req, None, false, connector),
        )
        .await
        .map_err(|_| "连接社区消息通道超时".to_string())?
        .map_err(|e| format!("连接社区消息通道失败：{e}"))?;

        let client_msg_id = uuid::Uuid::new_v4().to_string();
        let msg_incr = uuid::Uuid::new_v4().to_string();
        let ts = now_ms() as u64;
        let proto = encode_openim_msg_data(
            &user_id,
            &recv_id,
            &group_id,
            &client_msg_id,
            &nickname,
            trimmed,
            ts,
            clean_ex.as_deref(),
        );
        let data_b64 = base64::engine::general_purpose::STANDARD.encode(proto);
        let envelope = json!({
            "reqIdentifier": 1003,
            "sendID": user_id,
            "operationID": msg_incr,
            "msgIncr": msg_incr,
            "data": data_b64,
        })
        .to_string();
        ws.send(WsMessage::Binary(envelope.into_bytes().into()))
            .await
            .map_err(|e| format!("发送消息失败：{e}"))?;

        let ack_result = tokio::time::timeout(Duration::from_secs(10), async {
            while let Some(frame) = ws.next().await {
                let msg = frame.map_err(|e| format!("等待发送确认失败：{e}"))?;
                match msg {
                    WsMessage::Binary(bin) => {
                        let Ok(pkt) = serde_json::from_slice::<Value>(&bin) else {
                            continue;
                        };
                        if pkt.get("reqIdentifier").and_then(Value::as_i64) == Some(1003)
                            && pkt.get("msgIncr").and_then(Value::as_str) == Some(msg_incr.as_str())
                        {
                            let err_code = pkt.get("errCode").and_then(Value::as_i64).unwrap_or(-1);
                            if err_code == 0 {
                                return Ok(());
                            }
                            let err_msg = pkt
                                .get("errMsg")
                                .and_then(Value::as_str)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("消息发送未获社区确认");
                            return Err(format!("{err_msg} (code {err_code})"));
                        }
                    }
                    WsMessage::Close(_) => {
                        return Err("消息通道在确认前已关闭，请刷新核对".to_string());
                    }
                    _ => continue,
                }
            }
            Err("消息通道已断开，请刷新核对".to_string())
        })
        .await
        .map_err(|_| "等待社区发送确认超时，请刷新核对".to_string())?;

        let _ = ws.close(None).await;
        ack_result?;

        Ok(json!({
            "ok": true,
            "clientMsgId": client_msg_id,
            "space": space,
            "text": trimmed,
            "time": ts,
            "ex": clean_ex,
        })
        .to_string())
    }

    pub async fn revoke_message(&self, space: String, message_id: String) -> Result<bool, String> {
        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .post(format!("{base_url}/im/revoke"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({ "space": space, "id": message_id }))
            .send()
            .await
            .map_err(|e| format!("撤回消息失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            let err_code = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string));
            if code == 409 && err_code.as_deref() == Some("revoke_expired") {
                return Err("revoke_expired: 消息发出已超过 2 分钟，无法撤回".to_string());
            }
            return Err(format!("无法撤回消息（HTTP {code}）"));
        }
        self.update_inbox(&base_url, &cookie_hdr, |cache| cache.revoke(&space, &message_id));
        Ok(true)
    }

    pub async fn fetch_avatar(&self, version: String) -> Result<String, String> {
        let version = version.trim().to_string();
        if !is_hex32(&version) {
            return Err("头像版本标识无效".to_string());
        }
        if let Some(cached) = self.state.lock().unwrap().avatar_cache.get(&version).cloned() {
            return Ok(cached);
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .get(format!("{base_url}/api/avatars/{version}"))
            .header(COOKIE, &cookie_hdr)
            .send()
            .await
            .map_err(|e| format!("加载头像失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("头像不可用（HTTP {code}）"));
        }
        let bytes = resp.bytes().await.map_err(|e| format!("读取头像失败：{e}"))?;
        if bytes.is_empty() || bytes.len() > MAX_AVATAR_BYTES {
            return Err("头像文件大小无效".to_string());
        }
        let mime = detect_image_mime(&bytes).ok_or_else(|| "不支持的头像格式".to_string())?;
        let uri = format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&bytes)
        );
        {
            let mut st = self.state.lock().unwrap();
            if !st.matches_session(&base_url, &cookie_hdr) {
                return Err("社区账号已切换".to_string());
            }
            if st.avatar_cache.len() >= 128 {
                st.avatar_cache.clear();
            }
            st.avatar_cache.insert(version, uri.clone());
            if st.refresh_inbox_avatars() {
                st.inbox.save(self.secrets.as_ref(), &base_url, &cookie_hdr);
            }
        }
        Ok(uri)
    }

    pub async fn fetch_chat_file_preview(
        &self,
        file_id: String,
        name: String,
    ) -> Result<String, String> {
        let file_id = file_id.trim().to_string();
        let name = name.trim().to_string();
        if !is_hex32(&file_id) || !is_valid_chat_filename(&name) {
            return Err("附件标识或文件名无效".to_string());
        }
        let cache_key = format!("{file_id}:{name}");
        if let Some(cached) = self
            .state
            .lock()
            .unwrap()
            .file_preview_cache
            .get(&cache_key)
            .cloned()
        {
            return Ok(cached);
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let url = format!(
            "{base_url}/api/chat-files/{file_id}?name={}&preview=true",
            urlencoding::encode(&name)
        );
        let resp = self
            .http
            .get(url)
            .header(COOKIE, &cookie_hdr)
            .send()
            .await
            .map_err(|e| format!("加载图片预览失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("预览不可用（HTTP {code}）"));
        }
        let bytes = resp.bytes().await.map_err(|e| format!("读取预览失败：{e}"))?;
        if bytes.is_empty() || bytes.len() > MAX_CHAT_FILE_BYTES {
            return Err("预览文件超出大小限制".to_string());
        }
        let mime = detect_image_mime(&bytes).ok_or_else(|| "不支持的图片预览格式".to_string())?;
        let uri = format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&bytes)
        );
        {
            let mut st = self.state.lock().unwrap();
            if st.file_preview_cache.len() >= 64 {
                st.file_preview_cache.clear();
            }
            st.file_preview_cache.insert(cache_key, uri.clone());
        }
        Ok(uri)
    }

    pub async fn upload_chat_file(
        &self,
        space: String,
        name: String,
        data_base64: String,
    ) -> Result<String, String> {
        let space = space.trim().to_string();
        let name = name.trim().to_string();
        if space.is_empty() || space.len() > 96 {
            return Err("会话标识无效".to_string());
        }
        if !is_valid_chat_filename(&name) {
            return Err("文件名无效".to_string());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data_base64.trim())
            .map_err(|_| "附件数据编码无效".to_string())?;
        if bytes.is_empty() || bytes.len() > MAX_CHAT_FILE_BYTES {
            return Err("附件大小需在 1 字节到 4 MiB 之间".to_string());
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let enc_space = urlencoding::encode(&space);
        let enc_name = urlencoding::encode(&name);
        let resp = self
            .http
            .post(format!(
                "{base_url}/api/chat-files?space={enc_space}&name={enc_name}"
            ))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .map_err(|e| format!("上传附件失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            let msg = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| format!("上传附件失败（HTTP {code}）"));
            return Err(msg);
        }
        let body: Value = resp
            .json()
            .await
            .map_err(|_| "上传响应解析失败".to_string())?;
        let id = body
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_hex32(s))
            .ok_or_else(|| "社区未返回有效附件 ID".to_string())?;
        let url = format!("{base_url}/api/chat-files/{id}?name={enc_name}");
        Ok(json!({
            "id": id,
            "name": name,
            "url": url,
        })
        .to_string())
    }

    pub async fn invite_lobby_assistant(&self, message_id: String) -> Result<String, String> {
        let mid = message_id.trim().to_string();
        if !mid.starts_with("im-") {
            return Err("仅支持基于已发送的大厅消息唤起助理".to_string());
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .post(format!("{base_url}/api/action"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({
                "key": uuid::Uuid::new_v4().to_string(),
                "op": "lobbyInvite",
                "space": "lobby",
                "message": mid,
            }))
            .send()
            .await
            .map_err(|e| format!("唤起助理失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if code == 409 {
            return Ok("{}".to_string());
        }
        if !resp.status().is_success() {
            let msg = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| format!("唤起助理失败（HTTP {code}）"));
            return Err(msg);
        }
        let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
        Ok(body.to_string())
    }

    pub async fn toggle_issue_vote(&self, issue_id: String) -> Result<bool, String> {
        let issue_id = issue_id.trim().to_string();
        if issue_id.is_empty() || issue_id.len() > 96 {
            return Err("议题编号无效".to_string());
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .post(format!("{base_url}/api/action"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({
                "key": uuid::Uuid::new_v4().to_string(),
                "op": "vote",
                "space": issue_id,
            }))
            .send()
            .await
            .map_err(|e| format!("投票请求失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            let msg = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| format!("投票失败（HTTP {code}）"));
            return Err(msg);
        }
        Ok(true)
    }

    pub async fn create_issue(
        &self,
        title: String,
        text: String,
        category: String,
        milestone: Option<String>,
        source_message_id: Option<String>,
    ) -> Result<String, String> {
        let title = title.trim().to_string();
        let text = text.trim().to_string();
        if title.is_empty() || title.chars().count() > 160 {
            return Err("议题标题需在 1 到 160 字之间".to_string());
        }
        if text.is_empty() || text.chars().count() > 6000 {
            return Err("议题内容需在 1 到 6000 字之间".to_string());
        }
        let cat = match category.trim() {
            "bug" | "feature" | "perf" | "praise" | "other" => category.trim(),
            _ => "feature",
        };
        let mut payload = json!({
            "key": uuid::Uuid::new_v4().to_string(),
            "op": "createIssue",
            "title": title,
            "text": text,
            "category": cat,
        });
        if let Some(ms) = milestone.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            payload["milestone"] = json!(ms);
        }
        if let Some(mid) = source_message_id
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("im-"))
        {
            payload["space"] = json!("lobby");
            payload["message"] = json!(mid);
        }

        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .post(format!("{base_url}/api/action"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("创建议题失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            let msg = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| format!("创建议题失败（HTTP {code}）"));
            return Err(msg);
        }
        let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
        Ok(body.to_string())
    }

    pub async fn decide_proposal(
        &self,
        issue_id: String,
        proposal_id: String,
        approve: bool,
    ) -> Result<bool, String> {
        let issue_id = issue_id.trim().to_string();
        let proposal_id = proposal_id.trim().to_string();
        if issue_id.is_empty() || proposal_id.is_empty() {
            return Err("提案参数不完整".to_string());
        }
        let (base_url, cookie_hdr) = self.credentials().await?;
        let resp = self
            .http
            .post(format!("{base_url}/api/action"))
            .header(ORIGIN, &base_url)
            .header(COOKIE, &cookie_hdr)
            .header("X-OBF-Client", "community")
            .header("Content-Type", "application/json")
            .json(&json!({
                "key": uuid::Uuid::new_v4().to_string(),
                "op": if approve { "confirm" } else { "reject" },
                "space": issue_id,
                "proposal": proposal_id,
            }))
            .send()
            .await
            .map_err(|e| format!("提交提案决定失败：{e}"))?;
        let code = resp.status().as_u16();
        if code == 401 {
            return Err(REQUEST_UNAUTHORIZED.to_string());
        }
        if !resp.status().is_success() {
            let msg = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| format!("提交提案决定失败（HTTP {code}）"));
            return Err(msg);
        }
        Ok(true)
    }
}

fn write_varint(buf: &mut Vec<u8>, mut v: u64) {
    loop {
        let mut b = (v & 0x7f) as u8;
        v >>= 7;
        if v != 0 {
            b |= 0x80;
        }
        buf.push(b);
        if v == 0 {
            break;
        }
    }
}

fn write_bytes_field(buf: &mut Vec<u8>, tag: u64, data: &[u8]) {
    write_varint(buf, tag);
    write_varint(buf, data.len() as u64);
    buf.extend_from_slice(data);
}

fn write_varint_field(buf: &mut Vec<u8>, tag: u64, v: u64) {
    write_varint(buf, tag);
    write_varint(buf, v);
}

/// Encodes `sdkws.MsgData` matching `OpenBitFun-Community/deploy/openim/web/text.js`.
pub fn encode_openim_msg_data(
    send_id: &str,
    recv_id: &str,
    group_id: &str,
    client_msg_id: &str,
    nickname: &str,
    text: &str,
    create_time_ms: u64,
    ex: Option<&str>,
) -> Vec<u8> {
    let mut buf = Vec::with_capacity(text.len() + 160);
    write_bytes_field(&mut buf, 10, send_id.as_bytes());
    if !recv_id.is_empty() {
        write_bytes_field(&mut buf, 18, recv_id.as_bytes());
    }
    if !group_id.is_empty() {
        write_bytes_field(&mut buf, 26, group_id.as_bytes());
    }
    write_bytes_field(&mut buf, 34, client_msg_id.as_bytes());
    write_varint_field(&mut buf, 48, 5); // senderPlatformID = Web
    write_bytes_field(&mut buf, 58, nickname.as_bytes());
    write_varint_field(&mut buf, 72, if !group_id.is_empty() { 3 } else { 1 }); // sessionType
    write_varint_field(&mut buf, 80, 100); // msgFrom = User
    write_varint_field(&mut buf, 88, 101); // contentType = Text
    let content_json = json!({ "content": text }).to_string();
    write_bytes_field(&mut buf, 98, content_json.as_bytes());
    write_varint_field(&mut buf, 128, create_time_ms); // tag [0x80, 0x01]
    write_varint_field(&mut buf, 136, 1); // status = Sending, tag [0x88, 0x01]
    // sdkws.MsgData.ex (field 23): tag (23 << 3) | 2 = 186
    if let Some(ex_str) = ex.filter(|s| !s.is_empty()) {
        write_bytes_field(&mut buf, 186, ex_str.as_bytes());
    }
    buf
}

/// Projects Community's `/api/state` (and optional `/api/issues/digest`) into a clean,
/// bounded `CommunitySnapshot` JSON payload for the mobile 3D island.
pub fn project_raw_state(
    base_url: &str,
    repo: &str,
    raw: &Value,
    digest_raw: Option<&Value>,
) -> Value {
    let current_user_id = raw
        .get("currentUserId")
        .and_then(Value::as_str)
        .unwrap_or("");
    let developer = raw
        .get("developer")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let version = raw.get("version").and_then(Value::as_i64).unwrap_or(0);

    let mut current_user_name = String::new();
    let mut current_user_admin = false;
    let users: Vec<Value> = raw
        .get("users")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|u| {
                    let id = u.get("id").and_then(Value::as_str).unwrap_or("");
                    let name = u.get("name").and_then(Value::as_str).unwrap_or("成员");
                    let role = u.get("role").and_then(Value::as_str).unwrap_or("member");
                    if id == current_user_id {
                        current_user_name = name.to_string();
                        current_user_admin = role == "admin";
                    }
                    json!({
                        "id": id,
                        "name": name,
                        "role": role,
                        "avatarVersion": u.get("avatarVersion").and_then(Value::as_str),
                        "online": u.get("online").and_then(Value::as_bool).unwrap_or(false),
                        "connected": u.get("connected").and_then(Value::as_bool).unwrap_or(false),
                        "removed": u.get("removed").and_then(Value::as_bool).unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let issues: Vec<Value> = raw
        .get("spaces")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter(|s| {
                    s.get("kind").and_then(Value::as_str) == Some("issue")
                        && !s.get("archived").and_then(Value::as_bool).unwrap_or(false)
                })
                .take(20)
                .map(|s| {
                    let data = s.get("data").unwrap_or(&Value::Null);
                    let plan = s.get("plan").unwrap_or(&Value::Null);
                    let feedback = s.get("feedback").unwrap_or(&Value::Null);
                    let is_closed = data.get("closed").and_then(Value::as_bool) == Some(true);
                    let status = if is_closed {
                        "closed"
                    } else {
                        plan.get("progress")
                            .or_else(|| data.get("progress"))
                            .or_else(|| data.get("status"))
                            .and_then(Value::as_str)
                            .unwrap_or("open")
                    };
                    let mentions = feedback
                        .get("total")
                        .or_else(|| feedback.get("lobby"))
                        .or_else(|| data.get("mentions"))
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                    let assignee_id = plan
                        .get("assignee")
                        .or_else(|| data.get("assignee"))
                        .and_then(Value::as_str)
                        .or_else(|| s.get("owner").and_then(Value::as_str));
                    let milestone_id = plan
                        .get("milestone")
                        .or_else(|| data.get("milestone"))
                        .and_then(Value::as_str);
                    let proposal = s.get("proposal").and_then(|p| {
                        let pid = p.get("id").and_then(Value::as_str).unwrap_or("");
                        if !p.is_object() || pid.is_empty() {
                            return None;
                        }
                        let checks: Vec<Value> = p
                            .get("checks")
                            .and_then(Value::as_array)
                            .map(|list| {
                                list.iter()
                                    .filter_map(Value::as_str)
                                    .map(|c| json!(c))
                                    .collect()
                            })
                            .unwrap_or_default();
                        Some(json!({
                            "id": pid,
                            "title": p.get("title").and_then(Value::as_str).unwrap_or("待审方案"),
                            "author": p.get("author").and_then(Value::as_str),
                            "checks": checks,
                        }))
                    });
                    json!({
                        "id": s.get("id").and_then(Value::as_str).unwrap_or(""),
                        "title": s.get("title").and_then(Value::as_str).unwrap_or("未命名议题"),
                        "number": s.get("number").and_then(Value::as_i64),
                        "owner": s.get("owner").and_then(Value::as_str),
                        "assigneeId": assignee_id,
                        "votes": s.get("votes").and_then(Value::as_u64).unwrap_or(0),
                        "myVoted": s.get("myVoted").and_then(Value::as_bool).unwrap_or(false),
                        "status": status,
                        "milestoneId": milestone_id,
                        "mentions": mentions,
                        "proposal": proposal,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let milestones: Vec<Value> = raw
        .get("milestones")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .take(12)
                .map(|m| {
                    let id = m.get("id").and_then(Value::as_str).unwrap_or("");
                    let ver = m
                        .get("version")
                        .or_else(|| m.get("tag"))
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let title = m
                        .get("title")
                        .or_else(|| m.get("theme"))
                        .or_else(|| m.get("zh").and_then(|z| z.get("title")))
                        .and_then(Value::as_str)
                        .unwrap_or(ver);
                    let state = m
                        .get("state")
                        .or_else(|| m.get("status"))
                        .and_then(Value::as_str)
                        .unwrap_or("planned");
                    let target_date = m
                        .get("target")
                        .or_else(|| m.get("targetDate"))
                        .or_else(|| m.get("date"))
                        .and_then(Value::as_str);
                    let issue_count = m
                        .get("issueCount")
                        .or_else(|| m.get("total"))
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                    let closed_count = m
                        .get("closedCount")
                        .or_else(|| m.get("done"))
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                    json!({
                        "id": id,
                        "version": ver,
                        "title": title,
                        "state": state,
                        "targetDate": target_date,
                        "issueCount": issue_count,
                        "closedCount": closed_count,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let announcements: Vec<Value> = raw
        .get("announcements")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .take(5)
                .map(|a| {
                    json!({
                        "id": a.get("id").and_then(Value::as_str).unwrap_or(""),
                        "title": a.get("title").and_then(Value::as_str).unwrap_or(""),
                        "body": a.get("body").or_else(|| a.get("text")).and_then(Value::as_str).unwrap_or(""),
                        "pinned": a.get("pinned").and_then(Value::as_bool).unwrap_or(false),
                        "createdAt": a.get("time").or_else(|| a.get("createdAt")).and_then(Value::as_str),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let jobs: Vec<Value> = raw
        .get("jobs")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .take(10)
                .map(|j| {
                    json!({
                        "id": j.get("id").and_then(Value::as_str).unwrap_or(""),
                        "space": j.get("space").and_then(Value::as_str).unwrap_or(""),
                        "state": j.get("state").and_then(Value::as_str).unwrap_or(""),
                        "permission": j.get("permission").and_then(Value::as_bool).unwrap_or(false),
                        "reason": j.get("reason").and_then(Value::as_str),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let assistant = raw.get("assistant").filter(|v| !v.is_null()).map(|a| {
        json!({
            "connected": true,
            "provider": a.get("provider").and_then(Value::as_str),
            "here": a.get("here").and_then(Value::as_i64).unwrap_or(0) == 1,
        })
    });

    let ld = raw.get("lobbyDigest").unwrap_or(&Value::Null);
    let enabled = ld.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    let last_run_at = ld
        .get("lastRun")
        .or_else(|| ld.get("lastRunAt"))
        .and_then(Value::as_str);

    let mut bug_count = ld.get("bugs").and_then(Value::as_u64).unwrap_or(0);
    let mut feature_count = ld.get("features").and_then(Value::as_u64).unwrap_or(0);
    let mut praise_count = ld.get("praise").and_then(Value::as_u64).unwrap_or(0);
    let mut digest_items: Vec<Value> = Vec::new();
    if let Some(dr) = digest_raw {
        if let Some(items) = dr.get("items").and_then(Value::as_array) {
            for item in items.iter().take(8) {
                let kind = item
                    .get("kind")
                    .or_else(|| item.get("category"))
                    .and_then(Value::as_str)
                    .unwrap_or("note");
                match kind {
                    "bug" => bug_count = bug_count.max(1),
                    "feature" | "suggestion" => feature_count = feature_count.max(1),
                    "praise" => praise_count = praise_count.max(1),
                    _ => {}
                }
                digest_items.push(json!({
                    "kind": kind,
                    "title": item.get("title").or_else(|| item.get("summary")).and_then(Value::as_str).unwrap_or(""),
                    "mentions": item.get("mentions").and_then(Value::as_u64).unwrap_or(1),
                }));
            }
        }
        if let Some(counts) = dr.get("counts") {
            bug_count = counts.get("bug").or_else(|| counts.get("bugs")).and_then(Value::as_u64).unwrap_or(bug_count);
            feature_count = counts.get("feature").or_else(|| counts.get("features")).and_then(Value::as_u64).unwrap_or(feature_count);
            praise_count = counts.get("praise").and_then(Value::as_u64).unwrap_or(praise_count);
        }
    }
    let summary = ld
        .get("summary")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let lobby_agent_messages: Vec<Value> = raw
        .get("spaces")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|s| s.get("id").and_then(Value::as_str) == Some("lobby"))
        })
        .and_then(|s| s.get("messages").and_then(Value::as_array))
        .map(|msgs| {
            let filtered: Vec<&Value> = msgs
                .iter()
                .filter(|m| {
                    let kind = m.get("kind").and_then(Value::as_str).unwrap_or("human");
                    kind == "agent" || kind != "human"
                })
                .collect();
            let start = filtered.len().saturating_sub(40);
            filtered[start..]
                .iter()
                .map(|m| {
                    let mut obj = json!({
                        "id": m.get("id").and_then(Value::as_str).unwrap_or(""),
                        "space": "lobby",
                        "seq": m.get("seq").and_then(Value::as_f64).unwrap_or(0.0),
                        "kind": m.get("kind").and_then(Value::as_str).unwrap_or("agent"),
                        "senderId": m.get("senderId").and_then(Value::as_str).unwrap_or(""),
                        "time": m.get("time").and_then(Value::as_str).unwrap_or(""),
                        "text": m.get("text").and_then(Value::as_str).unwrap_or(""),
                    });
                    if let Some(ex) = m.get("ex").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                        obj["ex"] = json!(ex);
                    }
                    if let Some(reply_to) = m
                        .get("replyTo")
                        .and_then(Value::as_str)
                        .filter(|s| !s.is_empty())
                    {
                        obj["replyTo"] = json!(reply_to);
                    }
                    obj
                })
                .collect()
        })
        .unwrap_or_default();

    // Private assistant replies live in SQLite, outside the OpenIM sequence.
    // Only expose published replies for this account's current DM partners.
    let mut dm_agent_messages: Vec<Value> = raw["lobbyAssist"]["replies"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let space = m["space"].as_str()?;
            let peer = space.strip_prefix("dm:")?;
            let sender = m["senderId"].as_str()?;
            if m["kind"] != "agent" || peer == current_user_id
                || (sender != peer && sender != current_user_id)
                || !users.iter().any(|u| u["id"] == peer && u["removed"] != true)
            {
                return None;
            }
            Some(json!({
                "id": m["id"].as_str()?, "space": space, "seq": 0, "kind": "agent",
                "senderId": sender, "time": m["time"].as_str()?, "text": m["text"].as_str()?,
                "replyTo": m["replyTo"].as_str(), "ex": m["ex"].as_str(),
            }))
        })
        .take(40)
        .collect();
    dm_agent_messages.reverse();

    let im_issues = raw.get("imIssues").cloned().unwrap_or_else(|| json!({}));

    json!({
        "baseUrl": base_url,
        "repo": repo,
        "version": version,
        "fetchedAt": now_ms(),
        "currentUserId": current_user_id,
        "currentUserName": if current_user_name.is_empty() { current_user_id } else { &current_user_name },
        "admin": current_user_admin,
        "developer": developer,
        "users": users,
        "issues": issues,
        "milestones": milestones,
        "announcements": announcements,
        "jobs": jobs,
        "assistant": assistant,
        "lobbyDigest": {
            "enabled": enabled,
            "lastRunAt": last_run_at,
            "bugCount": bug_count,
            "featureCount": feature_count,
            "praiseCount": praise_count,
            "summary": summary,
        },
        "digestItems": digest_items,
        "imIssues": im_issues,
        "lobbyAgentMessages": lobby_agent_messages,
        "dmAgentMessages": dm_agent_messages,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::HeaderValue;

    fn status(client: &CommunityClient) -> Value {
        serde_json::from_str(&client.status_json().unwrap()).unwrap()
    }

    #[test]
    fn an_old_response_or_cancelled_authorization_cannot_replace_a_new_login() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(crate::secret_store::SandboxSecretStore::open(dir.path()).unwrap());
        let client = CommunityClient::new(store.clone());
        let flow = PendingAuthFlow {
            base_url: DEFAULT_COMMUNITY_URL.to_owned(),
            cookie_name: "obf_login".into(),
            cookie_value: "cancelled".into(),
        };
        client.state.lock().unwrap().pending_flow = Some(flow.clone());
        client.cancel_login();
        assert!(client.persist_session(DEFAULT_COMMUNITY_URL, "obf_session", "old", Some(&flow)).is_err());
        assert_eq!(status(&client)["connected"], false);
        client.persist_session(DEFAULT_COMMUNITY_URL, "obf_session", "new", None).unwrap();
        assert!(!client.clear_session(Some((DEFAULT_COMMUNITY_URL, "obf_session=old"))));
        assert_eq!(status(&CommunityClient::new(store.clone()))["connected"], true);
        assert!(client.clear_session(Some((DEFAULT_COMMUNITY_URL, "obf_session=new"))));
        let restored = CommunityClient::new(store.clone());
        assert_eq!(status(&restored)["reconnect"], true);
        restored.clear_session(None);
        assert_eq!(status(&CommunityClient::new(store))["reconnect"], false);
    }

    #[test]
    fn preview_is_bounded_read_only_and_bound_to_the_session() {
        let preview = CommunityPreview::from_snapshot(&json!({
            "currentUserName": "岛主",
            "users": [{"name":"好友"}, {"name":"removed", "removed":true}],
            "jobs": [{"reason":"approval"}],
            "milestones": [{"title":"新岛"}],
            "issues": [{"title":"修路"}, {"title":"pending", "proposal":{"title":"审批"}}],
            "lobbyAgentMessages": [{"text":"private"}]
        }));
        assert_eq!(serde_json::to_value(&preview).unwrap(), json!({
            "name":"岛主","members":["好友"],"milestones":["新岛"],"issues":["修路"]
        }));
        let cached = CachedPreview {
            session_tag: CachedPreview::tag(DEFAULT_COMMUNITY_URL, "obf_session=first"),
            saved_at: 100,
            preview,
        };
        assert!(cached.valid_for(DEFAULT_COMMUNITY_URL, "obf_session=first", 101));
        assert!(!cached.valid_for(DEFAULT_COMMUNITY_URL, "obf_session=other", 101));
        assert!(!cached.valid_for("https://other.example", "obf_session=first", 101));
        assert!(!cached.valid_for(DEFAULT_COMMUNITY_URL, "obf_session=first", 99));
        assert!(!cached.valid_for(DEFAULT_COMMUNITY_URL, "obf_session=first", 100 + 43_200_000));
    }

    #[tokio::test]
    async fn compact_sync_does_not_fetch_issues_or_move_an_active_im_session() {
        use std::io::{Read, Write};
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(crate::secret_store::SandboxSecretStore::open(dir.path()).unwrap());
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let compact = r#"{"repo":"demo","developer":true,"currentUserId":"me","issueIndex":{},"spaces":[{"id":"lobby","messages":[{"kind":"agent","id":"note","text":"早安"}]}]}"#;
            let full = r#"{"repo":"demo","developer":true,"currentUserId":"me","spaces":[{"id":"a","kind":"issue","title":"测试议题","proposal":{"id":"approve"}}]}"#;
            for (method_path, code, body, reconnect) in [
                ("GET /api/state?compact=true&focus=lobby ", 200, compact, false),
                ("POST /im/index ", 409, r#"{"error":"im_kicked"}"#, false),
                ("POST /im/history ", 409, r#"{"error":"im_kicked"}"#, false),
                ("POST /im/session ", 200, r#"{"userID":"me","nickname":"小桔"}"#, true),
                ("POST /im/index ", 200, r#"{"items":[]}"#, false),
                ("POST /im/history ", 409, r#"{"error":"invalid_cursor"}"#, false),
                ("GET /api/state ", 200, full, false),
                ("GET /api/issues/digest ", 200, r#"{"items":[{"title":"反馈"}]}"#, false),
            ] {
                let (mut stream, _) = listener.accept().unwrap();
                let mut data = [0; 2048];
                let n = stream.read(&mut data).unwrap();
                let request = String::from_utf8_lossy(&data[..n]);
                assert!(request.starts_with(method_path), "{method_path}");
                assert_eq!(request.to_ascii_lowercase().contains("x-obf-reconnect: 1"), reconnect);
                write!(stream, "HTTP/1.1 {code} Test\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        let mut c = CommunityClient::new(store);
        c.http = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(3)).build().unwrap();
        c.persist_session(&origin, "obf_session", "demo", None).unwrap();
        let state: Value = serde_json::from_str(&c.fetch_snapshot(false).await.unwrap()).unwrap();
        assert_eq!(state["issuesDeferred"], true);
        assert_eq!(state["lobbyAgentMessages"][0]["text"], "早安");
        assert!(c.fetch_im_index().await.unwrap_err().starts_with("im_kicked:"));
        assert!(c.fetch_messages("lobby".into(), None, None).await.unwrap_err().starts_with("im_kicked:"));
        assert_eq!(status(&c)["connected"], true);
        assert!(c.reconnect_im().await.unwrap());
        c.fetch_im_index().await.unwrap();
        assert!(c.fetch_messages("lobby".into(), None, Some(4)).await.unwrap_err().starts_with("invalid_cursor:"));
        let state: Value = serde_json::from_str(&c.fetch_snapshot(true).await.unwrap()).unwrap();
        assert_eq!(state["issuesDeferred"], false);
        assert_eq!(state["issues"][0]["proposal"]["id"], "approve");
        assert_eq!(state["digestItems"][0]["title"], "反馈");
        server.join().unwrap();
    }

    #[tokio::test]
    async fn restore_preview_and_keep_login_until_the_state_endpoint_rejects_it() {
        use std::io::{Read, Write};
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(crate::secret_store::SandboxSecretStore::open(dir.path()).unwrap());
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let state = json!({
                "currentUserId":"gh-7", "users":[{"id":"gh-7","name":"小桔"}],
                "repo":"demo", "milestones":[{"title":"春游"}]
            }).to_string();
            for (path, code, body) in [
                ("/api/state", 200, state.as_str()),
                ("/im/index", 200, r#"{"items":[{"space":"lobby","newest":4,"read":2,"time":1234}]}"#),
                ("/im/history", 200, r#"{"newest":4,"messages":[{"id":"im-4","seq":4,"time":"2026-12-26T10:00:00Z","senderId":"gh-7","text":"同步前的消息"}]}"#),
                ("/im/index", 401, "{}"),
                ("/api/state", 503, "{}"),
                ("/api/state", 401, "{}"),
            ] {
                let (mut stream, _) = listener.accept().unwrap();
                let mut data = [0; 2048];
                let n = stream.read(&mut data).unwrap();
                assert!(String::from_utf8_lossy(&data[..n]).contains(path));
                write!(stream, "HTTP/1.1 {code} Test\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        let client = || {
            let mut c = CommunityClient::new(store.clone());
            c.http = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(3)).build().unwrap();
            c
        };
        let first = client();
        first.persist_session(&origin, "obf_session", "demo-cookie", None).unwrap();
        first.fetch_snapshot(false).await.unwrap();
        first.fetch_im_index().await.unwrap();
        first.fetch_messages("lobby".into(), None, None).await.unwrap();
        let restored = client();
        let saved = status(&restored);
        assert_eq!(saved["preview"]["milestones"][0], "春游");
        assert_eq!(saved["cachedInbox"]["messages"]["lobby"][0]["text"], "同步前的消息");
        assert_eq!(saved["cachedInbox"]["index"][0]["read"], 2);
        assert!(!saved.to_string().contains("demo-cookie"));
        assert!(restored.fetch_im_index().await.is_err());
        assert!(restored.fetch_snapshot(false).await.is_err());
        assert_eq!(status(&client())["connected"], true);
        assert_eq!(status(&client())["cachedInbox"], saved["cachedInbox"]);
        assert!(restored.fetch_snapshot(false).await.unwrap_err().starts_with("unauthorized:"));
        let signed_out = status(&client());
        assert_eq!(signed_out["connected"], false);
        assert!(signed_out["preview"].is_null());
        assert!(signed_out["cachedInbox"].is_null());
        assert_eq!(signed_out["reconnect"], false);
        server.join().unwrap();
    }

    #[test]
    fn normalizes_community_urls_and_strips_preview() {
        assert_eq!(
            normalize_base_url("https://community.openbitfun.com/preview").unwrap(),
            "https://community.openbitfun.com"
        );
        assert_eq!(
            normalize_base_url(" https://community.openbitfun.com/ ").unwrap(),
            "https://community.openbitfun.com"
        );
        assert_eq!(
            normalize_base_url("http://127.0.0.1:4318/").unwrap(),
            "http://127.0.0.1:4318"
        );
        assert_eq!(normalize_base_url("").unwrap(), DEFAULT_COMMUNITY_URL);
        assert!(normalize_base_url("http://community.openbitfun.com").is_err());
        assert!(normalize_base_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn extracts_named_cookie_ignoring_waf_cookies() {
        let mut h = HeaderMap::new();
        h.append(SET_COOKIE, HeaderValue::from_static("HWWAFSESID=abc123; path=/"));
        h.append(
            SET_COOKIE,
            HeaderValue::from_static(
                "__Host-obf_preview_login=deadbeef; HttpOnly; SameSite=Lax; Path=/; Secure",
            ),
        );
        assert_eq!(
            extract_named_cookie(&h, FLOW_COOKIES),
            Some(("__Host-obf_preview_login".to_string(), "deadbeef".to_string()))
        );
        assert_eq!(extract_named_cookie(&h, SESSION_COOKIES), None);
    }

    #[test]
    fn projects_raw_community_state_cleanly() {
        let raw = json!({
            "currentUserId": "gh-7",
            "developer": true,
            "version": 42,
            "users": [
                { "id": "gh-7", "name": "wgq", "role": "admin", "avatarVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "online": true, "connected": true, "removed": false },
                { "id": "gh-8", "name": "linche", "role": "developer", "online": true, "connected": false, "removed": false }
            ],
            "lobbyAssist": {"replies":[
                {"id":"private","kind":"agent","space":"dm:gh-8","senderId":"gh-8","time":"2026-12-28T00:00:00Z","text":"你好"},
                {"id":"invalid","kind":"agent","space":"dm:gh-8","senderId":"gh-9","time":"2026-12-28T00:00:00Z","text":"skip"}
            ]},
            "imIssues": { "im-1-deadbeef": "iss-1" },
            "spaces": [
                {
                    "id": "lobby",
                    "kind": "room",
                    "title": "大厅",
                    "archived": false,
                    "messages": [
                        { "id": "h1", "kind": "human", "senderId": "gh-7", "text": "skip me", "seq": 1, "time": "2026-12-26T08:00:00Z" },
                        { "id": "a1", "kind": "agent", "senderId": "bot-1", "text": "已整理反馈", "seq": 2, "time": "2026-12-26T08:01:00Z", "ex": "obf:1:thread:im-1-000000000000000000000000", "replyTo": "im-1-000000000000000000000000" }
                    ]
                },
                { "id": "iss-1", "kind": "issue", "title": "修复闪退", "number": 42, "owner": "gh-8", "votes": 3, "myVoted": true, "archived": false, "data": { "progress": "developing", "mentions": 4 }, "plan": { "milestone": "m1", "assignee": "gh-7", "progress": "developing" }, "feedback": { "total": 6, "lobby": 5 }, "proposal": { "id": "p1", "title": "回滚异常调用", "author": "gh-8", "checks": ["单测通过", "真机验证"] } },
                { "id": "iss-old", "kind": "issue", "title": "旧议题", "archived": true, "data": {} }
            ],
            "milestones": [
                { "id": "m1", "version": "v1.2", "title": "原生小岛", "state": "in_progress", "issueCount": 4, "closedCount": 2 }
            ],
            "announcements": [
                { "id": "a1", "title": "欢迎体验", "body": "内容", "pinned": true }
            ],
            "jobs": [
                { "id": "j1", "space": "iss-1", "state": "approval", "permission": true }
            ],
            "assistant": { "provider": "Codex", "here": 1 },
            "lobbyDigest": { "enabled": true }
        });
        let digest = json!({
            "counts": { "bug": 2, "feature": 1, "praise": 3 },
            "items": [{ "kind": "bug", "title": "切换工作区闪退", "mentions": 3 }]
        });
        let out = project_raw_state("https://community.openbitfun.com", "openBitFun/OpenBitFun", &raw, Some(&digest));
        assert_eq!(out["currentUserName"], "wgq");
        assert_eq!(out["admin"], true);
        assert_eq!(out["issues"].as_array().unwrap().len(), 1);
        assert_eq!(out["issues"][0]["milestoneId"], "m1");
        assert_eq!(out["issues"][0]["assigneeId"], "gh-7");
        assert_eq!(out["issues"][0]["mentions"], 6);
        assert_eq!(out["issues"][0]["proposal"]["id"], "p1");
        assert_eq!(out["issues"][0]["proposal"]["checks"].as_array().unwrap().len(), 2);
        assert_eq!(out["milestones"][0]["closedCount"], 2);
        assert_eq!(out["lobbyDigest"]["bugCount"], 2);
        assert_eq!(out["assistant"]["provider"], "Codex");
        assert_eq!(out["jobs"][0]["permission"], true);
        assert_eq!(out["users"][0]["avatarVersion"], "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        assert_eq!(out["imIssues"]["im-1-deadbeef"], "iss-1");
        assert_eq!(out["dmAgentMessages"].as_array().unwrap().len(), 1);
        assert_eq!(out["dmAgentMessages"][0]["space"], "dm:gh-8");
        assert_eq!(out["dmAgentMessages"][0]["text"], "你好");
        assert_eq!(out["lobbyAgentMessages"].as_array().unwrap().len(), 1);
        assert_eq!(out["lobbyAgentMessages"][0]["kind"], "agent");
        assert_eq!(out["lobbyAgentMessages"][0]["replyTo"], "im-1-000000000000000000000000");
    }

    #[test]
    fn detects_raster_image_mime_signatures() {
        assert_eq!(detect_image_mime(b"\x89PNG\r\n\x1a\n1234"), Some("image/png"));
        assert_eq!(detect_image_mime(b"\xff\xd8\xff\xe0rest"), Some("image/jpeg"));
        assert_eq!(detect_image_mime(b"GIF89a..."), Some("image/gif"));
        assert_eq!(detect_image_mime(b"RIFF\x00\x00\x00\x00WEBP"), Some("image/webp"));
        assert_eq!(detect_image_mime(b"\x00\x00\x00\x1cftypavif"), Some("image/avif"));
        assert_eq!(detect_image_mime(b"<svg></svg>"), None);
        assert!(is_hex32("0123456789abcdef0123456789abcdef"));
        assert!(!is_hex32("0123456789ABCDEF0123456789abcdef"));
        assert!(!is_hex32("short"));
    }

    fn read_varint(bytes: &[u8], pos: &mut usize) -> u64 {
        let mut out = 0u64;
        let mut shift = 0u32;
        loop {
            let b = bytes[*pos];
            *pos += 1;
            out |= ((b & 0x7f) as u64) << shift;
            if b & 0x80 == 0 {
                return out;
            }
            shift += 7;
        }
    }

    fn decode_fields(bytes: &[u8]) -> Vec<(u64, u64, Vec<u8>)> {
        let mut out = Vec::new();
        let mut pos = 0;
        while pos < bytes.len() {
            let tag = read_varint(bytes, &mut pos);
            let wire = tag & 7;
            if wire == 0 {
                let v = read_varint(bytes, &mut pos);
                out.push((tag, v, Vec::new()));
            } else if wire == 2 {
                let len = read_varint(bytes, &mut pos) as usize;
                let data = bytes[pos..pos + len].to_vec();
                pos += len;
                out.push((tag, 0, data));
            } else {
                panic!("unexpected wire type {wire}");
            }
        }
        out
    }

    #[test]
    fn encodes_openim_msg_data_protobuf_wire_format() {
        let group_bytes = encode_openim_msg_data(
            "gh7",
            "",
            "obfcommunitylobby",
            "cid-1",
            "wgq",
            "你好小岛",
            1_700_000_000_000,
            Some("obf:1:emoji:im-1-0123456789abcdef01234567"),
        );
        let group_fields = decode_fields(&group_bytes);
        assert_eq!(group_fields[0].0, 10);
        assert_eq!(group_fields[0].2, b"gh7");
        assert_eq!(group_fields[1].0, 26);
        assert_eq!(group_fields[1].2, b"obfcommunitylobby");
        assert_eq!(group_fields[2].0, 34);
        assert_eq!(group_fields[3], (48, 5, vec![]));
        assert_eq!(group_fields[4].0, 58);
        assert_eq!(group_fields[5], (72, 3, vec![]));
        assert_eq!(group_fields[6], (80, 100, vec![]));
        assert_eq!(group_fields[7], (88, 101, vec![]));
        assert_eq!(group_fields[8].0, 98);
        let content: Value = serde_json::from_slice(&group_fields[8].2).unwrap();
        assert_eq!(content["content"], "你好小岛");
        assert_eq!(group_fields[9], (128, 1_700_000_000_000, vec![]));
        assert_eq!(group_fields[10], (136, 1, vec![]));
        assert_eq!(group_fields[11].0, 186);
        assert_eq!(
            group_fields[11].2,
            b"obf:1:emoji:im-1-0123456789abcdef01234567"
        );

        let dm_bytes = encode_openim_msg_data("gh7", "gh8", "", "cid-2", "wgq", "hi", 123, None);
        let dm_fields = decode_fields(&dm_bytes);
        assert_eq!(dm_fields[1].0, 18);
        assert_eq!(dm_fields[1].2, b"gh8");
        assert_eq!(dm_fields[5], (72, 1, vec![]));
        assert_eq!(dm_fields.len(), 11);
    }
}
