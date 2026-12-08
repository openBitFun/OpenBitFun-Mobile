import assert from "node:assert/strict";
import test from "node:test";
import { initialState, reduce, taskById, latestMessages, taskRunHistory } from "./model.ts";

const createConnectedTask = () => reduce(initialState(), {
  type: "delegate_task", id: "task-a", runId: "run-a1", approvalId: "approval-a1",
  conversationId: "project", title: "归纳访谈场景", objective: "读取访谈摘录并整理两个场景",
  ownerAgentId: "research", target: "connected",
  approval: { resource: "项目资料/访谈摘录.md", operation: "read", purpose: "完成本次研究任务", expiresAt: 10_000 },
  now: 100
});

test("ordinary messages never create tasks implicitly", () => {
  const initial = initialState();
  const next = reduce(initial, { type: "send_message", conversationId: "primary", authorId: "user", text: "今天有什么 AI 新闻？", now: 10 });
  assert.equal(next.tasks.length, 0);
  assert.equal(latestMessages(next, "primary").length, 1);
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
    ownerAgentId: "assistant", target: "mobile", now: 100
  });
  state = reduce(state, {
    type: "delegate_task", id: "remote", runId: "remote-run", approvalId: "remote-approval",
    conversationId: "project", title: "读取访谈", objective: "总结两个场景",
    ownerAgentId: "research", target: "connected",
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
    conversationId: "primary", title: "整理讨论", objective: "形成摘要", ownerAgentId: "assistant", target: "mobile", now: 100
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
    conversationId: "primary", title: "产品简报", objective: "写一页简报", ownerAgentId: "assistant", target: "mobile", now: 100
  });
  state = reduce(state, { type: "complete", taskId: "task-c", artifactId: "artifact-c", title: "评审简报", body: "产品方向与任务流", messageId: "artifact-message-c", now: 200 });
  const completed = state;
  assert.equal(taskById(state, "task-c")?.status, "completed");
  assert.equal(state.artifacts.length, 1);
  assert.equal(latestMessages(state, "primary").filter(message => message.artifactId === "artifact-c").length, 1);
  state = reduce(state, { type: "complete", taskId: "task-c", artifactId: "artifact-c", title: "评审简报", body: "重复", messageId: "artifact-message-duplicate", now: 300 });
  assert.equal(state, completed);
});
