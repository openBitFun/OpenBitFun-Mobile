import assert from "node:assert/strict";
import test from "node:test";
import {
  initialState, withoutChatRecords, reduce, resolveDraftRecipient, taskById, proposalById, latestMessages, taskRunHistory,
  conversationById, sessionById, deviceById
} from "./model.ts";
import { createDemoState } from "../fixtures/demo.ts";

const createConnectedTask = () => reduce(initialState(), {
  type: "delegate_task", id: "task-a", runId: "run-a1", approvalId: "approval-a1",
  conversationId: "primary", title: "代控修复截图回归", objective: "应用补丁并运行验证",
  target: "connected", deviceId: "macbook-pro", sessionId: "sess-mobile-ui",
  approval: { resource: "公司 MacBook Pro / OpenBitFun-Mobile", operation: "execute", purpose: "执行修复并校验", expiresAt: 10_000 },
  now: 100
});

test("ordinary messages never create tasks implicitly and user sends do not increment unread", () => {
  const initial = initialState();
  const next = reduce(initial, { type: "send_message", conversationId: "primary", authorId: "user", text: "今天天气怎么样？", now: 10 });
  assert.equal(next.tasks.length, 0);
  assert.equal(latestMessages(next, "primary").length, 1);
  assert.equal(conversationById(next, "primary")?.unreadCount, 0);
});

test("delegating an observed remote OpenBitFun session to Bifang creates a scoped approval task", () => {
  const state = reduce(initialState(), {
    type: "delegate_session_to_bifang",
    sessionId: "sess-genui",
    instruction: "查看构建日志并修复失败项",
    taskId: "task-genui-ai",
    runId: "run-genui-1",
    approvalId: "approval-genui-1",
    requiresApproval: true,
    now: 1000
  });
  const task = taskById(state, "task-genui-ai");
  assert.equal(task?.status, "needs_input");
  assert.equal(task?.sessionId, "sess-genui");
  assert.equal(task?.deviceId, "macbook-pro");
  assert.equal(sessionById(state, "sess-genui")?.linkedTaskId, "task-genui-ai");
  assert.equal(state.approvals[0]?.operation, "execute");
});

test("read-only watch delegation on a remote session starts immediately without mutating remote files", () => {
  const state = reduce(initialState(), {
    type: "delegate_session_to_bifang",
    sessionId: "sess-genui",
    instruction: "盯着这个构建会话，跑完告诉我结论",
    taskId: "task-watch-1",
    runId: "run-watch-1",
    approvalId: "unused",
    requiresApproval: false,
    now: 2000
  });
  assert.equal(taskById(state, "task-watch-1")?.status, "running");
  assert.equal(taskById(state, "task-watch-1")?.effectiveTarget, "mobile");
  assert.equal(state.approvals.length, 0);
});

test("topic threads share the same single personal Bifang with isolated history", () => {
  let state = reduce(initialState(), { type: "create_topic", id: "topic-trip", title: "周末出行计划", now: 50 });
  const topic = conversationById(state, "topic-trip");
  assert.equal(topic?.kind, "topic");
  assert.deepEqual(topic?.participantIds, ["bifang"]);
  state = reduce(state, { type: "send_message", conversationId: "topic-trip", authorId: "user", text: "查一下天气", now: 60 });
  assert.equal(latestMessages(state, "topic-trip").length, 1);
  assert.equal(latestMessages(state, "primary").length, 0);
});

test("memory items can be forgotten and routines toggled cleanly", () => {
  const initial = initialState();
  const countBefore = initial.memories.length;
  let state = reduce(initial, { type: "forget_memory", memoryId: "mem-1" });
  assert.equal(state.memories.length, countBefore - 1);
  assert.equal(state.memories.some(m => m.id === "mem-1"), false);

  const beforeEnabled = state.routines.find(r => r.id === "rt-3")?.enabled;
  state = reduce(state, { type: "toggle_routine", routineId: "rt-3" });
  assert.equal(state.routines.find(r => r.id === "rt-3")?.enabled, !beforeEnabled);
});

