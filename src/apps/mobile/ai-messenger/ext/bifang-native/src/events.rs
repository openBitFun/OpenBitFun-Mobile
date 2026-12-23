//! Monotonic sequenced event hub bridging background Tokio runtime turns to NSH UI long-polling.

use crate::remote::host_stream::ProjectedRemoteSession;
use crate::remote::manager::PublicConnectedDevice;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::Duration;
use tokio::sync::Notify;

const MAX_BUFFERED_EVENTS: usize = 2048;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SequencedEvent {
    pub seq: u64,
    pub event: NativeEvent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferencedMemory {
    pub id: String,
    pub scope: String,
    pub text: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum NativeEvent {
    TurnStarted {
        conversation_id: String,
        turn_id: String,
        message_id: String,
    },
    TextDelta {
        conversation_id: String,
        turn_id: String,
        message_id: String,
        delta: String,
    },
    ThinkingDelta {
        conversation_id: String,
        turn_id: String,
        message_id: String,
        delta: String,
    },
    ToolStarted {
        conversation_id: String,
        turn_id: String,
        tool_name: String,
        summary: String,
    },
    ToolFinished {
        conversation_id: String,
        turn_id: String,
        tool_name: String,
        outcome: String,
    },
    GenUiPreview {
        conversation_id: String,
        turn_id: String,
        tool_call_id: String,
        payload_json: String,
        fallback_text: String,
    },
    MemoryProposed {
        conversation_id: String,
        proposal_id: String,
        scope: String,
        text: String,
        source: String,
    },
    MemorySaved {
        conversation_id: String,
        memory_id: String,
        scope: String,
        text: String,
        source: String,
        scoped_to_conversation: bool,
        updated: bool,
    },
    MemoryForgotten {
        conversation_id: String,
        memory_id: String,
    },
    SpeechState {
        session_id: u64,
        active: bool,
        transcript: String,
        is_final: bool,
        error: Option<String>,
    },
    MemoryReferenced {
        conversation_id: String,
        memories: Vec<ReferencedMemory>,
    },
    ProposalCreated {
        conversation_id: String,
        proposal_id: String,
        title: String,
        objective: String,
        suggested_target: String,
        resource: Option<String>,
        operation: Option<String>,
        purpose: Option<String>,
    },
    ArtifactPublished {
        conversation_id: String,
        artifact_id: String,
        space_id: String,
        title: String,
        kind: String,
        summary: String,
        body: String,
        metric: String,
    },
    OutboundDraftPrepared {
        conversation_id: String,
        recipient: String,
        body: String,
        note: String,
    },
    ApprovalRequested {
        approval_id: String,
        tool_call_id: Option<String>,
        conversation_id: String,
        turn_id: String,
        tool_name: String,
        device_id: Option<String>,
        device_name: Option<String>,
        resource: String,
        operation: String,
        purpose: String,
        arguments_preview: String,
        host_decision: Option<bool>,
        work_label: Option<String>,
        expires_at: i64,
    },
    ApprovalResolved {
        approval_id: String,
        conversation_id: String,
        turn_id: String,
        status: String,
        reason: Option<String>,
    },
    TurnFinished {
        conversation_id: String,
        turn_id: String,
        message_id: String,
        status: String,
        text: String,
        error: Option<String>,
    },
    AuthUpdated {
        signed_in: bool,
        login: Option<String>,
        connection_state: String,
    },
    DeviceListUnavailable {},
    DevicesUpdated {
        devices: Vec<PublicConnectedDevice>,
        sessions: Vec<ProjectedRemoteSession>,
    },
    GenUiPublished {
        conversation_id: String,
        card_id: String,
        payload_json: String,
        fallback_text: String,
    },
    MiniAppUpdated {
        conversation_id: String,
        app_id: String,
        title: String,
        description: String,
        kind: String,
        source_revision: i64,
        candidate_revision: i64,
        phase: String,
        repair_attempt: i64,
        detail: Option<String>,
        saved: bool,
        can_revert: bool,
    },
    ImMessageReceived {
        thread_id: String,
        message_id: String,
        seq: i64,
        client_msg_id: String,
        sender_user_id: String,
        body: String,
        reply_to_id: Option<String>,
        delivery_status: String,
        created_at: i64,
    },
}

struct HubState {
    next_seq: u64,
    events: VecDeque<SequencedEvent>,
}

pub struct EventHub {
    state: Mutex<HubState>,
    notify: Notify,
}

impl EventHub {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(HubState {
                next_seq: 1,
                events: VecDeque::with_capacity(256),
            }),
            notify: Notify::new(),
        }
    }

    pub fn push(&self, event: NativeEvent) -> u64 {
        let seq = {
            let mut guard = self.state.lock().expect("event hub mutex poisoned");
            let seq = guard.next_seq;
            guard.next_seq += 1;
            if guard.events.len() >= MAX_BUFFERED_EVENTS {
                guard.events.pop_front();
            }
            guard.events.push_back(SequencedEvent { seq, event });
            seq
        };
        self.notify.notify_waiters();
        seq
    }

    pub fn latest_seq(&self) -> u64 {
        let guard = self.state.lock().expect("event hub mutex poisoned");
        guard.next_seq.saturating_sub(1)
    }

    fn drain_after(&self, after_seq: u64) -> Vec<SequencedEvent> {
        let guard = self.state.lock().expect("event hub mutex poisoned");
        guard
            .events
            .iter()
            .filter(|e| e.seq > after_seq)
            .cloned()
            .collect()
    }

    pub async fn next_events(&self, after_seq: u64, timeout: Duration) -> Vec<SequencedEvent> {
        let immediate = self.drain_after(after_seq);
        if !immediate.is_empty() {
            return immediate;
        }
        let notified = self.notify.notified();
        let after_register = self.drain_after(after_seq);
        if !after_register.is_empty() {
            return after_register;
        }
        let _ = tokio::time::timeout(timeout, notified).await;
        self.drain_after(after_seq)
    }
}

impl Default for EventHub {
    fn default() -> Self {
        Self::new()
    }
}
