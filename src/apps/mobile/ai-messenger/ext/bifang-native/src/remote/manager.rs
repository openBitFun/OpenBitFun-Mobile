//! High-level RemoteManager coordinating Relay auth, E2EE peer keys, Socket.IO realtime
//! presence/hints, `host_stream_v1` catalog/session reads, and per-device awareness policy.

use crate::events::{EventHub, NativeEvent};
use crate::remote::account::{
    is_retired_official_relay, validate_relay_base_url, AuthPollResponse, AuthStartResponse,
    PersistedAccountMeta, RelayDeviceEntry, RelayHttpClient, DEFAULT_RELAY_URL,
};
use crate::remote::commands::{
    build_list_workspaces_command, parse_workspaces_response, validate_rpc_reply,
    SavedWorkspaceSummary,
};
use crate::remote::crypto::{
    decrypt_from_base64, derive_message_key, encode_secret_base64, encrypt_to_base64,
    generate_secret, parse_key_32,
};
use crate::remote::host_stream::{
    fetch_host_catalog_sessions, fetch_session_digest, HostStreamError, ProjectedRemoteSession,
    RemoteHostTransport, SessionDigest, HOST_STREAM_CHANGED_EVENT,
};
use crate::remote::im::ImManager;
use crate::remote::realtime::{Incoming, RelayRpcSender, RelaySocket, RELAY_REPLY_LOST};
use crate::secret_store::SecretStore;
use crate::storage::{LocalStore, WriteJournalEntry};
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use uuid::Uuid;