test("in-chat task proposal requires explicit user confirmation and is idempotent", () => {
  let state = reduce(initialState(), {
    type: "propose_task", id: "prop-1", conversationId: "primary",
    title: "整理鸿蒙适配清单", objective: "梳理构建与验证步骤",
    suggestedTarget: "mobile", now: 100
  });
  assert.equal(state.tasks.length, 0);
  assert.equal(proposalById(state, "prop-1")?.status, "pending");

  const accepted = reduce(state, {
    type: "accept_proposal", proposalId: "prop-1", taskId: "task-prop-1",
    runId: "run-prop-1", approvalId: "unused", now: 200
  });
  assert.equal(proposalById(accepted, "prop-1")?.status, "accepted");
  assert.equal(taskById(accepted, "task-prop-1")?.status, "running");
  assert.equal(reduce(accepted, {
    type: "accept_proposal", proposalId: "prop-1", taskId: "task-dup",
    runId: "run-dup", approvalId: "unused", now: 250
  }), accepted);

  const dismissed = reduce(state, { type: "dismiss_proposal", proposalId: "prop-1", now: 150 });
  assert.equal(proposalById(dismissed, "prop-1")?.status, "dismissed");
  assert.equal(dismissed.tasks.length, 0);
});

test("demo fixture starts with a delivered brief artifact and turns the Mac proposal into a live approval on confirmation", () => {
  const now = 1_750_000_000_000;
  const demo = createDemoState(now);
  assert.equal(demo.artifacts.some(item => item.id === "artifact-brief"), true);
  assert.equal(taskById(demo, "task-brief")?.status, "completed");
  assert.equal(proposalById(demo, "proposal-mac-fix")?.status, "pending");

  const delegated = reduce(demo, {
    type: "accept_proposal", proposalId: "proposal-mac-fix",
    taskId: "task-mac-fix", runId: "run-unused", approvalId: "approval-mac-1", now: now + 1_000
  });
  assert.equal(taskById(delegated, "task-mac-fix")?.status, "needs_input");
  assert.equal(sessionById(delegated, "sess-mobile-ui")?.linkedTaskId, "task-mac-fix");

  const approved = reduce(delegated, {
    type: "approve", approvalId: "approval-mac-1", runId: "run-live-1", now: now + 5_000
  });
  assert.equal(taskById(approved, "task-mac-fix")?.status, "running");
  assert.equal(sessionById(approved, "sess-mobile-ui")?.status, "running");
});

test("device offline marks only that device's sessions offline and interrupts its runs; mobile work continues", () => {
  let state = reduce(initialState(), {
    type: "delegate_task", id: "local", runId: "local-run", approvalId: "unused",
    conversationId: "primary", title: "整理简报", objective: "生成一页摘要",
    target: "mobile", now: 100
  });
  state = reduce(state, {
    type: "delegate_task", id: "remote", runId: "remote-run", approvalId: "remote-approval",
    conversationId: "primary", title: "代控 MacBook", objective: "运行测试",
    target: "connected", deviceId: "macbook-pro", sessionId: "sess-mobile-ui",
    approval: { resource: "MacBook Pro", operation: "execute", purpose: "测试", expiresAt: 5000 }, now: 110
  });
  state = reduce(state, { type: "approve", approvalId: "remote-approval", runId: "remote-run-2", now: 120 });
  state = reduce(state, { type: "set_device_online", deviceId: "macbook-pro", online: false, now: 130 });
  assert.equal(deviceById(state, "macbook-pro")?.online, false);
  assert.equal(deviceById(state, "mac-studio")?.online, true);
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "offline");
  assert.equal(sessionById(state, "sess-weekly")?.status, "completed");
  assert.equal(taskById(state, "local")?.status, "running");
  assert.equal(taskById(state, "remote")?.status, "waiting_resource");
  assert.equal(state.runs.find(run => run.id === "remote-run-2")?.status, "interrupted");
});

