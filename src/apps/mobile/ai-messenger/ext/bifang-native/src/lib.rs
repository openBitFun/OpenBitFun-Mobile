//! NSH native Rust module (`bifang-native`) embedding `OpenBitFun-SDK` (`obf-agent-runtime`)
//! for OpenBitFun Mobile (Bifang).

use nsh_core::prelude::*;

#[cfg(target_os = "ios")]
#[path = "ios/reminders.rs"]
mod reminders;

#[cfg(target_os = "ios")]
#[path = "ios/calendar.rs"]
mod calendar;

#[cfg(target_os = "ios")]
#[path = "ios/speech.rs"]
mod speech;

#[cfg(not(target_arch = "wasm32"))]
mod community;
#[cfg(not(target_arch = "wasm32"))]
mod config;
#[cfg(not(target_arch = "wasm32"))]
mod events;
#[cfg(not(target_arch = "wasm32"))]
mod miniapp_image_search;
#[cfg(not(target_arch = "wasm32"))]
mod miniapp_prompt;
#[cfg(not(target_arch = "wasm32"))]
mod miniapp_subagent;
#[cfg(not(target_arch = "wasm32"))]
mod openai_direct;
#[cfg(not(target_arch = "wasm32"))]
mod remote;
#[cfg(not(target_arch = "wasm32"))]
mod runtime;
#[cfg(not(target_arch = "wasm32"))]
mod secret_store;
#[cfg(not(target_arch = "wasm32"))]
mod storage;
#[cfg(not(target_arch = "wasm32"))]
mod tools;
#[cfg(not(target_arch = "wasm32"))]
mod ui_stream;
#[cfg(not(target_arch = "wasm32"))]
mod web;
#[cfg(not(target_arch = "wasm32"))]
mod world_gpu;

/// What `bifang-native` exports to TSX (`import { Agent, Auth, Calendar, Devices, Im, Memory, ModelSettings, Reminders } from "bifang-native"`).
#[native_module("bifang-native")]
fn native(registry: &mut Registry) {
    #[cfg(target_os = "ios")]
    community::push::apple::install();
    registry
        .module::<ModelSettings>()
        .module::<Agent>()
        .module::<Memory>()
        .module::<MiniApp>()
        .module::<Reminders>()
        .module::<Calendar>()
        .module::<Speech>()
        .module::<Auth>()
        .module::<Community>()
        .module::<Devices>()
        .module::<Im>();
    #[cfg(not(target_arch = "wasm32"))]
    {
        use nsh_gpu::GpuRegistry;
        registry.gpu_renderer("bifang.island", world_gpu::IslandWorld::default);
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod bridge {
    use crate::runtime::BifangRuntime;
    use std::path::PathBuf;
    use std::sync::{Arc, OnceLock};

    static TOKIO_RT: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    static RUNTIME: OnceLock<Result<Arc<BifangRuntime>, String>> = OnceLock::new();

    pub(crate) fn tokio_rt() -> &'static tokio::runtime::Runtime {
        TOKIO_RT.get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .thread_name("bifang-agent-rt")
                .build()
                .expect("failed to start bifang tokio runtime")
        })
    }

    fn resolve_app_data_dir() -> PathBuf {
        if let Some(dir) = nsh_core::element::data_dir() {
            return dir.join("bifang-core");
        }
        std::env::temp_dir().join("openbitfun-bifang-core")
    }

    pub fn runtime() -> Result<Arc<BifangRuntime>, String> {
        RUNTIME
            .get_or_init(|| {
                let dir = resolve_app_data_dir();
                BifangRuntime::open(dir)
                    .map(Arc::new)
                    .map_err(|e| format!("init bifang runtime failed: {e}"))
            })
            .clone()
    }

    pub fn community() -> Result<Arc<crate::community::CommunityClient>, String> {
        static COMMUNITY: OnceLock<Result<Arc<crate::community::CommunityClient>, String>> =
            OnceLock::new();
        COMMUNITY
            .get_or_init(|| {
                let rt = runtime()?;
                Ok(Arc::new(crate::community::CommunityClient::new(
                    rt.secrets().clone(),
                )))
            })
            .clone()
    }

    /// Runs an async future on the dedicated Tokio runtime and awaits its result from NSH's executor.
    pub async fn run_on_tokio<F, T>(fut: F) -> Result<T, String>
    where
        F: std::future::Future<Output = Result<T, String>> + Send + 'static,
        T: Send + 'static,
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        tokio_rt().spawn(async move {
            let result = fut.await;
            let _ = tx.send(result);
        });
        rx.await.map_err(|_| "runtime task aborted".to_string())?
    }
}

