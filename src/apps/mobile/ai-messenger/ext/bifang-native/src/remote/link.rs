//! Same-account desktop discovery and authenticated commands on OpenBitFun Link.
use super::account::{RelayDeviceEntry, RelayHttpClient};
use super::crypto::{derive_message_key, encode_secret_base64, generate_secret, parse_key_32};
use crate::secret_store::SecretStore;
use anyhow::{Result, anyhow, ensure};
use openbitfun_link::session::{AccountIdentity, AccountSession, BoxFuture, Link, LinkOptions};
use openbitfun_link::{LinkNode, MeshState, MeshStatus, NodeRole};
use openbitfun_obp::client::{MeshConnector, MeshDialer, MeshOpenFuture, MeshTarget};
use openbitfun_obp::{MeshAuthority, MeshIo, PairKeyFuture};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{net::Ipv4Addr, path::Path, sync::Arc, time::Duration};
use tokio::sync::Mutex;
use uuid::Uuid;

pub const DIRECTORY: &str = "https://super.openbitfun.com/directory";
pub const IDENTITY: &str = "https://auth.openbitfun.com/api/v1";
pub const RECORD: &str = "device_network_account";
pub const REAUTHORIZE: &str = "请在「账号与电脑」重新授权一次，以查看新版 OpenBitFun 电脑。";
const NAME: &str = "OpenBitFun Mobile · 毕方";

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Tokens {
    access_token: String,
    refresh_token: String,
    access_expires_at: i64,
    refresh_expires_at: i64,
}

#[derive(Serialize, Deserialize)]
pub struct Record {
    tokens: Tokens,
    directory_token: String,
    directory: String,
    pub user_id: String,
    device_id: String,
    secret: String,
}

impl Record {
    pub async fn register(
        http: &RelayHttpClient,
        payload: &Value,
        expected_user: &str,
        secrets: &dyn SecretStore,
    ) -> Result<Self> {
        let tokens: Tokens = serde_json::from_value(payload["tokens"].clone())
            .map_err(|_| anyhow!("登录服务未返回设备网络授权，请重新登录。"))?;
        let previous = Self::load(secrets, expected_user)?;
        let (device_id, key) = match previous {
            Some(record) => (record.device_id, parse_key_32(&record.secret)?),
            None => (Uuid::new_v4().simple().to_string(), generate_secret()),
        };
        let (directory_token, user_id) = http
            .login_device(DIRECTORY, &tokens.access_token, &device_id, NAME, &key)
            .await?;
        ensure!(user_id == expected_user, "设备目录返回了其他账号");
        Ok(Self {
            tokens,
            directory_token,
            directory: DIRECTORY.into(),
            user_id,
            device_id,
            secret: encode_secret_base64(&key),
        })
    }

    pub fn load(secrets: &dyn SecretStore, user: &str) -> Result<Option<Self>> {
        let Some(raw) = secrets.get(RECORD)? else {
            return Ok(None);
        };
        let record: Self = serde_json::from_str(&raw)?;
        Ok((record.user_id == user && record.directory == DIRECTORY).then_some(record))
    }

    pub fn save(&self, secrets: &dyn SecretStore) -> Result<()> {
        secrets.set(RECORD, &serde_json::to_string(self)?)
    }
}

struct Authority {
    id: AccountIdentity,
    http: RelayHttpClient,
    secrets: Arc<dyn SecretStore>,
    record: Mutex<Option<Record>>,
}

impl Authority {
    async fn access(&self) -> Result<String> {
        let mut guard = self.record.lock().await;
        let record = guard.as_mut().ok_or_else(|| anyhow!(REAUTHORIZE))?;
        let now = (openbitfun_link::now_ms() / 1000) as i64;
        if record.tokens.access_expires_at <= now + 120 {
            ensure!(record.tokens.refresh_expires_at > now, REAUTHORIZE);
            let response = self
                .http
                .raw_client()
                .post(format!("{IDENTITY}/auth/refresh"))
                .json(&json!({"refreshToken": record.tokens.refresh_token}))
                .send()
                .await?;
            ensure!(
                response.status() != reqwest::StatusCode::UNAUTHORIZED,
                REAUTHORIZE
            );
            record.tokens = response.error_for_status()?.json().await?;
            record.save(self.secrets.as_ref())?;
        }
        Ok(record.tokens.access_token.clone())
    }