test("reconnecting a host never fakes a running session and preserves completed unlinked sessions", () => {
  let state = createConnectedTask();
  state = reduce(state, { type: "approve", approvalId: "approval-a1", runId: "run-a1", now: 200 });
  state = reduce(state, { type: "set_device_online", deviceId: "macbook-pro", online: false, now: 300 });
  assert.equal(taskById(state, "task-a")?.status, "waiting_resource");
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "offline");

  // Reconnecting must NOT flip an interrupted/waiting_resource session back to running
  state = reduce(state, { type: "set_device_online", deviceId: "macbook-pro", online: true, now: 400 });
  assert.equal(taskById(state, "task-a")?.status, "waiting_resource");
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "idle");
  // Unverified background session also stays idle rather than faking running
  assert.equal(sessionById(state, "sess-genui")?.status, "idle");

  // Unlinked completed session on another device retains completed status across offline/online
  state = reduce(state, { type: "set_device_online", deviceId: "mac-studio", online: false, now: 410 });
  assert.equal(sessionById(state, "sess-weekly")?.status, "offline");
  state = reduce(state, { type: "set_device_online", deviceId: "mac-studio", online: true, now: 420 });
  assert.equal(sessionById(state, "sess-weekly")?.status, "completed");

  // Retry requests fresh approval and marks linked session awaiting_approval
  state = reduce(state, { type: "retry", taskId: "task-a", runId: "unused", approvalId: "approval-a2", now: 500 });
  assert.equal(taskById(state, "task-a")?.status, "needs_input");
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "awaiting_approval");
  assert.equal(state.approvals.filter(item => item.taskId === "task-a" && item.status === "pending").length, 1);

  state = reduce(state, { type: "approve", approvalId: "approval-a2", runId: "run-a2", now: 600 });
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "running");
  assert.deepEqual(taskRunHistory(state, taskById(state, "task-a")!).map(run => run.id), ["run-a1", "run-a2"]);

  // Pausing and cancelling keep linked remote session honest
  state = reduce(state, { type: "pause", taskId: "task-a", now: 650 });
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "idle");
  state = reduce(state, { type: "resume", taskId: "task-a", now: 660 });
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "running");
  state = reduce(state, { type: "cancel", taskId: "task-a", now: 670 });
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "idle");
});

test("completion posts one artifact message and marks linked remote session completed idempotently", () => {
  let state = createConnectedTask();
  state = reduce(state, { type: "approve", approvalId: "approval-a1", runId: "run-a1", now: 200 });
  state = reduce(state, {
    type: "complete", taskId: "task-a", artifactId: "artifact-a",
    title: "回归修复报告", body: "已修复深色模式对比度并验证通过",
    messageId: "artifact-message-a", now: 300
  });
  const completed = state;
  assert.equal(taskById(state, "task-a")?.status, "completed");
  assert.equal(sessionById(state, "sess-mobile-ui")?.status, "completed");
  assert.equal(state.artifacts.length, 1);
  state = reduce(state, {
    type: "complete", taskId: "task-a", artifactId: "artifact-a",
    title: "重复", body: "重复", messageId: "dup", now: 400
  });
  assert.equal(state, completed);
});

test("streaming turns accumulate reply text, settle cleanly, and clear stale flags on relaunch", () => {
  let state = initialState();
  state = reduce(state, { type: "stream_start", conversationId: "primary", turnId: "turn-1", messageId: "msg-ai-1", now: 100 });
  state = reduce(state, { type: "stream_text_delta", messageId: "msg-ai-1", delta: "你好，" });
  state = reduce(state, { type: "stream_text_delta", messageId: "msg-ai-1", delta: "毕方上线了。" });

  const mid = latestMessages(state, "primary").at(-1);
  assert.equal(mid?.streaming, true);
  assert.equal(mid?.text, "你好，毕方上线了。");

  const interrupted = reduce(state, { type: "clear_stale_streaming" });
  const afterRelaunch = latestMessages(interrupted, "primary").at(-1);
  assert.equal(afterRelaunch?.streaming, false);
  assert.ok(afterRelaunch?.error);

  const settled = reduce(state, {
    type: "stream_finish", messageId: "msg-ai-1", status: "completed", text: "你好，毕方上线了。"
  });
  const done = latestMessages(settled, "primary").at(-1);
  assert.equal(done?.streaming, false);
  assert.equal(done?.error, undefined);
});

