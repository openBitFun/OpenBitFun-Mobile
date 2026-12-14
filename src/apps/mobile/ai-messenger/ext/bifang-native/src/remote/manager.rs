//! High-level RemoteManager coordinating Relay auth, E2EE peer keys, Socket.IO realtime
//! presence/hints, `host_stream_v1` catalog/session reads, and per-device awareness policy.

use crate::events::{EventHub, NativeEvent};
use crate::remote::account::{
    authorized_access_token, is_retired_official_relay, validate_relay_base_url, AuthPollResponse, AuthStartResponse,
    PersistedAccountMeta, RelayDeviceEntry, RelayHttpClient, DEFAULT_RELAY_URL,
};
use super::account::uses_device_network;
use super::link::{DeviceNetwork, Record, REAUTHORIZE, RECORD};
use std::path::PathBuf;
use std::collections::HashSet;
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
    RemoteHostTransport, SessionDigest,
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
use tokio_util::sync::CancellationToken;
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
    pub requires_device_authorization: bool,
    pub retired_endpoint_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicConnectedDevice {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub online: bool,
    #[serde(default)]
    pub presence_unknown: bool,
    pub compatible: bool,
    pub awareness_enabled: bool,

    pub summary: String,
}

struct LiveConnection {
    id: Uuid,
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
    relay_dial: Mutex<()>,
    stream_cursors: Arc<Mutex<HashMap<(String, String), (u64, u64)>>>,
    /// Optional test override transport for scripted host verification.
    override_transport: Option<Arc<dyn RemoteHostTransport>>,
    mesh_root: Option<PathBuf>,
    mesh: Mutex<Option<Arc<DeviceNetwork>>>,
    mesh_ids: Mutex<HashSet<String>>,
    directory_update: Mutex<()>,
    reads: Mutex<HashMap<String, CancellationToken>>,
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
            relay_dial: Mutex::new(()),
            stream_cursors: Arc::new(Mutex::new(HashMap::new())),
            override_transport: None,
            mesh_root: None,
            mesh: Mutex::new(None),
            mesh_ids: Mutex::default(),
            directory_update: Mutex::new(()),
            reads: Mutex::default(),
            im_handler: None,
        })
    }

    pub fn with_device_network(mut self, root: PathBuf) -> Self {
        self.mesh_root = Some(root);
        self
    }

    async fn network(&self) -> Result<Option<Arc<DeviceNetwork>>> {
        let Some(root) = self.mesh_root.as_ref() else { return Ok(None) };
        let Some(meta) = self.store.load_account_meta()? else { return Ok(None) };
        if !uses_device_network(&meta.relay_url) { return Ok(None) }
        let mut mesh = self.mesh.lock().await;
        if mesh.is_none() {
            let record = Record::load(self.secrets.as_ref(), &meta.user_id)?.ok_or_else(|| anyhow!(REAUTHORIZE))?;
            *mesh = Some(Arc::new(DeviceNetwork::start(root, record, self.http.clone(), self.secrets.clone())));
        }
        Ok(mesh.clone())
    }

    async fn close_account_connections(&self) {
        let _dial = self.relay_dial.lock().await;
        if let Some(mesh) = self.mesh.lock().await.take() { mesh.shutdown().await; }
        if let Some(live) = self.live.lock().await.take() { let _ = live.shutdown.send(()); }
        self.mesh_ids.lock().await.clear();
        self.cached_devices.lock().await.clear();
        for (_, read) in self.reads.lock().await.drain() {
            read.cancel();
        }

        self.stream_cursors.lock().await.clear();
        self.peer_keys.lock().await.clear();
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
            let requires_device_authorization = self.mesh_root.is_some() && uses_device_network(&meta.relay_url)
                && Record::load(self.secrets.as_ref(), &meta.user_id)?.is_none();
            Ok(PublicAuthState {
                requires_device_authorization,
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
                requires_device_authorization: false,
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
                let _ = tokio::join!(this.ensure_connected(), this.refresh_devices());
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

        let access_token = authorized_access_token(&payload)?;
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

        let _update = self.directory_update.lock().await;
        let mut login_name = login_name;
        let record = if self.mesh_root.is_some() && uses_device_network(&relay_url) {
            let record = Record::register(&self.http, &payload, &user_id, self.secrets.as_ref()).await?;
            if let Ok(response) = self.http.raw_client().get(format!("{}/me", super::link::IDENTITY))
                .bearer_auth(access_token).send().await {
                if let Ok(me) = response.json::<Value>().await {
                    if let Some(name) = me["email"].as_str().or_else(|| me.pointer("/user/login").and_then(Value::as_str)) {
                        login_name = name.to_string();
                    }
                }
            }
            Some(record)
        } else { None };
        self.close_account_connections().await;
        if let Some(record) = record { record.save(self.secrets.as_ref())?; }
        else { self.secrets.delete(RECORD)?; }
        if self.secrets.get(crate::config::SECRET_MANAGED_ACCOUNT_TOKEN)? == self.secrets.get(SECRET_RELAY_TOKEN)? {
            self.secrets.delete(crate::config::SECRET_MANAGED_ACCOUNT_TOKEN)?;
        }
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
            let _ = tokio::join!(this.ensure_connected(), this.refresh_devices());
        });

        Ok(AuthPollResponse {
            status: "completed".to_string(),
            completed: true,
            account: Some(meta),
            message: Some("登录成功，正在同步账号下的在线设备…".to_string()),
        })
    }

    pub async fn sign_out(&self) -> Result<PublicAuthState> {
        let _update = self.directory_update.lock().await;
        self.close_account_connections().await;
        self.secrets.delete(RECORD)?;
        let relay_url = self.store.load_account_meta()?.map(|m| m.relay_url).unwrap_or_else(|| self.current_relay_url());
        if let Some(token) = self.secrets.get(SECRET_RELAY_TOKEN)? {
            if self.secrets.get(crate::config::SECRET_MANAGED_ACCOUNT_TOKEN)?.as_ref() == Some(&token) {
                self.secrets.delete(crate::config::SECRET_MANAGED_ACCOUNT_TOKEN)?;
            }
            let _ = self.http.logout(&relay_url, &token).await;
        }
        self.secrets.delete(SECRET_RELAY_TOKEN)?;
        self.store.clear_account_meta()?;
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
        let _dial = self.relay_dial.lock().await;
        if let Some(live) = self.live.lock().await.as_ref() {
            return Ok(live.rpc.clone());
        }
        let token = self
            .secrets
            .get(SECRET_RELAY_TOKEN)?
            .ok_or_else(|| anyhow!("尚未登录 OpenBitFun 账号"))?;
        let relay_url = self.store.load_account_meta()?.ok_or_else(|| anyhow!("尚未登录"))?.relay_url;
        *self.connection_state.lock().await = "connecting".to_string();

        let attempt = tokio::time::timeout(Duration::from_secs(15),
            RelaySocket::connect(&relay_url, &token, self.http.raw_client().clone()))
            .await.unwrap_or_else(|_| Err(anyhow!("消息连接超时")));
        let mut socket = match attempt {
            Ok(socket) => socket,
            Err(error) => {
                *self.connection_state.lock().await = "disconnected".into();
                let meta = self.store.load_account_meta()?;
                self.events.push(NativeEvent::AuthUpdated {
                    signed_in: meta.is_some(), login: meta.map(|m| m.login),
                    connection_state: "disconnected".into(),
                });
                return Err(error);
            }
        };
        let id = Uuid::new_v4();
        let rpc = socket.rpc_sender();
        let (tx, mut rx) = tokio::sync::oneshot::channel::<()>();

        *self.connection_state.lock().await = "connected".to_string();
        *self.live.lock().await = Some(LiveConnection {
            id,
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
            let _dial = this.relay_dial.lock().await;
            let mut live = this.live.lock().await;
            if !live.as_ref().is_some_and(|socket| socket.id == id) { return; }
            live.take();
            drop(live);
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
            let _ = self.refresh_devices().await;
            return;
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
        let relay_url = self.store.load_account_meta()?.ok_or_else(|| anyhow!("尚未登录"))?.relay_url;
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
    ) -> Result<()> {
        // Saving a local boundary must never wait for a directory or host request.
        let mut devices = self.cached_devices.lock().await;
        let mut reads = self.reads.lock().await;
        self.store.set_device_awareness(device_id, enabled, now_ms())?;
        if let Some(device) = devices.iter_mut().find(|d| d.id == device_id) {
            device.awareness_enabled = enabled;
        }
        if !enabled {
            if let Some(read) = reads.remove(device_id) {
                read.cancel();
            }
        }
        Ok(())
    }

    async fn begin_read(&self, device_id: &str) -> Result<CancellationToken> {
        let mut reads = self.reads.lock().await;
        self.check_access(device_id)?;
        Ok(reads.entry(device_id.to_owned()).or_default().clone())
    }

    fn check_access(&self, device_id: &str) -> Result<()> {
        let map = self.store.list_device_awareness()?;
        anyhow::ensure!(map.get(device_id) != Some(&false), "已暂停访问这台电脑");
        Ok(())
    }

    pub async fn list_cached_devices(&self) -> Vec<PublicConnectedDevice> {
        self.cached_devices.lock().await.clone()
    }

    pub async fn list_sessions(self: &Arc<Self>, target: Option<&str>) -> Result<Vec<ProjectedRemoteSession>> {
        let _update = self.directory_update.lock().await;
        let devices = self.list_cached_devices().await;
        let targets = if let Some(target) = target {
            let device = devices.iter().find(|d| d.id == target).ok_or_else(|| anyhow!("请刷新设备列表后重试"))?;
            anyhow::ensure!(device.awareness_enabled && device.online && device.compatible, "该电脑当前无法读取会话");
            vec![device]
        } else {
            devices.iter().filter(|d| d.online && d.compatible && d.awareness_enabled).collect()
        };
        // A pause invalidates the whole read, even after a quick resume or while
        // another computer in the same lookup is still responding.
        let mut batches = Vec::new();
        for device in targets {
            let access = self.begin_read(&device.id).await?;
            let rows = tokio::select! {
                biased;
                _ = access.cancelled() => return Err(anyhow!("电脑访问已中断")),
                result = self.fetch_sessions_for_device(&device.id) => result?,
            };
            batches.push((access, rows));
        }
        anyhow::ensure!(batches.iter().all(|(access, _)| !access.is_cancelled()), "电脑访问已中断");
        Ok(batches.into_iter().flat_map(|(_, rows)| rows).collect())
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
        let devices = self.cached_devices.lock().await;
        self.check_access(device_id)?;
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
        let access = self.begin_read(device_id).await?;
        self.check_device_eligible_for_action(device_id).await?;
        let adapter = ManagerTransportAdapter(Arc::clone(self));
        let transport: &dyn RemoteHostTransport = match &self.override_transport {
            Some(mock) => mock.as_ref(),
            None => &adapter,
        };
        let reply = tokio::select! {
            biased;
            _ = access.cancelled() => return Err(anyhow!("电脑访问已中断")),
            reply = transport.invoke_device_command(
                device_id, build_list_workspaces_command(), Duration::from_secs(15),
            ) => reply?,
        };
        anyhow::ensure!(!access.is_cancelled(), "电脑访问已中断");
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

    pub async fn refresh_devices(
        self: &Arc<Self>,
    ) -> Result<Vec<PublicConnectedDevice>> {
        let _update = self.directory_update.lock().await;
        let Some(token) = self.secrets.get(SECRET_RELAY_TOKEN)? else {
            return Ok(Vec::new());
        };
        let meta = self.store.load_account_meta()?.ok_or_else(|| anyhow!("请重新登录"))?;
        let local_id = meta.device_id;
        let directory = async {
            if let Some(mesh) = self.network().await? {
                let (mut devices, status) = mesh.list().await?;
                let ids: HashSet<_> = devices.iter().map(|d| d.device_id.clone()).collect();
                if let Ok(legacy) = self.http.list_devices(&meta.relay_url, &token).await {
                    devices.extend(legacy.into_iter().filter(|d| !ids.contains(&d.device_id)));
                }
                *self.mesh_ids.lock().await = ids;
                Ok((devices, Some(status)))
            } else {
                Ok((self.http.list_devices(&meta.relay_url, &token).await?, None))
            }
        }.await;
        let (entries, status) = directory.map_err(|e: anyhow::Error| {
            self.events.push(NativeEvent::DeviceListUnavailable {});
            e
        })?;
        let mesh_ids = self.mesh_ids.lock().await.clone();
        let mut cached = self.cached_devices.lock().await;
        let awareness_map = self.store.list_device_awareness()?;

        let host_entries: Vec<RelayDeviceEntry> = entries
            .into_iter()
            .filter(|e| e.is_host_candidate(&local_id))
            .collect();


        let mut public_devices = Vec::new();

        for entry in host_entries {
            let awareness_enabled = awareness_map
                .get(&entry.device_id)
                .copied()
                .unwrap_or(true);
            let mesh = if mesh_ids.contains(&entry.device_id) { status.as_ref() } else { None };
            let routed = mesh.is_some_and(|m| m.peer(&entry.device_id).is_some());
            let online = if mesh.is_some() { routed || entry.online == Some(true) } else { entry.is_online() };
            let mesh_unavailable = mesh.is_some_and(|m| !routed && m.state != openbitfun_link::MeshState::Running);
            let compatible = entry.is_compatible();
            let summary = if mesh_unavailable {
                "手机暂未连上设备网络，电脑状态待确认".to_string()
            } else if !online {
                "设备当前离线".to_string()
            } else if !compatible {
                "远端协议版本不兼容，请升级电脑端 OpenBitFun".to_string()
            } else if mesh.is_some() && !routed {
                "暂时无法连接这台电脑".to_string()
            } else {
                String::new()
            };

            public_devices.push(PublicConnectedDevice {
                id: entry.device_id.clone(),
                name: entry.display_name(),
                platform: entry.platform_label(),
                online,
                presence_unknown: mesh_unavailable && !online,
                compatible,
                awareness_enabled,

                summary,
            });

        }

        *cached = public_devices.clone();


        self.events.push(NativeEvent::DevicesUpdated {
            devices: public_devices.clone(),
            sessions: Vec::new(),
        });

        Ok(public_devices)
    }

    async fn fetch_sessions_for_device(
        self: &Arc<Self>,
        device_id: &str,
    ) -> std::result::Result<Vec<ProjectedRemoteSession>, HostStreamError> {
        if self.mesh_ids.lock().await.contains(device_id) {
            let mesh = self.network().await.map_err(|e| HostStreamError::Other(e.to_string()))?.ok_or_else(|| HostStreamError::Other(REAUTHORIZE.into()))?;
            return mesh.sessions(device_id).await.map_err(|e| HostStreamError::Other(e.to_string()));
        }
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
        let access = self.begin_read(device_id).await.map_err(|e| HostStreamError::Other(e.to_string()))?;
        let interrupted = || HostStreamError::Other("电脑访问已中断".into());
        let digest = tokio::select! {
            biased;
            _ = access.cancelled() => return Err(interrupted()),
            result = self.fetch_digest(device_id, session_id) => result?,
        };
        if access.is_cancelled() { return Err(interrupted()); }
        Ok(digest)
    }

    async fn fetch_digest(
        self: &Arc<Self>,
        device_id: &str,
        session_id: &str,
    ) -> std::result::Result<SessionDigest, HostStreamError> {
        if self.mesh_ids.lock().await.contains(device_id) {
            let mesh = self.network().await.map_err(|e| HostStreamError::Other(e.to_string()))?.ok_or_else(|| HostStreamError::Other(REAUTHORIZE.into()))?;
            let reply = mesh.invoke(device_id, serde_json::json!({"cmd":"get_session_messages","session_id":session_id,"limit":8}), Duration::from_secs(20))
                .await.map_err(|e| HostStreamError::Other(e.to_string()))?;
            return super::host_stream::mesh_digest(device_id, session_id, &reply);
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
        if self.mesh_ids.lock().await.contains(device_id) {
            let mesh = self.network().await?.ok_or_else(|| anyhow!(REAUTHORIZE))?;
            self.check_access(device_id)?;
            return mesh.invoke(device_id, command, timeout).await;
        }
        let rpc = self.ensure_connected().await?;
        let key = self.peer_message_key(device_id, false).await?;
        let plaintext = serde_json::to_string(&command)?;
        let (enc_data, enc_nonce) = encrypt_to_base64(&key, &plaintext)?;
        self.check_access(device_id)?;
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