    async fn directory_token(&self) -> Result<String> {
        self.record
            .lock()
            .await
            .as_ref()
            .map(|r| r.directory_token.clone())
            .ok_or_else(|| anyhow!(REAUTHORIZE))
    }

    async fn renew_directory(&self, rejected: &str) -> Result<String> {
        let access = self.access().await?;
        let mut guard = self.record.lock().await;
        let record = guard.as_mut().ok_or_else(|| anyhow!(REAUTHORIZE))?;
        if record.directory_token == rejected {
            let key = parse_key_32(&record.secret)?;
            let (token, user) = self
                .http
                .login_device(DIRECTORY, &access, &record.device_id, NAME, &key)
                .await?;
            ensure!(user == record.user_id, "设备目录返回了其他账号");
            record.directory_token = token;
            record.save(self.secrets.as_ref())?;
        }
        Ok(record.directory_token.clone())
    }

    async fn key(&self, peer: &str) -> Result<[u8; 32]> {
        let token = self.directory_token().await?;
        let key = match self
            .http
            .fetch_peer_public_key(DIRECTORY, &token, peer)
            .await
        {
            Err(e) if super::account::unauthorized(&e) => {
                let token = self.renew_directory(&token).await?;
                self.http
                    .fetch_peer_public_key(DIRECTORY, &token, peer)
                    .await?
            }
            other => other?,
        };
        let guard = self.record.lock().await;
        let secret = &guard.as_ref().ok_or_else(|| anyhow!(REAUTHORIZE))?.secret;
        derive_message_key(&parse_key_32(secret)?, &key)
    }
}

impl AccountSession for Authority {
    fn identity(&self) -> BoxFuture<'_, Option<AccountIdentity>> {
        Box::pin(async { self.record.lock().await.as_ref().map(|_| self.id.clone()) })
    }
    fn access_token(&self) -> BoxFuture<'_, Result<Option<String>, String>> {
        Box::pin(async { self.access().await.map(Some).map_err(|e| e.to_string()) })
    }
}

impl MeshAuthority for Authority {
    fn local_device_id(&self) -> Option<String> {
        Some(self.id.device_id.clone())
    }
    fn pair_key<'a>(&'a self, device_id: &'a str) -> PairKeyFuture<'a> {
        Box::pin(async move { self.key(device_id).await.map_err(|e| e.to_string()) })
    }
}

struct Streams(Arc<LinkNode>);
impl MeshConnector for Streams {
    fn open(&self, ip: Ipv4Addr, port: u16) -> MeshOpenFuture<'_> {
        Box::pin(async move {
            self.0
                .connect_addr((ip, port).into(), Duration::from_secs(15))
                .await
                .map(|stream| Box::new(stream) as Box<dyn MeshIo>)
        })
    }
}

pub struct DeviceNetwork {
    authority: Arc<Authority>,
    link: Arc<Link>,
}

impl DeviceNetwork {
    pub fn start(
        root: &Path,
        record: Record,
        http: RelayHttpClient,
        secrets: Arc<dyn SecretStore>,
    ) -> Self {
        let mut options =
            LinkOptions::from_environment(root.join(&record.device_id), env!("CARGO_PKG_VERSION"));
        options.role = NodeRole::Controller;
        options.display_name = Some(NAME.into());
        let id = AccountIdentity {
            user_id: record.user_id.clone(),
            device_id: record.device_id.clone(),
        };
        let authority = Arc::new(Authority {
            id,
            http,
            secrets,
            record: Mutex::new(Some(record)),
        });
        let link = Link::start(options, authority.clone());
        Self { authority, link }
    }