test("memory proposals require explicit confirmation before entering durable memories", () => {
  let state = initialState();
  const initialCount = state.memories.length;
  state = reduce(state, {
    type: "propose_memory",
    conversationId: "primary",
    proposalId: "mp-1",
    scope: "偏好",
    text: "回复尽量控制在三句话内",
    source: "主对话 · 毕方提议",
    now: 200
  });
  assert.equal(state.memories.length, initialCount);

  const msg = latestMessages(state, "primary").at(-1)!;
  assert.equal(msg.kind, "memory_proposal");
  assert.equal(msg.memoryProposal?.status, "pending");

  const dismissed = reduce(state, { type: "decide_memory_proposal", messageId: msg.id, decision: "dismiss" });
  assert.equal(dismissed.memories.length, initialCount);
  assert.equal(latestMessages(dismissed, "primary").at(-1)?.memoryProposal?.status, "dismissed");

  const accepted = reduce(state, { type: "decide_memory_proposal", messageId: msg.id, decision: "accept" });
  assert.equal(accepted.memories.length, initialCount + 1);
  assert.equal(accepted.memories[0].text, "回复尽量控制在三句话内");
  assert.equal(latestMessages(accepted, "primary").at(-1)?.memoryProposal?.status, "accepted");
});

test("sync_remote_devices updates live hosts and interrupts connected runs when a host drops offline", () => {
  let state = createConnectedTask();
  state = reduce(state, { type: "approve", approvalId: "approval-a1", runId: "run-a1", now: 200 });
  assert.equal(taskById(state, "task-a")?.status, "running");

  state = reduce(state, {
    type: "sync_remote_devices",
    devices: [
      { id: "macbook-pro", name: "公司 MacBook Pro", platform: "macOS", online: false, summary: "设备当前离线", awarenessEnabled: true, hostStreamSupported: true }
    ],
    sessions: [],
    now: 300
  });
  assert.equal(state.runtime.connected, false);
  assert.equal(taskById(state, "task-a")?.status, "waiting_resource");
  assert.equal(state.runs.find(r => r.id === "run-a1")?.status, "interrupted");
});

test("live approval cards transition cleanly from pending to resolved", () => {
  let state = initialState();
  state = reduce(state, {
    type: "live_approval_requested",
    conversationId: "primary",
    approvalId: "appr-live-1",
    turnId: "turn-9",
    toolName: "remote_send_session_input",
    deviceId: "macbook-pro",
    deviceName: "公司 MacBook Pro",
    resource: "公司 MacBook Pro · 会话 sess-ios",
    operation: "write",
    purpose: "运行回归测试",
    argumentsPreview: "发送指令：运行深色模式回归测试",
    expiresAt: 10_000,
    now: 1_000
  });
  const card = latestMessages(state, "primary").at(-1);
  assert.equal(card?.kind, "live_approval");
  assert.equal(card?.liveApproval?.status, "pending");

  state = reduce(state, {
    type: "live_approval_resolved",
    approvalId: "appr-live-1",
    status: "denied",
    reason: "你已拒绝本次操作，远端会话未被修改"
  });
  const settled = latestMessages(state, "primary").at(-1);
  assert.equal(settled?.liveApproval?.status, "denied");
  assert.equal(settled?.liveApproval?.reason, "你已拒绝本次操作，远端会话未被修改");
});

test("live IM threads deduplicate offline outbox messages by clientMsgId and publish_genui_card stays private", () => {
  let state = initialState();
  state = reduce(state, {
    type: "upsert_live_im_thread",
    threadId: "thr-alice",
    peerUserId: "u-alice",
    peerDisplayName: "Alice",
    peerLogin: "alice",
    unreadCount: 0,
    lastServerSeq: 0
  });
  state = reduce(state, {
    type: "receive_live_im_message",
    threadId: "thr-alice",
    messageId: "local-cid-1",
    clientMsgId: "cid-1",
    seq: 0,
    authorId: "user",
    body: "周六下午见",
    deliveryStatus: "queued_offline",
    createdAt: 1000,
    isMine: true
  });
  assert.equal(latestMessages(state, "thr-alice").length, 1);
  assert.equal(latestMessages(state, "thr-alice")[0].deliveryStatus, "queued_offline");

  // Server echo with same clientMsgId reconciles in place without creating a second bubble.
  state = reduce(state, {
    type: "receive_live_im_message",
    threadId: "thr-alice",
    messageId: "srv-msg-10",
    clientMsgId: "cid-1",
    seq: 10,
    authorId: "u-me",
    body: "周六下午见",
    deliveryStatus: "delivered",
    createdAt: 1001,
    isMine: true
  });
  assert.equal(latestMessages(state, "thr-alice").length, 1);
  assert.equal(latestMessages(state, "thr-alice")[0].deliveryStatus, "delivered");
  assert.equal(latestMessages(state, "thr-alice")[0].serverSeq, 10);

  // Structured GenUI card is blocked from leaking into a direct person-to-person thread.
  const unchanged = reduce(state, {
    type: "publish_genui_card",
    conversationId: "thr-alice",
    cardId: "g-1",
    payloadJson: "{}",
    fallbackText: "blocked",
    now: 2000
  });
  assert.equal(unchanged, state);

  state = reduce(state, {
    type: "publish_genui_card",
    conversationId: "primary",
    cardId: "g-1",
    payloadJson: JSON.stringify({ schemaVersion: 1, title: "概览", fallbackText: "概览", blocks: [
      { type: "checklist", items: [{ id: "setup", label: "配置", checked: false }] }
    ] }),
    fallbackText: "概览",
    now: 2000
  });
  assert.equal(latestMessages(state, "primary").at(-1)?.kind, "genui");
  state = reduce(state, {
    type: "set_genui_checklist_item",
    cardId: "g-1",
    itemId: "setup",
    checked: true,
  });
  assert.deepEqual(latestMessages(state, "primary").at(-1)?.genUiCard?.checklistState, { setup: true });
});