/// Model & provider configuration (BYO + OpenBitFun Managed proxy). Secrets never leave Rust in plaintext.
#[module]
pub struct ModelSettings;

#[module]
impl ModelSettings {
    /// Returns the public, masked model configuration as JSON.
    pub async fn get_config() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Err("web_unsupported: on-device native agent runtime requires iOS/Android/desktop".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let cfg = rt.get_model_config().map_err(|e| e.to_string())?;
                serde_json::to_string(&cfg).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Saves model configuration JSON (`SaveModelSettingsInput`) and stores secrets safely. Returns updated public config JSON.
    pub async fn save_config(config_json: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = config_json;
            return Err("web_unsupported: native model settings require mobile/desktop runtime".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let input: config::SaveModelSettingsInput =
                    serde_json::from_str(&config_json).map_err(|e| format!("配置格式错误：{e}"))?;
                let cfg = rt.save_model_config(input).map_err(|e| e.to_string())?;
                serde_json::to_string(&cfg).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Removes the stored BYO API key and returns updated public config JSON.
    pub async fn clear_api_key() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let cfg = rt.clear_api_key().map_err(|e| e.to_string())?;
                serde_json::to_string(&cfg).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Tests connectivity against the active BYO or Managed model provider. Returns `{ ok, message, latencyMs }`.
    pub async fn test_connection() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let result = rt.test_connection().await.map_err(|e| e.to_string())?;
                serde_json::to_string(&result).map_err(|e| e.to_string())
            })
            .await
        }
    }
}

/// On-device Bifang Agent Runtime powered by `OpenBitFun-SDK` (`obf-agent-runtime`).
#[module]
pub struct Agent;

#[module]
impl Agent {
    /// Returns runtime readiness and active turn status as JSON.
    pub async fn status() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"ready":false,"mode":"byo","activeLabel":"Web 演示模式","activeTurns":0,"latestSeq":0,"pendingApprovals":0}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let status = rt.status().await.map_err(|e| e.to_string())?;
                serde_json::to_string(&status).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Sends a user message to Bifang in `conversation_id` and starts a streaming turn. Returns `{ turnId, messageId }`.
    pub async fn send_message(conversation_id: String, text: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (conversation_id, text);
            return Err("web_unsupported: on-device agent runtime requires native mobile/desktop build".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let result = rt
                    .send_message(conversation_id, text)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&result).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Sends a user message with optional base64 images JSON (`ImageAttachmentInput[]`) to Bifang.
    pub async fn send_message_with_images(
        conversation_id: String,
        text: String,
        images_json: String,
        discussion_only: Option<bool>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (conversation_id, text, images_json, discussion_only);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let images: Vec<runtime::ImageAttachmentInput> =
                serde_json::from_str(&images_json).map_err(|e| format!("图片参数无效：{e}"))?;
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let result = rt
                    .start_message_with_images(
                        conversation_id,
                        text,
                        discussion_only.unwrap_or(false),
                        images,
                    )
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&result).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Start a single text-only reply in the original conversation.
    pub async fn discuss_message(conversation_id: String, text: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (conversation_id, text);
            Err("web_unsupported".to_string())
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let result = rt.start_message(conversation_id, text, true).await.map_err(|e| e.to_string())?;
                serde_json::to_string(&result).map_err(|e| e.to_string())
            }).await
        }
    }

    /// Requests cancellation of an active streaming turn.
    pub async fn cancel_turn(turn_id: String) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = turn_id;
            return Ok(false);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move { rt.cancel_turn(&turn_id).await.map_err(|e| e.to_string()) })
                .await
        }
    }

    /// Submits an explicit user approval decision (`"approve"` or `"deny"`) for a pending permission request.
    pub async fn decide_approval(approval_id: String, decision: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (approval_id, decision);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.decide_approval(&approval_id, &decision)
                    .await
                    .map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Long-polls sequenced runtime events after `after_seq`. Returns JSON array of `{ seq, event }`.
    pub async fn next_events(
        after_seq: Option<f64>,
        timeout_ms: Option<f64>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (after_seq, timeout_ms);
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            let after = after_seq.unwrap_or(0.0).max(0.0) as u64;
            let timeout = timeout_ms.unwrap_or(15_000.0).max(50.0) as u64;
            bridge::run_on_tokio(async move {
                let batch = rt.next_events(after, timeout).await;
                serde_json::to_string(&batch).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Inspects saved `obf-agent-runtime` sessions for interrupted tool rounds on cold start.
    pub async fn reconcile_recovery() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let items = rt.reconcile_recovery().await.map_err(|e| e.to_string())?;
                serde_json::to_string(&items).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Safely recovers or reconciles an interrupted tool turn without blindly repeating side effects.
    pub async fn recover_turn(
        conversation_id: String,
        turn_id: String,
        session_id: String,
        call_id: Option<String>,
        resolution: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (conversation_id, turn_id, session_id, call_id, resolution);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let res = rt
                    .recover_turn(conversation_id, turn_id, session_id, call_id, resolution)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&res).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Mobile lifecycle hook: cleanly cancels active foreground turns when the OS backgrounds the app.
    pub async fn on_background() -> Result<u32, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(0);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move { Ok(rt.on_background().await as u32) }).await
        }
    }
}