pub const SECRET_RELAY_TOKEN: &str = "relay_account_token";
pub const SECRET_RELAY_DEVICE_SECRET: &str = "relay_device_secret";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicAuthState {
    pub signed_in: bool,
    pub relay_url: String,
    pub connection_state: String,
    pub user_id: Option<String>,
    pub login: Option<String>,
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub retired_endpoint_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicConnectedDevice {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub online: bool,
    pub compatible: bool,
    pub awareness_enabled: bool,
    pub host_stream_supported: bool,
    pub summary: String,
}

struct LiveConnection {
    rpc: RelayRpcSender,
    shutdown: tokio::sync::oneshot::Sender<()>,
}

pub struct RemoteManager {
    store: Arc<LocalStore>,
    secrets: Arc<dyn SecretStore>,
    events: Arc<EventHub>,
    http: RelayHttpClient,
    subscription_id: String,
    connection_state: Arc<Mutex<String>>,
    live: Arc<Mutex<Option<LiveConnection>>>,
    peer_keys: Arc<Mutex<HashMap<String, [u8; 32]>>>,
    /// In-memory only: latest fetched devices & projected sessions (zero SQLite stream replica).
    cached_devices: Arc<Mutex<Vec<PublicConnectedDevice>>>,
    cached_sessions: Arc<Mutex<Vec<ProjectedRemoteSession>>>,
    stream_cursors: Arc<Mutex<HashMap<(String, String), (u64, u64)>>>,
    unsupported_hosts: Arc<Mutex<HashMap<String, bool>>>,
    /// Optional test override transport for scripted host verification.
    override_transport: Option<Arc<dyn RemoteHostTransport>>,
    im_handler: Option<Arc<ImManager>>,
}

impl RemoteManager {
    pub fn new(
        store: Arc<LocalStore>,
        secrets: Arc<dyn SecretStore>,
        events: Arc<EventHub>,
    ) -> Result<Self> {
        Ok(Self {
            store,
            secrets,
            events,
            http: RelayHttpClient::new()?,
            subscription_id: format!("bifang-sub-{}", Uuid::new_v4()),
            connection_state: Arc::new(Mutex::new("disconnected".to_string())),
            live: Arc::new(Mutex::new(None)),
            peer_keys: Arc::new(Mutex::new(HashMap::new())),
            cached_devices: Arc::new(Mutex::new(Vec::new())),
            cached_sessions: Arc::new(Mutex::new(Vec::new())),
            stream_cursors: Arc::new(Mutex::new(HashMap::new())),
            unsupported_hosts: Arc::new(Mutex::new(HashMap::new())),
            override_transport: None,
            im_handler: None,
        })
    }

    pub fn with_im_handler(mut self, im: Arc<ImManager>) -> Self {
        self.im_handler = Some(im);
        self
    }

    #[cfg(test)]
    pub fn with_override_transport(mut self, transport: Arc<dyn RemoteHostTransport>) -> Self {
        self.override_transport = Some(transport);
        self
    }

    fn current_relay_url(&self) -> String {
        self.store
            .load_relay_url()
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_RELAY_URL.to_string())
    }

    fn ensure_device_secret(&self) -> Result<[u8; 32]> {
        if let Some(raw) = self.secrets.get(SECRET_RELAY_DEVICE_SECRET)? {
            if let Ok(key) = parse_key_32(&raw) {
                return Ok(key);
            }
        }
        let secret = generate_secret();
        self.secrets
            .set(SECRET_RELAY_DEVICE_SECRET, &encode_secret_base64(&secret))?;
        Ok(secret)
    }

    fn ensure_local_device_id(&self) -> Result<String> {
        if let Some(meta) = self.store.load_account_meta()? {
            if !meta.device_id.is_empty() {
                return Ok(meta.device_id);
            }
        }
        Ok(format!("bifang-mobile-{}", Uuid::new_v4()))
    }

    pub async fn set_relay_url(&self, relay_url: String) -> Result<PublicAuthState> {
        let trimmed = relay_url.trim();
        let target = if trimmed.is_empty() {
            DEFAULT_RELAY_URL.to_string()
        } else {
            let _ = validate_relay_base_url(trimmed)?;
            trimmed.to_string()
        };
        self.store.save_relay_url(&target, now_ms())?;
        self.auth_state().await
    }

    pub async fn auth_state(&self) -> Result<PublicAuthState> {
        let relay_url = self.current_relay_url();
        let meta = self.store.load_account_meta()?;
        let has_token = self.secrets.get(SECRET_RELAY_TOKEN)?.is_some();
        let conn_state = self.connection_state.lock().await.clone();
        let retired = if is_retired_official_relay(&relay_url) {
            Some("当前配置的官方 Relay 端点已退役，请切换至默认官方地址重新登录。".to_string())
        } else {
            None
        };

        if let (true, Some(meta)) = (has_token, meta) {
            Ok(PublicAuthState {
                signed_in: true,
                relay_url: meta.relay_url,
                connection_state: conn_state,
                user_id: Some(meta.user_id),
                login: Some(meta.login),
                device_id: Some(meta.device_id),
                device_name: Some(meta.device_name),
                retired_endpoint_warning: retired,
            })
        } else {
            Ok(PublicAuthState {
                signed_in: false,
                relay_url,
                connection_state: "disconnected".to_string(),
                user_id: None,
                login: None,
                device_id: None,
                device_name: None,
                retired_endpoint_warning: retired,
            })
        }
    }

    pub async fn restore_and_connect(self: &Arc<Self>) -> Result<PublicAuthState> {
        let state = self.auth_state().await?;
        if state.signed_in && state.retired_endpoint_warning.is_none() {
            let this = Arc::clone(self);
            tokio::spawn(async move {
                let _ = this.ensure_connected().await;
                let _ = this.refresh_devices_and_sessions().await;
            });
        }
        Ok(state)
    }

    pub async fn start_login(&self, relay_url_override: Option<String>) -> Result<AuthStartResponse> {
        let relay_url = match relay_url_override.as_deref().map(str::trim) {
            Some(url) if !url.is_empty() => {
                let _ = validate_relay_base_url(url)?;
                self.store.save_relay_url(url, now_ms())?;
                url.to_string()
            }
            _ => self.current_relay_url(),
        };
        self.http.start_auth(&relay_url).await
    }

    pub async fn poll_login(
        self: &Arc<Self>,
        transaction_id: &str,
        transaction_secret: &str,
    ) -> Result<AuthPollResponse> {
        let relay_url = self.current_relay_url();
        let payload = self
            .http
            .poll_auth(&relay_url, transaction_id, transaction_secret)
            .await?;
        let status = payload
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("pending")
            .to_string();

        if status == "pending" {
            return Ok(AuthPollResponse {
                status,
                completed: false,
                account: None,
                message: Some("等待在浏览器中完成 GitHub 或邮箱验证码登录…".to_string()),
            });
        }

        if status != "completed" && status != "approved" && status != "authorized" {
            let msg = payload
                .get("error")
                .or_else(|| payload.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("登录未完成或已过期")
                .to_string();
            return Ok(AuthPollResponse {
                status,
                completed: false,
                account: None,
                message: Some(msg),
            });
        }

        let access_token = payload
            .get("accessToken")
            .or_else(|| payload.get("access_token"))
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("auth poll completed without accessToken"))?;
        let login_name = payload
            .get("user")
            .and_then(|u| {
                u.get("login")
                    .or_else(|| u.get("email"))
                    .or_else(|| u.get("displayName"))
            })
            .and_then(Value::as_str)
            .unwrap_or("OpenBitFun 用户")
            .to_string();

        let device_secret = self.ensure_device_secret()?;
        let device_id = self.ensure_local_device_id()?;
        let device_name = "OpenBitFun Mobile · 毕方".to_string();

        let (relay_token, user_id) = self
            .http
            .login_device(
                &relay_url,
                access_token,
                &device_id,
                &device_name,
                &device_secret,
            )
            .await?;

        self.secrets.set(SECRET_RELAY_TOKEN, &relay_token)?;
        // Also populate managed model token when the user hasn't configured an explicit override,
        // enabling seamless Managed mode after OpenBitFun sign-in.
        if self
            .secrets
            .get(crate::config::SECRET_MANAGED_ACCOUNT_TOKEN)?
            .is_none()
        {
            let _ = self
                .secrets
                .set(crate::config::SECRET_MANAGED_ACCOUNT_TOKEN, &relay_token);
        }

        let meta = PersistedAccountMeta {
            relay_url: relay_url.clone(),
            user_id,
            login: login_name,
            device_id,
            device_name,
        };
        self.store.save_account_meta(&meta, now_ms())?;
        self.peer_keys.lock().await.clear();

        let auth_state = self.auth_state().await?;
        self.events.push(NativeEvent::AuthUpdated {
            signed_in: auth_state.signed_in,
            login: auth_state.login.clone(),
            connection_state: "connecting".to_string(),
        });

        let this = Arc::clone(self);
        tokio::spawn(async move {
            let _ = this.ensure_connected().await;
            let _ = this.refresh_devices_and_sessions().await;
        });

        Ok(AuthPollResponse {
            status: "completed".to_string(),
            completed: true,
            account: Some(meta),
            message: Some("登录成功，正在同步账号下的在线设备…".to_string()),
        })
    }

    pub async fn sign_out(&self) -> Result<PublicAuthState> {
        let relay_url = self.current_relay_url();
        if let Some(token) = self.secrets.get(SECRET_RELAY_TOKEN)? {
            let _ = self.http.logout(&relay_url, &token).await;
        }
        if let Some(live) = self.live.lock().await.take() {
            let _ = live.shutdown.send(());
        }
        self.secrets.delete(SECRET_RELAY_TOKEN)?;
        self.store.clear_account_meta()?;
        self.peer_keys.lock().await.clear();
        self.cached_devices.lock().await.clear();
        self.cached_sessions.lock().await.clear();
        self.stream_cursors.lock().await.clear();
        *self.connection_state.lock().await = "disconnected".to_string();

        self.events.push(NativeEvent::AuthUpdated {
            signed_in: false,
            login: None,
            connection_state: "disconnected".to_string(),
        });
        self.events.push(NativeEvent::DevicesUpdated {
            devices: Vec::new(),
            sessions: Vec::new(),
        });
        self.auth_state().await
    }

    async fn ensure_connected(self: &Arc<Self>) -> Result<RelayRpcSender> {
        if let Some(live) = self.live.lock().await.as_ref() {
            return Ok(live.rpc.clone());
        }
        let token = self
            .secrets
            .get(SECRET_RELAY_TOKEN)?
            .ok_or_else(|| anyhow!("尚未登录 OpenBitFun 账号"))?;
        let relay_url = self.current_relay_url();
        *self.connection_state.lock().await = "connecting".to_string();

        let mut socket =
            RelaySocket::connect(&relay_url, &token, self.http.raw_client().clone()).await?;
        let rpc = socket.rpc_sender();
        let (tx, mut rx) = tokio::sync::oneshot::channel::<()>();

        *self.connection_state.lock().await = "connected".to_string();
        *self.live.lock().await = Some(LiveConnection {
            rpc: rpc.clone(),
            shutdown: tx,
        });

        let login = self
            .store
            .load_account_meta()
            .ok()
            .flatten()
            .map(|m| m.login);
        self.events.push(NativeEvent::AuthUpdated {
            signed_in: true,
            login,
            connection_state: "connected".to_string(),
        });

        let this = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut rx => {
                        socket.close().await;
                        return;
                    }
                    msg = socket.recv() => {
                        match msg {
                            Ok(Incoming::Ephemeral(ev)) => {
                                this.handle_realtime_value(ev.payload.0).await;
                            }
                            Ok(Incoming::Update(ev)) => {
                                this.handle_realtime_value(ev.payload.0).await;
                            }
                            Ok(Incoming::AuthOk(_)) => {}
                            Err(_) => {
                                break;
                            }
                        }
                    }
                }
            }
            socket.close().await;
            let _ = this.live.lock().await.take();
            this.peer_keys.lock().await.clear();
            *this.connection_state.lock().await = "disconnected".to_string();
            let login = this
                .store
                .load_account_meta()
                .ok()
                .flatten()
                .map(|m| m.login);
            this.events.push(NativeEvent::AuthUpdated {
                signed_in: this.secrets.get(SECRET_RELAY_TOKEN).ok().flatten().is_some(),
                login,
                connection_state: "disconnected".to_string(),
            });
        });

        Ok(rpc)
    }

    async fn handle_realtime_value(self: &Arc<Self>, value: Value) {
        if let Some(im) = &self.im_handler {
            if im.handle_realtime_im_event(&value) {
                return;
            }
        }
        if value.get("type").and_then(Value::as_str) == Some("device-presence") {
            self.peer_keys.lock().await.clear();
            let _ = self.refresh_devices_and_sessions().await;
            return;
        }
        // Check for encrypted device_event hint (`host-stream-changed`)
        let source = value
            .get("sourceDeviceId")
            .or_else(|| value.get("source_device_id"))
            .and_then(Value::as_str);
        let params = value.get("params").unwrap_or(&value);
        let data = params.get("encrypted_data").and_then(Value::as_str);
        let nonce = params.get("nonce").and_then(Value::as_str);
        if let (Some(source_device_id), Some(data), Some(nonce)) = (source, data, nonce) {
            if let Ok(plain) = self.decrypt_from_peer(source_device_id, data, nonce).await {
                if let Ok(parsed) = serde_json::from_str::<Value>(&plain) {
                    if parsed.get("cmd").and_then(Value::as_str) == Some("device_event")
                        && parsed.get("event").and_then(Value::as_str)
                            == Some(HOST_STREAM_CHANGED_EVENT)
                    {
                        let _ = self.refresh_devices_and_sessions().await;
                    }
                }
            }
        }
    }

    async fn peer_message_key(&self, target_device_id: &str, force_refresh: bool) -> Result<[u8; 32]> {
        if !force_refresh {
            if let Some(cached) = self.peer_keys.lock().await.get(target_device_id).copied() {
                return Ok(cached);
            }
        }
        let token = self
            .secrets
            .get(SECRET_RELAY_TOKEN)?
            .ok_or_else(|| anyhow!("尚未登录 OpenBitFun 账号"))?;
        let relay_url = self.current_relay_url();
        let local_secret = self.ensure_device_secret()?;
        let peer_pub = self
            .http
            .fetch_peer_public_key(&relay_url, &token, target_device_id)
            .await?;
        let derived = derive_message_key(&local_secret, &peer_pub)?;
        self.peer_keys
            .lock()
            .await
            .insert(target_device_id.to_string(), derived);
        Ok(derived)
    }

    async fn decrypt_from_peer(
        &self,
        source_device_id: &str,
        data: &str,
        nonce: &str,
    ) -> Result<String> {
        let key = self.peer_message_key(source_device_id, false).await?;
        match decrypt_from_base64(&key, data, nonce) {
            Ok(plain) => Ok(plain),
            Err(_) => {
                // Retry once after refreshing peer's public key in case it rotated keys.
                let refreshed = self.peer_message_key(source_device_id, true).await?;
                decrypt_from_base64(&refreshed, data, nonce)
            }
        }
    }

    pub async fn set_device_awareness(
        self: &Arc<Self>,
        device_id: &str,
        enabled: bool,
    ) -> Result<Vec<PublicConnectedDevice>> {
        self.store
            .set_device_awareness(device_id, enabled, now_ms())?;
        let (devices, sessions) = self.refresh_devices_and_sessions().await?;
        let _ = sessions;
        Ok(devices)
    }

    pub async fn list_cached_devices(&self) -> Vec<PublicConnectedDevice> {
        self.cached_devices.lock().await.clone()
    }

    pub async fn list_cached_sessions(
        &self,
        device_id_filter: Option<&str>,
    ) -> Vec<ProjectedRemoteSession> {
        let sessions = self.cached_sessions.lock().await;
        match device_id_filter.map(str::trim).filter(|s| !s.is_empty()) {
            Some(target) => sessions
                .iter()
                .filter(|s| s.device_id == target)
                .cloned()
                .collect(),
            None => sessions.clone(),
        }
    }

    pub async fn device_display_name(&self, device_id: &str) -> String {
        let devices = self.cached_devices.lock().await;
        devices
            .iter()
            .find(|d| d.id == device_id)
            .map(|d| d.name.clone())
            .unwrap_or_else(|| device_id.to_string())
    }

    /// Hard backend check before dispatching any delegated remote action or approving one.
    pub async fn check_device_eligible_for_action(&self, device_id: &str) -> Result<()> {
        if let Ok(map) = self.store.list_device_awareness() {
            if map.get(device_id) == Some(&false) {
                return Err(anyhow!("目标设备已暂停毕方感知，已拒绝执行"));
            }
        }
        let devices = self.cached_devices.lock().await;
        if let Some(dev) = devices.iter().find(|d| d.id == device_id) {
            if !dev.online {
                return Err(anyhow!("目标设备「{}」当前离线，无法执行远端操作", dev.name));
            }
            if !dev.compatible {
                return Err(anyhow!(
                    "目标设备「{}」协议版本不兼容，请先升级电脑端 OpenBitFun",
                    dev.name
                ));
            }
        } else if self.override_transport.is_none() {
            // In live mode, require either a known online device or an active signed-in session.
            if self.secrets.get(SECRET_RELAY_TOKEN)?.is_none() {
                return Err(anyhow!("尚未登录 OpenBitFun 账号，无法执行远端操作"));
            }
        }
        Ok(())
    }

    pub fn get_write_journal(&self, invocation_id: &str) -> Result<Option<WriteJournalEntry>> {
        self.store.get_write_journal(invocation_id)
    }

    pub async fn list_workspaces(
        self: &Arc<Self>,
        device_id: &str,
    ) -> Result<Vec<SavedWorkspaceSummary>> {
        self.check_device_eligible_for_action(device_id).await?;
        let adapter = ManagerTransportAdapter(Arc::clone(self));
        let transport: &dyn RemoteHostTransport = match &self.override_transport {
            Some(mock) => mock.as_ref(),
            None => &adapter,
        };
        let reply = transport
            .invoke_device_command(
                device_id,
                build_list_workspaces_command(),
                Duration::from_secs(15),
            )
            .await?;
        let ok_reply = validate_rpc_reply(&reply)?;
        Ok(parse_workspaces_response(&ok_reply))
    }

    /// Executes an approved, idempotent write/control RPC against a connected OpenBitFun host.
    /// Records dispatch in `remote_write_journal` before wire transmission so a crash or
    /// `RELAY_REPLY_LOST` never causes a blind duplicate write.
    pub async fn execute_write_command(
        self: &Arc<Self>,
        invocation_id: &str,
        device_id: &str,
        session_id: Option<&str>,
        command_name: &str,
        command: Value,
    ) -> Result<Value> {
        if let Some(existing) = self.store.get_write_journal(invocation_id)? {
            if existing.status == "succeeded" {
                if let Some(json_str) = existing.result_json {
                    if let Ok(val) = serde_json::from_str::<Value>(&json_str) {
                        return Ok(val);
                    }
                }
                return Ok(serde_json::json!({ "ok": true, "replayed": true }));
            }
            if existing.status == "dispatched" || existing.status == "unknown" {
                return Err(anyhow!(
                    "该写指令（{invocation_id}）先前已派发但投递状态未知，已禁止自动重复执行，请先查证远端状态"
                ));
            }
        }

        self.check_device_eligible_for_action(device_id).await?;

        self.store.upsert_write_journal(&WriteJournalEntry {
            invocation_id: invocation_id.to_string(),
            device_id: device_id.to_string(),
            session_id: session_id.map(str::to_string),
            command_name: command_name.to_string(),
            status: "dispatched".to_string(),
            result_json: None,
            updated_at: now_ms(),
        })?;

        let adapter = ManagerTransportAdapter(Arc::clone(self));
        let transport: &dyn RemoteHostTransport = match &self.override_transport {
            Some(mock) => mock.as_ref(),
            None => &adapter,
        };

        let raw_result = transport
            .invoke_device_command(device_id, command, Duration::from_secs(30))
            .await;

        match raw_result {
            Ok(reply) => match validate_rpc_reply(&reply) {
                Ok(validated) => {
                    let result_json = serde_json::to_string(&validated).ok();
                    let _ = self.store.upsert_write_journal(&WriteJournalEntry {
                        invocation_id: invocation_id.to_string(),
                        device_id: device_id.to_string(),
                        session_id: session_id.map(str::to_string),
                        command_name: command_name.to_string(),
                        status: "succeeded".to_string(),
                        result_json,
                        updated_at: now_ms(),
                    });
                    Ok(validated)
                }
                Err(err) => {
                    let _ = self.store.upsert_write_journal(&WriteJournalEntry {
                        invocation_id: invocation_id.to_string(),
                        device_id: device_id.to_string(),
                        session_id: session_id.map(str::to_string),
                        command_name: command_name.to_string(),
                        status: "failed".to_string(),
                        result_json: Some(serde_json::json!({ "error": err.to_string() }).to_string()),
                        updated_at: now_ms(),
                    });
                    Err(err)
                }
            },
            Err(err) => {
                let msg = err.to_string();
                let status = if msg.contains(RELAY_REPLY_LOST) || msg.contains("timed out") {
                    "unknown"
                } else {
                    "failed"
                };
                let _ = self.store.upsert_write_journal(&WriteJournalEntry {
                    invocation_id: invocation_id.to_string(),
                    device_id: device_id.to_string(),
                    session_id: session_id.map(str::to_string),
                    command_name: command_name.to_string(),
                    status: status.to_string(),
                    result_json: Some(serde_json::json!({ "error": msg }).to_string()),
                    updated_at: now_ms(),
                });
                Err(err)
            }
        }
    }

    #[cfg(test)]
    pub async fn set_cached_devices_for_test(&self, devices: Vec<PublicConnectedDevice>) {
        *self.cached_devices.lock().await = devices;
    }

    pub async fn refresh_devices_and_sessions(
        self: &Arc<Self>,
    ) -> Result<(Vec<PublicConnectedDevice>, Vec<ProjectedRemoteSession>)> {
        let Some(token) = self.secrets.get(SECRET_RELAY_TOKEN)? else {
            return Ok((Vec::new(), Vec::new()));
        };
        let relay_url = self.current_relay_url();
        let local_id = self.ensure_local_device_id()?;
        let entries = self.http.list_devices(&relay_url, &token).await?;
        let awareness_map = self.store.list_device_awareness()?;

        let host_entries: Vec<RelayDeviceEntry> = entries
            .into_iter()
            .filter(|e| e.is_host_candidate(&local_id))
            .collect();

        let mut all_sessions = Vec::new();
        let mut public_devices = Vec::new();

        for entry in host_entries {
            let awareness_enabled = awareness_map
                .get(&entry.device_id)
                .copied()
                .unwrap_or(true);
            let online = entry.is_online();
            let compatible = entry.is_compatible();
            let mut host_stream_supported = !self
                .unsupported_hosts
                .lock()
                .await
                .get(&entry.device_id)
                .copied()
                .unwrap_or(false);

            let mut device_sessions = Vec::new();
            if online && compatible && awareness_enabled && host_stream_supported {
                match self.fetch_sessions_for_device(&entry.device_id).await {
                    Ok(list) => {
                        device_sessions = list;
                    }
                    Err(HostStreamError::Unsupported) => {
                        host_stream_supported = false;
                        self.unsupported_hosts
                            .lock()
                            .await
                            .insert(entry.device_id.clone(), true);
                    }
                    Err(_) => {
                        // Keep device online status honest even if catalog read timed out.
                    }
                }
            }

            let summary = if !awareness_enabled {
                "已暂停毕方感知".to_string()
            } else if !online {
                "设备当前离线".to_string()
            } else if !compatible {
                "远端协议版本不兼容，请升级电脑端 OpenBitFun".to_string()
            } else if !host_stream_supported {
                "当前主机版本不支持 host_stream_v1，请升级电脑端 OpenBitFun".to_string()
            } else if device_sessions.is_empty() {
                "在线 · 暂无活跃会话".to_string()
            } else {
                format!("在线 · {} 个会话", device_sessions.len())
            };

            public_devices.push(PublicConnectedDevice {
                id: entry.device_id.clone(),
                name: entry.display_name(),
                platform: entry.platform_label(),
                online,
                compatible,
                awareness_enabled,
                host_stream_supported,
                summary,
            });
            all_sessions.extend(device_sessions);
        }

        *self.cached_devices.lock().await = public_devices.clone();
        *self.cached_sessions.lock().await = all_sessions.clone();

        self.events.push(NativeEvent::DevicesUpdated {
            devices: public_devices.clone(),
            sessions: all_sessions.clone(),
        });

        Ok((public_devices, all_sessions))
    }

    pub async fn fetch_sessions_for_device(
        self: &Arc<Self>,
        device_id: &str,
    ) -> std::result::Result<Vec<ProjectedRemoteSession>, HostStreamError> {
        let adapter = ManagerTransportAdapter(Arc::clone(self));
        let transport: &dyn RemoteHostTransport = match &self.override_transport {
            Some(mock) => mock.as_ref(),
            None => &adapter,
        };
        let (sessions, epoch, cursor) =
            fetch_host_catalog_sessions(transport, device_id, &self.subscription_id).await?;
        self.stream_cursors
            .lock()
            .await
            .insert((device_id.to_string(), "@host/catalog".to_string()), (epoch, cursor));
        Ok(sessions)
    }

    pub async fn read_session_digest(
        self: &Arc<Self>,
        device_id: &str,
        session_id: &str,
    ) -> std::result::Result<SessionDigest, HostStreamError> {
        // Respect user's per-device awareness toggle before touching the host.
        if let Ok(map) = self.store.list_device_awareness() {
            if map.get(device_id) == Some(&false) {
                return Err(HostStreamError::Other(
                    "用户已关闭该设备的毕方感知开关".to_string(),
                ));
            }
        }
        let prev = self
            .stream_cursors
            .lock()
            .await
            .get(&(device_id.to_string(), session_id.to_string()))
            .copied();
        let (prev_epoch, prev_cursor) = match prev {
            Some((e, c)) => (Some(e), Some(c)),
            None => (None, None),
        };
        let adapter = ManagerTransportAdapter(Arc::clone(self));
        let transport: &dyn RemoteHostTransport = match &self.override_transport {
            Some(mock) => mock.as_ref(),
            None => &adapter,
        };
        let digest = fetch_session_digest(
            transport,
            device_id,
            session_id,
            &self.subscription_id,
            prev_epoch,
            prev_cursor,
        )
        .await?;
        self.stream_cursors.lock().await.insert(
            (device_id.to_string(), session_id.to_string()),
            (digest.epoch, digest.cursor),
        );
        Ok(digest)
    }

    async fn invoke_live_rpc(
        self: &Arc<Self>,
        device_id: &str,
        command: Value,
        timeout: Duration,
    ) -> Result<Value> {
        let rpc = self.ensure_connected().await?;
        let key = self.peer_message_key(device_id, false).await?;
        let plaintext = serde_json::to_string(&command)?;
        let (enc_data, enc_nonce) = encrypt_to_base64(&key, &plaintext)?;
        let (resp_data, resp_nonce) = rpc
            .call_encrypted(device_id, &enc_data, &enc_nonce, timeout)
            .await?;
        let reply_plain = self
            .decrypt_from_peer(device_id, &resp_data, &resp_nonce)
            .await?;
        serde_json::from_str(&reply_plain)
            .map_err(|e| anyhow!("invalid JSON from remote host: {e}"))
    }
}

struct ManagerTransportAdapter(Arc<RemoteManager>);

#[async_trait]
impl RemoteHostTransport for ManagerTransportAdapter {
    async fn invoke_device_command(
        &self,
        device_id: &str,
        command: Value,
        timeout: Duration,
    ) -> Result<Value> {
        self.0.invoke_live_rpc(device_id, command, timeout).await
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