test("draft recipients require a unique live contact and a complete name or login", () => {
  const update = { type: "upsert_live_im_thread" as const, threadId: "dm-a", peerUserId: "user-a",
    peerDisplayName: "小林", peerLogin: "lin.team", unreadCount: 0, lastServerSeq: 0 };
  let state = reduce(initialState(), update);
  state = reduce(state, { ...update, threadId: "dm-b", peerUserId: "user-b", peerLogin: "lin.design" });
  assert.equal(resolveDraftRecipient(state.conversations, "小林"), undefined);
  assert.equal(resolveDraftRecipient(state.conversations, "lin."), undefined);
  assert.equal(resolveDraftRecipient(state.conversations, "@lin.team")?.id, "dm-a");
  const legacy = { ...state.conversations.find(c => c.id === "dm-a")!, peerLogin: undefined };
  assert.equal(resolveDraftRecipient([legacy], "lin.team")?.id, "dm-a");
  assert.equal(resolveDraftRecipient([{ ...legacy, isLiveIm: false }], "lin.team"), undefined);
});

test("a late send receipt links only the original request and never revives a failed stream", () => {
  const start = { type: "stream_start", conversationId: "primary", messageId: "reply", turnId: "turn", now: 2 } as const;
  const send = { type: "send_message", conversationId: "primary", authorId: "user", text: "first", now: 1 } as const;
  let state = reduce(initialState(), send);
  const requestId = state.messages.at(-1)!.id;
  state = reduce(state, start);
  state = reduce(state, { type: "stream_text_delta", messageId: "reply", delta: "partial" });
  state = reduce(state, { type: "stream_finish", messageId: "reply", status: "failed", text: "" });
  state = reduce(state, { ...send, text: "second", now: 3 });
  state = reduce(state, { ...start, requestId, model: "test-model" });
  const reply = state.messages.find(m => m.id === "reply")!;
  assert.equal(reply.sourceMessageId, requestId);
  assert.equal(reply.requestModel, "test-model");
  assert.equal(reply.text, "partial");
  assert.equal(reply.replyFailure, "failed");
  assert.equal(reply.streaming, false);
  assert.equal(reduce(state, { type: "stream_text_delta", messageId: "reply", delta: "late" }), state);
  assert.equal(reduce(state, start), state);
  assert.equal(reduce(state, { ...start, requestId: state.messages.at(-1)!.id }), state);
});

test("unknown outcomes remain distinct from start failures and cannot borrow another topic's request", () => {
  let state = reduce(initialState(), { type: "send_message", conversationId: "primary", authorId: "user", text: "check", now: 1 });
  const requestId = state.messages.at(-1)!.id;
  const failure = { type: "request_start_failed", conversationId: "primary", requestId, model: "example" } as const;
  state = reduce(state, { type: "create_topic", id: "another", title: "another", now: 2 });
  assert.equal(reduce(state, { ...failure, conversationId: "another" }), state);
  const failed = reduce(state, failure);
  assert.equal(failed.messages.at(-1)?.replyFailure, "start");
  assert.equal(failed.messages.length, state.messages.length);
  state = reduce(state, { type: "stream_start", conversationId: "another", messageId: "reply", turnId: "turn", requestId, now: 3 });
  state = reduce(state, { type: "stream_finish", messageId: "reply", status: "unknown", text: "" });
  assert.equal(state.messages.at(-1)?.sourceMessageId, undefined);
  assert.equal(state.messages.at(-1)?.replyFailure, "unknown");
});

