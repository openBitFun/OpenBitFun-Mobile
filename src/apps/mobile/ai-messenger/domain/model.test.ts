import assert from "node:assert/strict";
import test from "node:test";
import {
  initialState, reduce, taskById, proposalById, latestMessages, taskRunHistory,
  conversationById, directConversationIdForAgent
} from "./model.ts";
import { createDemoState } from "../fixtures/demo.ts";

const createConnectedTask = () => reduce(initialState(), {
  type: "delegate_task", id: "task-a", runId: "run-a1", approvalId: "approval-a1",
  conversationId: "group-product", title: "归纳访谈场景", objective: "读取访谈摘录并整理两个场景",
  ownerAgentId: "bifang", target: "connected",
  approval: { resource: "项目资料/访谈摘录.md", operation: "read", purpose: "完成本次研究任务", expiresAt: 10_000 },
  now: 100
});

test("ordinary messages never create tasks implicitly and user sends do not increment unread", () => {
  const initial = initialState();
  const next = reduce(initial, { type: "send_message", conversationId: "primary", authorId: "user", text: "今天有什么 AI 新闻？", now: 10 });
  assert.equal(next.tasks.length, 0);
  assert.equal(latestMessages(next, "primary").length, 1);
  assert.equal(conversationById(next, "primary")?.unreadCount, 0);
});

test("topic threads share the same single personal Bifang while keeping isolated conversation history", () => {
  let state = reduce(initialState(), { type: "create_topic", id: "topic-trip", title: "周末出行计划", now: 50 });
  const topic = conversationById(state, "topic-trip");
  assert.equal(topic?.kind, "topic");
  assert.deepEqual(topic?.participantIds, ["bifang"]);
  state = reduce(state, { type: "send_message", conversationId: "topic-trip", authorId: "user", text: "查一下天气", now: 60 });
  assert.equal(latestMessages(state, "topic-trip").length, 1);
  assert.equal(latestMessages(state, "primary").length, 0);
});

test("human teammates in group chats cannot be delegated automated agent tasks", () => {
  const initial = initialState();
  const attempt = reduce(initial, {
    type: "delegate_task", id: "bad-task", runId: "r1", approvalId: "a1",
    conversationId: "group-product", title: "自动任务", objective: "测试",
    ownerAgentId: "linlan", target: "mobile", now: 100
  });
  assert.equal(attempt, initial);
  assert.equal(attempt.tasks.length, 0);
});

