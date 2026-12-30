//! Short, display-only IM history. The session binding never leaves Rust.
//! Only confirmed rows from the server are eligible, never drafts or outbox entries.
use super::{CachedPreview, CommunityClient, InnerState, SecretStore, is_hex32, now_ms};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

const KEY: &str = "community.inbox.v1";
const MAX_AGE: i64 = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES: usize = 1536 * 1024;
const MAX_DMS: usize = 16;
const PHOTO_BUDGET: usize = 160 * 1024;

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Cache {
    session_tag: String,
    saved_at: i64,
    pub(super) data: Inbox,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Inbox {
    current_user_id: String,
    current_user_name: String,
    names: BTreeMap<String, String>,
    #[serde(default)]
    avatar_versions: BTreeMap<String, String>,
    #[serde(default)]
    avatars: BTreeMap<String, String>,
    index: Vec<Entry>,
    messages: BTreeMap<String, Vec<Row>>,
    lobby_agent_messages: Vec<Row>,
    #[serde(default)]
    dm_agent_messages: Vec<Row>,
}

#[derive(PartialEq, Serialize, Deserialize)]
struct Entry {
    space: String,
    newest: u64,
    read: u64,
    #[serde(default)]
    time: i64,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    id: String,
    space: String,
    seq: f64,
    sender_id: String,
    time: String,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ex: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reply_to: Option<String>,
}

fn is_chat(space: &str) -> bool {
    space == "lobby" || (space.starts_with("dm:") && (4..=96).contains(&space.len()))
}

fn rows(values: &[Value], space: &str) -> Vec<Row> {
    values
        .iter()
        .filter_map(|v| serde_json::from_value::<Row>(v.clone()).ok())
        .filter(|r| r.space == space && !r.id.is_empty() && !r.id.starts_with("optimistic:"))
        .collect()
}

// Keep a contiguous tail rather than truncating individual messages.
fn limit(rows: &mut Vec<Row>, lobby: bool) {
    let (count, bytes) = if lobby {
        (60, 128 * 1024)
    } else {
        (24, 48 * 1024)
    };
    let mut used = 0;
    let keep = rows
        .iter()
        .rev()
        .take(count)
        .take_while(|r| {
            used += r.text.len() + r.ex.as_ref().map_or(0, String::len) + 192;
            used <= bytes
        })
        .count();
    rows.drain(..rows.len() - keep);
}

impl Cache {
    pub(super) fn load(store: &dyn SecretStore, base: &str, cookie: &str) -> Self {
        let Ok(Some(raw)) = store.get(KEY) else {
            return Self::default();
        };
        if raw.len() <= MAX_BYTES
            && let Ok(cache) = serde_json::from_str::<Self>(&raw)
            && (0..MAX_AGE).contains(&now_ms().saturating_sub(cache.saved_at))
            && cache.session_tag == CachedPreview::tag(base, cookie)
            && !cache.data.current_user_id.is_empty()
            && cache
                .data
                .messages
                .iter()
                .all(|(space, rows)| is_chat(space) && rows.iter().all(|r| r.space == *space))
        {
            return cache;
        }
        let _ = store.delete(KEY);
        Self::default()
    }

    pub(super) fn clear(&mut self, store: &dyn SecretStore) -> anyhow::Result<()> {
        *self = Self::default();
        store.delete(KEY)
    }

    pub(super) fn visible(&self) -> Option<&Inbox> {
        (!self.data.current_user_id.is_empty()).then_some(&self.data)
    }

    pub(super) fn save(&mut self, store: &dyn SecretStore, base: &str, cookie: &str) {
        if self.data.current_user_id.is_empty() {
            return;
        }
        self.session_tag = CachedPreview::tag(base, cookie);
        self.saved_at = now_ms();
        if let Ok(raw) = serde_json::to_string(self) {
            if raw.len() <= MAX_BYTES {
                let _ = store.set(KEY, &raw);
            } else {
                let _ = store.delete(KEY);
            }
        }
    }
}

impl Inbox {
    pub(super) fn snapshot(&mut self, snap: &Value) -> bool {
        let id = snap["currentUserId"].as_str().unwrap_or_default();
        if id.is_empty() {
            return false;
        }
        if !self.current_user_id.is_empty() && self.current_user_id != id {
            *self = Self::default();
        }
        let name = snap["currentUserName"].as_str().unwrap_or(id);
        let names: BTreeMap<_, _> = snap["users"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|u| u["removed"] != true)
            .filter_map(|u| Some((u["id"].as_str()?.to_owned(), u["name"].as_str()?.to_owned())))
            .take(256)
            .collect();
        let versions = snap["users"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|user| {
                let id = user["id"].as_str()?;
                let version = user["avatarVersion"].as_str()?;
                (names.contains_key(id) && is_hex32(version))
                    .then(|| (id.to_owned(), version.to_owned()))
            })
            .collect();
        let mut agents = rows(
            snap["lobbyAgentMessages"]
                .as_array()
                .map_or(&[], Vec::as_slice),
            "lobby",
        );
        limit(&mut agents, true);
        let mut dm_agents: Vec<Row> = snap["dmAgentMessages"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| serde_json::from_value::<Row>(m.clone()).ok())
            .filter(|r| r.space.strip_prefix("dm:").is_some_and(|peer| names.contains_key(peer)))
            .collect();
        limit(&mut dm_agents, false);
        let mut changed = self.current_user_id != id
            || self.current_user_name != name
            || self.names != names
            || self.avatar_versions != versions
            || self.lobby_agent_messages != agents
            || self.dm_agent_messages != dm_agents;
        for u in snap["users"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|u| u["removed"] == true)
        {
            if let Some(uid) = u["id"].as_str() {
                let sp = format!("dm:{uid}");
                changed |= self.messages.remove(&sp).is_some();
                let count = self.index.len();
                self.index.retain(|item| item.space != sp);
                changed |= count != self.index.len();
            }
        }
        self.current_user_id = id.to_owned();
        self.current_user_name = name.to_owned();
        self.names = names;
        self.avatar_versions = versions;
        self.lobby_agent_messages = agents;
        self.dm_agent_messages = dm_agents;
        changed
    }

    pub(super) fn index(&mut self, items: &[Value]) -> bool {
        let mut index: Vec<_> = items
            .iter()
            .filter_map(|v| serde_json::from_value::<Entry>(v.clone()).ok())
            .filter(|e| is_chat(&e.space) && e.newest > 0)
            .collect();
        index.sort_by_key(|e| (e.space != "lobby", std::cmp::Reverse(e.time)));
        index.truncate(128);
        if self.index == index {
            return false;
        }
        self.index = index;
        true
    }

    pub(super) fn history(&mut self, space: &str, values: &[Value], incremental: bool) -> bool {
        if !is_chat(space) || (incremental && values.is_empty()) {
            return false;
        }
        let incoming = rows(values, space);
        let mut next = Vec::new();
        if incremental {
            next = self.messages.get(space).cloned().unwrap_or_default();
            next.retain(|old| !incoming.iter().any(|r| r.id == old.id));
        }
        next.extend(incoming);
        next.sort_by(|a, b| a.seq.total_cmp(&b.seq));
        limit(&mut next, space == "lobby");
        if next.is_empty() {
            return self.messages.remove(space).is_some();
        }
        if self.messages.get(space) == Some(&next) {
            return false;
        }
        self.messages.insert(space.to_owned(), next);
        if self.messages.keys().filter(|s| *s != "lobby").count() > MAX_DMS {
            let oldest = self
                .messages
                .iter()
                .filter(|(s, _)| *s != "lobby")
                .min_by_key(|(_, items)| items.last().map(|m| &m.time))
                .map(|(key, _)| key.clone());
            if let Some(key) = oldest {
                self.messages.remove(&key);
            }
        }
        true
    }

    pub(super) fn read(&mut self, space: &str, seq: u64) -> bool {
        let Some(item) = self.index.iter_mut().find(|e| e.space == space) else {
            return false;
        };
        if item.read >= seq {
            return false;
        }
        item.newest = item.newest.max(seq);
        item.read = seq;
        true
    }

    pub(super) fn revoke(&mut self, space: &str, id: &str) -> bool {
        let Some(items) = self.messages.get_mut(space) else {
            return false;
        };
        let count = items.len();
        items.retain(|row| row.id != id);
        items.len() != count
    }
}

impl InnerState {
    // Use only small, version-matched portraits for recent DM rows. A change
    // in the roster or the index drops unused versions on the next save.
    pub(super) fn refresh_inbox_avatars(&mut self) -> bool {
        let data = &mut self.inbox.data;
        let mut budget = PHOTO_BUDGET;
        let mut avatars = BTreeMap::new();
        for id in data
            .index
            .iter()
            .filter_map(|e| e.space.strip_prefix("dm:"))
            .take(MAX_DMS)
        {
            let Some(version) = data.avatar_versions.get(id) else {
                continue;
            };
            if avatars.contains_key(version) {
                continue;
            }
            let Some(uri) = self
                .avatar_cache
                .get(version)
                .or_else(|| data.avatars.get(version))
            else {
                continue;
            };
            if uri.len() <= budget && uri.starts_with("data:image/") {
                avatars.insert(version.clone(), uri.clone());
                budget -= uri.len();
            }
        }
        if data.avatars == avatars {
            return false;
        }
        data.avatars = avatars;
        true
    }
}

impl CommunityClient {
    // The same lock serializes saves with logout. A late response from a
    // replaced session must not repopulate the new account's cache.
    pub(super) fn update_inbox(
        &self,
        base: &str,
        cookie: &str,
        edit: impl FnOnce(&mut Inbox) -> bool,
    ) {
        let mut st = self.state.lock().unwrap();
        if st.matches_session(base, cookie) && edit(&mut st.inbox.data) {
            st.refresh_inbox_avatars();
            st.inbox.save(self.secrets.as_ref(), base, cookie);
        }
    }

    pub fn clear_inbox(&self) -> Result<(), String> {
        let mut st = self.state.lock().unwrap();
        st.inbox
            .clear(self.secrets.as_ref())
            .map_err(|_| "清除本地消息缓存失败".to_owned())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::community::DEFAULT_COMMUNITY_URL;
    use crate::secret_store::SandboxSecretStore;
    use serde_json::json;
    use std::sync::Arc;

    const BASE: &str = DEFAULT_COMMUNITY_URL;
    const LOGIN: &str = "obf_session=first";

    fn status(client: &CommunityClient) -> Value {
        serde_json::from_str(&client.status_json().unwrap()).unwrap()
    }

    fn msg(space: &str, seq: u64) -> Value {
        json!({"id": format!("im-{seq}"), "space": space, "seq":seq, "text":"示例消息",
            "senderId":"peer", "time":"2026-12-26T10:00:00Z", "unrelated": "omit"})
    }

    fn roster() -> Value {
        json!({"currentUserId":"me", "currentUserName":"小屿", "developer":true,
            "users":[{"id":"peer","name":"木棉","online":true,"role":"admin"}],
            "lobbyAgentMessages":[{ "kind": "agent", "space":"lobby","seq":1.5,"senderId":"bot",
                "id":"agent","time":"2026-12-26T10:00:01Z","text":"**整理完成**","replyTo":"im-1" }],
            "dmAgentMessages":[{"kind":"agent","space":"dm:peer","seq":0,"senderId":"peer",
                "id":"assistant","time":"2026-12-26T10:00:03Z","text":"收到"}],
            "jobs":[{"reason":"omit"}]})
    }

    #[test]
    fn restart_without_network_restores_history_and_unread_but_no_privileges() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(SandboxSecretStore::open(dir.path()).unwrap());
        let c = CommunityClient::new(store.clone());
        c.persist_session(BASE, "obf_session", "first", None)
            .unwrap();
        // Responses can arrive before /api/state. Only persist when the owner is known.
        c.update_inbox(BASE, LOGIN, |d| {
            d.history("dm:peer", &[msg("dm:peer", 5)], false)
        });
        c.update_inbox(BASE, LOGIN, |d| {
            d.index(&[json!({"space":"dm:peer","newest":5,"read":3,"time":1234})])
        });
        assert!(store.get(KEY).unwrap().is_none());
        c.update_inbox(BASE, LOGIN, |d| d.snapshot(&roster()));
        drop(c);
        let restored = CommunityClient::new(store.clone());
        let state = status(&restored);
        let cache = &state["cachedInbox"];
        assert_eq!(cache["names"]["peer"], "木棉");
        assert_eq!(cache["messages"]["dm:peer"][0]["text"], "示例消息");
        assert_eq!(cache["index"][0]["read"], 3);
        assert_eq!(cache["lobbyAgentMessages"][0]["replyTo"], "im-1");
        assert_eq!(cache["dmAgentMessages"][0]["space"], "dm:peer");
        for field in [
            "developer",
            "online",
            "omit",
            "admin",
            "first",
            "session_tag",
        ] {
            assert!(!cache.to_string().contains(field));
        }
        restored.update_inbox(BASE, LOGIN, |d| d.read("dm:peer", 5));
        restored.update_inbox(BASE, LOGIN, |d| d.revoke("dm:peer", "im-5"));
        let latest = status(&CommunityClient::new(store.clone()));
        assert_eq!(latest["cachedInbox"]["index"][0]["read"], 5);
        assert_eq!(
            latest["cachedInbox"]["messages"]["dm:peer"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
        restored.clear_inbox().unwrap();
        assert!(store.get(KEY).unwrap().is_none());
        assert_eq!(status(&CommunityClient::new(store))["connected"], true);
    }

    #[test]
    fn account_switch_expiry_and_invalid_cache_do_not_expose_an_old_inbox() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(SandboxSecretStore::open(dir.path()).unwrap());
        let c = CommunityClient::new(store.clone());
        c.persist_session(BASE, "obf_session", "first", None)
            .unwrap();
        c.update_inbox(BASE, LOGIN, |d| d.snapshot(&roster()));
        let raw = store.get(KEY).unwrap().unwrap();
        let mut expired: Cache = serde_json::from_str(&raw).unwrap();
        expired.saved_at -= MAX_AGE;
        for bad in [
            "broken".to_string(),
            serde_json::to_string(&expired).unwrap(),
        ] {
            store.set(KEY, &bad).unwrap();
            let state = status(&CommunityClient::new(store.clone()));
            assert!(state["cachedInbox"].is_null());
            assert_eq!(state["connected"], true);
        }
        store.set(KEY, &raw).unwrap();
        assert!(
            Cache::load(store.as_ref(), "https://other.example", LOGIN)
                .visible()
                .is_none()
        );
        c.persist_session(BASE, "obf_session", "second", None)
            .unwrap();
        c.update_inbox(BASE, LOGIN, |d| d.snapshot(&roster()));
        assert!(store.get(KEY).unwrap().is_none());
        store.set(KEY, &raw).unwrap();
        assert!(status(&CommunityClient::new(store.clone()))["cachedInbox"].is_null());
        c.update_inbox(BASE, "obf_session=second", |d| d.snapshot(&roster()));
        assert!(store.get(KEY).unwrap().is_some());
        c.clear_session(None);
        assert!(store.get(KEY).unwrap().is_none());
    }

    #[test]
    fn caches_only_small_current_portraits_for_active_dms() {
        let mut st = InnerState::default();
        let mut snap = roster();
        let version = "a".repeat(32);
        snap["users"][0]["avatarVersion"] = json!(version);
        st.inbox.data.snapshot(&snap);
        let small = "data:image/png;base64,AAAA".to_owned();
        st.avatar_cache.insert(version.clone(), small.clone());
        assert!(!st.refresh_inbox_avatars());
        st.inbox
            .data
            .index(&[json!({"space":"dm:peer","newest":1,"read":0})]);
        assert!(st.refresh_inbox_avatars());
        assert_eq!(st.inbox.data.avatars[&version], small);
        st.avatar_cache.clear();
        assert!(!st.refresh_inbox_avatars());
        snap["users"][0]["avatarVersion"] = json!("b".repeat(32));
        st.avatar_cache.insert(
            "b".repeat(32),
            format!("data:image/png;base64,{}", "A".repeat(PHOTO_BUDGET)),
        );
        st.inbox.data.snapshot(&snap);
        assert!(st.refresh_inbox_avatars());
        assert!(st.inbox.data.avatars.is_empty());
    }

    #[test]
    fn history_is_bounded_deduplicated_and_replaced_after_reconnect() {
        let mut d = Inbox::default();
        let history: Vec<_> = (1..=100).map(|seq| msg("lobby", seq)).collect();
        assert!(d.history("lobby", &history, false));
        assert_eq!(d.messages["lobby"].len(), 60);
        assert_eq!(d.messages["lobby"][0].id, "im-41");
        assert!(!d.history("lobby", &history, false));
        d.history("lobby", &[msg("lobby", 100), msg("lobby", 101)], true);
        assert_eq!(d.messages["lobby"].len(), 60);
        assert_eq!(d.messages["lobby"][0].id, "im-42");
        let mut local = msg("lobby", 102);
        local["id"] = json!("optimistic:local-1");
        d.history("lobby", &[local, msg("lobby", 3)], false);
        assert_eq!(d.messages["lobby"].len(), 1);
        assert_eq!(d.messages["lobby"][0].id, "im-3");
        assert!(!d.history("issue-1", &[msg("issue-1", 2)], false));
        for i in 0..32 {
            let key = format!("dm:{i}");
            d.history(&key, &[msg(&key, 1)], false);
        }
        assert_eq!(d.messages.len(), MAX_DMS + 1);
        assert!(d.history("lobby", &[], false));
        assert!(!d.messages.contains_key("lobby"));
    }
}