    pub async fn shutdown(&self) {
        self.authority.record.lock().await.take();
        self.link.shutdown().await;
    }

    pub async fn list(&self) -> Result<(Vec<RelayDeviceEntry>, MeshStatus)> {
        let a = &self.authority;
        let token = a.directory_token().await?;
        let mut devices = match a.http.list_devices(DIRECTORY, &token).await {
            Err(e) if super::account::unauthorized(&e) => {
                let token = a.renew_directory(&token).await?;
                a.http.list_devices(DIRECTORY, &token).await?
            }
            other => other?,
        };
        devices.retain(|d| d.is_host_candidate(&a.id.device_id));
        let mut updates = self.link.subscribe();
        let _ = tokio::time::timeout(
            Duration::from_secs(10),
            updates.wait_for(|status| {
                devices.is_empty()
                    || matches!(status.state, MeshState::Failed | MeshState::Unsupported)
                    || (status.state == MeshState::Running
                        && devices.iter().any(|d| status.peer(&d.device_id).is_some()))
            }),
        )
        .await;
        let status = self.link.status();
        devices.retain(|d| {
            !status
                .peer(&d.device_id)
                .is_some_and(|p| p.role.is_controller())
        });
        Ok((devices, status))
    }

    async fn connect(&self, device: &str) -> Result<openbitfun_obp::client::MeshObpConnection> {
        let node = self
            .link
            .node()
            .ok_or_else(|| anyhow!("手机尚未连上设备网络"))?;
        let (ip, role) = node
            .resolve_member(device)
            .await
            .ok_or_else(|| anyhow!("暂时无法连接这台电脑"))?;
        ensure!(!role.is_controller(), "此设备不提供电脑会话");
        let dialer = MeshDialer {
            connector: Arc::new(Streams(node)),
            authority: self.authority.clone(),
        };
        let target = MeshTarget {
            device_id: device.into(),
            virtual_ip: ip,
            port: None,
        };
        dialer
            .connect(&target, Default::default())
            .await
            .map_err(anyhow::Error::msg)
    }

    pub async fn sessions(
        &self,
        device: &str,
    ) -> Result<Vec<super::host_stream::ProjectedRemoteSession>> {
        let connection = self.connect(device).await?;
        let catalog = Self::call(
            &connection,
            json!({"cmd":"list_recent_workspaces"}),
            Duration::from_secs(15),
        )
        .await?;
        ensure!(
            catalog["resp"] == "recent_workspaces",
            "电脑未返回工作区目录"
        );
        let opened = catalog["opened_workspaces"]
            .as_array()
            .or_else(|| catalog["workspaces"].as_array())
            .ok_or_else(|| anyhow!("工作区目录格式有误"))?;
        let mut sessions = Vec::new();
        for workspace in opened {
            let id = workspace["workspace_id"]
                .as_str()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| anyhow!("电脑未提供工作区标识"))?;
            let mut offset = 0;
            loop {
                let page = Self::call(
                    &connection,
                    json!({"cmd":"list_sessions","workspace_id":id,"limit":20,"offset":offset}),
                    Duration::from_secs(15),
                )
                .await?;
                let rows = super::host_stream::mesh_sessions(device, &page)?;
                let count = rows.len();
                sessions.extend(rows);
                if page["has_more"] != true {
                    break;
                }
                ensure!(count > 0, "电脑返回了空的后续页");
                offset += count;
            }
        }
        Ok(sessions)
    }

    pub async fn invoke(&self, device: &str, command: Value, timeout: Duration) -> Result<Value> {
        let connection = self.connect(device).await?;
        Self::call(&connection, command, timeout).await
    }

    async fn call(
        connection: &openbitfun_obp::client::MeshObpConnection,
        command: Value,
        timeout: Duration,
    ) -> Result<Value> {
        let reply = tokio::time::timeout(
            timeout,
            connection.call("obp_remote_command", json!({"command": command})),
        )
        .await?
        .map_err(|e| anyhow!(e.message))?;
        Ok(reply)
    }
}