/// Durable local memory store for Bifang (transparent, user-confirmed, forgettable).
#[module]
pub struct Memory;

#[module]
impl Memory {
    /// Lists all saved memories as JSON array.
    pub async fn list() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let items = rt.list_memories().map_err(|e| e.to_string())?;
                serde_json::to_string(&items).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Persists a user-confirmed memory item and returns it as JSON.
    pub async fn save(
        scope: String,
        text: String,
        source: String,
        id: Option<String>,
        conversation_id: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (scope, text, source, id, conversation_id);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt
                    .save_memory(id, scope, text, source, conversation_id)
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Deletes a saved memory item by ID.
    pub async fn forget(memory_id: String) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = memory_id;
            return Ok(false);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move { rt.forget_memory(&memory_id).map_err(|e| e.to_string()) })
                .await
        }
    }
}

/// OpenBitFun Relay account authentication (unified GitHub + Email-code sign-in).
#[module]
pub struct Auth;

#[module]
impl Auth {
    /// Restores the saved OpenBitFun Relay session (if any) and starts realtime presence sync. Returns `PublicAuthState` JSON.
    pub async fn restore() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"signedIn":false,"relayUrl":"https://remote.openbitfun.com/relay?v=1.0.10","connectionState":"disconnected"}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let state = rt
                    .remote()
                    .restore_and_connect()
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&state).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Starts unified OpenBitFun sign-in (supporting both GitHub and Email verification code via `methods=all`). Returns `AuthStartResponse` JSON.
    pub async fn start_login(relay_url: Option<String>) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = relay_url;
            return Err("web_unsupported: OpenBitFun Relay sign-in requires native mobile/desktop build".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let started = rt
                    .remote()
                    .start_login(relay_url)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&started).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Polls an active login transaction and exchanges a completed login for a device-scoped E2EE Relay token. Returns `AuthPollResponse` JSON.
    pub async fn poll_login(
        transaction_id: String,
        transaction_secret: String,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (transaction_id, transaction_secret);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let polled = rt
                    .remote()
                    .poll_login(&transaction_id, &transaction_secret)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&polled).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Updates the Relay server URL (defaults to official `remote.openbitfun.com/relay?v=1.0.10` when empty). Returns `PublicAuthState` JSON.
    pub async fn set_relay_url(relay_url: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = relay_url;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let state = rt
                    .remote()
                    .set_relay_url(relay_url)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&state).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Signs out from OpenBitFun Relay, revokes the token, closes Socket.IO, and clears cached peer keys.
    pub async fn sign_out() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let state = rt.remote().sign_out().await.map_err(|e| e.to_string())?;
                serde_json::to_string(&state).map_err(|e| e.to_string())
            })
            .await
        }
    }
}

/// Account-connected OpenBitFun host awareness (`host_stream_v1`, read-only in Phase 2).
#[module]
pub struct Devices;

