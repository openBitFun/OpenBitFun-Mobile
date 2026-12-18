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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredMiniApp {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub description: String,
    pub source: String,
    pub source_revision: i64,
    pub prev_source: Option<String>,
    pub state_json: String,
    pub state_revision: i64,
    pub saved: bool,
    pub saved_order: i64,
    pub pinned_to_now: bool,
    pub hide_cover_preview: bool,
    #[serde(default)]
    pub share_now_digest: bool,
    pub thumbnail_path: Option<String>,
    pub conversation_id: Option<String>,
    pub message_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub last_opened_at: Option<i64>,
    #[serde(default = "default_ready_status")]
    pub status: String,
    #[serde(default)]
    pub status_detail: Option<String>,
    #[serde(default)]
    pub candidate_source: Option<String>,
    #[serde(default)]
    pub candidate_base_source: Option<String>,
    #[serde(default)]
    pub candidate_revision: i64,
    #[serde(default)]
    pub repair_attempts: i64,
    #[serde(default = "default_empty_array")]
    pub repair_error_keys: String,
}

fn default_ready_status() -> String {
    "ready".to_string()
}

fn default_empty_array() -> String {
    "[]".to_string()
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

            CREATE TABLE IF NOT EXISTS miniapps (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT '',
                source_revision INTEGER NOT NULL DEFAULT 1,
                prev_source TEXT,
                state_json TEXT NOT NULL DEFAULT '{}',
                state_revision INTEGER NOT NULL DEFAULT 0,
                saved INTEGER NOT NULL DEFAULT 0,
                saved_order INTEGER NOT NULL DEFAULT 0,
                pinned_to_now INTEGER NOT NULL DEFAULT 0,
                hide_cover_preview INTEGER NOT NULL DEFAULT 0,
                thumbnail_path TEXT,
                conversation_id TEXT,
                message_id TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                last_opened_at INTEGER,
                status TEXT NOT NULL DEFAULT 'ready',
                status_detail TEXT,
                candidate_source TEXT,
                candidate_base_source TEXT,
                candidate_revision INTEGER NOT NULL DEFAULT 0,
                repair_attempts INTEGER NOT NULL DEFAULT 0,
                repair_error_keys TEXT NOT NULL DEFAULT '[]'
            );

            CREATE TABLE IF NOT EXISTS miniapp_kv (
                app_id TEXT NOT NULL,
                key TEXT NOT NULL,
                value_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (app_id, key)
            );

            CREATE TABLE IF NOT EXISTS miniapp_image_cache (
                query TEXT PRIMARY KEY,
                images_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS miniapp_calendar_receipts (
                app_id TEXT NOT NULL,
                params_json TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                PRIMARY KEY (app_id, params_json)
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
        for (col, ddl) in [
            ("status", "ALTER TABLE miniapps ADD COLUMN status TEXT NOT NULL DEFAULT 'ready'"),
            ("status_detail", "ALTER TABLE miniapps ADD COLUMN status_detail TEXT"),
            ("candidate_source", "ALTER TABLE miniapps ADD COLUMN candidate_source TEXT"),
            ("candidate_base_source", "ALTER TABLE miniapps ADD COLUMN candidate_base_source TEXT"),
            ("candidate_revision", "ALTER TABLE miniapps ADD COLUMN candidate_revision INTEGER NOT NULL DEFAULT 0"),
            ("repair_attempts", "ALTER TABLE miniapps ADD COLUMN repair_attempts INTEGER NOT NULL DEFAULT 0"),
            ("repair_error_keys", "ALTER TABLE miniapps ADD COLUMN repair_error_keys TEXT NOT NULL DEFAULT '[]'"),
            ("share_now_digest", "ALTER TABLE miniapps ADD COLUMN share_now_digest INTEGER NOT NULL DEFAULT 0"),
        ] {
            let exists: bool = migration.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('miniapps') WHERE name=?1)",
                params![col],
                |row| row.get(0),
            )?;
            if !exists {
                migration.execute(ddl, [])?;
            }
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

    fn read_miniapp_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredMiniApp> {
        Ok(StoredMiniApp {
            id: row.get(0)?,
            kind: row.get(1)?,
            title: row.get(2)?,
            description: row.get(3)?,
            source: row.get(4)?,
            source_revision: row.get(5)?,
            prev_source: row.get(6)?,
            state_json: row.get(7)?,
            state_revision: row.get(8)?,
            saved: row.get::<_, i64>(9)? != 0,
            saved_order: row.get(10)?,
            pinned_to_now: row.get::<_, i64>(11)? != 0,
            hide_cover_preview: row.get::<_, i64>(12)? != 0,
            thumbnail_path: row.get(13)?,
            conversation_id: row.get(14)?,
            message_id: row.get(15)?,
            created_at: row.get(16)?,
            updated_at: row.get(17)?,
            last_opened_at: row.get(18)?,
            status: row.get(19)?,
            status_detail: row.get(20)?,
            candidate_source: row.get(21)?,
            candidate_base_source: row.get(22)?,
            candidate_revision: row.get(23)?,
            repair_attempts: row.get(24)?,
            repair_error_keys: row.get(25)?,
            share_now_digest: row.get::<_, i64>(26)? != 0,
        })
    }

    const MINIAPP_COLS: &'static str =
        "id, kind, title, description, source, source_revision, prev_source,
         state_json, state_revision, saved, saved_order, pinned_to_now,
         hide_cover_preview, thumbnail_path, conversation_id, message_id,
         created_at, updated_at, last_opened_at,
         status, status_detail, candidate_source, candidate_base_source,
         candidate_revision, repair_attempts, repair_error_keys, share_now_digest";

    pub fn list_miniapps(&self) -> Result<Vec<StoredMiniApp>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let sql = format!(
            "SELECT {} FROM miniapps ORDER BY saved DESC, saved_order DESC, updated_at DESC",
            Self::MINIAPP_COLS
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], Self::read_miniapp_row)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_miniapp(&self, id: &str) -> Result<Option<StoredMiniApp>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let sql = format!("SELECT {} FROM miniapps WHERE id = ?1", Self::MINIAPP_COLS);
        conn.query_row(&sql, params![id], Self::read_miniapp_row)
            .optional()
            .context("query miniapp")
    }

    #[allow(dead_code)]
    pub fn upsert_miniapp(&self, app: &StoredMiniApp) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO miniapps
             (id, kind, title, description, source, source_revision, prev_source,
              state_json, state_revision, saved, saved_order, pinned_to_now,
              hide_cover_preview, thumbnail_path, conversation_id, message_id,
              created_at, updated_at, last_opened_at,
              status, status_detail, candidate_source, candidate_base_source,
              candidate_revision, repair_attempts, repair_error_keys, share_now_digest)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27)
             ON CONFLICT(id) DO UPDATE SET
               kind = excluded.kind,
               title = excluded.title,
               description = excluded.description,
               source = excluded.source,
               source_revision = excluded.source_revision,
               prev_source = excluded.prev_source,
               state_json = excluded.state_json,
               state_revision = excluded.state_revision,
               saved = excluded.saved,
               saved_order = excluded.saved_order,
               pinned_to_now = excluded.pinned_to_now,
               hide_cover_preview = excluded.hide_cover_preview,
               thumbnail_path = excluded.thumbnail_path,
               conversation_id = excluded.conversation_id,
               message_id = excluded.message_id,
               updated_at = excluded.updated_at,
               last_opened_at = COALESCE(excluded.last_opened_at, miniapps.last_opened_at),
               status = excluded.status,
               status_detail = excluded.status_detail,
               candidate_source = excluded.candidate_source,
               candidate_base_source = excluded.candidate_base_source,
               candidate_revision = excluded.candidate_revision,
               repair_attempts = excluded.repair_attempts,
               repair_error_keys = excluded.repair_error_keys,
               share_now_digest = excluded.share_now_digest",
            params![
                app.id,
                app.kind,
                app.title,
                app.description,
                app.source,
                app.source_revision,
                app.prev_source,
                app.state_json,
                app.state_revision,
                i64::from(app.saved),
                app.saved_order,
                i64::from(app.pinned_to_now),
                i64::from(app.hide_cover_preview),
                app.thumbnail_path,
                app.conversation_id,
                app.message_id,
                app.created_at,
                app.updated_at,
                app.last_opened_at,
                app.status,
                app.status_detail,
                app.candidate_source,
                app.candidate_base_source,
                app.candidate_revision,
                app.repair_attempts,
                app.repair_error_keys,
                i64::from(app.share_now_digest),
            ],
        )
        .context("upsert miniapp")?;
        Ok(())
    }

    fn ensure_builtin_row_tx(tx: &rusqlite::Transaction<'_>, id: &str, now_ms: i64) -> Result<()> {
        if id.starts_with("builtin-") {
            tx.execute(
                "INSERT OR IGNORE INTO miniapps
                 (id, kind, title, description, source, source_revision, state_json, state_revision,
                  saved, saved_order, pinned_to_now, hide_cover_preview, created_at, updated_at)
                 VALUES (?1, 'builtin', ?1, '', '', 1, '{}', 0, 1, ?2, 0, 0, ?2, ?2)",
                params![id, now_ms],
            )
            .context("seed builtin miniapp row")?;
        }
        Ok(())
    }

    pub fn set_miniapp_saved(&self, id: &str, saved: bool, now_ms: i64) -> Result<Option<StoredMiniApp>> {
        {
            let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            Self::ensure_builtin_row_tx(&tx, id, now_ms)?;
            let next_order: i64 = if saved {
                tx.query_row("SELECT COALESCE(MAX(saved_order), 0) + 1 FROM miniapps", [], |r| r.get(0))?
            } else {
                0
            };
            tx.execute(
                "UPDATE miniapps SET saved = ?2, saved_order = CASE WHEN ?2 = 1 THEN ?3 ELSE 0 END, updated_at = ?4 WHERE id = ?1",
                params![id, i64::from(saved), next_order, now_ms],
            )
            .context("update miniapp saved")?;
            tx.commit()?;
        }
        self.get_miniapp(id)
    }

    pub fn set_miniapp_pinned(&self, id: &str, pinned: bool, now_ms: i64) -> Result<Option<StoredMiniApp>> {
        {
            let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            Self::ensure_builtin_row_tx(&tx, id, now_ms)?;
            tx.execute(
                "UPDATE miniapps SET pinned_to_now = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, i64::from(pinned), now_ms],
            )
            .context("update miniapp pinned")?;
            tx.commit()?;
        }
        self.get_miniapp(id)
    }

    pub fn set_miniapp_hide_cover_preview(
        &self,
        id: &str,
        hide: bool,
        now_ms: i64,
    ) -> Result<Option<StoredMiniApp>> {
        {
            let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            Self::ensure_builtin_row_tx(&tx, id, now_ms)?;
            tx.execute(
                "UPDATE miniapps SET hide_cover_preview = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, i64::from(hide), now_ms],
            )
            .context("update miniapp hide_cover_preview")?;
            tx.commit()?;
        }
        self.get_miniapp(id)
    }

    pub fn set_miniapp_share_now_digest(
        &self,
        id: &str,
        enabled: bool,
        now_ms: i64,
    ) -> Result<Option<StoredMiniApp>> {
        {
            let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            Self::ensure_builtin_row_tx(&tx, id, now_ms)?;
            tx.execute(
                "UPDATE miniapps SET share_now_digest = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, i64::from(enabled), now_ms],
            )
            .context("update miniapp share_now_digest")?;
            tx.commit()?;
        }
        self.get_miniapp(id)
    }

    pub fn list_miniapp_calendar_receipts(&self, app_id: &str) -> Result<Vec<String>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT params_json FROM miniapp_calendar_receipts WHERE app_id = ?1 ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map(params![app_id], |row| row.get(0))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn save_miniapp_calendar_receipt(
        &self,
        app_id: &str,
        params_json: &str,
        now_ms: i64,
    ) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT OR IGNORE INTO miniapp_calendar_receipts (app_id, params_json, created_at)
             VALUES (?1, ?2, ?3)",
            params![app_id, params_json, now_ms],
        )
        .context("insert miniapp calendar receipt")?;
        Ok(())
    }

    pub fn get_cached_image_search(&self, query: &str) -> Result<Option<Vec<String>>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let raw: Option<String> = conn
            .query_row(
                "SELECT images_json FROM miniapp_image_cache WHERE query = ?1",
                params![query],
                |row| row.get(0),
            )
            .optional()
            .context("query miniapp_image_cache")?;
        Ok(raw.and_then(|json| serde_json::from_str::<Vec<String>>(&json).ok()))
    }

    pub fn put_cached_image_search(
        &self,
        query: &str,
        images: &[String],
        now_ms: i64,
    ) -> Result<()> {
        let images_json = serde_json::to_string(images)?;
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO miniapp_image_cache (query, images_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(query) DO UPDATE SET
               images_json = excluded.images_json,
               updated_at = excluded.updated_at",
            params![query, images_json, now_ms],
        )
        .context("upsert miniapp_image_cache")?;
        conn.execute(
            "DELETE FROM miniapp_image_cache
             WHERE query NOT IN (
               SELECT query FROM miniapp_image_cache ORDER BY updated_at DESC LIMIT 120
             )",
            [],
        )
        .context("prune miniapp_image_cache")?;
        Ok(())
    }

    pub fn mark_miniapp_opened(&self, id: &str, now_ms: i64) -> Result<()> {
        let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        Self::ensure_builtin_row_tx(&tx, id, now_ms)?;
        tx.execute(
            "UPDATE miniapps SET last_opened_at = ?2, updated_at = ?2 WHERE id = ?1",
            params![id, now_ms],
        )
        .context("mark miniapp opened")?;
        tx.commit()?;
        Ok(())
    }

    pub fn reset_miniapp_data(&self, id: &str, now_ms: i64) -> Result<()> {
        let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute(
            "UPDATE miniapps SET state_json = '{}', state_revision = state_revision + 1, updated_at = ?2 WHERE id = ?1",
            params![id, now_ms],
        )
        .context("reset miniapp state")?;
        tx.execute(
            "DELETE FROM miniapp_kv WHERE app_id = ?1",
            params![id],
        )
        .context("reset miniapp kv")?;
        tx.commit()?;
        Ok(())
    }

    pub fn detach_conversation_miniapps(&self, conversation_id: &str, now_ms: i64) -> Result<()> {
        let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute(
            "UPDATE miniapps SET conversation_id = NULL, updated_at = ?2 WHERE conversation_id = ?1 AND saved = 1",
            params![conversation_id, now_ms],
        )
        .context("detach saved miniapps from conversation")?;
        tx.execute(
            "DELETE FROM miniapps WHERE conversation_id = ?1 AND saved = 0",
            params![conversation_id],
        )
        .context("delete unsaved miniapps for conversation")?;
        tx.commit()?;
        Ok(())
    }

    pub fn get_miniapp_kv(&self, app_id: &str, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.query_row(
            "SELECT value_json FROM miniapp_kv WHERE app_id = ?1 AND key = ?2",
            params![app_id, key],
            |row| row.get(0),
        )
        .optional()
        .context("query miniapp_kv")
    }

    pub fn set_miniapp_kv(&self, app_id: &str, key: &str, value_json: &str, now_ms: i64) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO miniapp_kv (app_id, key, value_json, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(app_id, key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = excluded.updated_at",
            params![app_id, key, value_json, now_ms],
        )
        .context("upsert miniapp_kv")?;
        Ok(())
    }

    pub fn save_miniapp_state(
        &self,
        id: &str,
        source_revision: i64,
        base_state_revision: i64,
        state_json: &str,
        now_ms: i64,
    ) -> Result<Option<StoredMiniApp>> {
        {
            let conn = self.conn.lock().expect("sqlite mutex poisoned");
            conn.execute(
                "UPDATE miniapps
                 SET state_json = ?3, state_revision = MAX(state_revision, ?4) + 1, updated_at = ?5
                 WHERE id = ?1 AND source_revision = ?2
                   AND (kind NOT IN ('native_water', 'native_ui') OR state_revision = ?4)",
                params![id, source_revision, state_json, base_state_revision, now_ms],
            )
            .context("save miniapp state")?;
        }
        self.get_miniapp(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn stage_native_candidate(
        &self,
        kind: &str,
        id: &str,
        title: &str,
        source: &str,
        conversation: &str,
        prior: Option<&StoredMiniApp>,
        now: i64,
    ) -> Result<StoredMiniApp> {
        let description = match kind {
            "native_water" => "按杯记录饮水量，查看每日进度",
            "native_ui" => "",
            _ => anyhow::bail!("不是原生小应用"),
        };
        {
            let conn = self.conn.lock().expect("sqlite mutex poisoned");
            if let Some(old) = prior {
                let changed = conn.execute(
                    "UPDATE miniapps SET candidate_source = ?2,
                     candidate_revision = MAX(source_revision, candidate_revision) + 1,
                     status = 'checking', status_detail = NULL, updated_at = ?3
                     WHERE id = ?1 AND kind = ?5 AND status = 'ready' AND source_revision = ?4",
                    params![id, source, now, old.source_revision, kind],
                )?;
                anyhow::ensure!(changed == 1, "小应用正在更新，请稍后重试");
            } else {
                conn.execute(
                    "INSERT INTO miniapps (id, kind, title, description, source_revision, candidate_source,
                     candidate_revision, status, conversation_id, message_id, created_at, updated_at)
                     VALUES (?1, ?7, ?2, ?8, 0, ?3,
                     1, 'checking', ?4, ?5, ?6, ?6)",
                    params![id, title, source, conversation, format!("msg-miniapp-{id}"), now, kind, description],
                )?;
            }
        }
        self.get_miniapp(id)?.ok_or_else(|| anyhow::anyhow!("未找到小应用"))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn stage_miniapp_candidate(
        &self,
        id: &str,
        title: Option<&str>,
        description: Option<&str>,
        candidate_source: &str,
        candidate_base_source: Option<&str>,
        initial_values_json: Option<&str>,
        conversation_id: Option<&str>,
        message_id: Option<&str>,
        is_repair: bool,
        now_ms: i64,
    ) -> Result<StoredMiniApp> {
        let kind = "openui";
        let existing = self.get_miniapp(id)?;
        match existing {
            None => {
                let row = StoredMiniApp {
                    id: id.to_string(),
                    kind: kind.to_string(),
                    title: title.unwrap_or("未命名小应用").to_string(),
                    description: description.unwrap_or("").to_string(),
                    source: String::new(),
                    source_revision: 0,
                    prev_source: None,
                    state_json: initial_values_json.unwrap_or("{}").to_string(),
                    state_revision: 0,
                    saved: false,
                    saved_order: 0,
                    pinned_to_now: false,
                    hide_cover_preview: false,
                    thumbnail_path: None,
                    conversation_id: conversation_id.map(str::to_string),
                    message_id: message_id.map(str::to_string),
                    created_at: now_ms,
                    updated_at: now_ms,
                    last_opened_at: None,
                    status: "checking".to_string(),
                    status_detail: None,
                    candidate_source: Some(candidate_source.to_string()),
                    candidate_base_source: candidate_base_source.map(str::to_string),
                    candidate_revision: 1,
                    repair_attempts: 0,
                    repair_error_keys: "[]".to_string(),
                    share_now_digest: false,
                };
                self.upsert_miniapp(&row)?;
                Ok(row)
            }
            Some(prev) => {
                anyhow::ensure!(prev.kind == kind, "小应用类型不匹配，无法应用此修改");
                let next_candidate_rev = prev.source_revision.max(prev.candidate_revision) + 1;
                let conn = self.conn.lock().expect("sqlite mutex poisoned");
                conn.execute(
                    "UPDATE miniapps
                     SET title = COALESCE(?2, title),
                         description = COALESCE(?3, description),
                         candidate_source = ?4,
                         candidate_base_source = ?5,
                         candidate_revision = ?6,
                         status = 'checking',
                         status_detail = NULL,
                         conversation_id = COALESCE(?7, conversation_id),
                         message_id = COALESCE(?8, message_id),
                         repair_attempts = CASE WHEN ?9 = 1 THEN repair_attempts ELSE 0 END,
                         repair_error_keys = CASE WHEN ?9 = 1 THEN repair_error_keys ELSE '[]' END,
                         updated_at = ?10
                     WHERE id = ?1",
                    params![
                        id,
                        title,
                        description,
                        candidate_source,
                        candidate_base_source,
                        next_candidate_rev,
                        conversation_id,
                        message_id,
                        i64::from(is_repair),
                        now_ms,
                    ],
                )
                .context("stage miniapp candidate")?;
                drop(conn);
                self.get_miniapp(id)?
                    .ok_or_else(|| anyhow::anyhow!("miniapp disappeared after staging"))
            }
        }
    }

    pub fn promote_miniapp_candidate(
        &self,
        id: &str,
        candidate_revision: i64,
        merged_source: &str,
        defaults_json: Option<&str>,
        now_ms: i64,
    ) -> Result<Option<StoredMiniApp>> {
        let Some(current) = self.get_miniapp(id)? else {
            return Ok(None);
        };
        if current.candidate_revision != candidate_revision || current.status != "checking" {
            return Ok(None);
        }
        let prev_source = if current.source.trim().is_empty() {
            None
        } else {
            Some(current.source.clone())
        };
        let merged_state = match defaults_json {
            Some(defaults) => crate::miniapp_prompt::merge_live_state_non_destructive(
                defaults,
                &current.state_json,
            ),
            None => current.state_json.clone(),
        };
        {
            let conn = self.conn.lock().expect("sqlite mutex poisoned");
            let changed = conn.execute(
                "UPDATE miniapps
                 SET prev_source = ?2,
                     source = ?3,
                     source_revision = ?4,
                     state_json = CASE WHEN state_revision = ?7 THEN ?5 ELSE state_json END,
                     candidate_source = NULL,
                     candidate_base_source = NULL,
                     status = 'ready',
                     status_detail = NULL,
                     repair_attempts = 0,
                     repair_error_keys = '[]',
                     updated_at = ?6
                 WHERE id = ?1 AND candidate_revision = ?4 AND status = 'checking'",
                params![
                    id,
                    prev_source,
                    merged_source,
                    candidate_revision,
                    merged_state,
                    now_ms,
                    current.state_revision,
                ],
            )
            .context("promote miniapp candidate")?;
            if changed == 0 {
                return Ok(None);
            }
        }
        self.get_miniapp(id)
    }

    pub fn mark_miniapp_repairing(
        &self,
        id: &str,
        candidate_revision: i64,
        error_key: &str,
        detail: &str,
        now_ms: i64,
    ) -> Result<Option<(StoredMiniApp, bool)>> {
        let Some(current) = self.get_miniapp(id)? else {
            return Ok(None);
        };
        let mut keys: Vec<String> =
            serde_json::from_str(&current.repair_error_keys).unwrap_or_default();
        let repeated = keys.iter().any(|k| k == error_key);
        if !repeated {
            keys.push(error_key.to_string());
        }
        let next_keys = serde_json::to_string(&keys).unwrap_or_else(|_| "[]".to_string());
        let next_attempts = current.repair_attempts + 1;
        {
            let conn = self.conn.lock().expect("sqlite mutex poisoned");
            let changed = conn.execute(
                "UPDATE miniapps
                 SET status = 'repairing',
                     status_detail = ?3,
                     repair_attempts = ?4,
                     repair_error_keys = ?5,
                     updated_at = ?6
                 WHERE id = ?1 AND candidate_revision = ?2 AND status = 'checking'",
                params![
                    id,
                    candidate_revision,
                    detail,
                    next_attempts,
                    next_keys,
                    now_ms,
                ],
            )
            .context("mark miniapp repairing")?;
            if changed == 0 {
                return Ok(None);
            }
        }
        Ok(self.get_miniapp(id)?.map(|app| (app, repeated)))
    }

    pub fn mark_miniapp_failed(
        &self,
        id: &str,
        candidate_revision: i64,
        expected_status: &str,
        detail: &str,
        now_ms: i64,
    ) -> Result<Option<StoredMiniApp>> {
        let Some(current) = self.get_miniapp(id)? else {
            return Ok(None);
        };
        // If an earlier working revision already exists, keep status 'ready' so the user can keep using it.
        let next_status = if current.source.trim().is_empty() {
            "failed"
        } else {
            "ready"
        };
        {
            let conn = self.conn.lock().expect("sqlite mutex poisoned");
            let changed = conn.execute(
                "UPDATE miniapps
                 SET status = ?2,
                     status_detail = ?3,
                     candidate_source = NULL,
                     candidate_base_source = NULL,
                     updated_at = ?4
                 WHERE id = ?1 AND candidate_revision = ?5 AND status = ?6",
                params![id, next_status, detail, now_ms, candidate_revision, expected_status],
            )
            .context("mark miniapp failed")?;
            if changed == 0 {
                return Ok(None);
            }
        }
        self.get_miniapp(id)
    }

    pub fn revert_miniapp_revision(
        &self,
        id: &str,
        now_ms: i64,
    ) -> Result<Option<StoredMiniApp>> {
        let Some(current) = self.get_miniapp(id)? else {
            return Ok(None);
        };
        let Some(prev) = current.prev_source else {
            return Ok(Some(current));
        };
        let next_rev = current.source_revision.max(current.candidate_revision) + 1;
        {
            let conn = self.conn.lock().expect("sqlite mutex poisoned");
            // Keep state_json untouched so user data entered on the newer version is preserved!
            conn.execute(
                "UPDATE miniapps
                 SET source = ?2,
                     prev_source = NULL,
                     source_revision = ?3,
                     candidate_revision = ?3,
                     candidate_source = NULL,
                     candidate_base_source = NULL,
                     status = 'ready',
                     status_detail = NULL,
                     updated_at = ?4
                 WHERE id = ?1",
                params![id, prev, next_rev, now_ms],
            )
            .context("revert miniapp revision")?;
        }
        self.get_miniapp(id)
    }

    pub fn delete_miniapp(&self, id: &str) -> Result<bool> {
        if id.starts_with("builtin-") {
            return Ok(false);
        }
        let mut conn = self.conn.lock().expect("sqlite mutex poisoned");
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let changed = tx
            .execute("DELETE FROM miniapps WHERE id = ?1", params![id])
            .context("delete miniapp")?;
        tx.execute("DELETE FROM miniapp_kv WHERE app_id = ?1", params![id])
            .context("delete miniapp kv")?;
        tx.execute("DELETE FROM miniapp_calendar_receipts WHERE app_id = ?1", params![id])
            .context("delete miniapp calendar receipts")?;
        tx.commit()?;
        Ok(changed > 0)
    }
}

#[test]
fn miniapp_kv_round_trip_and_reset() -> Result<()> {
    let store = LocalStore::open(":memory:")?;
    assert_eq!(store.get_miniapp_kv("builtin-gomoku", "stats")?, None);
    store.set_miniapp_kv("builtin-gomoku", "stats", r#"{"black":2,"white":1,"ai":0}"#, 100)?;
    assert_eq!(
        store.get_miniapp_kv("builtin-gomoku", "stats")?.as_deref(),
        Some(r#"{"black":2,"white":1,"ai":0}"#)
    );
    store.reset_miniapp_data("builtin-gomoku", 200)?;
    assert_eq!(store.get_miniapp_kv("builtin-gomoku", "stats")?, None);
    Ok(())
}

#[test]
fn miniapp_pin_save_opened_and_detach_topic() -> Result<()> {
    let store = LocalStore::open(":memory:")?;
    let saved_app = StoredMiniApp {
        id: "app-saved".into(),
        kind: "openui".into(),
        title: "咖啡记录".into(),
        description: "每日咖啡摄入".into(),
        source: "root = Page([])".into(),
        source_revision: 1,
        prev_source: None,
        state_json: r#"{"cups":2}"#.into(),
        state_revision: 1,
        saved: true,
        saved_order: 1,
        pinned_to_now: true,
        hide_cover_preview: false,
        thumbnail_path: None,
        conversation_id: Some("topic-health".into()),
        message_id: Some("msg-1".into()),
        created_at: 10,
        updated_at: 10,
        last_opened_at: None,
        status: "ready".into(),
        status_detail: None,
        candidate_source: None,
        candidate_base_source: None,
        candidate_revision: 1,
        repair_attempts: 0,
        repair_error_keys: "[]".into(),
        share_now_digest: false,
    };
    let unsaved_app = StoredMiniApp {
        id: "app-unsaved".into(),
        saved: false,
        saved_order: 0,
        pinned_to_now: false,
        ..saved_app.clone()
    };
    store.upsert_miniapp(&saved_app)?;
    store.upsert_miniapp(&unsaved_app)?;

    store.detach_conversation_miniapps("topic-health", 50)?;
    let retained = store.get_miniapp("app-saved")?.expect("saved app kept");
    assert_eq!(retained.conversation_id, None);
    assert_eq!(retained.state_json, r#"{"cups":2}"#);
    assert!(store.get_miniapp("app-unsaved")?.is_none());

    let digested = store
        .set_miniapp_share_now_digest("app-saved", true, 55)?
        .expect("updated digest flag");
    assert!(digested.share_now_digest);

    store.save_miniapp_calendar_receipt("app-saved", r#"{"title":"喝水"}"#, 56)?;
    store.save_miniapp_calendar_receipt("app-saved", r#"{"title":"喝水"}"#, 57)?;
    assert_eq!(
        store.list_miniapp_calendar_receipts("app-saved")?,
        vec![r#"{"title":"喝水"}"#.to_string()]
    );

    store.put_cached_image_search("coffee", &["data:image/png;base64,AAA".to_string()], 58)?;
    assert_eq!(
        store.get_cached_image_search("coffee")?,
        Some(vec!["data:image/png;base64,AAA".to_string()])
    );

    let pinned_builtin = store.set_miniapp_pinned("builtin-gomoku", true, 60)?.expect("seeded builtin");
    assert!(pinned_builtin.pinned_to_now);
    let hidden_builtin = store
        .set_miniapp_hide_cover_preview("builtin-gomoku", true, 65)?
        .expect("seeded builtin privacy flag");
    assert!(hidden_builtin.hide_cover_preview);
    store.mark_miniapp_opened("builtin-gomoku", 70)?;
    let opened = store.get_miniapp("builtin-gomoku")?.unwrap();
    assert_eq!(opened.last_opened_at, Some(70));
    Ok(())
}

#[test]
fn miniapp_candidate_promote_live_merge_and_safe_revert() -> Result<()> {
    let store = LocalStore::open(":memory:")?;
    let staged = store.stage_miniapp_candidate(
        "app-tracker",
        Some("记账"),
        Some("日常支出"),
        "root = Page([])",
        None,
        Some(r#"{"goal":1000}"#),
        Some("primary"),
        Some("msg-miniapp-app-tracker"),
        false,
        100,
    )?;
    assert_eq!(staged.status, "checking");
    assert_eq!(staged.candidate_revision, 1);
    assert_eq!(staged.message_id.as_deref(), Some("msg-miniapp-app-tracker"));

    let v1 = store
        .promote_miniapp_candidate("app-tracker", 1, "root = Page([t])", None, 110)?
        .unwrap();
    assert_eq!(v1.status, "ready");
    assert_eq!(v1.source_revision, 1);
    assert_eq!(v1.message_id.as_deref(), Some("msg-miniapp-app-tracker"));

    // User enters live data on v1, and starts staging v2 edit.
    store.stage_miniapp_candidate(
        "app-tracker",
        None,
        None,
        "header = Title(\"v2\")",
        Some("root = Page([t])"),
        None,
        None,
        None,
        false,
        120,
    )?;
    // User records a new expense while v2 is still generating/verifying!
    store.save_miniapp_state("app-tracker", 1, 0, r#"{"items":[{"amount":45}]}"#, 125)?;

    let v2 = store
        .promote_miniapp_candidate(
            "app-tracker",
            2,
            "header = Title(\"v2\")\nroot = Page([header])",
            Some(r#"{"goal":2000}"#),
            130,
        )?
        .unwrap();
    assert_eq!(v2.source_revision, 2);
    assert_eq!(v2.prev_source.as_deref(), Some("root = Page([t])"));
    let v2_state: serde_json::Value = serde_json::from_str(&v2.state_json)?;
    assert_eq!(v2_state["items"][0]["amount"], 45);
    assert_eq!(v2_state["goal"], 2000);

    // User records more data on v2, then reverts to v1 -> v2 live data MUST survive!
    store.save_miniapp_state(
        "app-tracker",
        2,
        1,
        r#"{"items":[{"amount":45},{"amount":88}],"goal":2000}"#,
        140,
    )?;
    let reverted = store.revert_miniapp_revision("app-tracker", 150)?.unwrap();
    assert_eq!(reverted.source, "root = Page([t])");
    let rev_state: serde_json::Value = serde_json::from_str(&reverted.state_json)?;
    assert_eq!(rev_state["items"][1]["amount"], 88);

    // Deleting a non-builtin app removes it cleanly, while built-in cannot be hard deleted.
    assert!(!store.delete_miniapp("builtin-gomoku")?);
    assert!(store.delete_miniapp("app-tracker")?);
    assert!(store.get_miniapp("app-tracker")?.is_none());
    Ok(())
}

#[test]
fn native_ui_candidates_keep_their_kind_and_guard_state_revisions() -> Result<()> {
    let store = LocalStore::open(":memory:")?;
    let page = r#"{"version":1,"look":"celadon","fields":[],"collections":[],"sections":[{"type":"cover","id":"cover","title":"账本"}]}"#;
    let staged = store.stage_native_candidate("native_ui", "app-native-ui", "账本", page, "primary", None, 100)?;
    assert_eq!(staged.kind, "native_ui");
    let ready = store.promote_miniapp_candidate("app-native-ui", 1, page, None, 110)?.unwrap();
    assert_eq!(ready.kind, "native_ui");
    assert!(store.save_miniapp_state("app-native-ui", 1, 0, r#"{"fields":{},"collections":{},"checks":{}}"#, 120)?.is_some());
    let stale = store.save_miniapp_state("app-native-ui", 1, 0, r#"{"fields":{},"collections":{},"checks":{}}"#, 130)?.unwrap();
    assert_eq!(stale.state_revision, 1);
    store.stage_native_candidate("native_ui", "app-native-ui", "", page, "primary", Some(&ready), 135)?;
    assert!(store.stage_native_candidate("native_ui", "app-native-ui", "", page, "primary", Some(&ready), 136).is_err());
    assert!(store.stage_miniapp_candidate(
        "app-native-ui", None, None, page, None, None, None, None, false, 140,
    ).is_err());
    Ok(())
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
