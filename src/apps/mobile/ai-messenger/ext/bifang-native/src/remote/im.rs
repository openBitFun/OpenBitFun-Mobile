//! Native in-app direct IM client for OpenBitFun Mobile (Bifang).
//!
//! Designed to pair with the `OpenBitFun` `relay-service` IM extension (`/api/im/*`
//! + Socket.IO `im-message` / `im-read` events), while staying completely isolated
//! from `host_stream_v1` zero-history remote-control lanes.
//!
//! Boundary guardrails:
//! - Bifang Agent NEVER has a tool to call `send_direct_message`; only explicit
//!   user confirmation from `OutboundPreview` or direct chat input may send.
//! - Every outbound message carries a stable UUID `client_msg_id` for offline
//!   outbox retries and server-side idempotent deduplication.

use crate::events::{EventHub, NativeEvent};
use crate::remote::account::{validate_relay_base_url, RelayHttpClient, DEFAULT_RELAY_URL};
use crate::remote::manager::SECRET_RELAY_TOKEN;
use crate::secret_store::SecretStore;
use crate::storage::{LocalStore, StoredImMessage, StoredImOutbox, StoredImThread};
use anyhow::{anyhow, ensure, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImSendResult {
    pub message: StoredImMessage,
    pub queued_offline: bool,
    pub notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImOutboxFlushResult {
    pub delivered: usize,
    pub remaining: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerThreadDto {
    thread_id: String,
    peer_user_id: String,
    peer_login: String,
    #[serde(default)]
    peer_display_name: Option<String>,
    #[serde(default)]
    last_seq: i64,
    #[serde(default)]
    read_seq: i64,
    #[serde(default)]
    unread_count: i64,
    #[serde(default)]
    updated_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerMessageDto {
    message_id: String,
    thread_id: String,
    seq: i64,
    client_msg_id: String,
    sender_user_id: String,
    body: String,
    #[serde(default)]
    reply_to_id: Option<String>,
    created_at: i64,
}

pub struct ImManager {
    store: Arc<LocalStore>,
    secrets: Arc<dyn SecretStore>,
    events: Arc<EventHub>,
    http: RelayHttpClient,
}

impl ImManager {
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
        })
    }

    fn relay_url(&self) -> String {
        self.store
            .load_relay_url()
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_RELAY_URL.to_string())
    }

    fn endpoint(&self, path: &str) -> Result<reqwest::Url> {
        let mut url = validate_relay_base_url(&self.relay_url())?;
        let base_path = url.path().trim_end_matches('/').to_string();
        url.set_path(&format!("{base_path}{path}"));
        Ok(url)
    }

    fn auth_token(&self) -> Result<Option<String>> {
        self.secrets.get(SECRET_RELAY_TOKEN)
    }

    fn local_user_id(&self) -> String {
        self.store
            .load_account_meta()
            .ok()
            .flatten()
            .map(|m| m.user_id)
            .unwrap_or_else(|| "user".to_string())
    }

    pub fn list_cached_threads(&self) -> Result<Vec<StoredImThread>> {
        self.store.list_im_threads()
    }

    pub fn list_cached_messages(&self, thread_id: &str) -> Result<Vec<StoredImMessage>> {
        self.store.list_im_messages(thread_id)
    }

    /// Refreshes direct IM threads from Relay `/api/im/threads`.
    /// Gracefully returns local cached threads if offline or if the target Relay
    /// deployment has not yet enabled the IM extension (HTTP 404/501).
    pub async fn sync_threads(&self) -> Result<Vec<StoredImThread>> {
        let Some(token) = self.auth_token()? else {
            return self.store.list_im_threads();
        };
        let url = self.endpoint("/api/im/threads")?;
        let resp = match self.http.raw_client().get(url).bearer_auth(&token).send().await {
            Ok(r) => r,
            Err(_) => return self.store.list_im_threads(),
        };
        if !resp.status().is_success() {
            return self.store.list_im_threads();
        }
        let dtos: Vec<ServerThreadDto> = resp.json().await.unwrap_or_default();
        for dto in dtos {
            let thread = StoredImThread {
                thread_id: dto.thread_id,
                peer_user_id: dto.peer_user_id,
                peer_login: dto.peer_login.clone(),
                peer_display_name: dto
                    .peer_display_name
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or(dto.peer_login),
                last_seq: dto.last_seq,
                read_seq: dto.read_seq,
                unread_count: dto.unread_count,
                updated_at: dto.updated_at,
            };
            self.store.upsert_im_thread(&thread)?;
        }
        self.store.list_im_threads()
    }

    /// Creates or opens a 1:1 direct thread with another OpenBitFun account handle.
    pub async fn open_direct_thread(&self, peer_handle: &str) -> Result<StoredImThread> {
        let peer_handle = peer_handle.trim();
        ensure!(!peer_handle.is_empty(), "联系人账号不能为空");
        let token = self
            .auth_token()?
            .ok_or_else(|| anyhow!("请先在「我的毕方」登录 OpenBitFun 账号后再添加站内联系人"))?;
        let url = self.endpoint("/api/im/threads")?;
        let resp = self
            .http
            .raw_client()
            .post(url)
            .bearer_auth(&token)
            .json(&json!({ "peerHandle": peer_handle }))
            .send()
            .await?;
        if resp.status().as_u16() == 404 || resp.status().as_u16() == 501 {
            return Err(anyhow!(
                "当前连接的 Relay 尚未启用站内 IM 扩展（/api/im/threads），请升级 Relay 服务"
            ));
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("创建联系人会话失败（HTTP {status}）：{text}"));
        }
        let dto: ServerThreadDto = resp.json().await?;
        let thread = StoredImThread {
            thread_id: dto.thread_id,
            peer_user_id: dto.peer_user_id,
            peer_login: dto.peer_login.clone(),
            peer_display_name: dto
                .peer_display_name
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(dto.peer_login),
            last_seq: dto.last_seq,
            read_seq: dto.read_seq,
            unread_count: dto.unread_count,
            updated_at: dto.updated_at,
        };
        self.store.upsert_im_thread(&thread)?;
        Ok(thread)
    }

    /// Pulls messages after `after_seq` for `thread_id` and persists them deduplicated by
    /// both `message_id` and `client_msg_id`.
    pub async fn pull_messages(
        &self,
        thread_id: &str,
        after_seq: Option<i64>,
    ) -> Result<Vec<StoredImMessage>> {
        let Some(token) = self.auth_token()? else {
            return self.store.list_im_messages(thread_id);
        };
        let path = format!("/api/im/threads/{}/messages", urlencoding::encode(thread_id));
        let mut url = self.endpoint(&path)?;
        if let Some(seq) = after_seq {
            url.set_query(Some(&format!("after_seq={seq}&limit=100")));
        } else {
            url.set_query(Some("limit=100"));
        }
        let resp = match self.http.raw_client().get(url).bearer_auth(&token).send().await {
            Ok(r) => r,
            Err(_) => return self.store.list_im_messages(thread_id),
        };
        if !resp.status().is_success() {
            return self.store.list_im_messages(thread_id);
        }
        let dtos: Vec<ServerMessageDto> = resp.json().await.unwrap_or_default();
        for dto in dtos {
            let msg = StoredImMessage {
                message_id: dto.message_id,
                thread_id: dto.thread_id,
                seq: dto.seq,
                client_msg_id: dto.client_msg_id,
                sender_user_id: dto.sender_user_id,
                body: dto.body,
                reply_to_id: dto.reply_to_id,
                delivery_status: "delivered".to_string(),
                created_at: dto.created_at,
            };
            self.store.upsert_im_message(&msg)?;
        }
        self.store.list_im_messages(thread_id)
    }

    /// Sends a user-confirmed direct message with an idempotent `client_msg_id`.
    /// If network or Relay is temporarily unavailable, persists the message in `im_outbox`
    /// with `delivery_status = "queued_offline"` for automatic retry on reconnect.
    pub async fn send_direct_message(
        &self,
        thread_id: &str,
        body: &str,
        reply_to_id: Option<String>,
        client_msg_id: Option<String>,
    ) -> Result<ImSendResult> {
        let thread_id = thread_id.trim();
        let body = body.trim();
        ensure!(!thread_id.is_empty(), "thread_id 不能为空");
        ensure!(!body.is_empty(), "消息正文不能为空");

        let client_id = client_msg_id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("im-{}", Uuid::new_v4()));
        let now = now_ms();
        let sender = self.local_user_id();

        // Persist locally first with deterministic client_msg_id (optimistic, honest queued state).
        let local_msg = StoredImMessage {
            message_id: format!("local-{client_id}"),
            thread_id: thread_id.to_string(),
            seq: 0,
            client_msg_id: client_id.clone(),
            sender_user_id: sender.clone(),
            body: body.to_string(),
            reply_to_id: reply_to_id.clone(),
            delivery_status: "queued_offline".to_string(),
            created_at: now,
        };
        self.store.upsert_im_message(&local_msg)?;
        self.store.enqueue_im_outbox(&StoredImOutbox {
            client_msg_id: client_id.clone(),
            thread_id: thread_id.to_string(),
            body: body.to_string(),
            reply_to_id: reply_to_id.clone(),
            attempts: 0,
            last_error: None,
            created_at: now,
        })?;

        match self
            .deliver_single_outbox_item(thread_id, &client_id, body, reply_to_id.as_deref())
            .await
        {
            Ok(delivered) => Ok(ImSendResult {
                message: delivered,
                queued_offline: false,
                notice: None,
            }),
            Err(err) => {
                let err_text = err.to_string();
                let _ = self.store.record_outbox_attempt(&client_id, &err_text);
                Ok(ImSendResult {
                    message: local_msg,
                    queued_offline: true,
                    notice: Some(format!("已暂存至离线发件箱，恢复连接后自动去重补发（{err_text}）")),
                })
            }
        }
    }

    async fn deliver_single_outbox_item(
        &self,
        thread_id: &str,
        client_msg_id: &str,
        body: &str,
        reply_to_id: Option<&str>,
    ) -> Result<StoredImMessage> {
        let token = self
            .auth_token()?
            .ok_or_else(|| anyhow!("尚未登录 OpenBitFun 账号"))?;
        let path = format!("/api/im/threads/{}/messages", urlencoding::encode(thread_id));
        let url = self.endpoint(&path)?;
        let mut payload = json!({
            "clientMsgId": client_msg_id,
            "body": body,
        });
        if let Some(reply) = reply_to_id.filter(|s| !s.trim().is_empty()) {
            payload["replyToId"] = Value::String(reply.to_string());
        }
        let resp = self
            .http
            .raw_client()
            .post(url)
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Relay HTTP {status}: {text}"));
        }
        let dto: ServerMessageDto = resp.json().await?;
        let delivered = StoredImMessage {
            message_id: dto.message_id,
            thread_id: dto.thread_id,
            seq: dto.seq,
            client_msg_id: dto.client_msg_id,
            sender_user_id: dto.sender_user_id,
            body: dto.body,
            reply_to_id: dto.reply_to_id,
            delivery_status: "delivered".to_string(),
            created_at: dto.created_at,
        };
        self.store.reconcile_delivered_im_message(&delivered)?;
        self.store.remove_im_outbox(client_msg_id)?;
        Ok(delivered)
    }

    /// Retries all queued offline messages with their original `client_msg_id` for idempotent delivery.
    pub async fn flush_outbox(&self) -> Result<ImOutboxFlushResult> {
        let items = self.store.list_im_outbox()?;
        let mut delivered = 0usize;
        for item in &items {
            match self
                .deliver_single_outbox_item(
                    &item.thread_id,
                    &item.client_msg_id,
                    &item.body,
                    item.reply_to_id.as_deref(),
                )
                .await
            {
                Ok(msg) => {
                    delivered += 1;
                    self.events.push(NativeEvent::ImMessageReceived {
                        thread_id: msg.thread_id,
                        message_id: msg.message_id,
                        seq: msg.seq,
                        client_msg_id: msg.client_msg_id,
                        sender_user_id: msg.sender_user_id,
                        body: msg.body,
                        reply_to_id: msg.reply_to_id,
                        delivery_status: "delivered".to_string(),
                        created_at: msg.created_at,
                    });
                }
                Err(err) => {
                    let _ = self
                        .store
                        .record_outbox_attempt(&item.client_msg_id, &err.to_string());
                }
            }
        }
        let remaining = self.store.list_im_outbox()?.len();
        Ok(ImOutboxFlushResult {
            delivered,
            remaining,
        })
    }

    pub async fn mark_read(&self, thread_id: &str, read_seq: i64) -> Result<()> {
        self.store.mark_im_thread_read(thread_id, read_seq)?;
        if let Some(token) = self.auth_token()? {
            let path = format!("/api/im/threads/{}/read", urlencoding::encode(thread_id));
            if let Ok(url) = self.endpoint(&path) {
                let _ = self
                    .http
                    .raw_client()
                    .post(url)
                    .bearer_auth(&token)
                    .json(&json!({ "readSeq": read_seq }))
                    .send()
                    .await;
            }
        }
        Ok(())
    }

    /// Processes a realtime Socket.IO `im-message` payload from Relay, persisting it deduplicated
    /// and emitting `NativeEvent::ImMessageReceived` to the NSH UI.
    pub fn handle_realtime_im_event(&self, payload: &Value) -> bool {
        let kind = payload.get("type").and_then(Value::as_str);
        if kind != Some("im-message") {
            return false;
        }
        let msg_val = payload.get("message").unwrap_or(payload);
        let Ok(dto) = serde_json::from_value::<ServerMessageDto>(msg_val.clone()) else {
            return false;
        };
        let stored = StoredImMessage {
            message_id: dto.message_id,
            thread_id: dto.thread_id,
            seq: dto.seq,
            client_msg_id: dto.client_msg_id,
            sender_user_id: dto.sender_user_id,
            body: dto.body,
            reply_to_id: dto.reply_to_id,
            delivery_status: "delivered".to_string(),
            created_at: dto.created_at,
        };
        let _ = self.store.reconcile_delivered_im_message(&stored);
        self.events.push(NativeEvent::ImMessageReceived {
            thread_id: stored.thread_id,
            message_id: stored.message_id,
            seq: stored.seq,
            client_msg_id: stored.client_msg_id,
            sender_user_id: stored.sender_user_id,
            body: stored.body,
            reply_to_id: stored.reply_to_id,
            delivery_status: stored.delivery_status,
            created_at: stored.created_at,
        });
        true
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secret_store::SandboxSecretStore;

    #[tokio::test]
    async fn queues_offline_message_and_deduplicates_realtime_receipt() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(LocalStore::open(dir.path().join("bifang.db")).unwrap());
        let secrets: Arc<dyn SecretStore> =
            Arc::new(SandboxSecretStore::open(dir.path().join("secrets")).unwrap());
        let events = Arc::new(EventHub::new());
        let im = ImManager::new(store.clone(), secrets, events).unwrap();

        // Sending while signed out / offline queues honestly into im_outbox.
        let res = im
            .send_direct_message(
                "thread-chen",
                "已定位，等复验后告诉你。",
                None,
                Some("cid-100".into()),
            )
            .await
            .unwrap();
        assert!(res.queued_offline);
        assert_eq!(res.message.client_msg_id, "cid-100");
        assert_eq!(store.list_im_outbox().unwrap().len(), 1);

        // Realtime server echo with the same clientMsgId reconciles in place without duplicates.
        let handled = im.handle_realtime_im_event(&json!({
            "type": "im-message",
            "message": {
                "messageId": "srv-msg-9",
                "threadId": "thread-chen",
                "seq": 9,
                "clientMsgId": "cid-100",
                "senderUserId": "user",
                "body": "已定位，等复验后告诉你。",
                "createdAt": 1700000000000i64
            }
        }));
        assert!(handled);
        let msgs = im.list_cached_messages("thread-chen").unwrap();
        assert_eq!(msgs.len(), 1);
        assert_eq!(msgs[0].message_id, "srv-msg-9");
        assert_eq!(msgs[0].seq, 9);
        assert_eq!(msgs[0].delivery_status, "delivered");
    }
}