test("in-chat task proposal requires explicit user confirmation and is idempotent", () => {
  let state = reduce(initialState(), {
    type: "propose_task", id: "prop-1", conversationId: "primary",
    proposerAgentId: "bifang", ownerAgentId: "bifang",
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
  assert.equal(proposalById(accepted, "prop-1")?.taskId, "task-prop-1");
  assert.equal(taskById(accepted, "task-prop-1")?.status, "running");
  assert.equal(reduce(accepted, {
    type: "accept_proposal", proposalId: "prop-1", taskId: "task-dup",
    runId: "run-dup", approvalId: "unused", now: 250
  }), accepted);

  const dismissed = reduce(state, { type: "dismiss_proposal", proposalId: "prop-1", now: 150 });
  assert.equal(proposalById(dismissed, "prop-1")?.status, "dismissed");
  assert.equal(dismissed.tasks.length, 0);
  assert.equal(reduce(dismissed, {
    type: "accept_proposal", proposalId: "prop-1", taskId: "task-late",
    runId: "run-late", approvalId: "unused", now: 200
  }), dismissed);
});

test("accepting a proposal with connected target override requests exact-scope approval", () => {
  let state = reduce(initialState(), {
    type: "propose_task", id: "prop-2", conversationId: "group-product",
    proposerAgentId: "bifang", ownerAgentId: "bifang",
    title: "分析代码仓", objective: "读取目录结构并汇总风险",
    suggestedTarget: "mobile",
    approval: { resource: "src/apps/mobile/", operation: "read", purpose: "分析结构", ttlMs: 60_000 },
    now: 100
  });
  state = reduce(state, {
    type: "accept_proposal", proposalId: "prop-2", taskId: "task-prop-2",
    runId: "run-unused", approvalId: "approval-prop-2",
    targetOverride: "connected", now: 200
  });
  assert.equal(taskById(state, "task-prop-2")?.status, "needs_input");
  assert.equal(state.runs.length, 0);
  assert.equal(state.approvals[0]?.resource, "src/apps/mobile/");
  assert.equal(state.approvals[0]?.expiresAt, 60_200);
});

test("opening any contact or external agent DM ensures a valid writable conversation", () => {
  let state = initialState();
  assert.equal(conversationById(state, "linlan-bifang"), undefined);
  state = reduce(state, { type: "open_agent_conversation", agentId: "linlan-bifang" });
  const convId = directConversationIdForAgent(state, "linlan-bifang");
  assert.equal(convId, "linlan-bifang");
  assert.equal(conversationById(state, convId)?.title, "林岚的毕方");
  state = reduce(state, { type: "send_message", conversationId: convId, authorId: "user", text: "你好呀", now: 50 });
  assert.equal(latestMessages(state, convId).length, 1);
  assert.equal(directConversationIdForAgent(state, "bifang"), "primary");
});

test("demo fixture connected approval is live at creation time and approves cleanly", () => {
  const now = 1_750_000_000_000;
  const demo = createDemoState(now);
  const approved = reduce(demo, {
    type: "approve", approvalId: "approval-research-1", runId: "run-live-1", now: now + 5_000
  });
  assert.equal(taskById(approved, "task-research")?.status, "running");
  assert.equal(taskRunHistory(approved, taskById(approved, "task-research")!).length, 1);
});

test("connected task requires exact-scope approval before a Run starts", () => {
  const state = createConnectedTask();
  const task = taskById(state, "task-a")!;
  assert.equal(task.status, "needs_input");
  assert.equal(task.runIds.length, 0);
  assert.equal(state.approvals[0].resource, "项目资料/访谈摘录.md");
  const denied = reduce(state, { type: "deny", approvalId: "approval-a1", now: 200 });
  assert.equal(taskById(denied, "task-a")?.status, "cancelled");
  assert.equal(denied.runs.length, 0);
  assert.equal(reduce(denied, { type: "approve", approvalId: "approval-a1", runId: "late", now: 300 }), denied);
});

test("approval expiry and host-offline conditions cannot start work", () => {
  const state = createConnectedTask();
  const expired = reduce(state, { type: "approve", approvalId: "approval-a1", runId: "expired", now: 10_000 });
  assert.equal(taskById(expired, "task-a")?.status, "waiting_resource");
  assert.equal(expired.approvals[0].status, "expired");
  const offline = reduce(state, { type: "set_connected_online", online: false, now: 150 });
  assert.equal(reduce(offline, { type: "approve", approvalId: "approval-a1", runId: "offline", now: 200 }), offline);
});

test("connected disconnect interrupts only connected runs; mobile work remains running", () => {
  let state = initialState();
  state = reduce(state, {
    type: "delegate_task", id: "local", runId: "local-run", approvalId: "unused",
    conversationId: "primary", title: "整理今天的讨论", objective: "生成一页摘要",
    ownerAgentId: "bifang", target: "mobile", now: 100
  });
  state = reduce(state, {
    type: "delegate_task", id: "remote", runId: "remote-run", approvalId: "remote-approval",
    conversationId: "group-product", title: "读取访谈", objective: "总结两个场景",
    ownerAgentId: "bifang", target: "connected",
    approval: { resource: "notes.md", operation: "read", purpose: "研究", expiresAt: 5000 }, now: 110
  });
  state = reduce(state, { type: "approve", approvalId: "remote-approval", runId: "remote-run-2", now: 120 });
  state = reduce(state, { type: "set_connected_online", online: false, now: 130 });
  assert.equal(taskById(state, "local")?.status, "running");
  assert.equal(taskById(state, "remote")?.status, "waiting_resource");
  assert.equal(state.runs.find(run => run.id === "remote-run-2")?.status, "interrupted");
});

test("retry keeps Task identity, creates a new Run and re-requests connected approval", () => {
  let state = createConnectedTask();
  state = reduce(state, { type: "approve", approvalId: "approval-a1", runId: "run-a1", now: 200 });
  state = reduce(state, { type: "set_connected_online", online: false, now: 300 });
  state = reduce(state, { type: "set_connected_online", online: true, now: 400 });
  state = reduce(state, { type: "retry", taskId: "task-a", runId: "unused", approvalId: "approval-a2", now: 500 });
  assert.equal(taskById(state, "task-a")?.status, "needs_input");
  assert.deepEqual(taskRunHistory(state, taskById(state, "task-a")!).map(run => run.id), ["run-a1"]);
  assert.equal(state.approvals.filter(item => item.taskId === "task-a" && item.status === "pending").length, 1);
  state = reduce(state, { type: "approve", approvalId: "approval-a2", runId: "run-a2", now: 600 });
  assert.deepEqual(taskRunHistory(state, taskById(state, "task-a")!).map(run => run.id), ["run-a1", "run-a2"]);
});

test("pause/resume and task instructions preserve the source conversation", () => {
  let state = reduce(initialState(), {
    type: "delegate_task", id: "task-b", runId: "run-b1", approvalId: "unused",
    conversationId: "primary", title: "整理讨论", objective: "形成摘要", ownerAgentId: "bifang", target: "mobile", now: 100
  });
  state = reduce(state, { type: "pause", taskId: "task-b", now: 200 });
  assert.equal(taskById(state, "task-b")?.status, "paused");
  state = reduce(state, { type: "add_instruction", id: "instruction-1", taskId: "task-b", authorId: "user", text: "先写结论", now: 250 });
  assert.equal(state.instructions.length, 1);
  state = reduce(state, { type: "resume", taskId: "task-b", now: 300 });
  assert.equal(taskById(state, "task-b")?.status, "running");
  assert.equal(taskById(state, "task-b")?.conversationId, "primary");
});

test("completion posts one artifact message; duplicate completion is idempotent", () => {
  let state = reduce(initialState(), {
    type: "delegate_task", id: "task-c", runId: "run-c1", approvalId: "unused",
    conversationId: "primary", title: "产品简报", objective: "写一页简报", ownerAgentId: "bifang", target: "mobile", now: 100
  });
  state = reduce(state, { type: "complete", taskId: "task-c", artifactId: "artifact-c", title: "评审简报", body: "产品方向与任务流", messageId: "artifact-message-c", now: 200 });
  const completed = state;
  assert.equal(taskById(state, "task-c")?.status, "completed");
  assert.equal(state.artifacts.length, 1);
  assert.equal(latestMessages(state, "primary").filter(message => message.artifactId === "artifact-c").length, 1);
  state = reduce(state, { type: "complete", taskId: "task-c", artifactId: "artifact-c", title: "评审简报", body: "重复", messageId: "artifact-message-duplicate", now: 300 });
  assert.equal(state, completed);
});
