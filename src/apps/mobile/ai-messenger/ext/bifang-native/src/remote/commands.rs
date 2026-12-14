//! Typed OpenBitFun remote execution commands (write / control / workspace inspection).
//!
//! Wire-compatible with the OpenBitFun desktop and relay command contract.
//!
//! Boundary guardrails:
//! - Every mutating command carries a deterministic `_request_id` (`tool_call_id`) for
//!   idempotency and crash reconciliation.
//! - `create_session` NEVER creates an SSH connection or falls back to local files when
//!   a remote workspace's `remote_connection_id` is missing.
//! - `confirm_tool` sends only `tool_id` (never `updated_input`) matching desktop peers.

use anyhow::{bail, ensure, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWorkspaceSummary {
    pub workspace_id: Option<String>,
    pub name: String,
    pub workspace_path: Option<String>,
    pub remote_connection_id: Option<String>,
    pub remote_ssh_host: Option<String>,
    pub is_remote: bool,
}

pub fn build_list_workspaces_command() -> Value {
    json!({ "cmd": "list_workspaces" })
}

pub fn build_send_message_command(
    session_id: &str,
    content: &str,
    request_id: &str,
) -> Result<Value> {
    let session_id = session_id.trim();
    let content = content.trim();
    let request_id = request_id.trim();
    ensure!(!session_id.is_empty(), "session_id 不能为空");
    ensure!(!content.is_empty(), "发送给远端会话的内容不能为空");
    ensure!(!request_id.is_empty(), "_request_id 不能为空");
    Ok(json!({
        "cmd": "send_message",
        "session_id": session_id,
        "content": content,
        "_request_id": request_id,
    }))
}

pub fn host_decision(decision: &str) -> Result<bool> {
    match decision.trim() {
        "approve" | "confirm" => Ok(true),
        "deny" | "reject" => Ok(false),
        _ => bail!("无法识别电脑权限决定"),
    }
}

pub fn build_decide_tool_command(
    session_id: &str,
    tool_id: &str,
    decision: &str,
    reason: Option<&str>,
    request_id: &str,
) -> Result<Value> {
    let session_id = session_id.trim();
    let tool_id = tool_id.trim();
    let request_id = request_id.trim();
    ensure!(!session_id.is_empty(), "session_id 不能为空");
    ensure!(!tool_id.is_empty(), "tool_id 不能为空");
    ensure!(!request_id.is_empty(), "_request_id 不能为空");
    match host_decision(decision)? {
        true => Ok(json!({
            "cmd": "confirm_tool",
            "session_id": session_id,
            "tool_id": tool_id,
            "_request_id": request_id,
        })),
        false => {
            let mut body = json!({
                "cmd": "deny_tool",
                "session_id": session_id,
                "tool_id": tool_id,
                "_request_id": request_id,
            });
            if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
                body["reason"] = Value::String(r.to_string());
            }
            Ok(body)
        }
    }
}

pub fn build_cancel_turn_command(session_id: &str, request_id: &str) -> Result<Value> {
    let session_id = session_id.trim();
    let request_id = request_id.trim();
    ensure!(!session_id.is_empty(), "session_id 不能为空");
    ensure!(!request_id.is_empty(), "_request_id 不能为空");
    Ok(json!({
        "cmd": "cancel_turn",
        "session_id": session_id,
        "_request_id": request_id,
    }))
}