test("unread totals cover history without losing later arrivals or cross-device reads", () => {
  const snapshot = { type: "upsert_live_im_thread" as const, threadId: "inbox", peerUserId: "peer",
    peerDisplayName: "小林", peerLogin: "lin", unreadCount: 1, lastServerSeq: 3 };
  let state = reduce(initialState(), snapshot);
  const count = () => conversationById(state, "inbox")?.unreadCount;
  function receive(seq: number) {
    state = reduce(state, { type: "receive_live_im_message", threadId: "inbox", messageId: "im-" + seq,
      clientMsgId: "client-" + seq, seq, authorId: "peer", body: "消息", createdAt: seq,
      deliveryStatus: "delivered", isMine: false });
  }
  receive(3);
  receive(1);
  assert.equal(count(), 1);
  receive(5);
  receive(4);
  receive(4);
  assert.equal(count(), 3);
  state = reduce(state, snapshot);
  assert.equal(count(), 3);
  state = reduce(state, { ...snapshot, lastServerSeq: 5, unreadCount: 0 });
  assert.equal(count(), 0);
  receive(6);
  assert.equal(count(), 1);
  state = reduce(state, { type: "mark_read", conversationId: "inbox" });
  receive(2);
  assert.equal(count(), 0);
});

test("stale unread snapshots cannot reopen a read conversation", () => {
  const snapshot = { type: "upsert_live_im_thread" as const, threadId: "inbox", peerUserId: "peer",
    peerDisplayName: "小林", peerLogin: "lin", unreadCount: 2, lastServerSeq: 4 };
  let state = reduce(initialState(), snapshot);
  state = reduce(state, { type: "mark_read", conversationId: "inbox" });
  state = reduce(state, snapshot);
  assert.equal(conversationById(state, "inbox")?.unreadCount, 0);
  state = reduce(state, { ...snapshot, lastServerSeq: 5, unreadCount: 1 });
  assert.equal(conversationById(state, "inbox")?.unreadCount, 1);
});

test("a complete native list reconciles stale confirmed rows and preserves legacy memories", () => {
  const base = { ...initialState(), memories: [] };
  const local = { type: "add_memory", scope: "偏好", text: "简短", source: "手动添加", conversationId: null } as const;
  const legacy = reduce(base, { ...local, id: "legacy" });
  const saved = reduce(legacy, { ...local, id: "saved", nativeConfirmed: true });
  const restored = JSON.parse(JSON.stringify(saved));
  const empty = reduce(restored, { type: "sync_memories", memories: [] });
  assert.deepEqual(empty.memories.map(item => item.id), ["legacy"]);
  const listed = reduce(restored, { type: "sync_memories", memories: legacy.memories });
  assert.deepEqual(listed.memories.map(item => item.id), ["legacy"]);
  assert.deepEqual(reduce(listed, { type: "sync_memories", memories: [] }).memories, []);
});

test("stale local states cannot downgrade a delivered direct message", () => {
  const state = reduce(initialState(), { type: "upsert_live_im_thread", threadId: "lin",
    peerUserId: "lin", peerLogin: "lin", peerDisplayName: "小林", unreadCount: 0, lastServerSeq: 0 });
  const receipt = { type: "receive_live_im_message", threadId: "lin", messageId: "server", seq: 4,
    clientMsgId: "stable", body: "周五见", deliveryStatus: "delivered", authorId: "user", isMine: true, createdAt: 10 } as const;
  const delivered = reduce(state, receipt);
  for (const deliveryStatus of ["queued_offline", "failed"] as const) {
    assert.equal(reduce(delivered, { ...receipt, messageId: "local", seq: 0, deliveryStatus }), delivered);
  }
  assert.equal(reduce(delivered, { ...receipt, seq: 3 }), delivered);
  assert.equal(reduce(delivered, { ...receipt, seq: 5, isMine: false, authorId: "lin" }), delivered);
});

