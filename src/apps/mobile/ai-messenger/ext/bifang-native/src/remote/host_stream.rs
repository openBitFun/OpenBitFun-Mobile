//! On-demand `host_stream_v1` reader and read-only session projection.
//!
//! Wire-compatible with `openBitFun/OpenBitFun`:
//! `src/crates/services/services-integrations/src/remote_connect/host_stream.rs`
//! and `host_stream_subscriber.rs`.
//!
//! Architectural invariant: NO `relay_stream_*` SQLite replica tables.
//! Stream pages are read on demand from the online host and projected in memory only.

use anyhow::Result;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub const HOST_CATALOG_ID: &str = "@host/catalog";

pub const HOST_STREAM_UNSUPPORTED_CODE: &str = "HOST_STREAM_UNSUPPORTED";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StreamEvent {
    pub seq: u64,
    pub event: String,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StreamPage {
    #[serde(default)]
    pub resp: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub stream_id: String,
    #[serde(default)]
    pub epoch: u64,
    #[serde(default)]
    pub events: Vec<StreamEvent>,
    #[serde(default)]
    pub has_more: bool,
    #[serde(default)]
    pub cursor: u64,
    #[serde(default)]
    pub oldest_seq: u64,
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub evicted_through: Option<u64>,
    #[serde(default)]
    pub subscription_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StreamReadRequest {
    pub stream_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subscription_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub epoch: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<usize>,
    #[serde(default)]
    pub subscribe: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectedRemoteSession {
    pub id: String,
    pub device_id: String,
    pub workspace_name: String,
    pub title: String,
    /// One of: "running" | "awaiting_approval" | "completed" | "failed" | "idle" | "offline"
    pub status: String,
    pub headline: String,
    pub recent_steps: Vec<String>,
    pub updated_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relationship_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDigest {
    pub device_id: String,
    pub session_id: String,
    pub status: String,
    pub epoch: u64,
    pub cursor: u64,
    pub stream_gap_detected: bool,
    pub truncated: bool,
    pub headline: String,
    pub awaiting_approval_summary: Option<String>,
    pub recent_steps: Vec<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum HostStreamError {
    #[error("HOST_STREAM_UNSUPPORTED: controlled host predates host_stream_v1; update OpenBitFun on that computer")]
    Unsupported,
    #[error("{0}")]
    Other(String),
}

pub fn is_unknown_stream_command_rejection(message: &str) -> bool {
    message.contains("invalid RPC command")
        || message.contains("unknown variant")
        || message.contains("Could not parse device command")
}

/// Transport seam allowing `RelayHostTransport` in production and scripted hosts in tests
/// (and future OBP/Link transports without changing callers).
#[async_trait]
pub trait RemoteHostTransport: Send + Sync {
    async fn invoke_device_command(
        &self,
        device_id: &str,
        command: Value,
        timeout: Duration,
    ) -> Result<Value>;
}

pub fn parse_and_validate_stream_page(
    expected_stream_id: &str,
    raw: Value,
) -> std::result::Result<StreamPage, HostStreamError> {
    if raw.get("resp").and_then(Value::as_str) == Some("error") {
        let msg = raw
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("host rejected read_stream");
        if is_unknown_stream_command_rejection(msg) {
            return Err(HostStreamError::Unsupported);
        }
        return Err(HostStreamError::Other(msg.to_string()));
    }
    let page: StreamPage = serde_json::from_value(raw)
        .map_err(|e| HostStreamError::Other(format!("malformed stream page: {e}")))?;
    if let Some(resp) = page.resp.as_deref() {
        if resp != "stream_page" {
            return Err(HostStreamError::Other(format!(
                "unexpected response kind: {resp}"
            )));
        }
    }
    if page.stream_id != expected_stream_id {
        return Err(HostStreamError::Other(format!(
            "stream_id mismatch: expected {expected_stream_id}, got {}",
            page.stream_id
        )));
    }
    Ok(page)
}

/// Checks whether the newly returned `page` invalidated the reader's previous `(epoch, cursor)`
/// due to host restart or memory eviction (equivalent to `STREAM_EVENT_GAP`).
pub fn detects_stream_gap(
    last_epoch: Option<u64>,
    last_cursor: Option<u64>,
    page: &StreamPage,
) -> bool {
    if let Some(prev_epoch) = last_epoch {
        if prev_epoch != page.epoch {
            return true;
        }
    }
    if let (Some(prev_cursor), Some(evicted)) = (last_cursor, page.evicted_through) {
        if prev_cursor < evicted {
            return true;
        }
    }
    if let Some(prev_cursor) = last_cursor {
        if page.truncated && page.oldest_seq > 0 && prev_cursor + 1 < page.oldest_seq {
            return true;
        }
    }
    false
}

pub async fn read_stream_page(
    transport: &dyn RemoteHostTransport,
    device_id: &str,
    req: &StreamReadRequest,
) -> std::result::Result<StreamPage, HostStreamError> {
    let info = transport.invoke_device_command(
        device_id, serde_json::json!({"cmd": "get_workspace_info"}), Duration::from_secs(15)
    ).await.map_err(|e| HostStreamError::Other(e.to_string()))?;
    if info["resp"] != "workspace_info" {
        return Err(HostStreamError::Other("未能读取电脑支持的功能".into()));
    }
    if !info["capabilities"].as_array().is_some_and(|caps| caps.iter().any(|c| c == "host_stream_v1")) {
        return Err(HostStreamError::Unsupported);
    }
    let cmd = serde_json::json!({
        "cmd": "read_stream",
        "stream_id": req.stream_id,
        "subscription_id": req.subscription_id,
        "after": req.after,
        "before": req.before,
        "epoch": req.epoch,
        "limit": req.limit,
        "subscribe": req.subscribe,
    });
    let raw = transport
        .invoke_device_command(device_id, cmd, Duration::from_secs(20))
        .await
        .map_err(|e| {
            let msg = e.to_string();
            if is_unknown_stream_command_rejection(&msg) {
                HostStreamError::Unsupported
            } else {
                HostStreamError::Other(msg)
            }
        })?;
    parse_and_validate_stream_page(&req.stream_id, raw)
}

/// Reads `@host/catalog` from an online host and projects its active/recent sessions into
/// Bifang's lightweight read-only `ProjectedRemoteSession` summaries.
pub async fn fetch_host_catalog_sessions(
    transport: &dyn RemoteHostTransport,
    device_id: &str,
    subscription_id: &str,
) -> std::result::Result<(Vec<ProjectedRemoteSession>, u64, u64), HostStreamError> {
    let page = read_stream_page(
        transport,
        device_id,
        &StreamReadRequest {
            stream_id: HOST_CATALOG_ID.to_string(),
            subscription_id: Some(subscription_id.to_string()),
            after: None,
            before: None,
            epoch: None,
            limit: Some(120),
            subscribe: false,
        },
    )
    .await?;

    let mut sessions = project_sessions_from_catalog(device_id, &page.events);
    if sessions.is_empty() {
        // Some hosts populate sessions via `list_sessions` when catalog has no delta yet.
        if let Ok(fallback) = transport
            .invoke_device_command(
                device_id,
                serde_json::json!({ "cmd": "list_sessions", "limit": 20 }),
                Duration::from_secs(15),
            )
            .await
        {
            sessions = project_sessions_from_list_response(device_id, &fallback);
        }
    }
    Ok((sessions, page.epoch, page.cursor))
}

/// Reads recent events from a specific remote session via `read_stream` and builds a
/// bounded, token-safe digest for Bifang.
pub async fn fetch_session_digest(
    transport: &dyn RemoteHostTransport,
    device_id: &str,
    session_id: &str,
    subscription_id: &str,
    previous_epoch: Option<u64>,
    previous_cursor: Option<u64>,
) -> std::result::Result<SessionDigest, HostStreamError> {
    let page = read_stream_page(
        transport,
        device_id,
        &StreamReadRequest {
            stream_id: session_id.to_string(),
            subscription_id: Some(subscription_id.to_string()),
            after: None,
            before: None,
            epoch: previous_epoch,
            limit: Some(48),
            subscribe: false,
        },
    )
    .await?;

    let gap = detects_stream_gap(previous_epoch, previous_cursor, &page);
    Ok(summarize_session_page(device_id, session_id, &page, gap))
}

fn normalize_session_status(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "running" | "streaming" | "active" | "in_progress" => "running".to_string(),
        "awaiting_approval" | "waiting_approval" | "needs_approval" | "waiting_input"
        | "pending_permission" => "awaiting_approval".to_string(),
        "completed" | "done" | "succeeded" => "completed".to_string(),
        "failed" | "error" | "errored" | "cancelled" | "canceled" | "interrupted" => {
            "failed".to_string()
        }
        "offline" => "offline".to_string(),
        _ => "idle".to_string(),
    }
}

fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = y.div_euclid(400);
    let yoe = y - era * 400; // [0, 399]
    let m = month as i64;
    let d = day as i64;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn parse_iso_timestamp_ms(s: &str) -> Option<u64> {
    let s = s.trim();
    if s.len() < 19 {
        return None;
    }
    let bytes = s.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' || (bytes[10] != b'T' && bytes[10] != b' ') {
        return None;
    }
    let year: i64 = s.get(0..4)?.parse().ok()?;
    let month: u32 = s.get(5..7)?.parse().ok()?;
    let day: u32 = s.get(8..10)?.parse().ok()?;
    let hour: i64 = s.get(11..13)?.parse().ok()?;
    let min: i64 = s.get(14..16)?.parse().ok()?;
    let sec: i64 = s.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    let mut rest = &s[19..];
    let mut millis: i64 = 0;
    if let Some(after_dot) = rest.strip_prefix('.') {
        let digits: String = after_dot.chars().take_while(|c| c.is_ascii_digit()).collect();
        rest = &after_dot[digits.len()..];
        if !digits.is_empty() {
            let mut padded = digits.chars().take(3).collect::<String>();
            while padded.len() < 3 {
                padded.push('0');
            }
            millis = padded.parse().unwrap_or(0);
        }
    }
    let tz_offset_secs: i64 = if rest.is_empty() || rest == "Z" || rest == "z" {
        0
    } else if (rest.starts_with('+') || rest.starts_with('-')) && rest.len() >= 6 {
        let sign = if rest.starts_with('-') { -1 } else { 1 };
        let th: i64 = rest.get(1..3)?.parse().ok()?;
        let tm: i64 = rest.get(4..6)?.parse().ok()?;
        sign * (th * 3600 + tm * 60)
    } else {
        0
    };
    let days = days_from_civil(year, month, day);
    let secs = days * 86_400 + hour * 3600 + min * 60 + sec - tz_offset_secs;
    if secs < 0 {
        return None;
    }
    Some((secs as u64).saturating_mul(1000).saturating_add(millis as u64))
}

fn parse_timestamp_ms(value: &Value) -> Option<u64> {
    let normalize = |raw: u64| {
        if raw == 0 {
            None
        } else if raw < 10_000_000_000 {
            Some(raw.saturating_mul(1000))
        } else {
            Some(raw)
        }
    };
    if let Some(u) = value.as_u64() {
        return normalize(u);
    }
    if let Some(i) = value.as_i64() {
        return (i > 0).then(|| i as u64).and_then(normalize);
    }
    if let Some(s) = value.as_str() {
        let trimmed = s.trim();
        if let Ok(u) = trimmed.parse::<u64>() {
            return normalize(u);
        }
        return parse_iso_timestamp_ms(trimmed);
    }
    None
}

fn non_empty_string<'a>(item: &'a Value, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(val) = item.get(*key).and_then(Value::as_str) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn short_clip(text: &str, max_chars: usize) -> String {
    let cleaned: String = text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let chars: Vec<char> = cleaned.chars().collect();
    if chars.len() <= max_chars {
        cleaned
    } else {
        let mut s: String = chars[..max_chars].iter().collect();
        s.push('…');
        s
    }
}

pub fn project_sessions_from_catalog(
    device_id: &str,
    events: &[StreamEvent],
) -> Vec<ProjectedRemoteSession> {
    let mut by_id = std::collections::BTreeMap::<String, ProjectedRemoteSession>::new();

    for ev in events {
        if let Some(arr) = ev
            .payload
            .get("sessions")
            .and_then(Value::as_array)
            .or_else(|| ev.payload.as_array())
        {
            for item in arr {
                if let Some(projected) = project_single_session_value(device_id, item) {
                    by_id.insert(projected.id.clone(), projected);
                }
            }
        } else if let Some(projected) = project_single_session_value(device_id, &ev.payload) {
            by_id.insert(projected.id.clone(), projected);
        }
    }

    by_id.into_values().take(20).collect()
}

pub fn mesh_sessions(device: &str, reply: &Value) -> Result<Vec<ProjectedRemoteSession>, HostStreamError> {
    if reply["resp"] != "session_list" || !reply["sessions"].is_array() {
        return Err(HostStreamError::Other(reply["message"].as_str().unwrap_or("电脑返回的会话列表格式有误").into()));
    }
    Ok(project_sessions_from_list_response(device, reply))
}

pub fn mesh_digest(device: &str, session: &str, reply: &Value) -> Result<SessionDigest, HostStreamError> {
    if reply["resp"] != "messages" || reply["session_id"] != session {
        return Err(HostStreamError::Other(reply["message"].as_str().unwrap_or("电脑未返回指定会话").into()));
    }
    let messages = reply["messages"].as_array().ok_or_else(|| HostStreamError::Other("电脑未返回会话消息".into()))?;
    let recent_steps: Vec<String> = messages.iter().filter(|m| matches!(m["role"].as_str(), Some("user" | "assistant")))
        .filter_map(|m| m["content"].as_str()).map(str::trim).filter(|s| !s.is_empty())
        .map(|s| s.chars().take(240).collect()).collect();
    Ok(SessionDigest { device_id: device.into(), session_id: session.into(), status: "unknown".into(),
        epoch: 0, cursor: 0, stream_gap_detected: false, truncated: reply["has_more"].as_bool().unwrap_or(false),
        headline: recent_steps.last().cloned().unwrap_or_else(|| "暂无消息".into()), recent_steps, awaiting_approval_summary: None })
}

fn project_sessions_from_list_response(
    device_id: &str,
    response: &Value,
) -> Vec<ProjectedRemoteSession> {
    let Some(arr) = response
        .get("sessions")
        .and_then(Value::as_array)
        .or_else(|| response.get("data").and_then(|d| d.get("sessions")).and_then(Value::as_array))
    else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| project_single_session_value(device_id, item))
        .take(20)
        .collect()
}

fn project_single_session_value(device_id: &str, item: &Value) -> Option<ProjectedRemoteSession> {
    let id = item
        .get("session_id")
        .or_else(|| item.get("sessionId"))
        .or_else(|| item.get("id"))
        .and_then(Value::as_str)?
        .trim();
    if id.is_empty() {
        return None;
    }
    let title = item
        .get("title")
        .or_else(|| item.get("session_name"))
        .or_else(|| item.get("sessionName"))
        .or_else(|| item.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("未命名会话");
    let workspace_name = item
        .get("workspace_name")
        .or_else(|| item.get("workspaceName"))
        .or_else(|| item.get("workspace_path"))
        .or_else(|| item.get("workspacePath"))
        .and_then(Value::as_str)
        .map(|s| s.rsplit('/').next().unwrap_or(s).trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("工作区");
    let raw_status = item
        .get("status")
        .or_else(|| item.get("state"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let raw_lower = raw_status.to_ascii_lowercase();
    let last_turn_status = item
        .get("lastTurn")
        .or_else(|| item.get("last_turn"))
        .and_then(|t| t.get("status"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let unread_completion = item
        .get("unreadCompletion")
        .or_else(|| item.get("unread_completion"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let status = if item.get("has_pending_permission").and_then(Value::as_bool) == Some(true)
        || item.get("awaitingApproval").and_then(Value::as_bool) == Some(true)
    {
        "awaiting_approval".to_string()
    } else if raw_lower.is_empty() || raw_lower == "active" {
        // In OpenBitFun Desktop metadata.json, top-level status "active" means
        // "not archived", not "currently streaming". Prefer lastTurn.status /
        // unreadCompletion when present so completed or errored turns don't
        // falsely appear as running.
        if let Some(turn_st) = last_turn_status {
            normalize_session_status(turn_st)
        } else if let Some(unread) = unread_completion {
            match unread.to_ascii_lowercase().as_str() {
                "error" | "failed" | "errored" | "cancelled" | "canceled" => "failed".to_string(),
                "completed" | "done" | "succeeded" => "completed".to_string(),
                _ => normalize_session_status(raw_status),
            }
        } else if raw_lower == "active" {
            "running".to_string()
        } else {
            "idle".to_string()
        }
    } else {
        normalize_session_status(raw_status)
    };
    let headline = item
        .get("headline")
        .or_else(|| item.get("summary"))
        .or_else(|| item.get("last_message_preview"))
        .and_then(Value::as_str)
        .map(|s| short_clip(s, 96))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| match status.as_str() {
            "running" => "主机正在执行会话任务…".to_string(),
            "awaiting_approval" => "存在待确认的工具调用，等待决定".to_string(),
            "completed" => "最近一轮已完成".to_string(),
            "failed" => "最近一轮执行异常".to_string(),
            _ => "空闲中".to_string(),
        });
    let updated_label = item
        .get("updated_label")
        .or_else(|| item.get("updatedAt"))
        .and_then(Value::as_str)
        .unwrap_or("实时同步")
        .to_string();
    let agent_type = non_empty_string(item, &["agent_type", "agentType", "agent_id", "agentId"]);
    let model_name = non_empty_string(item, &["model_name", "modelName", "model"]);
    let parent_session_id = non_empty_string(item, &["parent_session_id", "parentSessionId"]);
    let relationship_kind = non_empty_string(item, &["relationship_kind", "relationshipKind"]);
    let updated_at = ["updated_at", "updatedAt", "lastActiveAt", "last_active_at", "last_message_at"]
        .iter()
        .find_map(|key| item.get(*key).and_then(parse_timestamp_ms));

    Some(ProjectedRemoteSession {
        id: id.to_string(),
        device_id: device_id.to_string(),
        workspace_name: workspace_name.to_string(),
        title: short_clip(title, 60),
        status,
        headline,
        recent_steps: Vec::new(),
        updated_label,
        agent_type,
        model_name,
        parent_session_id,
        relationship_kind,
        updated_at,
    })
}

pub fn summarize_session_page(
    device_id: &str,
    session_id: &str,
    page: &StreamPage,
    stream_gap_detected: bool,
) -> SessionDigest {
    let mut status = "idle".to_string();
    let mut awaiting_approval_summary: Option<String> = None;
    let mut steps: Vec<String> = Vec::new();
    let mut latest_headline: Option<String> = None;

    for ev in &page.events {
        match ev.event.as_str() {
            "session-record" => {
                if let Some(turn) = ev.payload.get("turn") {
                    if let Some(st) = turn.get("status").and_then(Value::as_str) {
                        status = normalize_session_status(st);
                    }
                    if let Some(text) = turn
                        .get("assistantText")
                        .or_else(|| turn.get("summary"))
                        .or_else(|| turn.get("text"))
                        .and_then(Value::as_str)
                    {
                        let clipped = short_clip(text, 120);
                        if !clipped.is_empty() {
                            latest_headline = Some(clipped.clone());
                            steps.push(clipped);
                        }
                    }
                }
                if let Some(tool) = ev.payload.get("tool") {
                    let name = tool
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("tool");
                    let t_status = tool.get("status").and_then(Value::as_str).unwrap_or("");
                    if matches!(t_status, "awaiting_confirmation" | "pending_confirmation" | "awaiting_approval") {
                        status = "awaiting_approval".to_string();
                        let summary = format!("等待确认工具调用：{name}");
                        awaiting_approval_summary = Some(summary.clone());
                        latest_headline = Some(summary.clone());
                        steps.push(summary);
                    } else if matches!(t_status, "error" | "failed") {
                        if awaiting_approval_summary.is_none() {
                            status = "failed".to_string();
                        }
                        let summary = format!("工具 {name} 执行异常");
                        latest_headline = Some(summary.clone());
                        steps.push(summary);
                    } else if !t_status.is_empty() {
                        steps.push(format!("工具 {name}：{t_status}"));
                    }
                }
            }
            "permission-request" | "tool-confirmation-required" => {
                status = "awaiting_approval".to_string();
                let tool_name = ev
                    .payload
                    .get("tool_name")
                    .or_else(|| ev.payload.get("toolName"))
                    .and_then(Value::as_str)
                    .unwrap_or("主机操作");
                let summary = format!("等待确认：{tool_name}");
                awaiting_approval_summary = Some(summary.clone());
                latest_headline = Some(summary.clone());
                steps.push(summary);
            }
            "turn-started" | "session-running" => {
                status = "running".to_string();
            }
            "turn-completed" | "session-completed" => {
                if awaiting_approval_summary.is_none() {
                    status = "completed".to_string();
                }
            }
            "turn-failed" | "turn-error" | "session-error" | "session-failed" => {
                if awaiting_approval_summary.is_none() {
                    status = "failed".to_string();
                }
                if let Some(msg) = ev
                    .payload
                    .get("error")
                    .or_else(|| ev.payload.get("message"))
                    .and_then(Value::as_str)
                {
                    let clipped = short_clip(msg, 120);
                    if !clipped.is_empty() {
                        latest_headline = Some(clipped.clone());
                        steps.push(clipped);
                    }
                }
            }
            _ => {}
        }
    }

    // Keep only the last 6 non-duplicate steps to keep prompt context bounded.
    let mut deduped = Vec::new();
    for s in steps.into_iter().rev() {
        if !deduped.contains(&s) {
            deduped.push(s);
        }
        if deduped.len() >= 6 {
            break;
        }
    }
    deduped.reverse();

    let headline = latest_headline.unwrap_or_else(|| match status.as_str() {
        "running" => "远端会话正在运行中".to_string(),
        "awaiting_approval" => "远端会话正在等待确认".to_string(),
        "completed" => "远端会话最近一轮已完成".to_string(),
        "failed" => "远端会话最近一轮执行异常".to_string(),
        _ => "远端会话当前空闲".to_string(),
    });

    SessionDigest {
        device_id: device_id.to_string(),
        session_id: session_id.to_string(),
        status,
        epoch: page.epoch,
        cursor: page.cursor,
        stream_gap_detected,
        truncated: page.truncated,
        headline,
        awaiting_approval_summary,
        recent_steps: deduped,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct MockTransport {
        handler: Box<dyn Fn(&str, Value) -> Result<Value> + Send + Sync>,
    }

    #[async_trait]
    impl RemoteHostTransport for MockTransport {
        async fn invoke_device_command(
            &self,
            device_id: &str,
            command: Value,
            _timeout: Duration,
        ) -> Result<Value> {
            (self.handler)(device_id, command)
        }
    }

    #[tokio::test]
    async fn detects_unsupported_legacy_host_cleanly() {
        let transport = MockTransport {
            handler: Box::new(|_, cmd| {
                assert_eq!(cmd["cmd"], "get_workspace_info");
                Ok(serde_json::json!({
                    "resp": "workspace_info", "capabilities": []
                }))
            }),
        };
        let err = fetch_host_catalog_sessions(&transport, "dev-old", "sub-1")
            .await
            .unwrap_err();
        assert!(matches!(err, HostStreamError::Unsupported));
    }

    #[tokio::test]
    async fn detects_stream_event_gap_and_summarizes_turns() {
        let transport = MockTransport {
            handler: Box::new(|_, cmd| {
                if cmd["cmd"] == "get_workspace_info" {
                    return Ok(serde_json::json!({"resp":"workspace_info","capabilities":["host_stream_v1"]}));
                }
                assert_eq!(cmd["cmd"], "read_stream");
                assert_eq!(cmd["stream_id"], "sess-1");
                Ok(serde_json::json!({
                    "resp": "stream_page",
                    "stream_id": "sess-1",
                    "epoch": 2,
                    "cursor": 14,
                    "oldest_seq": 10,
                    "has_more": false,
                    "truncated": false,
                    "events": [
                        {
                            "seq": 12,
                            "event": "session-record",
                            "payload": {
                                "turn": {
                                    "turnId": "t-1",
                                    "status": "running",
                                    "assistantText": "已定位深色模式对比度回归"
                                }
                            }
                        },
                        {
                            "seq": 14,
                            "event": "permission-request",
                            "payload": {
                                "tool_name": "run_tests"
                            }
                        }
                    ]
                }))
            }),
        };

        let digest = fetch_session_digest(&transport, "mac-1", "sess-1", "sub-1", Some(1), Some(5))
            .await
            .unwrap();
        assert!(digest.stream_gap_detected);
        assert_eq!(digest.status, "awaiting_approval");
        assert_eq!(
            digest.awaiting_approval_summary.as_deref(),
            Some("等待确认：run_tests")
        );
        assert_eq!(digest.recent_steps.len(), 2);
    }

    #[test]
    fn projects_catalog_sessions_without_persisting_stream_replica() {
        let events = vec![StreamEvent {
            seq: 1,
            event: "catalog-snapshot".into(),
            payload: serde_json::json!({
                "sessions": [
                    {
                        "session_id": "s-1",
                        "title": "修复 iOS 构建",
                        "workspace_path": "/Users/dev/OpenBitFun-Mobile",
                        "status": "running",
                        "headline": "正在运行 cargo test"
                    }
                ]
            }),
        }];
        let list = project_sessions_from_catalog("mac-1", &events);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].workspace_name, "OpenBitFun-Mobile");
        assert_eq!(list[0].status, "running");
    }

    #[test]
    fn projects_openbitfun_desktop_metadata_status_and_lineage() {
        let events = vec![StreamEvent {
            seq: 1,
            event: "catalog-snapshot".into(),
            payload: serde_json::json!({
                "sessions": [
                    {
                        "sessionId": "s-done",
                        "title": "绘制架构图",
                        "workspaceName": "OpenBitFun-Mobile",
                        "status": "active",
                        "lastTurn": { "status": "completed" }
                    },
                    {
                        "sessionId": "s-err",
                        "title": "Recovered Session",
                        "workspaceName": "OpenBitFun-Mobile",
                        "status": "active",
                        "lastTurn": { "status": "error" }
                    },
                    {
                        "sessionId": "s-sub",
                        "title": "检查测试覆盖",
                        "workspaceName": "OpenBitFun-Mobile",
                        "status": "active",
                        "agentType": "acp:codex",
                        "modelName": "gpt-5",
                        "parentSessionId": "sess-parent",
                        "relationshipKind": "btw",
                        "lastActiveAt": 1776000000000_u64
                    }
                ]
            }),
        }];
        let list = project_sessions_from_catalog("mac-1", &events);
        let done = list.iter().find(|s| s.id == "s-done").unwrap();
        let err = list.iter().find(|s| s.id == "s-err").unwrap();
        let sub = list.iter().find(|s| s.id == "s-sub").unwrap();
        assert_eq!(done.status, "completed");
        assert_eq!(err.status, "failed");
        assert_eq!(err.headline, "最近一轮执行异常");
        assert_eq!(sub.status, "running");
        assert_eq!(sub.agent_type.as_deref(), Some("acp:codex"));
        assert_eq!(sub.model_name.as_deref(), Some("gpt-5"));
        assert_eq!(sub.parent_session_id.as_deref(), Some("sess-parent"));
        assert_eq!(sub.relationship_kind.as_deref(), Some("btw"));
        assert_eq!(sub.updated_at, Some(1776000000000));
    }
}

#[cfg(test)]
mod mesh_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_only_the_requested_session_and_visible_messages() {
        let reply = json!({"resp":"messages","session_id":"s","has_more":true,"messages":[
            {"role":"assistant","thinking":"private","content":"done"},
            {"role":"tool","content":"internal"},
            {"role":"user","content":"next"}]});
        let digest = mesh_digest("d","s",&reply).unwrap();
        assert_eq!(digest.recent_steps, ["done", "next"]);
        assert!(digest.truncated);
        assert!(mesh_digest("d","other",&reply).is_err());
    }

    #[test]
    fn distinguishes_an_empty_catalog_from_a_refused_read() {
        assert!(mesh_sessions("d",&json!({"resp":"session_list","sessions":[]})).unwrap().is_empty());
        assert!(mesh_sessions("d",&json!({"resp":"error","message":"unavailable"})).is_err());
        let rows = mesh_sessions("d",&json!({"resp":"session_list","sessions":[
            {"session_id":"s","name":"Research","workspace_name":"Work"}]})).unwrap();
        assert_eq!((&rows[0].id,&rows[0].device_id,&rows[0].title), (&"s".into(),&"d".into(),&"Research".into()));
    }
}