#[module]
impl Devices {
    /// Returns cached account host devices as JSON array (`PublicConnectedDevice[]`).
    pub async fn list_devices() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let devices = rt.remote().list_cached_devices().await;
                serde_json::to_string(&devices).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Reads requested remote session titles on demand as JSON array (`ProjectedRemoteSession[]`).
    pub async fn list_sessions(device_id: Option<String>) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = device_id;
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let sessions = rt.remote().list_sessions(device_id.as_deref()).await.map_err(|e| e.to_string())?;
                serde_json::to_string(&sessions).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Fetches account devices and their presence. Returns `{ devices, sessions }`.
    pub async fn refresh() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"devices":[],"sessions":[]}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let devices = rt
                    .remote()
                    .refresh_devices()
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&serde_json::json!({
                    "devices": devices,
                    "sessions": [],
                }))
                .map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Enables or pauses Bifang awareness for a specific signed-in computer.
    pub async fn set_awareness_enabled(
        device_id: String,
        enabled: bool,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (device_id, enabled);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.remote()
                    .set_device_awareness(&device_id, enabled)
                    .await
                    .map_err(|e| e.to_string())?;
                Ok(enabled.to_string())
            })
            .await
        }
    }
}

/// Native in-app person-to-person IM client backed by OpenBitFun Relay IM extension + local SQLite outbox.
/// Bifang Agent never invokes this module directly; only explicit user actions send messages.
#[module]
pub struct Im;

#[module]
impl Im {
    /// Lists cached direct IM threads as JSON array (`StoredImThread[]`).
    pub async fn list_threads() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let threads = rt.im().list_cached_threads().map_err(|e| e.to_string())?;
                serde_json::to_string(&threads).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Syncs direct IM threads from Relay `/api/im/threads` and returns updated JSON array.
    pub async fn sync_threads() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let threads = rt.im().sync_threads().await.map_err(|e| e.to_string())?;
                serde_json::to_string(&threads).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Opens or creates a 1:1 direct thread with another OpenBitFun account handle (`peer_handle`).
    pub async fn open_thread(peer_handle: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = peer_handle;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let thread = rt
                    .im()
                    .open_direct_thread(&peer_handle)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&thread).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Lists cached messages for a direct IM thread as JSON array (`StoredImMessage[]`).
    pub async fn list_messages(thread_id: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = thread_id;
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let msgs = rt
                    .im()
                    .list_cached_messages(&thread_id)
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&msgs).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Pulls newer messages after `after_seq` for `thread_id` from Relay and merges deduplicated into SQLite.
    pub async fn pull_messages(
        thread_id: String,
        after_seq: Option<f64>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (thread_id, after_seq);
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            let after = after_seq.map(|n| n.max(0.0) as i64);
            bridge::run_on_tokio(async move {
                let msgs = rt
                    .im()
                    .pull_messages(&thread_id, after)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&msgs).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Sends a user-confirmed direct IM message with idempotent `client_msg_id` and offline outbox fallback.
    pub async fn send_message(
        thread_id: String,
        body: String,
        reply_to_id: Option<String>,
        client_msg_id: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (thread_id, body, reply_to_id, client_msg_id);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let result = rt
                    .im()
                    .send_direct_message(&thread_id, &body, reply_to_id, client_msg_id)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&result).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Retries any queued offline direct messages idempotently using their original `client_msg_id`.
    pub async fn flush_outbox() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"delivered":0,"remaining":0}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let res = rt.im().flush_outbox().await.map_err(|e| e.to_string())?;
                serde_json::to_string(&res).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Advances the server & local read cursor for `thread_id`.
    pub async fn mark_read(thread_id: String, read_seq: f64) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (thread_id, read_seq);
            return Ok(());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            let seq = read_seq.max(0.0) as i64;
            bridge::run_on_tokio(async move {
                rt.im()
                    .mark_read(&thread_id, seq)
                    .await
                    .map_err(|e| e.to_string())
            })
            .await
        }
    }
}

/// One-time notifications scheduled on this phone.
#[module]
pub struct Reminders;

#[module]
impl Reminders {
    /// Returns the current notification authorization without requesting it.
    pub async fn permission() -> Result<String, String> {
        #[cfg(target_os = "ios")]
        { reminders::permission().await.map_err(|err| err.to_string()) }
        #[cfg(not(target_os = "ios"))]
        Ok("unsupported".into())
    }