test("clearing the local conversation view preserves memory, connection state and message identity sequence", () => {
  const state = reduce(initialState(), { type: "send_message", authorId: "user", conversationId: "primary", text: "今天的计划", now: 50 });
  const next = withoutChatRecords(state);
  assert.equal(next.messages.length, 0);
  assert.equal(next.tasks.length, 0);
  assert.equal(next.conversations.length, 1);
  assert.deepEqual(next.memories, state.memories);
  assert.deepEqual(next.devices, state.devices);
  assert.deepEqual(next.runtime, state.runtime);
  assert.equal(next.sequence, state.sequence);
});

test("pausing a computer removes its titles without inventing a task interruption or presence change", () => {
  const state = createConnectedTask();
  const paused = reduce(state, { type: "device_access_saved", deviceId: "macbook-pro", enabled: false });
  assert.equal(deviceById(paused, "macbook-pro")?.awarenessEnabled, false);
  assert.equal(paused.runtime, state.runtime);
  assert.equal(paused.tasks, state.tasks);
  assert.ok(paused.remoteSessions.length < state.remoteSessions.length);
  assert.deepEqual(paused.remoteSessions, state.remoteSessions.filter(s => s.deviceId !== "macbook-pro"));
  const stale = reduce(paused, { type: "sync_remote_devices", devices: paused.devices, sessions: state.remoteSessions, now: 500 });
  assert.deepEqual(stale.remoteSessions, paused.remoteSessions);
  const resumed = reduce(paused, { type: "device_access_saved", deviceId: "macbook-pro", enabled: true });
  assert.deepEqual(resumed.remoteSessions, paused.remoteSessions);
});

test("memory items can be edited in place including scope and conversation visibility", () => {
  const base = reduce({ ...initialState(), memories: [] }, {
    type: "add_memory",
    id: "mem-topic",
    scope: "偏好",
    text: "回复尽量简短",
    source: "专题 · 提议",
    conversationId: "topic-a",
    nativeConfirmed: true,
  });
  const edited = reduce(base, {
    type: "update_memory",
    id: "mem-topic",
    scope: "工作",
    text: "所有汇报先给结论",
    conversationId: "",
  });
  const item = edited.memories.find(m => m.id === "mem-topic");
  assert.equal(item?.scope, "工作");
  assert.equal(item?.text, "所有汇报先给结论");
  assert.equal(item?.conversationId, "");
});

test("memory search references attach cleanly and deduplicate on the active assistant reply", () => {
  let state = reduce(initialState(), {
    type: "stream_start",
    conversationId: "primary",
    turnId: "turn-1",
    messageId: "msg-reply-1",
    now: 100,
  });
  state = reduce(state, {
    type: "attach_memory_references",
    conversationId: "primary",
    memories: [{ id: "m1", scope: "偏好", text: "喜欢简洁结论" }],
  });
  state = reduce(state, {
    type: "attach_memory_references",
    conversationId: "primary",
    memories: [
      { id: "m1", scope: "偏好", text: "喜欢简洁结论" },
      { id: "m2", scope: "工作", text: "正在推进移动版" },
    ],
  });
  const reply = state.messages.find(m => m.id === "msg-reply-1");
  assert.deepEqual(reply?.referencedMemories?.map(m => m.id), ["m1", "m2"]);
});

test("user messages accept attachment-only payloads without dropping metadata", () => {
  const next = reduce(initialState(), {
    type: "send_message",
    conversationId: "primary",
    authorId: "user",
    text: "",
    attachments: [{ id: "att-1", kind: "link", name: "example.com", preview: "https://example.com" }],
    now: 200,
  });
  const msg = latestMessages(next, "primary").at(-1);
  assert.equal(msg?.text, "");
  assert.equal(msg?.attachments?.[0]?.name, "example.com");
});

test("auto-saved memories persist globally by default and attach an undoable note to the active reply", () => {
  let state = reduce({ ...initialState(), memories: [] }, {
    type: "create_topic",
    id: "topic-work",
    title: "工作专题",
    now: 50,
  });
  state = reduce(state, {
    type: "stream_start",
    conversationId: "topic-work",
    turnId: "turn-save",
    messageId: "msg-save-reply",
    now: 100,
  });
  state = reduce(state, {
    type: "record_saved_memory",
    conversationId: "topic-work",
    id: "mem-auto-1",
    scope: "偏好",
    text: "汇报先一句话说结论",
    source: "专题 · 自动记住",
    scopedToConversation: false,
  });
  assert.equal(state.memories.length, 1);
  assert.equal(state.memories[0]?.conversationId, "");
  assert.equal(state.memories[0]?.nativeConfirmed, true);
  const reply = state.messages.find(m => m.id === "msg-save-reply");
  assert.equal(reply?.savedMemories?.[0]?.id, "mem-auto-1");
  const undone = reduce(state, { type: "forget_memory", memoryId: "mem-auto-1" });
  assert.equal(undone.memories.length, 0);
});

