//! The small, renderer-neutral wire contract for Agent NPCs.
//!
//! The product projection lives in `domain/worldAgents.ts`.  Native receives
//! the same JSON through GPU view props, so this module intentionally contains
//! no drawing code.  Keeping the deserializer tolerant lets a newer Web
//! projection add an activity or an optional field without taking down the
//! native cabin.

use crate::travel::Place;
use serde::Deserialize;

/// Provider identity is kept on the wire when available. Older snapshots can
/// omit it and the renderer will infer it from the agent's stable id/name.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Character {
    Deepseek,
    Gpt,
    Claude,
    Gemini,
    #[default]
    Generic,
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Activity {
    #[default]
    Idle,
    Walking,
    Talking,
    Working,
    AwaitingApproval,
    Delegating,
    Celebrating,
    Failed,
    Sleeping,
    Offline,
    #[serde(other)]
    Unknown,
}

impl Activity {
    pub(crate) fn wire_name(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Walking => "walking",
            Self::Talking => "talking",
            Self::Working => "working",
            Self::AwaitingApproval => "awaiting_approval",
            Self::Delegating => "delegating",
            Self::Celebrating => "celebrating",
            Self::Sleeping => "sleeping",
            Self::Offline => "offline",
            Self::Failed => "failed",
            Self::Unknown => "unknown",
        }
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            Self::Working => "正在工作",
            Self::AwaitingApproval => "等你确认",
            Self::Delegating => "正在派发子任务",
            Self::Talking => "正在交流",
            Self::Celebrating => "刚刚完成",
            Self::Failed => "遇到问题",
            Self::Offline => "暂时离线",
            Self::Sleeping => "休息中",
            Self::Walking => "正在移动",
            Self::Idle | Self::Unknown => "随时待命",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub(crate) struct NormalizedPosition {
    pub x: f32,
    pub y: f32,
}

fn place_or_default<'de, D>(deserializer: D) -> Result<Place, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = String::deserialize(deserializer)?;
    Ok(match value.as_str() {
        "studio" => Place::Studio,
        "garden" => Place::Garden,
        _ => Place::Cabin,
    })
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub(crate) struct AgentNpc {
    pub id: String,
    #[serde(rename = "agentId")]
    pub agent_id: String,
    pub source: String,
    pub name: String,
    pub role: String,
    pub avatar: String,
    pub character: Option<Character>,
    #[serde(deserialize_with = "place_or_default")]
    pub room: Place,
    pub position: NormalizedPosition,
    pub activity: Activity,
    #[serde(rename = "statusLabel")]
    pub status_label: String,
    pub focus: Option<String>,
    pub speech: Option<String>,
    pub progress: Option<f32>,
    #[serde(rename = "targetAgentId")]
    pub target_agent_id: Option<String>,
    #[serde(default, rename = "isSubagent")]
    pub is_subagent: bool,
    #[serde(default, rename = "parentNpcId")]
    pub parent_npc_id: Option<String>,
    #[serde(rename = "deviceId")]
    pub device_id: Option<String>,
    #[serde(rename = "sessionId")]
    pub session_id: Option<String>,
    #[serde(rename = "updatedAt")]
    pub updated_at: u64,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub(crate) struct Encounter {
    pub id: String,
    pub kind: String,
    #[serde(rename = "fromAgentId")]
    pub from_agent_id: String,
    #[serde(rename = "toAgentId")]
    pub to_agent_id: Option<String>,
    pub text: String,
    #[serde(deserialize_with = "place_or_default")]
    pub room: Place,
    #[serde(rename = "startedAt")]
    pub started_at: u64,
    #[serde(rename = "expiresAt")]
    pub expires_at: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_agent_and_encounter_json_emitted_by_world_snapshot() {
        let agent: AgentNpc = serde_json::from_value(serde_json::json!({
            "id": "session:mac-build",
            "agentId": "worker",
            "source": "remote_session",
            "name": "移动端构建",
            "role": "OpenBitFun · 编译中",
            "avatar": "plush",
            "character": "claude",
            "room": "studio",
            "position": { "x": 0.5, "y": 0.62 },
            "activity": "working",
            "statusLabel": "正在工作",
            "focus": "构建移动端",
            "speech": "正在编译",
            "progress": 0.5,
            "targetAgentId": null,
            "deviceId": "mac",
            "sessionId": "mac-build",
            "updatedAt": 1734600000000_u64,
        }))
        .unwrap();
        assert_eq!(agent.room, Place::Studio);
        assert_eq!(agent.activity, Activity::Working);
        assert_eq!(agent.position, NormalizedPosition { x: 0.5, y: 0.62 });
        assert_eq!(agent.session_id.as_deref(), Some("mac-build"));
        assert_eq!(agent.character, Some(Character::Claude));

        let encounter: Encounter = serde_json::from_value(serde_json::json!({
            "id": "delegation:proposal-1",
            "kind": "delegation",
            "fromAgentId": "bifang",
            "toAgentId": "worker",
            "text": "运行回归测试",
            "room": "cabin",
            "startedAt": 1734600000000_u64,
            "expiresAt": 1734600900000_u64,
        }))
        .unwrap();
        assert_eq!(encounter.room, Place::Cabin);
        assert_eq!(encounter.to_agent_id.as_deref(), Some("worker"));
    }

    #[test]
    fn unknown_future_values_degrade_without_dropping_the_npc() {
        let agent: AgentNpc = serde_json::from_value(serde_json::json!({
            "id": "future-agent",
            "room": "observatory",
            "activity": "indexing",
            "position": { "x": 0.25 },
        }))
        .unwrap();
        assert_eq!(agent.room, Place::Cabin);
        assert_eq!(agent.activity, Activity::Unknown);
        assert_eq!(agent.position, NormalizedPosition { x: 0.25, y: 0. });
    }

    #[test]
    fn failed_activity_keeps_a_visible_native_state() {
        let agent: AgentNpc = serde_json::from_value(serde_json::json!({
            "id": "failed-agent",
            "room": "cabin",
            "activity": "failed",
            "statusLabel": "遇到问题",
        }))
        .unwrap();
        assert_eq!(agent.activity, Activity::Failed);
        assert_eq!(agent.status_label, "遇到问题");
    }
}