    /// Reads pending Bifang reminders from the system notification center.
    pub async fn pending() -> Result<String, String> {
        #[cfg(target_os = "ios")]
        {
            let items = reminders::pending().await.map_err(|err| err.to_string())?;
            return serde_json::to_string(&items).map_err(|err| err.to_string());
        }
        #[cfg(not(target_os = "ios"))]
        Err("当前设备暂不支持本机提醒".into())
    }

    /// Removes one pending Bifang reminder by its system request identifier.
    pub fn cancel(id: String) -> Result<(), String> {
        #[cfg(target_os = "ios")]
        { reminders::cancel(&id).map_err(|err| err.to_string()) }
        #[cfg(not(target_os = "ios"))]
        { let _ = id; Err("当前设备暂不支持本机提醒".into()) }
    }
}

/// Native iOS EventKit calendar bridge (read-only passive checks never prompt).
#[module]
pub struct Calendar;

#[module]
impl Calendar {
    /// Returns the current iOS calendar authorization status without prompting.
    pub fn permission() -> String {
        #[cfg(target_os = "ios")]
        { calendar::permission() }
        #[cfg(not(target_os = "ios"))]
        "unsupported".into()
    }

    /// Reads upcoming calendar events ONLY if full access is already granted. Never prompts.
    pub fn upcoming(start_ms: f64, end_ms: f64) -> Result<String, String> {
        #[cfg(target_os = "ios")]
        {
            let items = calendar::upcoming_if_authorized(start_ms as i64, end_ms as i64)
                .map_err(|err| err.to_string())?;
            return serde_json::to_string(&items).map_err(|err| err.to_string());
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = (start_ms, end_ms);
            Ok("[]".into())
        }
    }

    /// Creates one event in the native iOS Calendar (caller must obtain user confirmation first).
    pub async fn create_event(
        title: String,
        start_ms: f64,
        end_ms: f64,
        location: Option<String>,
        notes: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_os = "ios")]
        {
            let created = calendar::create_event(
                &title,
                start_ms as i64,
                end_ms as i64,
                location.as_deref(),
                notes.as_deref(),
            )
            .await
            .map_err(|err| err.to_string())?;
            serde_json::to_string(&created).map_err(|err| err.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = (title, start_ms, end_ms, location, notes);
            Err("unsupported_platform".to_string())
        }
    }

    /// Updates an existing native iOS Calendar event by identifier (caller must confirm first).
    pub async fn update_event(
        event_id: String,
        title: Option<String>,
        start_ms: Option<f64>,
        end_ms: Option<f64>,
        location: Option<String>,
        notes: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_os = "ios")]
        {
            let updated = calendar::update_event(
                &event_id,
                title.as_deref(),
                start_ms.map(|v| v as i64),
                end_ms.map(|v| v as i64),
                location.as_deref(),
                notes.as_deref(),
            )
            .await
            .map_err(|err| err.to_string())?;
            serde_json::to_string(&updated).map_err(|err| err.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = (event_id, title, start_ms, end_ms, location, notes);
            Err("unsupported_platform".to_string())
        }
    }

    /// Deletes an existing native iOS Calendar event by identifier (caller must confirm first).
    pub async fn delete_event(event_id: String) -> Result<bool, String> {
        #[cfg(target_os = "ios")]
        {
            calendar::delete_event(&event_id)
                .await
                .map_err(|err| err.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = event_id;
            Err("unsupported_platform".to_string())
        }
    }
}

/// Native iOS Speech Recognition bridge (`SFSpeechRecognizer` + `AVAudioEngine`).
#[module]
pub struct Speech;

#[module]
impl Speech {
    /// Read-only check of iOS Speech authorization without prompting.
    pub fn permission() -> String {
        #[cfg(target_os = "ios")]
        { speech::permission() }
        #[cfg(not(target_os = "ios"))]
        "unsupported".into()
    }

    /// Starts live voice dictation into the EventHub (`speech_state` events).
    pub async fn start(session_id: f64, locale: Option<String>) -> Result<(), String> {
        #[cfg(target_os = "ios")]
        {
            let rt = bridge::runtime()?;
            let events = rt.events();
            let session_id = session_id as u64;
            speech::request(session_id);
            return bridge::run_on_tokio(async move {
                speech::start(locale, session_id, events).await.map_err(|e| e.to_string())
            })
            .await;
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = (locale, session_id);
            Err("当前设备暂不支持原生语音识别".into())
        }
    }