pub fn build_create_session_command(
    workspace_id: Option<&str>,
    workspace_path: Option<&str>,
    remote_connection_id: Option<&str>,
    remote_ssh_host: Option<&str>,
    session_name: &str,
    request_id: &str,
) -> Result<Value> {
    let session_name = session_name.trim();
    let request_id = request_id.trim();
    ensure!(!session_name.is_empty(), "session_name 不能为空");
    ensure!(!request_id.is_empty(), "_request_id 不能为空");

    let ws_id = workspace_id.map(str::trim).filter(|s| !s.is_empty());
    let ws_path = workspace_path.map(str::trim).filter(|s| !s.is_empty());
    let conn_id = remote_connection_id.map(str::trim).filter(|s| !s.is_empty());
    let ssh_host = remote_ssh_host.map(str::trim).filter(|s| !s.is_empty());

    ensure!(
        ws_id.is_some() || ws_path.is_some(),
        "新建远端会话必须指定主机上已保存的 workspace_id 或 workspace_path"
    );
    // Strict guardrail: never fall back to local files if a remote SSH host is named
    // without its saved remote_connection_id.
    if ssh_host.is_some() && conn_id.is_none() {
        bail!("缺少已保存的 remote_connection_id，拒绝回退到本地文件或新建 SSH 连接");
    }

    let mut obj = serde_json::Map::new();
    obj.insert("cmd".into(), Value::String("create_session".into()));
    obj.insert("session_name".into(), Value::String(session_name.into()));
    obj.insert("_request_id".into(), Value::String(request_id.into()));
    if let Some(v) = ws_id {
        obj.insert("workspace_id".into(), Value::String(v.into()));
    }
    if let Some(v) = ws_path {
        obj.insert("workspace_path".into(), Value::String(v.into()));
    }
    if let Some(v) = conn_id {
        obj.insert("remote_connection_id".into(), Value::String(v.into()));
    }
    if let Some(v) = ssh_host {
        obj.insert("remote_ssh_host".into(), Value::String(v.into()));
    }
    Ok(Value::Object(obj))
}

pub fn parse_workspaces_response(response: &Value) -> Vec<SavedWorkspaceSummary> {
    let arr = response
        .get("workspaces")
        .and_then(Value::as_array)
        .or_else(|| {
            response
                .get("data")
                .and_then(|d| d.get("workspaces"))
                .and_then(Value::as_array)
        });
    let Some(items) = arr else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let workspace_id = item
                .get("workspace_id")
                .or_else(|| item.get("id"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let workspace_path = item
                .get("workspace_path")
                .or_else(|| item.get("path"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let name = item
                .get("name")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    workspace_path
                        .as_deref()
                        .and_then(|p| p.rsplit('/').next())
                        .map(str::to_string)
                })?;
            let remote_connection_id = item
                .get("remote_connection_id")
                .or_else(|| item.get("remoteConnectionId"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let remote_ssh_host = item
                .get("remote_ssh_host")
                .or_else(|| item.get("remoteSshHost"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let is_remote = remote_connection_id.is_some() || remote_ssh_host.is_some();
            Some(SavedWorkspaceSummary {
                workspace_id,
                name,
                workspace_path,
                remote_connection_id,
                remote_ssh_host,
                is_remote,
            })
        })
        .collect()
}

pub fn validate_rpc_reply(reply: &Value) -> Result<Value> {
    if reply.get("resp").and_then(Value::as_str) == Some("error")
        || reply.get("ok").and_then(Value::as_bool) == Some(false)
    {
        let msg = reply
            .get("message")
            .or_else(|| reply.get("error"))
            .and_then(Value::as_str)
            .unwrap_or("远端主机拒绝了本次指令");
        bail!("{msg}");
    }
    Ok(reply.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_ssh_session_creation_without_saved_connection_identity() {
        let err = build_create_session_command(
            Some("ws-1"),
            Some("/srv/app"),
            None,
            Some("prod-box"),
            "check logs",
            "req-1",
        )
        .unwrap_err();
        assert!(err.to_string().contains("remote_connection_id"));
    }

    #[test]
    fn confirm_tool_omits_updated_input_and_carries_request_id() {
        let cmd = build_decide_tool_command("s-1", "tool-9", "approve", None, "inv-9").unwrap();
        assert_eq!(cmd["cmd"], "confirm_tool");
        assert_eq!(cmd["tool_id"], "tool-9");
        assert_eq!(cmd["_request_id"], "inv-9");
        assert!(cmd.get("updated_input").is_none());
    }
}
