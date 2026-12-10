# OpenBitFun Relay · 站内原生 IM 扩展契约（`relay-service`）

本文档定义在 [`openBitFun/OpenBitFun`](https://github.com/openBitFun/OpenBitFun) 的 `src/crates/services/relay-service` 中新增站内原生双账号单聊（Direct IM）扩展的服务端契约，与移动端客户端 [`ext/bifang-native/src/remote/im.rs`](../../ai-messenger/ext/bifang-native/src/remote/im.rs) 1:1 严格对齐。

## 1. 隔离边界（强制不变式）

- **零污染远控通道**：远控 `host_stream_v1` 仍然保持 **Relay 仅转发密文、零会话历史落盘** 原则；IM 模块使用完全独立的表结构与 `/api/im/*` 路由，不复用 `relay_stream_*`。
- **身份与授权复用**：所有 `/api/im/*` 路由复用 `routes::auth::validate_auth`（Bearer Token），以已验证的 `auth.user_id` 作为唯一发送者身份；绝不信任客户端伪造的 `sender_user_id`。
- **单聊成员隔离**：所有线程读写均校验 `auth.user_id IN (thread.user_a, thread.user_b)`，非成员统一返回 `403 Forbidden`。

## 2. SQLite 数据表设计（`relay-service/src/db.rs`）

```sql
CREATE TABLE IF NOT EXISTS im_threads (
    thread_id TEXT PRIMARY KEY,
    user_a TEXT NOT NULL,
    user_b TEXT NOT NULL,
    last_seq INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    UNIQUE(user_a, user_b)
);

CREATE TABLE IF NOT EXISTS im_messages (
    message_id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES im_threads(thread_id),
    seq INTEGER NOT NULL,
    client_msg_id TEXT NOT NULL,
    sender_user_id TEXT NOT NULL,
    body TEXT NOT NULL,
    reply_to_id TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE(thread_id, sender_user_id, client_msg_id)
);

CREATE TABLE IF NOT EXISTS im_read_cursors (
    thread_id TEXT NOT NULL REFERENCES im_threads(thread_id),
    user_id TEXT NOT NULL,
    read_seq INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (thread_id, user_id)
);
```

## 3. HTTP REST 接口（`relay-service/src/routes/im.rs`）

| 方法与路径 | 请求体 / 查询参数 | 响应 JSON | 语义说明 |
|---|---|---|---|
| `GET /api/im/threads` | Bearer Auth | `ServerThreadDto[]` | 返回当前账号参与的所有单聊线程（按 `updated_at DESC`），附带对方 `peerUserId` / `peerLogin` / `peerDisplayName` 及本端 `readSeq` / `unreadCount` |
| `POST /api/im/threads` | `{ "peerHandle": "alice" }` | `ServerThreadDto` | 按 `login` 或 `user_id` 查找同站账号，按字典序规范化 `(min(a,b), max(a,b))` 幂等创建或返回已有单聊线程 |
| `GET /api/im/threads/{thread_id}/messages` | `?after_seq=0&limit=100` | `ServerMessageDto[]` | 校验成员权限，按 `seq ASC` 返回 `seq > after_seq` 的有序消息分页 |
| `POST /api/im/threads/{thread_id}/messages` | `{ "clientMsgId": "uuid", "body": "...", "replyToId": null }` | `ServerMessageDto` | 在单个事务内按 `(thread_id, sender_user_id, client_msg_id)` 幂等插入；冲突时直接返回原消息（确保离线重发零重复）；成功插入时递增 `im_threads.last_seq` 并向双方 `user:{uid}` Socket.IO 房间推送 `im-message` |
| `POST /api/im/threads/{thread_id}/read` | `{ "readSeq": 12 }` | `204 No Content` | 单调推进本用户在 `im_read_cursors` 中的 `read_seq` |

## 4. Socket.IO 实时推送事件（`relay-service/src/realtime/mod.rs`）

复用现有账号房间 `user:{account_id}`，通过 `update` 事件推送：

```json
{
  "type": "im-message",
  "message": {
    "messageId": "msg-uuid",
    "threadId": "thr-uuid",
    "seq": 12,
    "clientMsgId": "im-client-uuid",
    "senderUserId": "usr-alice",
    "body": "周六下午三点展厅见！",
    "replyToId": null,
    "createdAt": 1765350000000
  }
}
```

## 5. 客户端验收不变量

- 离线状态下发送的消息落入本地 `im_outbox` 并保留原始 `clientMsgId`；恢复网络后自动调用 `Im.flushOutbox()`，服务端按 `(thread_id, sender_user_id, client_msg_id)` 唯一键去重，不会产生重复气泡。
- 在单聊中点击「引用这条来信，私下问毕方 ›」仅把该条来信正文带入私人主对话，毕方回复、电脑状态与设备日志永不回写到单聊线程。
- 毕方永远没有直接调用 `Im.sendMessage` 的工具权限；人际发信必须由用户亲自确认。