    /// Loudest microphone buffer since the last read, normalized to 0..1.
    pub fn level() -> f64 {
        #[cfg(target_os = "ios")]
        { speech::level() }
        #[cfg(not(target_os = "ios"))]
        { 0.0 }
    }

    /// Stops active voice dictation and returns the final recognized text.
    pub fn stop() -> Result<String, String> {
        #[cfg(target_os = "ios")]
        {
            let rt = bridge::runtime()?;
            return Ok(speech::stop(rt.events()));
        }
        #[cfg(not(target_os = "ios"))]
        Ok(String::new())
    }
}

/// Durable MiniApp metadata and sandboxed built-in KV storage.
#[module]
pub struct MiniApp;

#[module]
impl MiniApp {
    /// Lists persisted MiniApp metadata rows as JSON array (`StoredMiniApp[]`).
    pub async fn list() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok("[]".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let items = rt.list_miniapps().map_err(|e| e.to_string())?;
                serde_json::to_string(&items).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Returns a single MiniApp metadata row by ID as JSON (`StoredMiniApp | null`).
    pub async fn get(id: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = id;
            return Ok("null".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt.get_miniapp(&id).map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Sets whether a MiniApp is saved in the user's collection (`StoredMiniApp | null` JSON).
    pub async fn set_saved(id: String, saved: bool) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (id, saved);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt.set_miniapp_saved(&id, saved).map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Pins or unpins a MiniApp on the Now tab (`StoredMiniApp | null` JSON).
    pub async fn set_pinned(id: String, pinned: bool) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (id, pinned);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt.set_miniapp_pinned(&id, pinned).map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Toggles privacy cover hiding for a MiniApp (`StoredMiniApp | null` JSON).
    pub async fn set_hide_cover_preview(id: String, hide: bool) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (id, hide);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt
                    .set_miniapp_hide_cover_preview(&id, hide)
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Records the latest open timestamp for a MiniApp.
    pub async fn mark_opened(id: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = id;
            return Ok(());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.mark_miniapp_opened(&id).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Resets user data / KV storage for a single MiniApp without deleting the app itself.
    pub async fn reset_data(id: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = id;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.reset_miniapp_data(&id).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Detaches saved MiniApps and drops unsaved ones when a topic conversation is deleted.
    pub async fn detach_conversation(conversation_id: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = conversation_id;
            return Ok(());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.detach_conversation_miniapps(&conversation_id)
                    .map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Reads an allowlisted built-in MiniApp KV entry as JSON (`"null"` if absent).
    pub async fn builtin_kv_get(app_id: String, key: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (app_id, key);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let raw = rt
                    .get_builtin_miniapp_kv(&app_id, &key)
                    .map_err(|e| e.to_string())?;
                Ok(raw.unwrap_or_else(|| "null".to_string()))
            })
            .await
        }
    }

    /// Writes an allowlisted built-in MiniApp KV entry as validated JSON.
    pub async fn builtin_kv_set(app_id: String, key: String, value_json: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (app_id, key, value_json);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.set_builtin_miniapp_kv(&app_id, &key, &value_json)
                    .map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Saves `$state` JSON for a generated MiniApp without losing revision ordering.
    pub async fn save_state(
        id: String,
        source_revision: f64,
        base_state_revision: f64,
        state_json: String,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (id, source_revision, base_state_revision, state_json);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            let src_rev = source_revision.max(0.0) as i64;
            let state_rev = base_state_revision.max(0.0) as i64;
            bridge::run_on_tokio(async move {
                let item = rt
                    .save_miniapp_state(&id, src_rev, state_rev, &state_json)
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Reverts a MiniApp to its previous source revision while preserving live user data.
    pub async fn revert_revision(id: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = id;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt.revert_miniapp_revision(&id).map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Permanently deletes a generated MiniApp and its stored user state.
    pub async fn delete_app(id: String) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = id;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move { rt.delete_miniapp(&id).map_err(|e| e.to_string()) })
                .await
        }
    }

    /// Submits dry-run probe verification checks to promote or auto-repair a staged candidate.
    pub async fn submit_verification(
        id: String,
        candidate_revision: f64,
        checks_json: String,
        merged_source: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (id, candidate_revision, checks_json, merged_source);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            let rev = candidate_revision.max(0.0) as i64;
            bridge::run_on_tokio(async move {
                let item = rt
                    .submit_miniapp_verification(&id, rev, &checks_json, merged_source)
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Starts an incremental Edit Mode turn for an existing MiniApp using schema-only state summary.
    pub async fn request_edit(
        app_id: String,
        instruction: String,
        conversation_id: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (app_id, instruction, conversation_id);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let res = rt
                    .request_miniapp_edit(&app_id, &instruction, conversation_id.as_deref())
                    .await
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&res).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Toggles user-authorized local Now-tab digest sharing for a MiniApp (`StoredMiniApp | null` JSON).
    pub async fn set_share_now_digest(id: String, enabled: bool) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (id, enabled);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let item = rt
                    .set_miniapp_share_now_digest(&id, enabled)
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&item).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Lists idempotent calendar creation receipts recorded for an app (`string[]` JSON).
    pub async fn calendar_receipts(app_id: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = app_id;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let items = rt
                    .list_miniapp_calendar_receipts(&app_id)
                    .map_err(|e| e.to_string())?;
                serde_json::to_string(&items).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Persists an idempotent calendar creation receipt for a MiniApp.
    pub async fn save_calendar_receipt(app_id: String, params_json: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (app_id, params_json);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                rt.save_miniapp_calendar_receipt(&app_id, &params_json)
                    .map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Runs SSRF-safe image search proxy for live sandboxed MiniApps (`string[]` data URIs JSON).
    pub async fn search_images(query: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = query;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let rt = bridge::runtime()?;
            bridge::run_on_tokio(async move {
                let items = rt.search_miniapp_images(&query).await;
                serde_json::to_string(&items).map_err(|e| e.to_string())
            })
            .await
        }
    }

    /// Returns the honest host capability manifest JSON for the active platform.
    pub fn capabilities() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"platform":"web","webview":true,"sqlite":false,"haptics":false,"calendarRead":false,"calendarCreate":false,"calendarMutate":false,"imageSearch":false,"orientationLock":false,"nowDigest":true,"desktopShortcut":"none","gestureCamera":false,"nearbyCollaboration":false,"desktopWidget":false}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            Ok(crate::runtime::host_capabilities_json().to_string())
        }
    }
}

/// OpenBitFun-Community client (`https://community.openbitfun.com` or local dev).
/// Session cookies stay inside `SecretStore` and are never returned to JS.
#[module]
pub struct Community;

#[module]
impl Community {
    /// Returns cached connection status JSON without hitting the network.
    pub async fn status() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"connected":false,"baseUrl":"https://community.openbitfun.com","currentUserId":null,"currentUserName":null,"developer":false,"pendingAuth":false}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move {
                client.resume_revocations();
                client.status_json()
            }).await
        }
    }

    /// Starts GitHub OAuth flow (or discovers local dev personas).
    pub async fn start_login(base_url: Option<String>) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = base_url;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.start_login(base_url).await }).await
        }
    }

    /// Polls active GitHub OAuth login flow.
    pub async fn poll_login() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.poll_login().await }).await
        }
    }

    /// Signs in with a local dev test persona on `http://127.0.0.1` / `localhost`.
    pub async fn local_login(base_url: String, persona_id: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (base_url, persona_id);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.local_login(base_url, persona_id).await }).await
        }
    }

    /// Cancels an in-flight login flow.
    pub async fn cancel_login() -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(false);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move {
                client.cancel_login();
                Ok(true)
            })
            .await
        }
    }

    /// Reconnect only when the user explicitly chooses to move IM to this device.
    pub async fn reconnect_im() -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            Err("web_unsupported".to_string())
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.reconnect_im().await }).await
        }
    }

    /// Include full issue detail only on surfaces that display it.
    pub async fn fetch_snapshot(include_issues: Option<bool>) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.fetch_snapshot(include_issues.unwrap_or(false)).await }).await
        }
    }

    /// Signs out and clears the saved Community session cookie.
    pub async fn logout() -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(false);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move {
                client.logout().await?;
                client.resume_revocations();
                Ok(true)
            })
            .await
        }
    }

    /// Forget locally saved chat history without signing the user out.
    pub async fn clear_inbox() -> Result<bool, String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            return bridge::run_on_tokio(async move {
                client.clear_inbox()?;
                Ok(true)
            }).await;
        }
        #[cfg(target_arch = "wasm32")]
        Ok(false)
    }

    /// Device tokens stay in the native host. TS receives only state and opaque event references.
    pub async fn remote_push(operation: String, payload: String) -> Result<String, String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            let dir = nsh_core::element::data_dir().map(|path| path.join("push"));
            bridge::run_on_tokio(async move { client.remote_push(&operation, &payload, dir).await }).await
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (operation, payload);
            Ok("{}".to_string())
        }
    }

    /// Returns OpenIM conversation index JSON (`{ items: [{ space, newest, read, time }] }`).
    pub async fn fetch_im_index() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            return Ok(r#"{"items":[]}"#.to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.fetch_im_index().await }).await
        }
    }

    /// Fetches OpenIM message history JSON for `lobby`, `dm:<userId>`, or an issue space.
    pub async fn fetch_messages(
        space: String,
        before: Option<f64>,
        after: Option<f64>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (space, before, after);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            let before_cursor = before.filter(|v| *v > 0.0).map(|v| v as u64);
            let after_cursor = after.filter(|v| *v > 0.0).map(|v| v as u64);
            bridge::run_on_tokio(async move {
                client
                    .fetch_messages(space, before_cursor, after_cursor)
                    .await
            })
            .await
        }
    }

    /// Marks an OpenIM conversation as read up to `seq`.
    pub async fn mark_read(space: String, seq: f64) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (space, seq);
            return Ok(false);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            let s = seq.max(0.0) as u64;
            bridge::run_on_tokio(async move { client.mark_read(space, s).await }).await
        }
    }

    /// Sends one text message to `lobby` or `dm:<userId>` via OpenIM `text-v1` WebSocket.
    pub async fn send_message(
        space: String,
        text: String,
        ex: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (space, text, ex);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.send_message(space, text, ex).await }).await
        }
    }

    /// Fetches a cached GitHub avatar data URI for a 32-hex `avatarVersion`.
    pub async fn fetch_avatar(version: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = version;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.fetch_avatar(version).await }).await
        }
    }

    /// Fetches an inline raster preview data URI for an authenticated `/api/chat-files/{id}` attachment.
    pub async fn fetch_chat_file_preview(file_id: String, name: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (file_id, name);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move {
                client.fetch_chat_file_preview(file_id, name).await
            })
            .await
        }
    }

    /// Uploads a raw chat attachment (max 4 MiB) to `/api/chat-files`.
    pub async fn upload_chat_file(
        space: String,
        name: String,
        data_base64: String,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (space, name, data_base64);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move {
                client.upload_chat_file(space, name, data_base64).await
            })
            .await
        }
    }

    /// Invites mentioned member assistants in the lobby after the OpenIM message sequence settles.
    pub async fn invite_lobby_assistant(message_id: String) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = message_id;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.invite_lobby_assistant(message_id).await })
                .await
        }
    }

    /// Revokes one of the user's own OpenIM messages.
    pub async fn revoke_message(space: String, message_id: String) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (space, message_id);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.revoke_message(space, message_id).await }).await
        }
    }

    /// Toggles the user's vote on an open Community issue (`POST /api/action` `op: "vote"`).
    pub async fn toggle_issue_vote(issue_id: String) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = issue_id;
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move { client.toggle_issue_vote(issue_id).await }).await
        }
    }

    /// Creates a new Community issue (or converts an OpenIM lobby message into one).
    pub async fn create_issue(
        title: String,
        text: String,
        category: Option<String>,
        milestone: Option<String>,
        source_message_id: Option<String>,
    ) -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (title, text, category, milestone, source_message_id);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            let cat = category.unwrap_or_else(|| "feature".to_string());
            bridge::run_on_tokio(async move {
                client
                    .create_issue(title, text, cat, milestone, source_message_id)
                    .await
            })
            .await
        }
    }

    /// Approves (`confirm`) or sends back (`reject`) a pending issue proposal (admin only).
    pub async fn decide_proposal(
        issue_id: String,
        proposal_id: String,
        approve: bool,
    ) -> Result<bool, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (issue_id, proposal_id, approve);
            return Err("web_unsupported".to_string());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let client = bridge::community()?;
            bridge::run_on_tokio(async move {
                client
                    .decide_proposal(issue_id, proposal_id, approve)
                    .await
            })
            .await
        }
    }
}
