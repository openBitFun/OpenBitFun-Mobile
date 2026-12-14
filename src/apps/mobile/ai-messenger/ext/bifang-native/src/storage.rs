//! Local SQLite persistence for Bifang memories, conversation-to-session mapping,
//! non-secret model settings, and published artifacts.

use crate::config::StoredModelSettings;
use crate::remote::account::PersistedAccountMeta;
use anyhow::{Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredMemory {
    pub id: String,
    pub scope: String,
    pub text: String,
    pub source: String,
    pub created_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredArtifact {
    pub id: String,
    pub task_id: Option<String>,
    pub conversation_id: String,
    pub title: String,
    pub body: String,
    pub revision: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteJournalEntry {
    pub invocation_id: String,
    pub device_id: String,
    pub session_id: Option<String>,
    pub command_name: String,
    pub status: String,
    pub result_json: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredImThread {
    pub thread_id: String,
    pub peer_user_id: String,
    pub peer_login: String,
    pub peer_display_name: String,
    pub last_seq: i64,
    pub read_seq: i64,
    pub unread_count: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredImMessage {
    pub message_id: String,
    pub thread_id: String,
    pub seq: i64,
    pub client_msg_id: String,
    pub sender_user_id: String,
    pub body: String,
    pub reply_to_id: Option<String>,
    pub delivery_status: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredImOutbox {
    pub client_msg_id: String,
    pub thread_id: String,
    pub body: String,
    pub reply_to_id: Option<String>,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub created_at: i64,
}

pub struct LocalStore {
    conn: Mutex<Connection>,
}

impl LocalStore {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("create db parent dir {}", parent.display()))?;
        }
        let mut conn = Connection::open(&path)
            .with_context(|| format!("open sqlite db {}", path.display()))?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                scope TEXT NOT NULL,
                text TEXT NOT NULL,
                source TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS conversation_sessions (
                conversation_id TEXT PRIMARY KEY,
                obf_session_id TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS artifacts (
                id TEXT PRIMARY KEY,
                task_id TEXT,
                conversation_id TEXT NOT NULL,
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                revision INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS device_awareness (
                device_id TEXT PRIMARY KEY,
                enabled INTEGER NOT NULL DEFAULT 1,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS remote_write_journal (
                invocation_id TEXT PRIMARY KEY,
                device_id TEXT NOT NULL,
                session_id TEXT,
                command_name TEXT NOT NULL,
                status TEXT NOT NULL,
                result_json TEXT,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS im_threads (
                thread_id TEXT PRIMARY KEY,
                peer_user_id TEXT NOT NULL,
                peer_login TEXT NOT NULL,
                peer_display_name TEXT NOT NULL,
                last_seq INTEGER NOT NULL DEFAULT 0,
                read_seq INTEGER NOT NULL DEFAULT 0,
                unread_count INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS im_messages (
                client_msg_id TEXT PRIMARY KEY,
                message_id TEXT NOT NULL UNIQUE,
                thread_id TEXT NOT NULL,
                seq INTEGER NOT NULL DEFAULT 0,
                sender_user_id TEXT NOT NULL,
                body TEXT NOT NULL,
                reply_to_id TEXT,
                delivery_status TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS im_outbox (
                client_msg_id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL,
                body TEXT NOT NULL,
                reply_to_id TEXT,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                created_at INTEGER NOT NULL
            );
            "#,
        )
        .context("initialize sqlite schema")?;
        // NULL identifies a legacy row whose original conversation is unknown.
        let migration = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let migrated: bool = migration.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('memories') WHERE name='conversation_id')",
            [], |row| row.get(0),
        )?;
        if !migrated {
            migration.execute("ALTER TABLE memories ADD COLUMN conversation_id TEXT", [])?;
        }
        let has_account: bool = migration.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('memories') WHERE name='account_id')",
            [], |row| row.get(0),
        )?;
        if !has_account {
            migration.execute("ALTER TABLE memories ADD COLUMN account_id TEXT NOT NULL DEFAULT ''", [])?;
        }
        migration.commit()?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn load_model_settings(&self) -> Result<StoredModelSettings> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'model_settings'",
                [],
                |row| row.get(0),
            )
            .optional()
            .context("query model_settings")?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(StoredModelSettings::default()),
        }
    }

    pub fn save_model_settings(&self, settings: &StoredModelSettings, now_ms: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let json = serde_json::to_string(settings)?;
        conn.execute(
            "INSERT INTO settings (key, value_json, updated_at) VALUES ('model_settings', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![json, now_ms],
        )
        .context("upsert model_settings")?;
        Ok(())
    }

    pub fn list_memories(&self, account_id: &str, conversation_id: Option<&str>) -> Result<Vec<StoredMemory>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, scope, text, source, created_at, conversation_id FROM memories
             WHERE account_id = ?1 AND (?2 IS NULL OR conversation_id = ?2 OR conversation_id = '') ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map(params![account_id, conversation_id], |row| {
            Ok(StoredMemory {
                id: row.get(0)?,
                scope: row.get(1)?,
                text: row.get(2)?,
                source: row.get(3)?,
                created_at: row.get(4)?,
                conversation_id: row.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn search_memories(&self, account_id: &str, conversation_id: &str, query: Option<&str>, scope: Option<&str>) -> Result<Vec<StoredMemory>> {
        let all = self.list_memories(account_id, Some(conversation_id))?;
        let q = query.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let sc = scope.map(|s| s.trim()).filter(|s| !s.is_empty());
        Ok(all
            .into_iter()
            .filter(|m| {
                let scope_ok = sc.is_none_or(|s| m.scope == s);
                let query_ok = q.as_ref().is_none_or(|needle| {
                    m.text.to_lowercase().contains(needle)
                        || m.source.to_lowercase().contains(needle)
                        || m.scope.to_lowercase().contains(needle)
                });
                scope_ok && query_ok
            })
            .collect())
    }

    pub fn upsert_memory(&self, account_id: &str, memory: &StoredMemory, conversation_id: Option<&str>) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO memories (id, scope, text, source, created_at, conversation_id, account_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET scope = excluded.scope, text = excluded.text, source = excluded.source,
             conversation_id = excluded.conversation_id
             WHERE memories.account_id = excluded.account_id",
            params![memory.id, memory.scope, memory.text, memory.source, memory.created_at, conversation_id, account_id],
        )
        .context("upsert memory")?;
        Ok(())
    }

    pub fn delete_memory(&self, account_id: &str, id: &str) -> Result<bool> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let affected = conn
            .execute("DELETE FROM memories WHERE id = ?1 AND account_id = ?2", params![id, account_id])
            .context("delete memory")?;
        Ok(affected > 0)
    }

    pub fn get_session_id(&self, conversation_id: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.query_row(
            "SELECT obf_session_id FROM conversation_sessions WHERE conversation_id = ?1",
            params![conversation_id],
            |row| row.get(0),
        )
        .optional()
        .context("query conversation_sessions")
    }

    pub fn set_session_id(&self, conversation_id: &str, obf_session_id: &str, now_ms: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO conversation_sessions (conversation_id, obf_session_id, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(conversation_id) DO UPDATE SET obf_session_id = excluded.obf_session_id, updated_at = excluded.updated_at",
            params![conversation_id, obf_session_id, now_ms],
        )
        .context("upsert conversation_sessions")?;
        Ok(())
    }

    pub fn list_session_mappings(&self) -> Result<Vec<(String, String)>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT conversation_id, obf_session_id FROM conversation_sessions ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn save_artifact(&self, artifact: &StoredArtifact) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO artifacts (id, task_id, conversation_id, title, body, revision, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body, revision = excluded.revision",
            params![
                artifact.id,
                artifact.task_id,
                artifact.conversation_id,
                artifact.title,
                artifact.body,
                artifact.revision,
                artifact.created_at
            ],
        )
        .context("upsert artifact")?;
        Ok(())
    }

    pub fn load_account_meta(&self) -> Result<Option<PersistedAccountMeta>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'relay_account_meta'",
                [],
                |row| row.get(0),
            )
            .optional()
            .context("query relay_account_meta")?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json).ok()),
            None => Ok(None),
        }
    }

    pub fn save_account_meta(&self, meta: &PersistedAccountMeta, now_ms: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let json = serde_json::to_string(meta)?;
        conn.execute(
            "INSERT INTO settings (key, value_json, updated_at) VALUES ('relay_account_meta', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![json, now_ms],
        )
        .context("upsert relay_account_meta")?;
        Ok(())
    }

    pub fn clear_account_meta(&self) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute("DELETE FROM settings WHERE key = 'relay_account_meta'", [])
            .context("delete relay_account_meta")?;
        Ok(())
    }

    pub fn load_relay_url(&self) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.query_row(
            "SELECT value_json FROM settings WHERE key = 'relay_url'",
            [],
            |row| row.get(0),
        )
        .optional()
        .context("query relay_url")
    }

    pub fn save_relay_url(&self, url: &str, now_ms: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO settings (key, value_json, updated_at) VALUES ('relay_url', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![url, now_ms],
        )
        .context("upsert relay_url")?;
        Ok(())
    }

    pub fn set_device_awareness(&self, device_id: &str, enabled: bool, now_ms: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO device_awareness (device_id, enabled, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(device_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at",
            params![device_id, i32::from(enabled), now_ms],
        )
        .context("upsert device_awareness")?;
        Ok(())
    }

    pub fn list_device_awareness(&self) -> Result<HashMap<String, bool>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare("SELECT device_id, enabled FROM device_awareness")?;
        let rows = stmt.query_map([], |row| {
            let id: String = row.get(0)?;
            let enabled: i32 = row.get(1)?;
            Ok((id, enabled != 0))
        })?;
        let mut out = HashMap::new();
        for item in rows {
            let (id, enabled) = item?;
            out.insert(id, enabled);
        }
        Ok(out)
    }

    pub fn upsert_write_journal(&self, entry: &WriteJournalEntry) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO remote_write_journal
             (invocation_id, device_id, session_id, command_name, status, result_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(invocation_id) DO UPDATE SET
               status = excluded.status,
               result_json = excluded.result_json,
               updated_at = excluded.updated_at",
            params![
                entry.invocation_id,
                entry.device_id,
                entry.session_id,
                entry.command_name,
                entry.status,
                entry.result_json,
                entry.updated_at
            ],
        )
        .context("upsert remote_write_journal")?;
        Ok(())
    }

    pub fn get_write_journal(&self, invocation_id: &str) -> Result<Option<WriteJournalEntry>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.query_row(
            "SELECT invocation_id, device_id, session_id, command_name, status, result_json, updated_at
             FROM remote_write_journal WHERE invocation_id = ?1",
            params![invocation_id],
            |row| {
                Ok(WriteJournalEntry {
                    invocation_id: row.get(0)?,
                    device_id: row.get(1)?,
                    session_id: row.get(2)?,
                    command_name: row.get(3)?,
                    status: row.get(4)?,
                    result_json: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            },
        )
        .optional()
        .context("query remote_write_journal")
    }

    pub fn upsert_im_thread(&self, thread: &StoredImThread) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO im_threads
             (thread_id, peer_user_id, peer_login, peer_display_name, last_seq, read_seq, unread_count, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(thread_id) DO UPDATE SET
               peer_login = excluded.peer_login,
               peer_display_name = excluded.peer_display_name,
               last_seq = MAX(im_threads.last_seq, excluded.last_seq),
               read_seq = MAX(im_threads.read_seq, excluded.read_seq),
               unread_count = excluded.unread_count,
               updated_at = MAX(im_threads.updated_at, excluded.updated_at)",
            params![
                thread.thread_id,
                thread.peer_user_id,
                thread.peer_login,
                thread.peer_display_name,
                thread.last_seq,
                thread.read_seq,
                thread.unread_count,
                thread.updated_at
            ],
        )
        .context("upsert im_threads")?;
        Ok(())
    }

    pub fn list_im_threads(&self) -> Result<Vec<StoredImThread>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT thread_id, peer_user_id, peer_login, peer_display_name, last_seq, read_seq, unread_count, updated_at
             FROM im_threads ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(StoredImThread {
                thread_id: row.get(0)?,
                peer_user_id: row.get(1)?,
                peer_login: row.get(2)?,
                peer_display_name: row.get(3)?,
                last_seq: row.get(4)?,
                read_seq: row.get(5)?,
                unread_count: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn mark_im_thread_read(&self, thread_id: &str, read_seq: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "UPDATE im_threads SET read_seq = MAX(read_seq, ?2), unread_count = 0 WHERE thread_id = ?1",
            params![thread_id, read_seq],
        )
        .context("mark im_threads read")?;
        Ok(())
    }

    pub fn upsert_im_message(&self, msg: &StoredImMessage) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO im_messages
             (client_msg_id, message_id, thread_id, seq, sender_user_id, body, reply_to_id, delivery_status, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(client_msg_id) DO UPDATE SET
               message_id = excluded.message_id,
               seq = MAX(im_messages.seq, excluded.seq),
               delivery_status = excluded.delivery_status
             WHERE im_messages.thread_id = excluded.thread_id
               AND (im_messages.delivery_status != 'delivered' OR excluded.delivery_status = 'delivered')",
            params![
                msg.client_msg_id,
                msg.message_id,
                msg.thread_id,
                msg.seq,
                msg.sender_user_id,
                msg.body,
                msg.reply_to_id,
                msg.delivery_status,
                msg.created_at
            ],
        )
        .context("upsert im_messages")?;
        Ok(())
    }

    pub fn reconcile_delivered_im_message(&self, msg: &StoredImMessage) -> Result<()> {
        self.upsert_im_message(msg)
    }

    pub fn list_im_messages(&self, thread_id: &str) -> Result<Vec<StoredImMessage>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT message_id, thread_id, seq, client_msg_id, sender_user_id, body, reply_to_id, delivery_status, created_at
             FROM im_messages WHERE thread_id = ?1
             ORDER BY CASE WHEN seq > 0 THEN 0 ELSE 1 END, seq ASC, created_at ASC",
        )?;
        let rows = stmt.query_map(params![thread_id], |row| {
            Ok(StoredImMessage {
                message_id: row.get(0)?,
                thread_id: row.get(1)?,
                seq: row.get(2)?,
                client_msg_id: row.get(3)?,
                sender_user_id: row.get(4)?,
                body: row.get(5)?,
                reply_to_id: row.get(6)?,
                delivery_status: row.get(7)?,
                created_at: row.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn enqueue_im_outbox(&self, item: &StoredImOutbox) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT OR IGNORE INTO im_outbox
             (client_msg_id, thread_id, body, reply_to_id, attempts, last_error, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                item.client_msg_id,
                item.thread_id,
                item.body,
                item.reply_to_id,
                item.attempts,
                item.last_error,
                item.created_at
            ],
        )
        .context("enqueue im_outbox")?;
        Ok(())
    }

    pub fn record_outbox_attempt(&self, client_msg_id: &str, error: &str) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "UPDATE im_outbox SET attempts = attempts + 1, last_error = ?2 WHERE client_msg_id = ?1",
            params![client_msg_id, error],
        )
        .context("update im_outbox attempt")?;
        Ok(())
    }

    pub fn remove_im_outbox(&self, client_msg_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "DELETE FROM im_outbox WHERE client_msg_id = ?1",
            params![client_msg_id],
        )
        .context("delete im_outbox")?;
        Ok(())
    }

    pub fn list_im_outbox(&self) -> Result<Vec<StoredImOutbox>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT client_msg_id, thread_id, body, reply_to_id, attempts, last_error, created_at
             FROM im_outbox ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(StoredImOutbox {
                client_msg_id: row.get(0)?,
                thread_id: row.get(1)?,
                body: row.get(2)?,
                reply_to_id: row.get(3)?,
                attempts: row.get(4)?,
                last_error: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }
}

#[test]
fn im_receipt_survives_a_stale_queue_record() -> Result<()> {
    let store = LocalStore::open(":memory:")?;
    let mut row = StoredImMessage {
        message_id: "local".into(), thread_id: "peer".into(), seq: 0,
        client_msg_id: "client".into(), sender_user_id: "me".into(),
        body: "hello".into(), reply_to_id: None, created_at: 1,
        delivery_status: "queued_offline".into(),
    };
    store.upsert_im_message(&row)?;
    let queued = row.clone();
    row.message_id = "server".into();
    row.seq = 5;
    row.delivery_status = "delivered".into();
    store.reconcile_delivered_im_message(&row)?;
    store.upsert_im_message(&queued)?;
    assert_eq!(store.list_im_messages("peer")?, vec![row]);
    Ok(())
}