test("rename_topic and delete_topic only affect topic conversations and keep memories intact", () => {
  let state = reduce(initialState(), {
    type: "create_topic",
    id: "topic-sprint",
    title: "发版冲刺",
    now: 50,
  });
  state = reduce(state, {
    type: "send_message",
    conversationId: "topic-sprint",
    authorId: "user",
    text: "整理回归清单",
    now: 60,
  });
  state = reduce(state, {
    type: "add_memory",
    id: "mem-global",
    conversationId: null,
    scope: "偏好",
    text: "周报精简输出",
    source: "手动添加",
  });
  const renamed = reduce(state, { type: "rename_topic", id: "topic-sprint", title: "v2.1 发布冲刺" });
  assert.equal(renamed.conversations.find(c => c.id === "topic-sprint")?.title, "v2.1 发布冲刺");
  // Primary and direct conversations cannot be renamed or deleted via topic actions.
  assert.equal(reduce(renamed, { type: "rename_topic", id: "primary", title: "别的" }), renamed);
  assert.equal(reduce(renamed, { type: "delete_topic", id: "primary" }), renamed);

  const deleted = reduce(renamed, { type: "delete_topic", id: "topic-sprint" });
  assert.equal(deleted.conversations.some(c => c.id === "topic-sprint"), false);
  assert.equal(deleted.messages.some(m => m.conversationId === "topic-sprint"), false);
  assert.equal(deleted.memories.some(m => m.id === "mem-global"), true);
});

test("sync_remote_sessions isolates updates per device and respects pause/offline privacy", () => {
  const base = reduce(initialState(), {
    type: "sync_remote_devices",
    devices: [
      { id: "mac", name: "MacBook", platform: "macOS", online: true, summary: "", awarenessEnabled: true },
      { id: "linux", name: "DevBox", platform: "Linux", online: true, summary: "", awarenessEnabled: true },
      { id: "paused", name: "Home PC", platform: "Windows", online: true, summary: "", awarenessEnabled: false },
      { id: "off", name: "Old PC", platform: "Windows", online: false, summary: "", awarenessEnabled: true },
    ],
    sessions: [
      { id: "s-mac-1", deviceId: "mac", workspaceName: "Repo", title: "旧会话", status: "idle", headline: "", recentSteps: [], updatedLabel: "" },
      { id: "s-linux-1", deviceId: "linux", workspaceName: "API", title: "Linux 会话", status: "running", headline: "", recentSteps: [], updatedLabel: "" },
    ],
    now: 100,
  });

  const updated = reduce(base, {
    type: "sync_remote_sessions",
    deviceId: "mac",
    sessions: [
      { id: "s-mac-2", deviceId: "mac", workspaceName: "Repo", title: "新会话", status: "running", headline: "进行中", recentSteps: [], updatedLabel: "刚刚" },
      { id: "spoof", deviceId: "linux", workspaceName: "Bad", title: "不应写入", status: "idle", headline: "", recentSteps: [], updatedLabel: "" },
    ],
    now: 200,
  });
  assert.deepEqual(updated.remoteSessions.map(s => s.id).sort(), ["s-linux-1", "s-mac-2"]);

  const preserved = reduce(updated, {
    type: "sync_remote_devices",
    devices: updated.devices.map(d => d.id === "linux" ? { ...d, online: false } : d),
    sessions: [],
    preserveSessions: true,
    now: 300,
  });
  assert.deepEqual(preserved.remoteSessions.map(s => s.id), ["s-mac-2"]);

  const refusedPaused = reduce(preserved, {
    type: "sync_remote_sessions",
    deviceId: "paused",
    sessions: [{ id: "p-1", deviceId: "paused", workspaceName: "Private", title: "秘密", status: "running", headline: "", recentSteps: [], updatedLabel: "" }],
    now: 400,
  });
  assert.deepEqual(refusedPaused.remoteSessions.map(s => s.id), ["s-mac-2"]);
});
