//! Socket.IO `user-scoped` realtime transport for OpenBitFun Relay.
//!
//! Wire-compatible with `openBitFun/OpenBitFun`:
//! `src/crates/services/services-integrations/src/remote_connect/realtime_client.rs`.

use crate::remote::account::{
    validate_relay_base_url, CLIENT_PROTOCOL_VERSION, CLIENT_VERSION,
};
use anyhow::{anyhow, bail, Result};
use serde_json::{json, Value};
use sioc::error::AckError;
use sioc::prelude::*;
use std::time::Duration;

pub const RELAY_REPLY_LOST: &str =
    "Relay connection closed before the reply arrived; delivery outcome is unknown";

#[derive(Debug, AckType, SerializePayload, DeserializePayload)]
pub struct JsonAck(pub Value);

macro_rules! json_event {
    ($name:ident, $wire:literal, $ack:ty) => {
        #[derive(Debug, SerializePayload, DeserializePayload)]
        pub struct $name(pub Value);
        impl EventType for $name {
            const NAME: &'static str = $wire;
            type Ack = $ack;
            type Binary = NoBinary;
        }
    };
}

json_event!(RpcCall, "rpc-call", HasAck<JsonAck>);
json_event!(AuthOk, "auth-ok", NoAck);
json_event!(Update, "update", NoAck);
json_event!(Ephemeral, "ephemeral", NoAck);

#[derive(Debug, EventRouter)]
pub enum Incoming {
    AuthOk(Event<AuthOk>),
    Update(Event<Update>),
    Ephemeral(Event<Ephemeral>),
}

fn ack_error(error: AckError) -> anyhow::Error {
    match error {
        AckError::Recv(_) => anyhow!(RELAY_REPLY_LOST),
        other => anyhow::Error::from(other),
    }
}

pub struct RelaySocket {
    sender: SocketSender,
    receiver: SocketReceiver,
    client: Client,
}

#[derive(Clone)]
pub struct RelayRpcSender {
    sender: SocketSender,
}

impl RelaySocket {
    pub async fn connect(
        relay_url: &str,
        token: &str,
        http_client: reqwest::Client,
    ) -> Result<Self> {
        crate::runtime::ensure_rustls_provider();
        let mut base = validate_relay_base_url(relay_url)?;
        base.set_path(&format!("{}/", base.path().trim_end_matches('/')));

        let client = ClientBuilder::new(base)
            .path("v1/updates/")
            .transport(TransportStrategy::WebSocket)
            .channels(64usize)
            .http_client(http_client)
            .open()?;

        let auth = json!({
            "token": token,
            "clientType": "user-scoped",
            "clientVersion": CLIENT_VERSION,
            "clientProtocol": CLIENT_PROTOCOL_VERSION,
        })
        .to_string();

        let (sender, mut receiver) = client.connect_with("/", auth).await?;
        let identity = tokio::time::timeout(Duration::from_secs(15), async {
            loop {
                match receiver
                    .recv()
                    .await
                    .ok_or_else(|| anyhow!("Relay connection closed"))?
                {
                    Signal::Event(event) => {
                        if let Ok(Incoming::AuthOk(ev)) = Incoming::try_from(event) {
                            return Ok::<_, anyhow::Error>(ev.payload.0);
                        }
                    }
                    Signal::Connect(_) => {}
                    Signal::ConnectError(_) => bail!("Relay authentication rejected"),
                    Signal::Disconnect => bail!("Relay disconnected before auth-ok"),
                }
            }
        })
        .await
        .map_err(|_| anyhow!("Relay authentication timed out"))??;

        let _user_id = identity["userId"]
            .as_str()
            .ok_or_else(|| anyhow!("missing userId in auth-ok"))?;
        let _device_id = identity["deviceId"]
            .as_str()
            .ok_or_else(|| anyhow!("missing deviceId in auth-ok"))?;

        Ok(Self {
            sender,
            receiver,
            client,
        })
    }

    pub fn rpc_sender(&self) -> RelayRpcSender {
        RelayRpcSender {
            sender: self.sender.clone(),
        }
    }

    pub async fn recv(&mut self) -> Result<Incoming> {
        loop {
            let signal = self
                .receiver
                .recv()
                .await
                .ok_or_else(|| anyhow!("Relay connection closed"))?;
            match signal {
                Signal::Event(event) => {
                    if let Ok(incoming) = Incoming::try_from(event) {
                        return Ok(incoming);
                    }
                }
                Signal::Connect(_) => {}
                Signal::ConnectError(_) => bail!("Relay authentication rejected"),
                Signal::Disconnect => bail!("Relay disconnected"),
            }
        }
    }

    pub async fn close(self) {
        let _ = tokio::time::timeout(Duration::from_secs(3), self.sender.disconnect()).await;
        drop(self.sender);
        drop(self.receiver);
        let _ = tokio::time::timeout(Duration::from_secs(3), self.client.join()).await;
    }
}

impl RelayRpcSender {
    pub async fn call_encrypted(
        &self,
        target_device_id: &str,
        encrypted_data: &str,
        nonce: &str,
        timeout: Duration,
    ) -> Result<(String, String)> {
        let target = timeout.max(Duration::from_secs(1));
        let ack_deadline = target + Duration::from_secs(3);
        let overall_deadline = target + Duration::from_secs(5);
        let timeout_ms = u64::try_from(target.as_millis()).unwrap_or(u64::MAX);

        let payload = json!({
            "method": format!("{target_device_id}:invoke"),
            "params": {
                "encrypted_data": encrypted_data,
                "nonce": nonce,
            },
            "timeoutMs": timeout_ms,
        });

        let ack = tokio::time::timeout(overall_deadline, async {
            self.sender
                .emit(RpcCall(payload))
                .await?
                .timeout(ack_deadline)
                .await
                .map_err(ack_error)
        })
        .await
        .map_err(|_| anyhow!("Relay RPC timed out"))??;

        let body = ack.payload.0;
        if let Some(err) = body.get("error").and_then(|v| v.as_str()) {
            if body.get("ok") == Some(&Value::Bool(false)) {
                bail!("Relay RPC failed: {err}");
            }
        }
        let result = body.get("result").unwrap_or(&body);
        if let Some(relay_err) = result.get("$relayError").and_then(|v| v.as_str()) {
            bail!("{relay_err}");
        }
        let resp_data = result
            .get("encrypted_data")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("missing encrypted_data in RPC reply"))?;
        let resp_nonce = result
            .get("nonce")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("missing nonce in RPC reply"))?;
        Ok((resp_data.to_string(), resp_nonce.to_string()))
    }
}
