import assert from "node:assert/strict";
import test from "node:test";
import {
  initialState, reduce, taskById, proposalById, latestMessages, taskRunHistory,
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
